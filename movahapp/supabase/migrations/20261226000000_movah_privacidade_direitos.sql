-- ============================================================
-- Movah — Lote 1: privacidade, direitos e lei (2026-12-20)
--
-- 1) Evolução privada de verdade: admin/moderador NÃO lê registro
--    privado de outra pessoa (nem a foto no Storage). Registro
--    compartilhado segue a visibilidade escolhida pelo dono.
--    Denúncia não abre evolução privada (não existe alvo
--    "evolution" em reports e nenhuma policy concede isso).
-- 2) Notas internas do pedido (orders.admin_notes) e evento bruto
--    do pagamento (payments.raw_event) não vazam para o comprador:
--    privilégio de SELECT por coluna no banco + RPCs de compra sem
--    esses campos. O admin lê pelas RPCs admin_list_orders /
--    admin_list_payments (somente admin) e continua editando as
--    notas por admin_update_order_fulfillment.
-- 3) Identidade do vendedor e contato do encarregado (DPO) como
--    campos configuráveis em platform_settings (sem inventar
--    CNPJ/endereço): leitura pública, escrita só do admin por RPC.
-- 4) Aceite de termos/privacidade + declaração de maioridade
--    (18+) registrados em user_legal_consents, com RLS: cada um
--    só lê/grava o próprio registro. Data de nascimento é
--    privada, nunca vai para o perfil público.
-- 5) Anonimização comercial para exclusão de conta: pedidos e
--    pagamentos que precisam ficar por obrigação fiscal/contábil
--    perdem o vínculo com a pessoa e os dados que identificam
--    (endereço, notas internas, evento bruto, QR Pix).
--
-- Idempotente: pode rodar de novo sem duplicar nada.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Evolução: sem bypass de admin/moderador
-- ------------------------------------------------------------

create or replace function public.can_view_evolution(target_entry_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evolution_entries e
    where e.id = target_entry_id
      and (
        -- Registro privado: somente o dono. Nem admin, nem moderador,
        -- nem por denúncia. Compartilhado: vale a visibilidade escolhida.
        e.user_id = auth.uid()
        or (e.visibility = 'public' and public.can_view_basic_profile(e.user_id))
        or (
          e.visibility = 'followers'
          and not public.is_blocked_between(auth.uid(), e.user_id)
          and exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid() and f.following_id = e.user_id and f.status = 'accepted'
          )
        )
      )
  );
$$;

-- A policy da tabela e a do Storage (evolution-media, via
-- storage_can_read) já usam can_view_evolution; recriar a da tabela
-- deixa a regra explícita e idempotente.
drop policy if exists evolution_select on public.evolution_entries;
create policy evolution_select on public.evolution_entries for select to authenticated
  using (public.can_view_evolution(id));

-- ------------------------------------------------------------
-- 2) admin_notes e raw_event fora do alcance do comprador
--    Privilégio por coluna: authenticated só seleciona as colunas
--    listadas. Quem tentar select * ou a coluna interna recebe
--    erro de permissão do banco, não o dado.
-- ------------------------------------------------------------

revoke select on public.orders from anon, authenticated;
grant select (
  id, user_id, status, subtotal_cents, shipping_cents, discount_cents,
  total_cents, currency, shipping_address, created_at, updated_at,
  fulfillment_status, tracking_code, request_code, purchase_channel,
  expires_at, confirmed_by, confirmed_at, cancelled_by, cancelled_at,
  cancellation_reason, stock_decremented_at
) on public.orders to authenticated;

revoke select on public.payments from anon, authenticated;
grant select (
  id, user_id, order_id, program_id, provider, provider_payment_id,
  payment_method, pix_qr_code, pix_copy_paste, pix_expires_at, status,
  amount_cents, currency, created_at, updated_at, request_code,
  purchase_channel, confirmed_by, confirmed_at, cancelled_by,
  cancelled_at, cancellation_reason
) on public.payments to authenticated;

-- Admin continua vendo tudo (inclusive notas internas e evento
-- bruto) somente por estas RPCs, que conferem o papel no banco.
create or replace function public.admin_list_orders(p_limit integer default 300)
returns setof public.orders
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode listar pedidos.';
  end if;
  return query
    select o.* from public.orders o
    order by o.created_at desc
    limit greatest(1, least(coalesce(p_limit, 300), 1000));
end;
$$;
revoke all on function public.admin_list_orders(integer) from public, anon;
grant execute on function public.admin_list_orders(integer) to authenticated;

create or replace function public.admin_list_payments(p_limit integer default 300)
returns setof public.payments
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode listar pagamentos.';
  end if;
  return query
    select p.* from public.payments p
    order by p.created_at desc
    limit greatest(1, least(coalesce(p_limit, 300), 1000));
end;
$$;
revoke all on function public.admin_list_payments(integer) from public, anon;
grant execute on function public.admin_list_payments(integer) to authenticated;

-- RPCs de compra do usuário: mesma lógica, mas a resposta não
-- carrega raw_event, admin_notes nem updated_by das configurações.
create or replace function public.create_program_whatsapp_request(
  target_program_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  settings public.platform_settings;
  program public.training_programs;
  existing_payment public.payments;
  created_payment public.payments;
  request_code text;
  expires_at timestamptz := now() + interval '48 hours';
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para comprar.';
  end if;

  settings := public.require_sales_settings();
  perform public.expire_manual_pix_requests();

  select * into program
  from public.training_programs
  where id = target_program_id
  for share;

  if not found or program.status <> 'published' then
    raise exception 'Programa não está disponível para compra.';
  end if;

  if program.price_cents <= 0 then
    raise exception 'Este programa é gratuito; matricule-se diretamente na Movah.';
  end if;

  if exists (
    select 1 from public.program_enrollments
    where user_id = auth.uid()
      and program_id = program.id
      and status = 'active'
      and (expires_at is null or expires_at > now())
  ) then
    raise exception 'Você já tem acesso a este programa.';
  end if;

  select * into existing_payment
  from public.payments
  where user_id = auth.uid()
    and program_id = program.id
    and provider = 'manual_whatsapp'
    and status = 'pending'
  order by created_at desc
  limit 1;

  if found then
    return jsonb_build_object(
      'payment', (to_jsonb(existing_payment) - 'raw_event'),
      'program_title', program.title,
      'settings', (to_jsonb(settings) - 'updated_by'),
      'reused', true
    );
  end if;

  request_code := public.generate_purchase_request_code('MOV-P');

  begin
  insert into public.payments (
    user_id,
    program_id,
    provider,
    provider_payment_id,
    payment_method,
    pix_expires_at,
    status,
    amount_cents,
    currency,
    request_code,
    purchase_channel,
    raw_event
  )
  values (
    auth.uid(),
    program.id,
    'manual_whatsapp',
    request_code,
    'pix',
    expires_at,
    'pending',
    program.price_cents,
    program.currency,
    request_code,
    'manual_whatsapp',
    jsonb_build_object('channel', 'whatsapp', 'program_title', program.title)
  )
  returning * into created_payment;
  exception when unique_violation then
    -- Clique duplo simultâneo: reaproveita a solicitação vencedora.
    select * into existing_payment
    from public.payments
    where user_id = auth.uid()
      and program_id = program.id
      and provider = 'manual_whatsapp'
      and status = 'pending'
    order by created_at desc
    limit 1;
    if found then
      return jsonb_build_object(
        'payment', (to_jsonb(existing_payment) - 'raw_event'),
        'program_title', program.title,
        'settings', (to_jsonb(settings) - 'updated_by'),
        'reused', true
      );
    end if;
    raise;
  end;

  return jsonb_build_object(
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'program_title', program.title,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

grant execute on function public.create_program_whatsapp_request(uuid) to authenticated;

create or replace function public.create_shop_whatsapp_order(
  shipping_address_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  settings public.platform_settings;
  cart_row record;
  product_row public.products;
  variant_row public.product_variants;
  reserved_quantity integer;
  available_quantity integer;
  unit_price integer;
  order_currency text;
  subtotal integer := 0;
  created_order public.orders;
  created_payment public.payments;
  request_code text;
  expires_at timestamptz := now() + interval '48 hours';
  items_json jsonb := '[]'::jsonb;
  field_name text;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para comprar.';
  end if;

  settings := public.require_sales_settings();
  perform public.expire_manual_pix_requests();

  if shipping_address_input is null
     or jsonb_typeof(shipping_address_input) <> 'object' then
    raise exception 'Informe os dados de entrega.';
  end if;

  foreach field_name in array array[
    'recipient_name', 'phone', 'postal_code', 'address_line',
    'address_number', 'neighborhood', 'city', 'state'
  ]
  loop
    if nullif(trim(coalesce(shipping_address_input ->> field_name, '')), '') is null then
      raise exception 'Preencha todos os dados mínimos de entrega.';
    end if;
    if char_length(shipping_address_input ->> field_name) > 160 then
      raise exception 'Um dos dados de entrega está longo demais.';
    end if;
  end loop;

  if char_length(coalesce(shipping_address_input ->> 'complement', '')) > 160 then
    raise exception 'O complemento está longo demais.';
  end if;

  if not exists (select 1 from public.cart_items where user_id = auth.uid()) then
    raise exception 'Seu carrinho está vazio.';
  end if;

  -- Trava produtos e variações em ordem estável para duas compras
  -- simultâneas não venderem o mesmo estoque.
  perform 1
  from public.products p
  where p.id in (select product_id from public.cart_items where user_id = auth.uid())
  order by p.id
  for update;

  perform 1
  from public.product_variants v
  where v.id in (
    select variant_id from public.cart_items
    where user_id = auth.uid() and variant_id is not null
  )
  order by v.id
  for update;

  if not exists (select 1 from public.cart_items where user_id = auth.uid()) then
    raise exception 'Seu carrinho está vazio ou este pedido já foi criado.';
  end if;

  request_code := public.generate_purchase_request_code('MOV-L');

  -- Primeira passagem: valida tudo e congela preços do banco.
  for cart_row in
    select *
    from public.cart_items
    where user_id = auth.uid()
    order by product_id, variant_id nulls first
  loop
    select * into product_row
    from public.products
    where id = cart_row.product_id;

    if not found or product_row.status <> 'active' then
      raise exception 'Um produto do carrinho não está mais disponível.';
    end if;

    if order_currency is null then
      order_currency := product_row.currency;
    elsif order_currency <> product_row.currency then
      raise exception 'O carrinho mistura moedas diferentes e não pode ser finalizado junto.';
    end if;

    variant_row := null;
    if cart_row.variant_id is not null then
      select * into variant_row
      from public.product_variants
      where id = cart_row.variant_id
        and product_id = product_row.id;

      if not found or not variant_row.is_active then
        raise exception 'Uma variação do carrinho não está mais disponível.';
      end if;
    elsif exists (
      select 1 from public.product_variants
      where product_id = product_row.id and is_active
    ) then
      raise exception 'Escolha a opção do produto "%" antes de finalizar.', product_row.name;
    end if;

    unit_price := coalesce(variant_row.price_cents, product_row.price_cents);

    select coalesce(sum(oi.quantity), 0)::integer into reserved_quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.purchase_channel = 'manual_whatsapp'
      and o.status = 'pending_payment'
      and o.expires_at > now()
      and oi.product_id = product_row.id
      and oi.variant_id is not distinct from cart_row.variant_id;

    available_quantity :=
      (case when cart_row.variant_id is not null
        then variant_row.stock_quantity
        else product_row.stock_quantity end)
      - reserved_quantity;

    if cart_row.quantity > available_quantity then
      raise exception 'Estoque insuficiente para "%" no momento (disponível: %).',
        product_row.name, greatest(available_quantity, 0);
    end if;

    subtotal := subtotal + (unit_price * cart_row.quantity);
  end loop;

  if subtotal <= 0 then
    raise exception 'O total do pedido precisa ser maior que zero para Pix manual.';
  end if;

  insert into public.orders (
    user_id,
    status,
    subtotal_cents,
    shipping_cents,
    discount_cents,
    total_cents,
    currency,
    shipping_address,
    request_code,
    purchase_channel,
    expires_at
  )
  values (
    auth.uid(),
    'pending_payment',
    subtotal,
    0,
    0,
    subtotal,
    order_currency,
    jsonb_build_object(
      'recipient_name', trim(shipping_address_input ->> 'recipient_name'),
      'phone', trim(shipping_address_input ->> 'phone'),
      'postal_code', trim(shipping_address_input ->> 'postal_code'),
      'address_line', trim(shipping_address_input ->> 'address_line'),
      'address_number', trim(shipping_address_input ->> 'address_number'),
      'complement', nullif(trim(coalesce(shipping_address_input ->> 'complement', '')), ''),
      'neighborhood', trim(shipping_address_input ->> 'neighborhood'),
      'city', trim(shipping_address_input ->> 'city'),
      'state', upper(trim(shipping_address_input ->> 'state'))
    ),
    request_code,
    'manual_whatsapp',
    expires_at
  )
  returning * into created_order;

  for cart_row in
    select *
    from public.cart_items
    where user_id = auth.uid()
    order by product_id, variant_id nulls first
  loop
    select * into product_row from public.products where id = cart_row.product_id;
    variant_row := null;
    if cart_row.variant_id is not null then
      select * into variant_row from public.product_variants where id = cart_row.variant_id;
    end if;
    unit_price := coalesce(variant_row.price_cents, product_row.price_cents);

    insert into public.order_items (
      order_id, product_id, variant_id, product_name, variant_name,
      unit_price_cents, quantity
    )
    values (
      created_order.id,
      product_row.id,
      cart_row.variant_id,
      product_row.name,
      variant_row.name,
      unit_price,
      cart_row.quantity
    );

    items_json := items_json || jsonb_build_array(jsonb_build_object(
      'product_name', product_row.name,
      'variant_name', variant_row.name,
      'unit_price_cents', unit_price,
      'quantity', cart_row.quantity
    ));
  end loop;

  insert into public.payments (
    user_id,
    order_id,
    provider,
    provider_payment_id,
    payment_method,
    pix_expires_at,
    status,
    amount_cents,
    currency,
    request_code,
    purchase_channel,
    raw_event
  )
  values (
    auth.uid(),
    created_order.id,
    'manual_whatsapp',
    request_code,
    'pix',
    expires_at,
    'pending',
    created_order.total_cents,
    created_order.currency,
    request_code,
    'manual_whatsapp',
    jsonb_build_object('channel', 'whatsapp', 'items', items_json)
  )
  returning * into created_payment;

  -- O carrinho virou pedido pendente: limpar evita duplicar a compra
  -- com um segundo clique. Se cancelar/expirar, a pessoa monta de novo.
  delete from public.cart_items where user_id = auth.uid();

  return jsonb_build_object(
    'order', (to_jsonb(created_order) - 'admin_notes'),
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'items', items_json,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

grant execute on function public.create_shop_whatsapp_order(jsonb) to authenticated;

-- ------------------------------------------------------------
-- 3) Identidade do vendedor + encarregado (DPO) configuráveis
--    Campos públicos por natureza (identificação do fornecedor
--    no comércio eletrônico e canal do titular na LGPD).
--    Nenhum valor é inventado aqui: nasce vazio e o dono preenche
--    no Admin; o dashboard alerta enquanto faltar.
-- ------------------------------------------------------------

alter table public.platform_settings
  add column if not exists seller_legal_name text
    check (seller_legal_name is null or char_length(trim(seller_legal_name)) between 2 and 160),
  add column if not exists seller_document text
    check (seller_document is null or char_length(trim(seller_document)) between 5 and 40),
  add column if not exists seller_contact_email text
    check (seller_contact_email is null or seller_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists seller_contact_phone text
    check (seller_contact_phone is null or char_length(trim(seller_contact_phone)) between 8 and 40),
  add column if not exists seller_address text
    check (seller_address is null or char_length(trim(seller_address)) between 5 and 300),
  add column if not exists dpo_name text
    check (dpo_name is null or char_length(trim(dpo_name)) between 2 and 160),
  add column if not exists dpo_contact_email text
    check (dpo_contact_email is null or dpo_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists legal_identity_updated_at timestamptz;

grant select (
  seller_legal_name,
  seller_document,
  seller_contact_email,
  seller_contact_phone,
  seller_address,
  dpo_name,
  dpo_contact_email,
  legal_identity_updated_at
) on public.platform_settings to anon, authenticated;

create or replace function public.update_platform_legal_identity(
  next_seller_legal_name text,
  next_seller_document text,
  next_seller_contact_email text,
  next_seller_contact_phone text,
  next_seller_address text,
  next_dpo_name text,
  next_dpo_contact_email text
)
returns public.platform_settings
language plpgsql security definer set search_path = public as $$
declare
  updated public.platform_settings;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode alterar a identidade do vendedor.';
  end if;

  update public.platform_settings
  set seller_legal_name = nullif(trim(coalesce(next_seller_legal_name, '')), ''),
      seller_document = nullif(trim(coalesce(next_seller_document, '')), ''),
      seller_contact_email = nullif(lower(trim(coalesce(next_seller_contact_email, ''))), ''),
      seller_contact_phone = nullif(trim(coalesce(next_seller_contact_phone, '')), ''),
      seller_address = nullif(trim(coalesce(next_seller_address, '')), ''),
      dpo_name = nullif(trim(coalesce(next_dpo_name, '')), ''),
      dpo_contact_email = nullif(lower(trim(coalesce(next_dpo_contact_email, ''))), ''),
      legal_identity_updated_at = now(),
      updated_by = auth.uid()
  where id = '00000000-0000-4000-8000-000000000001'::uuid
  returning * into updated;

  if not found then
    raise exception 'Configurações da plataforma não encontradas.';
  end if;
  return updated;
end;
$$;
revoke all on function public.update_platform_legal_identity(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.update_platform_legal_identity(text, text, text, text, text, text, text) to authenticated;

-- ------------------------------------------------------------
-- 4) Aceite de termos/privacidade e declaração de maioridade
-- ------------------------------------------------------------

create table if not exists public.user_legal_consents (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  terms_version text not null check (char_length(terms_version) between 1 and 40),
  terms_accepted_at timestamptz not null default now(),
  privacy_version text not null check (char_length(privacy_version) between 1 and 40),
  privacy_accepted_at timestamptz not null default now(),
  -- Maioridade: data de nascimento privada (nunca no perfil público)
  -- e/ou declaração expressa de 18+ com data/hora.
  birth_date date check (birth_date is null or (birth_date > date '1900-01-01' and birth_date < current_date)),
  adult_declared_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (birth_date is not null or adult_declared_at is not null)
);

alter table public.user_legal_consents enable row level security;

revoke all on public.user_legal_consents from anon;
grant select, insert, update on public.user_legal_consents to authenticated;
grant all on public.user_legal_consents to service_role;

drop policy if exists user_legal_consents_select_own on public.user_legal_consents;
create policy user_legal_consents_select_own on public.user_legal_consents
  for select to authenticated using (user_id = auth.uid());
drop policy if exists user_legal_consents_insert_own on public.user_legal_consents;
create policy user_legal_consents_insert_own on public.user_legal_consents
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists user_legal_consents_update_own on public.user_legal_consents;
create policy user_legal_consents_update_own on public.user_legal_consents
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop trigger if exists set_updated_at_trigger on public.user_legal_consents;
create trigger set_updated_at_trigger
  before update on public.user_legal_consents
  for each row execute function public.set_updated_at();

-- Grava o aceite conferindo a maioridade no banco: menor de 18
-- não conclui. Reaceite da mesma versão preserva a data original.
create or replace function public.record_legal_consent(
  p_terms_version text,
  p_privacy_version text,
  p_birth_date date default null,
  p_adult_declared boolean default false
)
returns public.user_legal_consents
language plpgsql security definer set search_path = public as $$
declare
  result public.user_legal_consents;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para registrar o aceite.';
  end if;
  if nullif(trim(coalesce(p_terms_version, '')), '') is null
     or nullif(trim(coalesce(p_privacy_version, '')), '') is null then
    raise exception 'Versão dos termos/privacidade não informada.';
  end if;
  if p_birth_date is not null then
    if p_birth_date > (current_date - interval '18 years')::date then
      raise exception 'A Movah é somente para maiores de 18 anos.';
    end if;
  elsif not coalesce(p_adult_declared, false) then
    raise exception 'É preciso declarar que você tem 18 anos ou mais para usar a Movah.';
  end if;

  insert into public.user_legal_consents (
    user_id, terms_version, terms_accepted_at,
    privacy_version, privacy_accepted_at,
    birth_date, adult_declared_at
  ) values (
    auth.uid(), trim(p_terms_version), now(),
    trim(p_privacy_version), now(),
    p_birth_date, now()
  )
  on conflict (user_id) do update set
    terms_accepted_at = case
      when public.user_legal_consents.terms_version = excluded.terms_version
        then public.user_legal_consents.terms_accepted_at else now() end,
    terms_version = excluded.terms_version,
    privacy_accepted_at = case
      when public.user_legal_consents.privacy_version = excluded.privacy_version
        then public.user_legal_consents.privacy_accepted_at else now() end,
    privacy_version = excluded.privacy_version,
    birth_date = coalesce(excluded.birth_date, public.user_legal_consents.birth_date),
    adult_declared_at = coalesce(public.user_legal_consents.adult_declared_at, excluded.adult_declared_at)
  returning * into result;

  return result;
end;
$$;
revoke all on function public.record_legal_consent(text, text, date, boolean) from public, anon;
grant execute on function public.record_legal_consent(text, text, date, boolean) to authenticated;

-- Cadastro por e-mail: o aceite e a data de nascimento viajam nos
-- metadados do signUp e são gravados junto com o perfil. Menor de
-- 18 nos metadados bloqueia a criação da conta no banco.
-- Login com Google não traz esses dados: o aceite é pedido na
-- tela de primeiro acesso (record_legal_consent).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  requested_username text;
  final_username text;
  meta_terms_version text := nullif(trim(coalesce(new.raw_user_meta_data->>'terms_version', '')), '');
  meta_privacy_version text := nullif(trim(coalesce(new.raw_user_meta_data->>'privacy_version', '')), '');
  meta_birth_date date;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)));
  requested_username := regexp_replace(requested_username, '[^a-z0-9_.]', '', 'g');
  if char_length(requested_username) < 3 then
    requested_username := 'usuario_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  requested_username := substr(requested_username, 1, 30);
  final_username := requested_username;
  if exists (select 1 from public.profiles where username = final_username) then
    final_username := substr(requested_username, 1, 21) || '_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  begin
    meta_birth_date := nullif(trim(coalesce(new.raw_user_meta_data->>'birth_date', '')), '')::date;
  exception when others then
    meta_birth_date := null;
  end;
  if meta_birth_date is not null
     and meta_birth_date > (current_date - interval '18 years')::date then
    raise exception 'A Movah é somente para maiores de 18 anos.';
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    final_username,
    coalesce(
      nullif(new.raw_user_meta_data->>'display_name', ''),
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(new.raw_user_meta_data->>'name', ''),
      final_username
    )
  )
  on conflict (id) do nothing;

  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  if meta_terms_version is not null and meta_privacy_version is not null
     and (meta_birth_date is not null
          or coalesce(new.raw_user_meta_data->>'adult_declared', '') = 'true') then
    insert into public.user_legal_consents (
      user_id, terms_version, privacy_version, birth_date, adult_declared_at
    ) values (
      new.id, meta_terms_version, meta_privacy_version, meta_birth_date, now()
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- 5) Anonimização comercial para exclusão de conta
--    Só o backend (service_role) chama. Pedidos/pagamentos ficam
--    para obrigação fiscal/contábil, sem identificar a pessoa:
--    sem vínculo, sem endereço, sem notas internas, sem evento
--    bruto e sem QR/copia-e-cola do Pix. Valores, itens, status
--    e códigos de solicitação permanecem como registro da venda.
-- ------------------------------------------------------------

create or replace function public.anonymize_user_commerce(target_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  orders_count integer := 0;
  payments_count integer := 0;
begin
  update public.orders
  set user_id = null,
      shipping_address = '{}'::jsonb,
      admin_notes = null
  where user_id = target_user_id;
  get diagnostics orders_count = row_count;

  update public.payments
  set user_id = null,
      raw_event = '{}'::jsonb,
      pix_qr_code = null,
      pix_copy_paste = null
  where user_id = target_user_id;
  get diagnostics payments_count = row_count;

  -- Auditorias antigas podem guardar username/nome do alvo:
  -- remove esses identificadores, mantém o registro da ação.
  update public.moderation_actions
  set details = details - 'target_username' - 'target_display_name'
  where target_id = target_user_id
    and (details ? 'target_username' or details ? 'target_display_name');

  return jsonb_build_object(
    'orders_anonymized', orders_count,
    'payments_anonymized', payments_count
  );
end;
$$;
revoke all on function public.anonymize_user_commerce(uuid) from public, anon, authenticated;
grant execute on function public.anonymize_user_commerce(uuid) to service_role;

notify pgrst, 'reload schema';

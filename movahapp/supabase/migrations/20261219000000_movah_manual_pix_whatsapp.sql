-- ============================================================
-- Movah — Pix manual por WhatsApp (início comercial)
--
-- Decisão do dono em 2026-12-19: começar vendendo programas e
-- produtos com conversa no WhatsApp e Pix conferido manualmente
-- pelo admin na conta. Provedor automático/webhook fica para
-- depois e continua cabendo em payments.provider.
--
-- Segurança:
-- - preços e totais são lidos do banco dentro de RPCs;
-- - cliente não cria/altera pedido, pagamento, valor ou status
--   diretamente (sem policies de escrita nessas tabelas);
-- - somente admin confirma/cancela; moderador não confirma Pix;
-- - confirmação é transacional e idempotente;
-- - estoque só baixa na confirmação. Pedidos pendentes dentro do
--   prazo contam como reserva lógica para novas solicitações.
-- ============================================================

-- ------------------------------------------------------------
-- Configurações comerciais da plataforma (linha única)
-- ------------------------------------------------------------

create table if not exists public.platform_settings (
  id uuid primary key default '00000000-0000-4000-8000-000000000001'::uuid,
  sales_whatsapp_number text
    check (sales_whatsapp_number is null or sales_whatsapp_number ~ '^[0-9]{10,15}$'),
  sales_whatsapp_display_name text not null default 'Movah'
    check (char_length(trim(sales_whatsapp_display_name)) between 1 and 80),
  pix_instructions text
    check (pix_instructions is null or char_length(pix_instructions) <= 1000),
  sales_whatsapp_enabled boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not sales_whatsapp_enabled or sales_whatsapp_number is not null)
);

insert into public.platform_settings (id)
values ('00000000-0000-4000-8000-000000000001'::uuid)
on conflict (id) do nothing;

alter table public.platform_settings enable row level security;

-- O número de vendas é público por natureza (vai para o wa.me).
-- A leitura expõe somente os campos desta tabela comercial;
-- escrita direta não tem policy: só pela RPC administrativa abaixo.
drop policy if exists platform_settings_select_public on public.platform_settings;
create policy platform_settings_select_public
  on public.platform_settings for select
  to anon, authenticated
  using (true);

revoke insert, update, delete on public.platform_settings from anon, authenticated;
revoke select on public.platform_settings from anon, authenticated;
grant select (
  id,
  sales_whatsapp_number,
  sales_whatsapp_display_name,
  pix_instructions,
  sales_whatsapp_enabled,
  created_at,
  updated_at
) on public.platform_settings to anon, authenticated;

drop trigger if exists set_updated_at_trigger on public.platform_settings;
create trigger set_updated_at_trigger
  before update on public.platform_settings
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Campos de solicitação manual em pedidos e pagamentos
-- ------------------------------------------------------------

alter table public.orders
  add column if not exists request_code text,
  add column if not exists purchase_channel text not null default 'provider',
  add column if not exists expires_at timestamptz,
  add column if not exists confirmed_by uuid references public.profiles(id) on delete set null,
  add column if not exists confirmed_at timestamptz,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancellation_reason text,
  add column if not exists stock_decremented_at timestamptz;

alter table public.payments
  add column if not exists request_code text,
  add column if not exists purchase_channel text not null default 'provider',
  add column if not exists confirmed_by uuid references public.profiles(id) on delete set null,
  add column if not exists confirmed_at timestamptz,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancellation_reason text;

-- Amplia os status aceitos com 'expired' (prazo da solicitação).
do $$
declare
  target record;
begin
  for target in
    select con.conname, rel.relname as table_name
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and con.contype = 'c'
      and (
        (rel.relname = 'orders' and pg_get_constraintdef(con.oid) like '%pending_payment%')
        or (rel.relname = 'payments' and pg_get_constraintdef(con.oid) like '%approved%')
      )
  loop
    execute format('alter table public.%I drop constraint %I', target.table_name, target.conname);
  end loop;
end;
$$;

alter table public.orders
  add constraint orders_status_valid
  check (status in ('pending_payment','paid','processing','shipped','delivered','cancelled','expired','refunded'));

alter table public.payments
  add constraint payments_status_valid
  check (status in ('pending','approved','rejected','cancelled','expired','refunded','charged_back'));

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_purchase_channel_valid'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_purchase_channel_valid
      check (purchase_channel in ('provider','manual_whatsapp'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_manual_request_code_required'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_manual_request_code_required
      check (purchase_channel <> 'manual_whatsapp' or request_code is not null);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_cancellation_reason_length'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_cancellation_reason_length
      check (cancellation_reason is null or char_length(cancellation_reason) <= 500);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_purchase_channel_valid'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_purchase_channel_valid
      check (purchase_channel in ('provider','manual_whatsapp'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_manual_request_code_required'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_manual_request_code_required
      check (provider <> 'manual_whatsapp' or request_code is not null);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_cancellation_reason_length'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_cancellation_reason_length
      check (cancellation_reason is null or char_length(cancellation_reason) <= 500);
  end if;
end;
$$;

create unique index if not exists orders_request_code_unique
  on public.orders (request_code)
  where request_code is not null;

create unique index if not exists payments_request_code_unique
  on public.payments (request_code)
  where request_code is not null;

-- Uma solicitação pendente por usuário/programa: clicar de novo
-- reaproveita a mesma solicitação em vez de duplicar.
create unique index if not exists payments_manual_program_pending_unique
  on public.payments (user_id, program_id)
  where provider = 'manual_whatsapp'
    and status = 'pending'
    and program_id is not null;

create index if not exists payments_manual_status_created_idx
  on public.payments (provider, status, created_at desc);

create index if not exists orders_manual_status_created_idx
  on public.orders (purchase_channel, status, created_at desc);

create index if not exists orders_user_created_idx
  on public.orders (user_id, created_at desc);

create index if not exists payments_user_created_idx
  on public.payments (user_id, created_at desc);

-- ------------------------------------------------------------
-- Funções internas
-- ------------------------------------------------------------

create or replace function public.generate_purchase_request_code(code_prefix text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  candidate text;
begin
  loop
    candidate := code_prefix || '-' ||
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    exit when not exists (select 1 from public.payments where request_code = candidate)
      and not exists (select 1 from public.orders where request_code = candidate);
  end loop;
  return candidate;
end;
$$;

revoke execute on function public.generate_purchase_request_code(text) from public;

create or replace function public.require_sales_settings()
returns public.platform_settings
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  settings public.platform_settings;
begin
  select * into settings
  from public.platform_settings
  order by created_at
  limit 1;

  if not found
     or not settings.sales_whatsapp_enabled
     or settings.sales_whatsapp_number is null then
    raise exception 'As vendas pelo WhatsApp ainda não foram ativadas pela Movah.';
  end if;

  return settings;
end;
$$;

revoke execute on function public.require_sales_settings() from public;

-- Expira solicitações manuais vencidas (prazo de 48h definido na
-- criação) e avisa o usuário. Determinístico pelo relógio do banco:
-- qualquer usuário autenticado pode disparar a limpeza.
create or replace function public.expire_manual_pix_requests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired_count integer := 0;
begin
  with expired_payments as (
    update public.payments
    set status = 'expired',
        cancellation_reason = coalesce(
          cancellation_reason,
          'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
        )
    where provider = 'manual_whatsapp'
      and status = 'pending'
      and pix_expires_at is not null
      and pix_expires_at <= now()
    returning id, user_id, order_id, program_id, request_code
  ),
  expired_orders as (
    update public.orders o
    set status = 'expired',
        cancellation_reason = coalesce(
          o.cancellation_reason,
          'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
        )
    where o.purchase_channel = 'manual_whatsapp'
      and o.status = 'pending_payment'
      and o.expires_at is not null
      and o.expires_at <= now()
    returning o.id
  ),
  notified as (
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    select
      ep.user_id,
      null,
      case when ep.program_id is not null then 'program' else 'order' end,
      'payment',
      ep.id,
      'A solicitação ' || ep.request_code ||
        ' expirou porque o Pix não foi confirmado em 48 horas. Você pode fazer uma nova solicitação quando quiser.'
    from expired_payments ep
    where ep.user_id is not null
    returning id
  )
  select count(*) into expired_count from expired_payments;

  return expired_count;
end;
$$;

grant execute on function public.expire_manual_pix_requests() to authenticated;

-- ------------------------------------------------------------
-- Admin: configurar WhatsApp de vendas
-- ------------------------------------------------------------

create or replace function public.update_platform_sales_settings(
  next_whatsapp_number text,
  next_display_name text,
  next_pix_instructions text,
  next_enabled boolean
)
returns public.platform_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_number text;
  updated_settings public.platform_settings;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode configurar as vendas.';
  end if;

  normalized_number := nullif(regexp_replace(coalesce(next_whatsapp_number, ''), '[^0-9]', '', 'g'), '');

  if normalized_number is not null
     and normalized_number !~ '^[0-9]{10,15}$' then
    raise exception 'Informe o WhatsApp com DDI e DDD, somente números (ex.: 55 + DDD + número).';
  end if;

  if coalesce(next_enabled, false) and normalized_number is null then
    raise exception 'Cadastre o número de WhatsApp antes de ativar as vendas.';
  end if;

  insert into public.platform_settings (
    id,
    sales_whatsapp_number,
    sales_whatsapp_display_name,
    pix_instructions,
    sales_whatsapp_enabled,
    updated_by
  )
  values (
    '00000000-0000-4000-8000-000000000001'::uuid,
    normalized_number,
    coalesce(nullif(trim(coalesce(next_display_name, '')), ''), 'Movah'),
    nullif(trim(coalesce(next_pix_instructions, '')), ''),
    coalesce(next_enabled, false),
    auth.uid()
  )
  on conflict (id) do update
  set sales_whatsapp_number = excluded.sales_whatsapp_number,
      sales_whatsapp_display_name = excluded.sales_whatsapp_display_name,
      pix_instructions = excluded.pix_instructions,
      sales_whatsapp_enabled = excluded.sales_whatsapp_enabled,
      updated_by = excluded.updated_by
  returning * into updated_settings;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'update_sales_settings',
    'platform_settings',
    updated_settings.id,
    jsonb_build_object(
      'sales_whatsapp_enabled', updated_settings.sales_whatsapp_enabled,
      'sales_whatsapp_number_configured', updated_settings.sales_whatsapp_number is not null,
      'sales_whatsapp_display_name', updated_settings.sales_whatsapp_display_name
    )
  );

  return updated_settings;
end;
$$;

grant execute on function public.update_platform_sales_settings(text, text, text, boolean)
  to authenticated;

-- ------------------------------------------------------------
-- Programa pago: criar/reaproveitar solicitação pendente
-- ------------------------------------------------------------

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
      'payment', to_jsonb(existing_payment),
      'program_title', program.title,
      'settings', to_jsonb(settings),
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
        'payment', to_jsonb(existing_payment),
        'program_title', program.title,
        'settings', to_jsonb(settings),
        'reused', true
      );
    end if;
    raise;
  end;

  return jsonb_build_object(
    'payment', to_jsonb(created_payment),
    'program_title', program.title,
    'settings', to_jsonb(settings),
    'reused', false
  );
end;
$$;

grant execute on function public.create_program_whatsapp_request(uuid) to authenticated;

-- ------------------------------------------------------------
-- Loja: transformar o carrinho em pedido pendente
-- ------------------------------------------------------------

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
    'order', to_jsonb(created_order),
    'payment', to_jsonb(created_payment),
    'items', items_json,
    'settings', to_jsonb(settings),
    'reused', false
  );
end;
$$;

grant execute on function public.create_shop_whatsapp_order(jsonb) to authenticated;

-- ------------------------------------------------------------
-- Admin: confirmar Pix manual após conferir na conta
-- ------------------------------------------------------------

create or replace function public.admin_confirm_manual_pix(
  target_payment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  payment public.payments;
  target_order public.orders;
  item_row record;
  product_row public.products;
  variant_row public.product_variants;
  older_reserved integer;
  program_title text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode confirmar Pix manual.';
  end if;

  select * into payment
  from public.payments
  where id = target_payment_id
  for update;

  if not found then
    raise exception 'Solicitação não encontrada.';
  end if;

  if payment.provider <> 'manual_whatsapp' then
    raise exception 'Esta função confirma somente Pix manual por WhatsApp.';
  end if;

  -- Idempotência: confirmar de novo não libera nem baixa estoque outra vez.
  if payment.status = 'approved' then
    return jsonb_build_object(
      'payment', to_jsonb(payment),
      'already_confirmed', true
    );
  end if;

  if payment.status in ('cancelled', 'expired', 'rejected', 'refunded', 'charged_back') then
    raise exception 'Esta solicitação já foi encerrada e não pode ser confirmada.';
  end if;

  if payment.pix_expires_at is not null and payment.pix_expires_at <= now() then
    update public.payments
    set status = 'expired',
        cancellation_reason = coalesce(
          cancellation_reason,
          'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
        )
    where id = payment.id
    returning * into payment;

    if payment.order_id is not null then
      update public.orders
      set status = 'expired',
          cancellation_reason = coalesce(
            cancellation_reason,
            'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
          )
      where id = payment.order_id
        and status = 'pending_payment';
    end if;

    if payment.user_id is not null then
      insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        payment.user_id,
        auth.uid(),
        case when payment.program_id is not null then 'program' else 'order' end,
        'payment',
        payment.id,
        'A solicitação ' || payment.request_code || ' expirou e não pôde ser confirmada.'
      );
    end if;

    return jsonb_build_object(
      'payment', to_jsonb(payment),
      'expired', true,
      'already_confirmed', false
    );
  end if;

  if payment.program_id is not null then
    select title into program_title
    from public.training_programs
    where id = payment.program_id;

    if payment.user_id is null then
      raise exception 'Comprador não existe mais; não é possível liberar o programa.';
    end if;

    insert into public.program_enrollments (
      user_id, program_id, payment_id, status, source, starts_at, expires_at
    )
    values (
      payment.user_id, payment.program_id, payment.id, 'active', 'payment', now(), null
    )
    on conflict (user_id, program_id) do update
    set payment_id = excluded.payment_id,
        status = 'active',
        source = 'payment',
        starts_at = least(public.program_enrollments.starts_at, excluded.starts_at),
        expires_at = null;
  end if;

  if payment.order_id is not null then
    select * into target_order
    from public.orders
    where id = payment.order_id
    for update;

    if not found then
      raise exception 'Pedido ligado ao pagamento não foi encontrado.';
    end if;

    if target_order.total_cents <> payment.amount_cents then
      raise exception 'Valor do pagamento não confere com o total congelado do pedido.';
    end if;

    if target_order.status = 'pending_payment' then
      -- Trava em ordem estável e confere estoque antes de baixar.
      perform 1
      from public.products p
      where p.id in (
        select product_id from public.order_items
        where order_id = target_order.id and product_id is not null
      )
      order by p.id
      for update;

      perform 1
      from public.product_variants v
      where v.id in (
        select variant_id from public.order_items
        where order_id = target_order.id and variant_id is not null
      )
      order by v.id
      for update;

      for item_row in
        select *
        from public.order_items
        where order_id = target_order.id
        order by product_id nulls last, variant_id nulls last
      loop
        if item_row.product_id is null then
          raise exception 'Um item do pedido não existe mais no catálogo.';
        end if;

        select * into product_row
        from public.products
        where id = item_row.product_id;

        if not found then
          raise exception 'Um item do pedido não existe mais no catálogo.';
        end if;

        variant_row := null;
        if item_row.variant_id is not null then
          select * into variant_row
          from public.product_variants
          where id = item_row.variant_id
            and product_id = product_row.id;

          if not found then
            raise exception 'Uma variação do pedido não existe mais no catálogo.';
          end if;
        end if;

        -- Reservas pendentes mais antigas têm prioridade se o admin
        -- reduziu o estoque depois da criação dos pedidos.
        select coalesce(sum(oi.quantity), 0)::integer into older_reserved
        from public.order_items oi
        join public.orders o on o.id = oi.order_id
        where o.id <> target_order.id
          and o.purchase_channel = 'manual_whatsapp'
          and o.status = 'pending_payment'
          and o.expires_at > now()
          and o.created_at < target_order.created_at
          and oi.product_id = item_row.product_id
          and oi.variant_id is not distinct from item_row.variant_id;

        if (case when item_row.variant_id is not null
              then variant_row.stock_quantity
              else product_row.stock_quantity end)
           < item_row.quantity + older_reserved then
          raise exception 'Estoque insuficiente para confirmar "%". Confira o estoque ou cancele a solicitação.',
            item_row.product_name;
        end if;
      end loop;

      if target_order.stock_decremented_at is null then
        for item_row in
          select * from public.order_items where order_id = target_order.id
        loop
          if item_row.variant_id is not null then
            update public.product_variants
            set stock_quantity = stock_quantity - item_row.quantity
            where id = item_row.variant_id;
          else
            update public.products
            set stock_quantity = stock_quantity - item_row.quantity
            where id = item_row.product_id;
          end if;
        end loop;
      end if;

      update public.orders
      set status = 'paid',
          fulfillment_status = case
            when fulfillment_status = 'cancelled' then 'not_started'
            else fulfillment_status
          end,
          confirmed_by = auth.uid(),
          confirmed_at = now(),
          stock_decremented_at = coalesce(stock_decremented_at, now())
      where id = target_order.id
      returning * into target_order;
    elsif target_order.status not in ('paid', 'processing', 'shipped', 'delivered') then
      raise exception 'Pedido não está aguardando pagamento e não pode ser confirmado.';
    end if;
  end if;

  update public.payments
  set status = 'approved',
      confirmed_by = auth.uid(),
      confirmed_at = now()
  where id = payment.id
  returning * into payment;

  if payment.user_id is not null then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (
      payment.user_id,
      auth.uid(),
      case when payment.program_id is not null then 'program' else 'order' end,
      'payment',
      payment.id,
      case
        when payment.program_id is not null then
          'Pix confirmado! Seu acesso ao programa ' ||
          coalesce(program_title, 'da Movah') || ' foi liberado. Código ' || payment.request_code || '.'
        else
          'Pix confirmado! Seu pedido ' || payment.request_code ||
          ' foi confirmado e entrou em operação.'
      end
    );
  end if;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'confirm_manual_pix',
    'payment',
    payment.id,
    jsonb_build_object(
      'request_code', payment.request_code,
      'amount_cents', payment.amount_cents,
      'currency', payment.currency,
      'order_id', payment.order_id,
      'program_id', payment.program_id,
      'buyer_id', payment.user_id,
      'provider', payment.provider
    )
  );

  return jsonb_build_object(
    'payment', to_jsonb(payment),
    'order', case when target_order.id is null then null else to_jsonb(target_order) end,
    'already_confirmed', false
  );
end;
$$;

grant execute on function public.admin_confirm_manual_pix(uuid) to authenticated;

-- ------------------------------------------------------------
-- Admin: cancelar/recusar solicitação manual
-- ------------------------------------------------------------

create or replace function public.admin_cancel_manual_pix(
  target_payment_id uuid,
  cancellation_reason_input text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  payment public.payments;
  clean_reason text := nullif(trim(coalesce(cancellation_reason_input, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode cancelar Pix manual.';
  end if;

  if clean_reason is not null and char_length(clean_reason) > 500 then
    raise exception 'O motivo está longo demais.';
  end if;

  select * into payment
  from public.payments
  where id = target_payment_id
  for update;

  if not found then
    raise exception 'Solicitação não encontrada.';
  end if;

  if payment.provider <> 'manual_whatsapp' then
    raise exception 'Esta função cancela somente Pix manual por WhatsApp.';
  end if;

  if payment.status = 'approved' then
    raise exception 'Pagamento já confirmado não pode ser cancelado por aqui.';
  end if;

  if payment.status in ('cancelled', 'expired') then
    return jsonb_build_object(
      'payment', to_jsonb(payment),
      'already_closed', true
    );
  end if;

  if payment.status <> 'pending' then
    raise exception 'Esta solicitação já foi encerrada.';
  end if;

  if payment.pix_expires_at is not null and payment.pix_expires_at <= now() then
    update public.payments
    set status = 'expired',
        cancellation_reason = coalesce(
          clean_reason,
          'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
        )
    where id = payment.id
    returning * into payment;

    if payment.order_id is not null then
      update public.orders
      set status = 'expired',
          cancellation_reason = payment.cancellation_reason
      where id = payment.order_id
        and status = 'pending_payment';
    end if;

    return jsonb_build_object(
      'payment', to_jsonb(payment),
      'expired', true,
      'already_closed', false
    );
  end if;

  update public.payments
  set status = 'cancelled',
      cancelled_by = auth.uid(),
      cancelled_at = now(),
      cancellation_reason = clean_reason
  where id = payment.id
  returning * into payment;

  if payment.order_id is not null then
    update public.orders
    set status = 'cancelled',
        fulfillment_status = 'cancelled',
        cancelled_by = auth.uid(),
        cancelled_at = now(),
        cancellation_reason = clean_reason
    where id = payment.order_id
      and status = 'pending_payment';
  end if;

  if payment.user_id is not null then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (
      payment.user_id,
      auth.uid(),
      case when payment.program_id is not null then 'program' else 'order' end,
      'payment',
      payment.id,
      'A solicitação ' || payment.request_code || ' foi cancelada pela Movah.' ||
      case when clean_reason is not null then ' Motivo: ' || clean_reason else '' end
    );
  end if;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'cancel_manual_pix',
    'payment',
    payment.id,
    jsonb_build_object(
      'request_code', payment.request_code,
      'amount_cents', payment.amount_cents,
      'currency', payment.currency,
      'order_id', payment.order_id,
      'program_id', payment.program_id,
      'buyer_id', payment.user_id,
      'reason', clean_reason
    )
  );

  return jsonb_build_object(
    'payment', to_jsonb(payment),
    'already_closed', false
  );
end;
$$;

grant execute on function public.admin_cancel_manual_pix(uuid, text) to authenticated;

-- ------------------------------------------------------------
-- Métricas: separar Pix manual confirmado e pendente
-- ------------------------------------------------------------

create or replace function public.admin_commercial_metrics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver métricas comerciais.';
  end if;

  select jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'suspended_users', (select count(*) from public.profiles where is_suspended),
    'published_programs', (select count(*) from public.training_programs where status = 'published'),
    'draft_programs', (select count(*) from public.training_programs where status = 'draft'),
    'active_products', (select count(*) from public.products where status = 'active'),
    'draft_products', (select count(*) from public.products where status = 'draft'),
    'active_enrollments', (
      select count(*) from public.program_enrollments
      where status = 'active' and (expires_at is null or expires_at > now())
    ),
    'total_enrollments', (select count(*) from public.program_enrollments),
    'official_posts_active', (
      select count(*) from public.posts
      where public.is_official_post_active(is_official, promotion_starts_at, promotion_ends_at)
    ),
    'official_posts_scheduled', (
      select count(*) from public.posts
      where is_official and promotion_starts_at is not null and promotion_starts_at > now()
    ),
    'open_reports', (select count(*) from public.reports where status in ('open','reviewing')),
    'orders_by_status', coalesce((
      select jsonb_object_agg(status, total)
      from (select status, count(*) as total from public.orders group by status) grouped
    ), '{}'::jsonb),
    'orders_by_fulfillment_status', coalesce((
      select jsonb_object_agg(fulfillment_status, total)
      from (select fulfillment_status, count(*) as total from public.orders group by fulfillment_status) grouped
    ), '{}'::jsonb),
    'payments_by_status', coalesce((
      select jsonb_object_agg(status, total)
      from (select status, count(*) as total from public.payments group by status) grouped
    ), '{}'::jsonb),
    'approved_pix_count', (
      select count(*) from public.payments
      where payment_method = 'pix' and status = 'approved'
    ),
    'approved_pix_revenue_cents', coalesce((
      select sum(amount_cents) from public.payments
      where payment_method = 'pix' and status = 'approved'
    ), 0),
    'manual_pix_approved_count', (
      select count(*) from public.payments
      where provider = 'manual_whatsapp' and status = 'approved'
    ),
    'manual_pix_revenue_cents', coalesce((
      select sum(amount_cents) from public.payments
      where provider = 'manual_whatsapp' and status = 'approved'
    ), 0),
    'provider_pix_approved_count', (
      select count(*) from public.payments
      where provider <> 'manual_whatsapp'
        and payment_method = 'pix'
        and status = 'approved'
    ),
    'provider_pix_revenue_cents', coalesce((
      select sum(amount_cents) from public.payments
      where provider <> 'manual_whatsapp'
        and payment_method = 'pix'
        and status = 'approved'
    ), 0),
    'manual_pix_pending_count', (
      select count(*) from public.payments
      where provider = 'manual_whatsapp' and status = 'pending'
    ),
    'manual_pix_pending_cents', coalesce((
      select sum(amount_cents) from public.payments
      where provider = 'manual_whatsapp' and status = 'pending'
    ), 0),
    'refunded_pix_count', (
      select count(*) from public.payments
      where payment_method = 'pix' and status = 'refunded'
    ),
    'refunded_pix_cents', coalesce((
      select sum(amount_cents) from public.payments
      where payment_method = 'pix' and status = 'refunded'
    ), 0)
  ) into result;

  return result;
end;
$$;

grant execute on function public.admin_commercial_metrics() to authenticated;

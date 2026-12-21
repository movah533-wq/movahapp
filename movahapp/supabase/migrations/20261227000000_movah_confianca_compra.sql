-- ============================================================
-- Movah — Lote 2: confiança na compra (2026-12-20)
--
-- 1) Antes de pagar, o comprador vê o número oficial de vendas
--    (o já cadastrado) e o nome esperado do recebedor do Pix
--    (campo novo configurável no Admin), com aviso anti-golpe.
-- 2) "Já paguei": o comprador avisa na Movah; nada é liberado,
--    o dono é notificado e só confirma depois de conferir o
--    dinheiro na conta, como hoje. Idempotente.
-- 3) Comprador cancela a própria solicitação pendente (programa
--    e loja), liberando a reserva de estoque; dono notificado.
--    Limite de solicitações pendentes por pessoa (padrão 3,
--    configurável) imposto no banco. Expiração automática por
--    pg_cron quando disponível + cálculo consistente na tela.
-- 4) Frete configurável (a combinar / valor fixo / grátis),
--    prazo de preparação/entrega configurável e congelado no
--    pedido; identidade do vendedor já vem do Lote 1.
-- 5) Carrinho não aceita esgotado nem quantidade acima do
--    estoque disponível (descontadas as reservas pendentes),
--    imposto por trigger no banco; produto arquivado no
--    carrinho continua visível para o dono do carrinho como
--    indisponível e removível.
-- 6) Endereço validado no banco (CEP 8 dígitos, UF válida,
--    obrigatórios), corrigível enquanto pendente com histórico
--    visível para o dono; rastreio já era visível ao comprador.
--
-- Idempotente: pode rodar de novo sem duplicar nada.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Configurações comerciais novas (platform_settings)
--    Nenhum valor é inventado: recebedor nasce vazio e o dono
--    preenche no Admin (dashboard alerta enquanto faltar).
--    Frete nasce "a combinar", que é a regra atual honesta.
-- ------------------------------------------------------------

alter table public.platform_settings
  add column if not exists pix_recipient_name text
    check (pix_recipient_name is null or char_length(trim(pix_recipient_name)) between 2 and 160),
  add column if not exists shipping_mode text not null default 'to_arrange'
    check (shipping_mode in ('to_arrange', 'fixed', 'free')),
  add column if not exists shipping_fixed_cents integer not null default 0
    check (shipping_fixed_cents >= 0),
  add column if not exists preparation_estimate_text text
    check (preparation_estimate_text is null or char_length(trim(preparation_estimate_text)) between 3 and 200),
  add column if not exists delivery_estimate_text text
    check (delivery_estimate_text is null or char_length(trim(delivery_estimate_text)) between 3 and 200),
  add column if not exists max_pending_requests integer not null default 3
    check (max_pending_requests between 1 and 20),
  add column if not exists commerce_settings_updated_at timestamptz;

grant select (
  pix_recipient_name,
  shipping_mode,
  shipping_fixed_cents,
  preparation_estimate_text,
  delivery_estimate_text,
  max_pending_requests,
  commerce_settings_updated_at
) on public.platform_settings to anon, authenticated;

-- ------------------------------------------------------------
-- 2) Colunas novas em pedidos e pagamentos
-- ------------------------------------------------------------

alter table public.payments
  add column if not exists buyer_paid_reported_at timestamptz,
  add column if not exists buyer_paid_reported_by uuid references public.profiles(id) on delete set null;

alter table public.orders
  add column if not exists shipping_mode text not null default 'to_arrange'
    check (shipping_mode in ('to_arrange', 'fixed', 'free')),
  add column if not exists preparation_estimate_text text,
  add column if not exists delivery_estimate_text text,
  add column if not exists shipping_address_updated_at timestamptz,
  add column if not exists address_correction_count integer not null default 0
    check (address_correction_count >= 0),
  -- Histórico de correções de endereço: só o Admin lê (pela RPC
  -- admin_list_orders). Não entra no privilégio por coluna do
  -- comprador abaixo.
  add column if not exists shipping_address_history jsonb not null default '[]'::jsonb
    check (jsonb_typeof(shipping_address_history) = 'array');

-- Privilégio por coluna do comprador (mantém admin_notes e
-- raw_event fora, como no Lote 1, e soma as colunas novas).
revoke select on public.orders from anon, authenticated;
grant select (
  id, user_id, status, subtotal_cents, shipping_cents, discount_cents,
  total_cents, currency, shipping_address, created_at, updated_at,
  fulfillment_status, tracking_code, request_code, purchase_channel,
  expires_at, confirmed_by, confirmed_at, cancelled_by, cancelled_at,
  cancellation_reason, stock_decremented_at, shipping_mode,
  preparation_estimate_text, delivery_estimate_text,
  shipping_address_updated_at, address_correction_count
) on public.orders to authenticated;

revoke select on public.payments from anon, authenticated;
grant select (
  id, user_id, order_id, program_id, provider, provider_payment_id,
  payment_method, pix_qr_code, pix_copy_paste, pix_expires_at, status,
  amount_cents, currency, created_at, updated_at, request_code,
  purchase_channel, confirmed_by, confirmed_at, cancelled_by,
  cancelled_at, cancellation_reason, buyer_paid_reported_at,
  buyer_paid_reported_by
) on public.payments to authenticated;

-- ------------------------------------------------------------
-- 3) Notificações de admin dos novos eventos
--    (mesma lista do perfil normal; lidas somem em 30 min)
-- ------------------------------------------------------------

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'like','comment','follow','follow_request','follow_accepted','message',
    'mention','program','order','system',
    'admin_sale','admin_report','admin_user',
    'admin_pix_reported','admin_buyer_cancelled','admin_address_corrected'
  ));

-- Um evento único gera no máximo uma notificação por admin.
-- Correção de endereço fica fora: cada correção é um evento novo.
drop index if exists public.notifications_admin_event_uniq;
create unique index notifications_admin_event_uniq
  on public.notifications (recipient_id, type, entity_id)
  where type in ('admin_sale','admin_report','admin_user','admin_pix_reported','admin_buyer_cancelled')
    and entity_id is not null;

-- notify_admins / format_brl já existem (migration de notificações
-- de admin); recriar idêntico deixa este arquivo autossuficiente
-- para quem aplicar só o complementar sobre o banco completo.
create or replace function public.notify_admins(
  p_type text,
  p_entity_type text,
  p_entity_id uuid,
  p_actor_id uuid,
  p_message text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  select p.id, p_actor_id, p_type, p_entity_type, p_entity_id, left(p_message, 500)
    from public.profiles p
   where p.role = 'admin'
     and p.is_suspended = false
     and (p_actor_id is null or p.id <> p_actor_id)
  on conflict do nothing;
end;
$$;

revoke all on function public.notify_admins(text, text, uuid, uuid, text) from public;
revoke all on function public.notify_admins(text, text, uuid, uuid, text) from anon;
revoke all on function public.notify_admins(text, text, uuid, uuid, text) from authenticated;
grant execute on function public.notify_admins(text, text, uuid, uuid, text) to service_role;

create or replace function public.format_brl(cents integer)
returns text
language sql
immutable
as $$
  select 'R$ ' || (cents / 100)::text || ',' || lpad((cents % 100)::text, 2, '0');
$$;

-- ------------------------------------------------------------
-- 4) Validação de endereço compartilhada (checkout e correção)
--    CEP com 8 dígitos, UF válida, obrigatórios e limites.
--    Retorna o endereço normalizado (CEP com hífen, UF maiúscula).
-- ------------------------------------------------------------

create or replace function public.validate_shipping_address(input jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  field_name text;
  cep_digits text;
  phone_digits text;
  uf text;
begin
  if input is null or jsonb_typeof(input) <> 'object' then
    raise exception 'Informe os dados de entrega.';
  end if;

  foreach field_name in array array[
    'recipient_name', 'phone', 'postal_code', 'address_line',
    'address_number', 'neighborhood', 'city', 'state'
  ]
  loop
    if nullif(trim(coalesce(input ->> field_name, '')), '') is null then
      raise exception 'Preencha todos os dados mínimos de entrega (nome, telefone, CEP, rua, número, bairro, cidade e UF).';
    end if;
    if char_length(input ->> field_name) > 160 then
      raise exception 'Um dos dados de entrega está longo demais.';
    end if;
  end loop;

  if char_length(coalesce(input ->> 'complement', '')) > 160 then
    raise exception 'O complemento está longo demais.';
  end if;

  cep_digits := regexp_replace(input ->> 'postal_code', '[^0-9]', '', 'g');
  if char_length(cep_digits) <> 8 then
    raise exception 'Confira o CEP: ele precisa ter 8 dígitos (ex.: 01310-100).';
  end if;

  uf := upper(trim(input ->> 'state'));
  if uf not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS',
                'MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC',
                'SP','SE','TO') then
    raise exception 'Confira o estado (UF): use uma sigla válida, como SP, RJ ou MG.';
  end if;

  phone_digits := regexp_replace(input ->> 'phone', '[^0-9]', '', 'g');
  if char_length(phone_digits) < 10 or char_length(phone_digits) > 15 then
    raise exception 'Confira o telefone de entrega: informe DDD + número.';
  end if;

  return jsonb_build_object(
    'recipient_name', trim(input ->> 'recipient_name'),
    'phone', trim(input ->> 'phone'),
    'postal_code', substr(cep_digits, 1, 5) || '-' || substr(cep_digits, 6, 3),
    'address_line', trim(input ->> 'address_line'),
    'address_number', trim(input ->> 'address_number'),
    'complement', nullif(trim(coalesce(input ->> 'complement', '')), ''),
    'neighborhood', trim(input ->> 'neighborhood'),
    'city', trim(input ->> 'city'),
    'state', uf
  );
end;
$$;

revoke all on function public.validate_shipping_address(jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 5) Estoque disponível e limite de pendentes (internos)
-- ------------------------------------------------------------

-- Disponível = estoque cadastrado − reservas de pedidos pendentes
-- dentro do prazo (vencido não reserva, mesmo antes da limpeza).
create or replace function public.available_stock_quantity(
  target_product_id uuid,
  target_variant_id uuid
)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  base_stock integer;
  reserved_quantity integer;
begin
  if target_variant_id is not null then
    select stock_quantity into base_stock
    from public.product_variants
    where id = target_variant_id and product_id = target_product_id;
  else
    select stock_quantity into base_stock
    from public.products
    where id = target_product_id;
  end if;
  if base_stock is null then
    return 0;
  end if;

  select coalesce(sum(oi.quantity), 0)::integer into reserved_quantity
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.purchase_channel = 'manual_whatsapp'
    and o.status = 'pending_payment'
    and o.expires_at > now()
    and oi.product_id = target_product_id
    and oi.variant_id is not distinct from target_variant_id;

  return greatest(base_stock - reserved_quantity, 0);
end;
$$;

revoke all on function public.available_stock_quantity(uuid, uuid) from public, anon, authenticated;

-- Disponibilidade pública para loja/carrinho (sem expor pedidos
-- de ninguém: só o número disponível por produto/variação).
create or replace function public.commerce_availability()
returns table (product_id uuid, variant_id uuid, available_quantity integer)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, null::uuid,
         public.available_stock_quantity(p.id, null)
  from public.products p
  where p.status = 'active'
  union all
  select v.product_id, v.id,
         public.available_stock_quantity(v.product_id, v.id)
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where p.status = 'active' and v.is_active;
$$;

revoke all on function public.commerce_availability() from public, anon;
grant execute on function public.commerce_availability() to authenticated;

-- Limite de solicitações ativas por pessoa (programa + loja).
create or replace function public.assert_pending_request_limit(target_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  pending_count integer;
  pending_limit integer;
begin
  select coalesce(max_pending_requests, 3) into pending_limit
  from public.platform_settings
  order by created_at
  limit 1;
  pending_limit := coalesce(pending_limit, 3);

  select count(*) into pending_count
  from public.payments
  where user_id = target_user_id
    and provider = 'manual_whatsapp'
    and status = 'pending'
    and (pix_expires_at is null or pix_expires_at > now());

  if pending_count >= pending_limit then
    raise exception 'Você já tem % solicitações aguardando Pix (limite da Movah). Conclua, cancele em Minhas compras ou aguarde expirar para fazer outra.', pending_limit;
  end if;
end;
$$;

revoke all on function public.assert_pending_request_limit(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 6) Admin: salvar configuração comercial completa
--    (WhatsApp + recebedor do Pix + frete + prazos + limite)
--    A RPC antiga update_platform_sales_settings continua
--    existindo para compatibilidade.
-- ------------------------------------------------------------

create or replace function public.update_platform_commerce_settings(
  next_whatsapp_number text,
  next_display_name text,
  next_pix_instructions text,
  next_enabled boolean,
  next_pix_recipient_name text,
  next_shipping_mode text,
  next_shipping_fixed_cents integer,
  next_preparation_estimate_text text,
  next_delivery_estimate_text text,
  next_max_pending_requests integer
)
returns public.platform_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_number text;
  clean_mode text := coalesce(nullif(trim(coalesce(next_shipping_mode, '')), ''), 'to_arrange');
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

  if clean_mode not in ('to_arrange', 'fixed', 'free') then
    raise exception 'Regra de frete inválida.';
  end if;

  if coalesce(next_shipping_fixed_cents, 0) < 0 then
    raise exception 'O valor do frete não pode ser negativo.';
  end if;

  if coalesce(next_max_pending_requests, 3) < 1
     or coalesce(next_max_pending_requests, 3) > 20 then
    raise exception 'O limite de solicitações pendentes precisa ficar entre 1 e 20.';
  end if;

  insert into public.platform_settings (
    id,
    sales_whatsapp_number,
    sales_whatsapp_display_name,
    pix_instructions,
    sales_whatsapp_enabled,
    pix_recipient_name,
    shipping_mode,
    shipping_fixed_cents,
    preparation_estimate_text,
    delivery_estimate_text,
    max_pending_requests,
    commerce_settings_updated_at,
    updated_by
  )
  values (
    '00000000-0000-4000-8000-000000000001'::uuid,
    normalized_number,
    coalesce(nullif(trim(coalesce(next_display_name, '')), ''), 'Movah'),
    nullif(trim(coalesce(next_pix_instructions, '')), ''),
    coalesce(next_enabled, false),
    nullif(trim(coalesce(next_pix_recipient_name, '')), ''),
    clean_mode,
    coalesce(next_shipping_fixed_cents, 0),
    nullif(trim(coalesce(next_preparation_estimate_text, '')), ''),
    nullif(trim(coalesce(next_delivery_estimate_text, '')), ''),
    coalesce(next_max_pending_requests, 3),
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set sales_whatsapp_number = excluded.sales_whatsapp_number,
      sales_whatsapp_display_name = excluded.sales_whatsapp_display_name,
      pix_instructions = excluded.pix_instructions,
      sales_whatsapp_enabled = excluded.sales_whatsapp_enabled,
      pix_recipient_name = excluded.pix_recipient_name,
      shipping_mode = excluded.shipping_mode,
      shipping_fixed_cents = excluded.shipping_fixed_cents,
      preparation_estimate_text = excluded.preparation_estimate_text,
      delivery_estimate_text = excluded.delivery_estimate_text,
      max_pending_requests = excluded.max_pending_requests,
      commerce_settings_updated_at = now(),
      updated_by = excluded.updated_by
  returning * into updated_settings;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'update_commerce_settings',
    'platform_settings',
    updated_settings.id,
    jsonb_build_object(
      'sales_whatsapp_enabled', updated_settings.sales_whatsapp_enabled,
      'sales_whatsapp_number_configured', updated_settings.sales_whatsapp_number is not null,
      'pix_recipient_configured', updated_settings.pix_recipient_name is not null,
      'shipping_mode', updated_settings.shipping_mode,
      'shipping_fixed_cents', updated_settings.shipping_fixed_cents,
      'max_pending_requests', updated_settings.max_pending_requests
    )
  );

  return updated_settings;
end;
$$;

revoke all on function public.update_platform_commerce_settings(text, text, text, boolean, text, text, integer, text, text, integer) from public, anon;
grant execute on function public.update_platform_commerce_settings(text, text, text, boolean, text, text, integer, text, text, integer) to authenticated;

-- ------------------------------------------------------------
-- 7) Criar solicitação: limite de pendentes + endereço validado
--    + frete/prazos congelados no pedido
--    (mesma base do Lote 1, sem raw_event/admin_notes na resposta)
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
  -- Serializa criações do mesmo usuário: o limite de pendentes
  -- vale também com cliques simultâneos.
  perform pg_advisory_xact_lock(hashtext('movah-pending-' || auth.uid()::text));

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
    select 1 from public.program_enrollments e
    where e.user_id = auth.uid()
      and e.program_id = program.id
      and e.status = 'active'
      and (e.expires_at is null or e.expires_at > now())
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

  perform public.assert_pending_request_limit(auth.uid());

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
  available_quantity integer;
  unit_price integer;
  order_currency text;
  subtotal integer := 0;
  shipping_value integer := 0;
  created_order public.orders;
  created_payment public.payments;
  request_code text;
  expires_at timestamptz := now() + interval '48 hours';
  items_json jsonb := '[]'::jsonb;
  clean_address jsonb;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para comprar.';
  end if;

  settings := public.require_sales_settings();
  perform public.expire_manual_pix_requests();
  perform pg_advisory_xact_lock(hashtext('movah-pending-' || auth.uid()::text));

  clean_address := public.validate_shipping_address(shipping_address_input);

  if not exists (select 1 from public.cart_items where user_id = auth.uid()) then
    raise exception 'Seu carrinho está vazio.';
  end if;

  perform public.assert_pending_request_limit(auth.uid());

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
      raise exception 'Um produto do carrinho não está mais disponível. Remova o item indisponível do carrinho para continuar.';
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
        raise exception 'Uma variação do carrinho não está mais disponível. Remova o item indisponível do carrinho para continuar.';
      end if;
    elsif exists (
      select 1 from public.product_variants
      where product_id = product_row.id and is_active
    ) then
      raise exception 'Escolha a opção do produto "%" antes de finalizar.', product_row.name;
    end if;

    unit_price := coalesce(variant_row.price_cents, product_row.price_cents);

    available_quantity := public.available_stock_quantity(product_row.id, cart_row.variant_id);

    if cart_row.quantity > available_quantity then
      raise exception 'Estoque insuficiente para "%" no momento (disponível: %).', 
        product_row.name, available_quantity;
    end if;

    subtotal := subtotal + (unit_price * cart_row.quantity);
  end loop;

  if subtotal <= 0 then
    raise exception 'O total do pedido precisa ser maior que zero para Pix manual.';
  end if;

  -- Frete conforme a regra configurada, congelado no pedido.
  -- "A combinar": shipping_cents fica 0 porque ainda não existe
  -- valor — a tela avisa que o frete é combinado antes do Pix e
  -- não está incluído no total dos produtos.
  shipping_value := case coalesce(settings.shipping_mode, 'to_arrange')
    when 'fixed' then coalesce(settings.shipping_fixed_cents, 0)
    else 0
  end;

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
    expires_at,
    shipping_mode,
    preparation_estimate_text,
    delivery_estimate_text
  )
  values (
    auth.uid(),
    'pending_payment',
    subtotal,
    shipping_value,
    0,
    subtotal + shipping_value,
    order_currency,
    clean_address,
    request_code,
    'manual_whatsapp',
    expires_at,
    coalesce(settings.shipping_mode, 'to_arrange'),
    settings.preparation_estimate_text,
    settings.delivery_estimate_text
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
    'order', (to_jsonb(created_order) - 'admin_notes' - 'shipping_address_history'),
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'items', items_json,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

grant execute on function public.create_shop_whatsapp_order(jsonb) to authenticated;

-- ------------------------------------------------------------
-- 8) "Já paguei": comprador avisa, dono confere na conta
--    Não libera nada, não confirma Pix. Idempotente.
-- ------------------------------------------------------------

create or replace function public.report_manual_pix_paid(
  target_payment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  payment public.payments;
  buyer_username text;
  item_label text;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para avisar o pagamento.';
  end if;

  select * into payment
  from public.payments
  where id = target_payment_id
  for update;

  if not found or payment.user_id is distinct from auth.uid() then
    raise exception 'Solicitação não encontrada.';
  end if;

  if payment.provider <> 'manual_whatsapp' then
    raise exception 'Este aviso vale somente para Pix manual por WhatsApp.';
  end if;

  if payment.status = 'approved' then
    return jsonb_build_object(
      'payment', (to_jsonb(payment) - 'raw_event'),
      'already_confirmed', true,
      'already_reported', payment.buyer_paid_reported_at is not null
    );
  end if;

  if payment.status <> 'pending' then
    raise exception 'Esta solicitação já foi encerrada. Se você pagou, fale com a Movah no WhatsApp de vendas com o código % e o comprovante.', payment.request_code;
  end if;

  if payment.pix_expires_at is not null and payment.pix_expires_at <= now() then
    perform public.expire_manual_pix_requests();
    select * into payment from public.payments where id = target_payment_id;
    return jsonb_build_object(
      'payment', (to_jsonb(payment) - 'raw_event'),
      'expired', true,
      'already_reported', false
    );
  end if;

  if payment.buyer_paid_reported_at is not null then
    return jsonb_build_object(
      'payment', (to_jsonb(payment) - 'raw_event'),
      'already_reported', true
    );
  end if;

  update public.payments
  set buyer_paid_reported_at = now(),
      buyer_paid_reported_by = auth.uid()
  where id = payment.id
  returning * into payment;

  select username into buyer_username from public.profiles where id = auth.uid();
  if payment.program_id is not null then
    select 'programa "' || title || '"' into item_label
    from public.training_programs where id = payment.program_id;
  elsif payment.order_id is not null then
    select 'pedido da loja: ' || string_agg(quantity || '× ' || product_name, ', ')
      into item_label
    from public.order_items where order_id = payment.order_id;
  end if;

  perform public.notify_admins(
    'admin_pix_reported',
    'admin_order',
    payment.id,
    auth.uid(),
    'Comprador avisou que pagou: ' || coalesce(item_label, 'compra')
      || ' — ' || public.format_brl(payment.amount_cents)
      || coalesce(', código ' || payment.request_code, '')
      || coalesce(' (@' || buyer_username || ')', '')
      || '. Confira o Pix na conta antes de confirmar.'
  );

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'buyer_reported_pix_paid',
    'payment',
    payment.id,
    jsonb_build_object(
      'request_code', payment.request_code,
      'amount_cents', payment.amount_cents,
      'order_id', payment.order_id,
      'program_id', payment.program_id
    )
  );

  return jsonb_build_object(
    'payment', (to_jsonb(payment) - 'raw_event'),
    'already_reported', false
  );
end;
$$;

revoke all on function public.report_manual_pix_paid(uuid) from public, anon;
grant execute on function public.report_manual_pix_paid(uuid) to authenticated;

-- ------------------------------------------------------------
-- 9) Comprador cancela a própria solicitação pendente
--    Libera a reserva (pedido sai de pending_payment) e
--    notifica o dono. Idempotente para cancelamento repetido.
-- ------------------------------------------------------------

create or replace function public.cancel_my_manual_pix_request(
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
  final_reason text;
  buyer_username text;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para cancelar.';
  end if;

  if clean_reason is not null and char_length(clean_reason) > 300 then
    raise exception 'O motivo está longo demais.';
  end if;

  select * into payment
  from public.payments
  where id = target_payment_id
  for update;

  if not found or payment.user_id is distinct from auth.uid() then
    raise exception 'Solicitação não encontrada.';
  end if;

  if payment.provider <> 'manual_whatsapp' then
    raise exception 'Este cancelamento vale somente para Pix manual por WhatsApp.';
  end if;

  if payment.status = 'approved' then
    raise exception 'Esta compra já foi confirmada pela Movah e não pode ser cancelada por aqui. Para desistir, fale com a Movah no WhatsApp de vendas (arrependimento em até 7 dias, conforme os Termos).';
  end if;

  if payment.status = 'cancelled' then
    return jsonb_build_object(
      'payment', (to_jsonb(payment) - 'raw_event'),
      'already_closed', true
    );
  end if;

  if payment.status <> 'pending' then
    return jsonb_build_object(
      'payment', (to_jsonb(payment) - 'raw_event'),
      'already_closed', true
    );
  end if;

  if payment.pix_expires_at is not null and payment.pix_expires_at <= now() then
    perform public.expire_manual_pix_requests();
    select * into payment from public.payments where id = target_payment_id;
    return jsonb_build_object(
      'payment', (to_jsonb(payment) - 'raw_event'),
      'expired', true,
      'already_closed', true
    );
  end if;

  final_reason := 'Cancelado pelo comprador.'
    || case when clean_reason is not null then ' Motivo: ' || clean_reason else '' end;

  update public.payments
  set status = 'cancelled',
      cancelled_by = auth.uid(),
      cancelled_at = now(),
      cancellation_reason = final_reason
  where id = payment.id
  returning * into payment;

  if payment.order_id is not null then
    update public.orders
    set status = 'cancelled',
        fulfillment_status = 'cancelled',
        cancelled_by = auth.uid(),
        cancelled_at = now(),
        cancellation_reason = final_reason
    where id = payment.order_id
      and status = 'pending_payment';
  end if;

  select username into buyer_username from public.profiles where id = auth.uid();

  perform public.notify_admins(
    'admin_buyer_cancelled',
    'admin_order',
    payment.id,
    auth.uid(),
    'Comprador cancelou a solicitação ' || coalesce(payment.request_code, '')
      || ' (' || public.format_brl(payment.amount_cents) || ')'
      || coalesce(' — @' || buyer_username, '') || '.'
      || case when payment.buyer_paid_reported_at is not null
           then ' Atenção: ele tinha avisado que pagou; se o Pix caiu, combine a devolução no WhatsApp.'
           else '' end
  );

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'buyer_cancelled_manual_pix',
    'payment',
    payment.id,
    jsonb_build_object(
      'request_code', payment.request_code,
      'amount_cents', payment.amount_cents,
      'order_id', payment.order_id,
      'program_id', payment.program_id,
      'had_reported_paid', payment.buyer_paid_reported_at is not null
    )
  );

  return jsonb_build_object(
    'payment', (to_jsonb(payment) - 'raw_event'),
    'already_closed', false
  );
end;
$$;

revoke all on function public.cancel_my_manual_pix_request(uuid, text) from public, anon;
grant execute on function public.cancel_my_manual_pix_request(uuid, text) to authenticated;

-- ------------------------------------------------------------
-- 10) Corrigir endereço enquanto o pedido está pendente
--     Histórico (endereço anterior + data) fica para o dono ver
--     no Admin; o dono é notificado a cada correção.
-- ------------------------------------------------------------

create or replace function public.update_my_order_shipping_address(
  target_order_id uuid,
  shipping_address_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target_order public.orders;
  clean_address jsonb;
  buyer_username text;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para corrigir o endereço.';
  end if;

  select * into target_order
  from public.orders
  where id = target_order_id
  for update;

  if not found or target_order.user_id is distinct from auth.uid() then
    raise exception 'Pedido não encontrado.';
  end if;

  if target_order.purchase_channel <> 'manual_whatsapp'
     or target_order.status <> 'pending_payment' then
    raise exception 'O endereço só pode ser corrigido enquanto o pedido aguarda o Pix. Depois da confirmação, fale com a Movah no WhatsApp de vendas.';
  end if;

  if target_order.expires_at is not null and target_order.expires_at <= now() then
    perform public.expire_manual_pix_requests();
    raise exception 'Este pedido expirou e o endereço não pode mais ser corrigido. Faça uma nova solicitação se quiser comprar.';
  end if;

  clean_address := public.validate_shipping_address(shipping_address_input);

  if clean_address = target_order.shipping_address then
    return jsonb_build_object(
      'order', (to_jsonb(target_order) - 'admin_notes' - 'shipping_address_history'),
      'unchanged', true
    );
  end if;

  update public.orders
  set shipping_address_history = shipping_address_history || jsonb_build_array(
        jsonb_build_object(
          'previous_address', target_order.shipping_address,
          'corrected_at', now(),
          'corrected_by', auth.uid()
        )
      ),
      shipping_address = clean_address,
      shipping_address_updated_at = now(),
      address_correction_count = address_correction_count + 1
  where id = target_order.id
  returning * into target_order;

  select username into buyer_username from public.profiles where id = auth.uid();

  perform public.notify_admins(
    'admin_address_corrected',
    'admin_order',
    target_order.id,
    auth.uid(),
    'Comprador corrigiu o endereço de entrega do pedido '
      || coalesce(target_order.request_code, '')
      || coalesce(' (@' || buyer_username || ')', '')
      || '. Confira o endereço novo no Admin antes de enviar.'
  );

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'buyer_address_correction',
    'order',
    target_order.id,
    jsonb_build_object(
      'request_code', target_order.request_code,
      'correction_number', target_order.address_correction_count
    )
  );

  return jsonb_build_object(
    'order', (to_jsonb(target_order) - 'admin_notes' - 'shipping_address_history'),
    'unchanged', false
  );
end;
$$;

revoke all on function public.update_my_order_shipping_address(uuid, jsonb) from public, anon;
grant execute on function public.update_my_order_shipping_address(uuid, jsonb) to authenticated;

-- ------------------------------------------------------------
-- 11) Carrinho: banco impõe estoque disponível
--     Esgotado ou acima do disponível (com reservas) não entra,
--     nem por clique, nem por chamada direta à tabela.
-- ------------------------------------------------------------

create or replace function public.validate_cart_item_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  product_row public.products;
  variant_row public.product_variants;
  available_quantity integer;
begin
  select * into product_row from public.products where id = new.product_id;
  if not found or product_row.status <> 'active' then
    raise exception 'Este produto não está mais disponível na loja.';
  end if;

  if new.variant_id is not null then
    select * into variant_row
    from public.product_variants
    where id = new.variant_id and product_id = new.product_id;
    if not found or not variant_row.is_active then
      raise exception 'Esta opção do produto não está mais disponível.';
    end if;
  elsif exists (
    select 1 from public.product_variants
    where product_id = new.product_id and is_active
  ) then
    raise exception 'Escolha a opção do produto "%" antes de colocar no carrinho.', product_row.name;
  end if;

  available_quantity := public.available_stock_quantity(new.product_id, new.variant_id);

  if available_quantity <= 0 then
    raise exception '"%" está esgotado no momento (estoque reservado por pedidos aguardando Pix conta como indisponível).', product_row.name;
  end if;

  if new.quantity > available_quantity then
    raise exception 'Quantidade maior que o estoque disponível de "%" (disponível: %).', product_row.name, available_quantity;
  end if;

  return new;
end;
$$;

revoke all on function public.validate_cart_item_stock() from public, anon, authenticated;

drop trigger if exists validate_cart_item_stock_trigger on public.cart_items;
create trigger validate_cart_item_stock_trigger
  before insert or update of quantity, product_id, variant_id, user_id
  on public.cart_items
  for each row execute function public.validate_cart_item_stock();

-- Produto/variação/foto arquivados continuam legíveis somente
-- para quem já tem o item no carrinho (para aparecer como
-- indisponível e removível, nunca sumir ou virar R$ 0,00).
drop policy if exists products_select on public.products;
create policy products_select on public.products for select to authenticated
  using (
    status = 'active'
    or public.is_platform_admin()
    or exists (
      select 1 from public.cart_items ci
      where ci.product_id = products.id and ci.user_id = auth.uid()
    )
  );

drop policy if exists product_variants_select on public.product_variants;
create policy product_variants_select on public.product_variants for select to authenticated
  using (
    public.is_platform_admin()
    or (is_active and exists (
      select 1 from public.products p
      where p.id = product_id and p.status = 'active'
    ))
    or exists (
      select 1 from public.cart_items ci
      where ci.variant_id = product_variants.id and ci.user_id = auth.uid()
    )
  );

drop policy if exists product_images_select on public.product_images;
create policy product_images_select on public.product_images for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.products p
      where p.id = product_id and p.status = 'active'
    )
    or exists (
      select 1 from public.cart_items ci
      where ci.product_id = product_images.product_id and ci.user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- 12) Expiração automática (pg_cron quando disponível)
--     Sem pg_cron, a tela mostra expirado pelo relógio e a
--     limpeza roda ao abrir Minhas compras/Admin e ao criar
--     nova solicitação. Com pg_cron, o banco expira sozinho
--     a cada 10 minutos, sem depender de clique.
-- ------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('movah-expire-manual-pix');
    exception when others then
      null; -- ainda não existia
    end;
    perform cron.schedule(
      'movah-expire-manual-pix',
      '*/10 * * * *',
      'select public.expire_manual_pix_requests()'
    );
  end if;
exception when others then
  -- Agendar é manutenção: nunca pode derrubar a migration.
  raise notice 'pg_cron indisponível para agendar expiração: %', sqlerrm;
end;
$$;

-- ------------------------------------------------------------
-- 13) Anonimização comercial (exclusão de conta) cobre o novo
--     histórico de endereço e o aviso de pagamento.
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
      shipping_address_history = '[]'::jsonb,
      admin_notes = null
  where user_id = target_user_id;
  get diagnostics orders_count = row_count;

  update public.payments
  set user_id = null,
      raw_event = '{}'::jsonb,
      pix_qr_code = null,
      pix_copy_paste = null,
      buyer_paid_reported_by = null
  where user_id = target_user_id;
  get diagnostics payments_count = row_count;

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

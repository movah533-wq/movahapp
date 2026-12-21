-- ============================================================
-- Movah — Máquina de vendas (2026-12-21)
-- Anúncios internos oficiais (feed/stories/global), seguir o
-- perfil oficial ao cadastrar, leads no CRM e cupons de desconto
-- no Pix manual. Sem segmentação por evolução/dado de saúde.
-- Pessoa pode parar de receber ofertas. Moderador não acessa.
-- ============================================================

-- ------------------------------------------------------------
-- Preferência de ofertas (sair quando quiser)
-- ------------------------------------------------------------
create table if not exists public.offer_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  offers_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.offer_preferences enable row level security;
drop policy if exists offer_preferences_own on public.offer_preferences;
create policy offer_preferences_own on public.offer_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
grant select, insert, update, delete on public.offer_preferences to authenticated;

create or replace function public.offers_enabled_for(target_user_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select offers_enabled from public.offer_preferences where user_id = target_user_id),
    true
  );
$$;
revoke all on function public.offers_enabled_for(uuid) from public, anon, authenticated;

create or replace function public.set_offer_preference(enabled_input boolean)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa.';
  end if;
  insert into public.offer_preferences (user_id, offers_enabled)
  values (auth.uid(), coalesce(enabled_input, true))
  on conflict (user_id) do update
    set offers_enabled = excluded.offers_enabled, updated_at = now();
  return coalesce(enabled_input, true);
end;
$$;
revoke all on function public.set_offer_preference(boolean) from public, anon;
grant execute on function public.set_offer_preference(boolean) to authenticated;

-- ------------------------------------------------------------
-- Criativos (anúncios internos oficiais)
-- ------------------------------------------------------------
create table if not exists public.ad_creatives (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 140),
  body text not null default '' check (char_length(body) <= 1000),
  media_path text,
  media_type text check (media_type is null or media_type in ('image','video')),
  cover_path text,
  destination_type text not null check (destination_type in ('challenge','program','product')),
  destination_id uuid not null,
  cta_label text not null default 'Quero participar'
    check (char_length(cta_label) between 2 and 40),
  placements text[] not null default array['feed']
    check (placements <@ array['feed','stories','global'] and cardinality(placements) > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  max_impressions_per_day int not null default 3
    check (max_impressions_per_day between 1 and 20),
  is_active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table if not exists public.ad_events (
  id uuid primary key default gen_random_uuid(),
  creative_id uuid not null references public.ad_creatives(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  placement text not null check (placement in ('feed','stories','global')),
  kind text not null check (kind in ('impression','click','dismiss')),
  created_at timestamptz not null default now()
);
create index if not exists ad_events_user_creative_idx
  on public.ad_events (user_id, creative_id, kind, created_at desc);
create index if not exists ad_creatives_active_idx
  on public.ad_creatives (is_active, created_at desc);

alter table public.ad_creatives enable row level security;
alter table public.ad_events enable row level security;
drop policy if exists ad_creatives_admin on public.ad_creatives;
create policy ad_creatives_admin on public.ad_creatives
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());
drop policy if exists ad_events_admin_select on public.ad_events;
create policy ad_events_admin_select on public.ad_events
  for select to authenticated
  using (public.is_platform_admin());
grant select, insert, update, delete on public.ad_creatives to authenticated;
grant select on public.ad_events to authenticated;

-- ------------------------------------------------------------
-- Leads do CRM
-- ------------------------------------------------------------
create table if not exists public.sales_leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source_type text not null check (source_type in ('challenge','program','product')),
  source_id uuid not null,
  creative_id uuid references public.ad_creatives(id) on delete set null,
  stage text not null default 'new'
    check (stage in ('new','interested','talking','coupon_sent','bought','lost')),
  click_count int not null default 1 check (click_count > 0),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_notified_at timestamptz,
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source_type, source_id)
);
create index if not exists sales_leads_stage_idx
  on public.sales_leads (stage, last_seen_at desc);
alter table public.sales_leads enable row level security;
drop policy if exists sales_leads_admin on public.sales_leads;
create policy sales_leads_admin on public.sales_leads
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());
drop policy if exists sales_leads_select_own on public.sales_leads;
create policy sales_leads_select_own on public.sales_leads
  for select to authenticated
  using (user_id = auth.uid());
grant select, insert, update, delete on public.sales_leads to authenticated;

-- ------------------------------------------------------------
-- Cupons
-- ------------------------------------------------------------
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{2,39}$'),
  discount_type text not null check (discount_type in ('percent','fixed')),
  discount_value int not null check (discount_value > 0),
  target_type text not null default 'any'
    check (target_type in ('any','challenge','program','product')),
  target_id uuid,
  user_id uuid references public.profiles(id) on delete cascade,
  lead_id uuid references public.sales_leads(id) on delete set null,
  expires_at timestamptz,
  is_active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (discount_type <> 'percent' or discount_value between 1 and 90),
  check (target_type = 'any' or target_id is not null)
);

create table if not exists public.coupon_redemptions (
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  payment_id uuid references public.payments(id) on delete cascade,
  discount_cents int not null check (discount_cents > 0),
  created_at timestamptz not null default now(),
  primary key (coupon_id, user_id)
);

alter table public.coupons enable row level security;
alter table public.coupon_redemptions enable row level security;
drop policy if exists coupons_admin on public.coupons;
create policy coupons_admin on public.coupons
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());
drop policy if exists coupon_redemptions_admin on public.coupon_redemptions;
create policy coupon_redemptions_admin on public.coupon_redemptions
  for select to authenticated
  using (public.is_platform_admin() or user_id = auth.uid());
grant select, insert, update, delete on public.coupons to authenticated;
grant select on public.coupon_redemptions to authenticated;

alter table public.payments
  add column if not exists coupon_id uuid references public.coupons(id) on delete set null,
  add column if not exists discount_cents int not null default 0 check (discount_cents >= 0);
grant select (coupon_id, discount_cents) on public.payments to authenticated;

-- Notificação de oferta (só com ofertas ativadas, sem spam).
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'like','comment','follow','follow_request','follow_accepted','message',
    'mention','program','order','system','group','challenge','offer',
    'admin_sale','admin_report','admin_user',
    'admin_pix_reported','admin_buyer_cancelled','admin_address_corrected'
  ));

-- ------------------------------------------------------------
-- Seguir o perfil oficial ao cadastrar (configurável no Admin)
-- ------------------------------------------------------------
alter table public.platform_settings
  add column if not exists auto_follow_profile_id uuid
    references public.profiles(id) on delete set null;

create or replace function public.auto_follow_official_profile()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  official_id uuid;
begin
  select auto_follow_profile_id into official_id
  from public.platform_settings
  order by created_at limit 1;
  if official_id is null or official_id = new.id then
    return new;
  end if;
  if not exists (select 1 from public.profiles where id = official_id and is_suspended = false) then
    return new;
  end if;
  -- Um segue o outro, já aceito. A pessoa pode deixar de seguir depois.
  insert into public.follows (follower_id, following_id, status)
  values (new.id, official_id, 'accepted'), (official_id, new.id, 'accepted')
  on conflict (follower_id, following_id) do nothing;
  return new;
end;
$$;

drop trigger if exists profiles_auto_follow_official on public.profiles;
create trigger profiles_auto_follow_official
  after insert on public.profiles
  for each row execute function public.auto_follow_official_profile();

create or replace function public.admin_get_auto_follow_profile()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver esta configuração.';
  end if;
  select case when s.auto_follow_profile_id is null then null
    else jsonb_build_object(
      'id', p.id, 'username', p.username, 'display_name', p.display_name,
      'avatar_path', p.avatar_path, 'avatar_external_url', p.avatar_external_url
    ) end
  into result
  from public.platform_settings s
  left join public.profiles p on p.id = s.auto_follow_profile_id
  order by s.created_at limit 1;
  return result;
end;
$$;
revoke all on function public.admin_get_auto_follow_profile() from public, anon;
grant execute on function public.admin_get_auto_follow_profile() to authenticated;

create or replace function public.admin_set_auto_follow_profile(target_username text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  clean text := nullif(trim(coalesce(target_username, '')), '');
  target public.profiles;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode mudar esta configuração.';
  end if;
  if clean is null then
    update public.platform_settings
       set auto_follow_profile_id = null, updated_by = auth.uid(), updated_at = now();
    insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'set_auto_follow_profile', 'platform_settings',
            '00000000-0000-4000-8000-000000000001'::uuid,
            jsonb_build_object('username', null));
    return null;
  end if;
  select * into target from public.profiles
   where lower(username) = lower(regexp_replace(clean, '^@', ''));
  if not found or target.is_suspended then
    raise exception 'Perfil não encontrado ou suspenso. Confira o @usuário.';
  end if;
  update public.platform_settings
     set auto_follow_profile_id = target.id, updated_by = auth.uid(), updated_at = now();
  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'set_auto_follow_profile', 'profile', target.id,
          jsonb_build_object('username', target.username));
  return jsonb_build_object(
    'id', target.id, 'username', target.username, 'display_name', target.display_name,
    'avatar_path', target.avatar_path, 'avatar_external_url', target.avatar_external_url
  );
end;
$$;
revoke all on function public.admin_set_auto_follow_profile(text) from public, anon;
grant execute on function public.admin_set_auto_follow_profile(text) to authenticated;

-- ------------------------------------------------------------
-- Interesse vira lead (sem duplicar; atualiza o mesmo card)
-- ------------------------------------------------------------
create or replace function public.sales_source_title(source_type_input text, source_id_input uuid)
returns text
language sql stable security definer set search_path = public as $$
  select case source_type_input
    when 'challenge' then (select title from public.challenges where id = source_id_input)
    when 'program' then (select title from public.training_programs where id = source_id_input)
    when 'product' then (select name from public.products where id = source_id_input)
  end;
$$;
revoke all on function public.sales_source_title(text, uuid) from public, anon, authenticated;

create or replace function public.user_already_has_source(
  target_user_id uuid, source_type_input text, source_id_input uuid
)
returns boolean
language sql stable security definer set search_path = public as $$
  select case source_type_input
    when 'challenge' then exists (
      select 1 from public.challenge_participants
      where challenge_id = source_id_input and user_id = target_user_id and status = 'active')
    when 'program' then exists (
      select 1 from public.program_enrollments
      where program_id = source_id_input and user_id = target_user_id and status = 'active')
    when 'product' then exists (
      select 1 from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where oi.product_id = source_id_input and o.user_id = target_user_id
        and o.status in ('paid','processing','shipped','delivered'))
    else false
  end;
$$;
revoke all on function public.user_already_has_source(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.record_sales_interest(
  source_type_input text,
  source_id_input uuid,
  creative_id_input uuid default null,
  event_kind_input text default 'view'
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  lead_row public.sales_leads;
begin
  if auth.uid() is null or not public.current_user_active() then
    return jsonb_build_object('lead', false);
  end if;
  -- Admin mexendo no próprio app não vira lead.
  if public.is_platform_admin() then
    return jsonb_build_object('lead', false);
  end if;
  if source_type_input not in ('challenge','program','product')
     or public.sales_source_title(source_type_input, source_id_input) is null then
    return jsonb_build_object('lead', false);
  end if;
  if public.user_already_has_source(auth.uid(), source_type_input, source_id_input) then
    return jsonb_build_object('lead', false, 'already_has', true);
  end if;

  insert into public.sales_leads (
    user_id, source_type, source_id, creative_id, stage, click_count
  ) values (
    auth.uid(), source_type_input, source_id_input, creative_id_input,
    case when event_kind_input = 'click' then 'new' else 'interested' end, 1
  )
  on conflict (user_id, source_type, source_id) do update
    set click_count = public.sales_leads.click_count + 1,
        last_seen_at = now(),
        updated_at = now(),
        creative_id = coalesce(excluded.creative_id, public.sales_leads.creative_id),
        stage = case
          when public.sales_leads.stage = 'bought' then 'bought'
          when public.sales_leads.stage = 'lost' then 'interested'
          when public.sales_leads.stage = 'new' and event_kind_input = 'view' then 'interested'
          else public.sales_leads.stage
        end
  returning * into lead_row;

  return jsonb_build_object('lead', true, 'lead_id', lead_row.id, 'stage', lead_row.stage);
end;
$$;
revoke all on function public.record_sales_interest(text, uuid, uuid, text) from public, anon;
grant execute on function public.record_sales_interest(text, uuid, uuid, text) to authenticated;

-- ------------------------------------------------------------
-- Anúncios para exibir (frequência com bom senso + opt-out)
-- ------------------------------------------------------------
create or replace function public.get_ads(placement_input text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if auth.uid() is null or not public.current_user_active() then
    return '[]'::jsonb;
  end if;
  if placement_input not in ('feed','stories','global') then
    return '[]'::jsonb;
  end if;
  if not public.offers_enabled_for(auth.uid()) then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(row_data order by sort_created desc), '[]'::jsonb)
    into result
  from (
    select
      (to_jsonb(a) || jsonb_build_object(
        'destination_title', public.sales_source_title(a.destination_type, a.destination_id),
        'impressions_today', (
          select count(*) from public.ad_events e
          where e.creative_id = a.id and e.user_id = auth.uid()
            and e.kind = 'impression'
            and e.created_at >= date_trunc('day', now())
        )
      )) as row_data,
      a.created_at as sort_created
    from public.ad_creatives a
    where a.is_active
      and placement_input = any(a.placements)
      and (a.starts_at is null or a.starts_at <= now())
      and (a.ends_at is null or a.ends_at > now())
      and public.sales_source_title(a.destination_type, a.destination_id) is not null
      and not public.user_already_has_source(auth.uid(), a.destination_type, a.destination_id)
      and (
        select count(*) from public.ad_events e
        where e.creative_id = a.id and e.user_id = auth.uid()
          and e.kind = 'impression'
          and e.created_at >= date_trunc('day', now())
      ) < a.max_impressions_per_day
      and not exists (
        select 1 from public.ad_events e
        where e.creative_id = a.id and e.user_id = auth.uid()
          and e.kind = 'dismiss'
          and e.created_at >= date_trunc('day', now())
      )
  ) rows;
  return result;
end;
$$;
revoke all on function public.get_ads(text) from public, anon;
grant execute on function public.get_ads(text) to authenticated;

create or replace function public.record_ad_event(
  creative_id_input uuid,
  placement_input text,
  kind_input text
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  creative public.ad_creatives;
begin
  if auth.uid() is null or not public.current_user_active() then
    return jsonb_build_object('ok', false);
  end if;
  if placement_input not in ('feed','stories','global')
     or kind_input not in ('impression','click','dismiss') then
    return jsonb_build_object('ok', false);
  end if;
  select * into creative from public.ad_creatives where id = creative_id_input;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  -- Impressão repetida em poucos minutos não conta de novo.
  if kind_input = 'impression' and exists (
    select 1 from public.ad_events
    where creative_id = creative.id and user_id = auth.uid()
      and placement = placement_input and kind = 'impression'
      and created_at > now() - interval '30 minutes'
  ) then
    return jsonb_build_object('ok', true, 'deduped', true);
  end if;
  insert into public.ad_events (creative_id, user_id, placement, kind)
  values (creative.id, auth.uid(), placement_input, kind_input);
  if kind_input = 'click' then
    perform public.record_sales_interest(
      creative.destination_type, creative.destination_id, creative.id, 'click'
    );
  end if;
  return jsonb_build_object(
    'ok', true,
    'destination_type', creative.destination_type,
    'destination_id', creative.destination_id
  );
end;
$$;
revoke all on function public.record_ad_event(uuid, text, text) from public, anon;
grant execute on function public.record_ad_event(uuid, text, text) to authenticated;

-- ------------------------------------------------------------
-- CRM: listar leads, mudar etapa, notificar, gerar cupom
-- ------------------------------------------------------------
create or replace function public.admin_list_leads(p_limit integer default 300)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver os leads.';
  end if;
  select coalesce(jsonb_agg(row_data order by sort_seen desc), '[]'::jsonb)
    into result
  from (
    select
      (to_jsonb(l) || jsonb_build_object(
        'source_title', public.sales_source_title(l.source_type, l.source_id),
        'creative_title', (select title from public.ad_creatives where id = l.creative_id),
        'offers_enabled', public.offers_enabled_for(l.user_id),
        'user', jsonb_build_object(
          'id', p.id, 'username', p.username, 'display_name', p.display_name,
          'avatar_path', p.avatar_path, 'avatar_external_url', p.avatar_external_url
        )
      )) as row_data,
      l.last_seen_at as sort_seen
    from public.sales_leads l
    join public.profiles p on p.id = l.user_id
    order by l.last_seen_at desc
    limit greatest(1, least(coalesce(p_limit, 300), 1000))
  ) rows;
  return result;
end;
$$;
revoke all on function public.admin_list_leads(integer) from public, anon;
grant execute on function public.admin_list_leads(integer) to authenticated;

create or replace function public.admin_update_lead(
  target_lead_id uuid,
  stage_input text default null,
  notes_input text default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  lead_row public.sales_leads;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode mexer nos leads.';
  end if;
  if stage_input is not null
     and stage_input not in ('new','interested','talking','coupon_sent','bought','lost') then
    raise exception 'Etapa inválida.';
  end if;
  update public.sales_leads
     set stage = coalesce(stage_input, stage),
         notes = coalesce(left(notes_input, 2000), notes),
         updated_at = now()
   where id = target_lead_id
  returning * into lead_row;
  if not found then
    raise exception 'Lead não encontrado.';
  end if;
  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'update_sales_lead', 'sales_lead', lead_row.id,
          jsonb_build_object('stage', lead_row.stage));
  return to_jsonb(lead_row);
end;
$$;
revoke all on function public.admin_update_lead(uuid, text, text) from public, anon;
grant execute on function public.admin_update_lead(uuid, text, text) to authenticated;

create or replace function public.admin_notify_lead(
  target_lead_id uuid,
  message_input text
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  lead_row public.sales_leads;
  clean text := nullif(trim(coalesce(message_input, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode notificar leads.';
  end if;
  if clean is null or char_length(clean) > 500 then
    raise exception 'Escreva uma mensagem curta (até 500 caracteres).';
  end if;
  select * into lead_row from public.sales_leads where id = target_lead_id for update;
  if not found then
    raise exception 'Lead não encontrado.';
  end if;
  if not public.offers_enabled_for(lead_row.user_id) then
    return jsonb_build_object('sent', false, 'reason', 'offers_disabled');
  end if;
  if lead_row.last_notified_at is not null
     and lead_row.last_notified_at > now() - interval '24 hours' then
    raise exception 'Você já avisou esta pessoa nas últimas 24 horas. Espere um pouco para não virar spam.';
  end if;
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  values (lead_row.user_id, auth.uid(), 'offer', lead_row.source_type, lead_row.source_id, clean);
  update public.sales_leads
     set last_notified_at = now(),
         stage = case when stage in ('new','interested') then 'talking' else stage end,
         updated_at = now()
   where id = lead_row.id;
  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'notify_sales_lead', 'sales_lead', lead_row.id,
          jsonb_build_object('message', clean));
  return jsonb_build_object('sent', true);
end;
$$;
revoke all on function public.admin_notify_lead(uuid, text) from public, anon;
grant execute on function public.admin_notify_lead(uuid, text) to authenticated;

create or replace function public.generate_coupon_code()
returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  candidate text;
  alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  i int;
begin
  loop
    candidate := 'MOVAH-';
    for i in 1..6 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.coupons c where c.code = candidate);
  end loop;
  return candidate;
end;
$$;
revoke all on function public.generate_coupon_code() from public, anon, authenticated;

create or replace function public.admin_create_coupon(
  discount_type_input text,
  discount_value_input integer,
  target_type_input text default 'any',
  target_id_input uuid default null,
  target_user_id uuid default null,
  lead_id_input uuid default null,
  valid_days_input integer default 7,
  code_input text default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  coupon_row public.coupons;
  lead_row public.sales_leads;
  clean_code text := nullif(upper(trim(coalesce(code_input, ''))), '');
  notified boolean := false;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode criar cupom.';
  end if;
  if discount_type_input not in ('percent','fixed') or coalesce(discount_value_input, 0) <= 0 then
    raise exception 'Informe o desconto do cupom.';
  end if;
  if discount_type_input = 'percent' and discount_value_input > 90 then
    raise exception 'Desconto em porcentagem vai até 90%%.';
  end if;
  if target_type_input not in ('any','challenge','program','product') then
    raise exception 'Destino do cupom inválido.';
  end if;
  if target_type_input <> 'any'
     and public.sales_source_title(target_type_input, target_id_input) is null then
    raise exception 'Destino do cupom não encontrado.';
  end if;

  if lead_id_input is not null then
    select * into lead_row from public.sales_leads where id = lead_id_input for update;
    if not found then
      raise exception 'Lead não encontrado.';
    end if;
    target_user_id := coalesce(target_user_id, lead_row.user_id);
    if target_type_input = 'any' then
      target_type_input := lead_row.source_type;
      target_id_input := lead_row.source_id;
    end if;
  end if;

  insert into public.coupons (
    code, discount_type, discount_value, target_type, target_id,
    user_id, lead_id, expires_at, created_by
  ) values (
    coalesce(clean_code, public.generate_coupon_code()),
    discount_type_input, discount_value_input, target_type_input, target_id_input,
    target_user_id, lead_id_input,
    case when coalesce(valid_days_input, 0) > 0
      then now() + make_interval(days => valid_days_input) end,
    auth.uid()
  )
  returning * into coupon_row;

  if lead_row.id is not null then
    update public.sales_leads
       set stage = case when stage = 'bought' then stage else 'coupon_sent' end,
           updated_at = now()
     where id = lead_row.id;
    if public.offers_enabled_for(lead_row.user_id)
       and (lead_row.last_notified_at is null
            or lead_row.last_notified_at <= now() - interval '1 hour') then
      insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        lead_row.user_id, auth.uid(), 'offer', lead_row.source_type, lead_row.source_id,
        'Você ganhou um cupom da Movah: ' || coupon_row.code || ' (' ||
        case when coupon_row.discount_type = 'percent'
          then coupon_row.discount_value || '% de desconto'
          else public.format_brl(coupon_row.discount_value) || ' de desconto' end ||
        ') para ' || coalesce(public.sales_source_title(lead_row.source_type, lead_row.source_id), 'sua compra') ||
        case when coupon_row.expires_at is not null
          then ', válido até ' || to_char(coupon_row.expires_at at time zone 'America/Sao_Paulo', 'DD/MM') || '.'
          else '.' end ||
        ' Use o código na hora de entrar/comprar.'
      );
      update public.sales_leads set last_notified_at = now() where id = lead_row.id;
      notified := true;
    end if;
  end if;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'create_coupon', 'coupon', coupon_row.id,
          jsonb_build_object(
            'code', coupon_row.code,
            'discount_type', coupon_row.discount_type,
            'discount_value', coupon_row.discount_value,
            'target_type', coupon_row.target_type,
            'target_id', coupon_row.target_id,
            'user_id', coupon_row.user_id,
            'lead_id', coupon_row.lead_id
          ));

  return jsonb_build_object('coupon', to_jsonb(coupon_row), 'notified', notified);
end;
$$;
revoke all on function public.admin_create_coupon(text, integer, text, uuid, uuid, uuid, integer, text) from public, anon;
grant execute on function public.admin_create_coupon(text, integer, text, uuid, uuid, uuid, integer, text) to authenticated;

create or replace function public.admin_list_coupons(p_limit integer default 100)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver os cupons.';
  end if;
  select coalesce(jsonb_agg(row_data order by sort_created desc), '[]'::jsonb)
    into result
  from (
    select
      (to_jsonb(c) || jsonb_build_object(
        'target_title', case when c.target_type = 'any' then 'Qualquer compra'
          else public.sales_source_title(c.target_type, c.target_id) end,
        'username', (select username from public.profiles where id = c.user_id),
        'redemptions', (select count(*) from public.coupon_redemptions r where r.coupon_id = c.id)
      )) as row_data,
      c.created_at as sort_created
    from public.coupons c
    order by c.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) rows;
  return result;
end;
$$;
revoke all on function public.admin_list_coupons(integer) from public, anon;
grant execute on function public.admin_list_coupons(integer) to authenticated;

-- ------------------------------------------------------------
-- Aplicar cupom (uso único por pessoa, preço final certo)
-- ------------------------------------------------------------
create or replace function public.apply_coupon(
  code_input text,
  target_user_id uuid,
  target_type_input text,
  target_id_input uuid,
  eligible_cents integer
)
returns table (coupon_id uuid, discount_cents integer)
language plpgsql security definer set search_path = public as $$
declare
  coupon_row public.coupons;
  clean text := nullif(upper(trim(coalesce(code_input, ''))), '');
  discount integer;
begin
  if clean is null then
    return query select null::uuid, 0;
    return;
  end if;
  select * into coupon_row from public.coupons where code = clean for update;
  if not found or not coupon_row.is_active then
    raise exception 'Cupom não encontrado ou desativado. Confira o código.';
  end if;
  if coupon_row.expires_at is not null and coupon_row.expires_at <= now() then
    raise exception 'Este cupom já venceu.';
  end if;
  if coupon_row.user_id is not null and coupon_row.user_id <> target_user_id then
    raise exception 'Este cupom foi feito para outra pessoa.';
  end if;
  if coupon_row.target_type <> 'any'
     and (coupon_row.target_type <> target_type_input
          or coupon_row.target_id is distinct from target_id_input) then
    raise exception 'Este cupom vale para outra compra.';
  end if;
  if exists (
    select 1 from public.coupon_redemptions r
    where r.coupon_id = coupon_row.id and r.user_id = target_user_id
  ) then
    raise exception 'Você já usou este cupom.';
  end if;
  if coalesce(eligible_cents, 0) <= 0 then
    raise exception 'Este cupom não se aplica a esta compra.';
  end if;
  discount := case coupon_row.discount_type
    when 'percent' then floor(eligible_cents * coupon_row.discount_value / 100.0)::integer
    else coupon_row.discount_value
  end;
  -- Preço final nunca zera no Pix manual: fica pelo menos R$ 1,00.
  discount := least(discount, greatest(eligible_cents - 100, 0));
  if discount <= 0 then
    raise exception 'Este cupom não gera desconto nesta compra.';
  end if;
  return query select coupon_row.id, discount;
end;
$$;
revoke all on function public.apply_coupon(text, uuid, text, uuid, integer) from public, anon, authenticated;

-- Comprou, o lead fecha como vendido. Cancelou/expirou/reembolsou,
-- o cupom volta a ficar livre para a pessoa.
create or replace function public.sales_lead_on_payment_change()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved'
     and new.user_id is not null then
    if new.challenge_id is not null then
      update public.sales_leads set stage = 'bought', updated_at = now()
       where user_id = new.user_id and source_type = 'challenge' and source_id = new.challenge_id;
    end if;
    if new.program_id is not null then
      update public.sales_leads set stage = 'bought', updated_at = now()
       where user_id = new.user_id and source_type = 'program' and source_id = new.program_id;
    end if;
    if new.order_id is not null then
      update public.sales_leads l set stage = 'bought', updated_at = now()
       where l.user_id = new.user_id and l.source_type = 'product'
         and exists (select 1 from public.order_items oi
                      where oi.order_id = new.order_id and oi.product_id = l.source_id);
    end if;
  end if;
  if new.status in ('cancelled','expired','refunded','rejected','charged_back')
     and old.status is distinct from new.status then
    delete from public.coupon_redemptions where payment_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists payments_sales_lead_change on public.payments;
create trigger payments_sales_lead_change
  after update of status on public.payments
  for each row execute function public.sales_lead_on_payment_change();

-- ------------------------------------------------------------
-- Mídia do criativo: program-media/ads/{creative_id}/arquivo
-- ------------------------------------------------------------
create or replace function public.storage_can_read(bucket text, object_name text)
returns boolean language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
begin
  if auth.uid() is null then return false; end if;
  if public.is_platform_admin() and bucket in ('program-media','product-media') then return true; end if;

  if bucket = 'avatars' then
    return public.safe_uuid(parts[1]) is not null and public.can_view_basic_profile(public.safe_uuid(parts[1]));
  elsif bucket = 'post-media' then
    return public.safe_uuid(parts[2]) is not null and public.can_view_post(public.safe_uuid(parts[2]));
  elsif bucket = 'story-media' then
    return public.safe_uuid(parts[2]) is not null and public.can_view_story(public.safe_uuid(parts[2]));
  elsif bucket = 'message-media' then
    return public.safe_uuid(parts[1]) is not null and public.is_conversation_participant(public.safe_uuid(parts[1]));
  elsif bucket = 'evolution-media' then
    return exists (
      select 1 from public.evolution_entries e
      where e.photo_path = object_name and public.can_view_evolution(e.id)
    );
  elsif bucket = 'program-media' then
    if parts[1] = 'ads' then
      return public.safe_uuid(parts[2]) is not null and exists (
        select 1 from public.ad_creatives a
        where a.id = public.safe_uuid(parts[2]) and a.is_active
          and (a.starts_at is null or a.starts_at <= now())
          and (a.ends_at is null or a.ends_at > now())
      );
    elsif parts[1] = 'challenges' then
      if parts[3] = 'cover' then
        return public.safe_uuid(parts[2]) is not null and exists (
          select 1 from public.challenges c
          where c.id = public.safe_uuid(parts[2])
            and (c.status = 'published' or public.is_challenge_participant(c.id))
        );
      elsif parts[3] = 'items' then
        return public.safe_uuid(parts[2]) is not null
          and public.is_challenge_participant(public.safe_uuid(parts[2]));
      end if;
      return false;
    elsif parts[2] = 'cover' then
      return public.safe_uuid(parts[1]) is not null and exists (
        select 1 from public.training_programs p
        where p.id = public.safe_uuid(parts[1]) and p.status = 'published'
      );
    elsif parts[2] = 'lessons' then
      return public.safe_uuid(parts[3]) is not null and public.can_view_lesson_content(public.safe_uuid(parts[3]));
    end if;
    return false;
  elsif bucket = 'product-media' then
    return public.safe_uuid(parts[1]) is not null and exists (
      select 1 from public.products p
      where p.id = public.safe_uuid(parts[1]) and p.status = 'active'
    );
  end if;
  return false;
end;
$$;

notify pgrst, 'reload schema';

-- ------------------------------------------------------------
-- Compras aceitam cupom: preço final certo no Pix manual.
-- (Mesmas funções de antes, com o cupom aplicado no banco.)
-- ------------------------------------------------------------
drop function if exists public.create_program_whatsapp_request(uuid);
drop function if exists public.create_challenge_whatsapp_request(uuid);
drop function if exists public.create_shop_whatsapp_order(jsonb);

create or replace function public.create_program_whatsapp_request(
  target_program_id uuid,
  coupon_code_input text default null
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
  applied_coupon_id uuid;
  applied_discount integer := 0;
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

  select coupon_id, discount_cents into applied_coupon_id, applied_discount
  from public.apply_coupon(coupon_code_input, auth.uid(), 'program', program.id, program.price_cents);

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
    coupon_id,
    discount_cents,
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
    program.price_cents - applied_discount,
    program.currency,
    request_code,
    'manual_whatsapp',
    applied_coupon_id,
    applied_discount,
    jsonb_build_object('channel', 'whatsapp', 'program_title', program.title,
                       'coupon_discount_cents', applied_discount)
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

  if applied_coupon_id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, payment_id, discount_cents)
    values (applied_coupon_id, auth.uid(), created_payment.id, applied_discount);
  end if;

  return jsonb_build_object(
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'program_title', program.title,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

revoke all on function public.create_program_whatsapp_request(uuid, text) from public, anon;
grant execute on function public.create_program_whatsapp_request(uuid, text) to authenticated;

create or replace function public.create_challenge_whatsapp_request(target_challenge_id uuid, coupon_code_input text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  settings public.platform_settings;
  challenge_row public.challenges;
  existing_payment public.payments;
  created_payment public.payments;
  request_code text;
  applied_coupon_id uuid;
  applied_discount integer := 0;
  expires_at timestamptz := now() + interval '48 hours';
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para comprar.';
  end if;
  if not public.challenge_is_adult(auth.uid()) then
    raise exception 'Os desafios são para maiores de 18 anos. Confirme sua idade na conta para participar.';
  end if;

  settings := public.require_sales_settings();
  perform public.expire_manual_pix_requests();
  perform pg_advisory_xact_lock(hashtext('movah-pending-' || auth.uid()::text));
  perform pg_advisory_xact_lock(hashtext('movah-challenge-' || target_challenge_id::text));

  select * into challenge_row from public.challenges
   where id = target_challenge_id for share;
  if not found or challenge_row.status <> 'published' then
    raise exception 'Desafio não está disponível para compra.';
  end if;
  if challenge_row.price_cents <= 0 then
    raise exception 'Este desafio é gratuito; entre diretamente na Movah.';
  end if;
  if public.is_challenge_participant(challenge_row.id) then
    raise exception 'Você já está neste desafio.';
  end if;

  select * into existing_payment from public.payments
   where user_id = auth.uid()
     and challenge_id = challenge_row.id
     and provider = 'manual_whatsapp'
     and status = 'pending'
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object(
      'payment', (to_jsonb(existing_payment) - 'raw_event'),
      'challenge_title', challenge_row.title,
      'settings', (to_jsonb(settings) - 'updated_by'),
      'reused', true
    );
  end if;

  perform public.assert_challenge_joinable(challenge_row);
  perform public.assert_pending_request_limit(auth.uid());
  select coupon_id, discount_cents into applied_coupon_id, applied_discount
  from public.apply_coupon(coupon_code_input, auth.uid(), 'challenge', challenge_row.id, challenge_row.price_cents);
  request_code := public.generate_purchase_request_code('MOV-D');

  begin
    insert into public.payments (
      user_id, challenge_id, provider, provider_payment_id, payment_method,
      pix_expires_at, status, amount_cents, currency, request_code,
      purchase_channel, coupon_id, discount_cents, raw_event
    ) values (
      auth.uid(), challenge_row.id, 'manual_whatsapp', request_code, 'pix',
      expires_at, 'pending', challenge_row.price_cents - applied_discount, challenge_row.currency,
      request_code, 'manual_whatsapp', applied_coupon_id, applied_discount,
      jsonb_build_object('channel', 'whatsapp', 'challenge_title', challenge_row.title,
                         'coupon_discount_cents', applied_discount)
    )
    returning * into created_payment;
  exception when unique_violation then
    select * into existing_payment from public.payments
     where user_id = auth.uid()
       and challenge_id = challenge_row.id
       and provider = 'manual_whatsapp'
       and status = 'pending'
     order by created_at desc limit 1;
    if found then
      return jsonb_build_object(
        'payment', (to_jsonb(existing_payment) - 'raw_event'),
        'challenge_title', challenge_row.title,
        'settings', (to_jsonb(settings) - 'updated_by'),
        'reused', true
      );
    end if;
    raise;
  end;

  if applied_coupon_id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, payment_id, discount_cents)
    values (applied_coupon_id, auth.uid(), created_payment.id, applied_discount);
  end if;

  return jsonb_build_object(
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'challenge_title', challenge_row.title,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

revoke all on function public.create_challenge_whatsapp_request(uuid, text) from public, anon;
grant execute on function public.create_challenge_whatsapp_request(uuid, text) to authenticated;

create or replace function public.create_shop_whatsapp_order(
  shipping_address_input jsonb,
  coupon_code_input text default null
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
  applied_coupon_id uuid;
  applied_discount integer := 0;
  coupon_target_type text;
  coupon_target_id uuid;
  eligible_subtotal integer := 0;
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

  select target_type, target_id into coupon_target_type, coupon_target_id
  from public.coupons
  where code = nullif(upper(trim(coalesce(coupon_code_input, ''))), '');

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
    if coupon_target_type = 'any'
       or (coupon_target_type = 'product' and coupon_target_id = product_row.id) then
      eligible_subtotal := eligible_subtotal + (unit_price * cart_row.quantity);
    end if;
  end loop;

  if subtotal <= 0 then
    raise exception 'O total do pedido precisa ser maior que zero para Pix manual.';
  end if;

  if nullif(trim(coalesce(coupon_code_input, '')), '') is not null
     and coupon_target_type in ('challenge','program') then
    raise exception 'Este cupom vale para outra compra.';
  end if;
  select coupon_id, discount_cents into applied_coupon_id, applied_discount
  from public.apply_coupon(
    coupon_code_input, auth.uid(),
    case when coupon_target_type = 'product' then 'product' else 'any' end,
    case when coupon_target_type = 'product' then coupon_target_id end,
    eligible_subtotal
  );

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
    applied_discount,
    subtotal - applied_discount + shipping_value,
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
    coupon_id,
    discount_cents,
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
    applied_coupon_id,
    applied_discount,
    jsonb_build_object('channel', 'whatsapp', 'items', items_json,
                       'coupon_discount_cents', applied_discount)
  )
  returning * into created_payment;

  -- O carrinho virou pedido pendente: limpar evita duplicar a compra
  -- com um segundo clique. Se cancelar/expirar, a pessoa monta de novo.
  if applied_coupon_id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, payment_id, discount_cents)
    values (applied_coupon_id, auth.uid(), created_payment.id, applied_discount);
  end if;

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

revoke all on function public.create_shop_whatsapp_order(jsonb, text) from public, anon;
grant execute on function public.create_shop_whatsapp_order(jsonb, text) to authenticated;

notify pgrst, 'reload schema';

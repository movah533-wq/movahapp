-- ============================================================
-- Movah — Desafios em grupo (2026-12-21)
-- Carrossel no feed, página do desafio, dias com videoaulas,
-- receitas e tarefas, check-in, progresso, grupo do desafio e
-- ranking por participação (nunca por peso). Pago segue o Pix
-- manual por WhatsApp já existente; grátis entra direto.
-- Conteúdo só para participante ativo e admin da plataforma.
-- Moderador não cria nem edita desafio.
-- ============================================================

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 3 and 140),
  subtitle text check (subtitle is null or char_length(subtitle) <= 200),
  description text not null default '' check (char_length(description) <= 10000),
  cover_path text,
  duration_days int not null default 21 check (duration_days between 1 and 365),
  starts_on date,
  ends_on date,
  price_cents int not null default 0 check (price_cents >= 0),
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  max_participants int check (max_participants is null or max_participants > 0),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  conversation_id uuid references public.conversations(id) on delete set null,
  created_by uuid not null references public.profiles(id) on delete restrict,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create table if not exists public.challenge_days (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  day_number int not null check (day_number between 1 and 365),
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '' check (char_length(description) <= 3000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (challenge_id, day_number)
);

create table if not exists public.challenge_items (
  id uuid primary key default gen_random_uuid(),
  day_id uuid not null references public.challenge_days(id) on delete cascade,
  item_type text not null check (item_type in ('video','recipe','task','text')),
  title text not null check (char_length(title) between 1 and 180),
  body text not null default '' check (char_length(body) <= 20000),
  ingredients text not null default '' check (char_length(ingredients) <= 10000),
  preparation text not null default '' check (char_length(preparation) <= 20000),
  video_path text,
  video_cover_path text,
  image_path text,
  position int not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (day_id, position)
);

create table if not exists public.challenge_participants (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  payment_id uuid references public.payments(id) on delete set null,
  status text not null default 'active' check (status in ('active','revoked','refunded')),
  source text not null check (source in ('free','payment','admin')),
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (challenge_id, user_id),
  check (source <> 'free' or payment_id is null)
);

create table if not exists public.challenge_checkins (
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id uuid not null references public.challenge_items(id) on delete cascade,
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

create index if not exists challenges_status_created_idx
  on public.challenges (status, created_at desc);
create index if not exists challenge_days_challenge_idx
  on public.challenge_days (challenge_id, day_number);
create index if not exists challenge_items_day_idx
  on public.challenge_items (day_id, position);
create index if not exists challenge_participants_user_idx
  on public.challenge_participants (user_id, status);
create index if not exists challenge_checkins_challenge_idx
  on public.challenge_checkins (challenge_id, user_id);

-- Pagamento manual também pode ser de desafio.
alter table public.payments
  add column if not exists challenge_id uuid references public.challenges(id) on delete set null;

do $$
declare
  constraint_name text;
begin
  select conname into constraint_name
  from pg_constraint
  where conrelid = 'public.payments'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%order_id is not null%'
    and pg_get_constraintdef(oid) ilike '%program_id is not null%'
    and pg_get_constraintdef(oid) not ilike '%challenge_id%';
  if constraint_name is not null then
    execute format('alter table public.payments drop constraint %I', constraint_name);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.payments'::regclass
      and conname = 'payments_target_check'
  ) then
    alter table public.payments
      add constraint payments_target_check
      check (order_id is not null or program_id is not null or challenge_id is not null);
  end if;
end;
$$;

create unique index if not exists payments_manual_challenge_pending_unique
  on public.payments (user_id, challenge_id)
  where provider = 'manual_whatsapp' and status = 'pending' and challenge_id is not null;

grant select (challenge_id) on public.payments to authenticated;

-- Notificação própria do desafio.
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'like','comment','follow','follow_request','follow_accepted','message',
    'mention','program','order','system','group','challenge',
    'admin_sale','admin_report','admin_user',
    'admin_pix_reported','admin_buyer_cancelled','admin_address_corrected'
  ));

-- ------------------------------------------------------------
-- Ajudantes
-- ------------------------------------------------------------

create or replace function public.is_challenge_participant(target_challenge_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.challenge_participants cp
    where cp.challenge_id = target_challenge_id
      and cp.user_id = auth.uid()
      and cp.status = 'active'
  );
$$;

create or replace function public.challenge_is_adult(target_user_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_legal_consents c
    where c.user_id = target_user_id
      and (
        c.adult_declared_at is not null
        or (c.birth_date is not null
            and c.birth_date <= (current_date - interval '18 years')::date)
      )
  );
$$;

revoke all on function public.is_challenge_participant(uuid) from public, anon;
grant execute on function public.is_challenge_participant(uuid) to authenticated;
revoke all on function public.challenge_is_adult(uuid) from public, anon, authenticated;

-- Grupo do desafio: nasce na primeira entrada, dono dentro como
-- owner, participante entra junto. Reembolso/revogação tira do grupo.
create or replace function public.sync_challenge_group_member(
  target_challenge_id uuid,
  target_user_id uuid,
  should_be_member boolean
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  group_id uuid;
begin
  select * into challenge_row from public.challenges
   where id = target_challenge_id for update;
  if not found then return null; end if;
  group_id := challenge_row.conversation_id;

  if should_be_member then
    if group_id is null then
      insert into public.conversations (type, title, created_by)
      values ('group', left('Desafio: ' || challenge_row.title, 100), challenge_row.created_by)
      returning id into group_id;
      update public.challenges set conversation_id = group_id
       where id = challenge_row.id;
    end if;
    insert into public.conversation_participants (conversation_id, user_id, role)
    values (group_id, challenge_row.created_by, 'owner')
    on conflict (conversation_id, user_id) do nothing;
    if target_user_id <> challenge_row.created_by then
      insert into public.conversation_participants (conversation_id, user_id, role)
      values (group_id, target_user_id, 'member')
      on conflict (conversation_id, user_id) do nothing;
    end if;
  elsif group_id is not null and target_user_id <> challenge_row.created_by then
    delete from public.conversation_participants
     where conversation_id = group_id and user_id = target_user_id;
  end if;
  return group_id;
end;
$$;

revoke all on function public.sync_challenge_group_member(uuid, uuid, boolean)
  from public, anon, authenticated;

-- Vagas ocupadas: participantes ativos + solicitações pendentes
-- válidas (quem avisou que pagou segura a vaga até a conferência).
create or replace function public.challenge_spots_taken(target_challenge_id uuid)
returns integer
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::integer from public.challenge_participants
      where challenge_id = target_challenge_id and status = 'active')
    +
    (select count(*)::integer from public.payments
      where challenge_id = target_challenge_id
        and provider = 'manual_whatsapp'
        and status = 'pending'
        and (buyer_paid_reported_at is not null
             or pix_expires_at is null or pix_expires_at > now()));
$$;

revoke all on function public.challenge_spots_taken(uuid) from public, anon, authenticated;

create or replace function public.assert_challenge_joinable(challenge_row public.challenges)
returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if challenge_row.status <> 'published' then
    raise exception 'Este desafio não está aberto para entrada.';
  end if;
  if challenge_row.ends_on is not null and current_date > challenge_row.ends_on then
    raise exception 'Este desafio já terminou e não aceita novas entradas.';
  end if;
  if challenge_row.max_participants is not null
     and public.challenge_spots_taken(challenge_row.id) >= challenge_row.max_participants then
    raise exception 'As vagas deste desafio acabaram.';
  end if;
end;
$$;

revoke all on function public.assert_challenge_joinable(public.challenges)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------

alter table public.challenges enable row level security;
alter table public.challenge_days enable row level security;
alter table public.challenge_items enable row level security;
alter table public.challenge_participants enable row level security;
alter table public.challenge_checkins enable row level security;

drop policy if exists challenges_select on public.challenges;
create policy challenges_select on public.challenges for select to authenticated
  using (
    public.is_platform_admin()
    or status = 'published'
    or public.is_challenge_participant(id)
  );
drop policy if exists challenges_write_admin on public.challenges;
create policy challenges_write_admin on public.challenges for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- Títulos dos dias aparecem na página de apresentação; o conteúdo
-- de cada item (vídeo, receita, tarefa) é só de participante.
drop policy if exists challenge_days_select on public.challenge_days;
create policy challenge_days_select on public.challenge_days for select to authenticated
  using (
    public.is_platform_admin()
    or public.is_challenge_participant(challenge_id)
    or exists (select 1 from public.challenges c
                where c.id = challenge_id and c.status = 'published')
  );
drop policy if exists challenge_days_write_admin on public.challenge_days;
create policy challenge_days_write_admin on public.challenge_days for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists challenge_items_select on public.challenge_items;
create policy challenge_items_select on public.challenge_items for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.challenge_days d
      where d.id = day_id and public.is_challenge_participant(d.challenge_id)
    )
  );
drop policy if exists challenge_items_write_admin on public.challenge_items;
create policy challenge_items_write_admin on public.challenge_items for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists challenge_participants_select on public.challenge_participants;
create policy challenge_participants_select on public.challenge_participants
  for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());
-- Entrada é só pelas funções (grátis, Pix confirmado ou admin):
-- ninguém se insere direto, então ninguém entra sem pagar.
drop policy if exists challenge_participants_write_admin on public.challenge_participants;
create policy challenge_participants_write_admin on public.challenge_participants
  for update to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists challenge_checkins_select on public.challenge_checkins;
create policy challenge_checkins_select on public.challenge_checkins
  for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());
drop policy if exists challenge_checkins_insert_own on public.challenge_checkins;
create policy challenge_checkins_insert_own on public.challenge_checkins
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.current_user_active()
    and public.is_challenge_participant(challenge_id)
    and exists (
      select 1 from public.challenge_items i
      join public.challenge_days d on d.id = i.day_id
      where i.id = item_id and d.challenge_id = challenge_id
    )
  );
drop policy if exists challenge_checkins_delete_own on public.challenge_checkins;
create policy challenge_checkins_delete_own on public.challenge_checkins
  for delete to authenticated
  using (user_id = auth.uid());


grant select, insert, update, delete on public.challenges to authenticated;
grant select, insert, update, delete on public.challenge_days to authenticated;
grant select, insert, update, delete on public.challenge_items to authenticated;
grant select, update on public.challenge_participants to authenticated;
grant select, insert, delete on public.challenge_checkins to authenticated;

-- Desafio com participante ou solicitação não se exclui: arquiva
-- (quem pagou mantém o acesso, igual aos programas).
create or replace function public.prevent_challenge_delete_with_sales()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.challenge_participants where challenge_id = old.id)
     or exists (select 1 from public.payments where challenge_id = old.id) then
    raise exception 'Este desafio já tem participantes ou solicitações: arquive em vez de excluir (quem entrou mantém o acesso).';
  end if;
  return old;
end;
$$;

drop trigger if exists challenges_prevent_delete_with_sales on public.challenges;
create trigger challenges_prevent_delete_with_sales
  before delete on public.challenges
  for each row execute function public.prevent_challenge_delete_with_sales();

-- ------------------------------------------------------------
-- Lista para carrossel/página (com contagens reais e meu estado)
-- ------------------------------------------------------------

create or replace function public.list_challenges()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  admin boolean := public.is_platform_admin();
  result jsonb;
begin
  if me is null then
    raise exception 'Entre para ver os desafios.';
  end if;
  select coalesce(jsonb_agg(row_data order by sort_status, sort_created desc), '[]'::jsonb)
    into result
  from (
    select
      (to_jsonb(c)
        || jsonb_build_object(
          'participants_count', (
            select count(*) from public.challenge_participants cp
            where cp.challenge_id = c.id and cp.status = 'active'
          ),
          'spots_taken', public.challenge_spots_taken(c.id),
          'days_count', (
            select count(*) from public.challenge_days d where d.challenge_id = c.id
          ),
          'items_count', (
            select count(*) from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            where d.challenge_id = c.id
          ),
          'videos_count', (
            select count(*) from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            where d.challenge_id = c.id and i.item_type = 'video'
          ),
          'recipes_count', (
            select count(*) from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            where d.challenge_id = c.id and i.item_type = 'recipe'
          ),
          'tasks_count', (
            select count(*) from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            where d.challenge_id = c.id and i.item_type = 'task'
          ),
          'my_status', (
            select cp.status from public.challenge_participants cp
            where cp.challenge_id = c.id and cp.user_id = me
          ),
          'my_checkins', (
            select count(*) from public.challenge_checkins ck
            where ck.challenge_id = c.id and ck.user_id = me
          )
        )) as row_data,
      case c.status when 'published' then 0 when 'draft' then 1 else 2 end as sort_status,
      c.created_at as sort_created
    from public.challenges c
    where admin
       or c.status = 'published'
       or public.is_challenge_participant(c.id)
  ) rows;
  return result;
end;
$$;

revoke all on function public.list_challenges() from public, anon;
grant execute on function public.list_challenges() to authenticated;

-- Ranking saudável: só participação (check-ins feitos).
create or replace function public.challenge_ranking(target_challenge_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not (public.is_platform_admin() or public.is_challenge_participant(target_challenge_id)) then
    raise exception 'O ranking é só para quem está no desafio.';
  end if;
  select coalesce(jsonb_agg(row_data order by checkins desc, joined_at asc), '[]'::jsonb)
    into result
  from (
    select
      jsonb_build_object(
        'user_id', p.id,
        'username', p.username,
        'display_name', p.display_name,
        'avatar_path', p.avatar_path,
        'avatar_external_url', p.avatar_external_url,
        'checkins', count(ck.item_id),
        'joined_at', cp.joined_at
      ) as row_data,
      count(ck.item_id) as checkins,
      cp.joined_at
    from public.challenge_participants cp
    join public.profiles p on p.id = cp.user_id
    left join public.challenge_checkins ck
      on ck.challenge_id = cp.challenge_id and ck.user_id = cp.user_id
    where cp.challenge_id = target_challenge_id and cp.status = 'active'
    group by p.id, p.username, p.display_name, p.avatar_path,
             p.avatar_external_url, cp.joined_at
  ) rows;
  return result;
end;
$$;

revoke all on function public.challenge_ranking(uuid) from public, anon;
grant execute on function public.challenge_ranking(uuid) to authenticated;

-- ------------------------------------------------------------
-- Entrar: grátis direto; pago pelo Pix manual existente
-- ------------------------------------------------------------

create or replace function public.join_free_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  group_id uuid;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para participar.';
  end if;
  if not public.challenge_is_adult(auth.uid()) then
    raise exception 'Os desafios são para maiores de 18 anos. Confirme sua idade na conta para participar.';
  end if;
  perform pg_advisory_xact_lock(hashtext('movah-challenge-' || target_challenge_id::text));

  select * into challenge_row from public.challenges
   where id = target_challenge_id for share;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if challenge_row.price_cents > 0 then
    raise exception 'Este desafio é pago: a entrada é pelo Pix no WhatsApp.';
  end if;
  if public.is_challenge_participant(challenge_row.id) then
    group_id := public.sync_challenge_group_member(challenge_row.id, auth.uid(), true);
    return jsonb_build_object('already_participant', true, 'conversation_id', group_id);
  end if;
  perform public.assert_challenge_joinable(challenge_row);

  insert into public.challenge_participants
    (challenge_id, user_id, payment_id, status, source)
  values (challenge_row.id, auth.uid(), null, 'active', 'free')
  on conflict (challenge_id, user_id) do update
    set status = 'active', source = 'free', payment_id = null,
        joined_at = now(), updated_at = now();

  group_id := public.sync_challenge_group_member(challenge_row.id, auth.uid(), true);
  return jsonb_build_object('already_participant', false, 'conversation_id', group_id);
end;
$$;

revoke all on function public.join_free_challenge(uuid) from public, anon;
grant execute on function public.join_free_challenge(uuid) to authenticated;

create or replace function public.create_challenge_whatsapp_request(target_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  settings public.platform_settings;
  challenge_row public.challenges;
  existing_payment public.payments;
  created_payment public.payments;
  request_code text;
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
  request_code := public.generate_purchase_request_code('MOV-D');

  begin
    insert into public.payments (
      user_id, challenge_id, provider, provider_payment_id, payment_method,
      pix_expires_at, status, amount_cents, currency, request_code,
      purchase_channel, raw_event
    ) values (
      auth.uid(), challenge_row.id, 'manual_whatsapp', request_code, 'pix',
      expires_at, 'pending', challenge_row.price_cents, challenge_row.currency,
      request_code, 'manual_whatsapp',
      jsonb_build_object('channel', 'whatsapp', 'challenge_title', challenge_row.title)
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

  return jsonb_build_object(
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'challenge_title', challenge_row.title,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

revoke all on function public.create_challenge_whatsapp_request(uuid) from public, anon;
grant execute on function public.create_challenge_whatsapp_request(uuid) to authenticated;

-- Abrir (ou voltar para) o grupo do desafio.
create or replace function public.join_challenge_group(target_challenge_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_platform_admin() or public.is_challenge_participant(target_challenge_id)) then
    raise exception 'O grupo é só para quem está no desafio.';
  end if;
  return public.sync_challenge_group_member(target_challenge_id, auth.uid(), true);
end;
$$;

revoke all on function public.join_challenge_group(uuid) from public, anon;
grant execute on function public.join_challenge_group(uuid) to authenticated;

-- Admin adiciona/remove participante manualmente (cortesia etc.).
create or replace function public.admin_set_challenge_participant(
  target_challenge_id uuid,
  target_user_id uuid,
  make_active boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  challenge_title text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode mexer nos participantes.';
  end if;
  select title into challenge_title from public.challenges where id = target_challenge_id;
  if challenge_title is null then
    raise exception 'Desafio não encontrado.';
  end if;
  if not exists (select 1 from public.profiles where id = target_user_id and is_suspended = false) then
    raise exception 'Pessoa não encontrada ou suspensa.';
  end if;

  if make_active then
    insert into public.challenge_participants
      (challenge_id, user_id, payment_id, status, source)
    values (target_challenge_id, target_user_id, null, 'active', 'admin')
    on conflict (challenge_id, user_id) do update
      set status = 'active', updated_at = now();
    perform public.sync_challenge_group_member(target_challenge_id, target_user_id, true);
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'challenge', 'challenge', target_challenge_id,
      'Você entrou no desafio ' || challenge_title || ' na Movah. Bora participar!');
  else
    update public.challenge_participants
       set status = 'revoked', updated_at = now()
     where challenge_id = target_challenge_id and user_id = target_user_id;
    perform public.sync_challenge_group_member(target_challenge_id, target_user_id, false);
  end if;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (auth.uid(),
    case when make_active then 'challenge_add_participant' else 'challenge_remove_participant' end,
    'challenge', target_challenge_id,
    jsonb_build_object('user_id', target_user_id));

  return jsonb_build_object('active', make_active);
end;
$$;

revoke all on function public.admin_set_challenge_participant(uuid, uuid, boolean) from public, anon;
grant execute on function public.admin_set_challenge_participant(uuid, uuid, boolean) to authenticated;

-- ------------------------------------------------------------
-- Mídia do desafio no bucket program-media, caminho:
-- challenges/{challenge_id}/cover/arquivo          (capa: pública p/ publicado)
-- challenges/{challenge_id}/items/{item_id}/arquivo (só participante/admin)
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
    if parts[1] = 'challenges' then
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
-- Confirmar/reembolsar Pix manual também vale para desafio:
-- confirmar entra no desafio e no grupo; reembolsar encerra.
-- (Mesmas funções de antes, com o ramo do desafio.)
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_confirm_manual_pix(target_payment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  payment public.payments;
  target_order public.orders;
  item_row record;
  product_row public.products;
  variant_row public.product_variants;
  older_reserved integer;
  program_title text;
  challenge_title text;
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

  -- Quem avisou que pagou não expira: confirmação tardia é permitida
  -- e fica auditada (late_confirmation) mais abaixo.
  if payment.buyer_paid_reported_at is null
     and payment.pix_expires_at is not null and payment.pix_expires_at <= now() then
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
        case when payment.challenge_id is not null then 'challenge'
             when payment.program_id is not null then 'program' else 'order' end,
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

  if payment.challenge_id is not null then
    select title into challenge_title
    from public.challenges
    where id = payment.challenge_id;

    if payment.user_id is null then
      raise exception 'Comprador não existe mais; não é possível liberar o desafio.';
    end if;

    insert into public.challenge_participants (
      challenge_id, user_id, payment_id, status, source, joined_at, updated_at
    )
    values (
      payment.challenge_id, payment.user_id, payment.id, 'active', 'payment', now(), now()
    )
    on conflict (challenge_id, user_id) do update
    set payment_id = excluded.payment_id,
        status = 'active',
        source = 'payment',
        joined_at = least(public.challenge_participants.joined_at, excluded.joined_at),
        updated_at = now();

    perform public.sync_challenge_group_member(payment.challenge_id, payment.user_id, true);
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
      if target_order.shipping_mode = 'to_arrange'
         and target_order.shipping_agreed_at is null then
        raise exception 'Registre o frete combinado deste pedido antes de confirmar o Pix (pode ser R$ 0,00 se combinou frete grátis). O comprador precisa saber o total final.';
      end if;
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
          and (o.expires_at > now() or exists (
            select 1 from public.payments rp
            where rp.order_id = o.id and rp.status = 'pending'
              and rp.buyer_paid_reported_at is not null
          ))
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
      case when payment.challenge_id is not null then 'challenge'
           when payment.program_id is not null then 'program' else 'order' end,
      'payment',
      payment.id,
      case
        when payment.challenge_id is not null then
          'Pix confirmado! Você entrou no desafio ' ||
          coalesce(challenge_title, 'da Movah') || '. Código ' || payment.request_code || '.'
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
      'challenge_id', payment.challenge_id,
      'buyer_id', payment.user_id,
      'provider', payment.provider,
      'buyer_paid_reported_at', payment.buyer_paid_reported_at,
      'late_confirmation',
        payment.buyer_paid_reported_at is not null
        and payment.pix_expires_at is not null
        and payment.pix_expires_at <= now()
    )
  );

  return jsonb_build_object(
    'payment', to_jsonb(payment),
    'order', case when target_order.id is null then null else to_jsonb(target_order) end,
    'already_confirmed', false
  );
end;
$function$;

create or replace function public.admin_refund_manual_pix(
  target_payment_id uuid,
  refund_reason_input text,
  restock_input boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  payment public.payments;
  target_order public.orders;
  clean_reason text := nullif(trim(coalesce(refund_reason_input, '')), '');
  enrollment_revoked boolean := false;
  restocked boolean := false;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode reembolsar Pix manual.';
  end if;
  if clean_reason is null or char_length(clean_reason) < 3 then
    raise exception 'Informe o motivo do reembolso (ele fica registrado e aparece para o comprador).';
  end if;
  if char_length(clean_reason) > 500 then
    raise exception 'O motivo está longo demais.';
  end if;

  select * into payment from public.payments
   where id = target_payment_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.';
  end if;
  if payment.provider <> 'manual_whatsapp' then
    raise exception 'Este reembolso vale somente para Pix manual por WhatsApp.';
  end if;
  if payment.status = 'refunded' then
    return jsonb_build_object(
      'payment', to_jsonb(payment), 'already_refunded', true
    );
  end if;
  if payment.status <> 'approved' then
    raise exception 'Só pagamento já confirmado pode ser reembolsado por aqui. Solicitação pendente se cancela (tratando a devolução se o comprador avisou que pagou).';
  end if;

  if payment.program_id is not null then
    update public.program_enrollments
       set status = 'refunded',
           expires_at = now()
     where program_id = payment.program_id
       and user_id = payment.user_id
       and payment_id = payment.id
       and status = 'active';
    enrollment_revoked := found;
  end if;

  if payment.challenge_id is not null then
    update public.challenge_participants
       set status = 'refunded', updated_at = now()
     where challenge_id = payment.challenge_id
       and user_id = payment.user_id
       and payment_id = payment.id
       and status = 'active';
    if found then
      enrollment_revoked := true;
      perform public.sync_challenge_group_member(payment.challenge_id, payment.user_id, false);
    end if;
  end if;

  if payment.order_id is not null then
    select * into target_order from public.orders
     where id = payment.order_id for update;
    if found then
      if coalesce(restock_input, true)
         and target_order.stock_decremented_at is not null then
        update public.product_variants v
           set stock_quantity = v.stock_quantity + oi.quantity
          from public.order_items oi
         where oi.order_id = target_order.id
           and oi.variant_id = v.id;
        update public.products p
           set stock_quantity = p.stock_quantity + oi.quantity
          from public.order_items oi
         where oi.order_id = target_order.id
           and oi.variant_id is null
           and oi.product_id = p.id;
        restocked := true;
      end if;
      update public.orders
         set status = 'refunded',
             fulfillment_status = case
               when fulfillment_status in ('not_started', 'preparing')
                 then 'cancelled'
               else fulfillment_status
             end,
             stock_decremented_at = case
               when restocked then null else stock_decremented_at
             end
       where id = target_order.id
       returning * into target_order;
    end if;
  end if;

  update public.payments
     set status = 'refunded',
         refunded_at = now(),
         refunded_by = auth.uid(),
         refund_reason = clean_reason
   where id = payment.id
   returning * into payment;

  if payment.user_id is not null then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (
      payment.user_id, auth.uid(),
      case when payment.challenge_id is not null then 'challenge'
           when payment.program_id is not null then 'program' else 'order' end,
      'payment', payment.id,
      'Reembolso registrado pela Movah: ' || public.format_brl(payment.amount_cents)
        || ' da solicitação ' || coalesce(payment.request_code, '')
        || '. Motivo: ' || clean_reason
        || case when payment.challenge_id is not null
             then ' Sua participação no desafio foi encerrada.'
             when payment.program_id is not null
             then ' O acesso ao programa foi encerrado.'
             else ' Se o produto já foi entregue, combine a devolução no WhatsApp oficial.'
           end
    );
  end if;

  perform public.notify_admins(
    'admin_sale', 'admin_order', payment.id, auth.uid(),
    'Reembolso registrado: ' || coalesce(payment.request_code, '')
      || ' — ' || public.format_brl(payment.amount_cents)
      || '. Motivo: ' || clean_reason
  );

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'refund_manual_pix', 'payment', payment.id,
    jsonb_build_object(
      'request_code', payment.request_code,
      'amount_cents', payment.amount_cents,
      'currency', payment.currency,
      'order_id', payment.order_id,
      'program_id', payment.program_id,
      'challenge_id', payment.challenge_id,
      'buyer_id', payment.user_id,
      'reason', clean_reason,
      'enrollment_revoked', enrollment_revoked,
      'restocked', restocked
    )
  );

  return jsonb_build_object(
    'payment', to_jsonb(payment),
    'order', case when target_order.id is null then null else to_jsonb(target_order) end,
    'already_refunded', false,
    'enrollment_revoked', enrollment_revoked,
    'restocked', restocked
  );
end;
$$;

notify pgrst, 'reload schema';

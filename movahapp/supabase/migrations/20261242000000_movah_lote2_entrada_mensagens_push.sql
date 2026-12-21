-- ============================================================================
-- MOVAH — LOTE 2: entrada + mensagens/notificações/push/sons (parte do banco)
-- ============================================================================
-- 1) Push não fica na conta anterior: claim do endpoint pra conta atual.
-- 2) Participante bloqueado/suspenso não some da conversa: nome mínimo de
--    co-participante (sem abrir perfil).
-- 3) Grupo: adicionar/remover participante (dono/admin), sair transferindo
--    a posse, aviso de entrada/saída e bloqueio entre membros conferido.
-- 4) Push com a mensagem certa: notifications.message_id + disparo levando
--    o message_id (a Edge Function busca o corpo exato e o título do grupo).
-- Idempotente onde dá: pode rodar de novo sem duplicar objetos.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Claim da assinatura push deste aparelho pra conta atual
-- ----------------------------------------------------------------------------
create or replace function public.claim_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth_key text,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not public.current_user_active() then
    raise exception 'Não é possível ativar os avisos nesta conta.';
  end if;
  if p_endpoint is null or char_length(p_endpoint) not between 10 and 2000
     or p_p256dh is null or char_length(p_p256dh) not between 10 and 500
     or p_auth_key is null or char_length(p_auth_key) not between 5 and 500 then
    raise exception 'Assinatura de avisos inválida.';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key, user_agent, updated_at)
  values (me, p_endpoint, p_p256dh, p_auth_key, left(p_user_agent, 500), now())
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth_key = excluded.auth_key,
        user_agent = excluded.user_agent,
        updated_at = now();
end;
$$;

revoke all on function public.claim_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.claim_push_subscription(text, text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 2) Nome mínimo de co-participante (bloqueado/suspenso não some)
-- ----------------------------------------------------------------------------
create or replace function public.co_participant_profiles(p_user_ids uuid[])
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_path text,
  avatar_external_url text,
  is_suspended boolean,
  blocked_between boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_path,
    p.avatar_external_url,
    p.is_suspended,
    public.is_blocked_between(auth.uid(), p.id)
  from public.profiles p
  where auth.uid() is not null
    and p.id = any (coalesce(p_user_ids, '{}'::uuid[]))
    and exists (
      select 1
      from public.conversation_participants mine
      join public.conversation_participants theirs
        on theirs.conversation_id = mine.conversation_id
      where mine.user_id = auth.uid()
        and theirs.user_id = p.id
    );
$$;

revoke all on function public.co_participant_profiles(uuid[]) from public, anon;
grant execute on function public.co_participant_profiles(uuid[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 3) Grupo: adicionar/remover/sair com transferência e avisos
-- ----------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'like','comment','follow','follow_request','follow_accepted','message',
    'mention','program','order','system','group',
    'admin_sale','admin_report','admin_user',
    'admin_pix_reported','admin_buyer_cancelled','admin_address_corrected'
  ));

create or replace function public.add_group_members(p_conversation_id uuid, p_member_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  group_title text;
  members uuid[];
  member_id uuid;
begin
  if me is null or not public.current_user_active() then
    raise exception 'Não é possível adicionar pessoas nesta conta.';
  end if;
  select c.title into group_title
  from public.conversations c
  join public.conversation_participants cp
    on cp.conversation_id = c.id and cp.user_id = me and cp.role in ('owner', 'admin')
  where c.id = p_conversation_id and c.type = 'group';
  if group_title is null then
    raise exception 'Só o dono ou admin do grupo pode adicionar pessoas.';
  end if;

  select array_agg(distinct candidate) into members
  from unnest(coalesce(p_member_ids, '{}'::uuid[])) as candidate
  where candidate is not null
    and candidate <> me
    and not exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = p_conversation_id and cp.user_id = candidate
    );
  if members is null or array_length(members, 1) < 1 then
    raise exception 'Escolha pelo menos uma pessoa que ainda não está no grupo.';
  end if;
  if (select count(*) from public.conversation_participants where conversation_id = p_conversation_id)
     + array_length(members, 1) > 101 then
    raise exception 'O grupo pode ter no máximo 101 pessoas.';
  end if;
  if exists (
    select 1 from unnest(members) as candidate
    where not exists (
      select 1 from public.profiles p where p.id = candidate and p.is_suspended = false
    )
  ) then
    raise exception 'Alguma pessoa escolhida não está mais disponível.';
  end if;
  -- Bloqueio entre membros: quem entra não pode ter bloqueio com quem
  -- já está no grupo (nem com quem está adicionando).
  if exists (
    select 1
    from unnest(members) as candidate
    join public.conversation_participants cp on cp.conversation_id = p_conversation_id
    where public.is_blocked_between(candidate, cp.user_id)
  ) or exists (
    select 1
    from unnest(members) as a
    join unnest(members) as b on a < b
    where public.is_blocked_between(a, b)
  ) then
    raise exception 'Não é possível adicionar uma das pessoas escolhidas: há um bloqueio entre participantes.';
  end if;

  foreach member_id in array members loop
    insert into public.conversation_participants (conversation_id, user_id, role)
    values (p_conversation_id, member_id, 'member')
    on conflict do nothing;
    -- Aviso de entrada: pra quem entrou e pra quem já estava.
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (member_id, me, 'group', 'conversation', p_conversation_id,
            'adicionou você ao grupo "' || group_title || '".');
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    select cp.user_id, me, 'group', 'conversation', p_conversation_id,
           'adicionou @' || (select username from public.profiles where id = member_id)
             || ' ao grupo "' || group_title || '".'
    from public.conversation_participants cp
    where cp.conversation_id = p_conversation_id
      and cp.user_id <> me
      and cp.user_id <> member_id;
  end loop;
  update public.conversations set updated_at = now() where id = p_conversation_id;
end;
$$;

revoke all on function public.add_group_members(uuid, uuid[]) from public, anon;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;

create or replace function public.remove_group_member(p_conversation_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  group_title text;
  target_role text;
begin
  if me is null or not public.current_user_active() then
    raise exception 'Não é possível remover pessoas nesta conta.';
  end if;
  if p_user_id = me then
    raise exception 'Para sair do grupo, use "Sair do grupo".';
  end if;
  select c.title into group_title
  from public.conversations c
  join public.conversation_participants cp
    on cp.conversation_id = c.id and cp.user_id = me and cp.role in ('owner', 'admin')
  where c.id = p_conversation_id and c.type = 'group';
  if group_title is null then
    raise exception 'Só o dono ou admin do grupo pode remover pessoas.';
  end if;
  select role into target_role
  from public.conversation_participants
  where conversation_id = p_conversation_id and user_id = p_user_id;
  if target_role is null then
    raise exception 'Esta pessoa não está no grupo.';
  end if;
  if target_role = 'owner' then
    raise exception 'O dono do grupo não pode ser removido. Ele pode sair e passar a posse.';
  end if;
  delete from public.conversation_participants
  where conversation_id = p_conversation_id and user_id = p_user_id;
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  values (p_user_id, me, 'group', 'conversation', p_conversation_id,
          'removeu você do grupo "' || group_title || '".');
  update public.conversations set updated_at = now() where id = p_conversation_id;
end;
$$;

revoke all on function public.remove_group_member(uuid, uuid) from public, anon;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

create or replace function public.leave_group_conversation(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  group_title text;
  my_role text;
  next_owner uuid;
begin
  if me is null then
    raise exception 'Entre na sua conta para sair do grupo.';
  end if;
  select c.title, cp.role into group_title, my_role
  from public.conversations c
  join public.conversation_participants cp
    on cp.conversation_id = c.id and cp.user_id = me
  where c.id = p_conversation_id and c.type = 'group';
  if group_title is null then
    raise exception 'Você não está neste grupo.';
  end if;

  delete from public.conversation_participants
  where conversation_id = p_conversation_id and user_id = me;

  -- Dono saiu: posse passa pra pessoa mais antiga que ficou.
  if my_role = 'owner' then
    select user_id into next_owner
    from public.conversation_participants
    where conversation_id = p_conversation_id
    order by joined_at asc, user_id asc
    limit 1;
    if next_owner is not null then
      update public.conversation_participants
      set role = 'owner'
      where conversation_id = p_conversation_id and user_id = next_owner;
      update public.conversations
      set created_by = next_owner, updated_at = now()
      where id = p_conversation_id;
      insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (next_owner, me, 'group', 'conversation', p_conversation_id,
              'saiu do grupo "' || group_title || '" e você virou o dono do grupo.');
    else
      -- Última pessoa saiu: o grupo acabou.
      delete from public.conversations where id = p_conversation_id;
      return;
    end if;
  end if;

  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  select cp.user_id, me, 'group', 'conversation', p_conversation_id,
         'saiu do grupo "' || group_title || '".'
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id;
  update public.conversations set updated_at = now() where id = p_conversation_id;
end;
$$;

revoke all on function public.leave_group_conversation(uuid) from public, anon;
grant execute on function public.leave_group_conversation(uuid) to authenticated;

-- Criar grupo também confere bloqueio entre os convidados, não só com quem cria.
create or replace function public.create_group_conversation(p_title text, p_member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  clean_title text := nullif(trim(coalesce(p_title, '')), '');
  members uuid[];
  conversation_id uuid;
begin
  if me is null or not public.current_user_active() then
    raise exception 'Não é possível criar o grupo nesta conta.';
  end if;
  if clean_title is null or char_length(clean_title) > 100 then
    raise exception 'Dê um nome ao grupo (até 100 caracteres).';
  end if;

  select array_agg(distinct member_id) into members
  from unnest(coalesce(p_member_ids, '{}'::uuid[])) as member_id
  where member_id is not null and member_id <> me;

  if members is null or array_length(members, 1) < 1 then
    raise exception 'Adicione pelo menos uma pessoa ao grupo.';
  end if;
  if array_length(members, 1) > 100 then
    raise exception 'O grupo pode ter no máximo 100 pessoas além de você.';
  end if;
  if exists (
    select 1 from unnest(members) as member_id
    where not exists (
      select 1 from public.profiles p
      where p.id = member_id and p.is_suspended = false
    )
  ) then
    raise exception 'Alguma pessoa escolhida não está mais disponível.';
  end if;
  if exists (
    select 1 from unnest(members) as member_id
    where public.is_blocked_between(me, member_id)
  ) or exists (
    select 1
    from unnest(members) as a
    join unnest(members) as b on a < b
    where public.is_blocked_between(a, b)
  ) then
    raise exception 'Não é possível adicionar uma das pessoas escolhidas: há um bloqueio entre participantes.';
  end if;

  insert into public.conversations (type, title, created_by)
  values ('group', clean_title, me)
  returning id into conversation_id;

  insert into public.conversation_participants (conversation_id, user_id, role)
  values (conversation_id, me, 'owner');
  insert into public.conversation_participants (conversation_id, user_id, role)
  select conversation_id, member_id, 'member' from unnest(members) as member_id;

  -- Aviso de entrada pra quem foi adicionado.
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  select member_id, me, 'group', 'conversation', conversation_id,
         'adicionou você ao grupo "' || clean_title || '".'
  from unnest(members) as member_id;

  return conversation_id;
end;
$$;

revoke all on function public.create_group_conversation(text, uuid[]) from public, anon;
grant execute on function public.create_group_conversation(text, uuid[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 4) Push com a mensagem certa (message_id) e título do grupo
-- ----------------------------------------------------------------------------
alter table public.notifications
  add column if not exists message_id uuid references public.messages(id) on delete set null;

create index if not exists notifications_message_idx
  on public.notifications (message_id)
  where message_id is not null;

create or replace function public.notify_message()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message, message_id)
  select cp.user_id, new.sender_id, 'message', 'conversation', new.conversation_id,
         'enviou uma mensagem para você.', new.id
  from public.conversation_participants cp
  where cp.conversation_id = new.conversation_id
    and cp.user_id <> new.sender_id
    and coalesce((select notify_messages from public.user_settings where user_id = cp.user_id), true);
  update public.conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;

-- A Edge Function lê o título do grupo como service_role.
grant select on table public.conversations to service_role;

create or replace function public.dispatch_push_notification()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  config record;
begin
  if new.actor_id is not null and new.actor_id = new.recipient_id then
    return new;
  end if;
  if not exists (select 1 from public.push_subscriptions where user_id = new.recipient_id) then
    return new;
  end if;
  select function_url, shared_secret into config
    from public.push_dispatch_config where id = true;
  if config.function_url is null then
    return new;
  end if;
  begin
    perform net.http_post(
      url := config.function_url,
      body := jsonb_build_object(
        'notification_id', new.id,
        'recipient_id', new.recipient_id,
        'actor_id', new.actor_id,
        'type', new.type,
        'entity_type', new.entity_type,
        'entity_id', new.entity_id,
        'message_id', new.message_id,
        'message', new.message
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-movah-push-secret', config.shared_secret
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    raise notice 'push dispatch falhou: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.dispatch_push_notification() from public, anon, authenticated;

notify pgrst, 'reload schema';

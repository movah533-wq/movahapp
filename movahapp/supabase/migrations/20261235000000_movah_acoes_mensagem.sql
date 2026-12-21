-- Movah — ações de mensagem/conversa (responder, encaminhar, apagar).
-- Idempotente.
--
-- Modelo:
-- * reply_to_id: citação, só mensagem da mesma conversa (trigger).
-- * forwarded: selo "Encaminhada" na cópia enviada a outra conversa.
-- * deleted_at/deleted_by: apagar pra todos vira "Mensagem apagada"
--   (conteúdo e mídia zerados no banco; o arquivo sai do Storage pelo app
--   quando não há outra referência).
-- * message_deletions: apagar só pra mim (some da minha tela, fica pra
--   quem mandou e pros outros participantes).
-- * conversation_participants.cleared_at: apagar a conversa pra mim —
--   some da minha lista e o histórico até aqui não volta pra mim; se
--   chegar mensagem nova, a conversa reaparece só com o novo. O outro
--   lado mantém tudo.

alter table public.messages
  add column if not exists reply_to_id uuid references public.messages(id) on delete set null,
  add column if not exists forwarded boolean not null default false,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

alter table public.conversation_participants
  add column if not exists cleared_at timestamptz;

-- A regra antiga (texto ou mídia) impediria zerar a mensagem apagada.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.messages'::regclass
      and contype = 'c'
      and conname <> 'messages_content_or_deleted_check'
      and pg_get_constraintdef(oid) ilike '%media_path is not null%'
  loop
    execute format('alter table public.messages drop constraint %I', c.conname);
  end loop;
end;
$$;

alter table public.messages
  drop constraint if exists messages_content_or_deleted_check;
alter table public.messages
  add constraint messages_content_or_deleted_check
  check (
    deleted_at is not null
    or nullif(trim(coalesce(body, '')), '') is not null
    or media_path is not null
  );

create index if not exists messages_reply_to_idx
  on public.messages (reply_to_id) where reply_to_id is not null;

-- Citação só da mesma conversa e de mensagem ainda visível.
create or replace function public.validate_message_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_conversation uuid;
  target_deleted timestamptz;
begin
  if new.reply_to_id is null then
    return new;
  end if;
  if new.reply_to_id = new.id then
    raise exception 'Não dá pra responder a própria mensagem.' using errcode = '23514';
  end if;
  select conversation_id, deleted_at into target_conversation, target_deleted
    from public.messages where id = new.reply_to_id;
  if target_conversation is null or target_conversation <> new.conversation_id then
    raise exception 'A mensagem respondida não é desta conversa.' using errcode = '23514';
  end if;
  if target_deleted is not null then
    raise exception 'Essa mensagem foi apagada e não pode ser respondida.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_message_reply() from public;
revoke all on function public.validate_message_reply() from anon;
revoke all on function public.validate_message_reply() from authenticated;

drop trigger if exists validate_message_reply_trigger on public.messages;
create trigger validate_message_reply_trigger
  before insert or update of reply_to_id, conversation_id on public.messages
  for each row execute function public.validate_message_reply();

-- Apagar só pra mim.
create table if not exists public.message_deletions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

alter table public.message_deletions enable row level security;

drop policy if exists message_deletions_own on public.message_deletions;
create policy message_deletions_own on public.message_deletions
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.messages m
      join public.conversation_participants cp
        on cp.conversation_id = m.conversation_id and cp.user_id = auth.uid()
      where m.id = message_id
    )
  );

revoke all on table public.message_deletions from anon;
grant select, insert, delete on table public.message_deletions to authenticated;

-- Leitura de mensagens respeita: participante, conversa não apagada
-- pra mim (só o que chegou depois do cleared_at) e mensagem não
-- apagada só pra mim.
drop policy if exists messages_select_participant on public.messages;
create policy messages_select_participant on public.messages for select to authenticated
  using (
    public.is_conversation_participant(conversation_id)
    and not exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = messages.conversation_id
        and cp.user_id = auth.uid()
        and cp.cleared_at is not null
        and messages.created_at <= cp.cleared_at
    )
    and not exists (
      select 1 from public.message_deletions md
      where md.message_id = messages.id and md.user_id = auth.uid()
    )
  );

-- Apagar pra todos: só quem mandou. Zera conteúdo/mídia e devolve o
-- caminho do arquivo quando ninguém mais referencia (pro app remover
-- do Storage). Citações dela passam a mostrar "Mensagem apagada"
-- porque o conteúdo some daqui.
create or replace function public.delete_message_for_everyone(target_message_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  msg record;
  media_to_remove text := null;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para apagar a mensagem.' using errcode = '42501';
  end if;
  select id, sender_id, media_path, deleted_at into msg
    from public.messages where id = target_message_id for update;
  if msg.id is null then
    raise exception 'Mensagem não encontrada.' using errcode = 'P0002';
  end if;
  if msg.sender_id <> auth.uid() then
    raise exception 'Só quem mandou pode apagar a mensagem pra todos. Você pode apagar só pra você.'
      using errcode = '42501';
  end if;
  if msg.deleted_at is not null then
    return null;
  end if;
  if msg.media_path is not null and not exists (
    select 1 from public.messages other
    where other.id <> msg.id and other.media_path = msg.media_path
  ) then
    media_to_remove := msg.media_path;
  end if;
  update public.messages
     set body = null,
         media_path = null,
         media_type = null,
         deleted_at = now(),
         deleted_by = auth.uid(),
         updated_at = now()
   where id = msg.id;
  return media_to_remove;
end;
$$;

revoke all on function public.delete_message_for_everyone(uuid) from public;
revoke all on function public.delete_message_for_everyone(uuid) from anon;
grant execute on function public.delete_message_for_everyone(uuid) to authenticated;

-- Apagar a conversa pra mim: marca o corte e considera tudo lido.
-- O outro lado não perde nada; mensagem nova reabre só com o novo.
create or replace function public.clear_conversation_for_me(target_conversation_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  cleared timestamptz := now();
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para apagar a conversa.' using errcode = '42501';
  end if;
  update public.conversation_participants
     set cleared_at = cleared,
         last_read_at = greatest(coalesce(last_read_at, cleared), cleared)
   where conversation_id = target_conversation_id
     and user_id = auth.uid();
  if not found then
    raise exception 'Você não participa desta conversa.' using errcode = '42501';
  end if;
  return cleared;
end;
$$;

revoke all on function public.clear_conversation_for_me(uuid) from public;
revoke all on function public.clear_conversation_for_me(uuid) from anon;
grant execute on function public.clear_conversation_for_me(uuid) to authenticated;

-- Resumo da lista respeitando conversa apagada pra mim, mensagem
-- apagada só pra mim e não lidas sem contar mensagem apagada pra todos.
drop function if exists public.conversation_summaries();
create function public.conversation_summaries()
returns table (
  conversation_id uuid,
  last_message_id uuid,
  last_message_sender_id uuid,
  last_message_body text,
  last_message_media_type text,
  last_message_created_at timestamptz,
  last_message_deleted_at timestamptz,
  last_message_forwarded boolean,
  unread_count bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    cp.conversation_id,
    last_msg.id,
    last_msg.sender_id,
    last_msg.body,
    last_msg.media_type,
    last_msg.created_at,
    last_msg.deleted_at,
    coalesce(last_msg.forwarded, false),
    (
      select count(*)
      from public.messages m
      where m.conversation_id = cp.conversation_id
        and m.sender_id <> auth.uid()
        and m.deleted_at is null
        and (cp.cleared_at is null or m.created_at > cp.cleared_at)
        and (cp.last_read_at is null or m.created_at > cp.last_read_at)
        and not exists (
          select 1 from public.message_deletions md
          where md.message_id = m.id and md.user_id = auth.uid()
        )
    )
  from public.conversation_participants cp
  left join lateral (
    select m.id, m.sender_id, m.body, m.media_type, m.created_at, m.deleted_at, m.forwarded
    from public.messages m
    where m.conversation_id = cp.conversation_id
      and (cp.cleared_at is null or m.created_at > cp.cleared_at)
      and not exists (
        select 1 from public.message_deletions md
        where md.message_id = m.id and md.user_id = auth.uid()
      )
    order by m.created_at desc, m.id desc
    limit 1
  ) last_msg on true
  where cp.user_id = auth.uid();
$$;

revoke all on function public.conversation_summaries() from public;
revoke all on function public.conversation_summaries() from anon;
grant execute on function public.conversation_summaries() to authenticated;

-- Push lê a mensagem como service_role (trecho/mídia); deleted_at
-- entra na leitura pra aviso de mensagem apagada não mostrar conteúdo.
grant select on table public.messages to service_role;

notify pgrst, 'reload schema';

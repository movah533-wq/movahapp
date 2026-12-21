-- Movah — uso diário e sensação de app (Lote 4)
-- Idempotente: pode rodar mais de uma vez sem duplicar nada.
-- Contagens agregadas no banco, resumo de conversas sem teto global,
-- badge de mensagens não lidas, pendências do Admin, envio de mensagem
-- idempotente (client_id) e base de push (assinaturas por aparelho).

-- ---------------------------------------------------------------------
-- Mensagem idempotente: o app gera um client_id por envio; tentar de
-- novo (rede caiu no meio) não duplica a mensagem.
-- ---------------------------------------------------------------------
alter table public.messages add column if not exists client_id uuid;

create unique index if not exists messages_client_id_unique
  on public.messages (conversation_id, sender_id, client_id)
  where client_id is not null;

create index if not exists messages_conversation_recent_idx
  on public.messages (conversation_id, created_at desc, id desc);
create index if not exists likes_post_idx on public.likes (post_id);
create index if not exists post_shares_post_idx on public.post_shares (post_id);
create index if not exists notifications_unread_idx
  on public.notifications (recipient_id, created_at desc)
  where read_at is null;
create index if not exists post_hashtags_hashtag_idx
  on public.post_hashtags (hashtag_id, post_id);

-- ---------------------------------------------------------------------
-- Contagens de publicações agregadas no banco (sem baixar linha a linha).
-- security invoker: a RLS de likes/comments/post_shares continua valendo,
-- então só conta o que a pessoa já poderia ver.
-- ---------------------------------------------------------------------
create or replace function public.post_engagement_counts(p_post_ids uuid[])
returns table (
  post_id uuid,
  likes_count bigint,
  comments_count bigint,
  shares_count bigint,
  liked_by_me boolean,
  saved_by_me boolean
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    p.id,
    (select count(*) from public.likes l where l.post_id = p.id),
    (select count(*) from public.comments c where c.post_id = p.id),
    (select count(*) from public.post_shares s where s.post_id = p.id),
    exists (select 1 from public.likes l where l.post_id = p.id and l.user_id = auth.uid()),
    exists (select 1 from public.saved_posts sp where sp.post_id = p.id and sp.user_id = auth.uid())
  from public.posts p
  where p.id = any (coalesce(p_post_ids, array[]::uuid[]));
$$;

revoke all on function public.post_engagement_counts(uuid[]) from public;
revoke all on function public.post_engagement_counts(uuid[]) from anon;
grant execute on function public.post_engagement_counts(uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- Resumo de cada conversa da pessoa: última mensagem de verdade (sem
-- teto global que esconda prévias) e não lidas por conversa.
-- security invoker: só conversas das quais a pessoa participa (RLS).
-- ---------------------------------------------------------------------
create or replace function public.conversation_summaries()
returns table (
  conversation_id uuid,
  last_message_id uuid,
  last_message_sender_id uuid,
  last_message_body text,
  last_message_media_type text,
  last_message_created_at timestamptz,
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
    (
      select count(*)
      from public.messages m
      where m.conversation_id = cp.conversation_id
        and m.sender_id <> auth.uid()
        and (cp.last_read_at is null or m.created_at > cp.last_read_at)
    )
  from public.conversation_participants cp
  left join lateral (
    select m.id, m.sender_id, m.body, m.media_type, m.created_at
    from public.messages m
    where m.conversation_id = cp.conversation_id
    order by m.created_at desc, m.id desc
    limit 1
  ) last_msg on true
  where cp.user_id = auth.uid();
$$;

revoke all on function public.conversation_summaries() from public;
revoke all on function public.conversation_summaries() from anon;
grant execute on function public.conversation_summaries() to authenticated;

-- Total de mensagens não lidas (badge fora da tela de mensagens).
create or replace function public.unread_messages_count()
returns bigint
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(sum(unread_count), 0)::bigint
  from public.conversation_summaries();
$$;

revoke all on function public.unread_messages_count() from public;
revoke all on function public.unread_messages_count() from anon;
grant execute on function public.unread_messages_count() to authenticated;

-- ---------------------------------------------------------------------
-- Hashtags em destaque contadas no banco (só publicações visíveis).
-- ---------------------------------------------------------------------
create or replace function public.trending_hashtags(p_limit integer default 10)
returns table (name text, post_count bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select h.name, count(*)::bigint as post_count
  from public.post_hashtags ph
  join public.hashtags h on h.id = ph.hashtag_id
  group by h.name
  order by post_count desc, h.name asc
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

revoke all on function public.trending_hashtags(integer) from public;
revoke all on function public.trending_hashtags(integer) from anon;
grant execute on function public.trending_hashtags(integer) to authenticated;

-- ---------------------------------------------------------------------
-- Pendências do Admin para badge: Pix aguardando confirmação (só admin)
-- e denúncias abertas/em análise (admin e moderador).
-- ---------------------------------------------------------------------
create or replace function public.admin_pending_counts()
returns table (pending_pix bigint, open_reports bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if v_role is null or v_role not in ('admin', 'moderator') then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  return query
  select
    case when v_role = 'admin' then (
      select count(*)::bigint
      from public.payments pay
      where pay.status = 'pending'
        and (pay.pix_expires_at is null or pay.pix_expires_at > now())
    ) else 0::bigint end,
    (
      select count(*)::bigint
      from public.reports r
      where r.status in ('open', 'reviewing')
    );
end;
$$;

revoke all on function public.admin_pending_counts() from public;
revoke all on function public.admin_pending_counts() from anon;
grant execute on function public.admin_pending_counts() to authenticated;

-- ---------------------------------------------------------------------
-- Base de notificações push: assinatura de cada aparelho, só do dono.
-- O envio em si depende das chaves VAPID e do servidor de envio do dono;
-- aqui fica só o cadastro seguro, pronto para quando ele ativar.
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 10 and 2000),
  p256dh text not null check (char_length(p256dh) between 10 and 500),
  auth_key text not null check (char_length(auth_key) between 5 and 500),
  user_agent text check (user_agent is null or char_length(user_agent) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on table public.push_subscriptions from anon;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;

-- ============================================================
-- Movah — Presença de escuta (2026-12-22)
-- Enquanto a pessoa ouve Rádio Movah/Podcasts ou assiste ao
-- Movah Play, o avatar dela ganha um anel animado e quem tocar
-- vê o que está tocando agora e pode ouvir/assistir junto.
-- Só o "agora": uma linha por pessoa, com validade curta
-- (heartbeat renova; pausou/saiu, expira e some). Nada de
-- histórico do que a pessoa ouviu. Dá pra desligar nas
-- configurações (user_settings.show_listening_presence).
-- ============================================================

alter table public.user_settings
  add column if not exists show_listening_presence boolean not null default true;

create table if not exists public.now_listening (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  source text not null check (source in ('radio', 'podcast', 'play')),
  item_id uuid references public.audio_catalog_items(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  youtube_video_id text check (youtube_video_id is null or youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check (char_length(title) between 1 and 220),
  channel_name text not null default '' check (char_length(channel_name) <= 140),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '75 seconds'),
  check (
    (source in ('radio', 'podcast') and item_id is not null and post_id is null)
    or (source = 'play' and post_id is not null and item_id is null)
  )
);

create index if not exists now_listening_expires_idx
  on public.now_listening (expires_at);

alter table public.now_listening enable row level security;

-- Quem pode ver a presença de alguém: a própria pessoa, ou quem
-- já pode ver o perfil dela (público ou seguidor aceito), nunca
-- bloqueado. Sem bypass de admin/moderador: é presença pessoal.
create or replace function public.can_view_listening(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and target.is_suspended = false
        and (
          target.id = auth.uid()
          or (
            not public.is_blocked_between(auth.uid(), target.id)
            and (
              target.is_private = false
              or exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid()
                  and f.following_id = target.id
                  and f.status = 'accepted'
              )
            )
          )
        )
    );
$$;

drop policy if exists now_listening_select on public.now_listening;
create policy now_listening_select on public.now_listening
  for select to authenticated
  using (expires_at > now() and public.can_view_listening(user_id));

-- Só a própria pessoa publica a presença dela, só com a opção
-- ligada nas configurações e conta ativa. Validade curta é
-- imposta aqui: nada de presença "eterna" forjada pela API.
drop policy if exists now_listening_insert on public.now_listening;
create policy now_listening_insert on public.now_listening
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '2 minutes'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
    and coalesce(
      (select show_listening_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

drop policy if exists now_listening_update on public.now_listening;
create policy now_listening_update on public.now_listening
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '2 minutes'
    and coalesce(
      (select show_listening_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

drop policy if exists now_listening_delete on public.now_listening;
create policy now_listening_delete on public.now_listening
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.now_listening to authenticated;

-- Tempo real: o anel aparece/some sem recarregar a tela.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'now_listening'
  ) then
    execute 'alter publication supabase_realtime add table public.now_listening';
  end if;
end $$;

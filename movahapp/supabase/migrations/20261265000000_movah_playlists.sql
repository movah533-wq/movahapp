-- ============================================================
-- Movah — Playlists próprias na Rádio Movah (2026-12-23)
-- Cada pessoa cria playlists com título, músicas do catálogo da
-- Rádio e/ou link do YouTube conferido (só o link, tocador
-- oficial, crédito do canal). As playlists ficam no perfil:
-- pública aparece pra quem pode ver o perfil; "só pra mim" só
-- o dono vê. Perfil privado só pra seguidor aceito, bloqueado
-- nunca vê e não há bypass de admin/moderador.
-- ============================================================

create table if not exists public.user_playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 80),
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_playlists_owner_idx
  on public.user_playlists (owner_id, created_at desc);

create table if not exists public.playlist_items (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.user_playlists(id) on delete cascade,
  catalog_item_id uuid references public.audio_catalog_items(id) on delete set null,
  youtube_video_id text not null check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check (char_length(title) between 1 and 220),
  channel_name text not null default '' check (char_length(channel_name) <= 140),
  position int not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  unique (playlist_id, youtube_video_id)
);

create index if not exists playlist_items_playlist_idx
  on public.playlist_items (playlist_id, position, created_at);

alter table public.user_playlists enable row level security;
alter table public.playlist_items enable row level security;

-- Quem pode ver uma playlist: o dono sempre; outra pessoa só se
-- a playlist for pública E ela já puder ver o perfil do dono
-- (perfil público ou seguidor aceito), nunca bloqueado e sem
-- bypass de admin/moderador.
create or replace function public.can_view_playlist(playlist_owner uuid, playlist_visibility text)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles owner
      where owner.id = playlist_owner
        and owner.is_suspended = false
        and (
          owner.id = auth.uid()
          or (
            playlist_visibility = 'public'
            and not public.is_blocked_between(auth.uid(), owner.id)
            and (
              owner.is_private = false
              or exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid()
                  and f.following_id = owner.id
                  and f.status = 'accepted'
              )
            )
          )
        )
    );
$$;

drop policy if exists user_playlists_select on public.user_playlists;
create policy user_playlists_select on public.user_playlists
  for select to authenticated
  using (public.can_view_playlist(owner_id, visibility));

drop policy if exists user_playlists_insert on public.user_playlists;
create policy user_playlists_insert on public.user_playlists
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
  );

drop policy if exists user_playlists_update on public.user_playlists;
create policy user_playlists_update on public.user_playlists
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists user_playlists_delete on public.user_playlists;
create policy user_playlists_delete on public.user_playlists
  for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists playlist_items_select on public.playlist_items;
create policy playlist_items_select on public.playlist_items
  for select to authenticated
  using (exists (
    select 1 from public.user_playlists pl
    where pl.id = playlist_id
      and public.can_view_playlist(pl.owner_id, pl.visibility)
  ));

-- Só o dono mexe nas músicas da playlist dele. Música do catálogo
-- precisa ser da Rádio, publicada e o mesmo vídeo do snapshot.
drop policy if exists playlist_items_insert on public.playlist_items;
create policy playlist_items_insert on public.playlist_items
  for insert to authenticated
  with check (
    exists (
      select 1 from public.user_playlists pl
      where pl.id = playlist_id and pl.owner_id = auth.uid()
    )
    and (
      catalog_item_id is null
      or exists (
        select 1 from public.audio_catalog_items item
        where item.id = catalog_item_id
          and item.kind = 'radio'
          and item.status = 'published'
          and item.youtube_video_id = youtube_video_id
      )
    )
  );

drop policy if exists playlist_items_update on public.playlist_items;
create policy playlist_items_update on public.playlist_items
  for update to authenticated
  using (exists (
    select 1 from public.user_playlists pl
    where pl.id = playlist_id and pl.owner_id = auth.uid()
  ))
  with check (
    exists (
      select 1 from public.user_playlists pl
      where pl.id = playlist_id and pl.owner_id = auth.uid()
    )
    and (
      catalog_item_id is null
      or exists (
        select 1 from public.audio_catalog_items item
        where item.id = catalog_item_id
          and item.kind = 'radio'
          and item.status = 'published'
          and item.youtube_video_id = youtube_video_id
      )
    )
  );

drop policy if exists playlist_items_delete on public.playlist_items;
create policy playlist_items_delete on public.playlist_items
  for delete to authenticated
  using (exists (
    select 1 from public.user_playlists pl
    where pl.id = playlist_id and pl.owner_id = auth.uid()
  ));

grant select, insert, update, delete on public.user_playlists to authenticated;
grant select, insert, update, delete on public.playlist_items to authenticated;
revoke all on function public.can_view_playlist(uuid, text) from public;
grant execute on function public.can_view_playlist(uuid, text) to authenticated;

-- Presença de escuta com música de playlist colada por link:
-- ela não é item do catálogo, então item_id pode vir vazio
-- desde que o vídeo do YouTube esteja identificado.
alter table public.now_listening drop constraint if exists now_listening_check;
alter table public.now_listening add constraint now_listening_check check (
  (
    source in ('radio', 'podcast')
    and post_id is null
    and youtube_video_id is not null
  )
  or (
    source = 'play'
    and post_id is not null
    and item_id is null
  )
);

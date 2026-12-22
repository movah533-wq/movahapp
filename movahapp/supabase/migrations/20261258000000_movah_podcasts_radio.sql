-- ============================================================
-- Movah — Podcasts e Rádio Movah (2026-12-22)
-- Mesmo estilo do Movah Play: só o link do YouTube guardado,
-- tocador oficial incorporado, crédito do canal, nada baixado.
-- Curadoria externa marcada e apagável em leva pelo Admin.
-- Só admin cadastra/edita/apaga; pessoa logada ouve o publicado.
-- ============================================================

create table if not exists public.audio_catalog_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('podcast', 'radio')),
  title text not null check (char_length(title) between 3 and 220),
  channel_name text not null default '' check (char_length(channel_name) <= 140),
  youtube_video_id text not null check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  category text not null default '' check (char_length(category) <= 60),
  duration_label text check (duration_label is null or char_length(duration_label) <= 30),
  description text not null default '' check (char_length(description) <= 2000),
  is_external_curation boolean not null default true,
  status text not null default 'published' check (status in ('draft', 'published', 'archived')),
  sort_order int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, youtube_video_id)
);

create index if not exists audio_catalog_items_kind_status_idx
  on public.audio_catalog_items (kind, status, sort_order, created_at desc);

alter table public.audio_catalog_items enable row level security;

drop policy if exists audio_catalog_items_select on public.audio_catalog_items;
create policy audio_catalog_items_select on public.audio_catalog_items
  for select to authenticated
  using (public.is_platform_admin() or status = 'published');

drop policy if exists audio_catalog_items_write_admin on public.audio_catalog_items;
create policy audio_catalog_items_write_admin on public.audio_catalog_items
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

grant select, insert, update, delete on public.audio_catalog_items to authenticated;

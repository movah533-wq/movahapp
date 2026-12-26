-- ============================================================================
-- MOVAH — BANCO DE DADOS COMPLETO PARA O SUPABASE
-- ============================================================================
-- Como usar:
-- 1. Crie um projeto NOVO e vazio no Supabase (ex.: movah).
-- 2. Abra SQL Editor > New query.
-- 3. Cole TODO este arquivo e clique em Run uma única vez.
--
-- Este arquivo junta, na ordem certa, as 27 migrations da Movah:
-- 1) 20261218000000_movah_schema.sql
-- 2) 20261218010000_movah_admin_commercial.sql
-- 3) 20261219000000_movah_manual_pix_whatsapp.sql
-- 4) 20261220000000_movah_admin_dashboard_audit.sql
-- 5) 20261221000000_movah_admin_crm_desktop.sql
-- 6) 20261222000000_movah_google_auth.sql
-- 7) 20261223000000_movah_story_likes.sql
-- 8) 20261224000000_movah_notifications_cleanup.sql
-- 9) 20261225000000_movah_admin_notifications.sql
-- 10) 20261226000000_movah_privacidade_direitos.sql
-- 11) 20261227000000_movah_confianca_compra.sql
-- 12) 20261228000000_movah_chegada_descoberta.sql
-- 13) 20261229000000_movah_uso_diario.sql
-- 14) 20261230000000_movah_saude.sql
-- 15) 20261231000000_movah_busca_pessoas.sql
-- 16) 20261232000000_movah_conversa_direta.sql
-- 17) 20261233000000_movah_leitura_mensagens.sql
-- 18) 20261234000000_movah_push.sql
-- 19) 20261235000000_movah_acoes_mensagem.sql
-- 20) 20261236000000_movah_apagar_mensagem_correcao.sql
-- 21) 20261237000000_movah_push_teste.sql
-- 22) 20261238000000_movah_permissoes_publicacao.sql
-- 23) 20261239000000_movah_explorar_sem_proprios.sql
-- 24) 20261240000000_movah_criar_grupo.sql
-- 25) 20261241000000_movah_lote1_privacidade_comercial.sql
-- 26) 20261242000000_movah_lote2_entrada_mensagens_push.sql
-- 27) 20261243000000_movah_lote4_perfil_saude_privacidade.sql
--
-- IMPORTANTE: se rodar este arquivo completo, NÃO rode as migrations
-- separadas depois. Ele é para um banco novo/vazio; não é para rodar
-- duas vezes no mesmo projeto. Para banco que já existe, rode só o SQL
-- complementar da mudança nova (ex.: movah-permissoes-publicacao.sql).
-- A linha de configuração do push/limpeza (URL + segredo) é inserida
-- fora das migrations, para nenhum segredo entrar no arquivo.
-- ============================================================================


-- ============================================================================
-- INÍCIO: 20261218000000_movah_schema.sql
-- ============================================================================

-- Movah — schema inicial completo
-- Execute no SQL Editor do Supabase ou com `supabase db push`.
-- Seguro para reexecução na maior parte das operações (tabelas/índices IF NOT EXISTS,
-- policies e triggers recriados). Não contém dados de usuários nem conteúdo simulado.

create extension if not exists pgcrypto;

-- ============================================================
-- Tabelas sociais
-- ============================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_.]{3,30}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  bio text not null default '' check (char_length(bio) <= 300),
  avatar_path text,
  website text check (website is null or website ~ '^https?://'),
  fitness_goal text check (fitness_goal is null or char_length(fitness_goal) <= 120),
  is_private boolean not null default false,
  role text not null default 'user' check (role in ('user','moderator','admin')),
  is_suspended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  notify_likes boolean not null default true,
  notify_comments boolean not null default true,
  notify_follows boolean not null default true,
  notify_messages boolean not null default true,
  show_evolution_to_followers boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  caption text not null default '' check (char_length(caption) <= 2200),
  location text check (location is null or char_length(location) <= 120),
  post_type text not null default 'feed' check (post_type in ('feed','reel')),
  allow_comments boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  storage_path text not null,
  media_type text not null check (media_type in ('image','video')),
  position int not null check (position >= 0),
  width int check (width is null or width > 0),
  height int check (height is null or height > 0),
  duration_seconds numeric check (duration_seconds is null or duration_seconds >= 0),
  created_at timestamptz not null default now(),
  unique (post_id, position)
);

create table if not exists public.hashtags (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (name ~ '^[a-z0-9_]{1,60}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.post_hashtags (
  post_id uuid not null references public.posts(id) on delete cascade,
  hashtag_id uuid not null references public.hashtags(id) on delete cascade,
  primary key (post_id, hashtag_id)
);

create table if not exists public.likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  parent_id uuid references public.comments(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_posts (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_shares (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null default 'link' check (channel in ('link','message','external')),
  created_at timestamptz not null default now()
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'accepted' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('post','comment','profile','message','story','program','product')),
  target_id uuid not null,
  reason text not null check (char_length(trim(reason)) between 3 and 120),
  details text check (details is null or char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete cascade,
  type text not null check (type in ('like','comment','follow','follow_request','follow_accepted','message','mention','program','order','system')),
  entity_type text,
  entity_id uuid,
  message text not null check (char_length(message) <= 500),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  media_type text not null check (media_type in ('image','video')),
  caption text not null default '' check (char_length(caption) <= 300),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now()
);

create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('direct','group')),
  title text check (title is null or char_length(title) between 1 and 100),
  direct_key text unique,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((type = 'group' and title is not null) or type = 'direct')
);

create table if not exists public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text check (body is null or char_length(body) <= 4000),
  media_path text,
  media_type text check (media_type is null or media_type in ('image','video','file')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (nullif(trim(coalesce(body,'')),'') is not null or media_path is not null)
);

-- ============================================================
-- Evolução fitness / time-lapse
-- ============================================================

create table if not exists public.evolution_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  recorded_on date not null default current_date,
  title text check (title is null or char_length(title) <= 120),
  notes text not null default '' check (char_length(notes) <= 2000),
  weight_kg numeric(6,2) check (weight_kg is null or weight_kg between 20 and 500),
  body_fat_percent numeric(5,2) check (body_fat_percent is null or body_fat_percent between 1 and 80),
  measurements jsonb not null default '{}'::jsonb check (jsonb_typeof(measurements) = 'object'),
  photo_path text,
  visibility text not null default 'private' check (visibility in ('private','followers','public')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================
-- Programas de treinamento, loja, pedidos e pagamentos
-- Programas/produtos são publicados somente pelo admin da plataforma.
-- Pedidos/pagamentos/matrículas pagas NÃO podem ser criados pelo cliente:
-- serão gravados por backend/webhook com service_role após confirmação real.
-- ============================================================

create table if not exists public.training_programs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 3 and 140),
  subtitle text check (subtitle is null or char_length(subtitle) <= 200),
  description text not null default '' check (char_length(description) <= 10000),
  cover_path text,
  level text not null default 'todos' check (level in ('iniciante','intermediario','avancado','todos')),
  goal text check (goal is null or char_length(goal) <= 120),
  duration_days int check (duration_days is null or duration_days > 0),
  price_cents int not null default 0 check (price_cents >= 0),
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.program_modules (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.training_programs(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '' check (char_length(description) <= 3000),
  position int not null check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (program_id, position)
);

create table if not exists public.program_lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.program_modules(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180),
  description text not null default '' check (char_length(description) <= 3000),
  lesson_type text not null default 'video' check (lesson_type in ('video','text','workout','live')),
  duration_seconds int check (duration_seconds is null or duration_seconds >= 0),
  is_preview boolean not null default false,
  position int not null check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (module_id, position)
);

-- Conteúdo protegido separado dos metadados: RLS é por linha, não por coluna.
create table if not exists public.program_lesson_contents (
  lesson_id uuid primary key references public.program_lessons(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 50000),
  video_path text,
  external_video_url text check (external_video_url is null or external_video_url ~ '^https://'),
  attachment_path text,
  updated_at timestamptz not null default now()
);

create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 2 and 100),
  description text not null default '',
  position int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.product_categories(id) on delete set null,
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 2 and 180),
  description text not null default '' check (char_length(description) <= 10000),
  price_cents int not null check (price_cents >= 0),
  compare_at_price_cents int check (compare_at_price_cents is null or compare_at_price_cents >= price_cents),
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  stock_quantity int not null default 0 check (stock_quantity >= 0),
  sku text unique,
  status text not null default 'draft' check (status in ('draft','active','archived')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null,
  alt_text text not null default '',
  position int not null check (position >= 0),
  created_at timestamptz not null default now(),
  unique (product_id, position)
);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  sku text unique,
  price_cents int check (price_cents is null or price_cents >= 0),
  stock_quantity int not null default 0 check (stock_quantity >= 0),
  attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  quantity int not null default 1 check (quantity between 1 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists cart_items_unique_item
  on public.cart_items (user_id, product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'pending_payment'
    check (status in ('pending_payment','paid','processing','shipped','delivered','cancelled','refunded')),
  subtotal_cents int not null check (subtotal_cents >= 0),
  shipping_cents int not null default 0 check (shipping_cents >= 0),
  discount_cents int not null default 0 check (discount_cents >= 0),
  total_cents int not null check (total_cents >= 0),
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  shipping_address jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_name text not null,
  variant_name text,
  unit_price_cents int not null check (unit_price_cents >= 0),
  quantity int not null check (quantity > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  order_id uuid references public.orders(id) on delete set null,
  program_id uuid references public.training_programs(id) on delete set null,
  provider text not null check (char_length(provider) between 2 and 60),
  provider_payment_id text not null,
  payment_method text not null default 'pix' check (payment_method = 'pix'),
  pix_qr_code text,
  pix_copy_paste text,
  pix_expires_at timestamptz,
  status text not null check (status in ('pending','approved','rejected','cancelled','refunded','charged_back')),
  amount_cents int not null check (amount_cents >= 0),
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  raw_event jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_payment_id),
  check (order_id is not null or program_id is not null)
);

create table if not exists public.program_enrollments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  program_id uuid not null references public.training_programs(id) on delete cascade,
  payment_id uuid references public.payments(id) on delete set null,
  status text not null default 'active' check (status in ('active','expired','revoked','refunded')),
  source text not null check (source in ('free','payment','admin')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, program_id),
  check (source <> 'free' or payment_id is null)
);

create table if not exists public.lesson_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  lesson_id uuid not null references public.program_lessons(id) on delete cascade,
  completed_at timestamptz,
  last_position_seconds int not null default 0 check (last_position_seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null check (char_length(action) between 3 and 80),
  target_type text not null,
  target_id uuid not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Índices
create index if not exists profiles_username_idx on public.profiles (lower(username));
create index if not exists posts_author_created_idx on public.posts (author_id, created_at desc);
create index if not exists posts_created_idx on public.posts (created_at desc);
create index if not exists posts_type_created_idx on public.posts (post_type, created_at desc);
create index if not exists post_media_post_idx on public.post_media (post_id, position);
create index if not exists comments_post_created_idx on public.comments (post_id, created_at);
create index if not exists follows_following_idx on public.follows (following_id, status);
create index if not exists follows_follower_idx on public.follows (follower_id, status);
create index if not exists notifications_recipient_idx on public.notifications (recipient_id, created_at desc);
create index if not exists stories_author_expires_idx on public.stories (author_id, expires_at desc);
create index if not exists messages_conversation_created_idx on public.messages (conversation_id, created_at);
create index if not exists participants_user_idx on public.conversation_participants (user_id);
create index if not exists reports_status_created_idx on public.reports (status, created_at desc);
create index if not exists evolution_user_date_idx on public.evolution_entries (user_id, recorded_on);
create index if not exists programs_status_created_idx on public.training_programs (status, created_at desc);
create index if not exists modules_program_idx on public.program_modules (program_id, position);
create index if not exists lessons_module_idx on public.program_lessons (module_id, position);
create index if not exists enrollments_user_idx on public.program_enrollments (user_id, status);
create index if not exists products_status_category_idx on public.products (status, category_id, created_at desc);
create index if not exists cart_user_idx on public.cart_items (user_id, created_at);
create index if not exists orders_user_created_idx on public.orders (user_id, created_at desc);
create index if not exists payments_user_created_idx on public.payments (user_id, created_at desc);

-- Categorias iniciais da loja (configuração, não produtos simulados)
insert into public.product_categories (slug, name, description, position) values
  ('suplementos','Suplementos','Proteínas, creatina, vitaminas e performance.',0),
  ('roupas-de-academia','Roupas de academia','Vestuário para treino e bem-estar.',1),
  ('acessorios','Acessórios','Itens para apoiar sua rotina fitness.',2),
  ('equipamentos','Equipamentos','Equipamentos para treinar em casa ou na academia.',3)
on conflict (slug) do update set name = excluded.name, description = excluded.description, position = excluded.position;

-- ============================================================
-- Funções auxiliares e de autorização
-- ============================================================

create or replace function public.safe_uuid(value text)
returns uuid language plpgsql immutable as $$
begin
  return value::uuid;
exception when others then
  return null;
end;
$$;

create or replace function public.current_user_active()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_suspended = false
  );
$$;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_suspended = false
  );
$$;

create or replace function public.is_moderator_or_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('moderator','admin') and is_suspended = false
  );
$$;

create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.blocks
    where (blocker_id = a and blocked_id = b)
       or (blocker_id = b and blocked_id = a)
  );
$$;

create or replace function public.can_view_profile(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and (target.is_suspended = false or target.id = auth.uid() or public.is_moderator_or_admin())
        and (target.id = auth.uid() or public.is_moderator_or_admin() or not public.is_blocked_between(auth.uid(), target.id))
        and (
          target.id = auth.uid()
          or public.is_moderator_or_admin()
          or target.is_private = false
          or exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = target.id
              and f.status = 'accepted'
          )
        )
    );
$$;

create or replace function public.can_view_basic_profile(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and (target.is_suspended = false or target.id = auth.uid() or public.is_moderator_or_admin())
        and (target.id = auth.uid() or public.is_moderator_or_admin() or not public.is_blocked_between(auth.uid(), target.id))
    );
$$;

create or replace function public.profile_counts(target_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.can_view_basic_profile(target_id) then jsonb_build_object(
    'posts', (select count(*) from public.posts where author_id = target_id),
    'followers', (select count(*) from public.follows where following_id = target_id and status = 'accepted'),
    'following', (select count(*) from public.follows where follower_id = target_id and status = 'accepted')
  ) else null end;
$$;

create or replace function public.can_view_post(target_post_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.posts p
    where p.id = target_post_id and public.can_view_profile(p.author_id)
  );
$$;

create or replace function public.can_view_story(target_story_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.stories s
    where s.id = target_story_id
      and (s.expires_at > now() or s.author_id = auth.uid() or public.is_moderator_or_admin())
      and public.can_view_profile(s.author_id)
  );
$$;

create or replace function public.is_conversation_participant(target_conversation_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.conversation_participants cp
    where cp.conversation_id = target_conversation_id and cp.user_id = auth.uid()
  );
$$;

create or replace function public.can_message_conversation(target_conversation_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_user_active()
    and public.is_conversation_participant(target_conversation_id)
    and not exists (
      select 1
      from public.conversations c
      join public.conversation_participants cp on cp.conversation_id = c.id
      where c.id = target_conversation_id
        and c.type = 'direct'
        and cp.user_id <> auth.uid()
        and public.is_blocked_between(auth.uid(), cp.user_id)
    );
$$;

create or replace function public.can_view_evolution(target_entry_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evolution_entries e
    where e.id = target_entry_id
      and (
        e.user_id = auth.uid()
        or public.is_moderator_or_admin()
        or (e.visibility = 'public' and public.can_view_basic_profile(e.user_id))
        or (
          e.visibility = 'followers'
          and not public.is_blocked_between(auth.uid(), e.user_id)
          and exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid() and f.following_id = e.user_id and f.status = 'accepted'
          )
        )
      )
  );
$$;

create or replace function public.has_program_access(target_program_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
    or exists (
      select 1 from public.program_enrollments e
      where e.program_id = target_program_id
        and e.user_id = auth.uid()
        and e.status = 'active'
        and (e.expires_at is null or e.expires_at > now())
    );
$$;

create or replace function public.can_view_lesson_content(target_lesson_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
    join public.training_programs p on p.id = m.program_id
    where l.id = target_lesson_id
      and (public.is_platform_admin() or p.status = 'published')
      and (l.is_preview or public.has_program_access(p.id))
  );
$$;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Cria perfil automaticamente quando um usuário se cadastra no Supabase Auth.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  requested_username text;
  final_username text;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)));
  requested_username := regexp_replace(requested_username, '[^a-z0-9_.]', '', 'g');
  if char_length(requested_username) < 3 then
    requested_username := 'usuario_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  requested_username := substr(requested_username, 1, 30);
  final_username := requested_username;
  if exists (select 1 from public.profiles where username = final_username) then
    final_username := substr(requested_username, 1, 21) || '_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    final_username,
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), final_username)
  )
  on conflict (id) do nothing;

  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Impede autopromoção de papel ou remoção da própria suspensão pelo cliente.
create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    if new.role is distinct from old.role or new.is_suspended is distinct from old.is_suspended then
      raise exception 'Somente o admin da plataforma pode alterar papel ou suspensão.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_privileges_trigger on public.profiles;
create trigger protect_profile_privileges_trigger
  before update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- Extrai hashtags da legenda de forma consistente no banco.
create or replace function public.sync_post_hashtags()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  tag text;
  tag_id uuid;
begin
  delete from public.post_hashtags where post_id = new.id;
  for tag in
    select distinct lower(match[1])
    from regexp_matches(coalesce(new.caption,''), '#([A-Za-z0-9_]{1,60})', 'g') as match
  loop
    insert into public.hashtags (name) values (tag)
    on conflict (name) do update set name = excluded.name
    returning id into tag_id;
    insert into public.post_hashtags (post_id, hashtag_id) values (new.id, tag_id)
    on conflict do nothing;
  end loop;
  return new;
end;
$$;

drop trigger if exists sync_post_hashtags_trigger on public.posts;
create trigger sync_post_hashtags_trigger
  after insert or update of caption on public.posts
  for each row execute function public.sync_post_hashtags();

-- Notificações geradas no banco, respeitando preferências básicas.
create or replace function public.notify_like()
returns trigger language plpgsql security definer set search_path = public as $$
declare target_author uuid;
begin
  select author_id into target_author from public.posts where id = new.post_id;
  if target_author is not null and target_author <> new.user_id then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    select target_author, new.user_id, 'like', 'post', new.post_id, 'curtiu sua publicação.'
    where coalesce((select notify_likes from public.user_settings where user_id = target_author), true);
  end if;
  return new;
end;
$$;

create or replace function public.notify_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare target_author uuid;
begin
  select author_id into target_author from public.posts where id = new.post_id;
  if target_author is not null and target_author <> new.author_id then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    select target_author, new.author_id, 'comment', 'post', new.post_id, 'comentou na sua publicação.'
    where coalesce((select notify_comments from public.user_settings where user_id = target_author), true);
  end if;
  return new;
end;
$$;

create or replace function public.notify_follow()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    select new.following_id, new.follower_id,
      case when new.status = 'pending' then 'follow_request' else 'follow' end,
      'profile', new.follower_id,
      case when new.status = 'pending' then 'quer seguir você.' else 'começou a seguir você.' end
    where coalesce((select notify_follows from public.user_settings where user_id = new.following_id), true);
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (new.follower_id, new.following_id, 'follow_accepted', 'profile', new.following_id, 'aceitou sua solicitação para seguir.');
  end if;
  return new;
end;
$$;

create or replace function public.notify_message()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  select cp.user_id, new.sender_id, 'message', 'conversation', new.conversation_id, 'enviou uma mensagem para você.'
  from public.conversation_participants cp
  where cp.conversation_id = new.conversation_id
    and cp.user_id <> new.sender_id
    and coalesce((select notify_messages from public.user_settings where user_id = cp.user_id), true);
  update public.conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists notify_like_trigger on public.likes;
create trigger notify_like_trigger after insert on public.likes
  for each row execute function public.notify_like();
drop trigger if exists notify_comment_trigger on public.comments;
create trigger notify_comment_trigger after insert on public.comments
  for each row execute function public.notify_comment();
drop trigger if exists notify_follow_trigger on public.follows;
create trigger notify_follow_trigger after insert or update on public.follows
  for each row execute function public.notify_follow();
drop trigger if exists notify_message_trigger on public.messages;
create trigger notify_message_trigger after insert on public.messages
  for each row execute function public.notify_message();

-- updated_at nas tabelas principais
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','user_settings','posts','comments','follows','reports','conversations','messages',
    'evolution_entries','training_programs','program_modules','program_lessons','program_lesson_contents',
    'product_categories','products','product_variants','cart_items','orders','payments','program_enrollments','lesson_progress'
  ] loop
    execute format('drop trigger if exists set_updated_at_trigger on public.%I', t);
    execute format('create trigger set_updated_at_trigger before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end;
$$;

create or replace function public.protect_follow_identity()
returns trigger language plpgsql as $$
begin
  if new.follower_id is distinct from old.follower_id
     or new.following_id is distinct from old.following_id then
    raise exception 'Não é possível alterar as pessoas de uma relação de seguir.';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_follow_identity_trigger on public.follows;
create trigger protect_follow_identity_trigger before update on public.follows
  for each row execute function public.protect_follow_identity();

create or replace function public.protect_notification_fields()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_moderator_or_admin() then
    if new.recipient_id is distinct from old.recipient_id
       or new.actor_id is distinct from old.actor_id
       or new.type is distinct from old.type
       or new.entity_type is distinct from old.entity_type
       or new.entity_id is distinct from old.entity_id
       or new.message is distinct from old.message then
      raise exception 'Somente o estado de leitura da notificação pode ser alterado.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_notification_fields_trigger on public.notifications;
create trigger protect_notification_fields_trigger before update on public.notifications
  for each row execute function public.protect_notification_fields();

-- Conversa direta idempotente entre dois usuários.
create or replace function public.get_or_create_direct_conversation(other_user_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  key text;
  conversation_id uuid;
begin
  if me is null or other_user_id is null or me = other_user_id then
    raise exception 'Usuário inválido.';
  end if;
  if not public.current_user_active() or public.is_blocked_between(me, other_user_id) then
    raise exception 'Não é possível iniciar esta conversa.';
  end if;
  if not exists (select 1 from public.profiles where id = other_user_id and is_suspended = false) then
    raise exception 'Perfil não encontrado.';
  end if;
  key := least(me::text, other_user_id::text) || ':' || greatest(me::text, other_user_id::text);
  select id into conversation_id from public.conversations where direct_key = key;
  if conversation_id is not null then
    return conversation_id;
  end if;
  insert into public.conversations (type, direct_key, created_by)
  values ('direct', key, me)
  returning id into conversation_id;
  insert into public.conversation_participants (conversation_id, user_id, role) values
    (conversation_id, me, 'owner'),
    (conversation_id, other_user_id, 'member')
  on conflict do nothing;
  return conversation_id;
end;
$$;

create or replace function public.mark_conversation_read(target_conversation_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.conversation_participants
  set last_read_at = now()
  where conversation_id = target_conversation_id and user_id = auth.uid();
$$;

-- ============================================================
-- Row Level Security
-- ============================================================

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','user_settings','posts','post_media','hashtags','post_hashtags','likes','comments',
    'saved_posts','post_shares','follows','blocks','reports','notifications','stories','story_views',
    'conversations','conversation_participants','messages','evolution_entries','training_programs',
    'program_modules','program_lessons','program_lesson_contents','product_categories','products',
    'product_images','product_variants','cart_items','orders','order_items','payments',
    'program_enrollments','lesson_progress','moderation_actions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
grant execute on function public.profile_counts(uuid) to authenticated;

-- Perfis e configurações
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (public.can_view_basic_profile(id));
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert to authenticated
  with check (id = auth.uid() and role = 'user' and is_suspended = false);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_platform_admin())
  with check (id = auth.uid() or public.is_platform_admin());
drop policy if exists profiles_delete_admin on public.profiles;
create policy profiles_delete_admin on public.profiles for delete to authenticated
  using (public.is_platform_admin() and id <> auth.uid());

drop policy if exists user_settings_own on public.user_settings;
create policy user_settings_own on public.user_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Posts e mídia
drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts for select to authenticated
  using (public.can_view_profile(author_id));
drop policy if exists posts_insert_own on public.posts;
create policy posts_insert_own on public.posts for insert to authenticated
  with check (author_id = auth.uid() and public.current_user_active());
drop policy if exists posts_update_own_or_mod on public.posts;
create policy posts_update_own_or_mod on public.posts for update to authenticated
  using (author_id = auth.uid() or public.is_moderator_or_admin())
  with check (author_id = auth.uid() or public.is_moderator_or_admin());
drop policy if exists posts_delete_own_or_mod on public.posts;
create policy posts_delete_own_or_mod on public.posts for delete to authenticated
  using (author_id = auth.uid() or public.is_moderator_or_admin());

drop policy if exists post_media_select on public.post_media;
create policy post_media_select on public.post_media for select to authenticated
  using (public.can_view_post(post_id));
drop policy if exists post_media_write_author on public.post_media;
create policy post_media_write_author on public.post_media for all to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and (p.author_id = auth.uid() or public.is_moderator_or_admin())))
  with check (exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid() and public.current_user_active()));

drop policy if exists hashtags_select on public.hashtags;
create policy hashtags_select on public.hashtags for select to authenticated using (auth.uid() is not null);
drop policy if exists post_hashtags_select on public.post_hashtags;
create policy post_hashtags_select on public.post_hashtags for select to authenticated
  using (public.can_view_post(post_id));

-- Interações
drop policy if exists likes_select on public.likes;
create policy likes_select on public.likes for select to authenticated using (public.can_view_post(post_id));
drop policy if exists likes_insert_own on public.likes;
create policy likes_insert_own on public.likes for insert to authenticated
  with check (user_id = auth.uid() and public.current_user_active() and public.can_view_post(post_id));
drop policy if exists likes_delete_own on public.likes;
create policy likes_delete_own on public.likes for delete to authenticated using (user_id = auth.uid());

drop policy if exists comments_select on public.comments;
create policy comments_select on public.comments for select to authenticated using (public.can_view_post(post_id));
drop policy if exists comments_insert_own on public.comments;
create policy comments_insert_own on public.comments for insert to authenticated
  with check (
    author_id = auth.uid() and public.current_user_active() and public.can_view_post(post_id)
    and exists (select 1 from public.posts p where p.id = post_id and (p.allow_comments or p.author_id = auth.uid()))
  );
drop policy if exists comments_update_own on public.comments;
create policy comments_update_own on public.comments for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());
drop policy if exists comments_delete_own_or_mod on public.comments;
create policy comments_delete_own_or_mod on public.comments for delete to authenticated
  using (author_id = auth.uid() or public.is_moderator_or_admin()
    or exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));

drop policy if exists saved_posts_own on public.saved_posts;
create policy saved_posts_own on public.saved_posts for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.current_user_active() and public.can_view_post(post_id));

drop policy if exists post_shares_select on public.post_shares;
create policy post_shares_select on public.post_shares for select to authenticated using (public.can_view_post(post_id));
drop policy if exists post_shares_insert_own on public.post_shares;
create policy post_shares_insert_own on public.post_shares for insert to authenticated
  with check (user_id = auth.uid() and public.current_user_active() and public.can_view_post(post_id));

-- Seguidores e bloqueios
drop policy if exists follows_select on public.follows;
create policy follows_select on public.follows for select to authenticated
  using (
    follower_id = auth.uid() or following_id = auth.uid() or public.is_moderator_or_admin()
    or (status = 'accepted' and public.can_view_profile(following_id))
  );
drop policy if exists follows_insert_own on public.follows;
create policy follows_insert_own on public.follows for insert to authenticated
  with check (
    follower_id = auth.uid() and public.current_user_active()
    and not public.is_blocked_between(auth.uid(), following_id)
    and exists (
      select 1 from public.profiles target
      where target.id = following_id and target.is_suspended = false
        and status = case when target.is_private then 'pending' else 'accepted' end
    )
  );
drop policy if exists follows_update_target on public.follows;
create policy follows_update_target on public.follows for update to authenticated
  using (following_id = auth.uid())
  with check (following_id = auth.uid() and status = 'accepted');
drop policy if exists follows_delete_own_or_target on public.follows;
create policy follows_delete_own_or_target on public.follows for delete to authenticated
  using (follower_id = auth.uid() or following_id = auth.uid());

drop policy if exists blocks_own on public.blocks;
create policy blocks_own on public.blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

-- Denúncias, notificações e stories
drop policy if exists reports_select on public.reports;
create policy reports_select on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_moderator_or_admin());
drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports for insert to authenticated
  with check (reporter_id = auth.uid() and public.current_user_active() and status = 'open');
drop policy if exists reports_update_mod on public.reports;
create policy reports_update_mod on public.reports for update to authenticated
  using (public.is_moderator_or_admin()) with check (public.is_moderator_or_admin());
drop policy if exists reports_delete_mod on public.reports;
create policy reports_delete_mod on public.reports for delete to authenticated
  using (public.is_moderator_or_admin());

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications for select to authenticated
  using (recipient_id = auth.uid());
drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications for delete to authenticated
  using (recipient_id = auth.uid());
-- Sem policy de INSERT: notificações são criadas por triggers/backend.

drop policy if exists stories_select on public.stories;
create policy stories_select on public.stories for select to authenticated
  using (public.can_view_story(id));
drop policy if exists stories_insert_own on public.stories;
create policy stories_insert_own on public.stories for insert to authenticated
  with check (author_id = auth.uid() and public.current_user_active());
drop policy if exists stories_update_own on public.stories;
create policy stories_update_own on public.stories for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());
drop policy if exists stories_delete_own_or_mod on public.stories;
create policy stories_delete_own_or_mod on public.stories for delete to authenticated
  using (author_id = auth.uid() or public.is_moderator_or_admin());

drop policy if exists story_views_select on public.story_views;
create policy story_views_select on public.story_views for select to authenticated
  using (viewer_id = auth.uid()
    or exists (select 1 from public.stories s where s.id = story_id and s.author_id = auth.uid()));
drop policy if exists story_views_insert_own on public.story_views;
create policy story_views_insert_own on public.story_views for insert to authenticated
  with check (viewer_id = auth.uid() and public.can_view_story(story_id));

-- Mensagens
drop policy if exists conversations_select_participant on public.conversations;
create policy conversations_select_participant on public.conversations for select to authenticated
  using (public.is_conversation_participant(id));
drop policy if exists conversations_insert_own on public.conversations;
create policy conversations_insert_own on public.conversations for insert to authenticated
  with check (created_by = auth.uid() and public.current_user_active());
drop policy if exists conversations_update_owner on public.conversations;
create policy conversations_update_owner on public.conversations for update to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid());

drop policy if exists participants_select on public.conversation_participants;
create policy participants_select on public.conversation_participants for select to authenticated
  using (public.is_conversation_participant(conversation_id));
drop policy if exists participants_insert_creator on public.conversation_participants;
create policy participants_insert_creator on public.conversation_participants for insert to authenticated
  with check (
    exists (select 1 from public.conversations c where c.id = conversation_id and c.created_by = auth.uid())
    and not public.is_blocked_between(auth.uid(), user_id)
  );
drop policy if exists participants_delete_self_or_creator on public.conversation_participants;
create policy participants_delete_self_or_creator on public.conversation_participants for delete to authenticated
  using (user_id = auth.uid()
    or exists (select 1 from public.conversations c where c.id = conversation_id and c.created_by = auth.uid()));

drop policy if exists messages_select_participant on public.messages;
create policy messages_select_participant on public.messages for select to authenticated
  using (public.is_conversation_participant(conversation_id));
drop policy if exists messages_insert_participant on public.messages;
create policy messages_insert_participant on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_message_conversation(conversation_id));
drop policy if exists messages_update_own on public.messages;
create policy messages_update_own on public.messages for update to authenticated
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());
drop policy if exists messages_delete_own_or_mod on public.messages;
create policy messages_delete_own_or_mod on public.messages for delete to authenticated
  using (sender_id = auth.uid() or public.is_moderator_or_admin());

-- Evolução: privada por padrão; compartilhamento é por registro.
drop policy if exists evolution_select on public.evolution_entries;
create policy evolution_select on public.evolution_entries for select to authenticated
  using (public.can_view_evolution(id));
drop policy if exists evolution_insert_own on public.evolution_entries;
create policy evolution_insert_own on public.evolution_entries for insert to authenticated
  with check (user_id = auth.uid() and public.current_user_active());
drop policy if exists evolution_update_own on public.evolution_entries;
create policy evolution_update_own on public.evolution_entries for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists evolution_delete_own on public.evolution_entries;
create policy evolution_delete_own on public.evolution_entries for delete to authenticated
  using (user_id = auth.uid());

-- Programas: somente admin publica; conteúdo pago exige matrícula ativa.
drop policy if exists programs_select on public.training_programs;
create policy programs_select on public.training_programs for select to authenticated
  using (status = 'published' or public.is_platform_admin());
drop policy if exists programs_write_admin on public.training_programs;
create policy programs_write_admin on public.training_programs for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin() and created_by = auth.uid());

drop policy if exists program_modules_select on public.program_modules;
create policy program_modules_select on public.program_modules for select to authenticated
  using (public.is_platform_admin()
    or exists (select 1 from public.training_programs p where p.id = program_id and p.status = 'published'));
drop policy if exists program_modules_write_admin on public.program_modules;
create policy program_modules_write_admin on public.program_modules for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists program_lessons_select on public.program_lessons;
create policy program_lessons_select on public.program_lessons for select to authenticated
  using (public.is_platform_admin()
    or exists (
      select 1 from public.program_modules m
      join public.training_programs p on p.id = m.program_id
      where m.id = module_id and p.status = 'published'
    ));
drop policy if exists program_lessons_write_admin on public.program_lessons;
create policy program_lessons_write_admin on public.program_lessons for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists lesson_contents_select on public.program_lesson_contents;
create policy lesson_contents_select on public.program_lesson_contents for select to authenticated
  using (public.can_view_lesson_content(lesson_id));
drop policy if exists lesson_contents_write_admin on public.program_lesson_contents;
create policy lesson_contents_write_admin on public.program_lesson_contents for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists enrollments_select on public.program_enrollments;
create policy enrollments_select on public.program_enrollments for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());
-- Cliente só pode se matricular sozinho em programa gratuito publicado.
-- Matrícula paga é criada pelo backend após webhook de pagamento aprovado.
drop policy if exists enrollments_insert_free_own on public.program_enrollments;
create policy enrollments_insert_free_own on public.program_enrollments for insert to authenticated
  with check (
    user_id = auth.uid() and source = 'free' and status = 'active' and payment_id is null
    and public.current_user_active()
    and exists (select 1 from public.training_programs p
      where p.id = program_id and p.status = 'published' and p.price_cents = 0)
  );
drop policy if exists enrollments_write_admin on public.program_enrollments;
create policy enrollments_write_admin on public.program_enrollments for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
drop policy if exists enrollments_delete_admin on public.program_enrollments;
create policy enrollments_delete_admin on public.program_enrollments for delete to authenticated
  using (public.is_platform_admin());

drop policy if exists lesson_progress_own on public.lesson_progress;
create policy lesson_progress_own on public.lesson_progress for all to authenticated
  using (user_id = auth.uid() or public.is_platform_admin())
  with check (user_id = auth.uid() and public.can_view_lesson_content(lesson_id));

-- Loja: somente admin vende/publica. Usuários comuns apenas compram (carrinho).
drop policy if exists product_categories_select on public.product_categories;
create policy product_categories_select on public.product_categories for select to authenticated
  using (is_active or public.is_platform_admin());
drop policy if exists product_categories_write_admin on public.product_categories;
create policy product_categories_write_admin on public.product_categories for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists products_select on public.products;
create policy products_select on public.products for select to authenticated
  using (status = 'active' or public.is_platform_admin());
drop policy if exists products_write_admin on public.products;
create policy products_write_admin on public.products for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin() and created_by = auth.uid());

drop policy if exists product_images_select on public.product_images;
create policy product_images_select on public.product_images for select to authenticated
  using (public.is_platform_admin()
    or exists (select 1 from public.products p where p.id = product_id and p.status = 'active'));
drop policy if exists product_images_write_admin on public.product_images;
create policy product_images_write_admin on public.product_images for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists product_variants_select on public.product_variants;
create policy product_variants_select on public.product_variants for select to authenticated
  using (public.is_platform_admin()
    or (is_active and exists (select 1 from public.products p where p.id = product_id and p.status = 'active')));
drop policy if exists product_variants_write_admin on public.product_variants;
create policy product_variants_write_admin on public.product_variants for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists cart_items_own on public.cart_items;
create policy cart_items_own on public.cart_items for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid() and public.current_user_active()
    and exists (select 1 from public.products p where p.id = product_id and p.status = 'active')
    and (variant_id is null or exists (
      select 1 from public.product_variants v
      where v.id = variant_id and v.product_id = product_id and v.is_active
    ))
  );

-- Pedidos/pagamentos: leitura do dono/admin; escrita somente backend (service_role ignora RLS).
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());
drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items for select to authenticated
  using (public.is_platform_admin()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());

drop policy if exists moderation_actions_select on public.moderation_actions;
create policy moderation_actions_select on public.moderation_actions for select to authenticated
  using (public.is_moderator_or_admin());
drop policy if exists moderation_actions_insert on public.moderation_actions;
create policy moderation_actions_insert on public.moderation_actions for insert to authenticated
  with check (actor_id = auth.uid() and public.is_moderator_or_admin());

-- ============================================================
-- Storage (todos os buckets privados; app usa URLs assinadas)
-- Convenções de caminho:
-- avatars/{user_id}/arquivo
-- post-media/{author_id}/{post_id}/arquivo
-- story-media/{author_id}/{story_id}/arquivo
-- message-media/{conversation_id}/{sender_id}/arquivo
-- evolution-media/{user_id}/{entry_id}/arquivo
-- program-media/{program_id}/cover/arquivo
-- program-media/{program_id}/lessons/{lesson_id}/arquivo
-- product-media/{product_id}/arquivo
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars','avatars',false,10485760,array['image/jpeg','image/png','image/webp','image/gif']),
  ('post-media','post-media',false,209715200,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime','video/webm']),
  ('story-media','story-media',false,104857600,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime','video/webm']),
  ('message-media','message-media',false,104857600,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime','video/webm','application/pdf']),
  ('evolution-media','evolution-media',false,20971520,array['image/jpeg','image/png','image/webp']),
  ('program-media','program-media',false,1073741824,array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm','application/pdf']),
  ('product-media','product-media',false,20971520,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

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
    -- Privado por padrão: só lê quem pode ver o registro específico que aponta para este arquivo.
    return exists (
      select 1 from public.evolution_entries e
      where e.photo_path = object_name and public.can_view_evolution(e.id)
    );
  elsif bucket = 'program-media' then
    if parts[2] = 'cover' then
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

create or replace function public.storage_can_write(bucket text, object_name text)
returns boolean language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
begin
  if auth.uid() is null or not public.current_user_active() then return false; end if;
  if bucket in ('avatars','evolution-media') then
    return public.safe_uuid(parts[1]) = auth.uid();
  elsif bucket = 'post-media' then
    return public.safe_uuid(parts[1]) = auth.uid()
      and public.safe_uuid(parts[2]) is not null
      and exists (select 1 from public.posts p where p.id = public.safe_uuid(parts[2]) and p.author_id = auth.uid());
  elsif bucket = 'story-media' then
    return public.safe_uuid(parts[1]) = auth.uid();
  elsif bucket = 'message-media' then
    return public.safe_uuid(parts[2]) = auth.uid()
      and public.safe_uuid(parts[1]) is not null
      and public.can_message_conversation(public.safe_uuid(parts[1]));
  elsif bucket in ('program-media','product-media') then
    return public.is_platform_admin();
  end if;
  return false;
end;
$$;

-- Policies de Storage recriadas de forma idempotente.
do $$
declare b text;
begin
  foreach b in array array['avatars','post-media','story-media','message-media','evolution-media','program-media','product-media'] loop
    execute format('drop policy if exists %I on storage.objects', 'movah_' || replace(b,'-','_') || '_select');
    execute format('create policy %I on storage.objects for select to authenticated using (bucket_id = %L and public.storage_can_read(bucket_id, name))',
      'movah_' || replace(b,'-','_') || '_select', b);
    execute format('drop policy if exists %I on storage.objects', 'movah_' || replace(b,'-','_') || '_insert');
    execute format('create policy %I on storage.objects for insert to authenticated with check (bucket_id = %L and public.storage_can_write(bucket_id, name))',
      'movah_' || replace(b,'-','_') || '_insert', b);
    execute format('drop policy if exists %I on storage.objects', 'movah_' || replace(b,'-','_') || '_update');
    execute format('create policy %I on storage.objects for update to authenticated using (bucket_id = %L and public.storage_can_write(bucket_id, name)) with check (bucket_id = %L and public.storage_can_write(bucket_id, name))',
      'movah_' || replace(b,'-','_') || '_update', b, b);
    execute format('drop policy if exists %I on storage.objects', 'movah_' || replace(b,'-','_') || '_delete');
    execute format('create policy %I on storage.objects for delete to authenticated using (bucket_id = %L and public.storage_can_write(bucket_id, name))',
      'movah_' || replace(b,'-','_') || '_delete', b);
  end loop;
end;
$$;

-- Realtime para mensagens, notificações e interações principais.
do $$
declare t text;
begin
  foreach t in array array['messages','notifications','posts','comments','likes','follows','stories'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- Para promover o dono da plataforma depois do primeiro cadastro, execute manualmente:
-- update public.profiles set role = 'admin' where username = 'seu_usuario';

-- ============================================================================
-- INÍCIO: 20261218010000_movah_admin_commercial.sql
-- ============================================================================

-- Movah — área administrativa comercial, publicações oficiais e auditoria.
-- Migration incremental: execute depois de 20261218000000_movah_schema.sql.
-- Não contém dados simulados nem confirmação manual de pagamento Pix.

-- ============================================================
-- Publicações oficiais/promocionais do admin
-- ============================================================

alter table public.posts
  add column if not exists is_official boolean not null default false,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists promotion_priority int not null default 0,
  add column if not exists promotion_starts_at timestamptz,
  add column if not exists promotion_ends_at timestamptz,
  add column if not exists cta_label text,
  add column if not exists cta_program_id uuid references public.training_programs(id) on delete set null,
  add column if not exists cta_product_id uuid references public.products(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'posts_promotion_priority_range'
      and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_promotion_priority_range
      check (promotion_priority between 0 and 100);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'posts_promotion_window_valid'
      and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_promotion_window_valid
      check (
        promotion_starts_at is null
        or promotion_ends_at is null
        or promotion_ends_at > promotion_starts_at
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'posts_cta_label_length'
      and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_cta_label_length
      check (cta_label is null or char_length(trim(cta_label)) between 2 and 60);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'posts_single_cta_target'
      and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_single_cta_target
      check (cta_program_id is null or cta_product_id is null);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'posts_promotion_fields_require_official'
      and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_promotion_fields_require_official
      check (
        is_official
        or (
          is_pinned = false
          and promotion_priority = 0
          and promotion_starts_at is null
          and promotion_ends_at is null
          and cta_label is null
          and cta_program_id is null
          and cta_product_id is null
        )
      );
  end if;
end;
$$;

create index if not exists posts_official_active_idx
  on public.posts (is_pinned desc, promotion_priority desc, created_at desc)
  where is_official = true;
create index if not exists posts_official_window_idx
  on public.posts (promotion_starts_at, promotion_ends_at)
  where is_official = true;
create index if not exists posts_cta_program_idx
  on public.posts (cta_program_id)
  where cta_program_id is not null;
create index if not exists posts_cta_product_idx
  on public.posts (cta_product_id)
  where cta_product_id is not null;

create or replace function public.is_official_post_active(
  official boolean,
  starts_at timestamptz,
  ends_at timestamptz
)
returns boolean language sql stable as $$
  select coalesce(official, false)
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now());
$$;

-- Uma publicação oficial ativa é visível para todos os usuários autenticados,
-- mesmo que não sigam o admin ou que o perfil do admin seja privado.
-- Antes do início agendado, ela fica restrita ao autor/moderação/admin.
-- Depois do fim, volta às regras normais de visibilidade do autor.
create or replace function public.can_view_post(target_post_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.posts p
    where p.id = target_post_id
      and (
        p.author_id = auth.uid()
        or public.is_moderator_or_admin()
        or (
          public.is_official_post_active(
            p.is_official,
            p.promotion_starts_at,
            p.promotion_ends_at
          )
          and exists (
            select 1 from public.profiles author
            where author.id = p.author_id and author.is_suspended = false
          )
        )
        or (
          not (
            p.is_official
            and p.promotion_starts_at is not null
            and p.promotion_starts_at > now()
          )
          and public.can_view_profile(p.author_id)
        )
      )
  );
$$;

-- O perfil básico já era visível para descoberta/solicitação de seguir na
-- migration inicial, portanto o autor oficial continua identificável sem
-- liberar as demais publicações de um perfil privado.

drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts for select to authenticated
  using (
    author_id = auth.uid()
    or public.is_moderator_or_admin()
    or (
      public.is_official_post_active(is_official, promotion_starts_at, promotion_ends_at)
      and exists (
        select 1 from public.profiles author
        where author.id = author_id and author.is_suspended = false
      )
    )
    or (
      not (is_official and promotion_starts_at is not null and promotion_starts_at > now())
      and public.can_view_profile(author_id)
    )
  );

-- Somente admin altera campos oficiais/promocionais. Moderador pode editar a
-- legenda de conteúdo, mas não pode transformar nem despromover uma publicação.
create or replace function public.protect_post_promotion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  promotion_changed boolean;
begin
  if tg_op = 'UPDATE' then
    if old.is_official and auth.uid() is not null and not public.is_platform_admin() then
      raise exception 'Somente o admin da plataforma pode alterar uma publicação oficial.';
    end if;
    if auth.uid() is not null and new.author_id is distinct from old.author_id then
      raise exception 'Não é possível alterar o autor de uma publicação.';
    end if;
    if auth.uid() is not null and new.post_type is distinct from old.post_type then
      raise exception 'Não é possível alterar o tipo de uma publicação já criada.';
    end if;

    promotion_changed :=
      new.is_official is distinct from old.is_official
      or new.is_pinned is distinct from old.is_pinned
      or new.promotion_priority is distinct from old.promotion_priority
      or new.promotion_starts_at is distinct from old.promotion_starts_at
      or new.promotion_ends_at is distinct from old.promotion_ends_at
      or new.cta_label is distinct from old.cta_label
      or new.cta_program_id is distinct from old.cta_program_id
      or new.cta_product_id is distinct from old.cta_product_id;
  else
    promotion_changed :=
      new.is_official
      or new.is_pinned
      or new.promotion_priority <> 0
      or new.promotion_starts_at is not null
      or new.promotion_ends_at is not null
      or new.cta_label is not null
      or new.cta_program_id is not null
      or new.cta_product_id is not null;
  end if;

  if promotion_changed and auth.uid() is not null and not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode criar ou alterar publicações oficiais.';
  end if;

  if new.is_official and promotion_changed then
    if not exists (
      select 1 from public.profiles author
      where author.id = new.author_id
        and author.role = 'admin'
        and author.is_suspended = false
    ) then
      raise exception 'Publicação oficial precisa ser de autoria de um admin ativo da Movah.';
    end if;
  end if;

  if new.cta_program_id is not null and promotion_changed then
    if not exists (
      select 1 from public.training_programs program
      where program.id = new.cta_program_id and program.status = 'published'
    ) then
      raise exception 'O CTA precisa apontar para um programa publicado.';
    end if;
  end if;

  if new.cta_product_id is not null and promotion_changed then
    if not exists (
      select 1 from public.products product
      where product.id = new.cta_product_id and product.status = 'active'
    ) then
      raise exception 'O CTA precisa apontar para um produto ativo na loja.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists protect_post_promotion_trigger on public.posts;
create trigger protect_post_promotion_trigger
  before insert or update on public.posts
  for each row execute function public.protect_post_promotion();

create or replace function public.protect_official_post_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.is_official and auth.uid() is not null and not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode excluir uma publicação oficial.';
  end if;
  return old;
end;
$$;

drop trigger if exists protect_official_post_delete_trigger on public.posts;
create trigger protect_official_post_delete_trigger
  before delete on public.posts
  for each row execute function public.protect_official_post_delete();

create or replace function public.protect_official_post_media_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and not public.is_platform_admin()
     and exists (
       select 1 from public.posts p
       where p.id = old.post_id and p.is_official
     ) then
    raise exception 'Somente o admin da plataforma pode excluir mídia de publicação oficial.';
  end if;
  return old;
end;
$$;

drop trigger if exists protect_official_post_media_delete_trigger on public.post_media;
create trigger protect_official_post_media_delete_trigger
  before delete on public.post_media
  for each row execute function public.protect_official_post_media_delete();

-- Moderador/admin pode corrigir texto de comentários e stories na aba Conteúdo.
-- Os campos oficiais continuam protegidos pelo trigger acima.
drop policy if exists comments_update_own on public.comments;
drop policy if exists comments_update_own_or_mod on public.comments;
create policy comments_update_own_or_mod on public.comments for update to authenticated
  using (author_id = auth.uid() or public.is_moderator_or_admin())
  with check (author_id = auth.uid() or public.is_moderator_or_admin());

drop policy if exists stories_update_own on public.stories;
drop policy if exists stories_update_own_or_mod on public.stories;
create policy stories_update_own_or_mod on public.stories for update to authenticated
  using (author_id = auth.uid() or public.is_moderator_or_admin())
  with check (author_id = auth.uid() or public.is_moderator_or_admin());

-- Mídia de publicação oficial: admin pode gerenciar a própria mídia oficial;
-- moderador pode excluir mídia de conteúdo removido, mas não inserir mídia
-- em publicação de outra pessoa.
drop policy if exists post_media_write_author on public.post_media;
create policy post_media_write_author on public.post_media for all to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and (p.author_id = auth.uid() or public.is_moderator_or_admin())
    )
  )
  with check (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.author_id = auth.uid()
        and public.current_user_active()
    )
  );

-- ============================================================
-- Usuários: exclusão real pelo servidor e proteção do último admin
-- ============================================================

-- A exclusão definitiva passa exclusivamente pela rota server-side do Next.js,
-- que valida o JWT, confirma o papel admin e usa service_role somente no servidor.
drop policy if exists profiles_delete_admin on public.profiles;

-- Preserva registros comerciais/auditoria de forma anonimizada quando uma conta
-- é excluída, em vez de bloquear a exclusão ou apagar histórico financeiro.
alter table public.training_programs alter column created_by drop not null;
alter table public.products alter column created_by drop not null;
alter table public.orders alter column user_id drop not null;
alter table public.payments alter column user_id drop not null;
alter table public.moderation_actions alter column actor_id drop not null;

do $$
declare
  fk record;
begin
  for fk in
    select con.conname, rel.relname as table_name
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and con.contype = 'f'
      and (
        (rel.relname = 'training_programs' and pg_get_constraintdef(con.oid) like 'FOREIGN KEY (created_by)%')
        or (rel.relname = 'products' and pg_get_constraintdef(con.oid) like 'FOREIGN KEY (created_by)%')
        or (rel.relname = 'orders' and pg_get_constraintdef(con.oid) like 'FOREIGN KEY (user_id)%')
        or (rel.relname = 'payments' and pg_get_constraintdef(con.oid) like 'FOREIGN KEY (user_id)%')
        or (rel.relname = 'moderation_actions' and pg_get_constraintdef(con.oid) like 'FOREIGN KEY (actor_id)%')
      )
  loop
    execute format('alter table public.%I drop constraint %I', fk.table_name, fk.conname);
  end loop;
end;
$$;

alter table public.training_programs
  add constraint training_programs_created_by_fkey
  foreign key (created_by) references public.profiles(id) on delete set null;
alter table public.products
  add constraint products_created_by_fkey
  foreign key (created_by) references public.profiles(id) on delete set null;
alter table public.orders
  add constraint orders_user_id_fkey
  foreign key (user_id) references public.profiles(id) on delete set null;
alter table public.payments
  add constraint payments_user_id_fkey
  foreign key (user_id) references public.profiles(id) on delete set null;
alter table public.moderation_actions
  add constraint moderation_actions_actor_id_fkey
  foreign key (actor_id) references public.profiles(id) on delete set null;

-- Impede autopromoção, remoção da própria suspensão e deixar a Movah sem admin.
create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    if new.role is distinct from old.role or new.is_suspended is distinct from old.is_suspended then
      raise exception 'Somente o admin da plataforma pode alterar papel ou suspensão.';
    end if;
  end if;

  if auth.uid() is not null
     and old.role = 'admin'
     and old.is_suspended = false
     and (new.role <> 'admin' or new.is_suspended = true)
     and not exists (
       select 1 from public.profiles other_admin
       where other_admin.id <> old.id
         and other_admin.role = 'admin'
         and other_admin.is_suspended = false
     ) then
    raise exception 'A Movah precisa manter pelo menos um admin ativo.';
  end if;

  return new;
end;
$$;

-- Programas/produtos criados por um admin que depois foi excluído continuam
-- editáveis por outro admin, mesmo com created_by anonimizado (null).
drop policy if exists programs_write_admin on public.training_programs;
create policy programs_write_admin on public.training_programs for all to authenticated
  using (public.is_platform_admin())
  with check (
    public.is_platform_admin()
    and (created_by = auth.uid() or created_by is null)
  );

drop policy if exists products_write_admin on public.products;
create policy products_write_admin on public.products for all to authenticated
  using (public.is_platform_admin())
  with check (
    public.is_platform_admin()
    and (created_by = auth.uid() or created_by is null)
  );

-- ============================================================
-- Pedidos: operação logística sem confirmação manual de Pix
-- ============================================================

alter table public.orders
  add column if not exists fulfillment_status text not null default 'not_started',
  add column if not exists tracking_code text,
  add column if not exists admin_notes text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_fulfillment_status_valid'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_fulfillment_status_valid
      check (fulfillment_status in ('not_started','preparing','shipped','delivered','cancelled'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_tracking_code_length'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_tracking_code_length
      check (tracking_code is null or char_length(trim(tracking_code)) between 2 and 120);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_admin_notes_length'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_admin_notes_length
      check (admin_notes is null or char_length(admin_notes) <= 2000);
  end if;
end;
$$;

create index if not exists orders_fulfillment_idx
  on public.orders (fulfillment_status, created_at desc);
create index if not exists payments_status_created_idx
  on public.payments (status, created_at desc);
create index if not exists moderation_actions_created_idx
  on public.moderation_actions (created_at desc);
create index if not exists moderation_actions_target_idx
  on public.moderation_actions (target_type, target_id, created_at desc);

-- Atualiza somente a operação do pedido. Não permite marcar Pix como pago:
-- o pedido já precisa estar pago/em operação por confirmação real do backend.
create or replace function public.admin_update_order_fulfillment(
  target_order_id uuid,
  next_fulfillment_status text,
  next_tracking_code text default null,
  next_admin_notes text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  current_order public.orders;
  updated_order public.orders;
  next_order_status text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode atualizar pedidos.';
  end if;

  if next_fulfillment_status not in ('not_started','preparing','shipped','delivered','cancelled') then
    raise exception 'Status operacional inválido.';
  end if;

  select * into current_order
  from public.orders
  where id = target_order_id
  for update;

  if not found then
    raise exception 'Pedido não encontrado.';
  end if;

  if current_order.status not in ('paid','processing','shipped','delivered') then
    raise exception 'Pedido ainda não confirmado como pago; a operação não pode ser alterada manualmente.';
  end if;

  if current_order.fulfillment_status = 'delivered'
     and next_fulfillment_status <> 'delivered' then
    raise exception 'Pedido entregue não pode voltar para uma etapa anterior.';
  end if;

  if current_order.fulfillment_status = 'cancelled'
     and next_fulfillment_status <> 'cancelled' then
    raise exception 'Operação cancelada não pode ser reaberta por esta função.';
  end if;

  next_order_status := case next_fulfillment_status
    when 'preparing' then 'processing'
    when 'shipped' then 'shipped'
    when 'delivered' then 'delivered'
    when 'cancelled' then 'cancelled'
    else current_order.status
  end;

  update public.orders
  set fulfillment_status = next_fulfillment_status,
      tracking_code = nullif(trim(coalesce(next_tracking_code, '')), ''),
      admin_notes = nullif(trim(coalesce(next_admin_notes, '')), ''),
      status = next_order_status
  where id = target_order_id
  returning * into updated_order;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'update_order_fulfillment',
    'order',
    target_order_id,
    jsonb_build_object(
      'from_fulfillment_status', current_order.fulfillment_status,
      'to_fulfillment_status', next_fulfillment_status,
      'from_order_status', current_order.status,
      'to_order_status', next_order_status,
      'tracking_code', updated_order.tracking_code
    )
  );

  return updated_order;
end;
$$;

grant execute on function public.admin_update_order_fulfillment(uuid, text, text, text) to authenticated;

-- ============================================================
-- Métricas comerciais reais (somente admin)
-- ============================================================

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

-- Auditoria: moderador/admin registra a própria ação; ninguém edita/apaga pelo cliente.
drop policy if exists moderation_actions_select on public.moderation_actions;
create policy moderation_actions_select on public.moderation_actions for select to authenticated
  using (public.is_moderator_or_admin());
drop policy if exists moderation_actions_insert on public.moderation_actions;
create policy moderation_actions_insert on public.moderation_actions for insert to authenticated
  with check (actor_id = auth.uid() and public.is_moderator_or_admin());

-- ============================================================================
-- INÍCIO: 20261219000000_movah_manual_pix_whatsapp.sql
-- ============================================================================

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

-- ============================================================================
-- INÍCIO: 20261220000000_movah_admin_dashboard_audit.sql
-- ============================================================================

-- Movah — página administrativa separada (/admin), dashboard e rastreio.
-- Aplicar depois das três migrations anteriores.
-- Todas as RPCs validam o papel no banco. Mensagens privadas e o conteúdo
-- da evolução privada não são expostos: evolução entra só como contagem.

create index if not exists profiles_created_idx on public.profiles (created_at desc);
create index if not exists comments_author_created_idx on public.comments (author_id, created_at desc);
create index if not exists stories_created_idx on public.stories (created_at desc);
create index if not exists likes_created_idx on public.likes (created_at desc);
create index if not exists post_shares_created_idx on public.post_shares (created_at desc);
create index if not exists reports_target_idx on public.reports (target_type, target_id, created_at desc);
create index if not exists moderation_actions_created_idx on public.moderation_actions (created_at desc);
create index if not exists moderation_actions_target_idx on public.moderation_actions (target_type, target_id, created_at desc);
create index if not exists payments_confirmed_idx on public.payments (confirmed_at desc) where confirmed_at is not null;
create index if not exists payments_request_code_idx on public.payments (request_code) where request_code is not null;
create index if not exists orders_request_code_idx on public.orders (request_code) where request_code is not null;
create index if not exists enrollments_created_idx on public.program_enrollments (created_at desc);
create index if not exists order_items_product_idx on public.order_items (product_id, created_at desc);

-- ============================================================
-- Dashboard completo (somente admin)
-- ============================================================

create or replace function public.admin_dashboard(p_period_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  period_days int := case when p_period_days in (7, 30, 90) then p_period_days else 30 end;
  start_day date := (now() at time zone 'America/Sao_Paulo')::date - (period_days - 1);
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver o dashboard completo.';
  end if;

  select jsonb_build_object(
    'period_days', period_days,
    'generated_at', now(),
    'kpis', jsonb_build_object(
      'users_total', (select count(*) from public.profiles),
      'users_new_today', (
        select count(*) from public.profiles
        where (created_at at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
      ),
      'users_new_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days'),
      'users_new_30d', (select count(*) from public.profiles where created_at >= now() - interval '30 days'),
      'users_suspended', (select count(*) from public.profiles where is_suspended),
      'posts_total', (select count(*) from public.posts where post_type = 'feed'),
      'reels_total', (select count(*) from public.posts where post_type = 'reel'),
      'stories_active', (select count(*) from public.stories where expires_at > now()),
      'comments_total', (select count(*) from public.comments),
      'programs_total', (select count(*) from public.training_programs),
      'programs_published', (select count(*) from public.training_programs where status = 'published'),
      'enrollments_active', (
        select count(*) from public.program_enrollments
        where status = 'active' and (expires_at is null or expires_at > now())
      ),
      'products_total', (select count(*) from public.products),
      'products_active', (select count(*) from public.products where status = 'active'),
      'orders_waiting_pix', (
        select count(*) from public.payments
        where provider = 'manual_whatsapp' and status = 'pending'
      ),
      'pix_waiting_cents', coalesce((
        select sum(amount_cents) from public.payments
        where provider = 'manual_whatsapp' and status = 'pending'
      ), 0),
      'manual_pix_revenue_period_cents', coalesce((
        select sum(amount_cents) from public.payments
        where provider = 'manual_whatsapp'
          and status = 'approved'
          and (confirmed_at at time zone 'America/Sao_Paulo')::date >= start_day
      ), 0),
      'manual_pix_confirmed_period_count', (
        select count(*) from public.payments
        where provider = 'manual_whatsapp'
          and status = 'approved'
          and (confirmed_at at time zone 'America/Sao_Paulo')::date >= start_day
      ),
      'reports_open', (select count(*) from public.reports where status in ('open', 'reviewing'))
    ),
    'series', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'day', days.day,
          'signups', (
            select count(*) from public.profiles p
            where (p.created_at at time zone 'America/Sao_Paulo')::date = days.day
          ),
          'posts', (
            select count(*) from public.posts p
            where p.post_type = 'feed'
              and (p.created_at at time zone 'America/Sao_Paulo')::date = days.day
          ),
          'reels', (
            select count(*) from public.posts p
            where p.post_type = 'reel'
              and (p.created_at at time zone 'America/Sao_Paulo')::date = days.day
          ),
          'orders', (
            select count(*) from public.orders o
            where (o.created_at at time zone 'America/Sao_Paulo')::date = days.day
          ),
          'manual_pix_revenue_cents', coalesce((
            select sum(pay.amount_cents) from public.payments pay
            where pay.provider = 'manual_whatsapp'
              and pay.status = 'approved'
              and (pay.confirmed_at at time zone 'America/Sao_Paulo')::date = days.day
          ), 0)
        )
        order by days.day
      )
      from (select day::date as day from generate_series(start_day, (now() at time zone 'America/Sao_Paulo')::date, interval '1 day') as generated(day)) days
    ), '[]'::jsonb),
    'rankings', jsonb_build_object(
      'top_content', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.interactions desc, ranked.created_at desc)
        from (
          select
            p.id,
            p.post_type,
            left(p.caption, 180) as caption,
            author.username as author_username,
            (select count(*) from public.likes l where l.post_id = p.id) as likes_count,
            (select count(*) from public.comments c where c.post_id = p.id) as comments_count,
            (select count(*) from public.post_shares s where s.post_id = p.id) as shares_count,
            (
              (select count(*) from public.likes l where l.post_id = p.id)
              + (select count(*) from public.comments c where c.post_id = p.id)
              + (select count(*) from public.post_shares s where s.post_id = p.id)
            ) as interactions,
            p.created_at
          from public.posts p
          left join public.profiles author on author.id = p.author_id
          order by interactions desc, p.created_at desc
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'top_programs', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.enrollments desc, ranked.title)
        from (
          select
            program.id,
            program.title,
            program.status,
            count(enrollment.id) as enrollments,
            count(enrollment.id) filter (
              where enrollment.status = 'active'
                and (enrollment.expires_at is null or enrollment.expires_at > now())
            ) as active_enrollments
          from public.training_programs program
          left join public.program_enrollments enrollment on enrollment.program_id = program.id
          group by program.id, program.title, program.status
          order by enrollments desc, program.title
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'top_products', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.quantity desc, ranked.revenue_cents desc)
        from (
          select
            item.product_id as id,
            item.product_name as name,
            sum(item.quantity) as quantity,
            count(distinct item.order_id) as orders,
            sum(item.quantity * item.unit_price_cents) as revenue_cents
          from public.order_items item
          join public.orders ord on ord.id = item.order_id
          where ord.status in ('paid', 'processing', 'shipped', 'delivered')
          group by item.product_id, item.product_name
          order by quantity desc, revenue_cents desc
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'top_users', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.public_actions desc, ranked.username)
        from (
          select
            profile.id,
            profile.username,
            profile.display_name,
            (select count(*) from public.posts p where p.author_id = profile.id and p.post_type = 'feed') as posts,
            (select count(*) from public.posts p where p.author_id = profile.id and p.post_type = 'reel') as reels,
            (select count(*) from public.comments c where c.author_id = profile.id) as comments,
            (select count(*) from public.stories s where s.author_id = profile.id) as stories,
            (
              (select count(*) from public.posts p where p.author_id = profile.id)
              + (select count(*) from public.comments c where c.author_id = profile.id)
              + (select count(*) from public.stories s where s.author_id = profile.id)
            ) as public_actions
          from public.profiles profile
          order by public_actions desc, profile.username
          limit 8
        ) ranked
      ), '[]'::jsonb)
    ),
    'alerts', jsonb_build_object(
      'oldest_waiting_pix', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.created_at)
        from (
          select
            payment.id,
            payment.request_code,
            buyer.username as buyer_username,
            payment.amount_cents,
            payment.currency,
            payment.created_at,
            coalesce(payment.pix_expires_at, ord.expires_at) as expires_at,
            case when payment.program_id is not null then 'program' else 'shop' end as kind
          from public.payments payment
          left join public.profiles buyer on buyer.id = payment.user_id
          left join public.orders ord on ord.id = payment.order_id
          where payment.provider = 'manual_whatsapp' and payment.status = 'pending'
          order by payment.created_at
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'low_stock', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.stock_quantity, ranked.name)
        from (
          select id, name, null::text as variant_name, stock_quantity, status
          from public.products
          where status = 'active' and stock_quantity <= 5
          union all
          select product.id, product.name, variant.name, variant.stock_quantity, product.status
          from public.product_variants variant
          join public.products product on product.id = variant.product_id
          where product.status = 'active' and variant.is_active and variant.stock_quantity <= 5
          order by stock_quantity, name
          limit 12
        ) ranked
      ), '[]'::jsonb),
      'open_reports', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.created_at)
        from (
          select
            report.id,
            report.target_type,
            report.reason,
            report.status,
            reporter.username as reporter_username,
            report.created_at
          from public.reports report
          left join public.profiles reporter on reporter.id = report.reporter_id
          where report.status in ('open', 'reviewing')
          order by report.created_at
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'official_posts', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.sort_at)
        from (
          select
            post.id,
            left(post.caption, 180) as caption,
            case
              when post.promotion_starts_at is not null and post.promotion_starts_at > now() then 'scheduled'
              else 'expiring'
            end as state,
            post.promotion_starts_at as starts_at,
            post.promotion_ends_at as ends_at,
            coalesce(post.promotion_starts_at, post.promotion_ends_at) as sort_at
          from public.posts post
          where post.is_official
            and (
              (post.promotion_starts_at is not null and post.promotion_starts_at > now())
              or (
                public.is_official_post_active(post.is_official, post.promotion_starts_at, post.promotion_ends_at)
                and post.promotion_ends_at is not null
                and post.promotion_ends_at <= now() + interval '7 days'
              )
            )
          order by sort_at
          limit 8
        ) ranked
      ), '[]'::jsonb)
    )
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_dashboard(int) from public, anon;
grant execute on function public.admin_dashboard(int) to authenticated;

-- ============================================================
-- Diretório de usuários (somente admin)
-- ============================================================

create or replace function public.admin_user_directory(
  p_search text default '',
  p_role text default 'all',
  p_status text default 'all',
  p_created_days int default 0,
  p_activity text default 'all',
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  clean_search text := lower(trim(coalesce(p_search, '')));
  clean_role text := case when p_role in ('user', 'moderator', 'admin') then p_role else 'all' end;
  clean_status text := case when p_status in ('active', 'suspended', 'private', 'public') then p_status else 'all' end;
  clean_activity text := case when p_activity in ('active_7d', 'active_30d', 'inactive_30d', 'never_public') then p_activity else 'all' end;
  safe_limit int := least(greatest(coalesce(p_limit, 50), 1), 1000);
  safe_offset int := greatest(coalesce(p_offset, 0), 0);
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver o diretório completo de usuários.';
  end if;

  with directory as (
    select
      profile.*,
      (select count(*) from public.follows f where f.following_id = profile.id and f.status = 'accepted') as followers_count,
      (select count(*) from public.follows f where f.follower_id = profile.id and f.status = 'accepted') as following_count,
      (select count(*) from public.posts p where p.author_id = profile.id and p.post_type = 'feed') as posts_count,
      (select count(*) from public.posts p where p.author_id = profile.id and p.post_type = 'reel') as reels_count,
      (select count(*) from public.stories s where s.author_id = profile.id) as stories_count,
      (select count(*) from public.comments c where c.author_id = profile.id) as comments_count,
      (select count(*) from public.program_enrollments e where e.user_id = profile.id) as enrollments_count,
      (select count(*) from public.orders o where o.user_id = profile.id) as orders_count,
      (
        select count(*) from public.reports r
        where (r.target_type = 'profile' and r.target_id = profile.id)
           or (r.target_type = 'post' and exists (
             select 1 from public.posts p where p.id = r.target_id and p.author_id = profile.id
           ))
           or (r.target_type = 'comment' and exists (
             select 1 from public.comments c where c.id = r.target_id and c.author_id = profile.id
           ))
           or (r.target_type = 'story' and exists (
             select 1 from public.stories s where s.id = r.target_id and s.author_id = profile.id
           ))
      ) as reports_against_count,
      (
        (select count(*) from public.posts p where p.author_id = profile.id)
        + (select count(*) from public.comments c where c.author_id = profile.id)
        + (select count(*) from public.stories s where s.author_id = profile.id)
      ) as public_actions_count,
      greatest(
        (select max(p.created_at) from public.posts p where p.author_id = profile.id),
        (select max(c.created_at) from public.comments c where c.author_id = profile.id),
        (select max(s.created_at) from public.stories s where s.author_id = profile.id)
      ) as last_public_activity_at
    from public.profiles profile
  ), filtered as (
    select *
    from directory
    where (clean_search = '' or lower(username) like '%' || clean_search || '%' or lower(display_name) like '%' || clean_search || '%')
      and (clean_role = 'all' or role = clean_role)
      and (
        clean_status = 'all'
        or (clean_status = 'active' and not is_suspended)
        or (clean_status = 'suspended' and is_suspended)
        or (clean_status = 'private' and is_private)
        or (clean_status = 'public' and not is_private)
      )
      and (coalesce(p_created_days, 0) <= 0 or created_at >= now() - make_interval(days => p_created_days))
      and (
        clean_activity = 'all'
        or (clean_activity = 'active_7d' and last_public_activity_at >= now() - interval '7 days')
        or (clean_activity = 'active_30d' and last_public_activity_at >= now() - interval '30 days')
        or (clean_activity = 'inactive_30d' and (last_public_activity_at is null or last_public_activity_at < now() - interval '30 days'))
        or (clean_activity = 'never_public' and public_actions_count = 0)
      )
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(page) order by page.created_at desc)
      from (
        select * from filtered
        order by created_at desc
        limit safe_limit offset safe_offset
      ) page
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_user_directory(text, text, text, int, text, int, int) from public, anon;
grant execute on function public.admin_user_directory(text, text, text, int, text, int, int) to authenticated;

-- ============================================================
-- Detalhe administrativo do usuário (somente admin)
-- Evolução: somente contagens, sem fotos, peso, medidas ou notas.
-- ============================================================

create or replace function public.admin_user_detail(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  profile_row public.profiles;
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver o detalhe administrativo de usuários.';
  end if;

  select * into profile_row from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;

  select jsonb_build_object(
    'profile', to_jsonb(profile_row),
    'counts', jsonb_build_object(
      'followers', (select count(*) from public.follows where following_id = p_user_id and status = 'accepted'),
      'following', (select count(*) from public.follows where follower_id = p_user_id and status = 'accepted'),
      'posts', (select count(*) from public.posts where author_id = p_user_id and post_type = 'feed'),
      'reels', (select count(*) from public.posts where author_id = p_user_id and post_type = 'reel'),
      'stories', (select count(*) from public.stories where author_id = p_user_id),
      'comments', (select count(*) from public.comments where author_id = p_user_id),
      'evolution_entries', (select count(*) from public.evolution_entries where user_id = p_user_id),
      'evolution_public_entries', (
        select count(*) from public.evolution_entries
        where user_id = p_user_id and visibility = 'public'
      ),
      'enrollments', (select count(*) from public.program_enrollments where user_id = p_user_id),
      'orders', (select count(*) from public.orders where user_id = p_user_id),
      'payments_pending', (select count(*) from public.payments where user_id = p_user_id and status = 'pending'),
      'reports_made', (select count(*) from public.reports where reporter_id = p_user_id),
      'reports_against', (
        select count(*) from public.reports r
        where (r.target_type = 'profile' and r.target_id = p_user_id)
           or (r.target_type = 'post' and exists (select 1 from public.posts p where p.id = r.target_id and p.author_id = p_user_id))
           or (r.target_type = 'comment' and exists (select 1 from public.comments c where c.id = r.target_id and c.author_id = p_user_id))
           or (r.target_type = 'story' and exists (select 1 from public.stories s where s.id = r.target_id and s.author_id = p_user_id))
      ),
      'moderation_actions_received', (
        select count(*) from public.moderation_actions
        where target_type = 'profile' and target_id = p_user_id
      )
    ),
    'recent_posts', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          post.id,
          post.post_type,
          left(post.caption, 240) as caption,
          post.is_official,
          post.created_at,
          (select count(*) from public.likes l where l.post_id = post.id) as likes_count,
          (select count(*) from public.comments c where c.post_id = post.id) as comments_count,
          (select count(*) from public.post_shares s where s.post_id = post.id) as shares_count
        from public.posts post
        where post.author_id = p_user_id
        order by post.created_at desc
        limit 12
      ) recent
    ), '[]'::jsonb),
    'recent_stories', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select id, caption, media_type, created_at, expires_at
        from public.stories
        where author_id = p_user_id
        order by created_at desc
        limit 12
      ) recent
    ), '[]'::jsonb),
    'recent_comments', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select id, post_id, left(body, 300) as body, created_at
        from public.comments
        where author_id = p_user_id
        order by created_at desc
        limit 12
      ) recent
    ), '[]'::jsonb),
    'enrollments', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          enrollment.id,
          enrollment.program_id,
          program.title as program_title,
          enrollment.status,
          enrollment.source,
          enrollment.starts_at,
          enrollment.expires_at,
          enrollment.created_at
        from public.program_enrollments enrollment
        join public.training_programs program on program.id = enrollment.program_id
        where enrollment.user_id = p_user_id
        order by enrollment.created_at desc
        limit 20
      ) recent
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select id, request_code, status, fulfillment_status, total_cents, currency, created_at
        from public.orders
        where user_id = p_user_id
        order by created_at desc
        limit 20
      ) recent
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          payment.id,
          payment.request_code,
          payment.status,
          payment.amount_cents,
          payment.currency,
          program.title as program_title,
          payment.order_id,
          payment.created_at,
          payment.confirmed_at
        from public.payments payment
        left join public.training_programs program on program.id = payment.program_id
        where payment.user_id = p_user_id
        order by payment.created_at desc
        limit 20
      ) recent
    ), '[]'::jsonb),
    'reports_against', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          report.id,
          reporter.username as reporter_username,
          report.reason,
          report.status,
          report.created_at
        from public.reports report
        left join public.profiles reporter on reporter.id = report.reporter_id
        where (report.target_type = 'profile' and report.target_id = p_user_id)
           or (report.target_type = 'post' and exists (select 1 from public.posts p where p.id = report.target_id and p.author_id = p_user_id))
           or (report.target_type = 'comment' and exists (select 1 from public.comments c where c.id = report.target_id and c.author_id = p_user_id))
           or (report.target_type = 'story' and exists (select 1 from public.stories s where s.id = report.target_id and s.author_id = p_user_id))
        order by report.created_at desc
        limit 20
      ) recent
    ), '[]'::jsonb),
    'admin_actions', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          action.id,
          actor.username as actor_username,
          action.action,
          action.details,
          action.created_at
        from public.moderation_actions action
        left join public.profiles actor on actor.id = action.actor_id
        where action.target_type = 'profile' and action.target_id = p_user_id
        order by action.created_at desc
        limit 30
      ) recent
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_user_detail(uuid) from public, anon;
grant execute on function public.admin_user_detail(uuid) to authenticated;

-- ============================================================
-- Rastreio / linha do tempo da plataforma
-- Admin vê tudo; moderador vê somente conteúdo, denúncias e moderação.
-- Nenhum evento inclui corpo de mensagem privada ou evolução privada.
-- ============================================================

create or replace function public.admin_activity_feed(
  p_category text default 'all',
  p_search text default '',
  p_user_id uuid default null,
  p_period_days int default 30,
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  is_admin boolean := public.is_platform_admin();
  is_moderator boolean := public.is_moderator_or_admin();
  clean_category text := case
    when p_category in ('users', 'content', 'reports', 'commerce', 'enrollments', 'admin') then p_category
    else 'all'
  end;
  clean_search text := lower(trim(coalesce(p_search, '')));
  safe_limit int := least(greatest(coalesce(p_limit, 50), 1), 1000);
  safe_offset int := greatest(coalesce(p_offset, 0), 0);
  result jsonb;
begin
  if not is_moderator then
    raise exception 'Somente admin ou moderador pode ver o rastreio da plataforma.';
  end if;

  with events as (
    select
      'signup:' || profile.id::text as event_id,
      'user_signup'::text as event_type,
      'users'::text as category,
      'Novo usuário cadastrado'::text as title,
      '@' || profile.username || ' entrou na Movah' as description,
      profile.id as actor_id,
      'profile'::text as target_type,
      profile.id as target_id,
      null::int as amount_cents,
      null::text as currency,
      jsonb_build_object('role', profile.role, 'is_private', profile.is_private) as metadata,
      profile.created_at
    from public.profiles profile

    union all

    select
      'post:' || post.id::text,
      case when post.is_official then 'official_post' when post.post_type = 'reel' then 'reel_created' else 'post_created' end,
      'content',
      case when post.is_official then 'Publicação oficial criada' when post.post_type = 'reel' then 'Vídeo curto publicado' else 'Publicação criada' end,
      left(coalesce(nullif(post.caption, ''), 'Sem legenda'), 240),
      post.author_id,
      'post',
      post.id,
      null,
      null,
      jsonb_build_object('post_type', post.post_type, 'is_official', post.is_official, 'is_pinned', post.is_pinned),
      post.created_at
    from public.posts post

    union all

    select
      'comment:' || comment.id::text,
      'comment_created',
      'content',
      'Comentário publicado',
      left(comment.body, 240),
      comment.author_id,
      'comment',
      comment.id,
      null,
      null,
      jsonb_build_object('post_id', comment.post_id),
      comment.created_at
    from public.comments comment

    union all

    select
      'story:' || story.id::text,
      'story_created',
      'content',
      'Story publicado',
      left(coalesce(nullif(story.caption, ''), 'Story sem legenda'), 240),
      story.author_id,
      'story',
      story.id,
      null,
      null,
      jsonb_build_object('media_type', story.media_type, 'expires_at', story.expires_at),
      story.created_at
    from public.stories story

    union all

    select
      'report:' || report.id::text,
      'report_created',
      'reports',
      'Denúncia recebida',
      report.reason || coalesce(' — ' || left(report.details, 180), ''),
      report.reporter_id,
      report.target_type,
      report.target_id,
      null,
      null,
      jsonb_build_object('report_id', report.id, 'status', report.status),
      report.created_at
    from public.reports report

    union all

    select
      'payment-request:' || payment.id::text,
      'pix_request_created',
      'commerce',
      case when payment.program_id is not null then 'Solicitação de programa pelo WhatsApp' else 'Pedido da loja pelo WhatsApp' end,
      coalesce(payment.request_code, payment.provider_payment_id)
        || case when program.title is not null then ' · ' || program.title else '' end,
      payment.user_id,
      'payment',
      payment.id,
      payment.amount_cents,
      payment.currency,
      jsonb_build_object(
        'request_code', payment.request_code,
        'status', payment.status,
        'provider', payment.provider,
        'order_id', payment.order_id,
        'program_id', payment.program_id
      ),
      payment.created_at
    from public.payments payment
    left join public.training_programs program on program.id = payment.program_id

    union all

    select
      'payment-confirmed:' || payment.id::text,
      'pix_confirmed',
      'commerce',
      'Pix confirmado pelo admin',
      coalesce(payment.request_code, payment.provider_payment_id)
        || case when program.title is not null then ' · ' || program.title else '' end,
      payment.confirmed_by,
      'payment',
      payment.id,
      payment.amount_cents,
      payment.currency,
      jsonb_build_object(
        'request_code', payment.request_code,
        'buyer_id', payment.user_id,
        'order_id', payment.order_id,
        'program_id', payment.program_id
      ),
      payment.confirmed_at
    from public.payments payment
    left join public.training_programs program on program.id = payment.program_id
    where payment.confirmed_at is not null

    union all

    select
      'payment-cancelled:' || payment.id::text,
      'pix_cancelled',
      'commerce',
      'Solicitação Pix cancelada/expirada',
      coalesce(payment.request_code, payment.provider_payment_id)
        || coalesce(' — ' || payment.cancellation_reason, ''),
      payment.cancelled_by,
      'payment',
      payment.id,
      payment.amount_cents,
      payment.currency,
      jsonb_build_object(
        'request_code', payment.request_code,
        'status', payment.status,
        'buyer_id', payment.user_id,
        'order_id', payment.order_id,
        'program_id', payment.program_id
      ),
      payment.cancelled_at
    from public.payments payment
    where payment.cancelled_at is not null

    union all

    select
      'order:' || ord.id::text,
      'order_created',
      'commerce',
      'Pedido criado',
      coalesce(ord.request_code, ord.id::text) || ' · ' || ord.status,
      ord.user_id,
      'order',
      ord.id,
      ord.total_cents,
      ord.currency,
      jsonb_build_object('request_code', ord.request_code, 'status', ord.status, 'fulfillment_status', ord.fulfillment_status),
      ord.created_at
    from public.orders ord

    union all

    select
      'enrollment:' || enrollment.id::text,
      'enrollment_created',
      'enrollments',
      'Matrícula criada',
      program.title || ' · ' || enrollment.status || ' · ' || enrollment.source,
      enrollment.user_id,
      'program',
      enrollment.program_id,
      null,
      null,
      jsonb_build_object('enrollment_id', enrollment.id, 'status', enrollment.status, 'source', enrollment.source),
      enrollment.created_at
    from public.program_enrollments enrollment
    join public.training_programs program on program.id = enrollment.program_id

    union all

    select
      'moderation:' || action.id::text,
      'admin_action',
      'admin',
      'Ação administrativa: ' || action.action,
      action.target_type || ' · ' || action.target_id::text,
      action.actor_id,
      action.target_type,
      action.target_id,
      null,
      null,
      action.details,
      action.created_at
    from public.moderation_actions action
  ), enriched as (
    select
      event.*,
      actor.username as actor_username,
      actor.display_name as actor_display_name
    from events event
    left join public.profiles actor on actor.id = event.actor_id
  ), filtered as (
    select *
    from enriched
    where (is_admin or category in ('content', 'reports', 'admin'))
      and (clean_category = 'all' or category = clean_category)
      and (coalesce(p_period_days, 0) <= 0 or created_at >= now() - make_interval(days => p_period_days))
      and (
        p_user_id is null
        or actor_id = p_user_id
        or target_id = p_user_id
        or metadata ->> 'buyer_id' = p_user_id::text
      )
      and (
        clean_search = ''
        or lower(title) like '%' || clean_search || '%'
        or lower(description) like '%' || clean_search || '%'
        or lower(coalesce(actor_username, '')) like '%' || clean_search || '%'
        or lower(coalesce(actor_display_name, '')) like '%' || clean_search || '%'
        or lower(coalesce(metadata ->> 'request_code', '')) like '%' || clean_search || '%'
        or lower(event_type) like '%' || clean_search || '%'
      )
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'events', coalesce((
      select jsonb_agg(to_jsonb(page) order by page.created_at desc)
      from (
        select * from filtered
        order by created_at desc
        limit safe_limit offset safe_offset
      ) page
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_activity_feed(text, text, uuid, int, int, int) from public, anon;
grant execute on function public.admin_activity_feed(text, text, uuid, int, int, int) to authenticated;

-- ============================================================
-- Busca global administrativa
-- ============================================================

create or replace function public.admin_global_search(
  p_query text default '',
  p_limit int default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  is_admin boolean := public.is_platform_admin();
  is_moderator boolean := public.is_moderator_or_admin();
  clean_query text := lower(trim(coalesce(p_query, '')));
  safe_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  result jsonb;
begin
  if not is_moderator then
    raise exception 'Somente admin ou moderador pode usar a busca administrativa.';
  end if;
  if clean_query = '' then
    return '[]'::jsonb;
  end if;

  with results as (
    select
      'user'::text as kind,
      profile.id,
      '@' || profile.username as title,
      profile.display_name || ' · ' || profile.role as subtitle,
      'users'::text as section,
      profile.created_at,
      1 as priority
    from public.profiles profile
    where is_admin
      and (lower(profile.username) like '%' || clean_query || '%' or lower(profile.display_name) like '%' || clean_query || '%')

    union all

    select
      'post',
      post.id,
      case when post.post_type = 'reel' then 'Vídeo curto' else 'Publicação' end || ' de @' || coalesce(author.username, 'usuario'),
      left(coalesce(nullif(post.caption, ''), 'Sem legenda'), 160),
      'content',
      post.created_at,
      2
    from public.posts post
    left join public.profiles author on author.id = post.author_id
    where lower(post.caption) like '%' || clean_query || '%'
       or lower(coalesce(author.username, '')) like '%' || clean_query || '%'

    union all

    select
      'program',
      program.id,
      program.title,
      'Programa · ' || program.status,
      'programs',
      program.created_at,
      3
    from public.training_programs program
    where is_admin and lower(program.title) like '%' || clean_query || '%'

    union all

    select
      'product',
      product.id,
      product.name,
      'Produto · ' || product.status || coalesce(' · SKU ' || product.sku, ''),
      'products',
      product.created_at,
      4
    from public.products product
    where is_admin
      and (
        lower(product.name) like '%' || clean_query || '%'
        or lower(coalesce(product.sku, '')) like '%' || clean_query || '%'
      )

    union all

    select
      'order',
      ord.id,
      coalesce(ord.request_code, 'Pedido ' || left(ord.id::text, 8)),
      'Pedido · ' || ord.status || coalesce(' · @' || buyer.username, ''),
      'orders',
      ord.created_at,
      5
    from public.orders ord
    left join public.profiles buyer on buyer.id = ord.user_id
    where is_admin
      and (
        lower(coalesce(ord.request_code, '')) like '%' || clean_query || '%'
        or lower(coalesce(buyer.username, '')) like '%' || clean_query || '%'
      )

    union all

    select
      'payment',
      payment.id,
      coalesce(payment.request_code, 'Pix ' || left(payment.id::text, 8)),
      'Pix · ' || payment.status || coalesce(' · @' || buyer.username, ''),
      'orders',
      payment.created_at,
      6
    from public.payments payment
    left join public.profiles buyer on buyer.id = payment.user_id
    where is_admin
      and (
        lower(coalesce(payment.request_code, '')) like '%' || clean_query || '%'
        or lower(coalesce(buyer.username, '')) like '%' || clean_query || '%'
      )

    union all

    select
      'report',
      report.id,
      'Denúncia: ' || report.reason,
      report.target_type || ' · ' || report.status,
      'reports',
      report.created_at,
      7
    from public.reports report
    where lower(report.reason) like '%' || clean_query || '%'
       or lower(coalesce(report.details, '')) like '%' || clean_query || '%'
  )
  select coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'kind', page.kind,
        'id', page.id,
        'title', page.title,
        'subtitle', page.subtitle,
        'section', page.section,
        'created_at', page.created_at
      )
      order by page.priority, page.created_at desc
    )
    from (
      select * from results
      order by priority, created_at desc
      limit safe_limit
    ) page
  ), '[]'::jsonb) into result;

  return result;
end;
$$;

revoke all on function public.admin_global_search(text, int) from public, anon;
grant execute on function public.admin_global_search(text, int) to authenticated;

-- ============================================================================
-- INÍCIO: 20261221000000_movah_admin_crm_desktop.sql
-- ============================================================================

-- Movah — Admin desktop estilo CRM/Kanban (quinta migration).
-- Aplicar depois das quatro migrations anteriores.
-- Não cria tabela nem dado novo: amplia RPCs protegidas do Admin com funil
-- comercial real, agregados de clientes, segmentos e ordenação no servidor.
-- Mensagens privadas e conteúdo da evolução privada continuam fora do CRM.

create index if not exists payments_user_status_created_idx
  on public.payments (user_id, status, created_at desc);
create index if not exists payments_provider_status_created_idx
  on public.payments (provider, status, created_at desc);
create index if not exists enrollments_user_status_expires_idx
  on public.program_enrollments (user_id, status, expires_at);
create index if not exists likes_user_created_idx
  on public.likes (user_id, created_at desc);
create index if not exists post_shares_user_created_idx
  on public.post_shares (user_id, created_at desc);
create index if not exists follows_follower_created_idx
  on public.follows (follower_id, created_at desc);

-- ============================================================
-- Dashboard com funil solicitação -> Pix confirmado e ticket médio
-- ============================================================

create or replace function public.admin_dashboard(p_period_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  period_days int := case when p_period_days in (7, 30, 90) then p_period_days else 30 end;
  start_day date := (now() at time zone 'America/Sao_Paulo')::date - (period_days - 1);
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver o dashboard completo.';
  end if;

  select jsonb_build_object(
    'period_days', period_days,
    'generated_at', now(),
    'kpis', jsonb_build_object(
      'users_total', (select count(*) from public.profiles),
      'users_new_today', (
        select count(*) from public.profiles
        where (created_at at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
      ),
      'users_new_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days'),
      'users_new_30d', (select count(*) from public.profiles where created_at >= now() - interval '30 days'),
      'users_suspended', (select count(*) from public.profiles where is_suspended),
      'posts_total', (select count(*) from public.posts where post_type = 'feed'),
      'reels_total', (select count(*) from public.posts where post_type = 'reel'),
      'stories_active', (select count(*) from public.stories where expires_at > now()),
      'comments_total', (select count(*) from public.comments),
      'programs_total', (select count(*) from public.training_programs),
      'programs_published', (select count(*) from public.training_programs where status = 'published'),
      'enrollments_active', (
        select count(*) from public.program_enrollments
        where status = 'active' and (expires_at is null or expires_at > now())
      ),
      'products_total', (select count(*) from public.products),
      'products_active', (select count(*) from public.products where status = 'active'),
      'orders_waiting_pix', (
        select count(*) from public.payments
        where provider = 'manual_whatsapp' and status = 'pending'
      ),
      'pix_waiting_cents', coalesce((
        select sum(amount_cents) from public.payments
        where provider = 'manual_whatsapp' and status = 'pending'
      ), 0),
      'manual_pix_revenue_period_cents', coalesce((
        select sum(amount_cents) from public.payments
        where provider = 'manual_whatsapp'
          and status = 'approved'
          and (confirmed_at at time zone 'America/Sao_Paulo')::date >= start_day
      ), 0),
      'manual_pix_confirmed_period_count', (
        select count(*) from public.payments
        where provider = 'manual_whatsapp'
          and status = 'approved'
          and (confirmed_at at time zone 'America/Sao_Paulo')::date >= start_day
      ),
      -- Funil CRM: coorte das solicitações criadas no período. A conversão
      -- compara solicitações criadas no período que já estão aprovadas com o
      -- total criado no mesmo período; receita/ticket usam confirmações do
      -- período, como os KPIs acima. Nenhum valor pendente entra na receita.
      'manual_pix_requests_period_count', (
        select count(*) from public.payments
        where provider = 'manual_whatsapp'
          and (created_at at time zone 'America/Sao_Paulo')::date >= start_day
      ),
      'manual_pix_requests_period_cents', coalesce((
        select sum(amount_cents) from public.payments
        where provider = 'manual_whatsapp'
          and (created_at at time zone 'America/Sao_Paulo')::date >= start_day
      ), 0),
      'manual_pix_requests_period_confirmed_count', (
        select count(*) from public.payments
        where provider = 'manual_whatsapp'
          and status = 'approved'
          and (created_at at time zone 'America/Sao_Paulo')::date >= start_day
      ),
      'manual_pix_requests_period_confirmed_cents', coalesce((
        select sum(amount_cents) from public.payments
        where provider = 'manual_whatsapp'
          and status = 'approved'
          and (created_at at time zone 'America/Sao_Paulo')::date >= start_day
      ), 0),
      'manual_pix_requests_period_pending_count', (
        select count(*) from public.payments
        where provider = 'manual_whatsapp'
          and status = 'pending'
          and (created_at at time zone 'America/Sao_Paulo')::date >= start_day
      ),
      'manual_pix_requests_period_closed_count', (
        select count(*) from public.payments
        where provider = 'manual_whatsapp'
          and status in ('cancelled', 'expired', 'rejected', 'refunded', 'charged_back')
          and (created_at at time zone 'America/Sao_Paulo')::date >= start_day
      ),
      'manual_pix_average_ticket_period_cents', coalesce((
        select round(avg(amount_cents))::bigint from public.payments
        where provider = 'manual_whatsapp'
          and status = 'approved'
          and (confirmed_at at time zone 'America/Sao_Paulo')::date >= start_day
      ), 0),
      'reports_open', (select count(*) from public.reports where status in ('open', 'reviewing'))
    ),
    'series', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'day', days.day,
          'signups', (
            select count(*) from public.profiles p
            where (p.created_at at time zone 'America/Sao_Paulo')::date = days.day
          ),
          'posts', (
            select count(*) from public.posts p
            where p.post_type = 'feed'
              and (p.created_at at time zone 'America/Sao_Paulo')::date = days.day
          ),
          'reels', (
            select count(*) from public.posts p
            where p.post_type = 'reel'
              and (p.created_at at time zone 'America/Sao_Paulo')::date = days.day
          ),
          'orders', (
            select count(*) from public.orders o
            where (o.created_at at time zone 'America/Sao_Paulo')::date = days.day
          ),
          'manual_pix_revenue_cents', coalesce((
            select sum(pay.amount_cents) from public.payments pay
            where pay.provider = 'manual_whatsapp'
              and pay.status = 'approved'
              and (pay.confirmed_at at time zone 'America/Sao_Paulo')::date = days.day
          ), 0)
        )
        order by days.day
      )
      from (select day::date as day from generate_series(start_day, (now() at time zone 'America/Sao_Paulo')::date, interval '1 day') as generated(day)) days
    ), '[]'::jsonb),
    'rankings', jsonb_build_object(
      'top_content', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.interactions desc, ranked.created_at desc)
        from (
          select
            p.id,
            p.post_type,
            left(p.caption, 180) as caption,
            author.username as author_username,
            (select count(*) from public.likes l where l.post_id = p.id) as likes_count,
            (select count(*) from public.comments c where c.post_id = p.id) as comments_count,
            (select count(*) from public.post_shares s where s.post_id = p.id) as shares_count,
            (
              (select count(*) from public.likes l where l.post_id = p.id)
              + (select count(*) from public.comments c where c.post_id = p.id)
              + (select count(*) from public.post_shares s where s.post_id = p.id)
            ) as interactions,
            p.created_at
          from public.posts p
          left join public.profiles author on author.id = p.author_id
          order by interactions desc, p.created_at desc
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'top_programs', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.enrollments desc, ranked.title)
        from (
          select
            program.id,
            program.title,
            program.status,
            count(enrollment.id) as enrollments,
            count(enrollment.id) filter (
              where enrollment.status = 'active'
                and (enrollment.expires_at is null or enrollment.expires_at > now())
            ) as active_enrollments
          from public.training_programs program
          left join public.program_enrollments enrollment on enrollment.program_id = program.id
          group by program.id, program.title, program.status
          order by enrollments desc, program.title
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'top_products', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.quantity desc, ranked.revenue_cents desc)
        from (
          select
            item.product_id as id,
            item.product_name as name,
            sum(item.quantity) as quantity,
            count(distinct item.order_id) as orders,
            sum(item.quantity * item.unit_price_cents) as revenue_cents
          from public.order_items item
          join public.orders ord on ord.id = item.order_id
          where ord.status in ('paid', 'processing', 'shipped', 'delivered')
          group by item.product_id, item.product_name
          order by quantity desc, revenue_cents desc
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'top_users', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.public_actions desc, ranked.username)
        from (
          select
            profile.id,
            profile.username,
            profile.display_name,
            (select count(*) from public.posts p where p.author_id = profile.id and p.post_type = 'feed') as posts,
            (select count(*) from public.posts p where p.author_id = profile.id and p.post_type = 'reel') as reels,
            (select count(*) from public.comments c where c.author_id = profile.id) as comments,
            (select count(*) from public.stories s where s.author_id = profile.id) as stories,
            (
              (select count(*) from public.posts p where p.author_id = profile.id)
              + (select count(*) from public.comments c where c.author_id = profile.id)
              + (select count(*) from public.stories s where s.author_id = profile.id)
            ) as public_actions
          from public.profiles profile
          order by public_actions desc, profile.username
          limit 8
        ) ranked
      ), '[]'::jsonb)
    ),
    'alerts', jsonb_build_object(
      'oldest_waiting_pix', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.created_at)
        from (
          select
            payment.id,
            payment.request_code,
            buyer.username as buyer_username,
            payment.amount_cents,
            payment.currency,
            payment.created_at,
            coalesce(payment.pix_expires_at, ord.expires_at) as expires_at,
            case when payment.program_id is not null then 'program' else 'shop' end as kind
          from public.payments payment
          left join public.profiles buyer on buyer.id = payment.user_id
          left join public.orders ord on ord.id = payment.order_id
          where payment.provider = 'manual_whatsapp' and payment.status = 'pending'
          order by payment.created_at
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'low_stock', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.stock_quantity, ranked.name)
        from (
          select id, name, null::text as variant_name, stock_quantity, status
          from public.products
          where status = 'active' and stock_quantity <= 5
          union all
          select product.id, product.name, variant.name, variant.stock_quantity, product.status
          from public.product_variants variant
          join public.products product on product.id = variant.product_id
          where product.status = 'active' and variant.is_active and variant.stock_quantity <= 5
          order by stock_quantity, name
          limit 12
        ) ranked
      ), '[]'::jsonb),
      'open_reports', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.created_at)
        from (
          select
            report.id,
            report.target_type,
            report.reason,
            report.status,
            reporter.username as reporter_username,
            report.created_at
          from public.reports report
          left join public.profiles reporter on reporter.id = report.reporter_id
          where report.status in ('open', 'reviewing')
          order by report.created_at
          limit 8
        ) ranked
      ), '[]'::jsonb),
      'official_posts', coalesce((
        select jsonb_agg(to_jsonb(ranked) order by ranked.sort_at)
        from (
          select
            post.id,
            left(post.caption, 180) as caption,
            case
              when post.promotion_starts_at is not null and post.promotion_starts_at > now() then 'scheduled'
              else 'expiring'
            end as state,
            post.promotion_starts_at as starts_at,
            post.promotion_ends_at as ends_at,
            coalesce(post.promotion_starts_at, post.promotion_ends_at) as sort_at
          from public.posts post
          where post.is_official
            and (
              (post.promotion_starts_at is not null and post.promotion_starts_at > now())
              or (
                public.is_official_post_active(post.is_official, post.promotion_starts_at, post.promotion_ends_at)
                and post.promotion_ends_at is not null
                and post.promotion_ends_at <= now() + interval '7 days'
              )
            )
          order by sort_at
          limit 8
        ) ranked
      ), '[]'::jsonb)
    )
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_dashboard(int) from public, anon;
grant execute on function public.admin_dashboard(int) to authenticated;

-- ============================================================
-- Diretório CRM de clientes: agregados, segmentos e ordenação
-- A assinatura ganha p_segment/p_sort com padrões. A função antiga de
-- 7 argumentos é removida para não criar overload ambíguo no PostgREST;
-- chamadas antigas com argumentos nomeados continuam resolvendo na nova.
-- ============================================================

drop function if exists public.admin_user_directory(text, text, text, int, text, int, int);

create or replace function public.admin_user_directory(
  p_search text default '',
  p_role text default 'all',
  p_status text default 'all',
  p_created_days int default 0,
  p_activity text default 'all',
  p_limit int default 50,
  p_offset int default 0,
  p_segment text default 'all',
  p_sort text default 'created_desc'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  clean_search text := lower(trim(coalesce(p_search, '')));
  clean_role text := case when p_role in ('user', 'moderator', 'admin') then p_role else 'all' end;
  clean_status text := case when p_status in ('active', 'suspended', 'private', 'public') then p_status else 'all' end;
  clean_activity text := case when p_activity in ('active_7d', 'active_30d', 'inactive_30d', 'never_public') then p_activity else 'all' end;
  clean_segment text := case
    when p_segment in ('new_7d', 'buyers', 'students', 'waiting_pix', 'inactive_30d', 'suspended') then p_segment
    else 'all'
  end;
  clean_sort text := case
    when p_sort in ('created_desc', 'activity_desc', 'confirmed_desc', 'pending_desc', 'posts_desc', 'username_asc') then p_sort
    else 'created_desc'
  end;
  safe_limit int := least(greatest(coalesce(p_limit, 50), 1), 1000);
  safe_offset int := greatest(coalesce(p_offset, 0), 0);
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver o diretório completo de usuários.';
  end if;

  with directory as (
    select
      profile.*,
      (select count(*) from public.follows f where f.following_id = profile.id and f.status = 'accepted') as followers_count,
      (select count(*) from public.follows f where f.follower_id = profile.id and f.status = 'accepted') as following_count,
      (select count(*) from public.posts p where p.author_id = profile.id and p.post_type = 'feed') as posts_count,
      (select count(*) from public.posts p where p.author_id = profile.id and p.post_type = 'reel') as reels_count,
      (select count(*) from public.stories s where s.author_id = profile.id) as stories_count,
      (select count(*) from public.comments c where c.author_id = profile.id) as comments_count,
      (select count(*) from public.program_enrollments e where e.user_id = profile.id) as enrollments_count,
      (select count(*) from public.orders o where o.user_id = profile.id) as orders_count,
      (
        select count(*) from public.reports r
        where (r.target_type = 'profile' and r.target_id = profile.id)
           or (r.target_type = 'post' and exists (
             select 1 from public.posts p where p.id = r.target_id and p.author_id = profile.id
           ))
           or (r.target_type = 'comment' and exists (
             select 1 from public.comments c where c.id = r.target_id and c.author_id = profile.id
           ))
           or (r.target_type = 'story' and exists (
             select 1 from public.stories s where s.id = r.target_id and s.author_id = profile.id
           ))
      ) as reports_against_count,
      (
        (select count(*) from public.posts p where p.author_id = profile.id)
        + (select count(*) from public.comments c where c.author_id = profile.id)
        + (select count(*) from public.stories s where s.author_id = profile.id)
      ) as public_actions_count,
      greatest(
        (select max(p.created_at) from public.posts p where p.author_id = profile.id),
        (select max(c.created_at) from public.comments c where c.author_id = profile.id),
        (select max(s.created_at) from public.stories s where s.author_id = profile.id)
      ) as last_public_activity_at,
      (
        select count(*) from public.program_enrollments e
        where e.user_id = profile.id
          and e.status = 'active'
          and (e.expires_at is null or e.expires_at > now())
      ) as active_enrollments_count,
      (
        select count(*) from public.payments pay
        where pay.user_id = profile.id
          and pay.provider = 'manual_whatsapp'
          and pay.status = 'pending'
      ) as pending_pix_count,
      coalesce((
        select sum(pay.amount_cents) from public.payments pay
        where pay.user_id = profile.id
          and pay.provider = 'manual_whatsapp'
          and pay.status = 'pending'
      ), 0) as pending_pix_cents,
      (
        select count(*) from public.payments pay
        where pay.user_id = profile.id
          and pay.payment_method = 'pix'
          and pay.status = 'approved'
      ) as confirmed_pix_count,
      coalesce((
        select sum(pay.amount_cents) from public.payments pay
        where pay.user_id = profile.id
          and pay.payment_method = 'pix'
          and pay.status = 'approved'
      ), 0) as confirmed_pix_cents,
      greatest(
        (select max(e.created_at) from public.program_enrollments e where e.user_id = profile.id),
        (select max(o.created_at) from public.orders o where o.user_id = profile.id),
        (select max(pay.created_at) from public.payments pay where pay.user_id = profile.id),
        (select max(pay.confirmed_at) from public.payments pay where pay.user_id = profile.id),
        (select max(pay.cancelled_at) from public.payments pay where pay.user_id = profile.id)
      ) as last_commercial_activity_at,
      -- Última atividade conhecida sem mensagens privadas e sem evolução:
      -- conteúdo público/interações públicas e eventos comerciais apenas.
      greatest(
        (select max(p.created_at) from public.posts p where p.author_id = profile.id),
        (select max(c.created_at) from public.comments c where c.author_id = profile.id),
        (select max(s.created_at) from public.stories s where s.author_id = profile.id),
        (select max(l.created_at) from public.likes l where l.user_id = profile.id),
        (select max(sh.created_at) from public.post_shares sh where sh.user_id = profile.id),
        (select max(f.created_at) from public.follows f where f.follower_id = profile.id),
        (select max(e.created_at) from public.program_enrollments e where e.user_id = profile.id),
        (select max(o.created_at) from public.orders o where o.user_id = profile.id),
        (select max(pay.created_at) from public.payments pay where pay.user_id = profile.id),
        (select max(pay.confirmed_at) from public.payments pay where pay.user_id = profile.id)
      ) as last_known_activity_at
    from public.profiles profile
  ), filtered as (
    select *
    from directory
    where (clean_search = '' or lower(username) like '%' || clean_search || '%' or lower(display_name) like '%' || clean_search || '%')
      and (clean_role = 'all' or role = clean_role)
      and (
        clean_status = 'all'
        or (clean_status = 'active' and not is_suspended)
        or (clean_status = 'suspended' and is_suspended)
        or (clean_status = 'private' and is_private)
        or (clean_status = 'public' and not is_private)
      )
      and (coalesce(p_created_days, 0) <= 0 or created_at >= now() - make_interval(days => p_created_days))
      and (
        clean_activity = 'all'
        or (clean_activity = 'active_7d' and last_public_activity_at >= now() - interval '7 days')
        or (clean_activity = 'active_30d' and last_public_activity_at >= now() - interval '30 days')
        or (clean_activity = 'inactive_30d' and (last_public_activity_at is null or last_public_activity_at < now() - interval '30 days'))
        or (clean_activity = 'never_public' and public_actions_count = 0)
      )
      and (
        clean_segment = 'all'
        or (clean_segment = 'new_7d' and created_at >= now() - interval '7 days')
        or (clean_segment = 'buyers' and confirmed_pix_count > 0)
        or (clean_segment = 'students' and active_enrollments_count > 0)
        or (clean_segment = 'waiting_pix' and pending_pix_count > 0)
        or (
          clean_segment = 'inactive_30d'
          and (last_known_activity_at is null or last_known_activity_at < now() - interval '30 days')
        )
        or (clean_segment = 'suspended' and is_suspended)
      )
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(page) order by page.sort_position)
      from (
        select
          filtered.*,
          row_number() over (
            order by
              case when clean_sort = 'confirmed_desc' then confirmed_pix_cents end desc nulls last,
              case when clean_sort = 'pending_desc' then pending_pix_cents end desc nulls last,
              case when clean_sort = 'activity_desc' then extract(epoch from last_known_activity_at) end desc nulls last,
              case when clean_sort = 'posts_desc' then posts_count + reels_count end desc nulls last,
              case when clean_sort = 'username_asc' then username end asc nulls last,
              created_at desc
          ) as sort_position
        from filtered
        order by
          case when clean_sort = 'confirmed_desc' then confirmed_pix_cents end desc nulls last,
          case when clean_sort = 'pending_desc' then pending_pix_cents end desc nulls last,
          case when clean_sort = 'activity_desc' then extract(epoch from last_known_activity_at) end desc nulls last,
          case when clean_sort = 'posts_desc' then posts_count + reels_count end desc nulls last,
          case when clean_sort = 'username_asc' then username end asc nulls last,
          created_at desc
        limit safe_limit offset safe_offset
      ) page
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_user_directory(text, text, text, int, text, int, int, text, text) from public, anon;
grant execute on function public.admin_user_directory(text, text, text, int, text, int, int, text, text) to authenticated;

-- ============================================================================
-- INÍCIO: 20261222000000_movah_google_auth.sql
-- ============================================================================

-- Movah: perfil automático também para login/cadastro com Google.
-- O Google envia full_name/name nos metadados;
-- o nome de usuário continua derivado do e-mail, com sufixo se já existir.

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  requested_username text;
  final_username text;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)));
  requested_username := regexp_replace(requested_username, '[^a-z0-9_.]', '', 'g');
  if char_length(requested_username) < 3 then
    requested_username := 'usuario_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  requested_username := substr(requested_username, 1, 30);
  final_username := requested_username;
  if exists (select 1 from public.profiles where username = final_username) then
    final_username := substr(requested_username, 1, 21) || '_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    final_username,
    coalesce(
      nullif(new.raw_user_meta_data->>'display_name', ''),
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(new.raw_user_meta_data->>'name', ''),
      final_username
    )
  )
  on conflict (id) do nothing;

  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- ============================================================================
-- INÍCIO: 20261223000000_movah_story_likes.sql
-- ============================================================================

-- Movah: curtidas em stories
-- Migration aditiva e idempotente: pode rodar em projeto que já tem o banco completo.
-- No Supabase: SQL Editor -> New query -> colar este arquivo inteiro -> Run.

create table if not exists public.story_likes (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

create index if not exists story_likes_story_idx on public.story_likes (story_id);

alter table public.story_likes enable row level security;

-- Permissões explícitas da tabela (sem depender do padrão do projeto).
grant select, insert, delete on public.story_likes to authenticated;
grant all on public.story_likes to service_role;

drop policy if exists story_likes_select on public.story_likes;
create policy story_likes_select on public.story_likes for select to authenticated
  using (public.can_view_story(story_id));

drop policy if exists story_likes_insert_own on public.story_likes;
create policy story_likes_insert_own on public.story_likes for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.current_user_active()
    and public.can_view_story(story_id)
    and not exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = auth.uid()
    )
  );

drop policy if exists story_likes_delete_own on public.story_likes;
create policy story_likes_delete_own on public.story_likes for delete to authenticated
  using (user_id = auth.uid());

-- Notificação ao autor sem derrubar a curtida: qualquer falha aqui
-- é engolida e a curtida continua valendo.
create or replace function public.notify_story_like()
returns trigger language plpgsql security definer set search_path = public as $$
declare target_author uuid;
begin
  begin
    select author_id into target_author from public.stories where id = new.story_id;
    if target_author is not null and target_author <> new.user_id then
      insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
      select target_author, new.user_id, 'like', 'story', new.story_id, 'curtiu seu story.'
      where coalesce((select notify_likes from public.user_settings where user_id = target_author), true);
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists notify_story_like_trigger on public.story_likes;
create trigger notify_story_like_trigger after insert on public.story_likes
  for each row execute function public.notify_story_like();

-- Faz a API reconhecer a tabela/policies na hora.
notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261224000000_movah_notifications_cleanup.sql
-- ============================================================================

-- Movah: economia de espaço — notificação lida some depois de 30 minutos
-- Migration aditiva e idempotente: pode rodar em projeto que já tem o banco completo.
-- No Supabase: SQL Editor -> New query -> colar este arquivo inteiro -> Run.
--
-- Regra: notificação com read_at há mais de 30 minutos é apagada de verdade
-- do banco. Notificação não lida NUNCA é apagada por esta limpeza.
--
-- Dois caminhos, para não depender de um só:
-- 1) O app chama cleanup_my_read_notifications() ao abrir as notificações
--    (apaga só as do próprio usuário — recipient_id = auth.uid()).
-- 2) Se o pg_cron estiver disponível, um job a cada 15 minutos chama
--    cleanup_read_notifications() e limpa as de todos, mesmo com o app fechado.

-- Índice parcial para a limpeza achar rápido só as lidas antigas.
create index if not exists notifications_read_at_idx
  on public.notifications (read_at)
  where read_at is not null;

-- Limpeza do próprio usuário (chamada pelo app). Security definer, mas
-- travada em auth.uid(): ninguém apaga notificação de outra pessoa.
create or replace function public.cleanup_my_read_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  if auth.uid() is null then
    return 0;
  end if;
  delete from public.notifications
   where recipient_id = auth.uid()
     and read_at is not null
     and read_at < now() - interval '30 minutes';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.cleanup_my_read_notifications() from public;
revoke all on function public.cleanup_my_read_notifications() from anon;
grant execute on function public.cleanup_my_read_notifications() to authenticated;
grant execute on function public.cleanup_my_read_notifications() to service_role;

-- Limpeza geral (só backend/agendamento). Sem grant para authenticated/anon:
-- usuário comum não consegue chamar esta função.
create or replace function public.cleanup_read_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  delete from public.notifications
   where read_at is not null
     and read_at < now() - interval '30 minutes';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.cleanup_read_notifications() from public;
revoke all on function public.cleanup_read_notifications() from anon;
revoke all on function public.cleanup_read_notifications() from authenticated;
grant execute on function public.cleanup_read_notifications() to service_role;

-- Agendamento com pg_cron, se disponível. Se a extensão não puder ser
-- criada neste projeto, a migration NÃO falha: o caminho 1 (app) continua
-- valendo sozinho.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron indisponível (%): limpeza fica só pelo app.', sqlerrm;
    return;
  end;

  -- Reagenda do zero para a migration poder rodar de novo sem duplicar job.
  perform cron.unschedule(jobid)
    from cron.job
   where jobname = 'movah-notificacoes-lidas';

  perform cron.schedule(
    'movah-notificacoes-lidas',
    '*/15 * * * *',
    'select public.cleanup_read_notifications()'
  );
exception when others then
  raise notice 'Não foi possível agendar a limpeza no pg_cron (%): limpeza fica só pelo app.', sqlerrm;
end;
$$;

-- Faz a API reconhecer as funções novas na hora.
notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261225000000_movah_admin_notifications.sql
-- ============================================================================

-- Movah: notificações de administração no perfil normal de quem é admin
-- Migration aditiva e idempotente: pode rodar em projeto que já tem o banco completo.
-- No Supabase: SQL Editor -> New query -> colar este arquivo inteiro -> Run.
--
-- Eventos que notificam todos os admins ativos (não suspensos), na mesma
-- lista de notificações do perfil normal:
-- 1) Nova solicitação de compra de programa aguardando Pix (admin_sale)
-- 2) Novo pedido da loja aguardando Pix (admin_sale)
-- 3) Nova denúncia aberta (admin_report)
-- 4) Novo usuário cadastrado (admin_user)
-- Quem fez a ação não é notificado pela própria ação. A limpeza de
-- notificações lidas após 30 minutos vale para estas também.
-- Usuário comum não recebe nem lê: a RLS de notifications já é
-- recipient_id = auth.uid() e não muda aqui.

-- Novos tipos de notificação.
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'like','comment','follow','follow_request','follow_accepted','message',
    'mention','program','order','system',
    'admin_sale','admin_report','admin_user'
  ));

-- Trava contra duplicar: um evento gera no máximo uma notificação por admin.
create unique index if not exists notifications_admin_event_uniq
  on public.notifications (recipient_id, type, entity_id)
  where type in ('admin_sale','admin_report','admin_user') and entity_id is not null;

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

-- Valor em reais para a mensagem (ex.: R$ 149,90).
create or replace function public.format_brl(cents integer)
returns text
language sql
immutable
as $$
  select 'R$ ' || (cents / 100)::text || ',' || lpad((cents % 100)::text, 2, '0');
$$;

-- 1+2) Venda aguardando Pix: programa ou loja (pagamento manual pendente).
create or replace function public.notify_admins_new_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  item_label text;
begin
  if new.provider <> 'manual_whatsapp' or new.status <> 'pending' then
    return new;
  end if;

  if new.program_id is not null then
    select 'programa "' || title || '"' into item_label
      from public.training_programs where id = new.program_id;
  elsif new.order_id is not null then
    select 'pedido da loja: ' || string_agg(quantity || '× ' || product_name, ', ')
      into item_label
      from public.order_items where order_id = new.order_id;
  end if;
  item_label := coalesce(item_label, 'compra');

  perform public.notify_admins(
    'admin_sale',
    'admin_order',
    new.id,
    new.user_id,
    'Nova venda aguardando Pix: ' || item_label || ' — '
      || public.format_brl(new.amount_cents)
      || coalesce(', código ' || new.request_code, '') || '.'
  );
  return new;
exception when others then
  -- Notificar admin nunca pode derrubar a compra do usuário.
  return new;
end;
$$;

drop trigger if exists notify_admins_new_sale_trigger on public.payments;
create trigger notify_admins_new_sale_trigger
  after insert on public.payments
  for each row execute function public.notify_admins_new_sale();

-- 3) Nova denúncia aberta.
create or replace function public.notify_admins_new_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.notify_admins(
    'admin_report',
    'admin_report',
    new.id,
    new.reporter_id,
    'Nova denúncia aberta (' || new.target_type || '): ' || left(new.reason, 200)
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists notify_admins_new_report_trigger on public.reports;
create trigger notify_admins_new_report_trigger
  after insert on public.reports
  for each row execute function public.notify_admins_new_report();

-- 4) Novo usuário cadastrado.
create or replace function public.notify_admins_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.notify_admins(
    'admin_user',
    'admin_user',
    new.id,
    new.id,
    'Novo usuário cadastrado na Movah: @' || new.username || '.'
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists notify_admins_new_user_trigger on public.profiles;
create trigger notify_admins_new_user_trigger
  after insert on public.profiles
  for each row execute function public.notify_admins_new_user();

notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261226000000_movah_privacidade_direitos.sql
-- ============================================================================

-- ============================================================
-- Movah — Lote 1: privacidade, direitos e lei (2026-12-20)
--
-- 1) Evolução privada de verdade: admin/moderador NÃO lê registro
--    privado de outra pessoa (nem a foto no Storage). Registro
--    compartilhado segue a visibilidade escolhida pelo dono.
--    Denúncia não abre evolução privada (não existe alvo
--    "evolution" em reports e nenhuma policy concede isso).
-- 2) Notas internas do pedido (orders.admin_notes) e evento bruto
--    do pagamento (payments.raw_event) não vazam para o comprador:
--    privilégio de SELECT por coluna no banco + RPCs de compra sem
--    esses campos. O admin lê pelas RPCs admin_list_orders /
--    admin_list_payments (somente admin) e continua editando as
--    notas por admin_update_order_fulfillment.
-- 3) Identidade do vendedor e contato do encarregado (DPO) como
--    campos configuráveis em platform_settings (sem inventar
--    CNPJ/endereço): leitura pública, escrita só do admin por RPC.
-- 4) Aceite de termos/privacidade + declaração de maioridade
--    (18+) registrados em user_legal_consents, com RLS: cada um
--    só lê/grava o próprio registro. Data de nascimento é
--    privada, nunca vai para o perfil público.
-- 5) Anonimização comercial para exclusão de conta: pedidos e
--    pagamentos que precisam ficar por obrigação fiscal/contábil
--    perdem o vínculo com a pessoa e os dados que identificam
--    (endereço, notas internas, evento bruto, QR Pix).
--
-- Idempotente: pode rodar de novo sem duplicar nada.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Evolução: sem bypass de admin/moderador
-- ------------------------------------------------------------

create or replace function public.can_view_evolution(target_entry_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evolution_entries e
    where e.id = target_entry_id
      and (
        -- Registro privado: somente o dono. Nem admin, nem moderador,
        -- nem por denúncia. Compartilhado: vale a visibilidade escolhida.
        e.user_id = auth.uid()
        or (e.visibility = 'public' and public.can_view_basic_profile(e.user_id))
        or (
          e.visibility = 'followers'
          and not public.is_blocked_between(auth.uid(), e.user_id)
          and exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid() and f.following_id = e.user_id and f.status = 'accepted'
          )
        )
      )
  );
$$;

-- A policy da tabela e a do Storage (evolution-media, via
-- storage_can_read) já usam can_view_evolution; recriar a da tabela
-- deixa a regra explícita e idempotente.
drop policy if exists evolution_select on public.evolution_entries;
create policy evolution_select on public.evolution_entries for select to authenticated
  using (public.can_view_evolution(id));

-- ------------------------------------------------------------
-- 2) admin_notes e raw_event fora do alcance do comprador
--    Privilégio por coluna: authenticated só seleciona as colunas
--    listadas. Quem tentar select * ou a coluna interna recebe
--    erro de permissão do banco, não o dado.
-- ------------------------------------------------------------

revoke select on public.orders from anon, authenticated;
grant select (
  id, user_id, status, subtotal_cents, shipping_cents, discount_cents,
  total_cents, currency, shipping_address, created_at, updated_at,
  fulfillment_status, tracking_code, request_code, purchase_channel,
  expires_at, confirmed_by, confirmed_at, cancelled_by, cancelled_at,
  cancellation_reason, stock_decremented_at
) on public.orders to authenticated;

revoke select on public.payments from anon, authenticated;
grant select (
  id, user_id, order_id, program_id, provider, provider_payment_id,
  payment_method, pix_qr_code, pix_copy_paste, pix_expires_at, status,
  amount_cents, currency, created_at, updated_at, request_code,
  purchase_channel, confirmed_by, confirmed_at, cancelled_by,
  cancelled_at, cancellation_reason
) on public.payments to authenticated;

-- Admin continua vendo tudo (inclusive notas internas e evento
-- bruto) somente por estas RPCs, que conferem o papel no banco.
create or replace function public.admin_list_orders(p_limit integer default 300)
returns setof public.orders
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode listar pedidos.';
  end if;
  return query
    select o.* from public.orders o
    order by o.created_at desc
    limit greatest(1, least(coalesce(p_limit, 300), 1000));
end;
$$;
revoke all on function public.admin_list_orders(integer) from public, anon;
grant execute on function public.admin_list_orders(integer) to authenticated;

create or replace function public.admin_list_payments(p_limit integer default 300)
returns setof public.payments
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode listar pagamentos.';
  end if;
  return query
    select p.* from public.payments p
    order by p.created_at desc
    limit greatest(1, least(coalesce(p_limit, 300), 1000));
end;
$$;
revoke all on function public.admin_list_payments(integer) from public, anon;
grant execute on function public.admin_list_payments(integer) to authenticated;

-- RPCs de compra do usuário: mesma lógica, mas a resposta não
-- carrega raw_event, admin_notes nem updated_by das configurações.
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
      'payment', (to_jsonb(existing_payment) - 'raw_event'),
      'program_title', program.title,
      'settings', (to_jsonb(settings) - 'updated_by'),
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
    'order', (to_jsonb(created_order) - 'admin_notes'),
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'items', items_json,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

grant execute on function public.create_shop_whatsapp_order(jsonb) to authenticated;

-- ------------------------------------------------------------
-- 3) Identidade do vendedor + encarregado (DPO) configuráveis
--    Campos públicos por natureza (identificação do fornecedor
--    no comércio eletrônico e canal do titular na LGPD).
--    Nenhum valor é inventado aqui: nasce vazio e o dono preenche
--    no Admin; o dashboard alerta enquanto faltar.
-- ------------------------------------------------------------

alter table public.platform_settings
  add column if not exists seller_legal_name text
    check (seller_legal_name is null or char_length(trim(seller_legal_name)) between 2 and 160),
  add column if not exists seller_document text
    check (seller_document is null or char_length(trim(seller_document)) between 5 and 40),
  add column if not exists seller_contact_email text
    check (seller_contact_email is null or seller_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists seller_contact_phone text
    check (seller_contact_phone is null or char_length(trim(seller_contact_phone)) between 8 and 40),
  add column if not exists seller_address text
    check (seller_address is null or char_length(trim(seller_address)) between 5 and 300),
  add column if not exists dpo_name text
    check (dpo_name is null or char_length(trim(dpo_name)) between 2 and 160),
  add column if not exists dpo_contact_email text
    check (dpo_contact_email is null or dpo_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists legal_identity_updated_at timestamptz;

grant select (
  seller_legal_name,
  seller_document,
  seller_contact_email,
  seller_contact_phone,
  seller_address,
  dpo_name,
  dpo_contact_email,
  legal_identity_updated_at
) on public.platform_settings to anon, authenticated;

create or replace function public.update_platform_legal_identity(
  next_seller_legal_name text,
  next_seller_document text,
  next_seller_contact_email text,
  next_seller_contact_phone text,
  next_seller_address text,
  next_dpo_name text,
  next_dpo_contact_email text
)
returns public.platform_settings
language plpgsql security definer set search_path = public as $$
declare
  updated public.platform_settings;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode alterar a identidade do vendedor.';
  end if;

  update public.platform_settings
  set seller_legal_name = nullif(trim(coalesce(next_seller_legal_name, '')), ''),
      seller_document = nullif(trim(coalesce(next_seller_document, '')), ''),
      seller_contact_email = nullif(lower(trim(coalesce(next_seller_contact_email, ''))), ''),
      seller_contact_phone = nullif(trim(coalesce(next_seller_contact_phone, '')), ''),
      seller_address = nullif(trim(coalesce(next_seller_address, '')), ''),
      dpo_name = nullif(trim(coalesce(next_dpo_name, '')), ''),
      dpo_contact_email = nullif(lower(trim(coalesce(next_dpo_contact_email, ''))), ''),
      legal_identity_updated_at = now(),
      updated_by = auth.uid()
  where id = '00000000-0000-4000-8000-000000000001'::uuid
  returning * into updated;

  if not found then
    raise exception 'Configurações da plataforma não encontradas.';
  end if;
  return updated;
end;
$$;
revoke all on function public.update_platform_legal_identity(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.update_platform_legal_identity(text, text, text, text, text, text, text) to authenticated;

-- ------------------------------------------------------------
-- 4) Aceite de termos/privacidade e declaração de maioridade
-- ------------------------------------------------------------

create table if not exists public.user_legal_consents (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  terms_version text not null check (char_length(terms_version) between 1 and 40),
  terms_accepted_at timestamptz not null default now(),
  privacy_version text not null check (char_length(privacy_version) between 1 and 40),
  privacy_accepted_at timestamptz not null default now(),
  -- Maioridade: data de nascimento privada (nunca no perfil público)
  -- e/ou declaração expressa de 18+ com data/hora.
  birth_date date check (birth_date is null or (birth_date > date '1900-01-01' and birth_date < current_date)),
  adult_declared_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (birth_date is not null or adult_declared_at is not null)
);

alter table public.user_legal_consents enable row level security;

revoke all on public.user_legal_consents from anon;
grant select, insert, update on public.user_legal_consents to authenticated;
grant all on public.user_legal_consents to service_role;

drop policy if exists user_legal_consents_select_own on public.user_legal_consents;
create policy user_legal_consents_select_own on public.user_legal_consents
  for select to authenticated using (user_id = auth.uid());
drop policy if exists user_legal_consents_insert_own on public.user_legal_consents;
create policy user_legal_consents_insert_own on public.user_legal_consents
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists user_legal_consents_update_own on public.user_legal_consents;
create policy user_legal_consents_update_own on public.user_legal_consents
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop trigger if exists set_updated_at_trigger on public.user_legal_consents;
create trigger set_updated_at_trigger
  before update on public.user_legal_consents
  for each row execute function public.set_updated_at();

-- Grava o aceite conferindo a maioridade no banco: menor de 18
-- não conclui. Reaceite da mesma versão preserva a data original.
create or replace function public.record_legal_consent(
  p_terms_version text,
  p_privacy_version text,
  p_birth_date date default null,
  p_adult_declared boolean default false
)
returns public.user_legal_consents
language plpgsql security definer set search_path = public as $$
declare
  result public.user_legal_consents;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para registrar o aceite.';
  end if;
  if nullif(trim(coalesce(p_terms_version, '')), '') is null
     or nullif(trim(coalesce(p_privacy_version, '')), '') is null then
    raise exception 'Versão dos termos/privacidade não informada.';
  end if;
  if p_birth_date is not null then
    if p_birth_date > (current_date - interval '18 years')::date then
      raise exception 'A Movah é somente para maiores de 18 anos.';
    end if;
  elsif not coalesce(p_adult_declared, false) then
    raise exception 'É preciso declarar que você tem 18 anos ou mais para usar a Movah.';
  end if;

  insert into public.user_legal_consents (
    user_id, terms_version, terms_accepted_at,
    privacy_version, privacy_accepted_at,
    birth_date, adult_declared_at
  ) values (
    auth.uid(), trim(p_terms_version), now(),
    trim(p_privacy_version), now(),
    p_birth_date, now()
  )
  on conflict (user_id) do update set
    terms_accepted_at = case
      when public.user_legal_consents.terms_version = excluded.terms_version
        then public.user_legal_consents.terms_accepted_at else now() end,
    terms_version = excluded.terms_version,
    privacy_accepted_at = case
      when public.user_legal_consents.privacy_version = excluded.privacy_version
        then public.user_legal_consents.privacy_accepted_at else now() end,
    privacy_version = excluded.privacy_version,
    birth_date = coalesce(excluded.birth_date, public.user_legal_consents.birth_date),
    adult_declared_at = coalesce(public.user_legal_consents.adult_declared_at, excluded.adult_declared_at)
  returning * into result;

  return result;
end;
$$;
revoke all on function public.record_legal_consent(text, text, date, boolean) from public, anon;
grant execute on function public.record_legal_consent(text, text, date, boolean) to authenticated;

-- Cadastro por e-mail: o aceite e a data de nascimento viajam nos
-- metadados do signUp e são gravados junto com o perfil. Menor de
-- 18 nos metadados bloqueia a criação da conta no banco.
-- Login com Google não traz esses dados: o aceite é pedido na
-- tela de primeiro acesso (record_legal_consent).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  requested_username text;
  final_username text;
  meta_terms_version text := nullif(trim(coalesce(new.raw_user_meta_data->>'terms_version', '')), '');
  meta_privacy_version text := nullif(trim(coalesce(new.raw_user_meta_data->>'privacy_version', '')), '');
  meta_birth_date date;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)));
  requested_username := regexp_replace(requested_username, '[^a-z0-9_.]', '', 'g');
  if char_length(requested_username) < 3 then
    requested_username := 'usuario_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  requested_username := substr(requested_username, 1, 30);
  final_username := requested_username;
  if exists (select 1 from public.profiles where username = final_username) then
    final_username := substr(requested_username, 1, 21) || '_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  begin
    meta_birth_date := nullif(trim(coalesce(new.raw_user_meta_data->>'birth_date', '')), '')::date;
  exception when others then
    meta_birth_date := null;
  end;
  if meta_birth_date is not null
     and meta_birth_date > (current_date - interval '18 years')::date then
    raise exception 'A Movah é somente para maiores de 18 anos.';
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    final_username,
    coalesce(
      nullif(new.raw_user_meta_data->>'display_name', ''),
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(new.raw_user_meta_data->>'name', ''),
      final_username
    )
  )
  on conflict (id) do nothing;

  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  if meta_terms_version is not null and meta_privacy_version is not null
     and (meta_birth_date is not null
          or coalesce(new.raw_user_meta_data->>'adult_declared', '') = 'true') then
    insert into public.user_legal_consents (
      user_id, terms_version, privacy_version, birth_date, adult_declared_at
    ) values (
      new.id, meta_terms_version, meta_privacy_version, meta_birth_date, now()
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- 5) Anonimização comercial para exclusão de conta
--    Só o backend (service_role) chama. Pedidos/pagamentos ficam
--    para obrigação fiscal/contábil, sem identificar a pessoa:
--    sem vínculo, sem endereço, sem notas internas, sem evento
--    bruto e sem QR/copia-e-cola do Pix. Valores, itens, status
--    e códigos de solicitação permanecem como registro da venda.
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
      admin_notes = null
  where user_id = target_user_id;
  get diagnostics orders_count = row_count;

  update public.payments
  set user_id = null,
      raw_event = '{}'::jsonb,
      pix_qr_code = null,
      pix_copy_paste = null
  where user_id = target_user_id;
  get diagnostics payments_count = row_count;

  -- Auditorias antigas podem guardar username/nome do alvo:
  -- remove esses identificadores, mantém o registro da ação.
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

-- ============================================================================
-- INÍCIO: 20261227000000_movah_confianca_compra.sql
-- ============================================================================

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

-- ============================================================================
-- INÍCIO: 20261228000000_movah_chegada_descoberta.sql
-- ============================================================================

-- Movah — Lote 3: chegada e descoberta.
-- Idempotente: pode rodar de novo sem duplicar nada.
--
-- 1) Foto do Google: guardada como URL externa validada (só
--    googleusercontent.com via https) em profiles.avatar_external_url.
--    A foto enviada pela pessoa (avatar_path no Storage) sempre tem
--    prioridade na tela; a externa é só o ponto de partida de quem
--    entrou com Google e ainda não subiu foto própria.
-- 2) Onboarding de primeiro acesso: user_settings.onboarding_completed_at
--    marca quem já passou (ou pulou) a tela de boas-vindas, para ela
--    nunca repetir. Quem já usava a Movah antes desta migration é
--    marcado como concluído aqui embaixo.
-- 3) username_available(): o cadastro confere a disponibilidade do
--    nome de usuário enquanto a pessoa digita (antes de ter sessão).
-- 4) handle_new_user() sem loop: username derivado do nome do Google
--    (ou do e-mail) com sufixo numérico automático se já existir,
--    nome de exibição vindo de full_name/name (nunca o prefixo do
--    e-mail quando o Google mandou nome) e foto do Google aproveitada.
--    Mantém integralmente o aceite legal/maioridade do Lote 1.

-- ------------------------------------------------------------
-- 1) Foto externa (Google) no perfil
-- ------------------------------------------------------------

alter table public.profiles
  add column if not exists avatar_external_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_avatar_external_url_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_avatar_external_url_check
      check (
        avatar_external_url is null
        or (
          char_length(avatar_external_url) <= 500
          and avatar_external_url ~ '^https://([a-z0-9-]+\.)*googleusercontent\.com/'
        )
      );
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 2) Onboarding de primeiro acesso
-- ------------------------------------------------------------

alter table public.user_settings
  add column if not exists onboarding_completed_at timestamptz;

-- Quem já tinha conta antes do onboarding não vê a tela de boas-vindas:
-- marca como concluído só quem ainda está sem marca E cuja conta foi
-- criada antes desta migration rodar. Contas novas nascem sem marca.
-- (Num banco novo, sem usuários, isto não altera nada.)
update public.user_settings settings
set onboarding_completed_at = now()
from public.profiles profile
where profile.id = settings.user_id
  and settings.onboarding_completed_at is null
  and profile.created_at < now() - interval '1 minute';

-- ------------------------------------------------------------
-- 3) Disponibilidade de nome de usuário (cadastro, sem sessão)
-- ------------------------------------------------------------

create or replace function public.username_available(p_username text)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    lower(trim(p_username)) ~ '^[a-z0-9_.]{3,30}$'
    and not exists (
      select 1 from public.profiles
      where lower(username) = lower(trim(p_username))
    ),
    false
  );
$$;
revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

-- ------------------------------------------------------------
-- 4) Perfil automático sem loop (Google e e-mail)
-- ------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base_username text;
  final_username text;
  suffix text;
  attempt integer := 0;
  display text;
  google_photo text;
  meta_terms_version text := nullif(trim(coalesce(new.raw_user_meta_data->>'terms_version', '')), '');
  meta_privacy_version text := nullif(trim(coalesce(new.raw_user_meta_data->>'privacy_version', '')), '');
  meta_birth_date date;
begin
  -- Nome de exibição: o que a pessoa digitou no cadastro ou o nome
  -- que o Google mandou. Só cai para o username se não houver nome.
  display := substr(coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data->>'display_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'name', '')), '')
  ), 1, 80);

  -- Foto do Google (avatar_url ou picture), só de domínio do Google.
  google_photo := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data->>'avatar_url', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'picture', '')), '')
  );
  if google_photo is null
     or char_length(google_photo) > 500
     or google_photo !~ '^https://([a-z0-9-]+\.)*googleusercontent\.com/' then
    google_photo := null;
  end if;

  -- Username: o escolhido no cadastro; sem ele (Google), deriva do
  -- nome e, se não der, do prefixo do e-mail.
  base_username := lower(coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data->>'username', '')), ''),
    nullif(regexp_replace(lower(coalesce(display, '')), '[^a-z0-9_.]', '', 'g'), ''),
    split_part(coalesce(new.email, ''), '@', 1)
  ));
  base_username := regexp_replace(base_username, '[^a-z0-9_.]', '', 'g');
  base_username := regexp_replace(base_username, '^[._]+|[._]+$', '', 'g');
  if char_length(base_username) < 3 then
    base_username := 'usuario_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  base_username := substr(base_username, 1, 30);

  begin
    meta_birth_date := nullif(trim(coalesce(new.raw_user_meta_data->>'birth_date', '')), '')::date;
  exception when others then
    meta_birth_date := null;
  end;
  if meta_birth_date is not null
     and meta_birth_date > (current_date - interval '18 years')::date then
    raise exception 'A Movah é somente para maiores de 18 anos.';
  end if;

  -- Sufixo automático (_2, _3, ...) até achar um username livre.
  -- O laço com exceção cobre também a corrida de dois cadastros
  -- simultâneos com o mesmo nome: nunca vira tela de erro sem saída.
  loop
    attempt := attempt + 1;
    if attempt = 1 then
      final_username := base_username;
    elsif attempt <= 999 then
      suffix := '_' || attempt::text;
      final_username := substr(base_username, 1, 30 - char_length(suffix)) || suffix;
    else
      final_username := substr(base_username, 1, 21)
        || '_' || substr(replace(new.id::text, '-', ''), 1, 8);
    end if;
    begin
      insert into public.profiles (id, username, display_name, avatar_external_url)
      values (new.id, final_username, coalesce(display, final_username), google_photo)
      on conflict (id) do nothing;
      exit;
    exception when unique_violation then
      if attempt > 1000 then
        raise;
      end if;
      -- username ocupado na corrida: tenta o próximo sufixo.
    end;
  end loop;

  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  if meta_terms_version is not null and meta_privacy_version is not null
     and (meta_birth_date is not null
          or coalesce(new.raw_user_meta_data->>'adult_declared', '') = 'true') then
    insert into public.user_legal_consents (
      user_id, terms_version, privacy_version, birth_date, adult_declared_at
    ) values (
      new.id, meta_terms_version, meta_privacy_version, meta_birth_date, now()
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

-- Quem já entrou com Google antes: aproveita nome e foto que o Google
-- já tinha mandado, sem tocar em quem já personalizou o perfil.
update public.profiles profile
set avatar_external_url = coalesce(
      nullif(trim(coalesce(auth_user.raw_user_meta_data->>'avatar_url', '')), ''),
      nullif(trim(coalesce(auth_user.raw_user_meta_data->>'picture', '')), '')
    )
from auth.users auth_user
where auth_user.id = profile.id
  and profile.avatar_path is null
  and profile.avatar_external_url is null
  and coalesce(
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'avatar_url', '')), ''),
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'picture', '')), '')
      ) ~ '^https://([a-z0-9-]+\.)*googleusercontent\.com/'
  and char_length(coalesce(
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'avatar_url', '')), ''),
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'picture', '')), '')
      )) <= 500;

update public.profiles profile
set display_name = substr(coalesce(
      nullif(trim(coalesce(auth_user.raw_user_meta_data->>'full_name', '')), ''),
      nullif(trim(coalesce(auth_user.raw_user_meta_data->>'name', '')), '')
    ), 1, 80)
from auth.users auth_user
where auth_user.id = profile.id
  and profile.display_name = profile.username
  and coalesce(
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'full_name', '')), ''),
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'name', '')), '')
      ) is not null;

notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261229000000_movah_uso_diario.sql
-- ============================================================================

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

-- ============================================================================
-- INÍCIO: 20261230000000_movah_saude.sql
-- ============================================================================

-- Movah — área Saúde em Minha jornada (Lote 5)
-- Idempotente: pode rodar mais de uma vez sem duplicar nada.
--
-- Dado de saúde é dado pessoal sensível (LGPD, art. 11): fica em tabelas
-- próprias, privadas, fora do perfil público. A RLS é só do dono — sem
-- cláusula de admin/moderador: a administração NÃO lê dado de saúde
-- individual de ninguém pelo aplicativo nem pela API autenticada.
-- Coleta só com consentimento específico ativo: as policies de escrita
-- exigem aceite vigente em health_consents, então revogar para a coleta
-- no próprio banco, não só na tela. Sem anamnese, sem diagnóstico.

-- ---------------------------------------------------------------------
-- Consentimento específico de dado de saúde (versão + data, revogável).
-- Escrita só pelas RPCs abaixo (security definer, sempre auth.uid()):
-- a pessoa não forja versão nem data, e ninguém aceita por outra pessoa.
-- ---------------------------------------------------------------------
create table if not exists public.health_consents (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  version text not null check (char_length(version) between 1 and 40),
  accepted_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.health_consents enable row level security;
drop policy if exists health_consents_own_select on public.health_consents;
create policy health_consents_own_select on public.health_consents
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.health_consents from anon;
revoke insert, update, delete on table public.health_consents from authenticated;
grant select on table public.health_consents to authenticated;

-- Consentimento ativo da pessoa logada (usado nas policies de escrita).
create or replace function public.has_active_health_consent()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.health_consents
    where user_id = auth.uid() and revoked_at is null
  );
$$;

revoke all on function public.has_active_health_consent() from public;
revoke all on function public.has_active_health_consent() from anon;
grant execute on function public.has_active_health_consent() to authenticated;

-- ---------------------------------------------------------------------
-- Dados base dos cálculos (altura, idade, sexo para a fórmula, meta de
-- água, atividade e objetivo). Só aqui, nunca em profiles (público).
-- Idade em anos (não data de nascimento): minimização de dado sensível.
-- ---------------------------------------------------------------------
create table if not exists public.health_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  height_cm numeric(5,1) check (height_cm is null or (height_cm between 100 and 250)),
  age_years integer check (age_years is null or (age_years between 18 and 120)),
  sex_for_formula text check (sex_for_formula is null or sex_for_formula in ('female', 'male')),
  water_goal_ml integer not null default 2000 check (water_goal_ml between 500 and 8000),
  activity_level text not null default 'light'
    check (activity_level in ('sedentary', 'light', 'moderate', 'active', 'very_active')),
  calorie_goal text not null default 'maintain'
    check (calorie_goal in ('maintain', 'lose', 'gain')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.health_profiles enable row level security;
drop policy if exists health_profiles_own_select on public.health_profiles;
create policy health_profiles_own_select on public.health_profiles
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists health_profiles_own_insert on public.health_profiles;
create policy health_profiles_own_insert on public.health_profiles
  for insert to authenticated
  with check (user_id = auth.uid() and public.has_active_health_consent());
drop policy if exists health_profiles_own_update on public.health_profiles;
create policy health_profiles_own_update on public.health_profiles
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.has_active_health_consent());
drop policy if exists health_profiles_own_delete on public.health_profiles;
create policy health_profiles_own_delete on public.health_profiles
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on table public.health_profiles from anon;
grant select, insert, update, delete on table public.health_profiles to authenticated;

-- ---------------------------------------------------------------------
-- Água do dia: um registro por copo/garrafa, para desfazer o último.
-- ---------------------------------------------------------------------
create table if not exists public.health_water_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_ml integer not null check (amount_ml between 10 and 5000),
  logged_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists health_water_logs_user_time_idx
  on public.health_water_logs (user_id, logged_at desc);

alter table public.health_water_logs enable row level security;
drop policy if exists health_water_logs_own_select on public.health_water_logs;
create policy health_water_logs_own_select on public.health_water_logs
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists health_water_logs_own_insert on public.health_water_logs;
create policy health_water_logs_own_insert on public.health_water_logs
  for insert to authenticated
  with check (user_id = auth.uid() and public.has_active_health_consent());
drop policy if exists health_water_logs_own_delete on public.health_water_logs;
create policy health_water_logs_own_delete on public.health_water_logs
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on table public.health_water_logs from anon;
grant select, insert, delete on table public.health_water_logs to authenticated;

-- ---------------------------------------------------------------------
-- Sessões de vácuo (stomach vacuum): tempo total segurando + séries.
-- ---------------------------------------------------------------------
create table if not exists public.health_vacuum_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  total_hold_seconds integer not null check (total_hold_seconds between 1 and 7200),
  sets_completed integer not null check (sets_completed between 0 and 100),
  hold_seconds_target integer check (hold_seconds_target is null or hold_seconds_target between 3 and 300),
  performed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists health_vacuum_sessions_user_time_idx
  on public.health_vacuum_sessions (user_id, performed_at desc);

alter table public.health_vacuum_sessions enable row level security;
drop policy if exists health_vacuum_sessions_own_select on public.health_vacuum_sessions;
create policy health_vacuum_sessions_own_select on public.health_vacuum_sessions
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists health_vacuum_sessions_own_insert on public.health_vacuum_sessions;
create policy health_vacuum_sessions_own_insert on public.health_vacuum_sessions
  for insert to authenticated
  with check (user_id = auth.uid() and public.has_active_health_consent());
drop policy if exists health_vacuum_sessions_own_delete on public.health_vacuum_sessions;
create policy health_vacuum_sessions_own_delete on public.health_vacuum_sessions
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on table public.health_vacuum_sessions from anon;
grant select, insert, delete on table public.health_vacuum_sessions to authenticated;

-- ---------------------------------------------------------------------
-- Aceitar o consentimento (versão vigente conferida no banco).
-- ---------------------------------------------------------------------
create or replace function public.accept_health_consent(p_version text)
returns public.health_consents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_row public.health_consents;
begin
  if v_user is null then
    raise exception 'Entre na sua conta para aceitar.';
  end if;
  if p_version is distinct from '2026-12-20.1' then
    raise exception 'Versão do consentimento de saúde desatualizada. Atualize o aplicativo e tente de novo.';
  end if;
  insert into public.health_consents (user_id, version, accepted_at, revoked_at)
  values (v_user, p_version, now(), null)
  on conflict (user_id) do update
    set version = excluded.version,
        accepted_at = now(),
        revoked_at = null,
        updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.accept_health_consent(text) from public;
revoke all on function public.accept_health_consent(text) from anon;
grant execute on function public.accept_health_consent(text) to authenticated;

-- ---------------------------------------------------------------------
-- Revogar: para de coletar na hora (policies de escrita caem).
-- p_delete_data = true apaga também todos os dados de saúde guardados.
-- ---------------------------------------------------------------------
create or replace function public.revoke_health_consent(p_delete_data boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_deleted jsonb := '{"water_logs":0,"vacuum_sessions":0,"profile":0}'::jsonb;
  v_count integer;
begin
  if v_user is null then
    raise exception 'Entre na sua conta para revogar.';
  end if;
  update public.health_consents
     set revoked_at = now(), updated_at = now()
   where user_id = v_user and revoked_at is null;
  if coalesce(p_delete_data, false) then
    delete from public.health_water_logs where user_id = v_user;
    get diagnostics v_count = row_count;
    v_deleted := jsonb_set(v_deleted, '{water_logs}', to_jsonb(v_count));
    delete from public.health_vacuum_sessions where user_id = v_user;
    get diagnostics v_count = row_count;
    v_deleted := jsonb_set(v_deleted, '{vacuum_sessions}', to_jsonb(v_count));
    delete from public.health_profiles where user_id = v_user;
    get diagnostics v_count = row_count;
    v_deleted := jsonb_set(v_deleted, '{profile}', to_jsonb(v_count));
  end if;
  return jsonb_build_object('revoked', true, 'deleted', v_deleted);
end;
$$;

revoke all on function public.revoke_health_consent(boolean) from public;
revoke all on function public.revoke_health_consent(boolean) from anon;
grant execute on function public.revoke_health_consent(boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Apagar os dados de saúde sem excluir a conta (consentimento fica
-- como está; para parar de coletar, revogue também).
-- ---------------------------------------------------------------------
create or replace function public.delete_my_health_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_water integer;
  v_vacuum integer;
  v_profile integer;
begin
  if v_user is null then
    raise exception 'Entre na sua conta para apagar seus dados de saúde.';
  end if;
  delete from public.health_water_logs where user_id = v_user;
  get diagnostics v_water = row_count;
  delete from public.health_vacuum_sessions where user_id = v_user;
  get diagnostics v_vacuum = row_count;
  delete from public.health_profiles where user_id = v_user;
  get diagnostics v_profile = row_count;
  return jsonb_build_object(
    'water_logs', v_water,
    'vacuum_sessions', v_vacuum,
    'profile', v_profile
  );
end;
$$;

revoke all on function public.delete_my_health_data() from public;
revoke all on function public.delete_my_health_data() from anon;
grant execute on function public.delete_my_health_data() to authenticated;

notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261231000000_movah_busca_pessoas.sql
-- ============================================================================

-- Busca de pessoas sem tropeçar em acento/caixa: "rafael" acha
-- "Rafael Ponticelli", "joao" acha "João". SECURITY INVOKER: a RLS de
-- profiles continua valendo (perfil privado aparece na busca, só o
-- conteúdo é privado; suspenso/bloqueado segue escondido pela policy).

create or replace function public.fold_search_text(value text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(translate(
    coalesce(value, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñýÿÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝ',
    'aaaaaeeeeiiiiooooouuuucnyyAAAAAEEEEIIIIOOOOOUUUUCNY'
  ));
$$;

create or replace function public.search_profiles(term text, max_results integer default 40)
returns setof public.profiles
language sql
stable
security invoker
set search_path = public
as $$
  with cleaned as (
    select public.fold_search_text(regexp_replace(trim(coalesce(term, '')), '^@', '')) as needle
  ),
  pattern as (
    select '%' || replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_') || '%' as like_pattern,
           needle
    from cleaned
  )
  select p.*
  from public.profiles p, pattern
  where pattern.needle = ''
     or public.fold_search_text(p.username) like pattern.like_pattern escape '\'
     or public.fold_search_text(p.display_name) like pattern.like_pattern escape '\'
  order by
    case
      when pattern.needle <> '' and public.fold_search_text(p.username) = pattern.needle then 0
      when pattern.needle <> '' and public.fold_search_text(p.username) like replace(replace(replace(pattern.needle, '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\' then 1
      when pattern.needle <> '' and public.fold_search_text(p.display_name) like replace(replace(replace(pattern.needle, '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\' then 2
      else 3
    end,
    p.created_at desc
  limit greatest(1, least(coalesce(max_results, 40), 80));
$$;

revoke all on function public.search_profiles(text, integer) from public;
grant execute on function public.search_profiles(text, integer) to authenticated;
grant execute on function public.fold_search_text(text) to authenticated;

notify pgrst, 'reload schema';
grant execute on function public.search_profiles(text, integer) to service_role;
grant execute on function public.fold_search_text(text) to service_role;

-- ============================================================================
-- INÍCIO: 20261232000000_movah_conversa_direta.sql
-- ============================================================================

-- Conversa direta órfã: se uma pessoa saía da conversa, a linha dela
-- em conversation_participants sumia e get_or_create_direct_conversation
-- devolvia a mesma conversa sem recolocar o participante. A mensagem
-- entrava no banco, mas não chegava a ninguém (sem destinatário, sem
-- notificação) — parecia que o envio tinha parado.
-- Correção: ao reaproveitar a conversa, garante os dois participantes;
-- e repara as conversas diretas já quebradas usando o direct_key.

create or replace function public.get_or_create_direct_conversation(other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  key text;
  conversation_id uuid;
begin
  if me is null or other_user_id is null or me = other_user_id then
    raise exception 'Usuário inválido.';
  end if;
  if not public.current_user_active() or public.is_blocked_between(me, other_user_id) then
    raise exception 'Não é possível iniciar esta conversa.';
  end if;
  if not exists (select 1 from public.profiles where id = other_user_id and is_suspended = false) then
    raise exception 'Perfil não encontrado.';
  end if;
  key := least(me::text, other_user_id::text) || ':' || greatest(me::text, other_user_id::text);
  select id into conversation_id from public.conversations where direct_key = key;
  if conversation_id is null then
    insert into public.conversations (type, direct_key, created_by)
    values ('direct', key, me)
    returning id into conversation_id;
  end if;
  -- Conversa nova ou reaproveitada: os dois participantes sempre dentro.
  insert into public.conversation_participants (conversation_id, user_id, role) values
    (conversation_id, me, 'owner'),
    (conversation_id, other_user_id, 'member')
  on conflict do nothing;
  return conversation_id;
end;
$$;

grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

-- Reparo: conversa direta com participante faltando volta a ter os dois
-- (os ids estão no direct_key "id1:id2").
insert into public.conversation_participants (conversation_id, user_id, role)
select c.id, participant_id::uuid, 'member'
from public.conversations c
cross join lateral unnest(string_to_array(c.direct_key, ':')) as participant_id
where c.type = 'direct'
  and c.direct_key is not null
  and exists (select 1 from public.profiles p where p.id = participant_id::uuid)
on conflict do nothing;

notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261233000000_movah_leitura_mensagens.sql
-- ============================================================================

-- Confirmação de leitura em tempo real: os dois checks só ficavam
-- azuis depois que a outra pessoa respondia. Causa: a tabela
-- conversation_participants (onde fica last_read_at) nunca entrou na
-- publicação supabase_realtime, então quem enviou não recebia o
-- evento de leitura; só via ao recarregar a lista, o que acontecia
-- quando chegava uma mensagem nova (a resposta).
-- A policy participants_select já permite co-participantes lerem as
-- linhas uns dos outros, então o realtime entrega o UPDATE a quem
-- participa da conversa (e a mais ninguém).

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'conversation_participants'
  ) then
    execute 'alter publication supabase_realtime add table public.conversation_participants';
  end if;
end;
$$;

-- ============================================================================
-- INÍCIO: 20261234000000_movah_push.sql
-- ============================================================================

-- Movah: notificação push de verdade (aparelho bloqueado/em segundo plano).
-- Migration aditiva e idempotente.
--
-- Como funciona: toda notificação interna nova (mensagem, curtida,
-- comentário, seguidor, Admin...) dispara, por pg_net, a Edge Function
-- "movah-push", que envia o Web Push assinado com VAPID para os aparelhos
-- que a pessoa ativou em Configurações (public.push_subscriptions, RLS do
-- dono). A chave privada VAPID vive só nos secrets da função; aqui fica só
-- o endereço da função e um segredo compartilhado numa tabela fechada
-- (sem policy: nenhum usuário lê; só o banco/service_role).
--
-- A linha de configuração (URL + segredo) é inserida fora desta migration,
-- para nenhum segredo entrar no repositório. Sem a linha, o trigger não
-- dispara nada e a notificação interna continua funcionando normalmente.

create extension if not exists pg_net with schema extensions;

-- A função de envio lê assinaturas/perfil/trecho e apaga assinatura morta
-- como service_role. Neste projeto o service_role não nasce com DML nas
-- tabelas novas, então o grant é explícito e mínimo.
grant select, delete on table public.push_subscriptions to service_role;
grant select on table public.profiles to service_role;
grant select on table public.messages to service_role;

create table if not exists public.push_dispatch_config (
  id boolean primary key default true check (id),
  function_url text not null check (char_length(function_url) between 10 and 500),
  shared_secret text not null check (char_length(shared_secret) between 16 and 500),
  updated_at timestamptz not null default now()
);

alter table public.push_dispatch_config enable row level security;
-- Nenhuma policy de propósito: anon/authenticated não leem nem escrevem.
revoke all on table public.push_dispatch_config from public;
revoke all on table public.push_dispatch_config from anon;
revoke all on table public.push_dispatch_config from authenticated;

create or replace function public.dispatch_push_notification()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  config record;
begin
  -- Nunca avisa a própria pessoa da ação dela.
  if new.actor_id is not null and new.actor_id = new.recipient_id then
    return new;
  end if;
  -- Sem aparelho ativado, nem chama a função.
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
        'message', new.message
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-movah-push-secret', config.shared_secret
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- Push nunca pode derrubar a notificação interna nem a ação original.
    raise notice 'push dispatch falhou: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.dispatch_push_notification() from public;
revoke all on function public.dispatch_push_notification() from anon;
revoke all on function public.dispatch_push_notification() from authenticated;

drop trigger if exists dispatch_push_notification_trigger on public.notifications;
create trigger dispatch_push_notification_trigger
  after insert on public.notifications
  for each row execute function public.dispatch_push_notification();

-- Mensagem não é item da aba de notificações (decisão do dono): mensagem
-- avisa por push, som e contador de mensagens não lidas; a lista de
-- notificações fica para curtida, comentário, seguidor, compra e Admin.
-- A linha de notificação de mensagem continua existindo só como veículo
-- do disparo push/som, some da lista/contador no app e é apagada na
-- limpeza depois de 1 dia, para não acumular uma entrada por mensagem.
delete from public.notifications where type = 'message';

create or replace function public.cleanup_my_read_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  if auth.uid() is null then
    return 0;
  end if;
  delete from public.notifications
   where recipient_id = auth.uid()
     and (
       (read_at is not null and read_at < now() - interval '30 minutes')
       or (type = 'message' and created_at < now() - interval '1 day')
     );
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.cleanup_my_read_notifications() from public;
revoke all on function public.cleanup_my_read_notifications() from anon;
grant execute on function public.cleanup_my_read_notifications() to authenticated;
grant execute on function public.cleanup_my_read_notifications() to service_role;

create or replace function public.cleanup_read_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  delete from public.notifications
   where (read_at is not null and read_at < now() - interval '30 minutes')
      or (type = 'message' and created_at < now() - interval '1 day');
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.cleanup_read_notifications() from public;
revoke all on function public.cleanup_read_notifications() from anon;
revoke all on function public.cleanup_read_notifications() from authenticated;
grant execute on function public.cleanup_read_notifications() to service_role;

-- ============================================================================
-- INÍCIO: 20261235000000_movah_acoes_mensagem.sql
-- ============================================================================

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

-- ============================================================================
-- INÍCIO: 20261236000000_movah_apagar_mensagem_correcao.sql
-- ============================================================================

-- Movah — correção: apagar mensagem só pra mim caía em recursão de
-- policy (42P17). A policy de message_deletions consultava messages,
-- cuja policy de leitura consulta message_deletions. A conferência de
-- participante passa a ser função security definer, que não reentra
-- nas policies. Idempotente.

create or replace function public.is_message_participant(target_message_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.messages m
    join public.conversation_participants cp
      on cp.conversation_id = m.conversation_id and cp.user_id = auth.uid()
    where m.id = target_message_id
  );
$$;

revoke all on function public.is_message_participant(uuid) from public;
revoke all on function public.is_message_participant(uuid) from anon;
grant execute on function public.is_message_participant(uuid) to authenticated;

drop policy if exists message_deletions_own on public.message_deletions;
create policy message_deletions_own on public.message_deletions
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and public.is_message_participant(message_id)
  );

notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261237000000_movah_push_teste.sql
-- ============================================================================

-- Movah: aviso de teste push seguro, só para o próprio aparelho.
-- Migration aditiva e idempotente.
--
-- O botão em Configurações chama a Edge Function "movah-push" com a sessão
-- da pessoa e o endpoint da assinatura daquele navegador/aparelho. Antes de
-- enviar, a função (service_role) reserva o teste aqui: a assinatura precisa
-- pertencer à pessoa autenticada e há uma espera de 20 segundos entre testes
-- do mesmo aparelho. Nenhuma linha entra em public.notifications, então o
-- teste não aparece na aba de notificações.

create table if not exists public.push_test_requests (
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint_hash text not null check (char_length(endpoint_hash) = 32),
  last_requested_at timestamptz not null default now(),
  primary key (user_id, endpoint_hash)
);

alter table public.push_test_requests enable row level security;
-- Nenhuma policy de propósito: usuário nenhum lê nem escreve direto.
revoke all on table public.push_test_requests from public;
revoke all on table public.push_test_requests from anon;
revoke all on table public.push_test_requests from authenticated;

create or replace function public.claim_push_test(p_user_id uuid, p_endpoint text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed integer;
begin
  if p_user_id is null
     or p_endpoint is null
     or char_length(p_endpoint) not between 10 and 2000
     or not exists (
       select 1
         from public.push_subscriptions
        where user_id = p_user_id
          and endpoint = p_endpoint
     ) then
    return 'not_found';
  end if;

  insert into public.push_test_requests (user_id, endpoint_hash, last_requested_at)
  values (p_user_id, md5(p_endpoint), now())
  on conflict (user_id, endpoint_hash) do update
    set last_requested_at = excluded.last_requested_at
    where public.push_test_requests.last_requested_at < now() - interval '20 seconds';

  get diagnostics claimed = row_count;
  return case when claimed = 1 then 'ok' else 'cooldown' end;
end;
$$;

revoke all on function public.claim_push_test(uuid, text) from public;
revoke all on function public.claim_push_test(uuid, text) from anon;
revoke all on function public.claim_push_test(uuid, text) from authenticated;
grant execute on function public.claim_push_test(uuid, text) to service_role;

notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261238000000_movah_permissoes_publicacao.sql
-- ============================================================================

-- Movah — permissões de publicação (decisão do dono em 2026-12-21).
-- Migration aditiva e idempotente.
--
-- Regras:
-- 1) Usuário comum: publicação no feed é TEMPORÁRIA (24 horas) e depois
--    some de verdade — post, comentários, curtidas, salvos e a mídia do
--    Storage são apagados por rotina automática. Story continua 24h
--    para todo mundo (regra que já existia).
-- 2) Usuário autorizado pelo admin ganha duas permissões separadas:
--    publicar VÍDEO CURTO e publicar POST FIXO no feed. Ao publicar no
--    feed, o autorizado escolhe temporário (24h) ou fixo.
-- 3) Admin tem tudo. Moderador NÃO concede permissão.
-- 4) Publicações que já existem ficam fixas (expires_at nulo): nada é
--    apagado retroativamente.
-- 5) A trava vale no banco (trigger), não só na tela: chamar a API por
--    fora sem permissão recebe erro claro em pt-BR.
--
-- Limpeza da mídia: apagar linha de storage.objects por SQL NÃO apaga o
-- arquivo de verdade no Supabase. Por isso a expiração enfileira os
-- caminhos em public.media_cleanup_queue e chama a Edge Function
-- "movah-media-cleanup" (service_role) via pg_net, que remove os
-- objetos pela API do Storage e só então tira da fila. Se a função
-- estiver fora do ar, a fila guarda o pendente e a próxima rodada tenta
-- de novo — nada é dado como apagado sem ter apagado.

-- ============================================================
-- 1) Colunas novas
-- ============================================================

alter table public.profiles
  add column if not exists can_publish_reels boolean not null default false,
  add column if not exists can_publish_permanent boolean not null default false;

comment on column public.profiles.can_publish_reels is
  'Permissão concedida pelo admin para publicar vídeo curto.';
comment on column public.profiles.can_publish_permanent is
  'Permissão concedida pelo admin para publicar post fixo no feed.';

-- expires_at nulo = publicação fixa (todas as que já existem).
-- Preenchido = temporária; some quando o relógio passa.
alter table public.posts
  add column if not exists expires_at timestamptz;

comment on column public.posts.expires_at is
  'Nulo: post fixo. Preenchido: post temporário, apagado ao expirar.';

create index if not exists posts_expires_at_idx
  on public.posts (expires_at)
  where expires_at is not null;

-- ============================================================
-- 2) Ninguém concede a própria permissão
-- ============================================================

create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    if new.role is distinct from old.role or new.is_suspended is distinct from old.is_suspended then
      raise exception 'Somente o admin da plataforma pode alterar papel ou suspensão.';
    end if;
    if new.can_publish_reels is distinct from old.can_publish_reels
       or new.can_publish_permanent is distinct from old.can_publish_permanent then
      raise exception 'Somente o admin da Movah pode conceder ou retirar permissões de publicação.';
    end if;
  end if;

  if auth.uid() is not null
     and old.role = 'admin'
     and old.is_suspended = false
     and (new.role <> 'admin' or new.is_suspended = true)
     and not exists (
       select 1 from public.profiles other_admin
       where other_admin.id <> old.id
         and other_admin.role = 'admin'
         and other_admin.is_suspended = false
     ) then
    raise exception 'A Movah precisa manter pelo menos um admin ativo.';
  end if;

  return new;
end;
$$;

-- ============================================================
-- 3) Trava de publicação no banco
-- ============================================================

create or replace function public.protect_post_publication()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  author record;
begin
  -- Sem sessão (service_role, rotina do banco, SQL do dono): não trava.
  -- A trava é para quem publica pela API como usuário.
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Duração não muda depois de publicado, salvo pelo admin.
    if new.expires_at is distinct from old.expires_at
       and not public.is_platform_admin() then
      raise exception 'Não é possível mudar a duração de uma publicação já feita.';
    end if;
    return new;
  end if;

  select role, can_publish_reels, can_publish_permanent, is_suspended
    into author
    from public.profiles
   where id = new.author_id;

  if author.role is null then
    raise exception 'Perfil do autor não encontrado.';
  end if;

  if new.post_type = 'reel' then
    if author.role <> 'admin' and not author.can_publish_reels then
      raise exception 'Vídeo curto é só para pessoas autorizadas pela Movah. Peça a permissão ao admin.';
    end if;
    -- Vídeo curto autorizado é fixo; não expira.
    new.expires_at := null;
    return new;
  end if;

  -- Feed: fixo (expires_at nulo) só admin/autorizado; temporário dura
  -- no máximo 24 horas, mesmo se a API pedir mais.
  if new.expires_at is null then
    if author.role <> 'admin' and not author.can_publish_permanent and not new.is_official then
      raise exception 'Post fixo no feed é só para pessoas autorizadas pela Movah. Publique como temporário (24 horas) ou peça a permissão ao admin.';
    end if;
  else
    if new.expires_at <= now() then
      raise exception 'A duração da publicação temporária precisa ser maior que zero.';
    end if;
    if new.expires_at > now() + interval '24 hours' then
      new.expires_at := now() + interval '24 hours';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists protect_post_publication_trigger on public.posts;
create trigger protect_post_publication_trigger
  before insert or update on public.posts
  for each row execute function public.protect_post_publication();

revoke all on function public.protect_post_publication() from public, anon, authenticated;

-- ============================================================
-- 4) Post expirado some de tudo (antes mesmo da limpeza rodar)
-- ============================================================

create or replace function public.can_view_post(target_post_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.posts p
    where p.id = target_post_id
      and (
        -- Expirado: só moderação/admin enxerga até a limpeza apagar.
        p.expires_at is null
        or p.expires_at > now()
        or public.is_moderator_or_admin()
      )
      and (
        p.author_id = auth.uid()
        or public.is_moderator_or_admin()
        or (
          public.is_official_post_active(
            p.is_official,
            p.promotion_starts_at,
            p.promotion_ends_at
          )
          and exists (
            select 1 from public.profiles author
            where author.id = p.author_id and author.is_suspended = false
          )
        )
        or (
          not (
            p.is_official
            and p.promotion_starts_at is not null
            and p.promotion_starts_at > now()
          )
          and public.can_view_profile(p.author_id)
        )
      )
  );
$$;

drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts for select to authenticated
  using (
    (
      expires_at is null
      or expires_at > now()
      or public.is_moderator_or_admin()
    )
    and (
      author_id = auth.uid()
      or public.is_moderator_or_admin()
      or (
        public.is_official_post_active(is_official, promotion_starts_at, promotion_ends_at)
        and exists (
          select 1 from public.profiles author
          where author.id = author_id and author.is_suspended = false
        )
      )
      or (
        not (is_official and promotion_starts_at is not null and promotion_starts_at > now())
        and public.can_view_profile(author_id)
      )
    )
  );

-- Contador de publicações do perfil não conta expirado.
create or replace function public.profile_counts(target_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.can_view_basic_profile(target_id) then jsonb_build_object(
    'posts', (
      select count(*) from public.posts
      where author_id = target_id
        and (expires_at is null or expires_at > now())
    ),
    'followers', (select count(*) from public.follows where following_id = target_id and status = 'accepted'),
    'following', (select count(*) from public.follows where follower_id = target_id and status = 'accepted')
  ) else null end;
$$;

-- ============================================================
-- 5) Admin concede/retira permissão (auditoria + aviso)
-- ============================================================

create or replace function public.set_user_publish_permissions(
  p_user_id uuid,
  p_can_publish_reels boolean,
  p_can_publish_permanent boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target record;
  gained text[] := '{}';
  lost text[] := '{}';
  notice text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da Movah pode conceder ou retirar permissões de publicação.';
  end if;

  select id, username, role, can_publish_reels, can_publish_permanent
    into target
    from public.profiles
   where id = p_user_id
   for update;

  if target.id is null then
    raise exception 'Usuário não encontrado.';
  end if;

  if p_can_publish_reels and not target.can_publish_reels then
    gained := array_append(gained, 'publicar vídeo curto');
  elsif not p_can_publish_reels and target.can_publish_reels then
    lost := array_append(lost, 'publicar vídeo curto');
  end if;
  if p_can_publish_permanent and not target.can_publish_permanent then
    gained := array_append(gained, 'publicar post fixo no feed');
  elsif not p_can_publish_permanent and target.can_publish_permanent then
    lost := array_append(lost, 'publicar post fixo no feed');
  end if;

  update public.profiles
     set can_publish_reels = p_can_publish_reels,
         can_publish_permanent = p_can_publish_permanent
   where id = p_user_id;

  -- Auditoria: quem concedeu/retirou, o quê e quando (created_at).
  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'set_publish_permissions',
    'profile',
    p_user_id,
    jsonb_build_object(
      'username', target.username,
      'can_publish_reels', p_can_publish_reels,
      'can_publish_permanent', p_can_publish_permanent,
      'gained', to_jsonb(gained),
      'lost', to_jsonb(lost)
    )
  );

  -- A pessoa é avisada quando GANHA permissão (notificação + push).
  if array_length(gained, 1) is not null and p_user_id <> auth.uid() then
    notice := 'Você ganhou permissão para ' || array_to_string(gained, ' e ') || ' na Movah.';
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (p_user_id, auth.uid(), 'system', 'profile', p_user_id, notice);
  end if;

  return jsonb_build_object(
    'id', p_user_id,
    'username', target.username,
    'can_publish_reels', p_can_publish_reels,
    'can_publish_permanent', p_can_publish_permanent,
    'gained', to_jsonb(gained),
    'lost', to_jsonb(lost)
  );
end;
$$;

revoke all on function public.set_user_publish_permissions(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_user_publish_permissions(uuid, boolean, boolean) to authenticated;

-- ============================================================
-- 6) Expiração automática + fila de limpeza de mídia
-- ============================================================

create table if not exists public.media_cleanup_queue (
  id uuid primary key default gen_random_uuid(),
  bucket text not null check (bucket in ('post-media', 'story-media')),
  storage_path text not null,
  created_at timestamptz not null default now(),
  attempts int not null default 0,
  last_error text,
  unique (bucket, storage_path)
);

alter table public.media_cleanup_queue enable row level security;
-- Nenhuma policy: só banco/service_role (Edge Function) mexe na fila.
revoke all on table public.media_cleanup_queue from public, anon, authenticated;
grant select, insert, update, delete on table public.media_cleanup_queue to service_role;

-- Endereço da função de limpeza fica junto da config do push, com o
-- mesmo segredo compartilhado (tabela fechada, sem policy).
alter table public.push_dispatch_config
  add column if not exists cleanup_function_url text
    check (cleanup_function_url is null or char_length(cleanup_function_url) between 10 and 500);

create or replace function public.dispatch_media_cleanup()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  config record;
begin
  if not exists (select 1 from public.media_cleanup_queue) then
    return;
  end if;
  select cleanup_function_url, shared_secret into config
    from public.push_dispatch_config where id = true;
  if config.cleanup_function_url is null then
    return;
  end if;
  begin
    perform net.http_post(
      url := config.cleanup_function_url,
      body := jsonb_build_object('reason', 'expired_posts'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-movah-cleanup-secret', config.shared_secret
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    raise notice 'media cleanup dispatch falhou: %', sqlerrm;
  end;
end;
$$;

revoke all on function public.dispatch_media_cleanup() from public, anon, authenticated;
grant execute on function public.dispatch_media_cleanup() to service_role;

-- Apaga posts temporários vencidos (cascade leva mídia registrada,
-- comentários, curtidas, salvos, hashtags e compartilhamentos) e
-- enfileira os arquivos para a Edge Function remover do Storage.
-- Idempotente: rodar de novo sem nada vencido não faz nada.
create or replace function public.expire_temporary_posts()
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  removed integer := 0;
  expired_ids uuid[];
begin
  select array_agg(id) into expired_ids
    from public.posts
   where expires_at is not null and expires_at <= now();

  if expired_ids is not null then
    insert into public.media_cleanup_queue (bucket, storage_path)
    select 'post-media', m.storage_path
      from public.post_media m
     where m.post_id = any (expired_ids)
    on conflict (bucket, storage_path) do nothing;

    delete from public.posts where id = any (expired_ids);
    get diagnostics removed = row_count;
  end if;

  -- Mesmo sem post novo vencido, tenta esvaziar a fila pendente.
  perform public.dispatch_media_cleanup();
  return removed;
end;
$$;

revoke all on function public.expire_temporary_posts() from public, anon, authenticated;
grant execute on function public.expire_temporary_posts() to service_role;

-- Agendamento a cada 10 minutos, como as outras limpezas.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('movah-expire-temporary-posts');
    exception when others then
      null; -- ainda não existia
    end;
    perform cron.schedule(
      'movah-expire-temporary-posts',
      '*/10 * * * *',
      'select public.expire_temporary_posts()'
    );
  end if;
exception when others then
  raise notice 'pg_cron indisponível para agendar expiração de posts: %', sqlerrm;
end;
$$;

notify pgrst, 'reload schema';

-- ===== 20261239000000_movah_explorar_sem_proprios.sql =====
-- Movah: Explorar sem as próprias publicações também nas hashtags.
-- A contagem de assuntos ignora posts do próprio usuário logado e
-- posts temporários já vencidos, igual à grade/busca do Explorar.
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
  join public.posts p on p.id = ph.post_id
  where p.author_id <> auth.uid()
    and (p.expires_at is null or p.expires_at > now())
  group by h.name
  order by post_count desc, h.name asc
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

revoke all on function public.trending_hashtags(integer) from public;
revoke all on function public.trending_hashtags(integer) from anon;
grant execute on function public.trending_hashtags(integer) to authenticated;

notify pgrst, 'reload schema';

-- ===== 20261240000000_movah_criar_grupo.sql =====
-- Criar grupo não funcionava pra ninguém (nem admin): o app inseria a
-- conversa pedindo ela de volta, mas a regra de leitura só deixa ver
-- conversa quem já é participante — e quem acabou de criar ainda não
-- era. O mesmo valia pra inserir os participantes (a conferência
-- procurava a conversa, que ficava escondida do próprio criador).
-- Correção: função única que cria a conversa e coloca todo mundo
-- dentro de uma vez, com as conferências de sempre (conta ativa,
-- pessoas existentes e sem bloqueio entre quem cria e quem entra).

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
  ) then
    raise exception 'Não é possível adicionar uma das pessoas escolhidas.';
  end if;

  insert into public.conversations (type, title, created_by)
  values ('group', clean_title, me)
  returning id into conversation_id;

  insert into public.conversation_participants (conversation_id, user_id, role)
  values (conversation_id, me, 'owner');
  insert into public.conversation_participants (conversation_id, user_id, role)
  select conversation_id, member_id, 'member' from unnest(members) as member_id;

  return conversation_id;
end;
$$;

revoke all on function public.create_group_conversation(text, uuid[]) from public;
revoke all on function public.create_group_conversation(text, uuid[]) from anon;
grant execute on function public.create_group_conversation(text, uuid[]) to authenticated;

notify pgrst, 'reload schema';

-- ===== 20261241000000_movah_lote1_privacidade_comercial.sql =====
-- ============================================================================
-- MOVAH — LOTE 1: privacidade/mensagens + comercial (Pix manual)
-- ============================================================================
-- Fecha policies antigas de conversa/mensagem, trava mensagem contra
-- edição/movimento/data futura/apagamento direto, valida denúncia,
-- evolução só do próprio caminho, follows olhando os dois lados,
-- consentimento legal só por RPC, stories vencidos apagados de verdade,
-- hashtag com acento normalizada, consentimento de saúde por versão,
-- admin sem contagem de evolução privada e moderador sem comercial.
-- Comercial: reembolso/revogação auditado, "já paguei" sem expiração,
-- frete a combinar registrado antes de confirmar, programa arquivado
-- continua acessível a matriculado, exclusão de catálogo com histórico
-- bloqueada, segundo admin edita catálogo, WhatsApp só com DDI 55+DDD,
-- snapshot de número/recebedor na solicitação, carrinho pode reduzir
-- quantidade, conta suspensa cancela/avisa a própria solicitação,
-- denúncia avisa moderador e notificação admin some ao perder papel.
-- Idempotente onde dá: pode rodar de novo sem duplicar objetos.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helpers
-- ----------------------------------------------------------------------------

-- WhatsApp de vendas brasileiro: DDI 55 + DDD (2) + número (8 ou 9).
create or replace function public.is_valid_sales_whatsapp(number_input text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(number_input, '') ~ '^55[1-9][0-9]{9,10}$';
$$;

-- Ação de auditoria comercial: moderador não lê nem registra.
create or replace function public.is_commercial_moderation_action(action_input text, target_type_input text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(target_type_input, '') in (
           'payment', 'order', 'platform_settings',
           'program', 'product', 'product_category', 'product_variant'
         )
      or coalesce(action_input, '') ~ '(pix|refund|commerce|sales_settings|order_fulfillment|shipping_agreed)';
$$;

revoke all on function public.is_valid_sales_whatsapp(text) from public, anon;
revoke all on function public.is_commercial_moderation_action(text, text) from public, anon;
grant execute on function public.is_valid_sales_whatsapp(text) to authenticated;
grant execute on function public.is_commercial_moderation_action(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- (d) Grupo não some ao excluir a conta de quem criou
-- ----------------------------------------------------------------------------
alter table public.conversations alter column created_by drop not null;
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'conversations_created_by_fkey'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations drop constraint conversations_created_by_fkey;
  end if;
  alter table public.conversations
    add constraint conversations_created_by_fkey
    foreign key (created_by) references public.profiles(id) on delete set null;
end;
$$;

-- ----------------------------------------------------------------------------
-- (a) Conversas/mensagens: escrita direta fechada, só RPC/função do banco
-- ----------------------------------------------------------------------------
drop policy if exists participants_insert_creator on public.conversation_participants;
drop policy if exists conversations_insert_own on public.conversations;
drop policy if exists conversations_update_owner on public.conversations;
drop policy if exists messages_update_own on public.messages;
drop policy if exists messages_delete_own_or_mod on public.messages;
revoke insert on public.conversation_participants from authenticated;
revoke insert, update, delete on public.conversations from authenticated;
revoke update, delete on public.messages from authenticated;

-- Mensagem não é editada/movida/datada no futuro: colunas imutáveis e
-- created_at do servidor. A única mudança permitida é o tombstone
-- (apagar pra todos pelo remetente ou moderação de mensagem denunciada,
-- sempre via RPC que marca a transação).
create or replace function public.protect_message_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_at := now();
      new.updated_at := now();
      new.deleted_at := null;
      new.deleted_by := null;
      if new.media_path is not null
         and split_part(new.media_path, '/', 1) <> new.conversation_id::text then
        raise exception 'A mídia da mensagem precisa pertencer a esta conversa.'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.conversation_id is distinct from old.conversation_id
     or new.sender_id is distinct from old.sender_id
     or new.created_at is distinct from old.created_at
     or new.client_id is distinct from old.client_id
     or new.reply_to_id is distinct from old.reply_to_id
     or new.forwarded is distinct from old.forwarded then
    raise exception 'Mensagem enviada não pode ser editada nem movida.'
      using errcode = '42501';
  end if;

  if old.deleted_at is not null then
    if new.body is distinct from old.body
       or new.media_path is distinct from old.media_path
       or new.media_type is distinct from old.media_type
       or new.deleted_at is distinct from old.deleted_at
       or new.deleted_by is distinct from old.deleted_by then
      raise exception 'Mensagem já apagada não pode ser alterada.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- Tombstone: só apaga conteúdo, marcando quem apagou, via RPC.
  if new.deleted_at is not null
     and new.body is null
     and new.media_path is null
     and new.media_type is null
     and new.deleted_by is not null
     and coalesce(current_setting('movah.message_tombstone', true), '') = '1' then
    return new;
  end if;

  if new.body is distinct from old.body
     or new.media_path is distinct from old.media_path
     or new.media_type is distinct from old.media_type
     or new.deleted_at is distinct from old.deleted_at
     or new.deleted_by is distinct from old.deleted_by then
    raise exception 'Mensagem enviada não pode ser editada. Apague pra todos se precisar.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_message_immutable_trigger on public.messages;
create trigger protect_message_immutable_trigger
  before insert or update on public.messages
  for each row execute function public.protect_message_immutable();

-- Moderação de mensagem denunciada: tombstone + mídia + auditoria,
-- somente com denúncia aberta/em análise sobre aquela mensagem.
create or replace function public.moderate_reported_message(
  target_message_id uuid,
  target_report_id uuid default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  msg record;
  report_row record;
  media_to_remove text := null;
begin
  if not public.is_moderator_or_admin() then
    raise exception 'Somente moderação pode remover mensagem denunciada.'
      using errcode = '42501';
  end if;

  select id, sender_id, media_path, deleted_at into msg
    from public.messages where id = target_message_id for update;
  if msg.id is null then
    raise exception 'Mensagem não encontrada.' using errcode = 'P0002';
  end if;

  select id into report_row
    from public.reports
   where target_type = 'message'
     and target_id = target_message_id
     and status in ('open', 'reviewing')
     and (target_report_id is null or id = target_report_id)
   order by created_at
   limit 1
   for update;
  if report_row.id is null then
    raise exception 'Só é possível remover mensagem com denúncia aberta sobre ela.'
      using errcode = '42501';
  end if;

  if msg.deleted_at is null then
    if msg.media_path is not null and not exists (
      select 1 from public.messages other
      where other.id <> msg.id and other.media_path = msg.media_path
    ) then
      media_to_remove := msg.media_path;
      insert into public.media_cleanup_queue (bucket, storage_path)
      values ('message-media', msg.media_path)
      on conflict (bucket, storage_path) do nothing;
    end if;

    perform set_config('movah.message_tombstone', '1', true);
    update public.messages
       set body = null,
           media_path = null,
           media_type = null,
           deleted_at = now(),
           deleted_by = auth.uid(),
           updated_at = now()
     where id = msg.id;

    insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'moderate_reported_message',
      'message',
      msg.id,
      jsonb_build_object('report_id', report_row.id, 'sender_id', msg.sender_id)
    );

    if msg.sender_id is not null and msg.sender_id <> auth.uid() then
      insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        msg.sender_id, auth.uid(), 'system', 'message', msg.id,
        'Uma mensagem sua foi removida pela moderação após denúncia.'
      );
    end if;
  end if;

  update public.reports
     set status = 'resolved',
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = report_row.id;

  perform public.dispatch_media_cleanup();
  return media_to_remove;
end;
$$;

revoke all on function public.moderate_reported_message(uuid, uuid) from public, anon;
grant execute on function public.moderate_reported_message(uuid, uuid) to authenticated;

-- Apagar pra todos continua só do remetente, via RPC (tombstone).
CREATE OR REPLACE FUNCTION public.delete_message_for_everyone(target_message_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  perform set_config('movah.message_tombstone', '1', true);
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
$function$;

-- ----------------------------------------------------------------------------
-- (b) Evolução: photo_path só do próprio prefixo; leitura exige dono
-- ----------------------------------------------------------------------------
create or replace function public.protect_evolution_photo_path()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'Registro de evolução não muda de dono.' using errcode = '42501';
  end if;
  if new.photo_path is not null
     and split_part(new.photo_path, '/', 1) <> new.user_id::text then
    raise exception 'A foto de evolução precisa estar na sua própria pasta.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_evolution_photo_path_trigger on public.evolution_entries;
create trigger protect_evolution_photo_path_trigger
  before insert or update of photo_path, user_id on public.evolution_entries
  for each row execute function public.protect_evolution_photo_path();

CREATE OR REPLACE FUNCTION public.storage_can_read(bucket text, object_name text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $function$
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
    -- Privado por padrão: só lê quem pode ver o registro específico que aponta para este arquivo.
    return exists (
      select 1 from public.evolution_entries e
      where e.photo_path = object_name
        and split_part(object_name, '/', 1) = e.user_id::text
        and public.can_view_evolution(e.id)
    );
  elsif bucket = 'program-media' then
    if parts[2] = 'cover' then
      return public.safe_uuid(parts[1]) is not null and exists (
        select 1 from public.training_programs p
        where p.id = public.safe_uuid(parts[1])
          and (p.status = 'published' or public.has_program_access(p.id))
      );
    elsif parts[2] = 'lessons' then
      return public.safe_uuid(parts[3]) is not null and public.can_view_lesson_content(public.safe_uuid(parts[3]));
    end if;
    return false;
  elsif bucket = 'product-media' then
    return public.safe_uuid(parts[1]) is not null and (
      exists (
        select 1 from public.products p
        where p.id = public.safe_uuid(parts[1]) and p.status = 'active'
      )
      or exists (
        select 1
          from public.order_items oi
          join public.orders o on o.id = oi.order_id
         where oi.product_id = public.safe_uuid(parts[1])
           and o.user_id = auth.uid()
      )
      or exists (
        select 1 from public.cart_items ci
        where ci.product_id = public.safe_uuid(parts[1])
          and ci.user_id = auth.uid()
      )
    );
  end if;
  return false;
end;
$function$;

-- ----------------------------------------------------------------------------
-- (c) Follows: olha os dois lados e bloqueio; moderador não lê
-- ----------------------------------------------------------------------------
drop policy if exists follows_select on public.follows;
create policy follows_select on public.follows
  for select to authenticated
  using (
    follower_id = auth.uid()
    or following_id = auth.uid()
    or (
      status = 'accepted'
      -- Moderador não lê follows (can_view_* tem bypass de moderação);
      -- admin mantém leitura operacional.
      and (not public.is_moderator_or_admin() or public.is_platform_admin())
      and public.can_view_profile(following_id)
      and public.can_view_basic_profile(follower_id)
      and not public.is_blocked_between(auth.uid(), follower_id)
      and not public.is_blocked_between(auth.uid(), following_id)
    )
  );

-- ----------------------------------------------------------------------------
-- (e) Consentimento legal: escrita só pela RPC record_legal_consent
-- ----------------------------------------------------------------------------
drop policy if exists user_legal_consents_insert_own on public.user_legal_consents;
drop policy if exists user_legal_consents_update_own on public.user_legal_consents;
revoke insert, update, delete on public.user_legal_consents from authenticated;

-- ----------------------------------------------------------------------------
-- (f) Denúncias: alvo válido, unicidade aberta, moderador só status
-- ----------------------------------------------------------------------------
-- Remove duplicadas abertas antigas (fica a mais antiga) para o índice único.
delete from public.reports r
using public.reports older
where r.status in ('open', 'reviewing')
  and older.status in ('open', 'reviewing')
  and older.reporter_id = r.reporter_id
  and older.target_type = r.target_type
  and older.target_id = r.target_id
  and (older.created_at, older.id) < (r.created_at, r.id);

create unique index if not exists reports_open_unique_idx
  on public.reports (reporter_id, target_type, target_id)
  where status in ('open', 'reviewing');

create or replace function public.validate_report_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_ok boolean := false;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is null or new.reporter_id is distinct from auth.uid() then
      raise exception 'Denúncia precisa ser feita pela sua própria conta.'
        using errcode = '42501';
    end if;
    new.status := 'open';
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.created_at := now();
    new.updated_at := now();

    if new.target_type = 'post' then
      target_ok := public.can_view_post(new.target_id);
    elsif new.target_type = 'comment' then
      select public.can_view_post(c.post_id) into target_ok
        from public.comments c where c.id = new.target_id;
    elsif new.target_type = 'story' then
      target_ok := public.can_view_story(new.target_id);
    elsif new.target_type = 'message' then
      select public.is_conversation_participant(m.conversation_id)
             and m.sender_id <> auth.uid()
             and m.deleted_at is null
        into target_ok
        from public.messages m where m.id = new.target_id;
    elsif new.target_type = 'profile' then
      target_ok := new.target_id <> auth.uid()
                   and public.can_view_basic_profile(new.target_id);
    elsif new.target_type = 'program' then
      select p.status = 'published' or public.has_program_access(p.id)
             or public.is_platform_admin()
        into target_ok
        from public.training_programs p where p.id = new.target_id;
    elsif new.target_type = 'product' then
      select p.status = 'active' or public.is_platform_admin()
             or exists (
               select 1 from public.order_items oi
               join public.orders o on o.id = oi.order_id
               where oi.product_id = p.id and o.user_id = auth.uid()
             )
        into target_ok
        from public.products p where p.id = new.target_id;
    end if;

    if not coalesce(target_ok, false) then
      raise exception 'Não foi possível denunciar este conteúdo. Ele pode não existir mais ou não estar visível para você.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE: só status/revisor mudam; o resto é imutável.
  if new.reporter_id is distinct from old.reporter_id
     or new.target_type is distinct from old.target_type
     or new.target_id is distinct from old.target_id
     or new.reason is distinct from old.reason
     or new.details is distinct from old.details
     or new.created_at is distinct from old.created_at then
    raise exception 'Denúncia não pode ser reescrita; só o status de análise muda.'
      using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if auth.uid() is not null and not public.is_moderator_or_admin() then
      raise exception 'Somente moderação altera o status da denúncia.'
        using errcode = '42501';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  else
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
  end if;
  return new;
end;
$$;

drop trigger if exists validate_report_write_trigger on public.reports;
create trigger validate_report_write_trigger
  before insert or update on public.reports
  for each row execute function public.validate_report_write();

drop policy if exists reports_delete_mod on public.reports;
revoke delete on public.reports from authenticated;

-- (g) Post oficial também respeita bloqueio.
CREATE OR REPLACE FUNCTION public.can_view_post(target_post_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.posts p
    where p.id = target_post_id
      and (
        -- Expirado: só moderação/admin enxerga até a limpeza apagar.
        p.expires_at is null
        or p.expires_at > now()
        or public.is_moderator_or_admin()
      )
      and (
        p.author_id = auth.uid()
        or public.is_moderator_or_admin()
        or (
          public.is_official_post_active(
            p.is_official,
            p.promotion_starts_at,
            p.promotion_ends_at
          )
          and not public.is_blocked_between(auth.uid(), p.author_id)
          and exists (
            select 1 from public.profiles author
            where author.id = p.author_id and author.is_suspended = false
          )
        )
        or (
          not (
            p.is_official
            and p.promotion_starts_at is not null
            and p.promotion_starts_at > now()
          )
          and public.can_view_profile(p.author_id)
        )
      )
  );
$function$;

drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts
  for select to authenticated
  using (
    (expires_at is null or expires_at > now() or public.is_moderator_or_admin())
    and (
      author_id = auth.uid()
      or public.is_moderator_or_admin()
      or (
        public.is_official_post_active(is_official, promotion_starts_at, promotion_ends_at)
        and not public.is_blocked_between(auth.uid(), author_id)
        and exists (
          select 1 from public.profiles author
          where author.id = posts.author_id and author.is_suspended = false
        )
      )
      or (
        not (is_official and promotion_starts_at is not null and promotion_starts_at > now())
        and public.can_view_profile(author_id)
      )
    )
  );

-- ----------------------------------------------------------------------------
-- (h) Stories vencidos: fila de mídia + apagar a linha, na rotina existente
-- ----------------------------------------------------------------------------
create or replace function public.expire_temporary_posts()
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  removed integer := 0;
  removed_stories integer := 0;
  expired_ids uuid[];
  expired_story_ids uuid[];
begin
  select array_agg(id) into expired_ids
    from public.posts
   where expires_at is not null and expires_at <= now();

  if expired_ids is not null then
    insert into public.media_cleanup_queue (bucket, storage_path)
    select 'post-media', m.storage_path
      from public.post_media m
     where m.post_id = any (expired_ids)
    on conflict (bucket, storage_path) do nothing;

    delete from public.posts where id = any (expired_ids);
    get diagnostics removed = row_count;
  end if;

  select array_agg(id) into expired_story_ids
    from public.stories
   where expires_at <= now();

  if expired_story_ids is not null then
    insert into public.media_cleanup_queue (bucket, storage_path)
    select 'story-media', s.storage_path
      from public.stories s
     where s.id = any (expired_story_ids)
       and s.storage_path is not null
    on conflict (bucket, storage_path) do nothing;

    delete from public.stories where id = any (expired_story_ids);
    get diagnostics removed_stories = row_count;
  end if;

  -- Mesmo sem vencido novo, tenta esvaziar a fila pendente.
  perform public.dispatch_media_cleanup();
  return removed + removed_stories;
end;
$$;

revoke all on function public.expire_temporary_posts() from public, anon, authenticated;
grant execute on function public.expire_temporary_posts() to service_role;

-- ----------------------------------------------------------------------------
-- (i) Hashtag com acento: normaliza sem acento e reprocessa existentes
-- ----------------------------------------------------------------------------
create or replace function public.sync_post_hashtags()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  tag text;
  tag_id uuid;
begin
  delete from public.post_hashtags where post_id = new.id;
  for tag in
    select distinct public.fold_search_text(match[1])
    from regexp_matches(
      coalesce(new.caption, ''),
      '#([A-Za-zÀ-ÖØ-öø-ÿ0-9_]{1,60})',
      'g'
    ) as match
  loop
    if tag ~ '^[a-z0-9_]{1,60}$' then
      insert into public.hashtags (name) values (tag)
      on conflict (name) do update set name = excluded.name
      returning id into tag_id;
      insert into public.post_hashtags (post_id, hashtag_id) values (new.id, tag_id)
      on conflict do nothing;
    end if;
  end loop;
  return new;
end;
$$;

-- Reprocessa legendas existentes sem mexer em updated_at dos posts.
do $$
declare
  post_row record;
begin
  for post_row in
    select id, caption from public.posts where caption like '%#%'
  loop
    delete from public.post_hashtags where post_id = post_row.id;
    insert into public.hashtags (name)
    select distinct public.fold_search_text(match[1])
      from regexp_matches(coalesce(post_row.caption, ''), '#([A-Za-zÀ-ÖØ-öø-ÿ0-9_]{1,60})', 'g') as match
     where public.fold_search_text(match[1]) ~ '^[a-z0-9_]{1,60}$'
    on conflict (name) do nothing;
    insert into public.post_hashtags (post_id, hashtag_id)
    select post_row.id, h.id
      from (
        select distinct public.fold_search_text(match[1]) as name
          from regexp_matches(coalesce(post_row.caption, ''), '#([A-Za-zÀ-ÖØ-öø-ÿ0-9_]{1,60})', 'g') as match
      ) tags
      join public.hashtags h on h.name = tags.name
    on conflict do nothing;
  end loop;
  delete from public.hashtags h
   where not exists (select 1 from public.post_hashtags ph where ph.hashtag_id = h.id);
end;
$$;

-- ----------------------------------------------------------------------------
-- (j) Consentimento de saúde: versão conferida no banco
-- (manter igual a HEALTH_CONSENT_VERSION em lib/health.ts e a
--  accept_health_consent)
-- ----------------------------------------------------------------------------
create or replace function public.has_active_health_consent()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.health_consents
    where user_id = auth.uid()
      and revoked_at is null
      and version = '2026-12-20.1'
  );
$$;

-- (k) Admin não conta evolução privada.
CREATE OR REPLACE FUNCTION public.admin_user_detail(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  profile_row public.profiles;
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver o detalhe administrativo de usuários.';
  end if;

  select * into profile_row from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;

  select jsonb_build_object(
    'profile', to_jsonb(profile_row),
    'counts', jsonb_build_object(
      'followers', (select count(*) from public.follows where following_id = p_user_id and status = 'accepted'),
      'following', (select count(*) from public.follows where follower_id = p_user_id and status = 'accepted'),
      'posts', (select count(*) from public.posts where author_id = p_user_id and post_type = 'feed'),
      'reels', (select count(*) from public.posts where author_id = p_user_id and post_type = 'reel'),
      'stories', (select count(*) from public.stories where author_id = p_user_id),
      'comments', (select count(*) from public.comments where author_id = p_user_id),
      -- Evolução privada não é contada nem para admin: só a pública.
      'evolution_entries', (
        select count(*) from public.evolution_entries
        where user_id = p_user_id and visibility = 'public'
      ),
      'evolution_public_entries', (
        select count(*) from public.evolution_entries
        where user_id = p_user_id and visibility = 'public'
      ),
      'enrollments', (select count(*) from public.program_enrollments where user_id = p_user_id),
      'orders', (select count(*) from public.orders where user_id = p_user_id),
      'payments_pending', (select count(*) from public.payments where user_id = p_user_id and status = 'pending'),
      'reports_made', (select count(*) from public.reports where reporter_id = p_user_id),
      'reports_against', (
        select count(*) from public.reports r
        where (r.target_type = 'profile' and r.target_id = p_user_id)
           or (r.target_type = 'post' and exists (select 1 from public.posts p where p.id = r.target_id and p.author_id = p_user_id))
           or (r.target_type = 'comment' and exists (select 1 from public.comments c where c.id = r.target_id and c.author_id = p_user_id))
           or (r.target_type = 'story' and exists (select 1 from public.stories s where s.id = r.target_id and s.author_id = p_user_id))
      ),
      'moderation_actions_received', (
        select count(*) from public.moderation_actions
        where target_type = 'profile' and target_id = p_user_id
      )
    ),
    'recent_posts', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          post.id,
          post.post_type,
          left(post.caption, 240) as caption,
          post.is_official,
          post.created_at,
          (select count(*) from public.likes l where l.post_id = post.id) as likes_count,
          (select count(*) from public.comments c where c.post_id = post.id) as comments_count,
          (select count(*) from public.post_shares s where s.post_id = post.id) as shares_count
        from public.posts post
        where post.author_id = p_user_id
        order by post.created_at desc
        limit 12
      ) recent
    ), '[]'::jsonb),
    'recent_stories', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select id, caption, media_type, created_at, expires_at
        from public.stories
        where author_id = p_user_id
        order by created_at desc
        limit 12
      ) recent
    ), '[]'::jsonb),
    'recent_comments', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select id, post_id, left(body, 300) as body, created_at
        from public.comments
        where author_id = p_user_id
        order by created_at desc
        limit 12
      ) recent
    ), '[]'::jsonb),
    'enrollments', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          enrollment.id,
          enrollment.program_id,
          program.title as program_title,
          enrollment.status,
          enrollment.source,
          enrollment.starts_at,
          enrollment.expires_at,
          enrollment.created_at
        from public.program_enrollments enrollment
        join public.training_programs program on program.id = enrollment.program_id
        where enrollment.user_id = p_user_id
        order by enrollment.created_at desc
        limit 20
      ) recent
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select id, request_code, status, fulfillment_status, total_cents, currency, created_at
        from public.orders
        where user_id = p_user_id
        order by created_at desc
        limit 20
      ) recent
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          payment.id,
          payment.request_code,
          payment.status,
          payment.amount_cents,
          payment.currency,
          program.title as program_title,
          payment.order_id,
          payment.created_at,
          payment.confirmed_at
        from public.payments payment
        left join public.training_programs program on program.id = payment.program_id
        where payment.user_id = p_user_id
        order by payment.created_at desc
        limit 20
      ) recent
    ), '[]'::jsonb),
    'reports_against', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          report.id,
          reporter.username as reporter_username,
          report.reason,
          report.status,
          report.created_at
        from public.reports report
        left join public.profiles reporter on reporter.id = report.reporter_id
        where (report.target_type = 'profile' and report.target_id = p_user_id)
           or (report.target_type = 'post' and exists (select 1 from public.posts p where p.id = report.target_id and p.author_id = p_user_id))
           or (report.target_type = 'comment' and exists (select 1 from public.comments c where c.id = report.target_id and c.author_id = p_user_id))
           or (report.target_type = 'story' and exists (select 1 from public.stories s where s.id = report.target_id and s.author_id = p_user_id))
        order by report.created_at desc
        limit 20
      ) recent
    ), '[]'::jsonb),
    'admin_actions', coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
      from (
        select
          action.id,
          actor.username as actor_username,
          action.action,
          action.details,
          action.created_at
        from public.moderation_actions action
        left join public.profiles actor on actor.id = action.actor_id
        where action.target_type = 'profile' and action.target_id = p_user_id
        order by action.created_at desc
        limit 30
      ) recent
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_activity_feed(p_category text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_user_id uuid DEFAULT NULL::uuid, p_period_days integer DEFAULT 30, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  is_admin boolean := public.is_platform_admin();
  is_moderator boolean := public.is_moderator_or_admin();
  clean_category text := case
    when p_category in ('users', 'content', 'reports', 'commerce', 'enrollments', 'admin') then p_category
    else 'all'
  end;
  clean_search text := lower(trim(coalesce(p_search, '')));
  safe_limit int := least(greatest(coalesce(p_limit, 50), 1), 1000);
  safe_offset int := greatest(coalesce(p_offset, 0), 0);
  result jsonb;
begin
  if not is_moderator then
    raise exception 'Somente admin ou moderador pode ver o rastreio da plataforma.';
  end if;

  with events as (
    select
      'signup:' || profile.id::text as event_id,
      'user_signup'::text as event_type,
      'users'::text as category,
      'Novo usuário cadastrado'::text as title,
      '@' || profile.username || ' entrou na Movah' as description,
      profile.id as actor_id,
      'profile'::text as target_type,
      profile.id as target_id,
      null::int as amount_cents,
      null::text as currency,
      jsonb_build_object('role', profile.role, 'is_private', profile.is_private) as metadata,
      profile.created_at
    from public.profiles profile

    union all

    select
      'post:' || post.id::text,
      case when post.is_official then 'official_post' when post.post_type = 'reel' then 'reel_created' else 'post_created' end,
      'content',
      case when post.is_official then 'Publicação oficial criada' when post.post_type = 'reel' then 'Vídeo curto publicado' else 'Publicação criada' end,
      left(coalesce(nullif(post.caption, ''), 'Sem legenda'), 240),
      post.author_id,
      'post',
      post.id,
      null,
      null,
      jsonb_build_object('post_type', post.post_type, 'is_official', post.is_official, 'is_pinned', post.is_pinned),
      post.created_at
    from public.posts post

    union all

    select
      'comment:' || comment.id::text,
      'comment_created',
      'content',
      'Comentário publicado',
      left(comment.body, 240),
      comment.author_id,
      'comment',
      comment.id,
      null,
      null,
      jsonb_build_object('post_id', comment.post_id),
      comment.created_at
    from public.comments comment

    union all

    select
      'story:' || story.id::text,
      'story_created',
      'content',
      'Story publicado',
      left(coalesce(nullif(story.caption, ''), 'Story sem legenda'), 240),
      story.author_id,
      'story',
      story.id,
      null,
      null,
      jsonb_build_object('media_type', story.media_type, 'expires_at', story.expires_at),
      story.created_at
    from public.stories story

    union all

    select
      'report:' || report.id::text,
      'report_created',
      'reports',
      'Denúncia recebida',
      report.reason || coalesce(' — ' || left(report.details, 180), ''),
      report.reporter_id,
      report.target_type,
      report.target_id,
      null,
      null,
      jsonb_build_object('report_id', report.id, 'status', report.status),
      report.created_at
    from public.reports report

    union all

    select
      'payment-request:' || payment.id::text,
      'pix_request_created',
      'commerce',
      case when payment.program_id is not null then 'Solicitação de programa pelo WhatsApp' else 'Pedido da loja pelo WhatsApp' end,
      coalesce(payment.request_code, payment.provider_payment_id)
        || case when program.title is not null then ' · ' || program.title else '' end,
      payment.user_id,
      'payment',
      payment.id,
      payment.amount_cents,
      payment.currency,
      jsonb_build_object(
        'request_code', payment.request_code,
        'status', payment.status,
        'provider', payment.provider,
        'order_id', payment.order_id,
        'program_id', payment.program_id
      ),
      payment.created_at
    from public.payments payment
    left join public.training_programs program on program.id = payment.program_id

    union all

    select
      'payment-confirmed:' || payment.id::text,
      'pix_confirmed',
      'commerce',
      'Pix confirmado pelo admin',
      coalesce(payment.request_code, payment.provider_payment_id)
        || case when program.title is not null then ' · ' || program.title else '' end,
      payment.confirmed_by,
      'payment',
      payment.id,
      payment.amount_cents,
      payment.currency,
      jsonb_build_object(
        'request_code', payment.request_code,
        'buyer_id', payment.user_id,
        'order_id', payment.order_id,
        'program_id', payment.program_id
      ),
      payment.confirmed_at
    from public.payments payment
    left join public.training_programs program on program.id = payment.program_id
    where payment.confirmed_at is not null

    union all

    select
      'payment-cancelled:' || payment.id::text,
      'pix_cancelled',
      'commerce',
      'Solicitação Pix cancelada/expirada',
      coalesce(payment.request_code, payment.provider_payment_id)
        || coalesce(' — ' || payment.cancellation_reason, ''),
      payment.cancelled_by,
      'payment',
      payment.id,
      payment.amount_cents,
      payment.currency,
      jsonb_build_object(
        'request_code', payment.request_code,
        'status', payment.status,
        'buyer_id', payment.user_id,
        'order_id', payment.order_id,
        'program_id', payment.program_id
      ),
      payment.cancelled_at
    from public.payments payment
    where payment.cancelled_at is not null

    union all

    select
      'order:' || ord.id::text,
      'order_created',
      'commerce',
      'Pedido criado',
      coalesce(ord.request_code, ord.id::text) || ' · ' || ord.status,
      ord.user_id,
      'order',
      ord.id,
      ord.total_cents,
      ord.currency,
      jsonb_build_object('request_code', ord.request_code, 'status', ord.status, 'fulfillment_status', ord.fulfillment_status),
      ord.created_at
    from public.orders ord

    union all

    select
      'enrollment:' || enrollment.id::text,
      'enrollment_created',
      'enrollments',
      'Matrícula criada',
      program.title || ' · ' || enrollment.status || ' · ' || enrollment.source,
      enrollment.user_id,
      'program',
      enrollment.program_id,
      null,
      null,
      jsonb_build_object('enrollment_id', enrollment.id, 'status', enrollment.status, 'source', enrollment.source),
      enrollment.created_at
    from public.program_enrollments enrollment
    join public.training_programs program on program.id = enrollment.program_id

    union all

    select
      'moderation:' || action.id::text,
      'admin_action',
      'admin',
      'Ação administrativa: ' || action.action,
      action.target_type || ' · ' || action.target_id::text,
      action.actor_id,
      action.target_type,
      action.target_id,
      null,
      null,
      action.details,
      action.created_at
    from public.moderation_actions action
    where is_admin
       or not public.is_commercial_moderation_action(action.action, action.target_type)
  ), enriched as (
    select
      event.*,
      actor.username as actor_username,
      actor.display_name as actor_display_name
    from events event
    left join public.profiles actor on actor.id = event.actor_id
  ), filtered as (
    select *
    from enriched
    where (is_admin or category in ('content', 'reports', 'admin'))
      and (clean_category = 'all' or category = clean_category)
      and (coalesce(p_period_days, 0) <= 0 or created_at >= now() - make_interval(days => p_period_days))
      and (
        p_user_id is null
        or actor_id = p_user_id
        or target_id = p_user_id
        or metadata ->> 'buyer_id' = p_user_id::text
      )
      and (
        clean_search = ''
        or lower(title) like '%' || clean_search || '%'
        or lower(description) like '%' || clean_search || '%'
        or lower(coalesce(actor_username, '')) like '%' || clean_search || '%'
        or lower(coalesce(actor_display_name, '')) like '%' || clean_search || '%'
        or lower(coalesce(metadata ->> 'request_code', '')) like '%' || clean_search || '%'
        or lower(event_type) like '%' || clean_search || '%'
      )
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'events', coalesce((
      select jsonb_agg(to_jsonb(page) order by page.created_at desc)
      from (
        select * from filtered
        order by created_at desc
        limit safe_limit offset safe_offset
      ) page
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;

-- (k) Auditoria: moderador não lê nem registra ação comercial (select direto)
drop policy if exists moderation_actions_select on public.moderation_actions;
create policy moderation_actions_select on public.moderation_actions
  for select to authenticated
  using (
    public.is_platform_admin()
    or (
      public.is_moderator_or_admin()
      and not public.is_commercial_moderation_action(action, target_type)
    )
  );
drop policy if exists moderation_actions_insert on public.moderation_actions;
create policy moderation_actions_insert on public.moderation_actions
  for insert to authenticated
  with check (
    actor_id = auth.uid()
    and (
      public.is_platform_admin()
      or (
        public.is_moderator_or_admin()
        and not public.is_commercial_moderation_action(action, target_type)
      )
    )
  );
revoke update, delete on public.moderation_actions from authenticated;

-- ============================================================================
-- COMERCIAL
-- ============================================================================

-- Colunas novas: snapshot da solicitação, reembolso e frete combinado.
alter table public.payments
  add column if not exists sales_whatsapp_number_snapshot text,
  add column if not exists pix_recipient_name_snapshot text,
  add column if not exists refunded_at timestamptz,
  add column if not exists refunded_by uuid references public.profiles(id) on delete set null,
  add column if not exists refund_reason text;
alter table public.orders
  add column if not exists shipping_agreed_at timestamptz,
  add column if not exists shipping_agreed_by uuid references public.profiles(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'payments_refund_reason_length'
  ) then
    alter table public.payments
      add constraint payments_refund_reason_length
      check (refund_reason is null or char_length(refund_reason) <= 500);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'payments_snapshot_number_valid'
  ) then
    alter table public.payments
      add constraint payments_snapshot_number_valid
      check (sales_whatsapp_number_snapshot is null
             or public.is_valid_sales_whatsapp(sales_whatsapp_number_snapshot));
  end if;
end;
$$;

grant select (sales_whatsapp_number_snapshot, pix_recipient_name_snapshot,
              refunded_at, refunded_by, refund_reason)
  on public.payments to authenticated;
grant select (shipping_agreed_at, shipping_agreed_by)
  on public.orders to authenticated;

-- Solicitação pendente antiga ganha snapshot do cadastro atual (melhor
-- dado disponível) para continuar exibível se as vendas desativarem.
update public.payments p
   set sales_whatsapp_number_snapshot = coalesce(
         p.sales_whatsapp_number_snapshot,
         (select s.sales_whatsapp_number from public.platform_settings s
           where public.is_valid_sales_whatsapp(s.sales_whatsapp_number)
           order by s.created_at limit 1)
       ),
       pix_recipient_name_snapshot = coalesce(
         p.pix_recipient_name_snapshot,
         (select s.pix_recipient_name from public.platform_settings s
           order by s.created_at limit 1)
       )
 where p.provider = 'manual_whatsapp'
   and p.status = 'pending';

-- (6) Número de vendas só brasileiro com DDI 55 + DDD (12/13 dígitos).
alter table public.platform_settings
  drop constraint if exists platform_settings_sales_whatsapp_number_check;
alter table public.platform_settings
  add constraint platform_settings_sales_whatsapp_number_check
  check (sales_whatsapp_number is null
         or public.is_valid_sales_whatsapp(sales_whatsapp_number));

-- (7) Vendas só com número válido E recebedor do Pix cadastrado.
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

  if not found or not settings.sales_whatsapp_enabled then
    raise exception 'As vendas pelo WhatsApp ainda não foram ativadas pela Movah.';
  end if;
  if not public.is_valid_sales_whatsapp(settings.sales_whatsapp_number) then
    raise exception 'Vendas pausadas por segurança: o WhatsApp de vendas precisa estar com DDI 55 e DDD (12 ou 13 dígitos). A Movah precisa corrigir no Admin.';
  end if;
  if nullif(trim(coalesce(settings.pix_recipient_name, '')), '') is null then
    raise exception 'Vendas pausadas por segurança: falta cadastrar o nome do recebedor do Pix no Admin, para você conferir no banco antes de pagar.';
  end if;

  return settings;
end;
$$;

CREATE OR REPLACE FUNCTION public.update_platform_commerce_settings(next_whatsapp_number text, next_display_name text, next_pix_instructions text, next_enabled boolean, next_pix_recipient_name text, next_shipping_mode text, next_shipping_fixed_cents integer, next_preparation_estimate_text text, next_delivery_estimate_text text, next_max_pending_requests integer)
 RETURNS platform_settings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     and not public.is_valid_sales_whatsapp(normalized_number) then
    raise exception 'Informe o WhatsApp brasileiro com DDI 55 + DDD + número (12 ou 13 dígitos, ex.: 55 11 99999-9999).';
  end if;

  if coalesce(next_enabled, false) and normalized_number is null then
    raise exception 'Cadastre o número de WhatsApp antes de ativar as vendas.';
  end if;

  if coalesce(next_enabled, false)
     and nullif(trim(coalesce(next_pix_recipient_name, '')), '') is null then
    raise exception 'Cadastre o nome do recebedor do Pix antes de ativar as vendas: o comprador precisa conferir esse nome no banco antes de pagar.';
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
$function$;

CREATE OR REPLACE FUNCTION public.update_platform_sales_settings(next_whatsapp_number text, next_display_name text, next_pix_instructions text, next_enabled boolean)
 RETURNS platform_settings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  normalized_number text;
  updated_settings public.platform_settings;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode configurar as vendas.';
  end if;

  normalized_number := nullif(regexp_replace(coalesce(next_whatsapp_number, ''), '[^0-9]', '', 'g'), '');

  if normalized_number is not null
     and not public.is_valid_sales_whatsapp(normalized_number) then
    raise exception 'Informe o WhatsApp brasileiro com DDI 55 + DDD + número (12 ou 13 dígitos, ex.: 55 11 99999-9999).';
  end if;

  if coalesce(next_enabled, false) and normalized_number is null then
    raise exception 'Cadastre o número de WhatsApp antes de ativar as vendas.';
  end if;

  if coalesce(next_enabled, false) and not exists (
    select 1 from public.platform_settings s
    where nullif(trim(coalesce(s.pix_recipient_name, '')), '') is not null
  ) then
    raise exception 'Cadastre o nome do recebedor do Pix antes de ativar as vendas.';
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
$function$;

-- (2) Quem avisou "já paguei" aguarda conferência sem prazo: não expira.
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
      and buyer_paid_reported_at is null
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
      and not exists (
        select 1 from public.payments p
        where p.order_id = o.id
          and p.status = 'pending'
          and p.buyer_paid_reported_at is not null
      )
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

CREATE OR REPLACE FUNCTION public.report_manual_pix_paid(target_payment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  payment public.payments;
  buyer_username text;
  item_label text;
begin
  -- Conta suspensa também pode avisar a própria solicitação (9).
  if auth.uid() is null then
    raise exception 'Entre na sua conta para avisar o pagamento.';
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

  -- Avisou que pagou: a solicitação para de expirar e aguarda a
  -- conferência na conta, mesmo se o aviso chegou perto/após o prazo
  -- (o Pix pode ter caído dentro do prazo). Admin é notificado abaixo.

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
      || '. Confira o Pix na conta antes de confirmar. A solicitação não expira mais enquanto aguarda conferência.'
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
      'program_id', payment.program_id,
      'reported_after_deadline',
        payment.pix_expires_at is not null and payment.pix_expires_at <= now()
    )
  );

  return jsonb_build_object(
    'payment', (to_jsonb(payment) - 'raw_event'),
    'already_reported', false
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_my_manual_pix_request(target_payment_id uuid, cancellation_reason_input text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  payment public.payments;
  clean_reason text := nullif(trim(coalesce(cancellation_reason_input, '')), '');
  final_reason text;
  buyer_username text;
begin
  -- Conta suspensa também pode cancelar a própria solicitação (9).
  if auth.uid() is null then
    raise exception 'Entre na sua conta para cancelar.';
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

  if payment.buyer_paid_reported_at is not null then
    raise exception 'Você avisou que já pagou: para não perder o valor, o cancelamento agora é combinado com a Movah no WhatsApp oficial, tratando a devolução do Pix. Guarde o comprovante e o código %.', payment.request_code;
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
$function$;

-- Cancelar após "já paguei" exige devolução tratada (assinatura nova).
drop function if exists public.admin_cancel_manual_pix(uuid, text);
CREATE OR REPLACE FUNCTION public.admin_cancel_manual_pix(target_payment_id uuid, cancellation_reason_input text DEFAULT NULL::text, refund_handled_input boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if payment.buyer_paid_reported_at is not null
     and not coalesce(refund_handled_input, false) then
    raise exception 'O comprador avisou que já pagou: só cancele depois de tratar a devolução do Pix com ele (e registre o motivo). Se o dinheiro caiu e a compra vale, confirme em vez de cancelar.';
  end if;

  if payment.buyer_paid_reported_at is not null and clean_reason is null then
    raise exception 'Registre o motivo do cancelamento após o aviso de pagamento, incluindo como a devolução foi tratada.';
  end if;

  if payment.buyer_paid_reported_at is null
     and payment.pix_expires_at is not null and payment.pix_expires_at <= now() then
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
      'reason', clean_reason,
      'had_reported_paid', payment.buyer_paid_reported_at is not null,
      'refund_handled', coalesce(refund_handled_input, false)
    )
  );

  return jsonb_build_object(
    'payment', to_jsonb(payment),
    'already_closed', false
  );
end;
$function$;

revoke all on function public.admin_cancel_manual_pix(uuid, text, boolean) from public, anon;
grant execute on function public.admin_cancel_manual_pix(uuid, text, boolean) to authenticated;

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

CREATE OR REPLACE FUNCTION public.available_stock_quantity(target_product_id uuid, target_variant_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    and (o.expires_at > now() or exists (
      select 1 from public.payments rp
      where rp.order_id = o.id and rp.status = 'pending'
        and rp.buyer_paid_reported_at is not null
    ))
    and oi.product_id = target_product_id
    and oi.variant_id is not distinct from target_variant_id;

  return greatest(base_stock - reserved_quantity, 0);
end;
$function$;

-- (1) Reembolso/revogação: motivo + auditoria + notificação; revoga
-- matrícula ou repõe estoque. Nunca por arrastar card.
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
      case when payment.program_id is not null then 'program' else 'order' end,
      'payment', payment.id,
      'Reembolso registrado pela Movah: ' || public.format_brl(payment.amount_cents)
        || ' da solicitação ' || coalesce(payment.request_code, '')
        || '. Motivo: ' || clean_reason
        || case when payment.program_id is not null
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

revoke all on function public.admin_refund_manual_pix(uuid, text, boolean) from public, anon;
grant execute on function public.admin_refund_manual_pix(uuid, text, boolean) to authenticated;

-- (3) Frete a combinar: admin registra o combinado (auditoria + aviso
-- ao comprador) antes de confirmar; total final congela no pedido/Pix.
create or replace function public.admin_set_order_shipping(
  target_order_id uuid,
  shipping_cents_input integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target_order public.orders;
  payment public.payments;
  old_shipping integer;
  old_total integer;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode registrar o frete combinado.';
  end if;
  if shipping_cents_input is null or shipping_cents_input < 0 then
    raise exception 'Informe o valor do frete combinado (pode ser R$ 0,00).';
  end if;

  select * into target_order from public.orders
   where id = target_order_id for update;
  if not found then
    raise exception 'Pedido não encontrado.';
  end if;
  if target_order.status <> 'pending_payment' then
    raise exception 'O frete só é registrado enquanto o pedido aguarda o Pix.';
  end if;
  if target_order.shipping_mode <> 'to_arrange' then
    raise exception 'Este pedido não é de frete a combinar.';
  end if;

  select * into payment from public.payments
   where order_id = target_order.id
     and provider = 'manual_whatsapp'
     and status = 'pending'
   order by created_at desc
   limit 1
   for update;
  if not found then
    raise exception 'Solicitação Pix pendente deste pedido não encontrada.';
  end if;
  if payment.buyer_paid_reported_at is not null then
    raise exception 'O comprador já avisou que pagou: não mude o total agora. Confira o Pix; diferença de frete se combina no WhatsApp e fica registrada no motivo de cancelamento/reembolso, se for o caso.';
  end if;

  old_shipping := target_order.shipping_cents;
  old_total := target_order.total_cents;

  update public.orders
     set shipping_cents = shipping_cents_input,
         total_cents = subtotal_cents + shipping_cents_input - discount_cents,
         shipping_agreed_at = now(),
         shipping_agreed_by = auth.uid()
   where id = target_order.id
   returning * into target_order;

  update public.payments
     set amount_cents = target_order.total_cents
   where id = payment.id
   returning * into payment;

  if target_order.user_id is not null then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (
      target_order.user_id, auth.uid(), 'order', 'payment', payment.id,
      'Frete combinado do pedido ' || coalesce(target_order.request_code, '')
        || ': ' || public.format_brl(target_order.shipping_cents)
        || '. Total final para o Pix: ' || public.format_brl(target_order.total_cents)
        || '. Confira esse total na conversa oficial antes de pagar.'
    );
  end if;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'set_order_shipping_agreed', 'order', target_order.id,
    jsonb_build_object(
      'request_code', target_order.request_code,
      'payment_id', payment.id,
      'buyer_id', target_order.user_id,
      'old_shipping_cents', old_shipping,
      'shipping_cents', target_order.shipping_cents,
      'old_total_cents', old_total,
      'total_cents', target_order.total_cents
    )
  );

  return jsonb_build_object(
    'order', to_jsonb(target_order),
    'payment', to_jsonb(payment)
  );
end;
$$;

revoke all on function public.admin_set_order_shipping(uuid, integer) from public, anon;
grant execute on function public.admin_set_order_shipping(uuid, integer) to authenticated;

CREATE OR REPLACE FUNCTION public.create_program_whatsapp_request(target_program_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  perform public.expire_manual_pix_requests();
  -- Serializa criações do mesmo usuário: o limite de pendentes
  -- vale também com cliques simultâneos.
  perform pg_advisory_xact_lock(hashtext('movah-pending-' || auth.uid()::text));

  select * into program
  from public.training_programs
  where id = target_program_id
  for share;

  if not found then
    raise exception 'Programa não está disponível para compra.';
  end if;

  -- Solicitação pendente continua valendo (valor e snapshot congelados)
  -- mesmo se as vendas desativarem ou o programa arquivar depois.
  select * into existing_payment
  from public.payments
  where user_id = auth.uid()
    and program_id = program.id
    and provider = 'manual_whatsapp'
    and status = 'pending'
  order by created_at desc
  limit 1;

  if found then
    select * into settings
    from public.platform_settings
    order by created_at
    limit 1;
    if settings.id is not null then
      settings.sales_whatsapp_number := coalesce(
        existing_payment.sales_whatsapp_number_snapshot,
        settings.sales_whatsapp_number
      );
      settings.pix_recipient_name := coalesce(
        existing_payment.pix_recipient_name_snapshot,
        settings.pix_recipient_name
      );
    end if;
    return jsonb_build_object(
      'payment', (to_jsonb(existing_payment) - 'raw_event'),
      'program_title', program.title,
      'settings', (to_jsonb(settings) - 'updated_by'),
      'reused', true
    );
  end if;

  settings := public.require_sales_settings();

  if program.status <> 'published' then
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
    sales_whatsapp_number_snapshot,
    pix_recipient_name_snapshot,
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
    settings.sales_whatsapp_number,
    settings.pix_recipient_name,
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
$function$;

CREATE OR REPLACE FUNCTION public.create_shop_whatsapp_order(shipping_address_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    sales_whatsapp_number_snapshot,
    pix_recipient_name_snapshot,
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
    settings.sales_whatsapp_number,
    settings.pix_recipient_name,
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
$function$;

-- (4) Matriculado mantém acesso a programa arquivado.
drop policy if exists programs_select on public.training_programs;
create policy programs_select on public.training_programs
  for select to authenticated
  using (
    status = 'published'
    or public.is_platform_admin()
    or public.has_program_access(id)
  );

drop policy if exists program_modules_select on public.program_modules;
create policy program_modules_select on public.program_modules
  for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.training_programs p
      where p.id = program_modules.program_id
        and (p.status = 'published' or public.has_program_access(p.id))
    )
  );

drop policy if exists program_lessons_select on public.program_lessons;
create policy program_lessons_select on public.program_lessons
  for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1
        from public.program_modules m
        join public.training_programs p on p.id = m.program_id
       where m.id = program_lessons.module_id
         and (p.status = 'published' or public.has_program_access(p.id))
    )
  );

create or replace function public.can_view_lesson_content(target_lesson_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
    join public.training_programs p on p.id = m.program_id
    where l.id = target_lesson_id
      and (
        public.is_platform_admin()
        or public.has_program_access(p.id)
        or (p.status = 'published' and l.is_preview)
      )
  );
$$;

-- (4) Excluir catálogo com histórico bloqueado: arquivar em vez disso.
create or replace function public.protect_catalog_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'training_programs' then
    if exists (select 1 from public.program_enrollments e where e.program_id = old.id)
       or exists (select 1 from public.payments p where p.program_id = old.id) then
      raise exception 'Este programa já tem matrícula ou solicitação/pagamento e não pode ser excluído. Arquive o programa: quem já comprou mantém o acesso e ele sai da vitrine.'
        using errcode = '42501';
    end if;
  elsif tg_table_name = 'products' then
    if exists (select 1 from public.order_items oi where oi.product_id = old.id) then
      raise exception 'Este produto já tem pedido/solicitação e não pode ser excluído. Arquive o produto: ele sai da loja e o histórico do pedido fica preservado.'
        using errcode = '42501';
    end if;
  elsif tg_table_name = 'product_variants' then
    if exists (select 1 from public.order_items oi where oi.variant_id = old.id) then
      raise exception 'Esta variação já tem pedido/solicitação e não pode ser excluída. Desative a variação: ela sai da loja e o histórico do pedido fica preservado.'
        using errcode = '42501';
    end if;
  end if;
  return old;
end;
$$;

drop trigger if exists protect_program_delete_trigger on public.training_programs;
create trigger protect_program_delete_trigger
  before delete on public.training_programs
  for each row execute function public.protect_catalog_delete();
drop trigger if exists protect_product_delete_trigger on public.products;
create trigger protect_product_delete_trigger
  before delete on public.products
  for each row execute function public.protect_catalog_delete();
drop trigger if exists protect_variant_delete_trigger on public.product_variants;
create trigger protect_variant_delete_trigger
  before delete on public.product_variants
  for each row execute function public.protect_catalog_delete();

-- (5) Segundo admin edita catálogo do outro; created_by imutável.
drop policy if exists programs_write_admin on public.training_programs;
create policy programs_write_admin on public.training_programs
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());
drop policy if exists products_write_admin on public.products;
create policy products_write_admin on public.products
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

create or replace function public.protect_catalog_created_by()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
    end if;
  else
    new.created_by := old.created_by;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_program_created_by_trigger on public.training_programs;
create trigger protect_program_created_by_trigger
  before insert or update on public.training_programs
  for each row execute function public.protect_catalog_created_by();
drop trigger if exists protect_product_created_by_trigger on public.products;
create trigger protect_product_created_by_trigger
  before insert or update on public.products
  for each row execute function public.protect_catalog_created_by();

-- (8) Carrinho: reduzir quantidade sempre pode, mesmo acima do disponível.

CREATE OR REPLACE FUNCTION public.validate_cart_item_stock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  product_row public.products;
  variant_row public.product_variants;
  available_quantity integer;
begin
  -- Reduzir a quantidade (sem trocar produto/variação/dono) é sempre
  -- permitido, mesmo se o item ficou acima do estoque ou indisponível.
  if tg_op = 'UPDATE'
     and new.quantity < old.quantity
     and new.user_id = old.user_id
     and new.product_id = old.product_id
     and new.variant_id is not distinct from old.variant_id then
    return new;
  end if;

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
$function$;

drop policy if exists cart_items_own on public.cart_items;
create policy cart_items_select_own on public.cart_items
  for select to authenticated
  using (user_id = auth.uid());
create policy cart_items_delete_own on public.cart_items
  for delete to authenticated
  using (user_id = auth.uid());
create policy cart_items_insert_own on public.cart_items
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.current_user_active()
    and exists (
      select 1 from public.products p
      where p.id = cart_items.product_id and p.status = 'active'
    )
    and (
      variant_id is null
      or exists (
        select 1 from public.product_variants v
        where v.id = cart_items.variant_id
          and v.product_id = cart_items.product_id
          and v.is_active
      )
    )
  );
-- Update: a trava de estoque (trigger) barra aumentar além do disponível;
-- reduzir/remover nunca fica preso.
create policy cart_items_update_own on public.cart_items
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- (10) Denúncia notifica admin E moderador.
create or replace function public.notify_admins_new_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  select p.id, new.reporter_id, 'admin_report', 'admin_report', new.id,
         'Nova denúncia aberta (' || new.target_type || '): ' || left(new.reason, 200)
    from public.profiles p
   where p.role in ('admin', 'moderator')
     and p.is_suspended = false
     and p.id <> new.reporter_id
  on conflict do nothing;
  return new;
exception when others then
  return new;
end;
$$;

-- (10) Notificações de admin somem ao perder o papel (ou ser suspenso).
create or replace function public.cleanup_admin_notifications_on_role_loss()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (old.role in ('admin', 'moderator') and old.is_suspended = false)
     and (new.role not in ('admin', 'moderator') or new.is_suspended = true) then
    delete from public.notifications
     where recipient_id = new.id
       and type like 'admin\_%';
  elsif old.role = 'admin' and new.role = 'moderator' then
    -- Moderador mantém só denúncia; comercial/usuário some.
    delete from public.notifications
     where recipient_id = new.id
       and type like 'admin\_%'
       and type <> 'admin_report';
  end if;
  return new;
end;
$$;

drop trigger if exists cleanup_admin_notifications_trigger on public.profiles;
create trigger cleanup_admin_notifications_trigger
  after update of role, is_suspended on public.profiles
  for each row execute function public.cleanup_admin_notifications_on_role_loss();

-- Limpa notificações admin antigas de quem já não tem o papel.
delete from public.notifications n
using public.profiles p
where p.id = n.recipient_id
  and n.type like 'admin\_%'
  and (p.role not in ('admin', 'moderator') or p.is_suspended = true);
delete from public.notifications n
using public.profiles p
where p.id = n.recipient_id
  and n.type like 'admin\_%'
  and n.type <> 'admin_report'
  and p.role = 'moderator';

notify pgrst, 'reload schema';

-- ===== 20261242000000_movah_lote2_entrada_mensagens_push.sql =====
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

-- ===== 20261243000000_movah_lote4_perfil_saude_privacidade.sql =====
-- ============================================================
-- Movah — Lote 4: perfil/evolução/Saúde/privacidade (2026-12-21)
--
-- 1) Evolução "pública" de perfil privado: só seguidores aceitos
--    enquanto o perfil estiver privado (antes, qualquer pessoa
--    logada lia registro público de perfil privado). Privado
--    continua só do dono, sem bypass de admin/moderador.
-- 2) Validação da evolução no banco: data não futura e medidas
--    só nas chaves conhecidas, com valores plausíveis.
-- 3) Excluir evolução (um registro ou todos) de forma atômica:
--    apaga a linha e enfileira a foto na media_cleanup_queue na
--    mesma operação — a tela só confirma depois disso.
-- 4) Saúde: ano de nascimento (birth_year) pra idade da conta
--    não envelhecer errado; age_years fica como legado.
--
-- NÃO apaga user_settings.show_evolution_to_followers agora:
-- o código em produção ainda grava essa coluna ao salvar
-- configurações. Apagar a coluna só depois de publicar o
-- código do Lote 4 (que não usa mais a config morta).
--
-- Idempotente: pode rodar de novo sem duplicar nada.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Evolução pública x perfil privado
-- ------------------------------------------------------------
create or replace function public.can_view_evolution(target_entry_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evolution_entries e
    join public.profiles owner on owner.id = e.user_id
    where e.id = target_entry_id
      and (
        -- Registro privado: somente o dono. Nem admin, nem moderador.
        e.user_id = auth.uid()
        or (
          e.visibility = 'public'
          and public.can_view_basic_profile(e.user_id)
          -- Perfil privado: "público" continua só para seguidor aceito.
          and (
            owner.is_private = false
            or exists (
              select 1 from public.follows f
              where f.follower_id = auth.uid()
                and f.following_id = e.user_id
                and f.status = 'accepted'
            )
          )
        )
        or (
          e.visibility = 'followers'
          and not public.is_blocked_between(auth.uid(), e.user_id)
          and exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = e.user_id
              and f.status = 'accepted'
          )
        )
      )
  );
$$;

-- ------------------------------------------------------------
-- 2) Validação da evolução no banco
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'evolution_recorded_on_sane'
      and conrelid = 'public.evolution_entries'::regclass
  ) then
    alter table public.evolution_entries
      add constraint evolution_recorded_on_sane
      check (recorded_on >= date '1900-01-01' and recorded_on <= current_date);
  end if;
end $$;

create or replace function public.validate_evolution_measurements()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  item record;
  value numeric;
begin
  for item in select key, value as raw from jsonb_each_text(coalesce(new.measurements, '{}'::jsonb))
  loop
    if item.key not in ('cintura_cm', 'peito_cm', 'braco_cm', 'coxa_cm') then
      raise exception 'Medida desconhecida na evolução.' using errcode = '22023';
    end if;
    if item.raw !~ '^[0-9]+(\.[0-9]+)?$' then
      raise exception 'Medida da evolução precisa ser um número.' using errcode = '22023';
    end if;
    value := item.raw::numeric;
    if value < 10 or value > 300 then
      raise exception 'Medida da evolução fora do plausível (10 a 300 cm).' using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists validate_evolution_measurements_trigger on public.evolution_entries;
create trigger validate_evolution_measurements_trigger
  before insert or update of measurements on public.evolution_entries
  for each row execute function public.validate_evolution_measurements();

-- ------------------------------------------------------------
-- 3) Excluir evolução: linha + fila da foto, atômico
-- ------------------------------------------------------------
create or replace function public.delete_my_evolution_entry(target_entry_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  photo text;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para excluir.' using errcode = '42501';
  end if;
  select photo_path into photo
    from public.evolution_entries
   where id = target_entry_id and user_id = auth.uid()
   for update;
  if not found then
    raise exception 'Registro de evolução não encontrado.' using errcode = 'P0002';
  end if;
  if photo is not null then
    insert into public.media_cleanup_queue (bucket, storage_path)
    values ('evolution-media', photo)
    on conflict (bucket, storage_path) do nothing;
  end if;
  delete from public.evolution_entries where id = target_entry_id;
  perform public.dispatch_media_cleanup();
  return true;
end;
$$;
revoke all on function public.delete_my_evolution_entry(uuid) from public, anon;
grant execute on function public.delete_my_evolution_entry(uuid) to authenticated;

create or replace function public.delete_my_evolution_entries()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para excluir.' using errcode = '42501';
  end if;
  insert into public.media_cleanup_queue (bucket, storage_path)
  select 'evolution-media', photo_path
    from public.evolution_entries
   where user_id = auth.uid() and photo_path is not null
  on conflict (bucket, storage_path) do nothing;
  delete from public.evolution_entries where user_id = auth.uid();
  get diagnostics removed = row_count;
  perform public.dispatch_media_cleanup();
  return removed;
end;
$$;
revoke all on function public.delete_my_evolution_entries() from public, anon;
grant execute on function public.delete_my_evolution_entries() to authenticated;

-- ------------------------------------------------------------
-- 4) Saúde: ano de nascimento
-- ------------------------------------------------------------
alter table public.health_profiles
  add column if not exists birth_year integer
  check (birth_year is null or (birth_year between 1900 and 2100));

-- Quem só tinha a idade digitada ganha o ano aproximado; a pessoa
-- confirma na próxima vez que usar a ferramenta de calorias.
update public.health_profiles
   set birth_year = extract(year from current_date)::integer - age_years
 where birth_year is null and age_years is not null;

-- ------------------------------------------------------------
-- Capa do vídeo (20261244000000_movah_capa_video.sql)
-- ------------------------------------------------------------
-- Capa do vídeo escolhida pela pessoa (momento do vídeo ou imagem da
-- galeria). Sem capa, a miniatura é o primeiro frame automático.
-- A capa mora no mesmo bucket da mídia da publicação e some junto:
-- apagar a linha da mídia (excluir publicação, vencer o temporário,
-- remover mídia no Admin, excluir conta) enfileira vídeo e capa na
-- limpeza de arquivos, sem deixar órfão pra trás.

alter table public.post_media
  add column if not exists cover_path text;

comment on column public.post_media.cover_path is
  'Capa do vídeo escolhida pela pessoa; nulo = primeiro frame automático.';

create or replace function public.queue_post_media_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  -- Só enfileira o que nenhuma outra mídia ainda usa (arquivo
  -- compartilhado não some debaixo de quem ficou).
  insert into public.media_cleanup_queue (bucket, storage_path)
  select 'post-media', candidate.path
    from (values (old.storage_path), (old.cover_path)) as candidate(path)
   where candidate.path is not null
     and not exists (
       select 1 from public.post_media other
        where other.id <> old.id
          and (other.storage_path = candidate.path or other.cover_path = candidate.path)
     )
  on conflict (bucket, storage_path) do nothing;
  return old;
end;
$$;

revoke all on function public.queue_post_media_cleanup() from public, anon, authenticated;

drop trigger if exists queue_post_media_cleanup_trigger on public.post_media;
create trigger queue_post_media_cleanup_trigger
  before delete on public.post_media
  for each row execute function public.queue_post_media_cleanup();

-- ===== 20261245000000_movah_consentimento_saude_versao.sql =====
-- Movah — consentimento de saúde: versão vigente alinhada (2026-12-21)
-- O aplicativo passou a pedir a versão 2026-12-21.1 do consentimento
-- de saúde (HEALTH_CONSENT_VERSION em lib/health.ts), mas o banco
-- ainda esperava 2026-12-20.1: aceitar dava "versão desatualizada"
-- e a pessoa ficava presa. As duas conferências do banco passam a
-- esperar a mesma versão do aplicativo. Quem aceitou a versão
-- anterior confirma a nova uma única vez; aceitou, fica registrado.

create or replace function public.accept_health_consent(p_version text)
returns public.health_consents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_row public.health_consents;
begin
  if v_user is null then
    raise exception 'Entre na sua conta para aceitar.';
  end if;
  if p_version is distinct from '2026-12-21.1' then
    raise exception 'Versão do consentimento de saúde desatualizada. Atualize o aplicativo e tente de novo.';
  end if;
  insert into public.health_consents (user_id, version, accepted_at, revoked_at)
  values (v_user, p_version, now(), null)
  on conflict (user_id) do update
    set version = excluded.version,
        accepted_at = now(),
        revoked_at = null,
        updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.accept_health_consent(text) from public;
revoke all on function public.accept_health_consent(text) from anon;
grant execute on function public.accept_health_consent(text) to authenticated;

create or replace function public.has_active_health_consent()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.health_consents
    where user_id = auth.uid()
      and revoked_at is null
      and version = '2026-12-21.1'
  );
$$;

revoke all on function public.has_active_health_consent() from public;
revoke all on function public.has_active_health_consent() from anon;
grant execute on function public.has_active_health_consent() to authenticated;

-- ============================================================
-- Complemento 2026-12-21: Desafios em grupo (movah-desafios.sql)
-- ============================================================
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

-- Complemento 2026-12-21: Anúncios, leads e cupons (movah-anuncios-leads-cupons.sql)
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

-- ===== 20261256000000_movah_curadoria_fora_feed.sql =====
-- Movah: curadoria externa (vídeos do YouTube selecionados pela Movah)
-- fica só no Movah Play — não enche o feed nem a grade do Explorar.
-- Decisão do dono em 2026-12-21: "quando a Movah postar não precisa
-- colocar no feed". Vídeo curto normal de pessoa autorizada não muda.

alter table public.posts
  add column if not exists is_external_curation boolean not null default false;

-- Marca a leva já publicada (perfil oficial @movah, legenda de curadoria).
update public.posts
set is_external_curation = true
where youtube_video_id is not null
  and post_type = 'reel'
  and caption like 'Curadoria externa ·%'
  and author_id = (select id from public.profiles where username = 'movah');

-- Levas futuras com a mesma legenda nascem marcadas, sem depender de
-- quem cadastra lembrar da coluna.
create or replace function public.mark_external_curation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.youtube_video_id is not null
     and new.post_type = 'reel'
     and new.caption like 'Curadoria externa ·%' then
    new.is_external_curation := true;
  end if;
  return new;
end;
$$;

revoke all on function public.mark_external_curation() from public, anon, authenticated;

drop trigger if exists mark_external_curation_trigger on public.posts;
create trigger mark_external_curation_trigger
  before insert or update of caption, youtube_video_id, post_type on public.posts
  for each row execute function public.mark_external_curation();

create index if not exists posts_external_curation_idx
  on public.posts (is_external_curation, created_at desc);

notify pgrst, 'reload schema';

-- Quem viu o story (20261257000000)
-- Quem viu o story: o autor nunca conta como visualização do
-- próprio story (nem pela API) e a lista continua só do autor.
delete from public.story_views sv
using public.stories s
where s.id = sv.story_id and s.author_id = sv.viewer_id;

drop policy if exists story_views_insert_own on public.story_views;
create policy story_views_insert_own on public.story_views for insert to authenticated
  with check (
    viewer_id = auth.uid()
    and public.can_view_story(story_id)
    and not exists (
      select 1 from public.stories s
      where s.id = story_views.story_id and s.author_id = auth.uid()
    )
  );

notify pgrst, 'reload schema';

-- Podcasts e Rádio Movah (20261258000000)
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

notify pgrst, 'reload schema';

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

notify pgrst, 'reload schema';
-- Movah: miniaturas leves de foto (desempenho de mídia).
-- A transformação de imagem do Storage não está habilitada neste
-- projeto, então o app gera miniaturas no envio (360/720/1080 WebP,
-- mesma pasta da original). Na Evolução a leitura é pelo caminho
-- exato da foto: a miniatura precisa valer pela foto original,
-- com a mesma privacidade (sem bypass de admin/moderador).

CREATE OR REPLACE FUNCTION public.storage_can_read(bucket text, object_name text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $function$
declare
  parts text[] := storage.foldername(object_name);
  -- Miniatura leve da foto (mesma pasta, sufixo .w360/.w720/.w1080.webp):
  -- vale a mesma regra de leitura da foto original.
  base_name text := regexp_replace(object_name, '\.w(360|720|1080)\.webp$', '');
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
      where e.photo_path = base_name and public.can_view_evolution(e.id)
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
          and public.is_challenge_participant(public.safe_uuid(parts[2]))
          and public.challenge_has_started(public.safe_uuid(parts[2]));
      end if;
      return false;
    elsif parts[2] = 'cover' then
      return public.safe_uuid(parts[1]) is not null and exists (
        select 1 from public.training_programs p
        where p.id = public.safe_uuid(parts[1])
          and (p.status = 'published' or public.has_program_access(p.id))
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
$function$;

-- ===== 20261261000000_movah_presenca_escuta_validade.sql =====
-- ============================================================
-- Movah — Presença de escuta: validade alinhada (2026-12-22)
-- O app publica a presença com validade de 4 minutos (aguenta
-- bolso/tela bloqueada, onde o heartbeat é estrangulado), mas a
-- regra do banco só aceitava até 2 minutos — a publicação era
-- recusada em silêncio e a presença não aparecia pra ninguém,
-- nem pra própria pessoa. Agora o teto é 5 minutos, continua
-- curto (sem histórico, expira sozinho) e as demais regras não
-- mudam: só a própria pessoa publica, só com a opção ligada,
-- privado só pra seguidor aceito e bloqueado nunca vê.
-- ============================================================

drop policy if exists now_listening_insert on public.now_listening;
create policy now_listening_insert on public.now_listening
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '5 minutes'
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
    and expires_at <= now() + interval '5 minutes'
    and coalesce(
      (select show_listening_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

-- ===== 20261262000000_movah_online.sql =====
-- ============================================================
-- Movah — Bolinha verde de online (2026-12-22)
-- Presença real e só do agora: uma linha por pessoa, validade
-- curta renovada enquanto o aplicativo está aberto e ativo.
-- Fechou/saiu, expira em segundos. Não mostramos horário de
-- última vez e linhas vencidas são limpas. Desligável nas
-- configurações (user_settings.show_online_presence): quem
-- desliga não aparece online e também não vê quem está.
-- ============================================================

alter table public.user_settings
  add column if not exists show_online_presence boolean not null default true;

create table if not exists public.online_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '45 seconds')
);

create index if not exists online_presence_expires_idx
  on public.online_presence (expires_at);

alter table public.online_presence enable row level security;

-- Quem pode ver o online de alguém: a própria pessoa ou quem já
-- pode ver o perfil dela (público ou seguidor aceito), nunca
-- bloqueado e sem bypass de admin/moderador. A reciprocidade
-- vale dos dois lados: a opção precisa estar ligada para quem
-- aparece e para quem olha.
create or replace function public.can_view_online_presence(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and coalesce(
      (select show_online_presence from public.user_settings where user_id = auth.uid()),
      true
    )
    and coalesce(
      (select show_online_presence from public.user_settings where user_id = target_id),
      true
    )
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

drop policy if exists online_presence_select on public.online_presence;
create policy online_presence_select on public.online_presence
  for select to authenticated
  using (expires_at > now() and public.can_view_online_presence(user_id));

-- Só a própria pessoa publica o online dela, só com a opção
-- ligada, conta ativa e validade curta imposta pelo banco.
drop policy if exists online_presence_insert on public.online_presence;
create policy online_presence_insert on public.online_presence
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '90 seconds'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
    and coalesce(
      (select show_online_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

drop policy if exists online_presence_update on public.online_presence;
create policy online_presence_update on public.online_presence
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '90 seconds'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
    and coalesce(
      (select show_online_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

drop policy if exists online_presence_delete on public.online_presence;
create policy online_presence_delete on public.online_presence
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.online_presence to authenticated;
revoke all on function public.can_view_online_presence(uuid) from public;
grant execute on function public.can_view_online_presence(uuid) to authenticated;

-- Limpeza das linhas vencidas: sem guardar "última vez".
create or replace function public.cleanup_expired_online_presence()
returns void language sql security definer set search_path = public as $$
  delete from public.online_presence where expires_at <= now();
$$;

revoke all on function public.cleanup_expired_online_presence() from public;
grant execute on function public.cleanup_expired_online_presence() to authenticated;

-- Tempo real: a bolinha aparece/some sem recarregar a tela.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'online_presence'
  ) then
    execute 'alter publication supabase_realtime add table public.online_presence';
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== Tema de cor do aplicativo (2026-12-23) =====
-- Cor do aplicativo escolhida pela pessoa (fundo, cards, menu e
-- barra superior). Guardada na conta pra valer em outro aparelho.
-- Valores: 'movah' (padrão), nome de tema pronto ou 'custom:#rrggbb'.
alter table public.user_settings
  add column if not exists theme text not null default 'movah';

alter table public.user_settings
  drop constraint if exists user_settings_theme_check;
alter table public.user_settings
  add constraint user_settings_theme_check
  check (theme ~ '^[a-z]{3,20}$' or theme ~ '^custom:#[0-9a-fA-F]{6}$');

-- ===== Cor do perfil visível pra quem visita (2026-12-23) =====
-- Cor do perfil visível pra quem visita: a escolha continua em
-- user_settings.theme (privada, só a própria pessoa lê), e uma
-- cópia pública vai pra profiles.theme pra o perfil aparecer na
-- cor da dona dele. Trigger mantém as duas iguais.
alter table public.profiles
  add column if not exists theme text not null default 'movah';

alter table public.profiles
  drop constraint if exists profiles_theme_check;
alter table public.profiles
  add constraint profiles_theme_check
  check (theme ~ '^[a-z]{3,20}$' or theme ~ '^custom:#[0-9a-fA-F]{6}$');

update public.profiles profile
set theme = settings.theme
from public.user_settings settings
where settings.user_id = profile.id
  and profile.theme is distinct from settings.theme;

create or replace function public.sync_profile_theme()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set theme = new.theme
  where id = new.user_id and theme is distinct from new.theme;
  return new;
end;
$$;

drop trigger if exists sync_profile_theme_trigger on public.user_settings;
create trigger sync_profile_theme_trigger
  after insert or update of theme on public.user_settings
  for each row execute function public.sync_profile_theme();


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

-- ===== 20261266000000_movah_treino_do_dia.sql =====
-- ============================================================
-- Movah — Selo de treino do dia (2026-12-23)
-- A pessoa marca, com um toque, que treinou hoje e pode
-- desmarcar ainda hoje. Só o dia de hoje pode ser marcado:
-- nada de data futura nem de marcar dias passados. A
-- sequência de dias seguidos é calculada das marcações reais.
-- É só "treinei hoje": nenhum dado de saúde (peso, medida,
-- frequência etc.) entra aqui. Perfil privado só mostra o
-- selo/histórico para seguidor aceito, bloqueado nunca vê e
-- não há bypass de admin/moderador no histórico alheio.
-- O "hoje" é o dia no fuso de São Paulo, igual no aplicativo.
-- ============================================================

create table if not exists public.workout_checkins (
  user_id uuid not null references public.profiles(id) on delete cascade,
  checkin_date date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, checkin_date)
);

create index if not exists workout_checkins_date_idx
  on public.workout_checkins (checkin_date desc);

alter table public.workout_checkins enable row level security;

-- O dia de hoje na Movah (fuso de São Paulo).
create or replace function public.movah_today()
returns date language sql stable set search_path = public as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

-- Quem pode ver o selo/histórico de alguém: a própria pessoa ou
-- quem já pode ver o perfil dela (público ou seguidor aceito),
-- nunca bloqueado e sem bypass de admin/moderador.
create or replace function public.can_view_workout_checkins(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and (
          target.id = auth.uid()
          or (
            target.is_suspended = false
            and not public.is_blocked_between(auth.uid(), target.id)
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

drop policy if exists workout_checkins_select on public.workout_checkins;
create policy workout_checkins_select on public.workout_checkins
  for select to authenticated
  using (public.can_view_workout_checkins(user_id));

-- Cada um só marca o seu treino, só o de hoje e com a conta ativa.
drop policy if exists workout_checkins_insert on public.workout_checkins;
create policy workout_checkins_insert on public.workout_checkins
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and checkin_date = public.movah_today()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
  );

-- Desmarcar também é só o próprio e só o dia de hoje: o que
-- passou fica como histórico, sem reescrever o passado.
drop policy if exists workout_checkins_delete on public.workout_checkins;
create policy workout_checkins_delete on public.workout_checkins
  for delete to authenticated
  using (
    user_id = auth.uid()
    and checkin_date = public.movah_today()
  );

-- Sem update: marcação não se edita, só marca/desmarca hoje.
grant select, insert, delete on public.workout_checkins to authenticated;
revoke update on public.workout_checkins from authenticated;

revoke all on function public.movah_today() from public;
grant execute on function public.movah_today() to authenticated;
revoke all on function public.can_view_workout_checkins(uuid) from public;
grant execute on function public.can_view_workout_checkins(uuid) to authenticated;

-- Resumo de uma pessoa: treinou hoje, sequência atual de dias
-- seguidos e os últimos 7 dias. Quem não pode ver recebe nada.
-- A sequência conta de hoje (ou de ontem, se hoje ainda não
-- marcou: o dia ainda não acabou) para trás, sem buraco.
create or replace function public.workout_summary(target_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when not public.can_view_workout_checkins(target_id) then null
    else jsonb_build_object(
      'trained_today', exists (
        select 1 from public.workout_checkins c
        where c.user_id = target_id and c.checkin_date = public.movah_today()
      ),
      'streak', coalesce((
        with days as (
          select c.checkin_date,
                 c.checkin_date - (row_number() over (order by c.checkin_date))::int as grp
          from public.workout_checkins c
          where c.user_id = target_id
            and c.checkin_date <= public.movah_today()
        ),
        last_day as (
          select checkin_date, grp from days order by checkin_date desc limit 1
        )
        select case
          when (select checkin_date from last_day) >= public.movah_today() - 1
          then (select count(*)::int from days where grp = (select grp from last_day))
          else 0
        end
      ), 0),
      'last_7_days', coalesce((
        select jsonb_agg(c.checkin_date order by c.checkin_date)
        from public.workout_checkins c
        where c.user_id = target_id
          and c.checkin_date between public.movah_today() - 6 and public.movah_today()
      ), '[]'::jsonb)
    )
  end;
$$;

revoke all on function public.workout_summary(uuid) from public;
grant execute on function public.workout_summary(uuid) to authenticated;

-- Selos de hoje para os avatares: quem treinou hoje (e pode ser
-- visto por quem está olhando) com a sequência atual. Uma
-- chamada só para a tela toda, sem baixar histórico de ninguém.
create or replace function public.workout_badges()
returns table (user_id uuid, streak int)
language sql stable security definer set search_path = public as $$
  with today_rows as (
    select c.user_id
    from public.workout_checkins c
    where c.checkin_date = public.movah_today()
      and public.can_view_workout_checkins(c.user_id)
    limit 500
  ),
  days as (
    select c.user_id, c.checkin_date,
           c.checkin_date - (row_number() over (
             partition by c.user_id order by c.checkin_date
           ))::int as grp
    from public.workout_checkins c
    join today_rows t on t.user_id = c.user_id
    where c.checkin_date <= public.movah_today()
  ),
  last_grp as (
    select distinct on (d.user_id) d.user_id, d.grp
    from days d
    order by d.user_id, d.checkin_date desc
  )
  select d.user_id, count(*)::int as streak
  from days d
  join last_grp lg on lg.user_id = d.user_id and lg.grp = d.grp
  group by d.user_id;
$$;

revoke all on function public.workout_badges() from public;
grant execute on function public.workout_badges() to authenticated;

-- Tempo real: o selo aparece/some no avatar sem recarregar.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'workout_checkins'
  ) then
    execute 'alter publication supabase_realtime add table public.workout_checkins';
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== 20261267000000_movah_desafio_premiacao.sql =====
-- ============================================================
-- Movah — Desafio com premiação (2026-12-23)
-- Prêmio cadastrado pelo dono (admin) no próprio desafio:
-- título/texto, imagem, quantidade de ganhadores e regras.
-- Ganha quem fica no topo do ranking de PARTICIPAÇÃO (itens
-- feitos: videoaulas, receitas e tarefas marcadas) — sem
-- sorteio, sem peso/medida e sem promessa de resultado.
-- Empate: quem entrou primeiro fica na frente (critério que o
-- ranking já usava). Só ganha quem participou (1+ item feito).
-- Regras visíveis antes de entrar: desafio publicado com
-- prêmio exige regras escritas. Só admin cadastra/edita prêmio
-- (política challenges_write_admin já existente; moderador não
-- tem área comercial). Participante só marca/desmarca o
-- próprio item; depois que o desafio com prêmio termina, os
-- itens marcados ficam fechados para o resultado não mudar.
-- Desafios continuam só para maiores de 18 anos (regra já
-- existente na entrada).
-- ============================================================

alter table public.challenges
  add column if not exists prize_title text
    check (prize_title is null or char_length(btrim(prize_title)) between 3 and 140),
  add column if not exists prize_description text not null default ''
    check (char_length(prize_description) <= 10000),
  add column if not exists prize_image_path text,
  add column if not exists prize_winners_count int
    check (prize_winners_count is null or prize_winners_count between 1 and 1000),
  add column if not exists prize_rules text not null default ''
    check (char_length(prize_rules) <= 20000);

-- Prêmio de verdade precisa dizer quantos ganham; e prêmio
-- publicado precisa de regras escritas para a pessoa ler
-- antes de entrar (nada de regra escondida ou sorteio).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.challenges'::regclass
      and conname = 'challenges_prize_complete_check'
  ) then
    alter table public.challenges
      add constraint challenges_prize_complete_check
      check (
        prize_title is null
        or (
          prize_winners_count is not null
          and (status <> 'published' or char_length(btrim(prize_rules)) >= 10)
        )
      );
  end if;
end;
$$;

-- O desafio terminou? Arquivado, ou a data de término já
-- passou (no dia do término ainda está valendo, igual à
-- entrada de gente nova). Fuso de São Paulo, como o resto.
create or replace function public.challenge_has_ended(target_challenge_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.challenges c
    where c.id = target_challenge_id
      and (c.status = 'archived'
           or (c.ends_on is not null and c.ends_on < public.movah_today()))
  );
$$;

revoke all on function public.challenge_has_ended(uuid) from public, anon;
grant execute on function public.challenge_has_ended(uuid) to authenticated;

-- ------------------------------------------------------------
-- Ranking de participação (o mesmo de antes, agora com
-- posição, pontos, dias com item feito e zona do prêmio).
-- Só para quem está no desafio e admin, como já era.
-- ------------------------------------------------------------

create or replace function public.challenge_ranking(target_challenge_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
  winners_count int;
begin
  if not (public.is_platform_admin() or public.is_challenge_participant(target_challenge_id)) then
    raise exception 'O ranking é só para quem está no desafio.';
  end if;
  select c.prize_winners_count into winners_count
    from public.challenges c where c.id = target_challenge_id;
  select coalesce(jsonb_agg(row_data order by position), '[]'::jsonb)
    into result
  from (
    select
      jsonb_build_object(
        'user_id', ranked.user_id,
        'username', ranked.username,
        'display_name', ranked.display_name,
        'avatar_path', ranked.avatar_path,
        'avatar_external_url', ranked.avatar_external_url,
        'checkins', ranked.checkins,
        'points', ranked.checkins,
        'days_done', ranked.days_done,
        'joined_at', ranked.joined_at,
        'position', ranked.position,
        'in_prize_zone', winners_count is not null
          and ranked.checkins > 0
          and ranked.position <= winners_count
      ) as row_data,
      ranked.position
    from (
      select
        p.id as user_id,
        p.username,
        p.display_name,
        p.avatar_path,
        p.avatar_external_url,
        count(ck.item_id)::int as checkins,
        count(distinct d.id)::int as days_done,
        cp.joined_at,
        row_number() over (
          order by count(ck.item_id) desc, cp.joined_at asc, p.id asc
        )::int as position
      from public.challenge_participants cp
      join public.profiles p on p.id = cp.user_id
      left join public.challenge_checkins ck
        on ck.challenge_id = cp.challenge_id and ck.user_id = cp.user_id
      left join public.challenge_items i on i.id = ck.item_id
      left join public.challenge_days d on d.id = i.day_id
      where cp.challenge_id = target_challenge_id and cp.status = 'active'
      group by p.id, p.username, p.display_name, p.avatar_path,
               p.avatar_external_url, cp.joined_at
    ) ranked
  ) rows;
  return result;
end;
$$;

revoke all on function public.challenge_ranking(uuid) from public, anon;
grant execute on function public.challenge_ranking(uuid) to authenticated;

-- ------------------------------------------------------------
-- Ganhadores: calculados dos dados reais ao encerrar — o topo
-- do ranking de participação, na quantidade cadastrada, só
-- com quem fez pelo menos 1 item. Antes de encerrar, volta
-- vazio (ninguém é ganhador ainda). Desafio publicado: quem
-- está logado pode ver o resultado (transparência); rascunho
-- ou arquivado: só participante e admin, como o resto.
-- ------------------------------------------------------------

create or replace function public.challenge_winners(target_challenge_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  ended boolean;
  result jsonb;
begin
  select * into challenge_row from public.challenges where id = target_challenge_id;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if not (
    public.is_platform_admin()
    or public.is_challenge_participant(target_challenge_id)
    or challenge_row.status = 'published'
  ) then
    raise exception 'Este desafio não está disponível.';
  end if;
  ended := challenge_row.status = 'archived'
    or (challenge_row.ends_on is not null
        and challenge_row.ends_on < public.movah_today());
  if not ended or challenge_row.prize_title is null then
    return jsonb_build_object(
      'ended', ended,
      'winners_count', coalesce(challenge_row.prize_winners_count, 0),
      'winners', '[]'::jsonb
    );
  end if;
  select coalesce(jsonb_agg(row_data order by position), '[]'::jsonb)
    into result
  from (
    select
      jsonb_build_object(
        'user_id', ranked.user_id,
        'username', ranked.username,
        'display_name', ranked.display_name,
        'avatar_path', ranked.avatar_path,
        'avatar_external_url', ranked.avatar_external_url,
        'checkins', ranked.checkins,
        'points', ranked.checkins,
        'days_done', ranked.days_done,
        'joined_at', ranked.joined_at,
        'position', ranked.position,
        'in_prize_zone', true
      ) as row_data,
      ranked.position
    from (
      select
        p.id as user_id,
        p.username,
        p.display_name,
        p.avatar_path,
        p.avatar_external_url,
        count(ck.item_id)::int as checkins,
        count(distinct d.id)::int as days_done,
        cp.joined_at,
        row_number() over (
          order by count(ck.item_id) desc, cp.joined_at asc, p.id asc
        )::int as position
      from public.challenge_participants cp
      join public.profiles p on p.id = cp.user_id
      left join public.challenge_checkins ck
        on ck.challenge_id = cp.challenge_id and ck.user_id = cp.user_id
      left join public.challenge_items i on i.id = ck.item_id
      left join public.challenge_days d on d.id = i.day_id
      where cp.challenge_id = target_challenge_id and cp.status = 'active'
      group by p.id, p.username, p.display_name, p.avatar_path,
               p.avatar_external_url, cp.joined_at
      having count(ck.item_id) > 0
    ) ranked
    where ranked.position <= coalesce(challenge_row.prize_winners_count, 0)
  ) rows;
  return jsonb_build_object(
    'ended', true,
    'winners_count', coalesce(challenge_row.prize_winners_count, 0),
    'winners', result
  );
end;
$$;

revoke all on function public.challenge_winners(uuid) from public, anon;
grant execute on function public.challenge_winners(uuid) to authenticated;

-- ------------------------------------------------------------
-- Resultado fechado: desafio com prêmio que terminou não
-- aceita marcar nem desmarcar item (o ranking/ganhadores não
-- mudam depois do fim). Excluir conta, item ou o próprio
-- desafio continua funcionando (cascata não é travada).
-- ------------------------------------------------------------

create or replace function public.protect_challenge_prize_checkins()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  target_user uuid := coalesce(new.user_id, old.user_id);
  target_item uuid := coalesce(new.item_id, old.item_id);
  target_challenge uuid := coalesce(new.challenge_id, old.challenge_id);
begin
  select * into challenge_row from public.challenges where id = target_challenge;
  if not found or challenge_row.prize_title is null then
    return coalesce(new, old);
  end if;
  if challenge_row.status = 'archived'
     or (challenge_row.ends_on is not null
         and challenge_row.ends_on < public.movah_today()) then
    -- Cascata de exclusão (conta apagada ou item/desafio
    -- excluído) não é tentativa de mudar o resultado.
    if tg_op = 'DELETE' and (
      not exists (select 1 from public.profiles p where p.id = target_user)
      or not exists (select 1 from public.challenge_items i where i.id = target_item)
    ) then
      return old;
    end if;
    raise exception 'Este desafio já terminou: os itens marcados estão fechados para a premiação.';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists challenge_checkins_prize_freeze on public.challenge_checkins;
create trigger challenge_checkins_prize_freeze
  before insert or delete on public.challenge_checkins
  for each row execute function public.protect_challenge_prize_checkins();

-- ------------------------------------------------------------
-- Imagem do prêmio no bucket program-media, caminho:
-- challenges/{challenge_id}/prize/arquivo
-- Mesma leitura da capa: publicado, todo mundo logado vê
-- (a pessoa vê o prêmio antes de entrar); arquivado, só
-- participante e admin. Conteúdo dos dias continua fechado.
-- (Função recriada a partir da versão atual, só com o ramo
-- 'prize' a mais.)
-- ------------------------------------------------------------

create or replace function public.storage_can_read(bucket text, object_name text)
returns boolean
language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
  -- Miniatura leve da foto (mesma pasta, sufixo .w360/.w720/.w1080.webp):
  -- vale a mesma regra de leitura da foto original.
  base_name text := regexp_replace(object_name, '\.w(360|720|1080)\.webp$', '');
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
      where e.photo_path = base_name and public.can_view_evolution(e.id)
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
      if parts[3] in ('cover', 'prize') then
        return public.safe_uuid(parts[2]) is not null and exists (
          select 1 from public.challenges c
          where c.id = public.safe_uuid(parts[2])
            and (c.status = 'published' or public.is_challenge_participant(c.id))
        );
      elsif parts[3] = 'items' then
        return public.safe_uuid(parts[2]) is not null
          and public.is_challenge_participant(public.safe_uuid(parts[2]))
          and public.challenge_has_started(public.safe_uuid(parts[2]));
      end if;
      return false;
    elsif parts[2] = 'cover' then
      return public.safe_uuid(parts[1]) is not null and exists (
        select 1 from public.training_programs p
        where p.id = public.safe_uuid(parts[1])
          and (p.status = 'published' or public.has_program_access(p.id))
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

-- ============================================================
-- Movah — Perfil de profissional (2026-12-23)
-- Personal, nutricionista e outras especialidades que o dono
-- aprovar. A pessoa solicita no app; o dono (admin) aprova,
-- recusa ou suspende no Admin, com registro de quem revisou
-- e notificação pra pessoa. Só profissional aprovado e ativo
-- mostra selo, página e serviços. Contratar usa o fluxo que
-- já existe: Pix manual pelo WhatsApp de vendas da Movah,
-- solicitação pendente com código e prazo de 48 horas,
-- confirmação do dono depois de conferir o Pix na conta.
-- A comissão da Movah (% ou valor fixo, configurável pelo
-- dono, com valor próprio por profissional se ele quiser)
-- fica congelada na solicitação e registrada por venda
-- confirmada — só admin vê ou altera comissão; moderador
-- não tem área comercial nem aprova profissional.
-- Sem promessa de resultado de saúde e sem diagnóstico:
-- o registro profissional é opcional e informado pela
-- própria pessoa. Perfil privado só mostra a página pra
-- seguidor aceito; bloqueado nunca vê.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Selo no perfil: especialidade pública só de aprovado.
--    Cópia mantida pelo banco (trigger abaixo); ninguém
--    escreve nela direto.
-- ------------------------------------------------------------

alter table public.profiles
  add column if not exists professional_specialty text
    check (professional_specialty is null
           or char_length(btrim(professional_specialty)) between 2 and 80);

comment on column public.profiles.professional_specialty is
  'Selo de profissional aprovado pelo dono: especialidade exibida no perfil. Nulo = sem selo. Mantida por trigger a partir de professional_profiles.';

create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  expected_specialty text;
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    if new.role is distinct from old.role or new.is_suspended is distinct from old.is_suspended then
      raise exception 'Somente o admin da plataforma pode alterar papel ou suspensão.';
    end if;
    if new.can_publish_reels is distinct from old.can_publish_reels
       or new.can_publish_permanent is distinct from old.can_publish_permanent then
      raise exception 'Somente o admin da Movah pode conceder ou retirar permissões de publicação.';
    end if;
  end if;

  -- O selo de profissional só muda para o valor que a página
  -- aprovada manda (trigger de sincronização) ou pelo admin.
  if auth.uid() is not null
     and new.professional_specialty is distinct from old.professional_specialty
     and not public.is_platform_admin() then
    select case when pp.status = 'approved' and pp.is_active
                then pp.specialty else null end
      into expected_specialty
      from public.professional_profiles pp
     where pp.user_id = old.id;
    if new.professional_specialty is distinct from expected_specialty then
      raise exception 'O selo de profissional só aparece com aprovação do dono da Movah.';
    end if;
  end if;

  if auth.uid() is not null
     and old.role = 'admin'
     and old.is_suspended = false
     and (new.role <> 'admin' or new.is_suspended = true)
     and not exists (
       select 1 from public.profiles other_admin
       where other_admin.id <> old.id
         and other_admin.role = 'admin'
         and other_admin.is_suspended = false
     ) then
    raise exception 'A Movah precisa manter pelo menos um admin ativo.';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- 2) Tabelas
-- ------------------------------------------------------------

create table if not exists public.professional_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  specialty text not null
    check (char_length(btrim(specialty)) between 2 and 80),
  professional_bio text not null default ''
    check (char_length(professional_bio) <= 2000),
  -- Foto própria da página profissional (bucket avatars, pasta da pessoa).
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  -- Registro informado pela própria pessoa (ex.: CREF, CRN). Opcional.
  registration_label text
    check (registration_label is null
           or char_length(btrim(registration_label)) between 2 and 80),
  service_mode text not null default 'online'
    check (service_mode in ('online', 'presencial', 'ambos')),
  location_text text
    check (location_text is null or char_length(btrim(location_text)) <= 120),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'suspended')),
  -- O profissional pode pausar a própria página sem perder a aprovação.
  is_active boolean not null default true,
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '' check (char_length(review_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists professional_profiles_status_idx
  on public.professional_profiles (status, requested_at);

create table if not exists public.professional_services (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  price_cents integer not null check (price_cents > 0 and price_cents <= 100000000),
  currency text not null default 'BRL' check (currency = 'BRL'),
  -- Como o serviço é entregue, em texto simples (ex.: "60 minutos",
  -- "4 semanas de acompanhamento"). Nunca promessa de resultado.
  duration_text text
    check (duration_text is null or char_length(btrim(duration_text)) <= 80),
  service_mode text not null default 'online'
    check (service_mode in ('online', 'presencial', 'ambos')),
  is_active boolean not null default true,
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists professional_services_professional_idx
  on public.professional_services (professional_id, is_active, position, created_at);

-- Comissão geral da Movah (uma linha). Começa em 0%: o dono
-- define o valor no Admin antes de aprovar profissionais.
create table if not exists public.professional_commission_settings (
  id uuid primary key default '00000000-0000-4000-8000-000000000002'::uuid,
  commission_type text not null default 'percent'
    check (commission_type in ('percent', 'fixed')),
  commission_percent numeric(5,2) not null default 0
    check (commission_percent >= 0 and commission_percent <= 100),
  commission_fixed_cents integer not null default 0
    check (commission_fixed_cents >= 0 and commission_fixed_cents <= 100000000),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.professional_commission_settings (id)
values ('00000000-0000-4000-8000-000000000002'::uuid)
on conflict (id) do nothing;

-- Comissão própria de um profissional (opcional; sem linha,
-- vale a comissão geral). Só admin vê e altera.
create table if not exists public.professional_commission_overrides (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  commission_type text not null check (commission_type in ('percent', 'fixed')),
  commission_percent numeric(5,2) not null default 0
    check (commission_percent >= 0 and commission_percent <= 100),
  commission_fixed_cents integer not null default 0
    check (commission_fixed_cents >= 0 and commission_fixed_cents <= 100000000),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Comissão de cada venda de serviço, congelada na solicitação
-- e confirmada junto com o Pix. Só admin vê.
create table if not exists public.professional_sale_commissions (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references public.payments(id) on delete cascade,
  professional_id uuid references public.profiles(id) on delete set null,
  professional_username text not null default '',
  service_title text not null default '',
  amount_cents integer not null check (amount_cents >= 0),
  commission_type text not null check (commission_type in ('percent', 'fixed')),
  commission_percent numeric(5,2) not null default 0,
  commission_fixed_cents integer not null default 0,
  commission_cents integer not null default 0 check (commission_cents >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'reversed', 'cancelled')),
  confirmed_at timestamptz,
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists professional_sale_commissions_professional_idx
  on public.professional_sale_commissions (professional_id, status, created_at desc);

-- A solicitação de serviço mora em payments, igual a programa,
-- desafio e loja: mesmo código, prazo, já paguei, cancelar,
-- confirmar e reembolsar. Os textos congelados guardam o que
-- foi contratado mesmo se o serviço mudar depois.
alter table public.payments
  add column if not exists professional_id uuid
    references public.profiles(id) on delete set null,
  add column if not exists professional_service_id uuid
    references public.professional_services(id) on delete set null,
  add column if not exists professional_service_title text,
  add column if not exists professional_username text;

create index if not exists payments_professional_idx
  on public.payments (professional_id, created_at desc)
  where professional_id is not null;

-- Uma solicitação pendente por pessoa e serviço (reaproveita,
-- igual ao programa/desafio).
create unique index if not exists payments_professional_service_pending_uniq
  on public.payments (user_id, professional_service_id)
  where status = 'pending' and professional_service_id is not null;

-- Comprador lê o que contratou; comissão não mora em payments.
-- O alvo da solicitação agora também pode ser um serviço.
alter table public.payments drop constraint if exists payments_target_check;
alter table public.payments add constraint payments_target_check
  check (order_id is not null or program_id is not null
         or challenge_id is not null or professional_service_id is not null);

grant select (professional_id, professional_service_id,
              professional_service_title, professional_username)
  on public.payments to authenticated;

-- Notificações novas: pra pessoa (professional) e pro dono
-- (admin_professional, solicitação pra revisar).
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'like','comment','follow','follow_request','follow_accepted','message',
    'mention','program','order','system','group','challenge','offer',
    'professional',
    'admin_sale','admin_report','admin_user',
    'admin_pix_reported','admin_buyer_cancelled','admin_address_corrected',
    'admin_professional'
  ));

-- ------------------------------------------------------------
-- 3) Quem pode ver a página do profissional
-- ------------------------------------------------------------

create or replace function public.is_approved_professional(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.professional_profiles pp
    join public.profiles p on p.id = pp.user_id
    where pp.user_id = target_id
      and pp.status = 'approved'
      and pp.is_active
      and p.is_suspended = false
  );
$$;

-- Página profissional respeita perfil privado e bloqueio.
-- Moderador não tem bypass comercial: vê como visitante comum.
-- Admin vê pra revisar/aprovar.
create or replace function public.can_view_professional_page(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and (target.is_suspended = false or target.id = auth.uid()
             or public.is_platform_admin())
        and (target.id = auth.uid() or public.is_platform_admin()
             or not public.is_blocked_between(auth.uid(), target.id))
        and (
          target.id = auth.uid()
          or public.is_platform_admin()
          or target.is_private = false
          or exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = target.id
              and f.status = 'accepted'
          )
        )
    );
$$;

revoke all on function public.is_approved_professional(uuid) from public, anon;
grant execute on function public.is_approved_professional(uuid) to authenticated;
revoke all on function public.can_view_professional_page(uuid) from public, anon;
grant execute on function public.can_view_professional_page(uuid) to authenticated;

-- ------------------------------------------------------------
-- 4) RLS
-- ------------------------------------------------------------

alter table public.professional_profiles enable row level security;
alter table public.professional_services enable row level security;
alter table public.professional_commission_settings enable row level security;
alter table public.professional_commission_overrides enable row level security;
alter table public.professional_sale_commissions enable row level security;

drop policy if exists professional_profiles_select on public.professional_profiles;
create policy professional_profiles_select on public.professional_profiles
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_platform_admin()
    or (status = 'approved' and is_active
        and public.can_view_professional_page(user_id))
  );

-- Escrever na página é só pelas funções abaixo (solicitar,
-- pausar, revisar): ninguém se aprova sozinho pela API.
drop policy if exists professional_profiles_write_admin on public.professional_profiles;
create policy professional_profiles_write_admin on public.professional_profiles
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists professional_services_select on public.professional_services;
create policy professional_services_select on public.professional_services
  for select to authenticated
  using (
    professional_id = auth.uid()
    or public.is_platform_admin()
    or (is_active
        and public.is_approved_professional(professional_id)
        and public.can_view_professional_page(professional_id))
  );

-- Serviço só de profissional aprovado, e só o dono dele cadastra.
drop policy if exists professional_services_insert on public.professional_services;
create policy professional_services_insert on public.professional_services
  for insert to authenticated
  with check (
    professional_id = auth.uid()
    and public.is_approved_professional(auth.uid())
  );

drop policy if exists professional_services_update on public.professional_services;
create policy professional_services_update on public.professional_services
  for update to authenticated
  using (professional_id = auth.uid() or public.is_platform_admin())
  with check (professional_id = auth.uid() or public.is_platform_admin());

drop policy if exists professional_services_delete on public.professional_services;
create policy professional_services_delete on public.professional_services
  for delete to authenticated
  using (professional_id = auth.uid() or public.is_platform_admin());

-- Comissão: só admin, em tudo. Moderador não vê nem altera.
drop policy if exists professional_commission_settings_admin
  on public.professional_commission_settings;
create policy professional_commission_settings_admin
  on public.professional_commission_settings
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists professional_commission_overrides_admin
  on public.professional_commission_overrides;
create policy professional_commission_overrides_admin
  on public.professional_commission_overrides
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists professional_sale_commissions_admin
  on public.professional_sale_commissions;
create policy professional_sale_commissions_admin
  on public.professional_sale_commissions
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

grant select, insert, update, delete on public.professional_profiles to authenticated;
grant select, insert, update, delete on public.professional_services to authenticated;
grant select, insert, update, delete on public.professional_commission_settings to authenticated;
grant select, insert, update, delete on public.professional_commission_overrides to authenticated;
grant select, insert, update, delete on public.professional_sale_commissions to authenticated;

-- ------------------------------------------------------------
-- 5) Gatilhos: selo sincronizado, serviço protegido,
--    comissão acompanhando o Pix
-- ------------------------------------------------------------

create or replace function public.sync_professional_specialty()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  target_id uuid := coalesce(new.user_id, old.user_id);
  expected text;
begin
  select case when pp.status = 'approved' and pp.is_active
              then pp.specialty else null end
    into expected
    from public.professional_profiles pp
   where pp.user_id = target_id;
  update public.profiles
     set professional_specialty = expected
   where id = target_id
     and professional_specialty is distinct from expected;
  return coalesce(new, old);
end;
$$;

drop trigger if exists sync_professional_specialty_trigger
  on public.professional_profiles;
create trigger sync_professional_specialty_trigger
  after insert or update or delete on public.professional_profiles
  for each row execute function public.sync_professional_specialty();

revoke all on function public.sync_professional_specialty()
  from public, anon, authenticated;

create or replace function public.protect_professional_service()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null
       and not public.is_approved_professional(new.professional_id) then
      raise exception 'Serviço só aparece para profissional aprovado pelo dono da Movah.';
    end if;
    if (select count(*) from public.professional_services
         where professional_id = new.professional_id) >= 50 then
      raise exception 'Limite de 50 serviços por profissional. Apague um serviço antigo para cadastrar outro.';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.professional_id is distinct from old.professional_id then
      raise exception 'O serviço não pode mudar de profissional.';
    end if;
    -- Pausar/apagar o próprio serviço vale mesmo se a aprovação
    -- foi suspensa; editar preço/título pede aprovação ativa.
    if auth.uid() is not null
       and not public.is_platform_admin()
       and not public.is_approved_professional(old.professional_id)
       and (new.title is distinct from old.title
            or new.description is distinct from old.description
            or new.price_cents is distinct from old.price_cents
            or new.is_active is distinct from old.is_active and new.is_active) then
      raise exception 'Sua página de profissional não está aprovada e ativa no momento.';
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists protect_professional_service_trigger
  on public.professional_services;
create trigger protect_professional_service_trigger
  before insert or update on public.professional_services
  for each row execute function public.protect_professional_service();

revoke all on function public.protect_professional_service()
  from public, anon, authenticated;

-- Comissão acompanha o destino do Pix; profissional é avisado
-- da venda confirmada (e do reembolso, se acontecer).
create or replace function public.sync_professional_sale_commission()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.professional_service_id is null and new.professional_id is null then
    return new;
  end if;
  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'approved' then
    update public.professional_sale_commissions
       set status = 'confirmed', confirmed_at = now(), updated_at = now()
     where payment_id = new.id and status = 'pending';
    if new.professional_id is not null
       and new.professional_id is distinct from new.user_id then
      insert into public.notifications
        (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        new.professional_id, new.user_id, 'professional', 'payment', new.id,
        'Venda confirmada: "' || coalesce(new.professional_service_title, 'serviço')
          || '" (' || coalesce(new.request_code, '') || ', '
          || public.format_brl(new.amount_cents)
          || '). Combine a entrega com quem contratou.'
      );
    end if;
  elsif new.status = 'refunded' then
    update public.professional_sale_commissions
       set status = 'reversed', reversed_at = now(), updated_at = now()
     where payment_id = new.id and status in ('pending', 'confirmed');
    if new.professional_id is not null
       and new.professional_id is distinct from new.user_id then
      insert into public.notifications
        (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        new.professional_id, auth.uid(), 'professional', 'payment', new.id,
        'Reembolso registrado na venda "'
          || coalesce(new.professional_service_title, 'serviço')
          || '" (' || coalesce(new.request_code, '') || ').'
      );
    end if;
  elsif new.status in ('cancelled', 'expired', 'rejected') then
    update public.professional_sale_commissions
       set status = 'cancelled', updated_at = now()
     where payment_id = new.id and status = 'pending';
  end if;
  return new;
exception when others then
  -- Comissão/aviso nunca derruba a confirmação do Pix.
  return new;
end;
$$;

drop trigger if exists sync_professional_sale_commission_trigger
  on public.payments;
create trigger sync_professional_sale_commission_trigger
  after update of status on public.payments
  for each row execute function public.sync_professional_sale_commission();

revoke all on function public.sync_professional_sale_commission()
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- 6) Solicitar / editar a própria página de profissional
-- ------------------------------------------------------------

create or replace function public.request_professional_profile(
  p_specialty text,
  p_professional_bio text,
  p_photo_path text,
  p_registration_label text,
  p_service_mode text,
  p_location_text text,
  p_responsibility_accepted boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  existing public.professional_profiles;
  saved public.professional_profiles;
  clean_specialty text := btrim(coalesce(p_specialty, ''));
  clean_bio text := btrim(coalesce(p_professional_bio, ''));
  clean_photo text := nullif(btrim(coalesce(p_photo_path, '')), '');
  clean_registration text := nullif(btrim(coalesce(p_registration_label, '')), '');
  clean_mode text := coalesce(nullif(btrim(coalesce(p_service_mode, '')), ''), 'online');
  clean_location text := nullif(btrim(coalesce(p_location_text, '')), '');
  my_username text;
  becomes_pending boolean := false;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para solicitar.';
  end if;
  if not public.challenge_is_adult(auth.uid()) then
    raise exception 'Ser profissional na Movah é para maiores de 18 anos. Confirme sua idade na conta.';
  end if;
  if coalesce(p_responsibility_accepted, false) is not true then
    raise exception 'Confirme que as informações são verdadeiras e que você responde pelo serviço que oferece.';
  end if;
  if char_length(clean_specialty) < 2 or char_length(clean_specialty) > 80 then
    raise exception 'Informe sua especialidade (ex.: Personal trainer, Nutricionista).';
  end if;
  if char_length(clean_bio) < 20 or char_length(clean_bio) > 2000 then
    raise exception 'Conte um pouco do seu trabalho (pelo menos 20 caracteres), sem prometer resultado.';
  end if;
  if clean_mode not in ('online', 'presencial', 'ambos') then
    raise exception 'Escolha como você atende: online, presencial ou os dois.';
  end if;
  if clean_registration is not null and char_length(clean_registration) > 80 then
    raise exception 'O registro profissional está longo demais.';
  end if;
  if clean_location is not null and char_length(clean_location) > 120 then
    raise exception 'O local de atendimento está longo demais.';
  end if;
  if clean_photo is not null
     and (clean_photo not like auth.uid()::text || '/%'
          or clean_photo like '%..%') then
    raise exception 'Foto inválida. Envie a foto de novo.';
  end if;

  select * into existing from public.professional_profiles
   where user_id = auth.uid() for update;

  if found and existing.status = 'suspended' then
    raise exception 'Sua página de profissional foi suspensa pela Movah. Fale com a Movah para pedir revisão.';
  end if;

  if not found then
    insert into public.professional_profiles (
      user_id, specialty, professional_bio, photo_path,
      registration_label, service_mode, location_text, status
    ) values (
      auth.uid(), clean_specialty, clean_bio, clean_photo,
      clean_registration, clean_mode, clean_location, 'pending'
    )
    returning * into saved;
    becomes_pending := true;
  elsif existing.status = 'approved'
        and lower(btrim(existing.specialty)) = lower(clean_specialty) then
    -- Editar bio/foto/registro mantendo a especialidade aprovada
    -- não tira o selo do ar.
    update public.professional_profiles
       set professional_bio = clean_bio,
           photo_path = clean_photo,
           registration_label = clean_registration,
           service_mode = clean_mode,
           location_text = clean_location,
           updated_at = now()
     where user_id = auth.uid()
    returning * into saved;
  else
    -- Nova especialidade (ou nova solicitação depois de recusa)
    -- volta pra análise do dono: selo e serviços somem até aprovar.
    update public.professional_profiles
       set specialty = clean_specialty,
           professional_bio = clean_bio,
           photo_path = clean_photo,
           registration_label = clean_registration,
           service_mode = clean_mode,
           location_text = clean_location,
           status = 'pending',
           requested_at = now(),
           reviewed_by = null,
           reviewed_at = null,
           review_note = '',
           updated_at = now()
     where user_id = auth.uid()
    returning * into saved;
    becomes_pending := existing.status is distinct from 'pending';
  end if;

  if becomes_pending then
    select username into my_username from public.profiles where id = auth.uid();
    perform public.notify_admins(
      'admin_professional', 'professional_profile', auth.uid(), auth.uid(),
      'Nova solicitação de profissional: @' || coalesce(my_username, '')
        || ' (' || clean_specialty || '). Revise no Admin, em Profissionais.'
    );
  end if;

  return to_jsonb(saved);
end;
$$;

revoke all on function public.request_professional_profile(text, text, text, text, text, text, boolean)
  from public, anon;
grant execute on function public.request_professional_profile(text, text, text, text, text, text, boolean)
  to authenticated;

-- Pausar / voltar a mostrar a própria página aprovada.
create or replace function public.set_my_professional_active(p_is_active boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  saved public.professional_profiles;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta.';
  end if;
  update public.professional_profiles
     set is_active = coalesce(p_is_active, true), updated_at = now()
   where user_id = auth.uid()
  returning * into saved;
  if not found then
    raise exception 'Você ainda não tem página de profissional.';
  end if;
  return to_jsonb(saved);
end;
$$;

revoke all on function public.set_my_professional_active(boolean) from public, anon;
grant execute on function public.set_my_professional_active(boolean) to authenticated;

-- Desistir de ser profissional: apaga página e serviços.
-- Vendas já feitas ficam registradas (textos congelados).
create or replace function public.delete_my_professional_profile()
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta.';
  end if;
  delete from public.professional_services where professional_id = auth.uid();
  delete from public.professional_profiles where user_id = auth.uid();
  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_my_professional_profile() from public, anon;
grant execute on function public.delete_my_professional_profile() to authenticated;

-- ------------------------------------------------------------
-- 7) Dono revisa: aprova, recusa ou suspende (só admin)
-- ------------------------------------------------------------

create or replace function public.admin_review_professional(
  p_user_id uuid,
  p_decision text,
  p_note text,
  p_specialty text
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  target public.professional_profiles;
  saved public.professional_profiles;
  clean_note text := btrim(coalesce(p_note, ''));
  clean_specialty text := nullif(btrim(coalesce(p_specialty, '')), '');
  notice text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o dono/admin da Movah aprova profissionais.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém aprova a própria página de profissional. Outro admin precisa revisar.';
  end if;
  if p_decision not in ('approved', 'rejected', 'suspended') then
    raise exception 'Decisão inválida.';
  end if;
  if p_decision in ('rejected', 'suspended') and char_length(clean_note) < 3 then
    raise exception 'Escreva o motivo: a pessoa recebe esse texto na notificação.';
  end if;
  if char_length(clean_note) > 500 then
    raise exception 'O motivo está longo demais.';
  end if;
  if clean_specialty is not null
     and (char_length(clean_specialty) < 2 or char_length(clean_specialty) > 80) then
    raise exception 'Confira a especialidade.';
  end if;

  select * into target from public.professional_profiles
   where user_id = p_user_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.';
  end if;

  update public.professional_profiles
     set status = p_decision,
         specialty = coalesce(clean_specialty, specialty),
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         review_note = clean_note,
         updated_at = now()
   where user_id = p_user_id
  returning * into saved;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'review_professional', 'professional_profile', p_user_id,
    jsonb_build_object(
      'decision', p_decision,
      'specialty', saved.specialty,
      'previous_status', target.status,
      'note', clean_note
    )
  );

  notice := case p_decision
    when 'approved' then
      'Você foi aprovado como profissional na Movah (' || saved.specialty
        || ')! Seu selo já aparece no perfil. Cadastre seus serviços na aba Profissional do seu perfil.'
    when 'rejected' then
      'Sua solicitação de profissional não foi aprovada agora. Motivo: '
        || clean_note || ' Você pode ajustar e solicitar de novo.'
    else
      'Sua página de profissional foi suspensa pela Movah. Motivo: ' || clean_note
  end;

  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  values (p_user_id, auth.uid(), 'professional', 'professional_profile', p_user_id, notice);

  return to_jsonb(saved);
end;
$$;

revoke all on function public.admin_review_professional(uuid, text, text, text)
  from public, anon;
grant execute on function public.admin_review_professional(uuid, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 8) Comissão: configurar (só admin) e listar pro Admin
-- ------------------------------------------------------------

create or replace function public.admin_set_professional_commission(
  p_commission_type text,
  p_commission_percent numeric,
  p_commission_fixed_cents integer
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  saved public.professional_commission_settings;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o dono/admin da Movah configura a comissão.';
  end if;
  if p_commission_type not in ('percent', 'fixed') then
    raise exception 'Escolha comissão em porcentagem ou valor fixo.';
  end if;
  if coalesce(p_commission_percent, 0) < 0 or coalesce(p_commission_percent, 0) > 100 then
    raise exception 'A porcentagem precisa ficar entre 0 e 100.';
  end if;
  if coalesce(p_commission_fixed_cents, 0) < 0 then
    raise exception 'O valor fixo não pode ser negativo.';
  end if;
  update public.professional_commission_settings
     set commission_type = p_commission_type,
         commission_percent = coalesce(p_commission_percent, 0),
         commission_fixed_cents = coalesce(p_commission_fixed_cents, 0),
         updated_by = auth.uid(),
         updated_at = now()
   where id = '00000000-0000-4000-8000-000000000002'::uuid
  returning * into saved;
  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'set_professional_commission', 'professional_commission', saved.id,
    jsonb_build_object(
      'commission_type', saved.commission_type,
      'commission_percent', saved.commission_percent,
      'commission_fixed_cents', saved.commission_fixed_cents
    )
  );
  return to_jsonb(saved);
end;
$$;

revoke all on function public.admin_set_professional_commission(text, numeric, integer)
  from public, anon;
grant execute on function public.admin_set_professional_commission(text, numeric, integer)
  to authenticated;

-- Comissão própria de um profissional; p_clear volta pra geral.
create or replace function public.admin_set_professional_commission_override(
  p_user_id uuid,
  p_commission_type text,
  p_commission_percent numeric,
  p_commission_fixed_cents integer,
  p_clear boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  saved public.professional_commission_overrides;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o dono/admin da Movah configura a comissão.';
  end if;
  if coalesce(p_clear, false) then
    delete from public.professional_commission_overrides where user_id = p_user_id;
    return jsonb_build_object('user_id', p_user_id, 'cleared', true);
  end if;
  if p_commission_type not in ('percent', 'fixed') then
    raise exception 'Escolha comissão em porcentagem ou valor fixo.';
  end if;
  if coalesce(p_commission_percent, 0) < 0 or coalesce(p_commission_percent, 0) > 100 then
    raise exception 'A porcentagem precisa ficar entre 0 e 100.';
  end if;
  if coalesce(p_commission_fixed_cents, 0) < 0 then
    raise exception 'O valor fixo não pode ser negativo.';
  end if;
  insert into public.professional_commission_overrides (
    user_id, commission_type, commission_percent,
    commission_fixed_cents, updated_by
  ) values (
    p_user_id, p_commission_type, coalesce(p_commission_percent, 0),
    coalesce(p_commission_fixed_cents, 0), auth.uid()
  )
  on conflict (user_id) do update
    set commission_type = excluded.commission_type,
        commission_percent = excluded.commission_percent,
        commission_fixed_cents = excluded.commission_fixed_cents,
        updated_by = auth.uid(),
        updated_at = now()
  returning * into saved;
  return to_jsonb(saved);
end;
$$;

revoke all on function public.admin_set_professional_commission_override(uuid, text, numeric, integer, boolean)
  from public, anon;
grant execute on function public.admin_set_professional_commission_override(uuid, text, numeric, integer, boolean)
  to authenticated;

-- Tudo que a tela Profissionais do Admin precisa, numa leitura.
create or replace function public.admin_list_professionals()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o dono/admin da Movah vê esta área.';
  end if;
  select jsonb_build_object(
    'settings', (
      select to_jsonb(s) from public.professional_commission_settings s
       where s.id = '00000000-0000-4000-8000-000000000002'::uuid
    ),
    'professionals', coalesce((
      select jsonb_agg(row_data order by status_order, requested_at desc)
      from (
        select
          jsonb_build_object(
            'user_id', pp.user_id,
            'username', p.username,
            'display_name', p.display_name,
            'avatar_path', p.avatar_path,
            'avatar_external_url', p.avatar_external_url,
            'is_private', p.is_private,
            'is_suspended', p.is_suspended,
            'specialty', pp.specialty,
            'professional_bio', pp.professional_bio,
            'photo_path', pp.photo_path,
            'registration_label', pp.registration_label,
            'service_mode', pp.service_mode,
            'location_text', pp.location_text,
            'status', pp.status,
            'is_active', pp.is_active,
            'requested_at', pp.requested_at,
            'reviewed_by', pp.reviewed_by,
            'reviewed_by_username', reviewer.username,
            'reviewed_at', pp.reviewed_at,
            'review_note', pp.review_note,
            'services', coalesce((
              select jsonb_agg(to_jsonb(svc) order by svc.position, svc.created_at)
                from public.professional_services svc
               where svc.professional_id = pp.user_id
            ), '[]'::jsonb),
            'commission_override', (
              select to_jsonb(o) from public.professional_commission_overrides o
               where o.user_id = pp.user_id
            ),
            'sales_confirmed_count', (
              select count(*) from public.professional_sale_commissions c
               where c.professional_id = pp.user_id and c.status = 'confirmed'
            ),
            'sales_revenue_cents', (
              select coalesce(sum(c.amount_cents), 0)
                from public.professional_sale_commissions c
               where c.professional_id = pp.user_id and c.status = 'confirmed'
            ),
            'commission_confirmed_cents', (
              select coalesce(sum(c.commission_cents), 0)
                from public.professional_sale_commissions c
               where c.professional_id = pp.user_id and c.status = 'confirmed'
            ),
            'sales_pending_count', (
              select count(*) from public.professional_sale_commissions c
               where c.professional_id = pp.user_id and c.status = 'pending'
            )
          ) as row_data,
          case pp.status when 'pending' then 0 when 'approved' then 1
               when 'suspended' then 2 else 3 end as status_order,
          pp.requested_at
        from public.professional_profiles pp
        join public.profiles p on p.id = pp.user_id
        left join public.profiles reviewer on reviewer.id = pp.reviewed_by
      ) rows
    ), '[]'::jsonb),
    'commissions', coalesce((
      select jsonb_agg(row_data order by created_at desc)
      from (
        select
          jsonb_build_object(
            'id', c.id,
            'payment_id', c.payment_id,
            'request_code', pay.request_code,
            'buyer_username', buyer.username,
            'professional_id', c.professional_id,
            'professional_username', c.professional_username,
            'service_title', c.service_title,
            'amount_cents', c.amount_cents,
            'commission_type', c.commission_type,
            'commission_percent', c.commission_percent,
            'commission_fixed_cents', c.commission_fixed_cents,
            'commission_cents', c.commission_cents,
            'status', c.status,
            'confirmed_at', c.confirmed_at,
            'created_at', c.created_at
          ) as row_data,
          c.created_at
        from public.professional_sale_commissions c
        join public.payments pay on pay.id = c.payment_id
        left join public.profiles buyer on buyer.id = pay.user_id
        order by c.created_at desc
        limit 300
      ) commission_rows
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.admin_list_professionals() from public, anon;
grant execute on function public.admin_list_professionals() to authenticated;

-- ------------------------------------------------------------
-- 9) Contratar serviço: mesmo Pix manual de programa/desafio
-- ------------------------------------------------------------

create or replace function public.create_professional_service_whatsapp_request(
  target_service_id uuid
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  settings public.platform_settings;
  service_row public.professional_services;
  professional_row public.professional_profiles;
  professional_profile public.profiles;
  existing_payment public.payments;
  created_payment public.payments;
  request_code text;
  expires_at timestamptz := now() + interval '48 hours';
  commission_row record;
  commission_cents integer;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para contratar.';
  end if;

  settings := public.require_sales_settings();
  perform public.expire_manual_pix_requests();
  perform pg_advisory_xact_lock(hashtext('movah-pending-' || auth.uid()::text));
  perform pg_advisory_xact_lock(hashtext('movah-service-' || target_service_id::text));

  select * into service_row from public.professional_services
   where id = target_service_id for share;
  if not found or not service_row.is_active then
    raise exception 'Este serviço não está disponível para contratação.';
  end if;
  if service_row.professional_id = auth.uid() then
    raise exception 'Você não contrata o próprio serviço.';
  end if;

  select * into professional_row from public.professional_profiles
   where user_id = service_row.professional_id;
  if not found or professional_row.status <> 'approved'
     or not professional_row.is_active then
    raise exception 'Este profissional não está aprovado e ativo no momento.';
  end if;
  if not public.can_view_professional_page(service_row.professional_id) then
    raise exception 'Este perfil não está visível para você.';
  end if;

  select * into professional_profile from public.profiles
   where id = service_row.professional_id;
  if professional_profile.is_suspended then
    raise exception 'Este profissional não está disponível no momento.';
  end if;

  select * into existing_payment from public.payments
   where user_id = auth.uid()
     and professional_service_id = service_row.id
     and provider = 'manual_whatsapp'
     and status = 'pending'
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object(
      'payment', (to_jsonb(existing_payment) - 'raw_event'),
      'service_title', existing_payment.professional_service_title,
      'professional_username', existing_payment.professional_username,
      'professional_display_name', professional_profile.display_name,
      'specialty', professional_row.specialty,
      'settings', (to_jsonb(settings) - 'updated_by'),
      'reused', true
    );
  end if;

  perform public.assert_pending_request_limit(auth.uid());
  request_code := public.generate_purchase_request_code('MOV-S');

  begin
    insert into public.payments (
      user_id, professional_id, professional_service_id,
      professional_service_title, professional_username,
      provider, provider_payment_id, payment_method,
      pix_expires_at, status, amount_cents, currency, request_code,
      purchase_channel, raw_event
    ) values (
      auth.uid(), service_row.professional_id, service_row.id,
      service_row.title, professional_profile.username,
      'manual_whatsapp', request_code, 'pix',
      expires_at, 'pending', service_row.price_cents, service_row.currency,
      request_code, 'manual_whatsapp',
      jsonb_build_object(
        'channel', 'whatsapp',
        'service_title', service_row.title,
        'professional_username', professional_profile.username,
        'specialty', professional_row.specialty
      )
    )
    returning * into created_payment;
  exception when unique_violation then
    select * into existing_payment from public.payments
     where user_id = auth.uid()
       and professional_service_id = service_row.id
       and provider = 'manual_whatsapp'
       and status = 'pending'
     order by created_at desc limit 1;
    if found then
      return jsonb_build_object(
        'payment', (to_jsonb(existing_payment) - 'raw_event'),
        'service_title', existing_payment.professional_service_title,
        'professional_username', existing_payment.professional_username,
        'professional_display_name', professional_profile.display_name,
        'specialty', professional_row.specialty,
        'settings', (to_jsonb(settings) - 'updated_by'),
        'reused', true
      );
    end if;
    raise;
  end;

  -- Comissão congelada agora: mudar a configuração depois não
  -- muda solicitação já criada. Valor próprio do profissional
  -- vence o geral.
  select
    coalesce(o.commission_type, s.commission_type) as commission_type,
    coalesce(o.commission_percent, s.commission_percent) as commission_percent,
    coalesce(o.commission_fixed_cents, s.commission_fixed_cents)
      as commission_fixed_cents
  into commission_row
  from public.professional_commission_settings s
  left join public.professional_commission_overrides o
    on o.user_id = service_row.professional_id
  where s.id = '00000000-0000-4000-8000-000000000002'::uuid;

  commission_cents := case
    when commission_row.commission_type = 'fixed'
      then least(created_payment.amount_cents,
                 coalesce(commission_row.commission_fixed_cents, 0))
    else round(created_payment.amount_cents
               * coalesce(commission_row.commission_percent, 0) / 100)::integer
  end;

  insert into public.professional_sale_commissions (
    payment_id, professional_id, professional_username, service_title,
    amount_cents, commission_type, commission_percent,
    commission_fixed_cents, commission_cents, status
  ) values (
    created_payment.id, service_row.professional_id,
    professional_profile.username, service_row.title,
    created_payment.amount_cents,
    coalesce(commission_row.commission_type, 'percent'),
    coalesce(commission_row.commission_percent, 0),
    coalesce(commission_row.commission_fixed_cents, 0),
    commission_cents, 'pending'
  )
  on conflict (payment_id) do nothing;

  return jsonb_build_object(
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'service_title', service_row.title,
    'professional_username', professional_profile.username,
    'professional_display_name', professional_profile.display_name,
    'specialty', professional_row.specialty,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

revoke all on function public.create_professional_service_whatsapp_request(uuid)
  from public, anon;
grant execute on function public.create_professional_service_whatsapp_request(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 10) Contador do Admin ganha solicitações de profissional
-- ------------------------------------------------------------

drop function if exists public.admin_pending_counts();
create function public.admin_pending_counts()
returns table (pending_pix bigint, open_reports bigint, pending_professionals bigint)
language plpgsql stable security definer set search_path = public as $$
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
    ),
    case when v_role = 'admin' then (
      select count(*)::bigint
      from public.professional_profiles pp
      where pp.status = 'pending'
    ) else 0::bigint end;
end;
$$;

revoke all on function public.admin_pending_counts() from public;
revoke all on function public.admin_pending_counts() from anon;
grant execute on function public.admin_pending_counts() to authenticated;

-- ------------------------------------------------------------
-- 11) Pix confirmado/reembolsado/expirado de serviço fala
--     "serviço contratado", não "pedido da loja". Mesmas
--     funções de antes, só com o ramo do profissional.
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
             when payment.program_id is not null then 'program'
             when payment.professional_service_id is not null then 'professional'
             else 'order' end,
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
           when payment.program_id is not null then 'program'
           when payment.professional_service_id is not null then 'professional'
           else 'order' end,
      'payment',
      payment.id,
      case
        when payment.challenge_id is not null then
          'Pix confirmado! Você entrou no desafio ' ||
          coalesce(challenge_title, 'da Movah') || '. Código ' || payment.request_code || '.'
        when payment.program_id is not null then
          'Pix confirmado! Seu acesso ao programa ' ||
          coalesce(program_title, 'da Movah') || ' foi liberado. Código ' || payment.request_code || '.'
        when payment.professional_service_id is not null then
          'Pix confirmado! Você contratou "' ||
          coalesce(payment.professional_service_title, 'serviço') || '" de @' ||
          coalesce(payment.professional_username, 'profissional') ||
          '. Código ' || payment.request_code ||
          '. Combine a entrega com o profissional.'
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
      'professional_id', payment.professional_id,
      'professional_service_id', payment.professional_service_id,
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

CREATE OR REPLACE FUNCTION public.admin_refund_manual_pix(target_payment_id uuid, refund_reason_input text, restock_input boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
           when payment.program_id is not null then 'program'
           when payment.professional_service_id is not null then 'professional'
           else 'order' end,
      'payment', payment.id,
      'Reembolso registrado pela Movah: ' || public.format_brl(payment.amount_cents)
        || ' da solicitação ' || coalesce(payment.request_code, '')
        || '. Motivo: ' || clean_reason
        || case when payment.challenge_id is not null
             then ' Sua participação no desafio foi encerrada.'
             when payment.program_id is not null
             then ' O acesso ao programa foi encerrado.'
           when payment.professional_service_id is not null
             then ' A contratação do serviço foi encerrada.'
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
      'professional_id', payment.professional_id,
      'professional_service_id', payment.professional_service_id,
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
$function$;

CREATE OR REPLACE FUNCTION public.expire_manual_pix_requests()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      and buyer_paid_reported_at is null
      and pix_expires_at is not null
      and pix_expires_at <= now()
    returning id, user_id, order_id, program_id, challenge_id, professional_service_id, request_code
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
      and not exists (
        select 1 from public.payments p
        where p.order_id = o.id
          and p.status = 'pending'
          and p.buyer_paid_reported_at is not null
      )
    returning o.id
  ),
  notified as (
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    select
      ep.user_id,
      null,
      case when ep.challenge_id is not null then 'challenge'
           when ep.program_id is not null then 'program'
           when ep.professional_service_id is not null then 'professional'
           else 'order' end,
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
$function$;

notify pgrst, 'reload schema';

-- ============================================================================
-- INÍCIO: 20261269000000_movah_game.sql
-- ============================================================================

-- ============================================================
-- Movah — Movah Game: missões diárias, pontos e níveis (2026-12-23)
-- Missões saudáveis prontas + missões que só o dono (admin)
-- cadastra no Admin. A pessoa aceita a missão do dia e prova
-- que fez com foto, texto ou os dois. A prova é privada por
-- padrão; mostrar no feed/perfil é escolha da pessoa. Depois
-- de 30 dias a foto/texto da prova somem pra gastar pouco
-- banco — os pontos ficam pra sempre e sobem o nível.
-- Pontos são calculados pelo banco a partir da missão: a
-- pessoa não edita ponto, data nem missão de ninguém, cada
-- missão vale uma vez por dia e prova privada não tem bypass
-- de admin/moderador. Moderador não cadastra missão (é área
-- do dono). Nenhum dado de saúde entra aqui: é só "fiz a
-- missão", sem peso, medida ou promessa de resultado.
-- O "hoje" é o dia no fuso de São Paulo, igual no aplicativo.
-- ============================================================

-- ------------------------------------------------------------
-- Quem pode ver o nível/provas públicas de alguém: a própria
-- pessoa ou quem já pode ver o perfil dela (público ou
-- seguidor aceito). Bloqueado nunca vê, suspenso some e não
-- há bypass de admin/moderador.
-- ------------------------------------------------------------
create or replace function public.can_view_game_profile(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and (
          target.id = auth.uid()
          or (
            target.is_suspended = false
            and not public.is_blocked_between(auth.uid(), target.id)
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

revoke all on function public.can_view_game_profile(uuid) from public;
grant execute on function public.can_view_game_profile(uuid) to authenticated;

-- ------------------------------------------------------------
-- Missões: prontas da Movah + cadastradas pelo dono no Admin.
-- ------------------------------------------------------------
create table if not exists public.game_missions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 80),
  description text not null default '' check (char_length(description) <= 200),
  points int not null default 10 check (points between 1 and 1000),
  icon text not null default 'trophy' check (char_length(icon) between 1 and 30),
  is_active boolean not null default true,
  is_preset boolean not null default false,
  sort_order int not null default 100,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists game_missions_preset_title_idx
  on public.game_missions (lower(title)) where is_preset;
create index if not exists game_missions_active_idx
  on public.game_missions (is_active, sort_order, created_at);

alter table public.game_missions enable row level security;

-- Todo mundo vê as missões ativas; inativa só o dono (no Admin).
drop policy if exists game_missions_select on public.game_missions;
create policy game_missions_select on public.game_missions
  for select to authenticated
  using (is_active or public.is_platform_admin());

-- Cadastrar/editar/apagar missão é só do dono (admin).
-- Moderador não tem essa área, igual ao comercial.
drop policy if exists game_missions_insert on public.game_missions;
create policy game_missions_insert on public.game_missions
  for insert to authenticated
  with check (public.is_platform_admin());

drop policy if exists game_missions_update on public.game_missions;
create policy game_missions_update on public.game_missions
  for update to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists game_missions_delete on public.game_missions;
create policy game_missions_delete on public.game_missions
  for delete to authenticated
  using (public.is_platform_admin());

grant select, insert, update, delete on public.game_missions to authenticated;

-- Missões prontas: linguagem simples, sem promessa de
-- resultado de saúde e sem pedir dado sensível. O dono pode
-- editar, desativar ou apagar qualquer uma no Admin depois.
insert into public.game_missions (title, description, points, icon, is_preset, sort_order) values
  ('Beber 2 litros de água', 'Ao longo do dia, no seu ritmo. Vale garrafinha do lado.', 20, 'droplet', true, 10),
  ('Caminhar ou correr 3 km', 'Na rua, na esteira ou no parque. No seu ritmo.', 30, 'activity', true, 20),
  ('Treinar hoje', 'Musculação, aula, esporte ou treino em casa: vale o que você fez.', 30, 'dumbbell', true, 30),
  ('Dormir cedo', 'Tente deitar mais cedo hoje e descansar bem.', 15, 'moon', true, 40),
  ('Comer uma fruta', 'Qualquer fruta, do jeito que você gosta.', 10, 'apple', true, 50),
  ('Alongar por 10 minutos', 'Pescoço, costas, pernas... sem forçar, só soltar o corpo.', 15, 'timer', true, 60),
  ('Levantar e se mexer', 'Ficou muito tempo sentado? Levanta, anda um pouco e volta.', 10, 'flame', true, 70),
  ('Tomar um ar lá fora', 'Uns 15 minutos ao ar livre, caminhando ou só respirando.', 10, 'globe', true, 80),
  ('Respirar fundo por 5 minutos', 'Para, respira devagar e relaxa um pouco.', 10, 'heart', true, 90),
  ('Dançar uma música', 'Coloca aquela música e dança do seu jeito.', 10, 'music', true, 100),
  ('Incentivar alguém', 'Manda uma mensagem de incentivo pra um amigo hoje.', 10, 'users', true, 110),
  ('Pausa do celular', 'Fica 30 minutos longe do celular e aproveita o momento.', 10, 'eyeOff', true, 120),
  ('Trocar o refrigerante por água', 'Hoje, na refeição, vai de água.', 15, 'droplet', true, 130),
  ('Deixar o treino de amanhã pronto', 'Roupa e mochila separadas: amanhã fica mais fácil.', 10, 'checkCircle', true, 140)
on conflict (lower(title)) where is_preset do nothing;

-- ------------------------------------------------------------
-- Aceites e provas: uma linha por pessoa, missão e dia.
-- Aceitar cria a linha; provar completa e o banco congela os
-- pontos da missão naquele momento. Apagar a missão depois
-- não apaga ponto de ninguém (título e pontos ficam na linha).
-- ------------------------------------------------------------
create table if not exists public.game_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission_id uuid references public.game_missions(id) on delete set null,
  mission_title text not null default '',
  points_awarded int not null default 0 check (points_awarded >= 0),
  status text not null default 'accepted' check (status in ('accepted', 'completed')),
  completion_date date not null default public.movah_today(),
  proof_text text check (proof_text is null or char_length(proof_text) <= 500),
  proof_photo_path text,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  accepted_at timestamptz not null default now(),
  completed_at timestamptz,
  proof_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Missão diária: uma vez por dia por missão.
create unique index if not exists game_completions_once_a_day_idx
  on public.game_completions (user_id, mission_id, completion_date)
  where mission_id is not null;
create index if not exists game_completions_user_idx
  on public.game_completions (user_id, status, completion_date desc);
create index if not exists game_completions_public_idx
  on public.game_completions (visibility, status, completed_at desc);

alter table public.game_completions enable row level security;

-- Prova privada é só da pessoa — sem bypass de admin nem de
-- moderador. Pública aparece pra quem pode ver o perfil dela.
drop policy if exists game_completions_select on public.game_completions;
create policy game_completions_select on public.game_completions
  for select to authenticated
  using (
    user_id = auth.uid()
    or (
      status = 'completed'
      and visibility = 'public'
      and public.can_view_game_profile(user_id)
    )
  );

-- Aceitar: só a própria missão, só a de hoje, conta ativa.
drop policy if exists game_completions_insert on public.game_completions;
create policy game_completions_insert on public.game_completions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and completion_date = public.movah_today()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
    and exists (
      select 1 from public.game_missions m
      where m.id = mission_id and m.is_active
    )
  );

-- Provar/editar a prova: só a própria linha.
drop policy if exists game_completions_update on public.game_completions;
create policy game_completions_update on public.game_completions
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Desistir só antes de provar: missão feita e ponto ganho
-- ficam registrados (a prova pode voltar a ser privada).
drop policy if exists game_completions_delete on public.game_completions;
create policy game_completions_delete on public.game_completions
  for delete to authenticated
  using (user_id = auth.uid() and status = 'accepted');

grant select, insert, update, delete on public.game_completions to authenticated;

-- O banco manda nos pontos, na data e no prazo da prova:
-- nada disso é editável pela pessoa.
create or replace function public.protect_game_completion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  mission public.game_missions%rowtype;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and new.user_id <> auth.uid() then
      raise exception 'Você só aceita missão pra você.';
    end if;
    select * into mission from public.game_missions where id = new.mission_id;
    if not found or (auth.uid() is not null and not mission.is_active) then
      raise exception 'Essa missão não está disponível hoje.';
    end if;
    new.mission_title := mission.title;
    new.status := 'accepted';
    new.points_awarded := 0;
    new.proof_text := null;
    new.proof_photo_path := null;
    new.visibility := 'private';
    new.completed_at := null;
    new.proof_expires_at := null;
    if auth.uid() is not null then
      new.completion_date := public.movah_today();
    end if;
    new.accepted_at := now();
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  -- Apagar a missão no Admin desliga o vínculo (on delete set
  -- null) sem apagar ponto de ninguém: essa atualização vem do
  -- próprio banco (profundidade > 1), nunca da pessoa — se a
  -- pessoa tentasse desligar na mão pra repetir a missão no
  -- mesmo dia, o mission_id volta ao valor antigo abaixo.
  if pg_trigger_depth() > 1
     and old.mission_id is not null and new.mission_id is null
     and new.user_id = old.user_id and new.status = old.status
     and new.points_awarded = old.points_awarded then
    return new;
  end if;
  if auth.uid() is not null and old.user_id <> auth.uid() then
    raise exception 'Você só mexe na sua própria missão.';
  end if;
  new.user_id := old.user_id;
  new.mission_id := old.mission_id;
  new.mission_title := old.mission_title;
  new.completion_date := old.completion_date;
  new.accepted_at := old.accepted_at;
  new.created_at := old.created_at;
  new.updated_at := now();

  if old.status = 'completed' and new.status <> 'completed' then
    raise exception 'Missão já feita não volta atrás. A prova pode voltar a ser privada.';
  end if;

  if old.status = 'accepted' and new.status = 'completed' then
    if auth.uid() is not null and old.completion_date <> public.movah_today() then
      raise exception 'Essa missão era de outro dia. Aceita a de hoje pra valer.';
    end if;
    if coalesce(trim(new.proof_text), '') = '' and new.proof_photo_path is null then
      raise exception 'Conta como foi ou manda uma foto pra provar a missão.';
    end if;
    select * into mission from public.game_missions where id = old.mission_id;
    if not found then
      raise exception 'Essa missão não existe mais. Aceita outra de hoje.';
    end if;
    -- Pontos vêm da missão, nunca do que a pessoa mandar.
    new.points_awarded := mission.points;
    new.mission_title := mission.title;
    new.completed_at := now();
    -- Foto/texto da prova somem em 30 dias; os pontos ficam.
    new.proof_expires_at := now() + interval '30 days';
  elsif old.status = 'completed' then
    new.points_awarded := old.points_awarded;
    new.completed_at := old.completed_at;
    new.proof_expires_at := old.proof_expires_at;
    -- Depois dos 30 dias só pode apagar a prova (limpeza), nunca
    -- trocar por outra: ponto fica, foto/texto não voltam.
    if old.proof_expires_at is not null and old.proof_expires_at <= now()
       and (new.proof_text is not null or new.proof_photo_path is not null)
       and (new.proof_text is distinct from old.proof_text
            or new.proof_photo_path is distinct from old.proof_photo_path) then
      raise exception 'Essa prova já passou dos 30 dias e saiu do banco. Os pontos continuam seus.';
    end if;
  else
    -- Ainda só aceita: sem prova e sem ponto até completar.
    new.points_awarded := 0;
    new.proof_text := null;
    new.proof_photo_path := null;
    new.visibility := 'private';
    new.completed_at := null;
    new.proof_expires_at := null;
  end if;

  if new.proof_photo_path is not null
     and new.proof_photo_path not like (old.user_id::text || '/%') then
    raise exception 'A foto da prova precisa ser da sua pasta.';
  end if;
  if new.proof_text is not null then
    new.proof_text := nullif(trim(new.proof_text), '');
  end if;
  return new;
end;
$$;

drop trigger if exists protect_game_completion_trigger on public.game_completions;
create trigger protect_game_completion_trigger
  before insert or update on public.game_completions
  for each row execute function public.protect_game_completion();

-- ------------------------------------------------------------
-- Foto da prova: bucket privado próprio, na pasta da pessoa.
-- Leitura segue a prova: privada só o dono lê (sem bypass de
-- admin/moderador); pública, quem pode ver o perfil. A
-- miniatura leve (.w360/.w720/.w1080.webp) vale a mesma regra
-- da foto original, igual ao resto da Movah.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('game-media','game-media',false,10485760,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.game_storage_can_read(object_name text)
returns boolean language plpgsql stable security definer set search_path = public, storage as $$
declare
  base_name text := regexp_replace(object_name, '\.w(360|720|1080)\.webp$', '');
begin
  if auth.uid() is null then return false; end if;
  return exists (
    select 1 from public.game_completions c
    where c.proof_photo_path = base_name
      and (
        c.user_id = auth.uid()
        or (
          c.status = 'completed'
          and c.visibility = 'public'
          and (c.proof_expires_at is null or c.proof_expires_at > now())
          and public.can_view_game_profile(c.user_id)
        )
      )
  );
end;
$$;

create or replace function public.game_storage_can_write(object_name text)
returns boolean language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
begin
  return auth.uid() is not null
    and public.current_user_active()
    and public.safe_uuid(parts[1]) = auth.uid();
end;
$$;

revoke all on function public.game_storage_can_read(text) from public;
grant execute on function public.game_storage_can_read(text) to authenticated;
revoke all on function public.game_storage_can_write(text) from public;
grant execute on function public.game_storage_can_write(text) to authenticated;

drop policy if exists movah_game_media_select on storage.objects;
create policy movah_game_media_select on storage.objects
  for select to authenticated
  using (bucket_id = 'game-media' and public.game_storage_can_read(name));
drop policy if exists movah_game_media_insert on storage.objects;
create policy movah_game_media_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'game-media' and public.game_storage_can_write(name));
drop policy if exists movah_game_media_update on storage.objects;
create policy movah_game_media_update on storage.objects
  for update to authenticated
  using (bucket_id = 'game-media' and public.game_storage_can_write(name))
  with check (bucket_id = 'game-media' and public.game_storage_can_write(name));
drop policy if exists movah_game_media_delete on storage.objects;
create policy movah_game_media_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'game-media' and public.game_storage_can_write(name));

-- ------------------------------------------------------------
-- Pontos e nível: soma das missões feitas. O nível/nome/selo
-- é calculado no aplicativo a partir dos pontos (tabela única
-- em lib/game.ts); o banco entrega só os pontos verdadeiros.
-- ------------------------------------------------------------
create or replace function public.game_profile_summary(target_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when not public.can_view_game_profile(target_id) then null
    else jsonb_build_object(
      'total_points', coalesce((
        select sum(c.points_awarded)::int from public.game_completions c
        where c.user_id = target_id and c.status = 'completed'
      ), 0),
      'missions_done', (
        select count(*)::int from public.game_completions c
        where c.user_id = target_id and c.status = 'completed'
      ),
      'today_done', (
        select count(*)::int from public.game_completions c
        where c.user_id = target_id and c.status = 'completed'
          and c.completion_date = public.movah_today()
      ),
      'today_points', coalesce((
        select sum(c.points_awarded)::int from public.game_completions c
        where c.user_id = target_id and c.status = 'completed'
          and c.completion_date = public.movah_today()
      ), 0)
    )
  end;
$$;

revoke all on function public.game_profile_summary(uuid) from public;
grant execute on function public.game_profile_summary(uuid) to authenticated;

-- Selos de nível pros avatares: pontos de quem já pontuou e
-- pode ser visto por quem está olhando. Uma chamada pra tela
-- toda, sem baixar prova de ninguém.
create or replace function public.game_badges()
returns table (user_id uuid, total_points int)
language sql stable security definer set search_path = public as $$
  select c.user_id, sum(c.points_awarded)::int as total_points
  from public.game_completions c
  where c.status = 'completed'
    and public.can_view_game_profile(c.user_id)
  group by c.user_id
  having sum(c.points_awarded) > 0
  limit 1000;
$$;

revoke all on function public.game_badges() from public;
grant execute on function public.game_badges() to authenticated;

-- Ranking entre amigos: eu + quem eu sigo + quem me segue
-- (aceitos), respeitando perfil privado (privado só aparece
-- pra seguidor aceito), bloqueado fora e suspenso fora.
create or replace function public.game_ranking()
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_path text,
  total_points int,
  missions_done int,
  is_me boolean
)
language sql stable security definer set search_path = public as $$
  with friends as (
    select auth.uid() as id
    union
    select f.following_id from public.follows f
    where f.follower_id = auth.uid() and f.status = 'accepted'
    union
    select f.follower_id from public.follows f
    where f.following_id = auth.uid() and f.status = 'accepted'
  )
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_path,
    coalesce(sum(c.points_awarded), 0)::int,
    count(c.id)::int,
    p.id = auth.uid()
  from friends fr
  join public.profiles p on p.id = fr.id
  left join public.game_completions c
    on c.user_id = p.id and c.status = 'completed'
  where auth.uid() is not null
    and public.can_view_game_profile(p.id)
  group by p.id, p.username, p.display_name, p.avatar_path
  order by coalesce(sum(c.points_awarded), 0) desc, count(c.id) desc, p.username
  limit 200;
$$;

revoke all on function public.game_ranking() from public;
grant execute on function public.game_ranking() to authenticated;

-- Provas públicas recentes de quem eu sigo, pro feed:
-- só o que a pessoa escolheu mostrar, dentro dos 30 dias.
create or replace function public.game_friends_proofs(max_rows int default 12)
returns table (
  id uuid,
  user_id uuid,
  username text,
  display_name text,
  avatar_path text,
  mission_title text,
  points_awarded int,
  proof_text text,
  proof_photo_path text,
  completed_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select
    c.id, c.user_id, p.username, p.display_name, p.avatar_path,
    c.mission_title, c.points_awarded, c.proof_text,
    c.proof_photo_path, c.completed_at
  from public.game_completions c
  join public.profiles p on p.id = c.user_id
  where auth.uid() is not null
    and c.status = 'completed'
    and c.visibility = 'public'
    and (c.proof_expires_at is null or c.proof_expires_at > now())
    and exists (
      select 1 from public.follows f
      where f.follower_id = auth.uid()
        and f.following_id = c.user_id
        and f.status = 'accepted'
    )
    and public.can_view_game_profile(c.user_id)
  order by c.completed_at desc
  limit greatest(1, least(coalesce(max_rows, 12), 30));
$$;

revoke all on function public.game_friends_proofs(int) from public;
grant execute on function public.game_friends_proofs(int) to authenticated;

-- Limpeza dos 30 dias: apaga foto/texto das minhas provas
-- vencidas e devolve os caminhos pra o aplicativo apagar os
-- arquivos. Pontos e registro da missão ficam.
create or replace function public.game_cleanup_my_expired_proofs()
returns table (photo_path text)
language plpgsql security definer set search_path = public as $$
declare
  old_paths text[];
begin
  if auth.uid() is null then return; end if;
  -- Guarda os caminhos antes de limpar: depois do update eles
  -- já são null e o aplicativo não saberia que arquivo apagar.
  select array_agg(c.proof_photo_path) into old_paths
  from public.game_completions c
  where c.user_id = auth.uid()
    and c.status = 'completed'
    and c.proof_expires_at is not null
    and c.proof_expires_at <= now()
    and c.proof_photo_path is not null;
  update public.game_completions c
  set proof_text = null, proof_photo_path = null, updated_at = now()
  where c.user_id = auth.uid()
    and c.status = 'completed'
    and c.proof_expires_at is not null
    and c.proof_expires_at <= now()
    and (c.proof_text is not null or c.proof_photo_path is not null);
  if old_paths is not null then
    return query select unnest(old_paths);
  end if;
end;
$$;

revoke all on function public.game_cleanup_my_expired_proofs() from public;
grant execute on function public.game_cleanup_my_expired_proofs() to authenticated;

-- Tempo real: selo de nível atualiza sem recarregar a tela.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'game_completions'
  ) then
    execute 'alter publication supabase_realtime add table public.game_completions';
  end if;
end $$;

notify pgrst, 'reload schema';
-- ============================================================
-- Movah — Plataforma de videoaulas (2026-12-26)
-- Desafio e programa viram área focada de aulas: cronograma em
-- dias/módulos, videoaulas em sequência (arquivo ou YouTube
-- conferido), capa da aula, progresso e continuar de onde parou.
-- Acesso continua o mesmo: gratuito libera ao entrar; pago só
-- depois do Pix manual confirmado pela administração. Antes
-- disso, só a vitrine. As regras de leitura já existentes
-- (participante/matriculado/admin) valem para as colunas novas,
-- porque a proteção é por linha nas tabelas de conteúdo.
-- ============================================================

alter table public.challenge_items
  add column if not exists youtube_video_id text
    check (youtube_video_id is null or youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  add column if not exists duration_seconds int
    check (duration_seconds is null or duration_seconds >= 0);

comment on column public.challenge_items.youtube_video_id is
  'Videoaula por link do YouTube conferido (só o código; reprodução pela incorporação oficial).';

alter table public.program_lesson_contents
  add column if not exists youtube_video_id text
    check (youtube_video_id is null or youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  add column if not exists cover_path text;

comment on column public.program_lesson_contents.youtube_video_id is
  'Videoaula por link do YouTube conferido (só o código; reprodução pela incorporação oficial).';
comment on column public.program_lesson_contents.cover_path is
  'Capa da aula no bucket program-media, mesma regra de leitura do conteúdo.';

alter table public.challenge_items
  add column if not exists youtube_channel text;
alter table public.program_lesson_contents
  add column if not exists youtube_channel text;
-- Movah — Desafio gratuito populado com aulas do YouTube (2026-12-26)
-- Aulas conferidas uma a uma na consulta oficial do YouTube (oEmbed):
-- todas tocam incorporadas. Só o código fica na Movah; crédito do
-- canal em cada aula. Gratuito: libera na hora ao entrar.
-- Para apagar: delete from public.challenges where slug = 'comecando-em-casa-7-dias';

do $$
declare
  cid uuid;
  d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid; d6 uuid; d7 uuid;
begin
  insert into public.challenges (
    slug, title, subtitle, description, duration_days, price_cents,
    status, created_by, published_at
  ) values (
    'comecando-em-casa-7-dias',
    'Começando em Casa — 7 Dias',
    'Uma aula por dia, sem equipamento, no seu ritmo',
    'Desafio gratuito pra sair do zero: 7 dias de aulas em casa, sem equipamento e sem impacto, com videoaula, tarefa do dia e grupo da turma. As aulas são vídeos públicos do YouTube, com crédito do canal em cada uma, tocando dentro da Movah. Sem promessa de resultado: o objetivo é criar o hábito de se mexer todo dia. Se sentir dor, tontura ou falta de ar, pare e procure um profissional de saúde.',
    7, 0, 'published',
    (select id from public.profiles where username = 'mari.marques_'),
    now()
  )
  on conflict (slug) do update set
    title = excluded.title, subtitle = excluded.subtitle,
    description = excluded.description, duration_days = excluded.duration_days,
    price_cents = 0, status = 'published', published_at = coalesce(public.challenges.published_at, now())
  returning id into cid;

  delete from public.challenge_days where challenge_id = cid;

  insert into public.challenge_days (challenge_id, day_number, title, description)
  values (cid, 1, 'Primeiro passo: corpo todo', 'Cinco exercícios básicos pra conhecer o movimento, com versão fácil de cada um.')
  returning id into d1;
  insert into public.challenge_days (challenge_id, day_number, title, description)
  values (cid, 2, 'Cardio leve em casa', 'Aeróbico rápido sem equipamento, no ritmo da música e sem pular.')
  returning id into d2;
  insert into public.challenge_days (challenge_id, day_number, title, description)
  values (cid, 3, 'Mobilidade pra destravar', 'Soltar o corpo todo com calma: pescoço, costas, quadril e pernas.')
  returning id into d3;
  insert into public.challenge_days (challenge_id, day_number, title, description)
  values (cid, 4, 'Força e abdômen em pé', 'Trabalhar o abdômen e o corpo todo em pé, sem deitar e sem impacto.')
  returning id into d4;
  insert into public.challenge_days (challenge_id, day_number, title, description)
  values (cid, 5, 'Ritmo e constância', 'Dez minutos animados pra manter a sequência da semana.')
  returning id into d5;
  insert into public.challenge_days (challenge_id, day_number, title, description)
  values (cid, 6, 'Alongamento e coluna', 'Dia de cuidar da coluna e alongar com respiração calma.')
  returning id into d6;
  insert into public.challenge_days (challenge_id, day_number, title, description)
  values (cid, 7, 'Fechando a semana', 'Dia leve pra fechar a semana e decidir como continuar.')
  returning id into d7;

  insert into public.challenge_items
    (day_id, item_type, title, body, youtube_video_id, youtube_channel, duration_seconds, position)
  values
    (d1, 'video', 'Aula 1 — 5 exercícios para fazer em casa',
     'Agachamento, flexão, afundo, elevação de quadril e prancha, com a versão fácil de cada um. Faça no seu ritmo e pare se sentir dor.',
     'PcGrs_FZj2Y', 'Tua Saúde', 600, 0),
    (d1, 'task', 'Tarefa do dia — garrafa de água por perto',
     'Deixe uma garrafa de água visível e beba ao longo do dia. Marque como feito quando terminar a aula.',
     null, null, null, 1),
    (d2, 'video', 'Aula 2 — Aeróbico rápido sem equipamento',
     'Cinco minutos de cardio leve em casa. Se o ritmo apertar, diminua o passo, mas continue se mexendo.',
     'vhS3BMdzjCM', 'Ray Sport', 300, 0),
    (d2, 'task', 'Tarefa do dia — caminhada curta',
     'Caminhe 10 minutos em ritmo confortável, na rua ou dentro de casa.',
     null, null, null, 1),
    (d3, 'video', 'Aula 3 — Mobilidade para o corpo todo',
     'Quinze minutos pra soltar tornozelos, quadril, coluna e ombros. Sem forçar: o movimento tem que ser confortável.',
     'JN8i5u98lIA', 'Oh My Core', 900, 0),
    (d3, 'text', 'Leitura — por que mobilidade importa',
     'Mobilidade é a capacidade de se mover com liberdade nas articulações. Poucos minutos por dia ajudam a agachar, levantar e treinar com mais segurança. Não substitui avaliação de um profissional de saúde.',
     null, null, null, 1),
    (d4, 'video', 'Aula 4 — Abdômen e corpo todo em pé',
     'Dezoito minutos em pé, sem impacto e sem deitar. Acompanhe a versão mais fácil sempre que precisar.',
     '_V_oUl4cj18', 'Saúde Diária', 1080, 0),
    (d4, 'task', 'Tarefa do dia — postura ao sentar',
     'Hoje, preste atenção na postura ao sentar: pés no chão e costas apoiadas. Levante e se mexa a cada hora.',
     null, null, null, 1),
    (d5, 'video', 'Aula 5 — Dez minutos pra manter o ritmo',
     'Treino curto e animado, sem saltos e sem equipamento. É o dia de provar que 10 minutos cabem no dia.',
     '5RcoL3LE9-4', 'Shape Animado', 600, 0),
    (d5, 'task', 'Tarefa do dia — conte pra alguém',
     'Conte pra alguém da turma, no grupo do desafio, como foi sua semana até aqui.',
     null, null, null, 1),
    (d6, 'video', 'Aula 6 — Alongamento para a coluna',
     'Quinze minutos de alongamento guiado pra aliviar a tensão da coluna, com respiração calma.',
     'qpzsquMHKLM', 'Casa Sinergia', 900, 0),
    (d6, 'video', 'Aula extra — Alongamento do corpo todo',
     'Se sobrar energia, mais 20 minutos de alongamento e mobilidade, do pescoço aos pés.',
     'LxSP9VHp_3o', 'Dr. Rodrigo Lopes', 1200, 1),
    (d7, 'video', 'Aula 7 — Dia leve pra fechar a semana',
     'Marcha leve, passo lateral e alongamento em pé. Recupere sem parar de se mexer.',
     'JEmWOpnfmiA', 'Limite Certo', 600, 0),
    (d7, 'text', 'Leitura — e agora, como continuar?',
     'Você completou 7 dias. Pra continuar: repita a semana aumentando um pouco o ritmo, ou escolha um programa/desafio da Movah. Constância vale mais que intensidade no começo.',
     null, null, null, 1);
end;
$$;
-- ============================================================
-- Movah Game — missões de uso do aplicativo (2026-12-26)
-- Postar no feed, postar story, comentar, curtir, entrar num
-- desafio, assistir aula e ouvir música completam sozinhas
-- quando a pessoa faz a ação de verdade no app (gatilho no
-- banco, uma vez por dia), ganhando XP sem provar com foto.
-- A pessoa não consegue fingir: só o gatilho interno completa
-- missão automática, e os pontos vêm da missão.
-- ============================================================

alter table public.game_missions
  add column if not exists action_key text
  check (action_key is null or action_key in (
    'post_feed','post_story','comment','like','join_challenge','watch_lesson','listen_music'
  ));

create unique index if not exists game_missions_action_key_idx
  on public.game_missions (action_key) where action_key is not null;

insert into public.game_missions (title, description, points, icon, is_preset, sort_order, action_key) values
  ('Postar no feed', 'Publique uma foto ou vídeo no feed. Completa sozinha.', 15, 'camera', true, 5, 'post_feed'),
  ('Postar um story', 'Mostre um pedaço do seu dia nos stories. Completa sozinha.', 10, 'camera', true, 6, 'post_story'),
  ('Comentar numa publicação', 'Deixe um comentário pra alguém. Completa sozinha.', 10, 'message', true, 7, 'comment'),
  ('Curtir uma publicação', 'Curta algo que você gostou no feed. Completa sozinha.', 5, 'heart', true, 8, 'like'),
  ('Entrar num desafio', 'Entre num desafio da Movah. Completa sozinha.', 20, 'trophy', true, 9, 'join_challenge'),
  ('Assistir a uma aula', 'Assista e marque uma aula como feita. Completa sozinha.', 20, 'play', true, 10, 'watch_lesson'),
  ('Ouvir uma música', 'Dê play na Rádio Movah ou num podcast. Completa sozinha.', 10, 'music', true, 11, 'listen_music')
on conflict (action_key) where action_key is not null do nothing;

-- O gatilho de proteção passa a aceitar a conclusão automática
-- interna (marcada por configuração local que só o banco põe)
-- e barra a pessoa de aceitar/provar missão automática na mão.
create or replace function public.protect_game_completion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  mission public.game_missions%rowtype;
  auto boolean := coalesce(current_setting('movah.game_auto', true), '') = '1';
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and new.user_id <> auth.uid() and not auto then
      raise exception 'Você só aceita missão pra você.';
    end if;
    select * into mission from public.game_missions where id = new.mission_id;
    if not found or (auth.uid() is not null and not mission.is_active and not auto) then
      raise exception 'Essa missão não está disponível hoje.';
    end if;
    if mission.action_key is not null and not auto then
      raise exception 'Essa missão completa sozinha quando você usa o aplicativo.';
    end if;
    new.mission_title := mission.title;
    new.proof_text := null;
    new.proof_photo_path := null;
    new.visibility := 'private';
    new.completion_date := public.movah_today();
    new.accepted_at := now();
    new.created_at := now();
    new.updated_at := now();
    if auto and mission.action_key is not null then
      new.status := 'completed';
      new.points_awarded := mission.points;
      new.completed_at := now();
      new.proof_expires_at := null;
    else
      new.status := 'accepted';
      new.points_awarded := 0;
      new.completed_at := null;
      new.proof_expires_at := null;
    end if;
    return new;
  end if;

  if pg_trigger_depth() > 1
     and old.mission_id is not null and new.mission_id is null
     and new.user_id = old.user_id and new.status = old.status
     and new.points_awarded = old.points_awarded then
    return new;
  end if;
  if auth.uid() is not null and old.user_id <> auth.uid() and not auto then
    raise exception 'Você só mexe na sua própria missão.';
  end if;
  new.user_id := old.user_id;
  new.mission_id := old.mission_id;
  new.mission_title := old.mission_title;
  new.completion_date := old.completion_date;
  new.accepted_at := old.accepted_at;
  new.created_at := old.created_at;
  new.updated_at := now();

  if old.status = 'completed' and new.status <> 'completed' then
    raise exception 'Missão já feita não volta atrás. A prova pode voltar a ser privada.';
  end if;

  if old.status = 'accepted' and new.status = 'completed' then
    select * into mission from public.game_missions where id = old.mission_id;
    if not found then
      raise exception 'Essa missão não existe mais. Aceita outra de hoje.';
    end if;
    if mission.action_key is not null and not auto then
      raise exception 'Essa missão completa sozinha quando você usa o aplicativo.';
    end if;
    if not auto then
      if auth.uid() is not null and old.completion_date <> public.movah_today() then
        raise exception 'Essa missão era de outro dia. Aceita a de hoje pra valer.';
      end if;
      if coalesce(trim(new.proof_text), '') = '' and new.proof_photo_path is null then
        raise exception 'Conta como foi ou manda uma foto pra provar a missão.';
      end if;
    end if;
    new.points_awarded := mission.points;
    new.mission_title := mission.title;
    new.completed_at := now();
    new.proof_expires_at := case when mission.action_key is not null
      then null else now() + interval '30 days' end;
    if mission.action_key is not null then
      new.proof_text := null;
      new.proof_photo_path := null;
      new.visibility := 'private';
    end if;
  elsif old.status = 'completed' then
    new.points_awarded := old.points_awarded;
    new.completed_at := old.completed_at;
    new.proof_expires_at := old.proof_expires_at;
    if old.proof_expires_at is not null and old.proof_expires_at <= now()
       and (new.proof_text is not null or new.proof_photo_path is not null)
       and (new.proof_text is distinct from old.proof_text
            or new.proof_photo_path is distinct from old.proof_photo_path) then
      raise exception 'Essa prova já passou dos 30 dias e saiu do banco. Os pontos continuam seus.';
    end if;
  else
    new.points_awarded := 0;
    new.proof_text := null;
    new.proof_photo_path := null;
    new.visibility := 'private';
    new.completed_at := null;
    new.proof_expires_at := null;
  end if;

  if new.proof_photo_path is not null
     and new.proof_photo_path not like (old.user_id::text || '/%') then
    raise exception 'A foto da prova precisa ser da sua pasta.';
  end if;
  if new.proof_text is not null then
    new.proof_text := nullif(trim(new.proof_text), '');
  end if;
  return new;
end;
$$;

-- Completa a missão automática do dia (se existir e estiver
-- ativa). Nunca quebra a ação da pessoa: qualquer erro aqui é
-- ignorado e a publicação/curtida/etc. segue normal.
create or replace function public.complete_game_action(target_user uuid, action text)
returns void language plpgsql security definer set search_path = public as $$
declare
  mid uuid;
begin
  if target_user is null then return; end if;
  select id into mid from public.game_missions
    where action_key = action and is_active limit 1;
  if mid is null then return; end if;
  if not exists (select 1 from public.profiles p where p.id = target_user and p.is_suspended = false) then
    return;
  end if;
  perform set_config('movah.game_auto', '1', true);
  insert into public.game_completions (user_id, mission_id, status)
  values (target_user, mid, 'completed')
  on conflict (user_id, mission_id, completion_date) where mission_id is not null
  do update set status = 'completed'
    where public.game_completions.status = 'accepted';
exception when others then
  null;
end;
$$;
revoke all on function public.complete_game_action(uuid, text) from public;

create or replace function public.game_action_post_feed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Post oficial/curadoria não conta como uso da pessoa comum;
  -- post comum no feed conta.
  if coalesce(new.is_external_curation, false) = false then
    perform public.complete_game_action(new.author_id, 'post_feed');
  end if;
  return new;
end; $$;
drop trigger if exists game_action_post_feed_trigger on public.posts;
create trigger game_action_post_feed_trigger after insert on public.posts
  for each row execute function public.game_action_post_feed();

create or replace function public.game_action_post_story()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.complete_game_action(new.author_id, 'post_story'); return new; end; $$;
drop trigger if exists game_action_post_story_trigger on public.stories;
create trigger game_action_post_story_trigger after insert on public.stories
  for each row execute function public.game_action_post_story();

create or replace function public.game_action_comment()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.complete_game_action(new.author_id, 'comment'); return new; end; $$;
drop trigger if exists game_action_comment_trigger on public.comments;
create trigger game_action_comment_trigger after insert on public.comments
  for each row execute function public.game_action_comment();

create or replace function public.game_action_like()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.complete_game_action(new.user_id, 'like'); return new; end; $$;
drop trigger if exists game_action_like_trigger on public.likes;
create trigger game_action_like_trigger after insert on public.likes
  for each row execute function public.game_action_like();

create or replace function public.game_action_join_challenge()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'active' then
    perform public.complete_game_action(new.user_id, 'join_challenge');
  end if;
  return new;
end; $$;
drop trigger if exists game_action_join_challenge_trigger on public.challenge_participants;
create trigger game_action_join_challenge_trigger after insert or update of status on public.challenge_participants
  for each row execute function public.game_action_join_challenge();

create or replace function public.game_action_watch_lesson()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.completed_at is not null and (tg_op = 'INSERT' or old.completed_at is null) then
    perform public.complete_game_action(new.user_id, 'watch_lesson');
  end if;
  return new;
end; $$;
drop trigger if exists game_action_watch_lesson_trigger on public.lesson_progress;
create trigger game_action_watch_lesson_trigger after insert or update of completed_at on public.lesson_progress
  for each row execute function public.game_action_watch_lesson();

create or replace function public.game_action_watch_challenge_item()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.complete_game_action(new.user_id, 'watch_lesson'); return new; end; $$;
drop trigger if exists game_action_watch_challenge_item_trigger on public.challenge_checkins;
create trigger game_action_watch_challenge_item_trigger after insert on public.challenge_checkins
  for each row execute function public.game_action_watch_challenge_item();

create or replace function public.game_action_listen_music()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.source in ('radio','podcast') then
    perform public.complete_game_action(new.user_id, 'listen_music');
  end if;
  return new;
end; $$;
drop trigger if exists game_action_listen_music_trigger on public.now_listening;
create trigger game_action_listen_music_trigger after insert or update on public.now_listening
  for each row execute function public.game_action_listen_music();
-- ============================================================
-- Movah — Aula liberada / chamada (2026-12-26)
-- Desafio e programa: cronograma e aulas só aparecem depois de
-- participar (gratuito entra na hora; pago só com pagamento
-- confirmado na administração). Antes disso, vitrine + UMA
-- videoaula liberada (chamada/primeira aula grátis), escolhida
-- no Admin; por padrão, a primeira videoaula.
-- ============================================================

alter table public.challenge_items
  add column if not exists is_preview boolean not null default false;

comment on column public.challenge_items.is_preview is
  'Videoaula de chamada liberada antes de entrar no desafio (uma por desafio).';

-- Normaliza prévias antigas: só videoaula, uma por programa
-- (fica a primeira), e garante uma por desafio/programa que
-- tenha videoaula.
update public.program_lessons set is_preview = false
 where is_preview and lesson_type <> 'video';

with ranked as (
  select l.id,
         row_number() over (
           partition by m.program_id
           order by m.position, l.position, l.created_at
         ) as rn
    from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
   where l.is_preview
)
update public.program_lessons l set is_preview = false
  from ranked r where r.id = l.id and r.rn > 1;

with first_video as (
  select distinct on (m.program_id) l.id
    from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
   where l.lesson_type = 'video'
     and not exists (
       select 1 from public.program_lessons p
       join public.program_modules pm on pm.id = p.module_id
       where pm.program_id = m.program_id and p.is_preview
     )
   order by m.program_id, m.position, l.position, l.created_at
)
update public.program_lessons l set is_preview = true
  from first_video f where f.id = l.id;

with first_video as (
  select distinct on (d.challenge_id) i.id
    from public.challenge_items i
    join public.challenge_days d on d.id = i.day_id
   where i.item_type = 'video'
   order by d.challenge_id, d.day_number, i.position, i.created_at
)
update public.challenge_items i set is_preview = true
  from first_video f where f.id = i.id;

-- Só videoaula pode ser a liberada.
alter table public.challenge_items
  drop constraint if exists challenge_items_preview_video_check;
alter table public.challenge_items
  add constraint challenge_items_preview_video_check
  check (not is_preview or item_type = 'video');
alter table public.program_lessons
  drop constraint if exists program_lessons_preview_video_check;
alter table public.program_lessons
  add constraint program_lessons_preview_video_check
  check (not is_preview or lesson_type = 'video');

-- Uma liberada por desafio/programa: marcar outra troca; a
-- primeira videoaula criada já nasce liberada se não houver
-- nenhuma; excluir/desmarcar a liberada promove a primeira.
create or replace function public.enforce_challenge_preview()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target_challenge uuid;
begin
  select challenge_id into target_challenge
    from public.challenge_days where id = new.day_id;
  if target_challenge is null then return new; end if;
  if new.is_preview then
    update public.challenge_items i set is_preview = false
      from public.challenge_days d
     where d.id = i.day_id and d.challenge_id = target_challenge
       and i.id <> new.id and i.is_preview;
  elsif tg_op = 'INSERT' and new.item_type = 'video' and not exists (
    select 1 from public.challenge_items i
    join public.challenge_days d on d.id = i.day_id
    where d.challenge_id = target_challenge and i.is_preview
  ) then
    new.is_preview := true;
  end if;
  return new;
end;
$$;

create or replace function public.promote_challenge_preview()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target_challenge uuid;
  next_id uuid;
begin
  if tg_op = 'UPDATE' and not (old.is_preview and not new.is_preview) then
    return new;
  end if;
  if tg_op = 'DELETE' and not old.is_preview then return old; end if;
  select challenge_id into target_challenge
    from public.challenge_days
   where id = case when tg_op = 'DELETE' then old.day_id else new.day_id end;
  if target_challenge is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if exists (
    select 1 from public.challenge_items i
    join public.challenge_days d on d.id = i.day_id
    where d.challenge_id = target_challenge and i.is_preview
  ) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  select i.id into next_id
    from public.challenge_items i
    join public.challenge_days d on d.id = i.day_id
   where d.challenge_id = target_challenge and i.item_type = 'video'
   order by d.day_number, i.position, i.created_at
   limit 1;
  if next_id is not null then
    update public.challenge_items set is_preview = true where id = next_id;
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists challenge_items_preview_enforce on public.challenge_items;
create trigger challenge_items_preview_enforce
  before insert or update of is_preview, item_type, day_id
  on public.challenge_items
  for each row execute function public.enforce_challenge_preview();
drop trigger if exists challenge_items_preview_promote on public.challenge_items;
create trigger challenge_items_preview_promote
  after update of is_preview or delete
  on public.challenge_items
  for each row execute function public.promote_challenge_preview();

create or replace function public.enforce_program_preview()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target_program uuid;
begin
  select program_id into target_program
    from public.program_modules where id = new.module_id;
  if target_program is null then return new; end if;
  if new.is_preview then
    update public.program_lessons l set is_preview = false
      from public.program_modules m
     where m.id = l.module_id and m.program_id = target_program
       and l.id <> new.id and l.is_preview;
  elsif tg_op = 'INSERT' and new.lesson_type = 'video' and not exists (
    select 1 from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
    where m.program_id = target_program and l.is_preview
  ) then
    new.is_preview := true;
  end if;
  return new;
end;
$$;

create or replace function public.promote_program_preview()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target_program uuid;
  next_id uuid;
begin
  if tg_op = 'UPDATE' and not (old.is_preview and not new.is_preview) then
    return new;
  end if;
  if tg_op = 'DELETE' and not old.is_preview then return old; end if;
  select program_id into target_program
    from public.program_modules
   where id = case when tg_op = 'DELETE' then old.module_id else new.module_id end;
  if target_program is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if exists (
    select 1 from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
    where m.program_id = target_program and l.is_preview
  ) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  select l.id into next_id
    from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
   where m.program_id = target_program and l.lesson_type = 'video'
   order by m.position, l.position, l.created_at
   limit 1;
  if next_id is not null then
    update public.program_lessons set is_preview = true where id = next_id;
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists program_lessons_preview_enforce on public.program_lessons;
create trigger program_lessons_preview_enforce
  before insert or update of is_preview, lesson_type, module_id
  on public.program_lessons
  for each row execute function public.enforce_program_preview();
drop trigger if exists program_lessons_preview_promote on public.program_lessons;
create trigger program_lessons_preview_promote
  after update of is_preview or delete
  on public.program_lessons
  for each row execute function public.promote_program_preview();

-- ------------------------------------------------------------
-- Leitura: cronograma (dias/módulos) e títulos das aulas só
-- pra quem entrou (ou admin). Quem não entrou lê apenas a
-- videoaula liberada de desafio/programa publicado.
-- ------------------------------------------------------------

-- Ajudantes (security definer): a policy não pode consultar
-- dias/módulos direto, porque a leitura deles agora é fechada
-- pra quem não entrou — a prévia sumiria junto.
create or replace function public.challenge_day_is_published(target_day_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.challenge_days d
    join public.challenges c on c.id = d.challenge_id
    where d.id = target_day_id and c.status = 'published'
  );
$$;
revoke all on function public.challenge_day_is_published(uuid) from public, anon;
grant execute on function public.challenge_day_is_published(uuid) to authenticated;

create or replace function public.program_module_is_published(target_module_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.program_modules m
    join public.training_programs p on p.id = m.program_id
    where m.id = target_module_id and p.status = 'published'
  );
$$;
revoke all on function public.program_module_is_published(uuid) from public, anon;
grant execute on function public.program_module_is_published(uuid) to authenticated;

create or replace function public.program_id_of_module(target_module_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select program_id from public.program_modules where id = target_module_id;
$$;
revoke all on function public.program_id_of_module(uuid) from public, anon;
grant execute on function public.program_id_of_module(uuid) to authenticated;

create or replace function public.challenge_id_of_day(target_day_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select challenge_id from public.challenge_days where id = target_day_id;
$$;
revoke all on function public.challenge_id_of_day(uuid) from public, anon;
grant execute on function public.challenge_id_of_day(uuid) to authenticated;

drop policy if exists challenge_days_select on public.challenge_days;
create policy challenge_days_select on public.challenge_days
  for select
  using (
    public.is_platform_admin()
    or (
      public.challenge_has_started(challenge_id)
      and public.is_challenge_participant(challenge_id)
    )
  );

drop policy if exists challenge_items_select on public.challenge_items;
create policy challenge_items_select on public.challenge_items
  for select
  using (
    public.is_platform_admin()
    or (
      public.is_challenge_participant(public.challenge_id_of_day(day_id))
      and public.challenge_has_started(public.challenge_id_of_day(day_id))
    )
    or (is_preview and public.challenge_day_is_published(day_id))
  );

drop policy if exists program_modules_select on public.program_modules;
create policy program_modules_select on public.program_modules
  for select to authenticated
  using (
    public.is_platform_admin()
    or public.has_program_access(program_id)
  );

drop policy if exists program_lessons_select on public.program_lessons;
create policy program_lessons_select on public.program_lessons
  for select to authenticated
  using (
    public.is_platform_admin()
    or public.has_program_access(public.program_id_of_module(module_id))
    or (is_preview and public.program_module_is_published(module_id))
  );

-- Mídia da aula liberada do desafio (arquivo/capa/foto) também
-- abre pra quem ainda não entrou; o resto continua fechado.
-- (storage_can_read recriada da versão atual, só com o ramo
-- da aula liberada a mais em challenges/items.)
create or replace function public.storage_can_read(bucket text, object_name text)
returns boolean
language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
  base_name text := regexp_replace(object_name, '\.w(360|720|1080)\.webp$', '');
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
      where e.photo_path = base_name and public.can_view_evolution(e.id)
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
      if parts[3] in ('cover', 'prize') then
        return public.safe_uuid(parts[2]) is not null and exists (
          select 1 from public.challenges c
          where c.id = public.safe_uuid(parts[2])
            and (c.status = 'published' or public.is_challenge_participant(c.id))
        );
      elsif parts[3] = 'items' then
        return public.safe_uuid(parts[2]) is not null and (
          (public.is_challenge_participant(public.safe_uuid(parts[2]))
            and public.challenge_has_started(public.safe_uuid(parts[2])))
          or exists (
            select 1 from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            join public.challenges c on c.id = d.challenge_id
            where i.id = public.safe_uuid(parts[4])
              and d.challenge_id = public.safe_uuid(parts[2])
              and i.is_preview and c.status = 'published'
          )
        );
      end if;
      return false;
    elsif parts[2] = 'cover' then
      return public.safe_uuid(parts[1]) is not null and exists (
        select 1 from public.training_programs p
        where p.id = public.safe_uuid(parts[1])
          and (p.status = 'published' or public.has_program_access(p.id))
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

-- ============================================================
-- Movah — Sair de desafio/programa + acesso de cortesia
-- (2026-12-26)
--
-- Sair é escolha da própria pessoa: perde o acesso às aulas e
-- sai do grupo da turma, mas o progresso fica guardado.
-- Gratuito pode voltar enquanto estiver aberto (com vaga);
-- quem já pagou (ou ganhou cortesia) mantém o direito de
-- voltar sem pagar de novo dentro do prazo de acesso.
-- Sair NÃO é reembolso: devolução segue as regras existentes.
-- No Admin, dar acesso sem pagamento (cortesia) e tirar o
-- acesso, com registro de quem liberou e notificação.
-- Tirar o acesso no Admin encerra também o direito de voltar.
-- Desafio com prêmio já encerrado: sair depois do fim não
-- muda ranking nem ganhadores (resultado fica travado).
-- ============================================================

alter table public.challenge_participants
  drop constraint if exists challenge_participants_status_check;
alter table public.challenge_participants
  add constraint challenge_participants_status_check
  check (status in ('active','left','revoked','refunded'));

alter table public.program_enrollments
  drop constraint if exists program_enrollments_status_check;
alter table public.program_enrollments
  add constraint program_enrollments_status_check
  check (status in ('active','left','expired','revoked','refunded'));

alter table public.challenge_participants
  add column if not exists left_at timestamptz,
  add column if not exists prize_result_locked boolean not null default false,
  add column if not exists granted_by uuid references public.profiles(id) on delete set null,
  add column if not exists granted_at timestamptz;

alter table public.program_enrollments
  add column if not exists left_at timestamptz,
  add column if not exists granted_by uuid references public.profiles(id) on delete set null,
  add column if not exists granted_at timestamptz;

comment on column public.challenge_participants.granted_by is
  'Admin que liberou o acesso de cortesia (ou readmitiu), quando houver.';
comment on column public.program_enrollments.granted_by is
  'Admin que liberou o acesso de cortesia (ou readmitiu), quando houver.';

-- Direito de voltar sem pagar de novo: saiu por vontade
-- própria tendo pago (pagamento confirmado, sem reembolso)
-- ou tendo cortesia. Prêmio encerrado sem resultado travado
-- não volta (não muda ganhadores depois do fim).
create or replace function public.challenge_return_right(
  target_challenge_id uuid, target_user_id uuid
)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.challenge_participants cp
    join public.challenges c on c.id = cp.challenge_id
    left join public.payments p on p.id = cp.payment_id
    where cp.challenge_id = target_challenge_id
      and cp.user_id = target_user_id
      and cp.status = 'left'
      and (
        cp.source = 'admin'
        or (cp.source = 'payment' and p.status = 'approved')
      )
      and not (
        c.prize_title is not null
        and public.challenge_has_ended(c.id)
        and not cp.prize_result_locked
      )
  );
$$;

create or replace function public.program_return_right(
  target_program_id uuid, target_user_id uuid
)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.program_enrollments e
    left join public.payments p on p.id = e.payment_id
    where e.program_id = target_program_id
      and e.user_id = target_user_id
      and e.status = 'left'
      and (e.expires_at is null or e.expires_at > now())
      and (
        e.source = 'admin'
        or (e.source = 'payment' and p.status = 'approved')
      )
  );
$$;

revoke all on function public.challenge_return_right(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.program_return_right(uuid, uuid)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Sair / voltar — desafio
-- ------------------------------------------------------------

create or replace function public.leave_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  participant_row public.challenge_participants;
  challenge_row public.challenges;
begin
  if auth.uid() is null then
    raise exception 'Entre para sair do desafio.';
  end if;
  select * into challenge_row from public.challenges
   where id = target_challenge_id;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  update public.challenge_participants
     set status = 'left',
         left_at = now(),
         prize_result_locked = prize_result_locked
           or (challenge_row.prize_title is not null
               and public.challenge_has_ended(challenge_row.id)),
         updated_at = now()
   where challenge_id = target_challenge_id
     and user_id = auth.uid()
     and status = 'active'
  returning * into participant_row;
  if not found then
    raise exception 'Você não está participando deste desafio.';
  end if;
  perform public.sync_challenge_group_member(target_challenge_id, auth.uid(), false);
  -- Mesmo quem criou o desafio sai do grupo ao sair dele.
  if challenge_row.conversation_id is not null then
    delete from public.conversation_participants
     where conversation_id = challenge_row.conversation_id
       and user_id = auth.uid();
  end if;
  return jsonb_build_object(
    'left', true,
    'can_return', public.challenge_return_right(target_challenge_id, auth.uid()),
    'price_cents', challenge_row.price_cents
  );
end;
$$;

revoke all on function public.leave_challenge(uuid) from public, anon;
grant execute on function public.leave_challenge(uuid) to authenticated;

create or replace function public.return_to_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  group_id uuid;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para voltar ao desafio.';
  end if;
  if not public.challenge_is_adult(auth.uid()) then
    raise exception 'Os desafios são para maiores de 18 anos. Confirme sua idade na conta para participar.';
  end if;
  select * into challenge_row from public.challenges
   where id = target_challenge_id;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if public.is_challenge_participant(target_challenge_id) then
    group_id := public.sync_challenge_group_member(target_challenge_id, auth.uid(), true);
    return jsonb_build_object('already_participant', true, 'conversation_id', group_id);
  end if;
  if not public.challenge_return_right(target_challenge_id, auth.uid()) then
    raise exception 'Seu acesso a este desafio não está guardado para voltar sem pagar. Entre pela página do desafio.';
  end if;
  update public.challenge_participants
     set status = 'active', left_at = null, joined_at = now(), updated_at = now()
   where challenge_id = target_challenge_id
     and user_id = auth.uid()
     and status = 'left';
  group_id := public.sync_challenge_group_member(target_challenge_id, auth.uid(), true);
  return jsonb_build_object('already_participant', false, 'conversation_id', group_id);
end;
$$;

revoke all on function public.return_to_challenge(uuid) from public, anon;
grant execute on function public.return_to_challenge(uuid) to authenticated;

-- Entrar grátis: quem saiu pode voltar; quem foi removido
-- pela Movah, não. Quem tinha acesso pago/cortesia e o
-- desafio ficou grátis volta sem perder o registro do acesso.
create or replace function public.join_free_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  existing_row public.challenge_participants;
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
  if public.is_challenge_participant(challenge_row.id) then
    group_id := public.sync_challenge_group_member(challenge_row.id, auth.uid(), true);
    return jsonb_build_object('already_participant', true, 'conversation_id', group_id);
  end if;
  select * into existing_row from public.challenge_participants
   where challenge_id = challenge_row.id and user_id = auth.uid();
  if found and existing_row.status = 'left'
     and public.challenge_return_right(challenge_row.id, auth.uid()) then
    return public.return_to_challenge(challenge_row.id);
  end if;
  if challenge_row.price_cents > 0 then
    raise exception 'Este desafio é pago: a entrada é pelo Pix no WhatsApp.';
  end if;
  if found and existing_row.status = 'revoked' then
    raise exception 'Sua entrada neste desafio foi encerrada pela Movah e não pode ser reativada por aqui. Fale com a Movah se achar que foi engano.';
  end if;
  perform public.assert_challenge_joinable(challenge_row);

  insert into public.challenge_participants
    (challenge_id, user_id, payment_id, status, source)
  values (challenge_row.id, auth.uid(), null, 'active', 'free')
  on conflict (challenge_id, user_id) do update
    set status = 'active', source = 'free', payment_id = null,
        granted_by = null, granted_at = null, left_at = null,
        prize_result_locked = false,
        joined_at = now(), updated_at = now();

  group_id := public.sync_challenge_group_member(challenge_row.id, auth.uid(), true);
  return jsonb_build_object('already_participant', false, 'conversation_id', group_id);
end;
$$;

revoke all on function public.join_free_challenge(uuid) from public, anon;
grant execute on function public.join_free_challenge(uuid) to authenticated;

-- ------------------------------------------------------------
-- Sair / voltar / entrar grátis — programa
-- ------------------------------------------------------------

create or replace function public.leave_program(target_program_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  program_row public.training_programs;
begin
  if auth.uid() is null then
    raise exception 'Entre para sair do programa.';
  end if;
  select * into program_row from public.training_programs
   where id = target_program_id;
  if not found then
    raise exception 'Programa não encontrado.';
  end if;
  update public.program_enrollments
     set status = 'left', left_at = now(), updated_at = now()
   where program_id = target_program_id
     and user_id = auth.uid()
     and status = 'active'
     and (expires_at is null or expires_at > now());
  if not found then
    raise exception 'Você não está neste programa.';
  end if;
  return jsonb_build_object(
    'left', true,
    'can_return', public.program_return_right(target_program_id, auth.uid()),
    'price_cents', program_row.price_cents
  );
end;
$$;

revoke all on function public.leave_program(uuid) from public, anon;
grant execute on function public.leave_program(uuid) to authenticated;

create or replace function public.return_to_program(target_program_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para voltar ao programa.';
  end if;
  if public.has_program_access(target_program_id)
     and not public.is_platform_admin() then
    return jsonb_build_object('already_enrolled', true);
  end if;
  if not public.program_return_right(target_program_id, auth.uid()) then
    raise exception 'Seu acesso a este programa não está guardado para voltar sem pagar. Entre pela página do programa.';
  end if;
  update public.program_enrollments
     set status = 'active', left_at = null, updated_at = now()
   where program_id = target_program_id
     and user_id = auth.uid()
     and status = 'left';
  return jsonb_build_object('already_enrolled', false);
end;
$$;

revoke all on function public.return_to_program(uuid) from public, anon;
grant execute on function public.return_to_program(uuid) to authenticated;

create or replace function public.join_free_program(target_program_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  program_row public.training_programs;
  existing_row public.program_enrollments;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para se matricular.';
  end if;
  select * into program_row from public.training_programs
   where id = target_program_id for share;
  if not found then
    raise exception 'Programa não encontrado.';
  end if;
  select * into existing_row from public.program_enrollments
   where program_id = target_program_id and user_id = auth.uid();
  if found and existing_row.status = 'active'
     and (existing_row.expires_at is null or existing_row.expires_at > now()) then
    return jsonb_build_object('already_enrolled', true);
  end if;
  if found and existing_row.status = 'left'
     and public.program_return_right(target_program_id, auth.uid()) then
    return public.return_to_program(target_program_id);
  end if;
  if program_row.price_cents > 0 then
    raise exception 'Este programa é pago: a entrada é pelo Pix no WhatsApp.';
  end if;
  if program_row.status <> 'published' then
    raise exception 'Este programa não está aberto para matrícula.';
  end if;
  if found and existing_row.status = 'revoked' then
    raise exception 'Sua matrícula neste programa foi encerrada pela Movah e não pode ser reativada por aqui. Fale com a Movah se achar que foi engano.';
  end if;
  insert into public.program_enrollments
    (user_id, program_id, payment_id, status, source, starts_at, expires_at)
  values (auth.uid(), target_program_id, null, 'active', 'free', now(), null)
  on conflict (user_id, program_id) do update
    set status = 'active', source = 'free', payment_id = null,
        granted_by = null, granted_at = null, left_at = null,
        starts_at = now(), expires_at = null, updated_at = now();
  return jsonb_build_object('already_enrolled', false);
end;
$$;

revoke all on function public.join_free_program(uuid) from public, anon;
grant execute on function public.join_free_program(uuid) to authenticated;

-- Meu estado em cada programa (para a vitrine saber se estou
-- dentro, se saí e se posso voltar sem pagar de novo).
create or replace function public.my_program_access()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'program_id', e.program_id,
    'status', case
      when e.status = 'active' and e.expires_at is not null and e.expires_at <= now()
        then 'expired' else e.status end,
    'can_return', public.program_return_right(e.program_id, auth.uid()),
    'source', e.source
  )), '[]'::jsonb)
  from public.program_enrollments e
  where e.user_id = auth.uid();
$$;

revoke all on function public.my_program_access() from public, anon;
grant execute on function public.my_program_access() to authenticated;

-- Quem já pagou e saiu não compra de novo sem querer.
create or replace function public.guard_duplicate_paid_access()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.challenge_id is not null
     and public.challenge_return_right(new.challenge_id, new.user_id) then
    raise exception 'Você já pagou por este desafio e saiu: volte pela página dele, sem pagar de novo.';
  end if;
  if new.program_id is not null
     and public.program_return_right(new.program_id, new.user_id) then
    raise exception 'Você já pagou por este programa e saiu: volte pela página dele, sem pagar de novo.';
  end if;
  return new;
end;
$$;

drop trigger if exists payments_guard_duplicate_paid_access on public.payments;
create trigger payments_guard_duplicate_paid_access
  before insert on public.payments
  for each row execute function public.guard_duplicate_paid_access();

-- Anúncio não vende de novo pra quem saiu tendo direito de voltar.
create or replace function public.user_already_has_source(
  target_user_id uuid, source_type_input text, source_id_input uuid
)
returns boolean
language sql stable security definer set search_path = public as $$
  select case source_type_input
    when 'challenge' then exists (
      select 1 from public.challenge_participants
      where challenge_id = source_id_input and user_id = target_user_id
        and status = 'active')
      or public.challenge_return_right(source_id_input, target_user_id)
    when 'program' then exists (
      select 1 from public.program_enrollments
      where program_id = source_id_input and user_id = target_user_id
        and status = 'active'
        and (expires_at is null or expires_at > now()))
      or public.program_return_right(source_id_input, target_user_id)
    when 'product' then exists (
      select 1 from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where oi.product_id = source_id_input and o.user_id = target_user_id
        and o.status in ('paid','processing','shipped','delivered'))
    else false
  end;
$$;

revoke all on function public.user_already_has_source(uuid, text, uuid)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Admin: cortesia e tirar acesso (desafio e programa)
-- ------------------------------------------------------------

create or replace function public.admin_set_challenge_participant(
  target_challenge_id uuid,
  target_user_id uuid,
  make_active boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  existing_row public.challenge_participants;
  payment_status text;
  new_source text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode mexer nos participantes.';
  end if;
  select * into challenge_row from public.challenges
   where id = target_challenge_id for share;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if not exists (select 1 from public.profiles
                  where id = target_user_id and is_suspended = false) then
    raise exception 'Pessoa não encontrada ou suspensa.';
  end if;
  select * into existing_row from public.challenge_participants
   where challenge_id = target_challenge_id and user_id = target_user_id;

  if make_active then
    if existing_row.status = 'active' then
      return jsonb_build_object('active', true, 'already_active', true);
    end if;
    if not public.challenge_is_adult(target_user_id) then
      raise exception 'Os desafios são para maiores de 18 anos: esta pessoa ainda não confirmou a maioridade na conta.';
    end if;
    if challenge_row.status = 'draft' then
      raise exception 'Publique o desafio antes de dar acesso a alguém.';
    end if;
    if challenge_row.prize_title is not null
       and public.challenge_has_ended(challenge_row.id)
       and not coalesce(existing_row.prize_result_locked, false) then
      raise exception 'Este desafio com prêmio já terminou: dar acesso agora mudaria o resultado.';
    end if;
    select status into payment_status from public.payments
     where id = existing_row.payment_id;
    new_source := case
      when existing_row.source = 'payment' and payment_status = 'approved'
        then 'payment'
      else 'admin'
    end;
    insert into public.challenge_participants
      (challenge_id, user_id, payment_id, status, source, granted_by, granted_at)
    values (target_challenge_id, target_user_id, null, 'active', 'admin',
            auth.uid(), now())
    on conflict (challenge_id, user_id) do update
      set status = 'active',
          source = new_source,
          granted_by = auth.uid(),
          granted_at = now(),
          left_at = null,
          joined_at = now(),
          updated_at = now();
    perform public.sync_challenge_group_member(target_challenge_id, target_user_id, true);
    insert into public.notifications
      (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'challenge', 'challenge', target_challenge_id,
      'A Movah liberou seu acesso ao desafio ' || challenge_row.title
      || ', sem pagamento. Bora participar!');
  else
    if existing_row is null or existing_row.status = 'revoked' then
      return jsonb_build_object('active', false, 'already_removed', true);
    end if;
    update public.challenge_participants
       set status = 'revoked', left_at = null, updated_at = now()
     where challenge_id = target_challenge_id and user_id = target_user_id;
    perform public.sync_challenge_group_member(target_challenge_id, target_user_id, false);
    if challenge_row.conversation_id is not null then
      delete from public.conversation_participants
       where conversation_id = challenge_row.conversation_id
         and user_id = target_user_id;
    end if;
    insert into public.notifications
      (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'challenge', 'challenge', target_challenge_id,
      'Seu acesso ao desafio ' || challenge_row.title
      || ' foi encerrado pela Movah. Se achar que foi engano, fale com a Movah.');
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, details)
  values (auth.uid(),
    case when make_active
      then 'challenge_grant_access' else 'challenge_remove_access' end,
    'challenge', target_challenge_id,
    jsonb_build_object(
      'user_id', target_user_id,
      'previous_status', existing_row.status,
      'previous_source', existing_row.source));

  return jsonb_build_object('active', make_active);
end;
$$;

revoke all on function public.admin_set_challenge_participant(uuid, uuid, boolean)
  from public, anon;
grant execute on function public.admin_set_challenge_participant(uuid, uuid, boolean)
  to authenticated;

create or replace function public.admin_set_program_enrollment(
  target_program_id uuid,
  target_user_id uuid,
  make_active boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  program_row public.training_programs;
  existing_row public.program_enrollments;
  payment_status text;
  new_source text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode mexer nos acessos.';
  end if;
  select * into program_row from public.training_programs
   where id = target_program_id for share;
  if not found then
    raise exception 'Programa não encontrado.';
  end if;
  if not exists (select 1 from public.profiles
                  where id = target_user_id and is_suspended = false) then
    raise exception 'Pessoa não encontrada ou suspensa.';
  end if;
  select * into existing_row from public.program_enrollments
   where program_id = target_program_id and user_id = target_user_id;

  if make_active then
    if existing_row.status = 'active'
       and (existing_row.expires_at is null or existing_row.expires_at > now()) then
      return jsonb_build_object('active', true, 'already_active', true);
    end if;
    if program_row.status = 'draft' then
      raise exception 'Publique o programa antes de dar acesso a alguém.';
    end if;
    select status into payment_status from public.payments
     where id = existing_row.payment_id;
    new_source := case
      when existing_row.source = 'payment' and payment_status = 'approved'
        then 'payment'
      else 'admin'
    end;
    insert into public.program_enrollments
      (user_id, program_id, payment_id, status, source,
       starts_at, expires_at, granted_by, granted_at)
    values (target_user_id, target_program_id, null, 'active', 'admin',
            now(), null, auth.uid(), now())
    on conflict (user_id, program_id) do update
      set status = 'active',
          source = new_source,
          granted_by = auth.uid(),
          granted_at = now(),
          left_at = null,
          starts_at = least(public.program_enrollments.starts_at, now()),
          expires_at = null,
          updated_at = now();
    insert into public.notifications
      (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'program', 'program', target_program_id,
      'A Movah liberou seu acesso ao programa ' || program_row.title
      || ', sem pagamento. Bom treino!');
  else
    if existing_row is null or existing_row.status = 'revoked' then
      return jsonb_build_object('active', false, 'already_removed', true);
    end if;
    update public.program_enrollments
       set status = 'revoked', left_at = null, updated_at = now()
     where program_id = target_program_id and user_id = target_user_id;
    insert into public.notifications
      (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'program', 'program', target_program_id,
      'Seu acesso ao programa ' || program_row.title
      || ' foi encerrado pela Movah. Se achar que foi engano, fale com a Movah.');
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, details)
  values (auth.uid(),
    case when make_active
      then 'program_grant_access' else 'program_remove_access' end,
    'program', target_program_id,
    jsonb_build_object(
      'user_id', target_user_id,
      'previous_status', existing_row.status,
      'previous_source', existing_row.source));

  return jsonb_build_object('active', make_active);
end;
$$;

revoke all on function public.admin_set_program_enrollment(uuid, uuid, boolean)
  from public, anon;
grant execute on function public.admin_set_program_enrollment(uuid, uuid, boolean)
  to authenticated;

-- ------------------------------------------------------------
-- Lista de desafios com meu estado de saída/retorno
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
      ((case when admin or public.is_challenge_participant(c.id)
              then to_jsonb(c)
              else to_jsonb(c) - 'conversation_id' - 'created_by' end)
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
          'my_can_return', public.challenge_return_right(c.id, me),
          'my_source', (
            select cp.source from public.challenge_participants cp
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
       or exists (
         select 1 from public.challenge_participants cp
         where cp.challenge_id = c.id and cp.user_id = me
           and cp.status = 'left'
       )
  ) rows;
  return result;
end;
$$;

revoke all on function public.list_challenges() from public, anon;
grant execute on function public.list_challenges() to authenticated;

-- Ranking/ganhadores: quem saiu depois do fim do prêmio
-- continua no resultado travado; quem saiu antes, fora.
create or replace function public.challenge_ranking(target_challenge_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
  winners_count int;
begin
  if not (public.is_platform_admin() or public.is_challenge_participant(target_challenge_id)) then
    raise exception 'O ranking é só para quem está no desafio.';
  end if;
  select c.prize_winners_count into winners_count
    from public.challenges c where c.id = target_challenge_id;
  select coalesce(jsonb_agg(row_data order by position), '[]'::jsonb)
    into result
  from (
    select
      jsonb_build_object(
        'user_id', ranked.user_id,
        'username', ranked.username,
        'display_name', ranked.display_name,
        'avatar_path', ranked.avatar_path,
        'avatar_external_url', ranked.avatar_external_url,
        'checkins', ranked.checkins,
        'points', ranked.checkins,
        'days_done', ranked.days_done,
        'joined_at', ranked.joined_at,
        'position', ranked.position,
        'in_prize_zone', winners_count is not null
          and ranked.checkins > 0
          and ranked.position <= winners_count
      ) as row_data,
      ranked.position
    from (
      select
        p.id as user_id,
        p.username,
        p.display_name,
        p.avatar_path,
        p.avatar_external_url,
        count(ck.item_id)::int as checkins,
        count(distinct d.id)::int as days_done,
        cp.joined_at,
        row_number() over (
          order by count(ck.item_id) desc, cp.joined_at asc, p.id asc
        )::int as position
      from public.challenge_participants cp
      join public.profiles p on p.id = cp.user_id
      left join public.challenge_checkins ck
        on ck.challenge_id = cp.challenge_id and ck.user_id = cp.user_id
      left join public.challenge_items i on i.id = ck.item_id
      left join public.challenge_days d on d.id = i.day_id
      where cp.challenge_id = target_challenge_id
        and (cp.status = 'active'
             or (cp.status = 'left' and cp.prize_result_locked))
      group by p.id, p.username, p.display_name, p.avatar_path,
               p.avatar_external_url, cp.joined_at
    ) ranked
  ) rows;
  return result;
end;
$$;

revoke all on function public.challenge_ranking(uuid) from public, anon;
grant execute on function public.challenge_ranking(uuid) to authenticated;

create or replace function public.challenge_winners(target_challenge_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  ended boolean;
  result jsonb;
begin
  select * into challenge_row from public.challenges where id = target_challenge_id;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if not (
    public.is_platform_admin()
    or public.is_challenge_participant(target_challenge_id)
    or challenge_row.status = 'published'
  ) then
    raise exception 'Este desafio não está disponível.';
  end if;
  ended := challenge_row.status = 'archived'
    or (challenge_row.ends_on is not null
        and challenge_row.ends_on < public.movah_today());
  if not ended or challenge_row.prize_title is null then
    return jsonb_build_object(
      'ended', ended,
      'winners_count', coalesce(challenge_row.prize_winners_count, 0),
      'winners', '[]'::jsonb
    );
  end if;
  select coalesce(jsonb_agg(row_data order by position), '[]'::jsonb)
    into result
  from (
    select
      jsonb_build_object(
        'user_id', ranked.user_id,
        'username', ranked.username,
        'display_name', ranked.display_name,
        'avatar_path', ranked.avatar_path,
        'avatar_external_url', ranked.avatar_external_url,
        'checkins', ranked.checkins,
        'points', ranked.checkins,
        'days_done', ranked.days_done,
        'joined_at', ranked.joined_at,
        'position', ranked.position,
        'in_prize_zone', true
      ) as row_data,
      ranked.position
    from (
      select
        p.id as user_id,
        p.username,
        p.display_name,
        p.avatar_path,
        p.avatar_external_url,
        count(ck.item_id)::int as checkins,
        count(distinct d.id)::int as days_done,
        cp.joined_at,
        row_number() over (
          order by count(ck.item_id) desc, cp.joined_at asc, p.id asc
        )::int as position
      from public.challenge_participants cp
      join public.profiles p on p.id = cp.user_id
      left join public.challenge_checkins ck
        on ck.challenge_id = cp.challenge_id and ck.user_id = cp.user_id
      left join public.challenge_items i on i.id = ck.item_id
      left join public.challenge_days d on d.id = i.day_id
      where cp.challenge_id = target_challenge_id
        and (cp.status = 'active'
             or (cp.status = 'left' and cp.prize_result_locked))
      group by p.id, p.username, p.display_name, p.avatar_path,
               p.avatar_external_url, cp.joined_at
      having count(ck.item_id) > 0
    ) ranked
    where ranked.position <= coalesce(challenge_row.prize_winners_count, 0)
  ) rows;
  return jsonb_build_object(
    'ended', true,
    'winners_count', coalesce(challenge_row.prize_winners_count, 0),
    'winners', result
  );
end;
$$;

revoke all on function public.challenge_winners(uuid) from public, anon;
grant execute on function public.challenge_winners(uuid) to authenticated;

notify pgrst, 'reload schema';

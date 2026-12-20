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

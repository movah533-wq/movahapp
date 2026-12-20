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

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

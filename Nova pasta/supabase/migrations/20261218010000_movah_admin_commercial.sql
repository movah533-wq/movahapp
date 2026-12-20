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

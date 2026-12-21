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

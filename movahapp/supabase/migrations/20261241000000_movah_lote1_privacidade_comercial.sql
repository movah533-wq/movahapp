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

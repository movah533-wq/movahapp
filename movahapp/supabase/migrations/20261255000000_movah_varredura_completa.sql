-- ============================================================================
-- MOVAH — VARREDURA COMPLETA (auditoria 2026-12-21)
-- Corrige no banco: story/post_media/posts/comments imutáveis e na pasta
-- certa, snapshot anti-golpe do Pix manual, moderador sem comercial,
-- revogado não reativa sozinho, suspenso não publica evolução/Saúde/grupo,
-- capa de programa arquivado pra quem pagou, follow_accepted respeita
-- preferência, list_challenges sem vazar grupo/criador, desafio futuro sem
-- conteúdo/check-in antes do início, cortesia do admin validada, anúncios/
-- leads/cupons só pra destino publicado/ativo/não-exemplo (dia no fuso de
-- São Paulo) e pendente "já paguei" contando no limite e corrigindo endereço.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helpers novos
-- ----------------------------------------------------------------------------

-- Destino comercial vendável: publicado/ativo e nunca item de exemplo.
create or replace function public.sales_source_is_sellable(
  source_type_input text,
  source_id_input uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case source_type_input
    when 'challenge' then exists (
      select 1 from public.challenges c
      where c.id = source_id_input and c.status = 'published' and not c.is_example)
    when 'program' then exists (
      select 1 from public.training_programs p
      where p.id = source_id_input and p.status = 'published' and not p.is_example)
    when 'product' then exists (
      select 1 from public.products p
      where p.id = source_id_input and p.status = 'active' and not p.is_example)
    else false
  end;
$$;
revoke all on function public.sales_source_is_sellable(text, uuid) from public, anon;
grant execute on function public.sales_source_is_sellable(text, uuid) to authenticated;

-- Desafio já começou? (data no fuso de São Paulo; sem data = já vale)
create or replace function public.challenge_has_started(target_challenge_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select c.starts_on is null
        or c.starts_on <= (now() at time zone 'America/Sao_Paulo')::date
    from public.challenges c
    where c.id = target_challenge_id
  ), false);
$$;
revoke all on function public.challenge_has_started(uuid) from public, anon;
grant execute on function public.challenge_has_started(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 1) Story: 24h no máximo, mídia na pasta autor/story, imutável.
--    Moderação pode apagar (policy) e editar legenda/encurtar prazo;
--    ninguém troca mídia, autor, tipo, criação nem estica o prazo.
-- ----------------------------------------------------------------------------
create or replace function public.protect_story()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_at := now();
    end if;
    new.created_at := least(coalesce(new.created_at, now()), now());
    if split_part(new.storage_path, '/', 1) <> new.author_id::text
       or split_part(new.storage_path, '/', 2) <> new.id::text
       or split_part(new.storage_path, '/', 3) = '' then
      raise exception 'A mídia do story precisa estar na pasta do próprio autor.';
    end if;
    new.expires_at := least(
      coalesce(new.expires_at, new.created_at + interval '24 hours'),
      new.created_at + interval '24 hours'
    );
    if new.expires_at <= new.created_at then
      new.expires_at := new.created_at + interval '24 hours';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id
     or new.author_id is distinct from old.author_id
     or new.storage_path is distinct from old.storage_path
     or new.media_type is distinct from old.media_type
     or new.created_at is distinct from old.created_at then
    raise exception 'Story não pode ser alterado depois de publicado. Apague e publique outro.';
  end if;
  if new.expires_at > old.expires_at
     or new.expires_at > old.created_at + interval '24 hours' then
    raise exception 'O prazo do story não pode ser esticado: são 24 horas no máximo.';
  end if;
  if new.caption is distinct from old.caption
     and not public.is_moderator_or_admin() then
    raise exception 'Story não pode ser alterado depois de publicado. Apague e publique outro.';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_story() from public, anon, authenticated;

drop trigger if exists protect_story_trigger on public.stories;
create trigger protect_story_trigger
  before insert or update on public.stories
  for each row execute function public.protect_story();

-- ----------------------------------------------------------------------------
-- 2) post_media: pasta autor/post, tipo compatível, teto de 10 e nada de
--    trocar/adicionar mídia depois de curtida/comentário de outra pessoa.
--    Apagar mídia (autor/moderação) e apagar o post continuam valendo.
-- ----------------------------------------------------------------------------
create or replace function public.protect_post_media()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  post_row public.posts;
  engaged boolean;
begin
  if tg_op = 'UPDATE' and new.post_id is distinct from old.post_id then
    raise exception 'A mídia não pode mudar de publicação.';
  end if;

  select * into post_row from public.posts where id = new.post_id;
  if not found then
    raise exception 'Publicação não encontrada.';
  end if;

  if split_part(new.storage_path, '/', 1) <> post_row.author_id::text
     or split_part(new.storage_path, '/', 2) <> post_row.id::text
     or split_part(new.storage_path, '/', 3) = '' then
    raise exception 'A mídia precisa estar na pasta do autor e da publicação.';
  end if;
  if new.cover_path is not null
     and (split_part(new.cover_path, '/', 1) <> post_row.author_id::text
       or split_part(new.cover_path, '/', 2) <> post_row.id::text
       or split_part(new.cover_path, '/', 3) = '') then
    raise exception 'A capa precisa estar na pasta do autor e da publicação.';
  end if;

  if post_row.youtube_video_id is not null then
    raise exception 'Publicação do Movah Play por link do YouTube não recebe arquivo.';
  end if;
  if post_row.post_type = 'reel' and new.media_type <> 'video' then
    raise exception 'No Movah Play, a mídia precisa ser vídeo.';
  end if;

  engaged := exists (
      select 1 from public.likes l
      where l.post_id = post_row.id and l.user_id <> post_row.author_id
    ) or exists (
      select 1 from public.comments c
      where c.post_id = post_row.id and c.author_id <> post_row.author_id
    );
  if engaged then
    raise exception 'Esta publicação já recebeu curtida ou comentário de outra pessoa: a mídia não pode mais ser trocada nem adicionada. Apague a publicação se precisar.';
  end if;

  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('movah-post-media-' || new.post_id::text));
    if (select count(*) from public.post_media where post_id = new.post_id) >= 10 then
      raise exception 'Cada publicação aceita no máximo 10 mídias.';
    end if;
    if auth.uid() is not null then
      new.created_at := now();
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.protect_post_media() from public, anon, authenticated;

drop trigger if exists protect_post_media_trigger on public.post_media;
create trigger protect_post_media_trigger
  before insert or update on public.post_media
  for each row execute function public.protect_post_media();

-- ----------------------------------------------------------------------------
-- 3) posts.created_at imutável e nunca futuro; comments idem + identidade.
-- ----------------------------------------------------------------------------
create or replace function public.protect_post_created_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_at := now();
    end if;
    new.created_at := least(coalesce(new.created_at, now()), now());
  elsif new.created_at is distinct from old.created_at then
    raise exception 'A data de criação da publicação não pode ser alterada.';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_post_created_at() from public, anon, authenticated;

drop trigger if exists protect_post_created_at_trigger on public.posts;
create trigger protect_post_created_at_trigger
  before insert or update on public.posts
  for each row execute function public.protect_post_created_at();

create or replace function public.protect_comment_identity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_at := now();
    end if;
    new.created_at := least(coalesce(new.created_at, now()), now());
  elsif new.post_id is distinct from old.post_id
     or new.author_id is distinct from old.author_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Comentário não pode mudar de publicação, autor nem data.';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_comment_identity() from public, anon, authenticated;

drop trigger if exists protect_comment_identity_trigger on public.comments;
create trigger protect_comment_identity_trigger
  before insert or update on public.comments
  for each row execute function public.protect_comment_identity();

-- ----------------------------------------------------------------------------
-- 4) Snapshot anti-golpe: toda solicitação Pix manual grava, na criação,
--    o WhatsApp de vendas e o recebedor do Pix das configurações validadas.
--    Vale para loja, programa e desafio, venha de onde vier o insert.
-- ----------------------------------------------------------------------------
create or replace function public.fill_manual_pix_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  settings public.platform_settings;
begin
  if new.provider = 'manual_whatsapp' then
    settings := public.require_sales_settings();
    new.sales_whatsapp_number_snapshot := settings.sales_whatsapp_number;
    new.pix_recipient_name_snapshot := settings.pix_recipient_name;
  end if;
  return new;
end;
$$;
revoke all on function public.fill_manual_pix_snapshot() from public, anon, authenticated;

drop trigger if exists fill_manual_pix_snapshot_trigger on public.payments;
create trigger fill_manual_pix_snapshot_trigger
  before insert on public.payments
  for each row execute function public.fill_manual_pix_snapshot();

-- ----------------------------------------------------------------------------
-- 12) Check-in antes do início: erro claro em pt-BR (a policy também trava).
-- ----------------------------------------------------------------------------
create or replace function public.protect_challenge_checkin_start()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  starts_on_value date;
begin
  select c.starts_on into starts_on_value
  from public.challenges c where c.id = new.challenge_id;
  if starts_on_value is not null
     and starts_on_value > (now() at time zone 'America/Sao_Paulo')::date
     and not public.is_platform_admin() then
    raise exception 'Este desafio ainda não começou. O conteúdo e o check-in abrem em %.',
      to_char(starts_on_value, 'DD/MM/YYYY');
  end if;
  return new;
end;
$$;
revoke all on function public.protect_challenge_checkin_start() from public, anon, authenticated;

drop trigger if exists protect_challenge_checkin_start_trigger on public.challenge_checkins;
create trigger protect_challenge_checkin_start_trigger
  before insert on public.challenge_checkins
  for each row execute function public.protect_challenge_checkin_start();

CREATE OR REPLACE FUNCTION public.is_commercial_moderation_action(action_input text, target_type_input text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(target_type_input, '') in (
           'payment', 'order', 'platform_settings',
           'program', 'product', 'product_category', 'product_variant',
           'challenge', 'ad_creative', 'coupon', 'sales_lead'
         )
      or coalesce(action_input, '') in (
           'create_coupon', 'update_sales_lead', 'notify_sales_lead',
           'create_challenge', 'update_challenge', 'delete_challenge',
           'create_ad_creative', 'update_ad_creative', 'delete_ad_creative',
           'challenge_add_participant', 'challenge_remove_participant'
         )
      or coalesce(action_input, '') ~ '(pix|refund|commerce|sales_settings|order_fulfillment|shipping_agreed)';
$function$;

CREATE OR REPLACE FUNCTION public.notify_follow()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    select new.follower_id, new.following_id, 'follow_accepted', 'profile', new.following_id, 'aceitou sua solicitação para seguir.'
    where coalesce((select notify_follows from public.user_settings where user_id = new.follower_id), true);
  end if;
  return new;
end;
$function$;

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

CREATE OR REPLACE FUNCTION public.assert_pending_request_limit(target_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    and (buyer_paid_reported_at is not null or pix_expires_at is null or pix_expires_at > now());

  if pending_count >= pending_limit then
    raise exception 'Você já tem % solicitações aguardando Pix (limite da Movah). Conclua, cancele em Minhas compras ou aguarde expirar para fazer outra.', pending_limit;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_my_order_shipping_address(target_order_id uuid, shipping_address_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if target_order.expires_at is not null and target_order.expires_at <= now()
     and not exists (
       select 1 from public.payments p
       where p.order_id = target_order.id
         and p.provider = 'manual_whatsapp'
         and p.status = 'pending'
         and p.buyer_paid_reported_at is not null
     ) then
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
$function$;

CREATE OR REPLACE FUNCTION public.join_challenge_group(target_challenge_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_platform_admin() and not public.current_user_active() then
    raise exception 'Conta suspensa não entra no grupo do desafio.';
  end if;
  if not (public.is_platform_admin() or public.is_challenge_participant(target_challenge_id)) then
    raise exception 'O grupo é só para quem está no desafio.';
  end if;
  return public.sync_challenge_group_member(target_challenge_id, auth.uid(), true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.join_free_challenge(target_challenge_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if exists (
    select 1 from public.challenge_participants cp
    where cp.challenge_id = challenge_row.id
      and cp.user_id = auth.uid()
      and cp.status <> 'active'
  ) then
    raise exception 'Sua entrada neste desafio foi encerrada pela Movah e não pode ser reativada por aqui. Fale com a Movah se achar que foi engano.';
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_challenge_participant(target_challenge_id uuid, target_user_id uuid, make_active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  challenge_title text;
  challenge_row public.challenges;
  already_active boolean;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode mexer nos participantes.';
  end if;
  select * into challenge_row from public.challenges where id = target_challenge_id for share;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  challenge_title := challenge_row.title;
  if not exists (select 1 from public.profiles where id = target_user_id and is_suspended = false) then
    raise exception 'Pessoa não encontrada ou suspensa.';
  end if;

  if make_active then
    already_active := exists (
      select 1 from public.challenge_participants cp
      where cp.challenge_id = target_challenge_id
        and cp.user_id = target_user_id and cp.status = 'active'
    );
    if not already_active then
      if not public.challenge_is_adult(target_user_id) then
        raise exception 'Os desafios são para maiores de 18 anos: esta pessoa ainda não confirmou a maioridade na conta.';
      end if;
      if challenge_row.status <> 'published' then
        raise exception 'Só dá para colocar participante em desafio publicado.';
      end if;
      if challenge_row.ends_on is not null
         and (now() at time zone 'America/Sao_Paulo')::date > challenge_row.ends_on then
        raise exception 'Este desafio já terminou e não aceita novas entradas.';
      end if;
      perform pg_advisory_xact_lock(hashtext('movah-challenge-' || target_challenge_id::text));
      if challenge_row.max_participants is not null
         and public.challenge_spots_taken(target_challenge_id) >= challenge_row.max_participants then
        raise exception 'As vagas deste desafio acabaram.';
      end if;
    end if;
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
$function$;

CREATE OR REPLACE FUNCTION public.list_challenges()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.get_ads(placement_input text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result jsonb;
begin
  if auth.uid() is null or not public.current_user_active() then
    return '[]'::jsonb;
  end if;
  if placement_input not in ('feed','stories','global') then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(row_data order by sort_score desc, sort_created desc), '[]'::jsonb)
    into result
  from (
    select
      ((to_jsonb(a)
        - 'audience_gender' - 'audience_age_min' - 'audience_age_max'
        - 'related_type' - 'related_id')
        || jsonb_build_object(
        'destination_title', public.sales_source_title(a.destination_type, a.destination_id),
        'impressions_today', (
          select count(*) from public.ad_events e
          where e.creative_id = a.id and e.user_id = auth.uid()
            and e.kind = 'impression'
            and e.created_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
        )
      )) as row_data,
      public.sales_interest_score(
        auth.uid(), a.destination_type, a.destination_id, a.related_type, a.related_id
      ) as sort_score,
      a.created_at as sort_created
    from public.ad_creatives a
    where a.is_active
      and placement_input = any(a.placements)
      and (a.starts_at is null or a.starts_at <= now())
      and (a.ends_at is null or a.ends_at > now())
      and public.sales_source_is_sellable(a.destination_type, a.destination_id)
      and public.audience_matches(
        auth.uid(), a.audience_gender, a.audience_age_min, a.audience_age_max)
      and public.item_audience_matches(auth.uid(), a.destination_type, a.destination_id)
      and not public.user_already_has_source(auth.uid(), a.destination_type, a.destination_id)
      and (
        select count(*) from public.ad_events e
        where e.creative_id = a.id and e.user_id = auth.uid()
          and e.kind = 'impression'
          and e.created_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
      ) < a.max_impressions_per_day
      and not exists (
        select 1 from public.ad_events e
        where e.creative_id = a.id and e.user_id = auth.uid()
          and e.kind = 'dismiss'
          and e.created_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
      )
  ) rows;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_ad_event(creative_id_input uuid, placement_input text, kind_input text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if not found
     or not creative.is_active
     or not (placement_input = any(creative.placements))
     or (creative.starts_at is not null and creative.starts_at > now())
     or (creative.ends_at is not null and creative.ends_at <= now())
     or not public.sales_source_is_sellable(creative.destination_type, creative.destination_id) then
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
$function$;

CREATE OR REPLACE FUNCTION public.record_sales_interest(source_type_input text, source_id_input uuid, creative_id_input uuid DEFAULT NULL::uuid, event_kind_input text DEFAULT 'view'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     or not public.sales_source_is_sellable(source_type_input, source_id_input) then
    return jsonb_build_object('lead', false);
  end if;
  if creative_id_input is not null and not exists (
    select 1 from public.ad_creatives a
    where a.id = creative_id_input
      and a.destination_type = source_type_input
      and a.destination_id = source_id_input
  ) then
    creative_id_input := null;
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_coupon(discount_type_input text, discount_value_input integer, target_type_input text DEFAULT 'any'::text, target_id_input uuid DEFAULT NULL::uuid, target_user_id uuid DEFAULT NULL::uuid, lead_id_input uuid DEFAULT NULL::uuid, valid_days_input integer DEFAULT 7, code_input text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     and not public.sales_source_is_sellable(target_type_input, target_id_input) then
    raise exception 'Destino do cupom não está publicado/ativo (ou é item de exemplo). Publique o destino antes de criar o cupom.';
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

  if target_type_input <> 'any'
     and not public.sales_source_is_sellable(target_type_input, target_id_input) then
    raise exception 'Destino do cupom não está publicado/ativo (ou é item de exemplo). Publique o destino antes de criar o cupom.';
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
    if lead_row.last_notified_at is null
       or lead_row.last_notified_at <= now() - interval '1 hour' then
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
$function$;

-- ----------------------------------------------------------------------------
-- 8) Conta suspensa: não publica evolução (update), não escreve na Saúde.
--    (Insert de evolução já exigia conta ativa; grupo do desafio é na
--    função join_challenge_group acima. Apagar o próprio dado continua.)
-- ----------------------------------------------------------------------------
drop policy if exists evolution_update_own on public.evolution_entries;
create policy evolution_update_own on public.evolution_entries
  for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.current_user_active());

drop policy if exists health_profiles_own_insert on public.health_profiles;
create policy health_profiles_own_insert on public.health_profiles
  for insert
  with check (user_id = auth.uid() and public.current_user_active()
              and public.has_active_health_consent());

drop policy if exists health_profiles_own_update on public.health_profiles;
create policy health_profiles_own_update on public.health_profiles
  for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.current_user_active()
              and public.has_active_health_consent());

drop policy if exists health_water_logs_own_insert on public.health_water_logs;
create policy health_water_logs_own_insert on public.health_water_logs
  for insert
  with check (user_id = auth.uid() and public.current_user_active()
              and public.has_active_health_consent());

drop policy if exists health_vacuum_sessions_own_insert on public.health_vacuum_sessions;
create policy health_vacuum_sessions_own_insert on public.health_vacuum_sessions
  for insert
  with check (user_id = auth.uid() and public.current_user_active()
              and public.has_active_health_consent());

-- ----------------------------------------------------------------------------
-- 12) Conteúdo do desafio só a partir da data de início (admin vê tudo).
--     Entrada/compra continuam como pré-venda.
-- ----------------------------------------------------------------------------
drop policy if exists challenge_days_select on public.challenge_days;
create policy challenge_days_select on public.challenge_days
  for select
  using (
    public.is_platform_admin()
    or (
      public.challenge_has_started(challenge_id)
      and (
        public.is_challenge_participant(challenge_id)
        or exists (
          select 1 from public.challenges c
          where c.id = challenge_days.challenge_id and c.status = 'published'
        )
      )
    )
  );

drop policy if exists challenge_items_select on public.challenge_items;
create policy challenge_items_select on public.challenge_items
  for select
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.challenge_days d
      where d.id = challenge_items.day_id
        and public.is_challenge_participant(d.challenge_id)
        and public.challenge_has_started(d.challenge_id)
    )
  );

drop policy if exists challenge_checkins_insert_own on public.challenge_checkins;
create policy challenge_checkins_insert_own on public.challenge_checkins
  for insert
  with check (
    user_id = auth.uid()
    and public.current_user_active()
    and public.is_challenge_participant(challenge_id)
    and public.challenge_has_started(challenge_id)
    and exists (
      select 1
      from public.challenge_items i
      join public.challenge_days d on d.id = i.day_id
      where i.id = challenge_checkins.item_id
        and d.challenge_id = challenge_checkins.challenge_id
    )
  );

-- 6) sales_leads: a policy de leitura própria FICA de propósito — a tela
--    de exportação dos próprios dados (LGPD, lib/exportData.ts) lê a ficha
--    do próprio usuário. Sem ela, a exportação viria vazia nessa seção.
--    Nenhuma outra tela de usuário lê sales_leads (só Admin, via policy
--    de admin). Registrado aqui para a próxima auditoria não reabrir.
comment on policy sales_leads_select_own on public.sales_leads is
  'Leitura da própria ficha para a exportação LGPD dos próprios dados (lib/exportData.ts). Não remover sem mudar a exportação.';

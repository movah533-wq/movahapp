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

-- Movah — correção da quebra geral de publicação (2026-12-21).
--
-- Causa: o app envia a mídia ANTES de criar a publicação (pra ninguém
-- ver post sem foto), mas storage_can_write exigia que a linha do post
-- já existisse na pasta post-media/{autor}/{post}/arquivo. Resultado:
-- TODO mundo — admin e conta comum — recebia erro de permissão (RLS)
-- ao publicar foto, carrossel ou vídeo enviado. Story e Movah Play
-- por link do YouTube não passavam por essa regra.
--
-- Correção: na própria pasta, com o segundo trecho sendo um uuid
-- (id da publicação que está nascendo), a pessoa ativa pode enviar,
-- trocar e apagar a mídia. Igual ao story-media. A leitura continua
-- travada: storage_can_read só libera se o post existir e a pessoa
-- puder vê-lo, então arquivo órfão na própria pasta não vaza pra
-- ninguém. Quem pode publicar o quê (temporário/fixo/Movah Play)
-- continua travado no trigger protect_post_publication.

create or replace function public.storage_can_write(bucket text, object_name text)
returns boolean language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
begin
  if auth.uid() is null or not public.current_user_active() then return false; end if;
  if bucket in ('avatars','evolution-media') then
    return public.safe_uuid(parts[1]) = auth.uid();
  elsif bucket = 'post-media' then
    -- Mídia sobe antes da linha do post existir: basta ser a pasta da
    -- própria pessoa e o id da publicação ser um uuid válido.
    return public.safe_uuid(parts[1]) = auth.uid()
      and public.safe_uuid(parts[2]) is not null;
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

notify pgrst, 'reload schema';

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

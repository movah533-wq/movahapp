-- Movah: curadoria externa (vídeos do YouTube selecionados pela Movah)
-- fica só no Movah Play — não enche o feed nem a grade do Explorar.
-- Decisão do dono em 2026-12-21: "quando a Movah postar não precisa
-- colocar no feed". Vídeo curto normal de pessoa autorizada não muda.

alter table public.posts
  add column if not exists is_external_curation boolean not null default false;

-- Marca a leva já publicada (perfil oficial @movah, legenda de curadoria).
update public.posts
set is_external_curation = true
where youtube_video_id is not null
  and post_type = 'reel'
  and caption like 'Curadoria externa ·%'
  and author_id = (select id from public.profiles where username = 'movah');

-- Levas futuras com a mesma legenda nascem marcadas, sem depender de
-- quem cadastra lembrar da coluna.
create or replace function public.mark_external_curation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.youtube_video_id is not null
     and new.post_type = 'reel'
     and new.caption like 'Curadoria externa ·%' then
    new.is_external_curation := true;
  end if;
  return new;
end;
$$;

revoke all on function public.mark_external_curation() from public, anon, authenticated;

drop trigger if exists mark_external_curation_trigger on public.posts;
create trigger mark_external_curation_trigger
  before insert or update of caption, youtube_video_id, post_type on public.posts
  for each row execute function public.mark_external_curation();

create index if not exists posts_external_curation_idx
  on public.posts (is_external_curation, created_at desc);

notify pgrst, 'reload schema';

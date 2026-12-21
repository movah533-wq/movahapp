-- Movah Play por link do YouTube (decisão do dono em 2026-12-21).
-- O vídeo curto pode ficar no YouTube (Shorts): a Movah guarda só o
-- código do vídeo e toca pela incorporação oficial, sem ocupar o
-- armazenamento da Movah. Vídeo enviado direto continua como estava.

alter table public.posts
  add column if not exists youtube_video_id text;

comment on column public.posts.youtube_video_id is
  'Código do vídeo no YouTube quando o Movah Play é por link; o arquivo fica no YouTube.';

-- Só código válido de vídeo, e só em Movah Play.
alter table public.posts
  drop constraint if exists posts_youtube_video_id_check;
alter table public.posts
  add constraint posts_youtube_video_id_check
  check (
    youtube_video_id is null
    or (post_type = 'reel' and youtube_video_id ~ '^[A-Za-z0-9_-]{11}$')
  );

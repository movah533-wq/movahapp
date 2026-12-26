-- ============================================================
-- Movah — Plataforma de videoaulas (2026-12-26)
-- Desafio e programa viram área focada de aulas: cronograma em
-- dias/módulos, videoaulas em sequência (arquivo ou YouTube
-- conferido), capa da aula, progresso e continuar de onde parou.
-- Acesso continua o mesmo: gratuito libera ao entrar; pago só
-- depois do Pix manual confirmado pela administração. Antes
-- disso, só a vitrine. As regras de leitura já existentes
-- (participante/matriculado/admin) valem para as colunas novas,
-- porque a proteção é por linha nas tabelas de conteúdo.
-- ============================================================

alter table public.challenge_items
  add column if not exists youtube_video_id text
    check (youtube_video_id is null or youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  add column if not exists duration_seconds int
    check (duration_seconds is null or duration_seconds >= 0);

comment on column public.challenge_items.youtube_video_id is
  'Videoaula por link do YouTube conferido (só o código; reprodução pela incorporação oficial).';

alter table public.program_lesson_contents
  add column if not exists youtube_video_id text
    check (youtube_video_id is null or youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  add column if not exists cover_path text;

comment on column public.program_lesson_contents.youtube_video_id is
  'Videoaula por link do YouTube conferido (só o código; reprodução pela incorporação oficial).';
comment on column public.program_lesson_contents.cover_path is
  'Capa da aula no bucket program-media, mesma regra de leitura do conteúdo.';

alter table public.challenge_items
  add column if not exists youtube_channel text;
alter table public.program_lesson_contents
  add column if not exists youtube_channel text;

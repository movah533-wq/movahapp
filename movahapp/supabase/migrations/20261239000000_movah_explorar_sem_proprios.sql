-- Movah: Explorar sem as próprias publicações também nas hashtags.
-- A contagem de assuntos ignora posts do próprio usuário logado e
-- posts temporários já vencidos, igual à grade/busca do Explorar.
create or replace function public.trending_hashtags(p_limit integer default 10)
returns table (name text, post_count bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select h.name, count(*)::bigint as post_count
  from public.post_hashtags ph
  join public.hashtags h on h.id = ph.hashtag_id
  join public.posts p on p.id = ph.post_id
  where p.author_id <> auth.uid()
    and (p.expires_at is null or p.expires_at > now())
  group by h.name
  order by post_count desc, h.name asc
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

revoke all on function public.trending_hashtags(integer) from public;
revoke all on function public.trending_hashtags(integer) from anon;
grant execute on function public.trending_hashtags(integer) to authenticated;

notify pgrst, 'reload schema';

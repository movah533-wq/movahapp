-- Busca de pessoas sem tropeçar em acento/caixa: "rafael" acha
-- "Rafael Ponticelli", "joao" acha "João". SECURITY INVOKER: a RLS de
-- profiles continua valendo (perfil privado aparece na busca, só o
-- conteúdo é privado; suspenso/bloqueado segue escondido pela policy).

create or replace function public.fold_search_text(value text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(translate(
    coalesce(value, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñýÿÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝ',
    'aaaaaeeeeiiiiooooouuuucnyyAAAAAEEEEIIIIOOOOOUUUUCNY'
  ));
$$;

create or replace function public.search_profiles(term text, max_results integer default 40)
returns setof public.profiles
language sql
stable
security invoker
set search_path = public
as $$
  with cleaned as (
    select public.fold_search_text(regexp_replace(trim(coalesce(term, '')), '^@', '')) as needle
  ),
  pattern as (
    select '%' || replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_') || '%' as like_pattern,
           needle
    from cleaned
  )
  select p.*
  from public.profiles p, pattern
  where pattern.needle = ''
     or public.fold_search_text(p.username) like pattern.like_pattern escape '\'
     or public.fold_search_text(p.display_name) like pattern.like_pattern escape '\'
  order by
    case
      when pattern.needle <> '' and public.fold_search_text(p.username) = pattern.needle then 0
      when pattern.needle <> '' and public.fold_search_text(p.username) like replace(replace(replace(pattern.needle, '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\' then 1
      when pattern.needle <> '' and public.fold_search_text(p.display_name) like replace(replace(replace(pattern.needle, '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\' then 2
      else 3
    end,
    p.created_at desc
  limit greatest(1, least(coalesce(max_results, 40), 80));
$$;

revoke all on function public.search_profiles(text, integer) from public;
grant execute on function public.search_profiles(text, integer) to authenticated;
grant execute on function public.fold_search_text(text) to authenticated;

notify pgrst, 'reload schema';
grant execute on function public.search_profiles(text, integer) to service_role;
grant execute on function public.fold_search_text(text) to service_role;

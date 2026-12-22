-- Quem viu o story: o autor nunca conta como visualização do
-- próprio story (nem pela API) e a lista continua só do autor.
delete from public.story_views sv
using public.stories s
where s.id = sv.story_id and s.author_id = sv.viewer_id;

drop policy if exists story_views_insert_own on public.story_views;
create policy story_views_insert_own on public.story_views for insert to authenticated
  with check (
    viewer_id = auth.uid()
    and public.can_view_story(story_id)
    and not exists (
      select 1 from public.stories s
      where s.id = story_views.story_id and s.author_id = auth.uid()
    )
  );

notify pgrst, 'reload schema';

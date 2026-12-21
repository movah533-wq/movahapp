-- Movah: curtidas em stories
-- Migration aditiva e idempotente: pode rodar em projeto que já tem o banco completo.
-- No Supabase: SQL Editor -> New query -> colar este arquivo inteiro -> Run.

create table if not exists public.story_likes (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

create index if not exists story_likes_story_idx on public.story_likes (story_id);

alter table public.story_likes enable row level security;

-- Permissões explícitas da tabela (sem depender do padrão do projeto).
grant select, insert, delete on public.story_likes to authenticated;
grant all on public.story_likes to service_role;

drop policy if exists story_likes_select on public.story_likes;
create policy story_likes_select on public.story_likes for select to authenticated
  using (public.can_view_story(story_id));

drop policy if exists story_likes_insert_own on public.story_likes;
create policy story_likes_insert_own on public.story_likes for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.current_user_active()
    and public.can_view_story(story_id)
    and not exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = auth.uid()
    )
  );

drop policy if exists story_likes_delete_own on public.story_likes;
create policy story_likes_delete_own on public.story_likes for delete to authenticated
  using (user_id = auth.uid());

-- Notificação ao autor sem derrubar a curtida: qualquer falha aqui
-- é engolida e a curtida continua valendo.
create or replace function public.notify_story_like()
returns trigger language plpgsql security definer set search_path = public as $$
declare target_author uuid;
begin
  begin
    select author_id into target_author from public.stories where id = new.story_id;
    if target_author is not null and target_author <> new.user_id then
      insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
      select target_author, new.user_id, 'like', 'story', new.story_id, 'curtiu seu story.'
      where coalesce((select notify_likes from public.user_settings where user_id = target_author), true);
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists notify_story_like_trigger on public.story_likes;
create trigger notify_story_like_trigger after insert on public.story_likes
  for each row execute function public.notify_story_like();

-- Faz a API reconhecer a tabela/policies na hora.
notify pgrst, 'reload schema';

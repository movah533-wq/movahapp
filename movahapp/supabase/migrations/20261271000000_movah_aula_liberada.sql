-- ============================================================
-- Movah — Aula liberada / chamada (2026-12-26)
-- Desafio e programa: cronograma e aulas só aparecem depois de
-- participar (gratuito entra na hora; pago só com pagamento
-- confirmado na administração). Antes disso, vitrine + UMA
-- videoaula liberada (chamada/primeira aula grátis), escolhida
-- no Admin; por padrão, a primeira videoaula.
-- ============================================================

alter table public.challenge_items
  add column if not exists is_preview boolean not null default false;

comment on column public.challenge_items.is_preview is
  'Videoaula de chamada liberada antes de entrar no desafio (uma por desafio).';

-- Normaliza prévias antigas: só videoaula, uma por programa
-- (fica a primeira), e garante uma por desafio/programa que
-- tenha videoaula.
update public.program_lessons set is_preview = false
 where is_preview and lesson_type <> 'video';

with ranked as (
  select l.id,
         row_number() over (
           partition by m.program_id
           order by m.position, l.position, l.created_at
         ) as rn
    from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
   where l.is_preview
)
update public.program_lessons l set is_preview = false
  from ranked r where r.id = l.id and r.rn > 1;

with first_video as (
  select distinct on (m.program_id) l.id
    from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
   where l.lesson_type = 'video'
     and not exists (
       select 1 from public.program_lessons p
       join public.program_modules pm on pm.id = p.module_id
       where pm.program_id = m.program_id and p.is_preview
     )
   order by m.program_id, m.position, l.position, l.created_at
)
update public.program_lessons l set is_preview = true
  from first_video f where f.id = l.id;

with first_video as (
  select distinct on (d.challenge_id) i.id
    from public.challenge_items i
    join public.challenge_days d on d.id = i.day_id
   where i.item_type = 'video'
   order by d.challenge_id, d.day_number, i.position, i.created_at
)
update public.challenge_items i set is_preview = true
  from first_video f where f.id = i.id;

-- Só videoaula pode ser a liberada.
alter table public.challenge_items
  drop constraint if exists challenge_items_preview_video_check;
alter table public.challenge_items
  add constraint challenge_items_preview_video_check
  check (not is_preview or item_type = 'video');
alter table public.program_lessons
  drop constraint if exists program_lessons_preview_video_check;
alter table public.program_lessons
  add constraint program_lessons_preview_video_check
  check (not is_preview or lesson_type = 'video');

-- Uma liberada por desafio/programa: marcar outra troca; a
-- primeira videoaula criada já nasce liberada se não houver
-- nenhuma; excluir/desmarcar a liberada promove a primeira.
create or replace function public.enforce_challenge_preview()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target_challenge uuid;
begin
  select challenge_id into target_challenge
    from public.challenge_days where id = new.day_id;
  if target_challenge is null then return new; end if;
  if new.is_preview then
    update public.challenge_items i set is_preview = false
      from public.challenge_days d
     where d.id = i.day_id and d.challenge_id = target_challenge
       and i.id <> new.id and i.is_preview;
  elsif tg_op = 'INSERT' and new.item_type = 'video' and not exists (
    select 1 from public.challenge_items i
    join public.challenge_days d on d.id = i.day_id
    where d.challenge_id = target_challenge and i.is_preview
  ) then
    new.is_preview := true;
  end if;
  return new;
end;
$$;

create or replace function public.promote_challenge_preview()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target_challenge uuid;
  next_id uuid;
begin
  if tg_op = 'UPDATE' and not (old.is_preview and not new.is_preview) then
    return new;
  end if;
  if tg_op = 'DELETE' and not old.is_preview then return old; end if;
  select challenge_id into target_challenge
    from public.challenge_days
   where id = case when tg_op = 'DELETE' then old.day_id else new.day_id end;
  if target_challenge is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if exists (
    select 1 from public.challenge_items i
    join public.challenge_days d on d.id = i.day_id
    where d.challenge_id = target_challenge and i.is_preview
  ) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  select i.id into next_id
    from public.challenge_items i
    join public.challenge_days d on d.id = i.day_id
   where d.challenge_id = target_challenge and i.item_type = 'video'
   order by d.day_number, i.position, i.created_at
   limit 1;
  if next_id is not null then
    update public.challenge_items set is_preview = true where id = next_id;
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists challenge_items_preview_enforce on public.challenge_items;
create trigger challenge_items_preview_enforce
  before insert or update of is_preview, item_type, day_id
  on public.challenge_items
  for each row execute function public.enforce_challenge_preview();
drop trigger if exists challenge_items_preview_promote on public.challenge_items;
create trigger challenge_items_preview_promote
  after update of is_preview or delete
  on public.challenge_items
  for each row execute function public.promote_challenge_preview();

create or replace function public.enforce_program_preview()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target_program uuid;
begin
  select program_id into target_program
    from public.program_modules where id = new.module_id;
  if target_program is null then return new; end if;
  if new.is_preview then
    update public.program_lessons l set is_preview = false
      from public.program_modules m
     where m.id = l.module_id and m.program_id = target_program
       and l.id <> new.id and l.is_preview;
  elsif tg_op = 'INSERT' and new.lesson_type = 'video' and not exists (
    select 1 from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
    where m.program_id = target_program and l.is_preview
  ) then
    new.is_preview := true;
  end if;
  return new;
end;
$$;

create or replace function public.promote_program_preview()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target_program uuid;
  next_id uuid;
begin
  if tg_op = 'UPDATE' and not (old.is_preview and not new.is_preview) then
    return new;
  end if;
  if tg_op = 'DELETE' and not old.is_preview then return old; end if;
  select program_id into target_program
    from public.program_modules
   where id = case when tg_op = 'DELETE' then old.module_id else new.module_id end;
  if target_program is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if exists (
    select 1 from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
    where m.program_id = target_program and l.is_preview
  ) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  select l.id into next_id
    from public.program_lessons l
    join public.program_modules m on m.id = l.module_id
   where m.program_id = target_program and l.lesson_type = 'video'
   order by m.position, l.position, l.created_at
   limit 1;
  if next_id is not null then
    update public.program_lessons set is_preview = true where id = next_id;
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists program_lessons_preview_enforce on public.program_lessons;
create trigger program_lessons_preview_enforce
  before insert or update of is_preview, lesson_type, module_id
  on public.program_lessons
  for each row execute function public.enforce_program_preview();
drop trigger if exists program_lessons_preview_promote on public.program_lessons;
create trigger program_lessons_preview_promote
  after update of is_preview or delete
  on public.program_lessons
  for each row execute function public.promote_program_preview();

-- ------------------------------------------------------------
-- Leitura: cronograma (dias/módulos) e títulos das aulas só
-- pra quem entrou (ou admin). Quem não entrou lê apenas a
-- videoaula liberada de desafio/programa publicado.
-- ------------------------------------------------------------

-- Ajudantes (security definer): a policy não pode consultar
-- dias/módulos direto, porque a leitura deles agora é fechada
-- pra quem não entrou — a prévia sumiria junto.
create or replace function public.challenge_day_is_published(target_day_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.challenge_days d
    join public.challenges c on c.id = d.challenge_id
    where d.id = target_day_id and c.status = 'published'
  );
$$;
revoke all on function public.challenge_day_is_published(uuid) from public, anon;
grant execute on function public.challenge_day_is_published(uuid) to authenticated;

create or replace function public.program_module_is_published(target_module_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.program_modules m
    join public.training_programs p on p.id = m.program_id
    where m.id = target_module_id and p.status = 'published'
  );
$$;
revoke all on function public.program_module_is_published(uuid) from public, anon;
grant execute on function public.program_module_is_published(uuid) to authenticated;

create or replace function public.program_id_of_module(target_module_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select program_id from public.program_modules where id = target_module_id;
$$;
revoke all on function public.program_id_of_module(uuid) from public, anon;
grant execute on function public.program_id_of_module(uuid) to authenticated;

create or replace function public.challenge_id_of_day(target_day_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select challenge_id from public.challenge_days where id = target_day_id;
$$;
revoke all on function public.challenge_id_of_day(uuid) from public, anon;
grant execute on function public.challenge_id_of_day(uuid) to authenticated;

drop policy if exists challenge_days_select on public.challenge_days;
create policy challenge_days_select on public.challenge_days
  for select
  using (
    public.is_platform_admin()
    or (
      public.challenge_has_started(challenge_id)
      and public.is_challenge_participant(challenge_id)
    )
  );

drop policy if exists challenge_items_select on public.challenge_items;
create policy challenge_items_select on public.challenge_items
  for select
  using (
    public.is_platform_admin()
    or (
      public.is_challenge_participant(public.challenge_id_of_day(day_id))
      and public.challenge_has_started(public.challenge_id_of_day(day_id))
    )
    or (is_preview and public.challenge_day_is_published(day_id))
  );

drop policy if exists program_modules_select on public.program_modules;
create policy program_modules_select on public.program_modules
  for select to authenticated
  using (
    public.is_platform_admin()
    or public.has_program_access(program_id)
  );

drop policy if exists program_lessons_select on public.program_lessons;
create policy program_lessons_select on public.program_lessons
  for select to authenticated
  using (
    public.is_platform_admin()
    or public.has_program_access(public.program_id_of_module(module_id))
    or (is_preview and public.program_module_is_published(module_id))
  );

-- Mídia da aula liberada do desafio (arquivo/capa/foto) também
-- abre pra quem ainda não entrou; o resto continua fechado.
-- (storage_can_read recriada da versão atual, só com o ramo
-- da aula liberada a mais em challenges/items.)
create or replace function public.storage_can_read(bucket text, object_name text)
returns boolean
language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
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
      if parts[3] in ('cover', 'prize') then
        return public.safe_uuid(parts[2]) is not null and exists (
          select 1 from public.challenges c
          where c.id = public.safe_uuid(parts[2])
            and (c.status = 'published' or public.is_challenge_participant(c.id))
        );
      elsif parts[3] = 'items' then
        return public.safe_uuid(parts[2]) is not null and (
          (public.is_challenge_participant(public.safe_uuid(parts[2]))
            and public.challenge_has_started(public.safe_uuid(parts[2])))
          or exists (
            select 1 from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            join public.challenges c on c.id = d.challenge_id
            where i.id = public.safe_uuid(parts[4])
              and d.challenge_id = public.safe_uuid(parts[2])
              and i.is_preview and c.status = 'published'
          )
        );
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
$$;

notify pgrst, 'reload schema';

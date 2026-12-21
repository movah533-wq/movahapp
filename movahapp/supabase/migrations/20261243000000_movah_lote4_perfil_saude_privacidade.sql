-- ============================================================
-- Movah — Lote 4: perfil/evolução/Saúde/privacidade (2026-12-21)
--
-- 1) Evolução "pública" de perfil privado: só seguidores aceitos
--    enquanto o perfil estiver privado (antes, qualquer pessoa
--    logada lia registro público de perfil privado). Privado
--    continua só do dono, sem bypass de admin/moderador.
-- 2) Validação da evolução no banco: data não futura e medidas
--    só nas chaves conhecidas, com valores plausíveis.
-- 3) Excluir evolução (um registro ou todos) de forma atômica:
--    apaga a linha e enfileira a foto na media_cleanup_queue na
--    mesma operação — a tela só confirma depois disso.
-- 4) Saúde: ano de nascimento (birth_year) pra idade da conta
--    não envelhecer errado; age_years fica como legado.
--
-- NÃO apaga user_settings.show_evolution_to_followers agora:
-- o código em produção ainda grava essa coluna ao salvar
-- configurações. Apagar a coluna só depois de publicar o
-- código do Lote 4 (que não usa mais a config morta).
--
-- Idempotente: pode rodar de novo sem duplicar nada.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Evolução pública x perfil privado
-- ------------------------------------------------------------
create or replace function public.can_view_evolution(target_entry_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evolution_entries e
    join public.profiles owner on owner.id = e.user_id
    where e.id = target_entry_id
      and (
        -- Registro privado: somente o dono. Nem admin, nem moderador.
        e.user_id = auth.uid()
        or (
          e.visibility = 'public'
          and public.can_view_basic_profile(e.user_id)
          -- Perfil privado: "público" continua só para seguidor aceito.
          and (
            owner.is_private = false
            or exists (
              select 1 from public.follows f
              where f.follower_id = auth.uid()
                and f.following_id = e.user_id
                and f.status = 'accepted'
            )
          )
        )
        or (
          e.visibility = 'followers'
          and not public.is_blocked_between(auth.uid(), e.user_id)
          and exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = e.user_id
              and f.status = 'accepted'
          )
        )
      )
  );
$$;

-- ------------------------------------------------------------
-- 2) Validação da evolução no banco
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'evolution_recorded_on_sane'
      and conrelid = 'public.evolution_entries'::regclass
  ) then
    alter table public.evolution_entries
      add constraint evolution_recorded_on_sane
      check (recorded_on >= date '1900-01-01' and recorded_on <= current_date);
  end if;
end $$;

create or replace function public.validate_evolution_measurements()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  item record;
  value numeric;
begin
  for item in select key, value as raw from jsonb_each_text(coalesce(new.measurements, '{}'::jsonb))
  loop
    if item.key not in ('cintura_cm', 'peito_cm', 'braco_cm', 'coxa_cm') then
      raise exception 'Medida desconhecida na evolução.' using errcode = '22023';
    end if;
    if item.raw !~ '^[0-9]+(\.[0-9]+)?$' then
      raise exception 'Medida da evolução precisa ser um número.' using errcode = '22023';
    end if;
    value := item.raw::numeric;
    if value < 10 or value > 300 then
      raise exception 'Medida da evolução fora do plausível (10 a 300 cm).' using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists validate_evolution_measurements_trigger on public.evolution_entries;
create trigger validate_evolution_measurements_trigger
  before insert or update of measurements on public.evolution_entries
  for each row execute function public.validate_evolution_measurements();

-- ------------------------------------------------------------
-- 3) Excluir evolução: linha + fila da foto, atômico
-- ------------------------------------------------------------
create or replace function public.delete_my_evolution_entry(target_entry_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  photo text;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para excluir.' using errcode = '42501';
  end if;
  select photo_path into photo
    from public.evolution_entries
   where id = target_entry_id and user_id = auth.uid()
   for update;
  if not found then
    raise exception 'Registro de evolução não encontrado.' using errcode = 'P0002';
  end if;
  if photo is not null then
    insert into public.media_cleanup_queue (bucket, storage_path)
    values ('evolution-media', photo)
    on conflict (bucket, storage_path) do nothing;
  end if;
  delete from public.evolution_entries where id = target_entry_id;
  perform public.dispatch_media_cleanup();
  return true;
end;
$$;
revoke all on function public.delete_my_evolution_entry(uuid) from public, anon;
grant execute on function public.delete_my_evolution_entry(uuid) to authenticated;

create or replace function public.delete_my_evolution_entries()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para excluir.' using errcode = '42501';
  end if;
  insert into public.media_cleanup_queue (bucket, storage_path)
  select 'evolution-media', photo_path
    from public.evolution_entries
   where user_id = auth.uid() and photo_path is not null
  on conflict (bucket, storage_path) do nothing;
  delete from public.evolution_entries where user_id = auth.uid();
  get diagnostics removed = row_count;
  perform public.dispatch_media_cleanup();
  return removed;
end;
$$;
revoke all on function public.delete_my_evolution_entries() from public, anon;
grant execute on function public.delete_my_evolution_entries() to authenticated;

-- ------------------------------------------------------------
-- 4) Saúde: ano de nascimento
-- ------------------------------------------------------------
alter table public.health_profiles
  add column if not exists birth_year integer
  check (birth_year is null or (birth_year between 1900 and 2100));

-- Quem só tinha a idade digitada ganha o ano aproximado; a pessoa
-- confirma na próxima vez que usar a ferramenta de calorias.
update public.health_profiles
   set birth_year = extract(year from current_date)::integer - age_years
 where birth_year is null and age_years is not null;

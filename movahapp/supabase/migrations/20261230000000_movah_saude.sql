-- Movah — área Saúde em Minha jornada (Lote 5)
-- Idempotente: pode rodar mais de uma vez sem duplicar nada.
--
-- Dado de saúde é dado pessoal sensível (LGPD, art. 11): fica em tabelas
-- próprias, privadas, fora do perfil público. A RLS é só do dono — sem
-- cláusula de admin/moderador: a administração NÃO lê dado de saúde
-- individual de ninguém pelo aplicativo nem pela API autenticada.
-- Coleta só com consentimento específico ativo: as policies de escrita
-- exigem aceite vigente em health_consents, então revogar para a coleta
-- no próprio banco, não só na tela. Sem anamnese, sem diagnóstico.

-- ---------------------------------------------------------------------
-- Consentimento específico de dado de saúde (versão + data, revogável).
-- Escrita só pelas RPCs abaixo (security definer, sempre auth.uid()):
-- a pessoa não forja versão nem data, e ninguém aceita por outra pessoa.
-- ---------------------------------------------------------------------
create table if not exists public.health_consents (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  version text not null check (char_length(version) between 1 and 40),
  accepted_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.health_consents enable row level security;
drop policy if exists health_consents_own_select on public.health_consents;
create policy health_consents_own_select on public.health_consents
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.health_consents from anon;
revoke insert, update, delete on table public.health_consents from authenticated;
grant select on table public.health_consents to authenticated;

-- Consentimento ativo da pessoa logada (usado nas policies de escrita).
create or replace function public.has_active_health_consent()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.health_consents
    where user_id = auth.uid() and revoked_at is null
  );
$$;

revoke all on function public.has_active_health_consent() from public;
revoke all on function public.has_active_health_consent() from anon;
grant execute on function public.has_active_health_consent() to authenticated;

-- ---------------------------------------------------------------------
-- Dados base dos cálculos (altura, idade, sexo para a fórmula, meta de
-- água, atividade e objetivo). Só aqui, nunca em profiles (público).
-- Idade em anos (não data de nascimento): minimização de dado sensível.
-- ---------------------------------------------------------------------
create table if not exists public.health_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  height_cm numeric(5,1) check (height_cm is null or (height_cm between 100 and 250)),
  age_years integer check (age_years is null or (age_years between 18 and 120)),
  sex_for_formula text check (sex_for_formula is null or sex_for_formula in ('female', 'male')),
  water_goal_ml integer not null default 2000 check (water_goal_ml between 500 and 8000),
  activity_level text not null default 'light'
    check (activity_level in ('sedentary', 'light', 'moderate', 'active', 'very_active')),
  calorie_goal text not null default 'maintain'
    check (calorie_goal in ('maintain', 'lose', 'gain')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.health_profiles enable row level security;
drop policy if exists health_profiles_own_select on public.health_profiles;
create policy health_profiles_own_select on public.health_profiles
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists health_profiles_own_insert on public.health_profiles;
create policy health_profiles_own_insert on public.health_profiles
  for insert to authenticated
  with check (user_id = auth.uid() and public.has_active_health_consent());
drop policy if exists health_profiles_own_update on public.health_profiles;
create policy health_profiles_own_update on public.health_profiles
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.has_active_health_consent());
drop policy if exists health_profiles_own_delete on public.health_profiles;
create policy health_profiles_own_delete on public.health_profiles
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on table public.health_profiles from anon;
grant select, insert, update, delete on table public.health_profiles to authenticated;

-- ---------------------------------------------------------------------
-- Água do dia: um registro por copo/garrafa, para desfazer o último.
-- ---------------------------------------------------------------------
create table if not exists public.health_water_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_ml integer not null check (amount_ml between 10 and 5000),
  logged_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists health_water_logs_user_time_idx
  on public.health_water_logs (user_id, logged_at desc);

alter table public.health_water_logs enable row level security;
drop policy if exists health_water_logs_own_select on public.health_water_logs;
create policy health_water_logs_own_select on public.health_water_logs
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists health_water_logs_own_insert on public.health_water_logs;
create policy health_water_logs_own_insert on public.health_water_logs
  for insert to authenticated
  with check (user_id = auth.uid() and public.has_active_health_consent());
drop policy if exists health_water_logs_own_delete on public.health_water_logs;
create policy health_water_logs_own_delete on public.health_water_logs
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on table public.health_water_logs from anon;
grant select, insert, delete on table public.health_water_logs to authenticated;

-- ---------------------------------------------------------------------
-- Sessões de vácuo (stomach vacuum): tempo total segurando + séries.
-- ---------------------------------------------------------------------
create table if not exists public.health_vacuum_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  total_hold_seconds integer not null check (total_hold_seconds between 1 and 7200),
  sets_completed integer not null check (sets_completed between 0 and 100),
  hold_seconds_target integer check (hold_seconds_target is null or hold_seconds_target between 3 and 300),
  performed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists health_vacuum_sessions_user_time_idx
  on public.health_vacuum_sessions (user_id, performed_at desc);

alter table public.health_vacuum_sessions enable row level security;
drop policy if exists health_vacuum_sessions_own_select on public.health_vacuum_sessions;
create policy health_vacuum_sessions_own_select on public.health_vacuum_sessions
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists health_vacuum_sessions_own_insert on public.health_vacuum_sessions;
create policy health_vacuum_sessions_own_insert on public.health_vacuum_sessions
  for insert to authenticated
  with check (user_id = auth.uid() and public.has_active_health_consent());
drop policy if exists health_vacuum_sessions_own_delete on public.health_vacuum_sessions;
create policy health_vacuum_sessions_own_delete on public.health_vacuum_sessions
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on table public.health_vacuum_sessions from anon;
grant select, insert, delete on table public.health_vacuum_sessions to authenticated;

-- ---------------------------------------------------------------------
-- Aceitar o consentimento (versão vigente conferida no banco).
-- ---------------------------------------------------------------------
create or replace function public.accept_health_consent(p_version text)
returns public.health_consents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_row public.health_consents;
begin
  if v_user is null then
    raise exception 'Entre na sua conta para aceitar.';
  end if;
  if p_version is distinct from '2026-12-20.1' then
    raise exception 'Versão do consentimento de saúde desatualizada. Atualize o aplicativo e tente de novo.';
  end if;
  insert into public.health_consents (user_id, version, accepted_at, revoked_at)
  values (v_user, p_version, now(), null)
  on conflict (user_id) do update
    set version = excluded.version,
        accepted_at = now(),
        revoked_at = null,
        updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.accept_health_consent(text) from public;
revoke all on function public.accept_health_consent(text) from anon;
grant execute on function public.accept_health_consent(text) to authenticated;

-- ---------------------------------------------------------------------
-- Revogar: para de coletar na hora (policies de escrita caem).
-- p_delete_data = true apaga também todos os dados de saúde guardados.
-- ---------------------------------------------------------------------
create or replace function public.revoke_health_consent(p_delete_data boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_deleted jsonb := '{"water_logs":0,"vacuum_sessions":0,"profile":0}'::jsonb;
  v_count integer;
begin
  if v_user is null then
    raise exception 'Entre na sua conta para revogar.';
  end if;
  update public.health_consents
     set revoked_at = now(), updated_at = now()
   where user_id = v_user and revoked_at is null;
  if coalesce(p_delete_data, false) then
    delete from public.health_water_logs where user_id = v_user;
    get diagnostics v_count = row_count;
    v_deleted := jsonb_set(v_deleted, '{water_logs}', to_jsonb(v_count));
    delete from public.health_vacuum_sessions where user_id = v_user;
    get diagnostics v_count = row_count;
    v_deleted := jsonb_set(v_deleted, '{vacuum_sessions}', to_jsonb(v_count));
    delete from public.health_profiles where user_id = v_user;
    get diagnostics v_count = row_count;
    v_deleted := jsonb_set(v_deleted, '{profile}', to_jsonb(v_count));
  end if;
  return jsonb_build_object('revoked', true, 'deleted', v_deleted);
end;
$$;

revoke all on function public.revoke_health_consent(boolean) from public;
revoke all on function public.revoke_health_consent(boolean) from anon;
grant execute on function public.revoke_health_consent(boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Apagar os dados de saúde sem excluir a conta (consentimento fica
-- como está; para parar de coletar, revogue também).
-- ---------------------------------------------------------------------
create or replace function public.delete_my_health_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_water integer;
  v_vacuum integer;
  v_profile integer;
begin
  if v_user is null then
    raise exception 'Entre na sua conta para apagar seus dados de saúde.';
  end if;
  delete from public.health_water_logs where user_id = v_user;
  get diagnostics v_water = row_count;
  delete from public.health_vacuum_sessions where user_id = v_user;
  get diagnostics v_vacuum = row_count;
  delete from public.health_profiles where user_id = v_user;
  get diagnostics v_profile = row_count;
  return jsonb_build_object(
    'water_logs', v_water,
    'vacuum_sessions', v_vacuum,
    'profile', v_profile
  );
end;
$$;

revoke all on function public.delete_my_health_data() from public;
revoke all on function public.delete_my_health_data() from anon;
grant execute on function public.delete_my_health_data() to authenticated;

notify pgrst, 'reload schema';

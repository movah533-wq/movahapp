-- ============================================================
-- Movah — Selo de treino do dia (2026-12-23)
-- A pessoa marca, com um toque, que treinou hoje e pode
-- desmarcar ainda hoje. Só o dia de hoje pode ser marcado:
-- nada de data futura nem de marcar dias passados. A
-- sequência de dias seguidos é calculada das marcações reais.
-- É só "treinei hoje": nenhum dado de saúde (peso, medida,
-- frequência etc.) entra aqui. Perfil privado só mostra o
-- selo/histórico para seguidor aceito, bloqueado nunca vê e
-- não há bypass de admin/moderador no histórico alheio.
-- O "hoje" é o dia no fuso de São Paulo, igual no aplicativo.
-- ============================================================

create table if not exists public.workout_checkins (
  user_id uuid not null references public.profiles(id) on delete cascade,
  checkin_date date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, checkin_date)
);

create index if not exists workout_checkins_date_idx
  on public.workout_checkins (checkin_date desc);

alter table public.workout_checkins enable row level security;

-- O dia de hoje na Movah (fuso de São Paulo).
create or replace function public.movah_today()
returns date language sql stable set search_path = public as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

-- Quem pode ver o selo/histórico de alguém: a própria pessoa ou
-- quem já pode ver o perfil dela (público ou seguidor aceito),
-- nunca bloqueado e sem bypass de admin/moderador.
create or replace function public.can_view_workout_checkins(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and (
          target.id = auth.uid()
          or (
            target.is_suspended = false
            and not public.is_blocked_between(auth.uid(), target.id)
            and (
              target.is_private = false
              or exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid()
                  and f.following_id = target.id
                  and f.status = 'accepted'
              )
            )
          )
        )
    );
$$;

drop policy if exists workout_checkins_select on public.workout_checkins;
create policy workout_checkins_select on public.workout_checkins
  for select to authenticated
  using (public.can_view_workout_checkins(user_id));

-- Cada um só marca o seu treino, só o de hoje e com a conta ativa.
drop policy if exists workout_checkins_insert on public.workout_checkins;
create policy workout_checkins_insert on public.workout_checkins
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and checkin_date = public.movah_today()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
  );

-- Desmarcar também é só o próprio e só o dia de hoje: o que
-- passou fica como histórico, sem reescrever o passado.
drop policy if exists workout_checkins_delete on public.workout_checkins;
create policy workout_checkins_delete on public.workout_checkins
  for delete to authenticated
  using (
    user_id = auth.uid()
    and checkin_date = public.movah_today()
  );

-- Sem update: marcação não se edita, só marca/desmarca hoje.
grant select, insert, delete on public.workout_checkins to authenticated;
revoke update on public.workout_checkins from authenticated;

revoke all on function public.movah_today() from public;
grant execute on function public.movah_today() to authenticated;
revoke all on function public.can_view_workout_checkins(uuid) from public;
grant execute on function public.can_view_workout_checkins(uuid) to authenticated;

-- Resumo de uma pessoa: treinou hoje, sequência atual de dias
-- seguidos e os últimos 7 dias. Quem não pode ver recebe nada.
-- A sequência conta de hoje (ou de ontem, se hoje ainda não
-- marcou: o dia ainda não acabou) para trás, sem buraco.
create or replace function public.workout_summary(target_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when not public.can_view_workout_checkins(target_id) then null
    else jsonb_build_object(
      'trained_today', exists (
        select 1 from public.workout_checkins c
        where c.user_id = target_id and c.checkin_date = public.movah_today()
      ),
      'streak', coalesce((
        with days as (
          select c.checkin_date,
                 c.checkin_date - (row_number() over (order by c.checkin_date))::int as grp
          from public.workout_checkins c
          where c.user_id = target_id
            and c.checkin_date <= public.movah_today()
        ),
        last_day as (
          select checkin_date, grp from days order by checkin_date desc limit 1
        )
        select case
          when (select checkin_date from last_day) >= public.movah_today() - 1
          then (select count(*)::int from days where grp = (select grp from last_day))
          else 0
        end
      ), 0),
      'last_7_days', coalesce((
        select jsonb_agg(c.checkin_date order by c.checkin_date)
        from public.workout_checkins c
        where c.user_id = target_id
          and c.checkin_date between public.movah_today() - 6 and public.movah_today()
      ), '[]'::jsonb)
    )
  end;
$$;

revoke all on function public.workout_summary(uuid) from public;
grant execute on function public.workout_summary(uuid) to authenticated;

-- Selos de hoje para os avatares: quem treinou hoje (e pode ser
-- visto por quem está olhando) com a sequência atual. Uma
-- chamada só para a tela toda, sem baixar histórico de ninguém.
create or replace function public.workout_badges()
returns table (user_id uuid, streak int)
language sql stable security definer set search_path = public as $$
  with today_rows as (
    select c.user_id
    from public.workout_checkins c
    where c.checkin_date = public.movah_today()
      and public.can_view_workout_checkins(c.user_id)
    limit 500
  ),
  days as (
    select c.user_id, c.checkin_date,
           c.checkin_date - (row_number() over (
             partition by c.user_id order by c.checkin_date
           ))::int as grp
    from public.workout_checkins c
    join today_rows t on t.user_id = c.user_id
    where c.checkin_date <= public.movah_today()
  ),
  last_grp as (
    select distinct on (d.user_id) d.user_id, d.grp
    from days d
    order by d.user_id, d.checkin_date desc
  )
  select d.user_id, count(*)::int as streak
  from days d
  join last_grp lg on lg.user_id = d.user_id and lg.grp = d.grp
  group by d.user_id;
$$;

revoke all on function public.workout_badges() from public;
grant execute on function public.workout_badges() to authenticated;

-- Tempo real: o selo aparece/some no avatar sem recarregar.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'workout_checkins'
  ) then
    execute 'alter publication supabase_realtime add table public.workout_checkins';
  end if;
end $$;

notify pgrst, 'reload schema';

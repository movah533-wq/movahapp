-- ============================================================
-- Movah — Bolinha verde de online (2026-12-22)
-- Presença real e só do agora: uma linha por pessoa, validade
-- curta renovada enquanto o aplicativo está aberto e ativo.
-- Fechou/saiu, expira em segundos. Não mostramos horário de
-- última vez e linhas vencidas são limpas. Desligável nas
-- configurações (user_settings.show_online_presence): quem
-- desliga não aparece online e também não vê quem está.
-- ============================================================

alter table public.user_settings
  add column if not exists show_online_presence boolean not null default true;

create table if not exists public.online_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '45 seconds')
);

create index if not exists online_presence_expires_idx
  on public.online_presence (expires_at);

alter table public.online_presence enable row level security;

-- Quem pode ver o online de alguém: a própria pessoa ou quem já
-- pode ver o perfil dela (público ou seguidor aceito), nunca
-- bloqueado e sem bypass de admin/moderador. A reciprocidade
-- vale dos dois lados: a opção precisa estar ligada para quem
-- aparece e para quem olha.
create or replace function public.can_view_online_presence(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and coalesce(
      (select show_online_presence from public.user_settings where user_id = auth.uid()),
      true
    )
    and coalesce(
      (select show_online_presence from public.user_settings where user_id = target_id),
      true
    )
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and target.is_suspended = false
        and (
          target.id = auth.uid()
          or (
            not public.is_blocked_between(auth.uid(), target.id)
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

drop policy if exists online_presence_select on public.online_presence;
create policy online_presence_select on public.online_presence
  for select to authenticated
  using (expires_at > now() and public.can_view_online_presence(user_id));

-- Só a própria pessoa publica o online dela, só com a opção
-- ligada, conta ativa e validade curta imposta pelo banco.
drop policy if exists online_presence_insert on public.online_presence;
create policy online_presence_insert on public.online_presence
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '90 seconds'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
    and coalesce(
      (select show_online_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

drop policy if exists online_presence_update on public.online_presence;
create policy online_presence_update on public.online_presence
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '90 seconds'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
    and coalesce(
      (select show_online_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

drop policy if exists online_presence_delete on public.online_presence;
create policy online_presence_delete on public.online_presence
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.online_presence to authenticated;
revoke all on function public.can_view_online_presence(uuid) from public;
grant execute on function public.can_view_online_presence(uuid) to authenticated;

-- Limpeza das linhas vencidas: sem guardar "última vez".
create or replace function public.cleanup_expired_online_presence()
returns void language sql security definer set search_path = public as $$
  delete from public.online_presence where expires_at <= now();
$$;

revoke all on function public.cleanup_expired_online_presence() from public;
grant execute on function public.cleanup_expired_online_presence() to authenticated;

-- Tempo real: a bolinha aparece/some sem recarregar a tela.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'online_presence'
  ) then
    execute 'alter publication supabase_realtime add table public.online_presence';
  end if;
end $$;

notify pgrst, 'reload schema';

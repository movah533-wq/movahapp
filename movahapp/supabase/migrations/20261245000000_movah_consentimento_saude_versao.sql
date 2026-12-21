-- Movah — consentimento de saúde: versão vigente alinhada (2026-12-21)
-- O aplicativo passou a pedir a versão 2026-12-21.1 do consentimento
-- de saúde (HEALTH_CONSENT_VERSION em lib/health.ts), mas o banco
-- ainda esperava 2026-12-20.1: aceitar dava "versão desatualizada"
-- e a pessoa ficava presa. As duas conferências do banco passam a
-- esperar a mesma versão do aplicativo. Quem aceitou a versão
-- anterior confirma a nova uma única vez; aceitou, fica registrado.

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
  if p_version is distinct from '2026-12-21.1' then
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

create or replace function public.has_active_health_consent()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.health_consents
    where user_id = auth.uid()
      and revoked_at is null
      and version = '2026-12-21.1'
  );
$$;

revoke all on function public.has_active_health_consent() from public;
revoke all on function public.has_active_health_consent() from anon;
grant execute on function public.has_active_health_consent() to authenticated;

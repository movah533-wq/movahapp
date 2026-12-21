-- Movah — Lote 3: chegada e descoberta.
-- Idempotente: pode rodar de novo sem duplicar nada.
--
-- 1) Foto do Google: guardada como URL externa validada (só
--    googleusercontent.com via https) em profiles.avatar_external_url.
--    A foto enviada pela pessoa (avatar_path no Storage) sempre tem
--    prioridade na tela; a externa é só o ponto de partida de quem
--    entrou com Google e ainda não subiu foto própria.
-- 2) Onboarding de primeiro acesso: user_settings.onboarding_completed_at
--    marca quem já passou (ou pulou) a tela de boas-vindas, para ela
--    nunca repetir. Quem já usava a Movah antes desta migration é
--    marcado como concluído aqui embaixo.
-- 3) username_available(): o cadastro confere a disponibilidade do
--    nome de usuário enquanto a pessoa digita (antes de ter sessão).
-- 4) handle_new_user() sem loop: username derivado do nome do Google
--    (ou do e-mail) com sufixo numérico automático se já existir,
--    nome de exibição vindo de full_name/name (nunca o prefixo do
--    e-mail quando o Google mandou nome) e foto do Google aproveitada.
--    Mantém integralmente o aceite legal/maioridade do Lote 1.

-- ------------------------------------------------------------
-- 1) Foto externa (Google) no perfil
-- ------------------------------------------------------------

alter table public.profiles
  add column if not exists avatar_external_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_avatar_external_url_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_avatar_external_url_check
      check (
        avatar_external_url is null
        or (
          char_length(avatar_external_url) <= 500
          and avatar_external_url ~ '^https://([a-z0-9-]+\.)*googleusercontent\.com/'
        )
      );
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 2) Onboarding de primeiro acesso
-- ------------------------------------------------------------

alter table public.user_settings
  add column if not exists onboarding_completed_at timestamptz;

-- Quem já tinha conta antes do onboarding não vê a tela de boas-vindas:
-- marca como concluído só quem ainda está sem marca E cuja conta foi
-- criada antes desta migration rodar. Contas novas nascem sem marca.
-- (Num banco novo, sem usuários, isto não altera nada.)
update public.user_settings settings
set onboarding_completed_at = now()
from public.profiles profile
where profile.id = settings.user_id
  and settings.onboarding_completed_at is null
  and profile.created_at < now() - interval '1 minute';

-- ------------------------------------------------------------
-- 3) Disponibilidade de nome de usuário (cadastro, sem sessão)
-- ------------------------------------------------------------

create or replace function public.username_available(p_username text)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    lower(trim(p_username)) ~ '^[a-z0-9_.]{3,30}$'
    and not exists (
      select 1 from public.profiles
      where lower(username) = lower(trim(p_username))
    ),
    false
  );
$$;
revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

-- ------------------------------------------------------------
-- 4) Perfil automático sem loop (Google e e-mail)
-- ------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base_username text;
  final_username text;
  suffix text;
  attempt integer := 0;
  display text;
  google_photo text;
  meta_terms_version text := nullif(trim(coalesce(new.raw_user_meta_data->>'terms_version', '')), '');
  meta_privacy_version text := nullif(trim(coalesce(new.raw_user_meta_data->>'privacy_version', '')), '');
  meta_birth_date date;
begin
  -- Nome de exibição: o que a pessoa digitou no cadastro ou o nome
  -- que o Google mandou. Só cai para o username se não houver nome.
  display := substr(coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data->>'display_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'name', '')), '')
  ), 1, 80);

  -- Foto do Google (avatar_url ou picture), só de domínio do Google.
  google_photo := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data->>'avatar_url', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'picture', '')), '')
  );
  if google_photo is null
     or char_length(google_photo) > 500
     or google_photo !~ '^https://([a-z0-9-]+\.)*googleusercontent\.com/' then
    google_photo := null;
  end if;

  -- Username: o escolhido no cadastro; sem ele (Google), deriva do
  -- nome e, se não der, do prefixo do e-mail.
  base_username := lower(coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data->>'username', '')), ''),
    nullif(regexp_replace(lower(coalesce(display, '')), '[^a-z0-9_.]', '', 'g'), ''),
    split_part(coalesce(new.email, ''), '@', 1)
  ));
  base_username := regexp_replace(base_username, '[^a-z0-9_.]', '', 'g');
  base_username := regexp_replace(base_username, '^[._]+|[._]+$', '', 'g');
  if char_length(base_username) < 3 then
    base_username := 'usuario_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  base_username := substr(base_username, 1, 30);

  begin
    meta_birth_date := nullif(trim(coalesce(new.raw_user_meta_data->>'birth_date', '')), '')::date;
  exception when others then
    meta_birth_date := null;
  end;
  if meta_birth_date is not null
     and meta_birth_date > (current_date - interval '18 years')::date then
    raise exception 'A Movah é somente para maiores de 18 anos.';
  end if;

  -- Sufixo automático (_2, _3, ...) até achar um username livre.
  -- O laço com exceção cobre também a corrida de dois cadastros
  -- simultâneos com o mesmo nome: nunca vira tela de erro sem saída.
  loop
    attempt := attempt + 1;
    if attempt = 1 then
      final_username := base_username;
    elsif attempt <= 999 then
      suffix := '_' || attempt::text;
      final_username := substr(base_username, 1, 30 - char_length(suffix)) || suffix;
    else
      final_username := substr(base_username, 1, 21)
        || '_' || substr(replace(new.id::text, '-', ''), 1, 8);
    end if;
    begin
      insert into public.profiles (id, username, display_name, avatar_external_url)
      values (new.id, final_username, coalesce(display, final_username), google_photo)
      on conflict (id) do nothing;
      exit;
    exception when unique_violation then
      if attempt > 1000 then
        raise;
      end if;
      -- username ocupado na corrida: tenta o próximo sufixo.
    end;
  end loop;

  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  if meta_terms_version is not null and meta_privacy_version is not null
     and (meta_birth_date is not null
          or coalesce(new.raw_user_meta_data->>'adult_declared', '') = 'true') then
    insert into public.user_legal_consents (
      user_id, terms_version, privacy_version, birth_date, adult_declared_at
    ) values (
      new.id, meta_terms_version, meta_privacy_version, meta_birth_date, now()
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

-- Quem já entrou com Google antes: aproveita nome e foto que o Google
-- já tinha mandado, sem tocar em quem já personalizou o perfil.
update public.profiles profile
set avatar_external_url = coalesce(
      nullif(trim(coalesce(auth_user.raw_user_meta_data->>'avatar_url', '')), ''),
      nullif(trim(coalesce(auth_user.raw_user_meta_data->>'picture', '')), '')
    )
from auth.users auth_user
where auth_user.id = profile.id
  and profile.avatar_path is null
  and profile.avatar_external_url is null
  and coalesce(
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'avatar_url', '')), ''),
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'picture', '')), '')
      ) ~ '^https://([a-z0-9-]+\.)*googleusercontent\.com/'
  and char_length(coalesce(
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'avatar_url', '')), ''),
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'picture', '')), '')
      )) <= 500;

update public.profiles profile
set display_name = substr(coalesce(
      nullif(trim(coalesce(auth_user.raw_user_meta_data->>'full_name', '')), ''),
      nullif(trim(coalesce(auth_user.raw_user_meta_data->>'name', '')), '')
    ), 1, 80)
from auth.users auth_user
where auth_user.id = profile.id
  and profile.display_name = profile.username
  and coalesce(
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'full_name', '')), ''),
        nullif(trim(coalesce(auth_user.raw_user_meta_data->>'name', '')), '')
      ) is not null;

notify pgrst, 'reload schema';

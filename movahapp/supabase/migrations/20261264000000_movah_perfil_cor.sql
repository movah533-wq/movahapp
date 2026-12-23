-- Cor do perfil visível pra quem visita: a escolha continua em
-- user_settings.theme (privada, só a própria pessoa lê), e uma
-- cópia pública vai pra profiles.theme pra o perfil aparecer na
-- cor da dona dele. Trigger mantém as duas iguais.
alter table public.profiles
  add column if not exists theme text not null default 'movah';

alter table public.profiles
  drop constraint if exists profiles_theme_check;
alter table public.profiles
  add constraint profiles_theme_check
  check (theme ~ '^[a-z]{3,20}$' or theme ~ '^custom:#[0-9a-fA-F]{6}$');

update public.profiles profile
set theme = settings.theme
from public.user_settings settings
where settings.user_id = profile.id
  and profile.theme is distinct from settings.theme;

create or replace function public.sync_profile_theme()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set theme = new.theme
  where id = new.user_id and theme is distinct from new.theme;
  return new;
end;
$$;

drop trigger if exists sync_profile_theme_trigger on public.user_settings;
create trigger sync_profile_theme_trigger
  after insert or update of theme on public.user_settings
  for each row execute function public.sync_profile_theme();

-- Movah: perfil automático também para login/cadastro com Google.
-- O Google envia full_name/name nos metadados;
-- o nome de usuário continua derivado do e-mail, com sufixo se já existir.

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  requested_username text;
  final_username text;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)));
  requested_username := regexp_replace(requested_username, '[^a-z0-9_.]', '', 'g');
  if char_length(requested_username) < 3 then
    requested_username := 'usuario_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  requested_username := substr(requested_username, 1, 30);
  final_username := requested_username;
  if exists (select 1 from public.profiles where username = final_username) then
    final_username := substr(requested_username, 1, 21) || '_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    final_username,
    coalesce(
      nullif(new.raw_user_meta_data->>'display_name', ''),
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(new.raw_user_meta_data->>'name', ''),
      final_username
    )
  )
  on conflict (id) do nothing;

  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

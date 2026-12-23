-- Cor do aplicativo escolhida pela pessoa (fundo, cards, menu e
-- barra superior). Guardada na conta pra valer em outro aparelho.
-- Valores: 'movah' (padrão), nome de tema pronto ou 'custom:#rrggbb'.
alter table public.user_settings
  add column if not exists theme text not null default 'movah';

alter table public.user_settings
  drop constraint if exists user_settings_theme_check;
alter table public.user_settings
  add constraint user_settings_theme_check
  check (theme ~ '^[a-z]{3,20}$' or theme ~ '^custom:#[0-9a-fA-F]{6}$');

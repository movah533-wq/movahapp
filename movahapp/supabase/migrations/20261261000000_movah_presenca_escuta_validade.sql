-- ============================================================
-- Movah — Presença de escuta: validade alinhada (2026-12-22)
-- O app publica a presença com validade de 4 minutos (aguenta
-- bolso/tela bloqueada, onde o heartbeat é estrangulado), mas a
-- regra do banco só aceitava até 2 minutos — a publicação era
-- recusada em silêncio e a presença não aparecia pra ninguém,
-- nem pra própria pessoa. Agora o teto é 5 minutos, continua
-- curto (sem histórico, expira sozinho) e as demais regras não
-- mudam: só a própria pessoa publica, só com a opção ligada,
-- privado só pra seguidor aceito e bloqueado nunca vê.
-- ============================================================

drop policy if exists now_listening_insert on public.now_listening;
create policy now_listening_insert on public.now_listening
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '5 minutes'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
    and coalesce(
      (select show_listening_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

drop policy if exists now_listening_update on public.now_listening;
create policy now_listening_update on public.now_listening
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '5 minutes'
    and coalesce(
      (select show_listening_presence from public.user_settings where user_id = auth.uid()),
      true
    )
  );

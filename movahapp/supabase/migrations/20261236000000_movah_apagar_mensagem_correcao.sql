-- Movah — correção: apagar mensagem só pra mim caía em recursão de
-- policy (42P17). A policy de message_deletions consultava messages,
-- cuja policy de leitura consulta message_deletions. A conferência de
-- participante passa a ser função security definer, que não reentra
-- nas policies. Idempotente.

create or replace function public.is_message_participant(target_message_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.messages m
    join public.conversation_participants cp
      on cp.conversation_id = m.conversation_id and cp.user_id = auth.uid()
    where m.id = target_message_id
  );
$$;

revoke all on function public.is_message_participant(uuid) from public;
revoke all on function public.is_message_participant(uuid) from anon;
grant execute on function public.is_message_participant(uuid) to authenticated;

drop policy if exists message_deletions_own on public.message_deletions;
create policy message_deletions_own on public.message_deletions
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and public.is_message_participant(message_id)
  );

notify pgrst, 'reload schema';

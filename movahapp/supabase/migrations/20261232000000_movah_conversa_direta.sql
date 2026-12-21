-- Conversa direta órfã: se uma pessoa saía da conversa, a linha dela
-- em conversation_participants sumia e get_or_create_direct_conversation
-- devolvia a mesma conversa sem recolocar o participante. A mensagem
-- entrava no banco, mas não chegava a ninguém (sem destinatário, sem
-- notificação) — parecia que o envio tinha parado.
-- Correção: ao reaproveitar a conversa, garante os dois participantes;
-- e repara as conversas diretas já quebradas usando o direct_key.

create or replace function public.get_or_create_direct_conversation(other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  key text;
  conversation_id uuid;
begin
  if me is null or other_user_id is null or me = other_user_id then
    raise exception 'Usuário inválido.';
  end if;
  if not public.current_user_active() or public.is_blocked_between(me, other_user_id) then
    raise exception 'Não é possível iniciar esta conversa.';
  end if;
  if not exists (select 1 from public.profiles where id = other_user_id and is_suspended = false) then
    raise exception 'Perfil não encontrado.';
  end if;
  key := least(me::text, other_user_id::text) || ':' || greatest(me::text, other_user_id::text);
  select id into conversation_id from public.conversations where direct_key = key;
  if conversation_id is null then
    insert into public.conversations (type, direct_key, created_by)
    values ('direct', key, me)
    returning id into conversation_id;
  end if;
  -- Conversa nova ou reaproveitada: os dois participantes sempre dentro.
  insert into public.conversation_participants (conversation_id, user_id, role) values
    (conversation_id, me, 'owner'),
    (conversation_id, other_user_id, 'member')
  on conflict do nothing;
  return conversation_id;
end;
$$;

grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

-- Reparo: conversa direta com participante faltando volta a ter os dois
-- (os ids estão no direct_key "id1:id2").
insert into public.conversation_participants (conversation_id, user_id, role)
select c.id, participant_id::uuid, 'member'
from public.conversations c
cross join lateral unnest(string_to_array(c.direct_key, ':')) as participant_id
where c.type = 'direct'
  and c.direct_key is not null
  and exists (select 1 from public.profiles p where p.id = participant_id::uuid)
on conflict do nothing;

notify pgrst, 'reload schema';

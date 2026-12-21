-- Criar grupo não funcionava pra ninguém (nem admin): o app inseria a
-- conversa pedindo ela de volta, mas a regra de leitura só deixa ver
-- conversa quem já é participante — e quem acabou de criar ainda não
-- era. O mesmo valia pra inserir os participantes (a conferência
-- procurava a conversa, que ficava escondida do próprio criador).
-- Correção: função única que cria a conversa e coloca todo mundo
-- dentro de uma vez, com as conferências de sempre (conta ativa,
-- pessoas existentes e sem bloqueio entre quem cria e quem entra).

create or replace function public.create_group_conversation(p_title text, p_member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  clean_title text := nullif(trim(coalesce(p_title, '')), '');
  members uuid[];
  conversation_id uuid;
begin
  if me is null or not public.current_user_active() then
    raise exception 'Não é possível criar o grupo nesta conta.';
  end if;
  if clean_title is null or char_length(clean_title) > 100 then
    raise exception 'Dê um nome ao grupo (até 100 caracteres).';
  end if;

  select array_agg(distinct member_id) into members
  from unnest(coalesce(p_member_ids, '{}'::uuid[])) as member_id
  where member_id is not null and member_id <> me;

  if members is null or array_length(members, 1) < 1 then
    raise exception 'Adicione pelo menos uma pessoa ao grupo.';
  end if;
  if array_length(members, 1) > 100 then
    raise exception 'O grupo pode ter no máximo 100 pessoas além de você.';
  end if;
  if exists (
    select 1 from unnest(members) as member_id
    where not exists (
      select 1 from public.profiles p
      where p.id = member_id and p.is_suspended = false
    )
  ) then
    raise exception 'Alguma pessoa escolhida não está mais disponível.';
  end if;
  if exists (
    select 1 from unnest(members) as member_id
    where public.is_blocked_between(me, member_id)
  ) then
    raise exception 'Não é possível adicionar uma das pessoas escolhidas.';
  end if;

  insert into public.conversations (type, title, created_by)
  values ('group', clean_title, me)
  returning id into conversation_id;

  insert into public.conversation_participants (conversation_id, user_id, role)
  values (conversation_id, me, 'owner');
  insert into public.conversation_participants (conversation_id, user_id, role)
  select conversation_id, member_id, 'member' from unnest(members) as member_id;

  return conversation_id;
end;
$$;

revoke all on function public.create_group_conversation(text, uuid[]) from public;
revoke all on function public.create_group_conversation(text, uuid[]) from anon;
grant execute on function public.create_group_conversation(text, uuid[]) to authenticated;

notify pgrst, 'reload schema';

-- Confirmação de leitura em tempo real: os dois checks só ficavam
-- azuis depois que a outra pessoa respondia. Causa: a tabela
-- conversation_participants (onde fica last_read_at) nunca entrou na
-- publicação supabase_realtime, então quem enviou não recebia o
-- evento de leitura; só via ao recarregar a lista, o que acontecia
-- quando chegava uma mensagem nova (a resposta).
-- A policy participants_select já permite co-participantes lerem as
-- linhas uns dos outros, então o realtime entrega o UPDATE a quem
-- participa da conversa (e a mais ninguém).

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'conversation_participants'
  ) then
    execute 'alter publication supabase_realtime add table public.conversation_participants';
  end if;
end;
$$;

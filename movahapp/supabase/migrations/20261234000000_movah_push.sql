-- Movah: notificação push de verdade (aparelho bloqueado/em segundo plano).
-- Migration aditiva e idempotente.
--
-- Como funciona: toda notificação interna nova (mensagem, curtida,
-- comentário, seguidor, Admin...) dispara, por pg_net, a Edge Function
-- "movah-push", que envia o Web Push assinado com VAPID para os aparelhos
-- que a pessoa ativou em Configurações (public.push_subscriptions, RLS do
-- dono). A chave privada VAPID vive só nos secrets da função; aqui fica só
-- o endereço da função e um segredo compartilhado numa tabela fechada
-- (sem policy: nenhum usuário lê; só o banco/service_role).
--
-- A linha de configuração (URL + segredo) é inserida fora desta migration,
-- para nenhum segredo entrar no repositório. Sem a linha, o trigger não
-- dispara nada e a notificação interna continua funcionando normalmente.

create extension if not exists pg_net with schema extensions;

-- A função de envio lê assinaturas/perfil/trecho e apaga assinatura morta
-- como service_role. Neste projeto o service_role não nasce com DML nas
-- tabelas novas, então o grant é explícito e mínimo.
grant select, delete on table public.push_subscriptions to service_role;
grant select on table public.profiles to service_role;
grant select on table public.messages to service_role;

create table if not exists public.push_dispatch_config (
  id boolean primary key default true check (id),
  function_url text not null check (char_length(function_url) between 10 and 500),
  shared_secret text not null check (char_length(shared_secret) between 16 and 500),
  updated_at timestamptz not null default now()
);

alter table public.push_dispatch_config enable row level security;
-- Nenhuma policy de propósito: anon/authenticated não leem nem escrevem.
revoke all on table public.push_dispatch_config from public;
revoke all on table public.push_dispatch_config from anon;
revoke all on table public.push_dispatch_config from authenticated;

create or replace function public.dispatch_push_notification()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  config record;
begin
  -- Nunca avisa a própria pessoa da ação dela.
  if new.actor_id is not null and new.actor_id = new.recipient_id then
    return new;
  end if;
  -- Sem aparelho ativado, nem chama a função.
  if not exists (select 1 from public.push_subscriptions where user_id = new.recipient_id) then
    return new;
  end if;
  select function_url, shared_secret into config
    from public.push_dispatch_config where id = true;
  if config.function_url is null then
    return new;
  end if;
  begin
    perform net.http_post(
      url := config.function_url,
      body := jsonb_build_object(
        'notification_id', new.id,
        'recipient_id', new.recipient_id,
        'actor_id', new.actor_id,
        'type', new.type,
        'entity_type', new.entity_type,
        'entity_id', new.entity_id,
        'message', new.message
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-movah-push-secret', config.shared_secret
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- Push nunca pode derrubar a notificação interna nem a ação original.
    raise notice 'push dispatch falhou: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.dispatch_push_notification() from public;
revoke all on function public.dispatch_push_notification() from anon;
revoke all on function public.dispatch_push_notification() from authenticated;

drop trigger if exists dispatch_push_notification_trigger on public.notifications;
create trigger dispatch_push_notification_trigger
  after insert on public.notifications
  for each row execute function public.dispatch_push_notification();

-- Mensagem não é item da aba de notificações (decisão do dono): mensagem
-- avisa por push, som e contador de mensagens não lidas; a lista de
-- notificações fica para curtida, comentário, seguidor, compra e Admin.
-- A linha de notificação de mensagem continua existindo só como veículo
-- do disparo push/som, some da lista/contador no app e é apagada na
-- limpeza depois de 1 dia, para não acumular uma entrada por mensagem.
delete from public.notifications where type = 'message';

create or replace function public.cleanup_my_read_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  if auth.uid() is null then
    return 0;
  end if;
  delete from public.notifications
   where recipient_id = auth.uid()
     and (
       (read_at is not null and read_at < now() - interval '30 minutes')
       or (type = 'message' and created_at < now() - interval '1 day')
     );
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.cleanup_my_read_notifications() from public;
revoke all on function public.cleanup_my_read_notifications() from anon;
grant execute on function public.cleanup_my_read_notifications() to authenticated;
grant execute on function public.cleanup_my_read_notifications() to service_role;

create or replace function public.cleanup_read_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  delete from public.notifications
   where (read_at is not null and read_at < now() - interval '30 minutes')
      or (type = 'message' and created_at < now() - interval '1 day');
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.cleanup_read_notifications() from public;
revoke all on function public.cleanup_read_notifications() from anon;
revoke all on function public.cleanup_read_notifications() from authenticated;
grant execute on function public.cleanup_read_notifications() to service_role;

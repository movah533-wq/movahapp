-- Movah: aviso de teste push seguro, só para o próprio aparelho.
-- Migration aditiva e idempotente.
--
-- O botão em Configurações chama a Edge Function "movah-push" com a sessão
-- da pessoa e o endpoint da assinatura daquele navegador/aparelho. Antes de
-- enviar, a função (service_role) reserva o teste aqui: a assinatura precisa
-- pertencer à pessoa autenticada e há uma espera de 20 segundos entre testes
-- do mesmo aparelho. Nenhuma linha entra em public.notifications, então o
-- teste não aparece na aba de notificações.

create table if not exists public.push_test_requests (
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint_hash text not null check (char_length(endpoint_hash) = 32),
  last_requested_at timestamptz not null default now(),
  primary key (user_id, endpoint_hash)
);

alter table public.push_test_requests enable row level security;
-- Nenhuma policy de propósito: usuário nenhum lê nem escreve direto.
revoke all on table public.push_test_requests from public;
revoke all on table public.push_test_requests from anon;
revoke all on table public.push_test_requests from authenticated;

create or replace function public.claim_push_test(p_user_id uuid, p_endpoint text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed integer;
begin
  if p_user_id is null
     or p_endpoint is null
     or char_length(p_endpoint) not between 10 and 2000
     or not exists (
       select 1
         from public.push_subscriptions
        where user_id = p_user_id
          and endpoint = p_endpoint
     ) then
    return 'not_found';
  end if;

  insert into public.push_test_requests (user_id, endpoint_hash, last_requested_at)
  values (p_user_id, md5(p_endpoint), now())
  on conflict (user_id, endpoint_hash) do update
    set last_requested_at = excluded.last_requested_at
    where public.push_test_requests.last_requested_at < now() - interval '20 seconds';

  get diagnostics claimed = row_count;
  return case when claimed = 1 then 'ok' else 'cooldown' end;
end;
$$;

revoke all on function public.claim_push_test(uuid, text) from public;
revoke all on function public.claim_push_test(uuid, text) from anon;
revoke all on function public.claim_push_test(uuid, text) from authenticated;
grant execute on function public.claim_push_test(uuid, text) to service_role;

notify pgrst, 'reload schema';

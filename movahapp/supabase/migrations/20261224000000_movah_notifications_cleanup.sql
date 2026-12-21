-- Movah: economia de espaço — notificação lida some depois de 30 minutos
-- Migration aditiva e idempotente: pode rodar em projeto que já tem o banco completo.
-- No Supabase: SQL Editor -> New query -> colar este arquivo inteiro -> Run.
--
-- Regra: notificação com read_at há mais de 30 minutos é apagada de verdade
-- do banco. Notificação não lida NUNCA é apagada por esta limpeza.
--
-- Dois caminhos, para não depender de um só:
-- 1) O app chama cleanup_my_read_notifications() ao abrir as notificações
--    (apaga só as do próprio usuário — recipient_id = auth.uid()).
-- 2) Se o pg_cron estiver disponível, um job a cada 15 minutos chama
--    cleanup_read_notifications() e limpa as de todos, mesmo com o app fechado.

-- Índice parcial para a limpeza achar rápido só as lidas antigas.
create index if not exists notifications_read_at_idx
  on public.notifications (read_at)
  where read_at is not null;

-- Limpeza do próprio usuário (chamada pelo app). Security definer, mas
-- travada em auth.uid(): ninguém apaga notificação de outra pessoa.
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
     and read_at is not null
     and read_at < now() - interval '30 minutes';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.cleanup_my_read_notifications() from public;
revoke all on function public.cleanup_my_read_notifications() from anon;
grant execute on function public.cleanup_my_read_notifications() to authenticated;
grant execute on function public.cleanup_my_read_notifications() to service_role;

-- Limpeza geral (só backend/agendamento). Sem grant para authenticated/anon:
-- usuário comum não consegue chamar esta função.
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
   where read_at is not null
     and read_at < now() - interval '30 minutes';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.cleanup_read_notifications() from public;
revoke all on function public.cleanup_read_notifications() from anon;
revoke all on function public.cleanup_read_notifications() from authenticated;
grant execute on function public.cleanup_read_notifications() to service_role;

-- Agendamento com pg_cron, se disponível. Se a extensão não puder ser
-- criada neste projeto, a migration NÃO falha: o caminho 1 (app) continua
-- valendo sozinho.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron indisponível (%): limpeza fica só pelo app.', sqlerrm;
    return;
  end;

  -- Reagenda do zero para a migration poder rodar de novo sem duplicar job.
  perform cron.unschedule(jobid)
    from cron.job
   where jobname = 'movah-notificacoes-lidas';

  perform cron.schedule(
    'movah-notificacoes-lidas',
    '*/15 * * * *',
    'select public.cleanup_read_notifications()'
  );
exception when others then
  raise notice 'Não foi possível agendar a limpeza no pg_cron (%): limpeza fica só pelo app.', sqlerrm;
end;
$$;

-- Faz a API reconhecer as funções novas na hora.
notify pgrst, 'reload schema';

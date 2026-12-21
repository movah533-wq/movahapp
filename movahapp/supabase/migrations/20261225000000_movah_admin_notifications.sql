-- Movah: notificações de administração no perfil normal de quem é admin
-- Migration aditiva e idempotente: pode rodar em projeto que já tem o banco completo.
-- No Supabase: SQL Editor -> New query -> colar este arquivo inteiro -> Run.
--
-- Eventos que notificam todos os admins ativos (não suspensos), na mesma
-- lista de notificações do perfil normal:
-- 1) Nova solicitação de compra de programa aguardando Pix (admin_sale)
-- 2) Novo pedido da loja aguardando Pix (admin_sale)
-- 3) Nova denúncia aberta (admin_report)
-- 4) Novo usuário cadastrado (admin_user)
-- Quem fez a ação não é notificado pela própria ação. A limpeza de
-- notificações lidas após 30 minutos vale para estas também.
-- Usuário comum não recebe nem lê: a RLS de notifications já é
-- recipient_id = auth.uid() e não muda aqui.

-- Novos tipos de notificação.
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'like','comment','follow','follow_request','follow_accepted','message',
    'mention','program','order','system',
    'admin_sale','admin_report','admin_user'
  ));

-- Trava contra duplicar: um evento gera no máximo uma notificação por admin.
create unique index if not exists notifications_admin_event_uniq
  on public.notifications (recipient_id, type, entity_id)
  where type in ('admin_sale','admin_report','admin_user') and entity_id is not null;

create or replace function public.notify_admins(
  p_type text,
  p_entity_type text,
  p_entity_id uuid,
  p_actor_id uuid,
  p_message text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  select p.id, p_actor_id, p_type, p_entity_type, p_entity_id, left(p_message, 500)
    from public.profiles p
   where p.role = 'admin'
     and p.is_suspended = false
     and (p_actor_id is null or p.id <> p_actor_id)
  on conflict do nothing;
end;
$$;

revoke all on function public.notify_admins(text, text, uuid, uuid, text) from public;
revoke all on function public.notify_admins(text, text, uuid, uuid, text) from anon;
revoke all on function public.notify_admins(text, text, uuid, uuid, text) from authenticated;
grant execute on function public.notify_admins(text, text, uuid, uuid, text) to service_role;

-- Valor em reais para a mensagem (ex.: R$ 149,90).
create or replace function public.format_brl(cents integer)
returns text
language sql
immutable
as $$
  select 'R$ ' || (cents / 100)::text || ',' || lpad((cents % 100)::text, 2, '0');
$$;

-- 1+2) Venda aguardando Pix: programa ou loja (pagamento manual pendente).
create or replace function public.notify_admins_new_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  item_label text;
begin
  if new.provider <> 'manual_whatsapp' or new.status <> 'pending' then
    return new;
  end if;

  if new.program_id is not null then
    select 'programa "' || title || '"' into item_label
      from public.training_programs where id = new.program_id;
  elsif new.order_id is not null then
    select 'pedido da loja: ' || string_agg(quantity || '× ' || product_name, ', ')
      into item_label
      from public.order_items where order_id = new.order_id;
  end if;
  item_label := coalesce(item_label, 'compra');

  perform public.notify_admins(
    'admin_sale',
    'admin_order',
    new.id,
    new.user_id,
    'Nova venda aguardando Pix: ' || item_label || ' — '
      || public.format_brl(new.amount_cents)
      || coalesce(', código ' || new.request_code, '') || '.'
  );
  return new;
exception when others then
  -- Notificar admin nunca pode derrubar a compra do usuário.
  return new;
end;
$$;

drop trigger if exists notify_admins_new_sale_trigger on public.payments;
create trigger notify_admins_new_sale_trigger
  after insert on public.payments
  for each row execute function public.notify_admins_new_sale();

-- 3) Nova denúncia aberta.
create or replace function public.notify_admins_new_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.notify_admins(
    'admin_report',
    'admin_report',
    new.id,
    new.reporter_id,
    'Nova denúncia aberta (' || new.target_type || '): ' || left(new.reason, 200)
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists notify_admins_new_report_trigger on public.reports;
create trigger notify_admins_new_report_trigger
  after insert on public.reports
  for each row execute function public.notify_admins_new_report();

-- 4) Novo usuário cadastrado.
create or replace function public.notify_admins_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.notify_admins(
    'admin_user',
    'admin_user',
    new.id,
    new.id,
    'Novo usuário cadastrado na Movah: @' || new.username || '.'
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists notify_admins_new_user_trigger on public.profiles;
create trigger notify_admins_new_user_trigger
  after insert on public.profiles
  for each row execute function public.notify_admins_new_user();

notify pgrst, 'reload schema';

-- ============================================================
-- Movah — Sair de desafio/programa + acesso de cortesia
-- (2026-12-26)
--
-- Sair é escolha da própria pessoa: perde o acesso às aulas e
-- sai do grupo da turma, mas o progresso fica guardado.
-- Gratuito pode voltar enquanto estiver aberto (com vaga);
-- quem já pagou (ou ganhou cortesia) mantém o direito de
-- voltar sem pagar de novo dentro do prazo de acesso.
-- Sair NÃO é reembolso: devolução segue as regras existentes.
-- No Admin, dar acesso sem pagamento (cortesia) e tirar o
-- acesso, com registro de quem liberou e notificação.
-- Tirar o acesso no Admin encerra também o direito de voltar.
-- Desafio com prêmio já encerrado: sair depois do fim não
-- muda ranking nem ganhadores (resultado fica travado).
-- ============================================================

alter table public.challenge_participants
  drop constraint if exists challenge_participants_status_check;
alter table public.challenge_participants
  add constraint challenge_participants_status_check
  check (status in ('active','left','revoked','refunded'));

alter table public.program_enrollments
  drop constraint if exists program_enrollments_status_check;
alter table public.program_enrollments
  add constraint program_enrollments_status_check
  check (status in ('active','left','expired','revoked','refunded'));

alter table public.challenge_participants
  add column if not exists left_at timestamptz,
  add column if not exists prize_result_locked boolean not null default false,
  add column if not exists granted_by uuid references public.profiles(id) on delete set null,
  add column if not exists granted_at timestamptz;

alter table public.program_enrollments
  add column if not exists left_at timestamptz,
  add column if not exists granted_by uuid references public.profiles(id) on delete set null,
  add column if not exists granted_at timestamptz;

comment on column public.challenge_participants.granted_by is
  'Admin que liberou o acesso de cortesia (ou readmitiu), quando houver.';
comment on column public.program_enrollments.granted_by is
  'Admin que liberou o acesso de cortesia (ou readmitiu), quando houver.';

-- Direito de voltar sem pagar de novo: saiu por vontade
-- própria tendo pago (pagamento confirmado, sem reembolso)
-- ou tendo cortesia. Prêmio encerrado sem resultado travado
-- não volta (não muda ganhadores depois do fim).
create or replace function public.challenge_return_right(
  target_challenge_id uuid, target_user_id uuid
)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.challenge_participants cp
    join public.challenges c on c.id = cp.challenge_id
    left join public.payments p on p.id = cp.payment_id
    where cp.challenge_id = target_challenge_id
      and cp.user_id = target_user_id
      and cp.status = 'left'
      and (
        cp.source = 'admin'
        or (cp.source = 'payment' and p.status = 'approved')
      )
      and not (
        c.prize_title is not null
        and public.challenge_has_ended(c.id)
        and not cp.prize_result_locked
      )
  );
$$;

create or replace function public.program_return_right(
  target_program_id uuid, target_user_id uuid
)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.program_enrollments e
    left join public.payments p on p.id = e.payment_id
    where e.program_id = target_program_id
      and e.user_id = target_user_id
      and e.status = 'left'
      and (e.expires_at is null or e.expires_at > now())
      and (
        e.source = 'admin'
        or (e.source = 'payment' and p.status = 'approved')
      )
  );
$$;

revoke all on function public.challenge_return_right(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.program_return_right(uuid, uuid)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Sair / voltar — desafio
-- ------------------------------------------------------------

create or replace function public.leave_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  participant_row public.challenge_participants;
  challenge_row public.challenges;
begin
  if auth.uid() is null then
    raise exception 'Entre para sair do desafio.';
  end if;
  select * into challenge_row from public.challenges
   where id = target_challenge_id;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  update public.challenge_participants
     set status = 'left',
         left_at = now(),
         prize_result_locked = prize_result_locked
           or (challenge_row.prize_title is not null
               and public.challenge_has_ended(challenge_row.id)),
         updated_at = now()
   where challenge_id = target_challenge_id
     and user_id = auth.uid()
     and status = 'active'
  returning * into participant_row;
  if not found then
    raise exception 'Você não está participando deste desafio.';
  end if;
  perform public.sync_challenge_group_member(target_challenge_id, auth.uid(), false);
  -- Mesmo quem criou o desafio sai do grupo ao sair dele.
  if challenge_row.conversation_id is not null then
    delete from public.conversation_participants
     where conversation_id = challenge_row.conversation_id
       and user_id = auth.uid();
  end if;
  return jsonb_build_object(
    'left', true,
    'can_return', public.challenge_return_right(target_challenge_id, auth.uid()),
    'price_cents', challenge_row.price_cents
  );
end;
$$;

revoke all on function public.leave_challenge(uuid) from public, anon;
grant execute on function public.leave_challenge(uuid) to authenticated;

create or replace function public.return_to_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  group_id uuid;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para voltar ao desafio.';
  end if;
  if not public.challenge_is_adult(auth.uid()) then
    raise exception 'Os desafios são para maiores de 18 anos. Confirme sua idade na conta para participar.';
  end if;
  select * into challenge_row from public.challenges
   where id = target_challenge_id;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if public.is_challenge_participant(target_challenge_id) then
    group_id := public.sync_challenge_group_member(target_challenge_id, auth.uid(), true);
    return jsonb_build_object('already_participant', true, 'conversation_id', group_id);
  end if;
  if not public.challenge_return_right(target_challenge_id, auth.uid()) then
    raise exception 'Seu acesso a este desafio não está guardado para voltar sem pagar. Entre pela página do desafio.';
  end if;
  update public.challenge_participants
     set status = 'active', left_at = null, joined_at = now(), updated_at = now()
   where challenge_id = target_challenge_id
     and user_id = auth.uid()
     and status = 'left';
  group_id := public.sync_challenge_group_member(target_challenge_id, auth.uid(), true);
  return jsonb_build_object('already_participant', false, 'conversation_id', group_id);
end;
$$;

revoke all on function public.return_to_challenge(uuid) from public, anon;
grant execute on function public.return_to_challenge(uuid) to authenticated;

-- Entrar grátis: quem saiu pode voltar; quem foi removido
-- pela Movah, não. Quem tinha acesso pago/cortesia e o
-- desafio ficou grátis volta sem perder o registro do acesso.
create or replace function public.join_free_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  existing_row public.challenge_participants;
  group_id uuid;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para participar.';
  end if;
  if not public.challenge_is_adult(auth.uid()) then
    raise exception 'Os desafios são para maiores de 18 anos. Confirme sua idade na conta para participar.';
  end if;
  perform pg_advisory_xact_lock(hashtext('movah-challenge-' || target_challenge_id::text));

  select * into challenge_row from public.challenges
   where id = target_challenge_id for share;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if public.is_challenge_participant(challenge_row.id) then
    group_id := public.sync_challenge_group_member(challenge_row.id, auth.uid(), true);
    return jsonb_build_object('already_participant', true, 'conversation_id', group_id);
  end if;
  select * into existing_row from public.challenge_participants
   where challenge_id = challenge_row.id and user_id = auth.uid();
  if found and existing_row.status = 'left'
     and public.challenge_return_right(challenge_row.id, auth.uid()) then
    return public.return_to_challenge(challenge_row.id);
  end if;
  if challenge_row.price_cents > 0 then
    raise exception 'Este desafio é pago: a entrada é pelo Pix no WhatsApp.';
  end if;
  if found and existing_row.status = 'revoked' then
    raise exception 'Sua entrada neste desafio foi encerrada pela Movah e não pode ser reativada por aqui. Fale com a Movah se achar que foi engano.';
  end if;
  perform public.assert_challenge_joinable(challenge_row);

  insert into public.challenge_participants
    (challenge_id, user_id, payment_id, status, source)
  values (challenge_row.id, auth.uid(), null, 'active', 'free')
  on conflict (challenge_id, user_id) do update
    set status = 'active', source = 'free', payment_id = null,
        granted_by = null, granted_at = null, left_at = null,
        prize_result_locked = false,
        joined_at = now(), updated_at = now();

  group_id := public.sync_challenge_group_member(challenge_row.id, auth.uid(), true);
  return jsonb_build_object('already_participant', false, 'conversation_id', group_id);
end;
$$;

revoke all on function public.join_free_challenge(uuid) from public, anon;
grant execute on function public.join_free_challenge(uuid) to authenticated;

-- ------------------------------------------------------------
-- Sair / voltar / entrar grátis — programa
-- ------------------------------------------------------------

create or replace function public.leave_program(target_program_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  program_row public.training_programs;
begin
  if auth.uid() is null then
    raise exception 'Entre para sair do programa.';
  end if;
  select * into program_row from public.training_programs
   where id = target_program_id;
  if not found then
    raise exception 'Programa não encontrado.';
  end if;
  update public.program_enrollments
     set status = 'left', left_at = now(), updated_at = now()
   where program_id = target_program_id
     and user_id = auth.uid()
     and status = 'active'
     and (expires_at is null or expires_at > now());
  if not found then
    raise exception 'Você não está neste programa.';
  end if;
  return jsonb_build_object(
    'left', true,
    'can_return', public.program_return_right(target_program_id, auth.uid()),
    'price_cents', program_row.price_cents
  );
end;
$$;

revoke all on function public.leave_program(uuid) from public, anon;
grant execute on function public.leave_program(uuid) to authenticated;

create or replace function public.return_to_program(target_program_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para voltar ao programa.';
  end if;
  if public.has_program_access(target_program_id)
     and not public.is_platform_admin() then
    return jsonb_build_object('already_enrolled', true);
  end if;
  if not public.program_return_right(target_program_id, auth.uid()) then
    raise exception 'Seu acesso a este programa não está guardado para voltar sem pagar. Entre pela página do programa.';
  end if;
  update public.program_enrollments
     set status = 'active', left_at = null, updated_at = now()
   where program_id = target_program_id
     and user_id = auth.uid()
     and status = 'left';
  return jsonb_build_object('already_enrolled', false);
end;
$$;

revoke all on function public.return_to_program(uuid) from public, anon;
grant execute on function public.return_to_program(uuid) to authenticated;

create or replace function public.join_free_program(target_program_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  program_row public.training_programs;
  existing_row public.program_enrollments;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para se matricular.';
  end if;
  select * into program_row from public.training_programs
   where id = target_program_id for share;
  if not found then
    raise exception 'Programa não encontrado.';
  end if;
  select * into existing_row from public.program_enrollments
   where program_id = target_program_id and user_id = auth.uid();
  if found and existing_row.status = 'active'
     and (existing_row.expires_at is null or existing_row.expires_at > now()) then
    return jsonb_build_object('already_enrolled', true);
  end if;
  if found and existing_row.status = 'left'
     and public.program_return_right(target_program_id, auth.uid()) then
    return public.return_to_program(target_program_id);
  end if;
  if program_row.price_cents > 0 then
    raise exception 'Este programa é pago: a entrada é pelo Pix no WhatsApp.';
  end if;
  if program_row.status <> 'published' then
    raise exception 'Este programa não está aberto para matrícula.';
  end if;
  if found and existing_row.status = 'revoked' then
    raise exception 'Sua matrícula neste programa foi encerrada pela Movah e não pode ser reativada por aqui. Fale com a Movah se achar que foi engano.';
  end if;
  insert into public.program_enrollments
    (user_id, program_id, payment_id, status, source, starts_at, expires_at)
  values (auth.uid(), target_program_id, null, 'active', 'free', now(), null)
  on conflict (user_id, program_id) do update
    set status = 'active', source = 'free', payment_id = null,
        granted_by = null, granted_at = null, left_at = null,
        starts_at = now(), expires_at = null, updated_at = now();
  return jsonb_build_object('already_enrolled', false);
end;
$$;

revoke all on function public.join_free_program(uuid) from public, anon;
grant execute on function public.join_free_program(uuid) to authenticated;

-- Meu estado em cada programa (para a vitrine saber se estou
-- dentro, se saí e se posso voltar sem pagar de novo).
create or replace function public.my_program_access()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'program_id', e.program_id,
    'status', case
      when e.status = 'active' and e.expires_at is not null and e.expires_at <= now()
        then 'expired' else e.status end,
    'can_return', public.program_return_right(e.program_id, auth.uid()),
    'source', e.source
  )), '[]'::jsonb)
  from public.program_enrollments e
  where e.user_id = auth.uid();
$$;

revoke all on function public.my_program_access() from public, anon;
grant execute on function public.my_program_access() to authenticated;

-- Quem já pagou e saiu não compra de novo sem querer.
create or replace function public.guard_duplicate_paid_access()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.challenge_id is not null
     and public.challenge_return_right(new.challenge_id, new.user_id) then
    raise exception 'Você já pagou por este desafio e saiu: volte pela página dele, sem pagar de novo.';
  end if;
  if new.program_id is not null
     and public.program_return_right(new.program_id, new.user_id) then
    raise exception 'Você já pagou por este programa e saiu: volte pela página dele, sem pagar de novo.';
  end if;
  return new;
end;
$$;

drop trigger if exists payments_guard_duplicate_paid_access on public.payments;
create trigger payments_guard_duplicate_paid_access
  before insert on public.payments
  for each row execute function public.guard_duplicate_paid_access();

-- Anúncio não vende de novo pra quem saiu tendo direito de voltar.
create or replace function public.user_already_has_source(
  target_user_id uuid, source_type_input text, source_id_input uuid
)
returns boolean
language sql stable security definer set search_path = public as $$
  select case source_type_input
    when 'challenge' then exists (
      select 1 from public.challenge_participants
      where challenge_id = source_id_input and user_id = target_user_id
        and status = 'active')
      or public.challenge_return_right(source_id_input, target_user_id)
    when 'program' then exists (
      select 1 from public.program_enrollments
      where program_id = source_id_input and user_id = target_user_id
        and status = 'active'
        and (expires_at is null or expires_at > now()))
      or public.program_return_right(source_id_input, target_user_id)
    when 'product' then exists (
      select 1 from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where oi.product_id = source_id_input and o.user_id = target_user_id
        and o.status in ('paid','processing','shipped','delivered'))
    else false
  end;
$$;

revoke all on function public.user_already_has_source(uuid, text, uuid)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Admin: cortesia e tirar acesso (desafio e programa)
-- ------------------------------------------------------------

create or replace function public.admin_set_challenge_participant(
  target_challenge_id uuid,
  target_user_id uuid,
  make_active boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  existing_row public.challenge_participants;
  payment_status text;
  new_source text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode mexer nos participantes.';
  end if;
  select * into challenge_row from public.challenges
   where id = target_challenge_id for share;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if not exists (select 1 from public.profiles
                  where id = target_user_id and is_suspended = false) then
    raise exception 'Pessoa não encontrada ou suspensa.';
  end if;
  select * into existing_row from public.challenge_participants
   where challenge_id = target_challenge_id and user_id = target_user_id;

  if make_active then
    if existing_row.status = 'active' then
      return jsonb_build_object('active', true, 'already_active', true);
    end if;
    if not public.challenge_is_adult(target_user_id) then
      raise exception 'Os desafios são para maiores de 18 anos: esta pessoa ainda não confirmou a maioridade na conta.';
    end if;
    if challenge_row.status = 'draft' then
      raise exception 'Publique o desafio antes de dar acesso a alguém.';
    end if;
    if challenge_row.prize_title is not null
       and public.challenge_has_ended(challenge_row.id)
       and not coalesce(existing_row.prize_result_locked, false) then
      raise exception 'Este desafio com prêmio já terminou: dar acesso agora mudaria o resultado.';
    end if;
    select status into payment_status from public.payments
     where id = existing_row.payment_id;
    new_source := case
      when existing_row.source = 'payment' and payment_status = 'approved'
        then 'payment'
      else 'admin'
    end;
    insert into public.challenge_participants
      (challenge_id, user_id, payment_id, status, source, granted_by, granted_at)
    values (target_challenge_id, target_user_id, null, 'active', 'admin',
            auth.uid(), now())
    on conflict (challenge_id, user_id) do update
      set status = 'active',
          source = new_source,
          granted_by = auth.uid(),
          granted_at = now(),
          left_at = null,
          joined_at = now(),
          updated_at = now();
    perform public.sync_challenge_group_member(target_challenge_id, target_user_id, true);
    insert into public.notifications
      (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'challenge', 'challenge', target_challenge_id,
      'A Movah liberou seu acesso ao desafio ' || challenge_row.title
      || ', sem pagamento. Bora participar!');
  else
    if existing_row is null or existing_row.status = 'revoked' then
      return jsonb_build_object('active', false, 'already_removed', true);
    end if;
    update public.challenge_participants
       set status = 'revoked', left_at = null, updated_at = now()
     where challenge_id = target_challenge_id and user_id = target_user_id;
    perform public.sync_challenge_group_member(target_challenge_id, target_user_id, false);
    if challenge_row.conversation_id is not null then
      delete from public.conversation_participants
       where conversation_id = challenge_row.conversation_id
         and user_id = target_user_id;
    end if;
    insert into public.notifications
      (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'challenge', 'challenge', target_challenge_id,
      'Seu acesso ao desafio ' || challenge_row.title
      || ' foi encerrado pela Movah. Se achar que foi engano, fale com a Movah.');
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, details)
  values (auth.uid(),
    case when make_active
      then 'challenge_grant_access' else 'challenge_remove_access' end,
    'challenge', target_challenge_id,
    jsonb_build_object(
      'user_id', target_user_id,
      'previous_status', existing_row.status,
      'previous_source', existing_row.source));

  return jsonb_build_object('active', make_active);
end;
$$;

revoke all on function public.admin_set_challenge_participant(uuid, uuid, boolean)
  from public, anon;
grant execute on function public.admin_set_challenge_participant(uuid, uuid, boolean)
  to authenticated;

create or replace function public.admin_set_program_enrollment(
  target_program_id uuid,
  target_user_id uuid,
  make_active boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  program_row public.training_programs;
  existing_row public.program_enrollments;
  payment_status text;
  new_source text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode mexer nos acessos.';
  end if;
  select * into program_row from public.training_programs
   where id = target_program_id for share;
  if not found then
    raise exception 'Programa não encontrado.';
  end if;
  if not exists (select 1 from public.profiles
                  where id = target_user_id and is_suspended = false) then
    raise exception 'Pessoa não encontrada ou suspensa.';
  end if;
  select * into existing_row from public.program_enrollments
   where program_id = target_program_id and user_id = target_user_id;

  if make_active then
    if existing_row.status = 'active'
       and (existing_row.expires_at is null or existing_row.expires_at > now()) then
      return jsonb_build_object('active', true, 'already_active', true);
    end if;
    if program_row.status = 'draft' then
      raise exception 'Publique o programa antes de dar acesso a alguém.';
    end if;
    select status into payment_status from public.payments
     where id = existing_row.payment_id;
    new_source := case
      when existing_row.source = 'payment' and payment_status = 'approved'
        then 'payment'
      else 'admin'
    end;
    insert into public.program_enrollments
      (user_id, program_id, payment_id, status, source,
       starts_at, expires_at, granted_by, granted_at)
    values (target_user_id, target_program_id, null, 'active', 'admin',
            now(), null, auth.uid(), now())
    on conflict (user_id, program_id) do update
      set status = 'active',
          source = new_source,
          granted_by = auth.uid(),
          granted_at = now(),
          left_at = null,
          starts_at = least(public.program_enrollments.starts_at, now()),
          expires_at = null,
          updated_at = now();
    insert into public.notifications
      (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'program', 'program', target_program_id,
      'A Movah liberou seu acesso ao programa ' || program_row.title
      || ', sem pagamento. Bom treino!');
  else
    if existing_row is null or existing_row.status = 'revoked' then
      return jsonb_build_object('active', false, 'already_removed', true);
    end if;
    update public.program_enrollments
       set status = 'revoked', left_at = null, updated_at = now()
     where program_id = target_program_id and user_id = target_user_id;
    insert into public.notifications
      (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (target_user_id, auth.uid(), 'program', 'program', target_program_id,
      'Seu acesso ao programa ' || program_row.title
      || ' foi encerrado pela Movah. Se achar que foi engano, fale com a Movah.');
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, details)
  values (auth.uid(),
    case when make_active
      then 'program_grant_access' else 'program_remove_access' end,
    'program', target_program_id,
    jsonb_build_object(
      'user_id', target_user_id,
      'previous_status', existing_row.status,
      'previous_source', existing_row.source));

  return jsonb_build_object('active', make_active);
end;
$$;

revoke all on function public.admin_set_program_enrollment(uuid, uuid, boolean)
  from public, anon;
grant execute on function public.admin_set_program_enrollment(uuid, uuid, boolean)
  to authenticated;

-- ------------------------------------------------------------
-- Lista de desafios com meu estado de saída/retorno
-- ------------------------------------------------------------

create or replace function public.list_challenges()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  admin boolean := public.is_platform_admin();
  result jsonb;
begin
  if me is null then
    raise exception 'Entre para ver os desafios.';
  end if;
  select coalesce(jsonb_agg(row_data order by sort_status, sort_created desc), '[]'::jsonb)
    into result
  from (
    select
      ((case when admin or public.is_challenge_participant(c.id)
              then to_jsonb(c)
              else to_jsonb(c) - 'conversation_id' - 'created_by' end)
        || jsonb_build_object(
          'participants_count', (
            select count(*) from public.challenge_participants cp
            where cp.challenge_id = c.id and cp.status = 'active'
          ),
          'spots_taken', public.challenge_spots_taken(c.id),
          'days_count', (
            select count(*) from public.challenge_days d where d.challenge_id = c.id
          ),
          'items_count', (
            select count(*) from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            where d.challenge_id = c.id
          ),
          'videos_count', (
            select count(*) from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            where d.challenge_id = c.id and i.item_type = 'video'
          ),
          'recipes_count', (
            select count(*) from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            where d.challenge_id = c.id and i.item_type = 'recipe'
          ),
          'tasks_count', (
            select count(*) from public.challenge_items i
            join public.challenge_days d on d.id = i.day_id
            where d.challenge_id = c.id and i.item_type = 'task'
          ),
          'my_status', (
            select cp.status from public.challenge_participants cp
            where cp.challenge_id = c.id and cp.user_id = me
          ),
          'my_can_return', public.challenge_return_right(c.id, me),
          'my_source', (
            select cp.source from public.challenge_participants cp
            where cp.challenge_id = c.id and cp.user_id = me
          ),
          'my_checkins', (
            select count(*) from public.challenge_checkins ck
            where ck.challenge_id = c.id and ck.user_id = me
          )
        )) as row_data,
      case c.status when 'published' then 0 when 'draft' then 1 else 2 end as sort_status,
      c.created_at as sort_created
    from public.challenges c
    where admin
       or c.status = 'published'
       or public.is_challenge_participant(c.id)
       or exists (
         select 1 from public.challenge_participants cp
         where cp.challenge_id = c.id and cp.user_id = me
           and cp.status = 'left'
       )
  ) rows;
  return result;
end;
$$;

revoke all on function public.list_challenges() from public, anon;
grant execute on function public.list_challenges() to authenticated;

-- Ranking/ganhadores: quem saiu depois do fim do prêmio
-- continua no resultado travado; quem saiu antes, fora.
create or replace function public.challenge_ranking(target_challenge_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
  winners_count int;
begin
  if not (public.is_platform_admin() or public.is_challenge_participant(target_challenge_id)) then
    raise exception 'O ranking é só para quem está no desafio.';
  end if;
  select c.prize_winners_count into winners_count
    from public.challenges c where c.id = target_challenge_id;
  select coalesce(jsonb_agg(row_data order by position), '[]'::jsonb)
    into result
  from (
    select
      jsonb_build_object(
        'user_id', ranked.user_id,
        'username', ranked.username,
        'display_name', ranked.display_name,
        'avatar_path', ranked.avatar_path,
        'avatar_external_url', ranked.avatar_external_url,
        'checkins', ranked.checkins,
        'points', ranked.checkins,
        'days_done', ranked.days_done,
        'joined_at', ranked.joined_at,
        'position', ranked.position,
        'in_prize_zone', winners_count is not null
          and ranked.checkins > 0
          and ranked.position <= winners_count
      ) as row_data,
      ranked.position
    from (
      select
        p.id as user_id,
        p.username,
        p.display_name,
        p.avatar_path,
        p.avatar_external_url,
        count(ck.item_id)::int as checkins,
        count(distinct d.id)::int as days_done,
        cp.joined_at,
        row_number() over (
          order by count(ck.item_id) desc, cp.joined_at asc, p.id asc
        )::int as position
      from public.challenge_participants cp
      join public.profiles p on p.id = cp.user_id
      left join public.challenge_checkins ck
        on ck.challenge_id = cp.challenge_id and ck.user_id = cp.user_id
      left join public.challenge_items i on i.id = ck.item_id
      left join public.challenge_days d on d.id = i.day_id
      where cp.challenge_id = target_challenge_id
        and (cp.status = 'active'
             or (cp.status = 'left' and cp.prize_result_locked))
      group by p.id, p.username, p.display_name, p.avatar_path,
               p.avatar_external_url, cp.joined_at
    ) ranked
  ) rows;
  return result;
end;
$$;

revoke all on function public.challenge_ranking(uuid) from public, anon;
grant execute on function public.challenge_ranking(uuid) to authenticated;

create or replace function public.challenge_winners(target_challenge_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  ended boolean;
  result jsonb;
begin
  select * into challenge_row from public.challenges where id = target_challenge_id;
  if not found then
    raise exception 'Desafio não encontrado.';
  end if;
  if not (
    public.is_platform_admin()
    or public.is_challenge_participant(target_challenge_id)
    or challenge_row.status = 'published'
  ) then
    raise exception 'Este desafio não está disponível.';
  end if;
  ended := challenge_row.status = 'archived'
    or (challenge_row.ends_on is not null
        and challenge_row.ends_on < public.movah_today());
  if not ended or challenge_row.prize_title is null then
    return jsonb_build_object(
      'ended', ended,
      'winners_count', coalesce(challenge_row.prize_winners_count, 0),
      'winners', '[]'::jsonb
    );
  end if;
  select coalesce(jsonb_agg(row_data order by position), '[]'::jsonb)
    into result
  from (
    select
      jsonb_build_object(
        'user_id', ranked.user_id,
        'username', ranked.username,
        'display_name', ranked.display_name,
        'avatar_path', ranked.avatar_path,
        'avatar_external_url', ranked.avatar_external_url,
        'checkins', ranked.checkins,
        'points', ranked.checkins,
        'days_done', ranked.days_done,
        'joined_at', ranked.joined_at,
        'position', ranked.position,
        'in_prize_zone', true
      ) as row_data,
      ranked.position
    from (
      select
        p.id as user_id,
        p.username,
        p.display_name,
        p.avatar_path,
        p.avatar_external_url,
        count(ck.item_id)::int as checkins,
        count(distinct d.id)::int as days_done,
        cp.joined_at,
        row_number() over (
          order by count(ck.item_id) desc, cp.joined_at asc, p.id asc
        )::int as position
      from public.challenge_participants cp
      join public.profiles p on p.id = cp.user_id
      left join public.challenge_checkins ck
        on ck.challenge_id = cp.challenge_id and ck.user_id = cp.user_id
      left join public.challenge_items i on i.id = ck.item_id
      left join public.challenge_days d on d.id = i.day_id
      where cp.challenge_id = target_challenge_id
        and (cp.status = 'active'
             or (cp.status = 'left' and cp.prize_result_locked))
      group by p.id, p.username, p.display_name, p.avatar_path,
               p.avatar_external_url, cp.joined_at
      having count(ck.item_id) > 0
    ) ranked
    where ranked.position <= coalesce(challenge_row.prize_winners_count, 0)
  ) rows;
  return jsonb_build_object(
    'ended', true,
    'winners_count', coalesce(challenge_row.prize_winners_count, 0),
    'winners', result
  );
end;
$$;

revoke all on function public.challenge_winners(uuid) from public, anon;
grant execute on function public.challenge_winners(uuid) to authenticated;

notify pgrst, 'reload schema';

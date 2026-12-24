-- ============================================================
-- Movah — Perfil de profissional (2026-12-23)
-- Personal, nutricionista e outras especialidades que o dono
-- aprovar. A pessoa solicita no app; o dono (admin) aprova,
-- recusa ou suspende no Admin, com registro de quem revisou
-- e notificação pra pessoa. Só profissional aprovado e ativo
-- mostra selo, página e serviços. Contratar usa o fluxo que
-- já existe: Pix manual pelo WhatsApp de vendas da Movah,
-- solicitação pendente com código e prazo de 48 horas,
-- confirmação do dono depois de conferir o Pix na conta.
-- A comissão da Movah (% ou valor fixo, configurável pelo
-- dono, com valor próprio por profissional se ele quiser)
-- fica congelada na solicitação e registrada por venda
-- confirmada — só admin vê ou altera comissão; moderador
-- não tem área comercial nem aprova profissional.
-- Sem promessa de resultado de saúde e sem diagnóstico:
-- o registro profissional é opcional e informado pela
-- própria pessoa. Perfil privado só mostra a página pra
-- seguidor aceito; bloqueado nunca vê.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Selo no perfil: especialidade pública só de aprovado.
--    Cópia mantida pelo banco (trigger abaixo); ninguém
--    escreve nela direto.
-- ------------------------------------------------------------

alter table public.profiles
  add column if not exists professional_specialty text
    check (professional_specialty is null
           or char_length(btrim(professional_specialty)) between 2 and 80);

comment on column public.profiles.professional_specialty is
  'Selo de profissional aprovado pelo dono: especialidade exibida no perfil. Nulo = sem selo. Mantida por trigger a partir de professional_profiles.';

create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  expected_specialty text;
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    if new.role is distinct from old.role or new.is_suspended is distinct from old.is_suspended then
      raise exception 'Somente o admin da plataforma pode alterar papel ou suspensão.';
    end if;
    if new.can_publish_reels is distinct from old.can_publish_reels
       or new.can_publish_permanent is distinct from old.can_publish_permanent then
      raise exception 'Somente o admin da Movah pode conceder ou retirar permissões de publicação.';
    end if;
  end if;

  -- O selo de profissional só muda para o valor que a página
  -- aprovada manda (trigger de sincronização) ou pelo admin.
  if auth.uid() is not null
     and new.professional_specialty is distinct from old.professional_specialty
     and not public.is_platform_admin() then
    select case when pp.status = 'approved' and pp.is_active
                then pp.specialty else null end
      into expected_specialty
      from public.professional_profiles pp
     where pp.user_id = old.id;
    if new.professional_specialty is distinct from expected_specialty then
      raise exception 'O selo de profissional só aparece com aprovação do dono da Movah.';
    end if;
  end if;

  if auth.uid() is not null
     and old.role = 'admin'
     and old.is_suspended = false
     and (new.role <> 'admin' or new.is_suspended = true)
     and not exists (
       select 1 from public.profiles other_admin
       where other_admin.id <> old.id
         and other_admin.role = 'admin'
         and other_admin.is_suspended = false
     ) then
    raise exception 'A Movah precisa manter pelo menos um admin ativo.';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- 2) Tabelas
-- ------------------------------------------------------------

create table if not exists public.professional_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  specialty text not null
    check (char_length(btrim(specialty)) between 2 and 80),
  professional_bio text not null default ''
    check (char_length(professional_bio) <= 2000),
  -- Foto própria da página profissional (bucket avatars, pasta da pessoa).
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  -- Registro informado pela própria pessoa (ex.: CREF, CRN). Opcional.
  registration_label text
    check (registration_label is null
           or char_length(btrim(registration_label)) between 2 and 80),
  service_mode text not null default 'online'
    check (service_mode in ('online', 'presencial', 'ambos')),
  location_text text
    check (location_text is null or char_length(btrim(location_text)) <= 120),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'suspended')),
  -- O profissional pode pausar a própria página sem perder a aprovação.
  is_active boolean not null default true,
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '' check (char_length(review_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists professional_profiles_status_idx
  on public.professional_profiles (status, requested_at);

create table if not exists public.professional_services (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  price_cents integer not null check (price_cents > 0 and price_cents <= 100000000),
  currency text not null default 'BRL' check (currency = 'BRL'),
  -- Como o serviço é entregue, em texto simples (ex.: "60 minutos",
  -- "4 semanas de acompanhamento"). Nunca promessa de resultado.
  duration_text text
    check (duration_text is null or char_length(btrim(duration_text)) <= 80),
  service_mode text not null default 'online'
    check (service_mode in ('online', 'presencial', 'ambos')),
  is_active boolean not null default true,
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists professional_services_professional_idx
  on public.professional_services (professional_id, is_active, position, created_at);

-- Comissão geral da Movah (uma linha). Começa em 0%: o dono
-- define o valor no Admin antes de aprovar profissionais.
create table if not exists public.professional_commission_settings (
  id uuid primary key default '00000000-0000-4000-8000-000000000002'::uuid,
  commission_type text not null default 'percent'
    check (commission_type in ('percent', 'fixed')),
  commission_percent numeric(5,2) not null default 0
    check (commission_percent >= 0 and commission_percent <= 100),
  commission_fixed_cents integer not null default 0
    check (commission_fixed_cents >= 0 and commission_fixed_cents <= 100000000),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.professional_commission_settings (id)
values ('00000000-0000-4000-8000-000000000002'::uuid)
on conflict (id) do nothing;

-- Comissão própria de um profissional (opcional; sem linha,
-- vale a comissão geral). Só admin vê e altera.
create table if not exists public.professional_commission_overrides (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  commission_type text not null check (commission_type in ('percent', 'fixed')),
  commission_percent numeric(5,2) not null default 0
    check (commission_percent >= 0 and commission_percent <= 100),
  commission_fixed_cents integer not null default 0
    check (commission_fixed_cents >= 0 and commission_fixed_cents <= 100000000),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Comissão de cada venda de serviço, congelada na solicitação
-- e confirmada junto com o Pix. Só admin vê.
create table if not exists public.professional_sale_commissions (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references public.payments(id) on delete cascade,
  professional_id uuid references public.profiles(id) on delete set null,
  professional_username text not null default '',
  service_title text not null default '',
  amount_cents integer not null check (amount_cents >= 0),
  commission_type text not null check (commission_type in ('percent', 'fixed')),
  commission_percent numeric(5,2) not null default 0,
  commission_fixed_cents integer not null default 0,
  commission_cents integer not null default 0 check (commission_cents >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'reversed', 'cancelled')),
  confirmed_at timestamptz,
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists professional_sale_commissions_professional_idx
  on public.professional_sale_commissions (professional_id, status, created_at desc);

-- A solicitação de serviço mora em payments, igual a programa,
-- desafio e loja: mesmo código, prazo, já paguei, cancelar,
-- confirmar e reembolsar. Os textos congelados guardam o que
-- foi contratado mesmo se o serviço mudar depois.
alter table public.payments
  add column if not exists professional_id uuid
    references public.profiles(id) on delete set null,
  add column if not exists professional_service_id uuid
    references public.professional_services(id) on delete set null,
  add column if not exists professional_service_title text,
  add column if not exists professional_username text;

create index if not exists payments_professional_idx
  on public.payments (professional_id, created_at desc)
  where professional_id is not null;

-- Uma solicitação pendente por pessoa e serviço (reaproveita,
-- igual ao programa/desafio).
create unique index if not exists payments_professional_service_pending_uniq
  on public.payments (user_id, professional_service_id)
  where status = 'pending' and professional_service_id is not null;

-- Comprador lê o que contratou; comissão não mora em payments.
-- O alvo da solicitação agora também pode ser um serviço.
alter table public.payments drop constraint if exists payments_target_check;
alter table public.payments add constraint payments_target_check
  check (order_id is not null or program_id is not null
         or challenge_id is not null or professional_service_id is not null);

grant select (professional_id, professional_service_id,
              professional_service_title, professional_username)
  on public.payments to authenticated;

-- Notificações novas: pra pessoa (professional) e pro dono
-- (admin_professional, solicitação pra revisar).
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'like','comment','follow','follow_request','follow_accepted','message',
    'mention','program','order','system','group','challenge','offer',
    'professional',
    'admin_sale','admin_report','admin_user',
    'admin_pix_reported','admin_buyer_cancelled','admin_address_corrected',
    'admin_professional'
  ));

-- ------------------------------------------------------------
-- 3) Quem pode ver a página do profissional
-- ------------------------------------------------------------

create or replace function public.is_approved_professional(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.professional_profiles pp
    join public.profiles p on p.id = pp.user_id
    where pp.user_id = target_id
      and pp.status = 'approved'
      and pp.is_active
      and p.is_suspended = false
  );
$$;

-- Página profissional respeita perfil privado e bloqueio.
-- Moderador não tem bypass comercial: vê como visitante comum.
-- Admin vê pra revisar/aprovar.
create or replace function public.can_view_professional_page(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and (target.is_suspended = false or target.id = auth.uid()
             or public.is_platform_admin())
        and (target.id = auth.uid() or public.is_platform_admin()
             or not public.is_blocked_between(auth.uid(), target.id))
        and (
          target.id = auth.uid()
          or public.is_platform_admin()
          or target.is_private = false
          or exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = target.id
              and f.status = 'accepted'
          )
        )
    );
$$;

revoke all on function public.is_approved_professional(uuid) from public, anon;
grant execute on function public.is_approved_professional(uuid) to authenticated;
revoke all on function public.can_view_professional_page(uuid) from public, anon;
grant execute on function public.can_view_professional_page(uuid) to authenticated;

-- ------------------------------------------------------------
-- 4) RLS
-- ------------------------------------------------------------

alter table public.professional_profiles enable row level security;
alter table public.professional_services enable row level security;
alter table public.professional_commission_settings enable row level security;
alter table public.professional_commission_overrides enable row level security;
alter table public.professional_sale_commissions enable row level security;

drop policy if exists professional_profiles_select on public.professional_profiles;
create policy professional_profiles_select on public.professional_profiles
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_platform_admin()
    or (status = 'approved' and is_active
        and public.can_view_professional_page(user_id))
  );

-- Escrever na página é só pelas funções abaixo (solicitar,
-- pausar, revisar): ninguém se aprova sozinho pela API.
drop policy if exists professional_profiles_write_admin on public.professional_profiles;
create policy professional_profiles_write_admin on public.professional_profiles
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists professional_services_select on public.professional_services;
create policy professional_services_select on public.professional_services
  for select to authenticated
  using (
    professional_id = auth.uid()
    or public.is_platform_admin()
    or (is_active
        and public.is_approved_professional(professional_id)
        and public.can_view_professional_page(professional_id))
  );

-- Serviço só de profissional aprovado, e só o dono dele cadastra.
drop policy if exists professional_services_insert on public.professional_services;
create policy professional_services_insert on public.professional_services
  for insert to authenticated
  with check (
    professional_id = auth.uid()
    and public.is_approved_professional(auth.uid())
  );

drop policy if exists professional_services_update on public.professional_services;
create policy professional_services_update on public.professional_services
  for update to authenticated
  using (professional_id = auth.uid() or public.is_platform_admin())
  with check (professional_id = auth.uid() or public.is_platform_admin());

drop policy if exists professional_services_delete on public.professional_services;
create policy professional_services_delete on public.professional_services
  for delete to authenticated
  using (professional_id = auth.uid() or public.is_platform_admin());

-- Comissão: só admin, em tudo. Moderador não vê nem altera.
drop policy if exists professional_commission_settings_admin
  on public.professional_commission_settings;
create policy professional_commission_settings_admin
  on public.professional_commission_settings
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists professional_commission_overrides_admin
  on public.professional_commission_overrides;
create policy professional_commission_overrides_admin
  on public.professional_commission_overrides
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists professional_sale_commissions_admin
  on public.professional_sale_commissions;
create policy professional_sale_commissions_admin
  on public.professional_sale_commissions
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

grant select, insert, update, delete on public.professional_profiles to authenticated;
grant select, insert, update, delete on public.professional_services to authenticated;
grant select, insert, update, delete on public.professional_commission_settings to authenticated;
grant select, insert, update, delete on public.professional_commission_overrides to authenticated;
grant select, insert, update, delete on public.professional_sale_commissions to authenticated;

-- ------------------------------------------------------------
-- 5) Gatilhos: selo sincronizado, serviço protegido,
--    comissão acompanhando o Pix
-- ------------------------------------------------------------

create or replace function public.sync_professional_specialty()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  target_id uuid := coalesce(new.user_id, old.user_id);
  expected text;
begin
  select case when pp.status = 'approved' and pp.is_active
              then pp.specialty else null end
    into expected
    from public.professional_profiles pp
   where pp.user_id = target_id;
  update public.profiles
     set professional_specialty = expected
   where id = target_id
     and professional_specialty is distinct from expected;
  return coalesce(new, old);
end;
$$;

drop trigger if exists sync_professional_specialty_trigger
  on public.professional_profiles;
create trigger sync_professional_specialty_trigger
  after insert or update or delete on public.professional_profiles
  for each row execute function public.sync_professional_specialty();

revoke all on function public.sync_professional_specialty()
  from public, anon, authenticated;

create or replace function public.protect_professional_service()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null
       and not public.is_approved_professional(new.professional_id) then
      raise exception 'Serviço só aparece para profissional aprovado pelo dono da Movah.';
    end if;
    if (select count(*) from public.professional_services
         where professional_id = new.professional_id) >= 50 then
      raise exception 'Limite de 50 serviços por profissional. Apague um serviço antigo para cadastrar outro.';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.professional_id is distinct from old.professional_id then
      raise exception 'O serviço não pode mudar de profissional.';
    end if;
    -- Pausar/apagar o próprio serviço vale mesmo se a aprovação
    -- foi suspensa; editar preço/título pede aprovação ativa.
    if auth.uid() is not null
       and not public.is_platform_admin()
       and not public.is_approved_professional(old.professional_id)
       and (new.title is distinct from old.title
            or new.description is distinct from old.description
            or new.price_cents is distinct from old.price_cents
            or new.is_active is distinct from old.is_active and new.is_active) then
      raise exception 'Sua página de profissional não está aprovada e ativa no momento.';
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists protect_professional_service_trigger
  on public.professional_services;
create trigger protect_professional_service_trigger
  before insert or update on public.professional_services
  for each row execute function public.protect_professional_service();

revoke all on function public.protect_professional_service()
  from public, anon, authenticated;

-- Comissão acompanha o destino do Pix; profissional é avisado
-- da venda confirmada (e do reembolso, se acontecer).
create or replace function public.sync_professional_sale_commission()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.professional_service_id is null and new.professional_id is null then
    return new;
  end if;
  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'approved' then
    update public.professional_sale_commissions
       set status = 'confirmed', confirmed_at = now(), updated_at = now()
     where payment_id = new.id and status = 'pending';
    if new.professional_id is not null
       and new.professional_id is distinct from new.user_id then
      insert into public.notifications
        (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        new.professional_id, new.user_id, 'professional', 'payment', new.id,
        'Venda confirmada: "' || coalesce(new.professional_service_title, 'serviço')
          || '" (' || coalesce(new.request_code, '') || ', '
          || public.format_brl(new.amount_cents)
          || '). Combine a entrega com quem contratou.'
      );
    end if;
  elsif new.status = 'refunded' then
    update public.professional_sale_commissions
       set status = 'reversed', reversed_at = now(), updated_at = now()
     where payment_id = new.id and status in ('pending', 'confirmed');
    if new.professional_id is not null
       and new.professional_id is distinct from new.user_id then
      insert into public.notifications
        (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        new.professional_id, auth.uid(), 'professional', 'payment', new.id,
        'Reembolso registrado na venda "'
          || coalesce(new.professional_service_title, 'serviço')
          || '" (' || coalesce(new.request_code, '') || ').'
      );
    end if;
  elsif new.status in ('cancelled', 'expired', 'rejected') then
    update public.professional_sale_commissions
       set status = 'cancelled', updated_at = now()
     where payment_id = new.id and status = 'pending';
  end if;
  return new;
exception when others then
  -- Comissão/aviso nunca derruba a confirmação do Pix.
  return new;
end;
$$;

drop trigger if exists sync_professional_sale_commission_trigger
  on public.payments;
create trigger sync_professional_sale_commission_trigger
  after update of status on public.payments
  for each row execute function public.sync_professional_sale_commission();

revoke all on function public.sync_professional_sale_commission()
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- 6) Solicitar / editar a própria página de profissional
-- ------------------------------------------------------------

create or replace function public.request_professional_profile(
  p_specialty text,
  p_professional_bio text,
  p_photo_path text,
  p_registration_label text,
  p_service_mode text,
  p_location_text text,
  p_responsibility_accepted boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  existing public.professional_profiles;
  saved public.professional_profiles;
  clean_specialty text := btrim(coalesce(p_specialty, ''));
  clean_bio text := btrim(coalesce(p_professional_bio, ''));
  clean_photo text := nullif(btrim(coalesce(p_photo_path, '')), '');
  clean_registration text := nullif(btrim(coalesce(p_registration_label, '')), '');
  clean_mode text := coalesce(nullif(btrim(coalesce(p_service_mode, '')), ''), 'online');
  clean_location text := nullif(btrim(coalesce(p_location_text, '')), '');
  my_username text;
  becomes_pending boolean := false;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para solicitar.';
  end if;
  if not public.challenge_is_adult(auth.uid()) then
    raise exception 'Ser profissional na Movah é para maiores de 18 anos. Confirme sua idade na conta.';
  end if;
  if coalesce(p_responsibility_accepted, false) is not true then
    raise exception 'Confirme que as informações são verdadeiras e que você responde pelo serviço que oferece.';
  end if;
  if char_length(clean_specialty) < 2 or char_length(clean_specialty) > 80 then
    raise exception 'Informe sua especialidade (ex.: Personal trainer, Nutricionista).';
  end if;
  if char_length(clean_bio) < 20 or char_length(clean_bio) > 2000 then
    raise exception 'Conte um pouco do seu trabalho (pelo menos 20 caracteres), sem prometer resultado.';
  end if;
  if clean_mode not in ('online', 'presencial', 'ambos') then
    raise exception 'Escolha como você atende: online, presencial ou os dois.';
  end if;
  if clean_registration is not null and char_length(clean_registration) > 80 then
    raise exception 'O registro profissional está longo demais.';
  end if;
  if clean_location is not null and char_length(clean_location) > 120 then
    raise exception 'O local de atendimento está longo demais.';
  end if;
  if clean_photo is not null
     and (clean_photo not like auth.uid()::text || '/%'
          or clean_photo like '%..%') then
    raise exception 'Foto inválida. Envie a foto de novo.';
  end if;

  select * into existing from public.professional_profiles
   where user_id = auth.uid() for update;

  if found and existing.status = 'suspended' then
    raise exception 'Sua página de profissional foi suspensa pela Movah. Fale com a Movah para pedir revisão.';
  end if;

  if not found then
    insert into public.professional_profiles (
      user_id, specialty, professional_bio, photo_path,
      registration_label, service_mode, location_text, status
    ) values (
      auth.uid(), clean_specialty, clean_bio, clean_photo,
      clean_registration, clean_mode, clean_location, 'pending'
    )
    returning * into saved;
    becomes_pending := true;
  elsif existing.status = 'approved'
        and lower(btrim(existing.specialty)) = lower(clean_specialty) then
    -- Editar bio/foto/registro mantendo a especialidade aprovada
    -- não tira o selo do ar.
    update public.professional_profiles
       set professional_bio = clean_bio,
           photo_path = clean_photo,
           registration_label = clean_registration,
           service_mode = clean_mode,
           location_text = clean_location,
           updated_at = now()
     where user_id = auth.uid()
    returning * into saved;
  else
    -- Nova especialidade (ou nova solicitação depois de recusa)
    -- volta pra análise do dono: selo e serviços somem até aprovar.
    update public.professional_profiles
       set specialty = clean_specialty,
           professional_bio = clean_bio,
           photo_path = clean_photo,
           registration_label = clean_registration,
           service_mode = clean_mode,
           location_text = clean_location,
           status = 'pending',
           requested_at = now(),
           reviewed_by = null,
           reviewed_at = null,
           review_note = '',
           updated_at = now()
     where user_id = auth.uid()
    returning * into saved;
    becomes_pending := existing.status is distinct from 'pending';
  end if;

  if becomes_pending then
    select username into my_username from public.profiles where id = auth.uid();
    perform public.notify_admins(
      'admin_professional', 'professional_profile', auth.uid(), auth.uid(),
      'Nova solicitação de profissional: @' || coalesce(my_username, '')
        || ' (' || clean_specialty || '). Revise no Admin, em Profissionais.'
    );
  end if;

  return to_jsonb(saved);
end;
$$;

revoke all on function public.request_professional_profile(text, text, text, text, text, text, boolean)
  from public, anon;
grant execute on function public.request_professional_profile(text, text, text, text, text, text, boolean)
  to authenticated;

-- Pausar / voltar a mostrar a própria página aprovada.
create or replace function public.set_my_professional_active(p_is_active boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  saved public.professional_profiles;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta.';
  end if;
  update public.professional_profiles
     set is_active = coalesce(p_is_active, true), updated_at = now()
   where user_id = auth.uid()
  returning * into saved;
  if not found then
    raise exception 'Você ainda não tem página de profissional.';
  end if;
  return to_jsonb(saved);
end;
$$;

revoke all on function public.set_my_professional_active(boolean) from public, anon;
grant execute on function public.set_my_professional_active(boolean) to authenticated;

-- Desistir de ser profissional: apaga página e serviços.
-- Vendas já feitas ficam registradas (textos congelados).
create or replace function public.delete_my_professional_profile()
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta.';
  end if;
  delete from public.professional_services where professional_id = auth.uid();
  delete from public.professional_profiles where user_id = auth.uid();
  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_my_professional_profile() from public, anon;
grant execute on function public.delete_my_professional_profile() to authenticated;

-- ------------------------------------------------------------
-- 7) Dono revisa: aprova, recusa ou suspende (só admin)
-- ------------------------------------------------------------

create or replace function public.admin_review_professional(
  p_user_id uuid,
  p_decision text,
  p_note text,
  p_specialty text
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  target public.professional_profiles;
  saved public.professional_profiles;
  clean_note text := btrim(coalesce(p_note, ''));
  clean_specialty text := nullif(btrim(coalesce(p_specialty, '')), '');
  notice text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o dono/admin da Movah aprova profissionais.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém aprova a própria página de profissional. Outro admin precisa revisar.';
  end if;
  if p_decision not in ('approved', 'rejected', 'suspended') then
    raise exception 'Decisão inválida.';
  end if;
  if p_decision in ('rejected', 'suspended') and char_length(clean_note) < 3 then
    raise exception 'Escreva o motivo: a pessoa recebe esse texto na notificação.';
  end if;
  if char_length(clean_note) > 500 then
    raise exception 'O motivo está longo demais.';
  end if;
  if clean_specialty is not null
     and (char_length(clean_specialty) < 2 or char_length(clean_specialty) > 80) then
    raise exception 'Confira a especialidade.';
  end if;

  select * into target from public.professional_profiles
   where user_id = p_user_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.';
  end if;

  update public.professional_profiles
     set status = p_decision,
         specialty = coalesce(clean_specialty, specialty),
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         review_note = clean_note,
         updated_at = now()
   where user_id = p_user_id
  returning * into saved;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'review_professional', 'professional_profile', p_user_id,
    jsonb_build_object(
      'decision', p_decision,
      'specialty', saved.specialty,
      'previous_status', target.status,
      'note', clean_note
    )
  );

  notice := case p_decision
    when 'approved' then
      'Você foi aprovado como profissional na Movah (' || saved.specialty
        || ')! Seu selo já aparece no perfil. Cadastre seus serviços na aba Profissional do seu perfil.'
    when 'rejected' then
      'Sua solicitação de profissional não foi aprovada agora. Motivo: '
        || clean_note || ' Você pode ajustar e solicitar de novo.'
    else
      'Sua página de profissional foi suspensa pela Movah. Motivo: ' || clean_note
  end;

  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  values (p_user_id, auth.uid(), 'professional', 'professional_profile', p_user_id, notice);

  return to_jsonb(saved);
end;
$$;

revoke all on function public.admin_review_professional(uuid, text, text, text)
  from public, anon;
grant execute on function public.admin_review_professional(uuid, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 8) Comissão: configurar (só admin) e listar pro Admin
-- ------------------------------------------------------------

create or replace function public.admin_set_professional_commission(
  p_commission_type text,
  p_commission_percent numeric,
  p_commission_fixed_cents integer
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  saved public.professional_commission_settings;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o dono/admin da Movah configura a comissão.';
  end if;
  if p_commission_type not in ('percent', 'fixed') then
    raise exception 'Escolha comissão em porcentagem ou valor fixo.';
  end if;
  if coalesce(p_commission_percent, 0) < 0 or coalesce(p_commission_percent, 0) > 100 then
    raise exception 'A porcentagem precisa ficar entre 0 e 100.';
  end if;
  if coalesce(p_commission_fixed_cents, 0) < 0 then
    raise exception 'O valor fixo não pode ser negativo.';
  end if;
  update public.professional_commission_settings
     set commission_type = p_commission_type,
         commission_percent = coalesce(p_commission_percent, 0),
         commission_fixed_cents = coalesce(p_commission_fixed_cents, 0),
         updated_by = auth.uid(),
         updated_at = now()
   where id = '00000000-0000-4000-8000-000000000002'::uuid
  returning * into saved;
  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'set_professional_commission', 'professional_commission', saved.id,
    jsonb_build_object(
      'commission_type', saved.commission_type,
      'commission_percent', saved.commission_percent,
      'commission_fixed_cents', saved.commission_fixed_cents
    )
  );
  return to_jsonb(saved);
end;
$$;

revoke all on function public.admin_set_professional_commission(text, numeric, integer)
  from public, anon;
grant execute on function public.admin_set_professional_commission(text, numeric, integer)
  to authenticated;

-- Comissão própria de um profissional; p_clear volta pra geral.
create or replace function public.admin_set_professional_commission_override(
  p_user_id uuid,
  p_commission_type text,
  p_commission_percent numeric,
  p_commission_fixed_cents integer,
  p_clear boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  saved public.professional_commission_overrides;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o dono/admin da Movah configura a comissão.';
  end if;
  if coalesce(p_clear, false) then
    delete from public.professional_commission_overrides where user_id = p_user_id;
    return jsonb_build_object('user_id', p_user_id, 'cleared', true);
  end if;
  if p_commission_type not in ('percent', 'fixed') then
    raise exception 'Escolha comissão em porcentagem ou valor fixo.';
  end if;
  if coalesce(p_commission_percent, 0) < 0 or coalesce(p_commission_percent, 0) > 100 then
    raise exception 'A porcentagem precisa ficar entre 0 e 100.';
  end if;
  if coalesce(p_commission_fixed_cents, 0) < 0 then
    raise exception 'O valor fixo não pode ser negativo.';
  end if;
  insert into public.professional_commission_overrides (
    user_id, commission_type, commission_percent,
    commission_fixed_cents, updated_by
  ) values (
    p_user_id, p_commission_type, coalesce(p_commission_percent, 0),
    coalesce(p_commission_fixed_cents, 0), auth.uid()
  )
  on conflict (user_id) do update
    set commission_type = excluded.commission_type,
        commission_percent = excluded.commission_percent,
        commission_fixed_cents = excluded.commission_fixed_cents,
        updated_by = auth.uid(),
        updated_at = now()
  returning * into saved;
  return to_jsonb(saved);
end;
$$;

revoke all on function public.admin_set_professional_commission_override(uuid, text, numeric, integer, boolean)
  from public, anon;
grant execute on function public.admin_set_professional_commission_override(uuid, text, numeric, integer, boolean)
  to authenticated;

-- Tudo que a tela Profissionais do Admin precisa, numa leitura.
create or replace function public.admin_list_professionals()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o dono/admin da Movah vê esta área.';
  end if;
  select jsonb_build_object(
    'settings', (
      select to_jsonb(s) from public.professional_commission_settings s
       where s.id = '00000000-0000-4000-8000-000000000002'::uuid
    ),
    'professionals', coalesce((
      select jsonb_agg(row_data order by status_order, requested_at desc)
      from (
        select
          jsonb_build_object(
            'user_id', pp.user_id,
            'username', p.username,
            'display_name', p.display_name,
            'avatar_path', p.avatar_path,
            'avatar_external_url', p.avatar_external_url,
            'is_private', p.is_private,
            'is_suspended', p.is_suspended,
            'specialty', pp.specialty,
            'professional_bio', pp.professional_bio,
            'photo_path', pp.photo_path,
            'registration_label', pp.registration_label,
            'service_mode', pp.service_mode,
            'location_text', pp.location_text,
            'status', pp.status,
            'is_active', pp.is_active,
            'requested_at', pp.requested_at,
            'reviewed_by', pp.reviewed_by,
            'reviewed_by_username', reviewer.username,
            'reviewed_at', pp.reviewed_at,
            'review_note', pp.review_note,
            'services', coalesce((
              select jsonb_agg(to_jsonb(svc) order by svc.position, svc.created_at)
                from public.professional_services svc
               where svc.professional_id = pp.user_id
            ), '[]'::jsonb),
            'commission_override', (
              select to_jsonb(o) from public.professional_commission_overrides o
               where o.user_id = pp.user_id
            ),
            'sales_confirmed_count', (
              select count(*) from public.professional_sale_commissions c
               where c.professional_id = pp.user_id and c.status = 'confirmed'
            ),
            'sales_revenue_cents', (
              select coalesce(sum(c.amount_cents), 0)
                from public.professional_sale_commissions c
               where c.professional_id = pp.user_id and c.status = 'confirmed'
            ),
            'commission_confirmed_cents', (
              select coalesce(sum(c.commission_cents), 0)
                from public.professional_sale_commissions c
               where c.professional_id = pp.user_id and c.status = 'confirmed'
            ),
            'sales_pending_count', (
              select count(*) from public.professional_sale_commissions c
               where c.professional_id = pp.user_id and c.status = 'pending'
            )
          ) as row_data,
          case pp.status when 'pending' then 0 when 'approved' then 1
               when 'suspended' then 2 else 3 end as status_order,
          pp.requested_at
        from public.professional_profiles pp
        join public.profiles p on p.id = pp.user_id
        left join public.profiles reviewer on reviewer.id = pp.reviewed_by
      ) rows
    ), '[]'::jsonb),
    'commissions', coalesce((
      select jsonb_agg(row_data order by created_at desc)
      from (
        select
          jsonb_build_object(
            'id', c.id,
            'payment_id', c.payment_id,
            'request_code', pay.request_code,
            'buyer_username', buyer.username,
            'professional_id', c.professional_id,
            'professional_username', c.professional_username,
            'service_title', c.service_title,
            'amount_cents', c.amount_cents,
            'commission_type', c.commission_type,
            'commission_percent', c.commission_percent,
            'commission_fixed_cents', c.commission_fixed_cents,
            'commission_cents', c.commission_cents,
            'status', c.status,
            'confirmed_at', c.confirmed_at,
            'created_at', c.created_at
          ) as row_data,
          c.created_at
        from public.professional_sale_commissions c
        join public.payments pay on pay.id = c.payment_id
        left join public.profiles buyer on buyer.id = pay.user_id
        order by c.created_at desc
        limit 300
      ) commission_rows
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.admin_list_professionals() from public, anon;
grant execute on function public.admin_list_professionals() to authenticated;

-- ------------------------------------------------------------
-- 9) Contratar serviço: mesmo Pix manual de programa/desafio
-- ------------------------------------------------------------

create or replace function public.create_professional_service_whatsapp_request(
  target_service_id uuid
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  settings public.platform_settings;
  service_row public.professional_services;
  professional_row public.professional_profiles;
  professional_profile public.profiles;
  existing_payment public.payments;
  created_payment public.payments;
  request_code text;
  expires_at timestamptz := now() + interval '48 hours';
  commission_row record;
  commission_cents integer;
begin
  if auth.uid() is null or not public.current_user_active() then
    raise exception 'Entre com uma conta ativa para contratar.';
  end if;

  settings := public.require_sales_settings();
  perform public.expire_manual_pix_requests();
  perform pg_advisory_xact_lock(hashtext('movah-pending-' || auth.uid()::text));
  perform pg_advisory_xact_lock(hashtext('movah-service-' || target_service_id::text));

  select * into service_row from public.professional_services
   where id = target_service_id for share;
  if not found or not service_row.is_active then
    raise exception 'Este serviço não está disponível para contratação.';
  end if;
  if service_row.professional_id = auth.uid() then
    raise exception 'Você não contrata o próprio serviço.';
  end if;

  select * into professional_row from public.professional_profiles
   where user_id = service_row.professional_id;
  if not found or professional_row.status <> 'approved'
     or not professional_row.is_active then
    raise exception 'Este profissional não está aprovado e ativo no momento.';
  end if;
  if not public.can_view_professional_page(service_row.professional_id) then
    raise exception 'Este perfil não está visível para você.';
  end if;

  select * into professional_profile from public.profiles
   where id = service_row.professional_id;
  if professional_profile.is_suspended then
    raise exception 'Este profissional não está disponível no momento.';
  end if;

  select * into existing_payment from public.payments
   where user_id = auth.uid()
     and professional_service_id = service_row.id
     and provider = 'manual_whatsapp'
     and status = 'pending'
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object(
      'payment', (to_jsonb(existing_payment) - 'raw_event'),
      'service_title', existing_payment.professional_service_title,
      'professional_username', existing_payment.professional_username,
      'professional_display_name', professional_profile.display_name,
      'specialty', professional_row.specialty,
      'settings', (to_jsonb(settings) - 'updated_by'),
      'reused', true
    );
  end if;

  perform public.assert_pending_request_limit(auth.uid());
  request_code := public.generate_purchase_request_code('MOV-S');

  begin
    insert into public.payments (
      user_id, professional_id, professional_service_id,
      professional_service_title, professional_username,
      provider, provider_payment_id, payment_method,
      pix_expires_at, status, amount_cents, currency, request_code,
      purchase_channel, raw_event
    ) values (
      auth.uid(), service_row.professional_id, service_row.id,
      service_row.title, professional_profile.username,
      'manual_whatsapp', request_code, 'pix',
      expires_at, 'pending', service_row.price_cents, service_row.currency,
      request_code, 'manual_whatsapp',
      jsonb_build_object(
        'channel', 'whatsapp',
        'service_title', service_row.title,
        'professional_username', professional_profile.username,
        'specialty', professional_row.specialty
      )
    )
    returning * into created_payment;
  exception when unique_violation then
    select * into existing_payment from public.payments
     where user_id = auth.uid()
       and professional_service_id = service_row.id
       and provider = 'manual_whatsapp'
       and status = 'pending'
     order by created_at desc limit 1;
    if found then
      return jsonb_build_object(
        'payment', (to_jsonb(existing_payment) - 'raw_event'),
        'service_title', existing_payment.professional_service_title,
        'professional_username', existing_payment.professional_username,
        'professional_display_name', professional_profile.display_name,
        'specialty', professional_row.specialty,
        'settings', (to_jsonb(settings) - 'updated_by'),
        'reused', true
      );
    end if;
    raise;
  end;

  -- Comissão congelada agora: mudar a configuração depois não
  -- muda solicitação já criada. Valor próprio do profissional
  -- vence o geral.
  select
    coalesce(o.commission_type, s.commission_type) as commission_type,
    coalesce(o.commission_percent, s.commission_percent) as commission_percent,
    coalesce(o.commission_fixed_cents, s.commission_fixed_cents)
      as commission_fixed_cents
  into commission_row
  from public.professional_commission_settings s
  left join public.professional_commission_overrides o
    on o.user_id = service_row.professional_id
  where s.id = '00000000-0000-4000-8000-000000000002'::uuid;

  commission_cents := case
    when commission_row.commission_type = 'fixed'
      then least(created_payment.amount_cents,
                 coalesce(commission_row.commission_fixed_cents, 0))
    else round(created_payment.amount_cents
               * coalesce(commission_row.commission_percent, 0) / 100)::integer
  end;

  insert into public.professional_sale_commissions (
    payment_id, professional_id, professional_username, service_title,
    amount_cents, commission_type, commission_percent,
    commission_fixed_cents, commission_cents, status
  ) values (
    created_payment.id, service_row.professional_id,
    professional_profile.username, service_row.title,
    created_payment.amount_cents,
    coalesce(commission_row.commission_type, 'percent'),
    coalesce(commission_row.commission_percent, 0),
    coalesce(commission_row.commission_fixed_cents, 0),
    commission_cents, 'pending'
  )
  on conflict (payment_id) do nothing;

  return jsonb_build_object(
    'payment', (to_jsonb(created_payment) - 'raw_event'),
    'service_title', service_row.title,
    'professional_username', professional_profile.username,
    'professional_display_name', professional_profile.display_name,
    'specialty', professional_row.specialty,
    'settings', (to_jsonb(settings) - 'updated_by'),
    'reused', false
  );
end;
$$;

revoke all on function public.create_professional_service_whatsapp_request(uuid)
  from public, anon;
grant execute on function public.create_professional_service_whatsapp_request(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 10) Contador do Admin ganha solicitações de profissional
-- ------------------------------------------------------------

drop function if exists public.admin_pending_counts();
create function public.admin_pending_counts()
returns table (pending_pix bigint, open_reports bigint, pending_professionals bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if v_role is null or v_role not in ('admin', 'moderator') then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  return query
  select
    case when v_role = 'admin' then (
      select count(*)::bigint
      from public.payments pay
      where pay.status = 'pending'
        and (pay.pix_expires_at is null or pay.pix_expires_at > now())
    ) else 0::bigint end,
    (
      select count(*)::bigint
      from public.reports r
      where r.status in ('open', 'reviewing')
    ),
    case when v_role = 'admin' then (
      select count(*)::bigint
      from public.professional_profiles pp
      where pp.status = 'pending'
    ) else 0::bigint end;
end;
$$;

revoke all on function public.admin_pending_counts() from public;
revoke all on function public.admin_pending_counts() from anon;
grant execute on function public.admin_pending_counts() to authenticated;

-- ------------------------------------------------------------
-- 11) Pix confirmado/reembolsado/expirado de serviço fala
--     "serviço contratado", não "pedido da loja". Mesmas
--     funções de antes, só com o ramo do profissional.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_confirm_manual_pix(target_payment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  payment public.payments;
  target_order public.orders;
  item_row record;
  product_row public.products;
  variant_row public.product_variants;
  older_reserved integer;
  program_title text;
  challenge_title text;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode confirmar Pix manual.';
  end if;

  select * into payment
  from public.payments
  where id = target_payment_id
  for update;

  if not found then
    raise exception 'Solicitação não encontrada.';
  end if;

  if payment.provider <> 'manual_whatsapp' then
    raise exception 'Esta função confirma somente Pix manual por WhatsApp.';
  end if;

  -- Idempotência: confirmar de novo não libera nem baixa estoque outra vez.
  if payment.status = 'approved' then
    return jsonb_build_object(
      'payment', to_jsonb(payment),
      'already_confirmed', true
    );
  end if;

  if payment.status in ('cancelled', 'expired', 'rejected', 'refunded', 'charged_back') then
    raise exception 'Esta solicitação já foi encerrada e não pode ser confirmada.';
  end if;

  -- Quem avisou que pagou não expira: confirmação tardia é permitida
  -- e fica auditada (late_confirmation) mais abaixo.
  if payment.buyer_paid_reported_at is null
     and payment.pix_expires_at is not null and payment.pix_expires_at <= now() then
    update public.payments
    set status = 'expired',
        cancellation_reason = coalesce(
          cancellation_reason,
          'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
        )
    where id = payment.id
    returning * into payment;

    if payment.order_id is not null then
      update public.orders
      set status = 'expired',
          cancellation_reason = coalesce(
            cancellation_reason,
            'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
          )
      where id = payment.order_id
        and status = 'pending_payment';
    end if;

    if payment.user_id is not null then
      insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        payment.user_id,
        auth.uid(),
        case when payment.challenge_id is not null then 'challenge'
             when payment.program_id is not null then 'program'
             when payment.professional_service_id is not null then 'professional'
             else 'order' end,
        'payment',
        payment.id,
        'A solicitação ' || payment.request_code || ' expirou e não pôde ser confirmada.'
      );
    end if;

    return jsonb_build_object(
      'payment', to_jsonb(payment),
      'expired', true,
      'already_confirmed', false
    );
  end if;

  if payment.program_id is not null then
    select title into program_title
    from public.training_programs
    where id = payment.program_id;

    if payment.user_id is null then
      raise exception 'Comprador não existe mais; não é possível liberar o programa.';
    end if;

    insert into public.program_enrollments (
      user_id, program_id, payment_id, status, source, starts_at, expires_at
    )
    values (
      payment.user_id, payment.program_id, payment.id, 'active', 'payment', now(), null
    )
    on conflict (user_id, program_id) do update
    set payment_id = excluded.payment_id,
        status = 'active',
        source = 'payment',
        starts_at = least(public.program_enrollments.starts_at, excluded.starts_at),
        expires_at = null;
  end if;

  if payment.challenge_id is not null then
    select title into challenge_title
    from public.challenges
    where id = payment.challenge_id;

    if payment.user_id is null then
      raise exception 'Comprador não existe mais; não é possível liberar o desafio.';
    end if;

    insert into public.challenge_participants (
      challenge_id, user_id, payment_id, status, source, joined_at, updated_at
    )
    values (
      payment.challenge_id, payment.user_id, payment.id, 'active', 'payment', now(), now()
    )
    on conflict (challenge_id, user_id) do update
    set payment_id = excluded.payment_id,
        status = 'active',
        source = 'payment',
        joined_at = least(public.challenge_participants.joined_at, excluded.joined_at),
        updated_at = now();

    perform public.sync_challenge_group_member(payment.challenge_id, payment.user_id, true);
  end if;

  if payment.order_id is not null then
    select * into target_order
    from public.orders
    where id = payment.order_id
    for update;

    if not found then
      raise exception 'Pedido ligado ao pagamento não foi encontrado.';
    end if;

    if target_order.total_cents <> payment.amount_cents then
      raise exception 'Valor do pagamento não confere com o total congelado do pedido.';
    end if;

    if target_order.status = 'pending_payment' then
      if target_order.shipping_mode = 'to_arrange'
         and target_order.shipping_agreed_at is null then
        raise exception 'Registre o frete combinado deste pedido antes de confirmar o Pix (pode ser R$ 0,00 se combinou frete grátis). O comprador precisa saber o total final.';
      end if;
      -- Trava em ordem estável e confere estoque antes de baixar.
      perform 1
      from public.products p
      where p.id in (
        select product_id from public.order_items
        where order_id = target_order.id and product_id is not null
      )
      order by p.id
      for update;

      perform 1
      from public.product_variants v
      where v.id in (
        select variant_id from public.order_items
        where order_id = target_order.id and variant_id is not null
      )
      order by v.id
      for update;

      for item_row in
        select *
        from public.order_items
        where order_id = target_order.id
        order by product_id nulls last, variant_id nulls last
      loop
        if item_row.product_id is null then
          raise exception 'Um item do pedido não existe mais no catálogo.';
        end if;

        select * into product_row
        from public.products
        where id = item_row.product_id;

        if not found then
          raise exception 'Um item do pedido não existe mais no catálogo.';
        end if;

        variant_row := null;
        if item_row.variant_id is not null then
          select * into variant_row
          from public.product_variants
          where id = item_row.variant_id
            and product_id = product_row.id;

          if not found then
            raise exception 'Uma variação do pedido não existe mais no catálogo.';
          end if;
        end if;

        -- Reservas pendentes mais antigas têm prioridade se o admin
        -- reduziu o estoque depois da criação dos pedidos.
        select coalesce(sum(oi.quantity), 0)::integer into older_reserved
        from public.order_items oi
        join public.orders o on o.id = oi.order_id
        where o.id <> target_order.id
          and o.purchase_channel = 'manual_whatsapp'
          and o.status = 'pending_payment'
          and (o.expires_at > now() or exists (
            select 1 from public.payments rp
            where rp.order_id = o.id and rp.status = 'pending'
              and rp.buyer_paid_reported_at is not null
          ))
          and o.created_at < target_order.created_at
          and oi.product_id = item_row.product_id
          and oi.variant_id is not distinct from item_row.variant_id;

        if (case when item_row.variant_id is not null
              then variant_row.stock_quantity
              else product_row.stock_quantity end)
           < item_row.quantity + older_reserved then
          raise exception 'Estoque insuficiente para confirmar "%". Confira o estoque ou cancele a solicitação.',
            item_row.product_name;
        end if;
      end loop;

      if target_order.stock_decremented_at is null then
        for item_row in
          select * from public.order_items where order_id = target_order.id
        loop
          if item_row.variant_id is not null then
            update public.product_variants
            set stock_quantity = stock_quantity - item_row.quantity
            where id = item_row.variant_id;
          else
            update public.products
            set stock_quantity = stock_quantity - item_row.quantity
            where id = item_row.product_id;
          end if;
        end loop;
      end if;

      update public.orders
      set status = 'paid',
          fulfillment_status = case
            when fulfillment_status = 'cancelled' then 'not_started'
            else fulfillment_status
          end,
          confirmed_by = auth.uid(),
          confirmed_at = now(),
          stock_decremented_at = coalesce(stock_decremented_at, now())
      where id = target_order.id
      returning * into target_order;
    elsif target_order.status not in ('paid', 'processing', 'shipped', 'delivered') then
      raise exception 'Pedido não está aguardando pagamento e não pode ser confirmado.';
    end if;
  end if;

  update public.payments
  set status = 'approved',
      confirmed_by = auth.uid(),
      confirmed_at = now()
  where id = payment.id
  returning * into payment;

  if payment.user_id is not null then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (
      payment.user_id,
      auth.uid(),
      case when payment.challenge_id is not null then 'challenge'
           when payment.program_id is not null then 'program'
           when payment.professional_service_id is not null then 'professional'
           else 'order' end,
      'payment',
      payment.id,
      case
        when payment.challenge_id is not null then
          'Pix confirmado! Você entrou no desafio ' ||
          coalesce(challenge_title, 'da Movah') || '. Código ' || payment.request_code || '.'
        when payment.program_id is not null then
          'Pix confirmado! Seu acesso ao programa ' ||
          coalesce(program_title, 'da Movah') || ' foi liberado. Código ' || payment.request_code || '.'
        when payment.professional_service_id is not null then
          'Pix confirmado! Você contratou "' ||
          coalesce(payment.professional_service_title, 'serviço') || '" de @' ||
          coalesce(payment.professional_username, 'profissional') ||
          '. Código ' || payment.request_code ||
          '. Combine a entrega com o profissional.'
        else
          'Pix confirmado! Seu pedido ' || payment.request_code ||
          ' foi confirmado e entrou em operação.'
      end
    );
  end if;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'confirm_manual_pix',
    'payment',
    payment.id,
    jsonb_build_object(
      'request_code', payment.request_code,
      'amount_cents', payment.amount_cents,
      'currency', payment.currency,
      'order_id', payment.order_id,
      'program_id', payment.program_id,
      'challenge_id', payment.challenge_id,
      'professional_id', payment.professional_id,
      'professional_service_id', payment.professional_service_id,
      'buyer_id', payment.user_id,
      'provider', payment.provider,
      'buyer_paid_reported_at', payment.buyer_paid_reported_at,
      'late_confirmation',
        payment.buyer_paid_reported_at is not null
        and payment.pix_expires_at is not null
        and payment.pix_expires_at <= now()
    )
  );

  return jsonb_build_object(
    'payment', to_jsonb(payment),
    'order', case when target_order.id is null then null else to_jsonb(target_order) end,
    'already_confirmed', false
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_refund_manual_pix(target_payment_id uuid, refund_reason_input text, restock_input boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  payment public.payments;
  target_order public.orders;
  clean_reason text := nullif(trim(coalesce(refund_reason_input, '')), '');
  enrollment_revoked boolean := false;
  restocked boolean := false;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode reembolsar Pix manual.';
  end if;
  if clean_reason is null or char_length(clean_reason) < 3 then
    raise exception 'Informe o motivo do reembolso (ele fica registrado e aparece para o comprador).';
  end if;
  if char_length(clean_reason) > 500 then
    raise exception 'O motivo está longo demais.';
  end if;

  select * into payment from public.payments
   where id = target_payment_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.';
  end if;
  if payment.provider <> 'manual_whatsapp' then
    raise exception 'Este reembolso vale somente para Pix manual por WhatsApp.';
  end if;
  if payment.status = 'refunded' then
    return jsonb_build_object(
      'payment', to_jsonb(payment), 'already_refunded', true
    );
  end if;
  if payment.status <> 'approved' then
    raise exception 'Só pagamento já confirmado pode ser reembolsado por aqui. Solicitação pendente se cancela (tratando a devolução se o comprador avisou que pagou).';
  end if;

  if payment.program_id is not null then
    update public.program_enrollments
       set status = 'refunded',
           expires_at = now()
     where program_id = payment.program_id
       and user_id = payment.user_id
       and payment_id = payment.id
       and status = 'active';
    enrollment_revoked := found;
  end if;

  if payment.challenge_id is not null then
    update public.challenge_participants
       set status = 'refunded', updated_at = now()
     where challenge_id = payment.challenge_id
       and user_id = payment.user_id
       and payment_id = payment.id
       and status = 'active';
    if found then
      enrollment_revoked := true;
      perform public.sync_challenge_group_member(payment.challenge_id, payment.user_id, false);
    end if;
  end if;

  if payment.order_id is not null then
    select * into target_order from public.orders
     where id = payment.order_id for update;
    if found then
      if coalesce(restock_input, true)
         and target_order.stock_decremented_at is not null then
        update public.product_variants v
           set stock_quantity = v.stock_quantity + oi.quantity
          from public.order_items oi
         where oi.order_id = target_order.id
           and oi.variant_id = v.id;
        update public.products p
           set stock_quantity = p.stock_quantity + oi.quantity
          from public.order_items oi
         where oi.order_id = target_order.id
           and oi.variant_id is null
           and oi.product_id = p.id;
        restocked := true;
      end if;
      update public.orders
         set status = 'refunded',
             fulfillment_status = case
               when fulfillment_status in ('not_started', 'preparing')
                 then 'cancelled'
               else fulfillment_status
             end,
             stock_decremented_at = case
               when restocked then null else stock_decremented_at
             end
       where id = target_order.id
       returning * into target_order;
    end if;
  end if;

  update public.payments
     set status = 'refunded',
         refunded_at = now(),
         refunded_by = auth.uid(),
         refund_reason = clean_reason
   where id = payment.id
   returning * into payment;

  if payment.user_id is not null then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    values (
      payment.user_id, auth.uid(),
      case when payment.challenge_id is not null then 'challenge'
           when payment.program_id is not null then 'program'
           when payment.professional_service_id is not null then 'professional'
           else 'order' end,
      'payment', payment.id,
      'Reembolso registrado pela Movah: ' || public.format_brl(payment.amount_cents)
        || ' da solicitação ' || coalesce(payment.request_code, '')
        || '. Motivo: ' || clean_reason
        || case when payment.challenge_id is not null
             then ' Sua participação no desafio foi encerrada.'
             when payment.program_id is not null
             then ' O acesso ao programa foi encerrado.'
           when payment.professional_service_id is not null
             then ' A contratação do serviço foi encerrada.'
             else ' Se o produto já foi entregue, combine a devolução no WhatsApp oficial.'
           end
    );
  end if;

  perform public.notify_admins(
    'admin_sale', 'admin_order', payment.id, auth.uid(),
    'Reembolso registrado: ' || coalesce(payment.request_code, '')
      || ' — ' || public.format_brl(payment.amount_cents)
      || '. Motivo: ' || clean_reason
  );

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'refund_manual_pix', 'payment', payment.id,
    jsonb_build_object(
      'request_code', payment.request_code,
      'amount_cents', payment.amount_cents,
      'currency', payment.currency,
      'order_id', payment.order_id,
      'program_id', payment.program_id,
      'challenge_id', payment.challenge_id,
      'professional_id', payment.professional_id,
      'professional_service_id', payment.professional_service_id,
      'buyer_id', payment.user_id,
      'reason', clean_reason,
      'enrollment_revoked', enrollment_revoked,
      'restocked', restocked
    )
  );

  return jsonb_build_object(
    'payment', to_jsonb(payment),
    'order', case when target_order.id is null then null else to_jsonb(target_order) end,
    'already_refunded', false,
    'enrollment_revoked', enrollment_revoked,
    'restocked', restocked
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.expire_manual_pix_requests()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  expired_count integer := 0;
begin
  with expired_payments as (
    update public.payments
    set status = 'expired',
        cancellation_reason = coalesce(
          cancellation_reason,
          'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
        )
    where provider = 'manual_whatsapp'
      and status = 'pending'
      and buyer_paid_reported_at is null
      and pix_expires_at is not null
      and pix_expires_at <= now()
    returning id, user_id, order_id, program_id, challenge_id, professional_service_id, request_code
  ),
  expired_orders as (
    update public.orders o
    set status = 'expired',
        cancellation_reason = coalesce(
          o.cancellation_reason,
          'Prazo de 48 horas para concluir a conversa e o Pix expirou.'
        )
    where o.purchase_channel = 'manual_whatsapp'
      and o.status = 'pending_payment'
      and o.expires_at is not null
      and o.expires_at <= now()
      and not exists (
        select 1 from public.payments p
        where p.order_id = o.id
          and p.status = 'pending'
          and p.buyer_paid_reported_at is not null
      )
    returning o.id
  ),
  notified as (
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
    select
      ep.user_id,
      null,
      case when ep.challenge_id is not null then 'challenge'
           when ep.program_id is not null then 'program'
           when ep.professional_service_id is not null then 'professional'
           else 'order' end,
      'payment',
      ep.id,
      'A solicitação ' || ep.request_code ||
        ' expirou porque o Pix não foi confirmado em 48 horas. Você pode fazer uma nova solicitação quando quiser.'
    from expired_payments ep
    where ep.user_id is not null
    returning id
  )
  select count(*) into expired_count from expired_payments;

  return expired_count;
end;
$function$;

notify pgrst, 'reload schema';

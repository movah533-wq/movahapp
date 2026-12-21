-- ============================================================
-- Movah — Públicos certeiros e banners (2026-12-21)
-- Produto, programa, desafio e anúncio podem ser destinados a
-- um público (todo mundo / homens / mulheres, faixa de idade
-- opcional) e atrelados a outro item real. A segmentação usa
-- SOMENTE o sexo informado pela pessoa (opcional), a idade da
-- data de nascimento do aceite legal e os cliques dela em
-- ofertas dentro da Movah. NUNCA evolução, peso, medidas ou
-- dados da área Saúde. Anúncio/banner oficial identificado
-- como patrocinado aparece para todo mundo: não existe mais
-- desligar ofertas; fechar um criativo só espaça aquele no dia.
-- Moderador não acessa nada disso.
-- ============================================================

-- ------------------------------------------------------------
-- Sexo informado pela pessoa (opcional, pode ficar em branco)
-- ------------------------------------------------------------
alter table public.profiles
  add column if not exists gender text
    check (gender is null or gender in ('male','female','other'));

-- ------------------------------------------------------------
-- Público + item atrelado nas 4 tabelas de oferta
-- ------------------------------------------------------------
alter table public.ad_creatives
  add column if not exists audience_gender text not null default 'all'
    check (audience_gender in ('all','male','female')),
  add column if not exists audience_age_min int
    check (audience_age_min is null or audience_age_min between 18 and 120),
  add column if not exists audience_age_max int
    check (audience_age_max is null or audience_age_max between 18 and 120),
  add column if not exists related_type text
    check (related_type is null or related_type in ('challenge','program','product')),
  add column if not exists related_id uuid;

alter table public.challenges
  add column if not exists audience_gender text not null default 'all'
    check (audience_gender in ('all','male','female')),
  add column if not exists audience_age_min int
    check (audience_age_min is null or audience_age_min between 18 and 120),
  add column if not exists audience_age_max int
    check (audience_age_max is null or audience_age_max between 18 and 120),
  add column if not exists related_type text
    check (related_type is null or related_type in ('challenge','program','product')),
  add column if not exists related_id uuid;

alter table public.training_programs
  add column if not exists audience_gender text not null default 'all'
    check (audience_gender in ('all','male','female')),
  add column if not exists audience_age_min int
    check (audience_age_min is null or audience_age_min between 18 and 120),
  add column if not exists audience_age_max int
    check (audience_age_max is null or audience_age_max between 18 and 120),
  add column if not exists related_type text
    check (related_type is null or related_type in ('challenge','program','product')),
  add column if not exists related_id uuid;

alter table public.products
  add column if not exists audience_gender text not null default 'all'
    check (audience_gender in ('all','male','female')),
  add column if not exists audience_age_min int
    check (audience_age_min is null or audience_age_min between 18 and 120),
  add column if not exists audience_age_max int
    check (audience_age_max is null or audience_age_max between 18 and 120),
  add column if not exists related_type text
    check (related_type is null or related_type in ('challenge','program','product')),
  add column if not exists related_id uuid;

-- Faixa de idade coerente e atrelado sempre aos pares.
do $$
declare
  target_table text;
begin
  foreach target_table in array array['ad_creatives','challenges','training_programs','products']
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = ('public.' || target_table)::regclass
        and conname = target_table || '_audience_age_check'
    ) then
      execute format(
        'alter table public.%I add constraint %I check (audience_age_min is null or audience_age_max is null or audience_age_min <= audience_age_max)',
        target_table, target_table || '_audience_age_check'
      );
    end if;
    if not exists (
      select 1 from pg_constraint
      where conrelid = ('public.' || target_table)::regclass
        and conname = target_table || '_related_pair_check'
    ) then
      execute format(
        'alter table public.%I add constraint %I check ((related_type is null) = (related_id is null))',
        target_table, target_table || '_related_pair_check'
      );
    end if;
  end loop;
end;
$$;

-- O item atrelado precisa existir de verdade e não ser ele mesmo.
create or replace function public.validate_audience_related()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  own_type text := case tg_table_name
    when 'challenges' then 'challenge'
    when 'training_programs' then 'program'
    when 'products' then 'product'
    else null
  end;
begin
  if new.related_type is null then
    return new;
  end if;
  if own_type is not null and new.related_type = own_type and new.related_id = new.id then
    raise exception 'Um item não pode ser atrelado a ele mesmo.';
  end if;
  if tg_table_name = 'ad_creatives'
     and new.related_type = new.destination_type
     and new.related_id = new.destination_id then
    raise exception 'O item atrelado do anúncio não pode ser o próprio destino dele.';
  end if;
  if public.sales_source_title(new.related_type, new.related_id) is null then
    raise exception 'O item atrelado escolhido não existe mais. Escolha outro.';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_audience_related() from public, anon, authenticated;

drop trigger if exists ad_creatives_validate_related on public.ad_creatives;
create trigger ad_creatives_validate_related
  before insert or update of related_type, related_id, destination_type, destination_id
  on public.ad_creatives
  for each row execute function public.validate_audience_related();

drop trigger if exists challenges_validate_related on public.challenges;
create trigger challenges_validate_related
  before insert or update of related_type, related_id
  on public.challenges
  for each row execute function public.validate_audience_related();

drop trigger if exists training_programs_validate_related on public.training_programs;
create trigger training_programs_validate_related
  before insert or update of related_type, related_id
  on public.training_programs
  for each row execute function public.validate_audience_related();

drop trigger if exists products_validate_related on public.products;
create trigger products_validate_related
  before insert or update of related_type, related_id
  on public.products
  for each row execute function public.validate_audience_related();

-- ------------------------------------------------------------
-- A pessoa entra neste público?
-- Quem não informou sexo/idade só recebe "todo mundo" sem faixa.
-- ------------------------------------------------------------
create or replace function public.audience_matches(
  target_user_id uuid,
  audience_gender_input text,
  audience_age_min_input int,
  audience_age_max_input int
)
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  informed_gender text;
  birth date;
  age_years int;
begin
  if coalesce(audience_gender_input, 'all') = 'all'
     and audience_age_min_input is null
     and audience_age_max_input is null then
    return true;
  end if;
  select gender into informed_gender from public.profiles where id = target_user_id;
  if coalesce(audience_gender_input, 'all') in ('male','female')
     and informed_gender is distinct from audience_gender_input then
    return false;
  end if;
  if audience_age_min_input is not null or audience_age_max_input is not null then
    select birth_date into birth
    from public.user_legal_consents where user_id = target_user_id;
    if birth is null then
      return false;
    end if;
    age_years := extract(year from age(current_date, birth))::int;
    if audience_age_min_input is not null and age_years < audience_age_min_input then
      return false;
    end if;
    if audience_age_max_input is not null and age_years > audience_age_max_input then
      return false;
    end if;
  end if;
  return true;
end;
$$;
revoke all on function public.audience_matches(uuid, text, int, int) from public, anon, authenticated;

-- Público do próprio item (desafio/programa/produto).
create or replace function public.item_audience_matches(
  target_user_id uuid,
  item_type_input text,
  item_id_input uuid
)
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  row_gender text;
  row_min int;
  row_max int;
begin
  case item_type_input
    when 'challenge' then
      select audience_gender, audience_age_min, audience_age_max
        into row_gender, row_min, row_max
      from public.challenges where id = item_id_input;
    when 'program' then
      select audience_gender, audience_age_min, audience_age_max
        into row_gender, row_min, row_max
      from public.training_programs where id = item_id_input;
    when 'product' then
      select audience_gender, audience_age_min, audience_age_max
        into row_gender, row_min, row_max
      from public.products where id = item_id_input;
    else
      return false;
  end case;
  if not found then
    return false;
  end if;
  return public.audience_matches(target_user_id, row_gender, row_min, row_max);
end;
$$;
revoke all on function public.item_audience_matches(uuid, text, uuid) from public, anon, authenticated;

-- Item atrelado de um item, como "tipo:id" (nulo se não tem).
create or replace function public.item_related_key(
  item_type_input text,
  item_id_input uuid
)
returns text
language sql stable security definer set search_path = public as $$
  select case item_type_input
    when 'challenge' then (
      select related_type || ':' || related_id::text
      from public.challenges
      where id = item_id_input and related_type is not null)
    when 'program' then (
      select related_type || ':' || related_id::text
      from public.training_programs
      where id = item_id_input and related_type is not null)
    when 'product' then (
      select related_type || ':' || related_id::text
      from public.products
      where id = item_id_input and related_type is not null)
  end;
$$;
revoke all on function public.item_related_key(text, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Interesse real da pessoa neste item (só cliques na Movah):
-- clicou nele > clicou no atrelado a ele / ele é o atrelado do
-- que ela clicou > clicou em coisas do mesmo tipo. Recente pesa.
-- ------------------------------------------------------------
create or replace function public.sales_interest_score(
  target_user_id uuid,
  item_type_input text,
  item_id_input uuid,
  related_type_input text default null,
  related_id_input uuid default null
)
returns numeric
language plpgsql stable security definer set search_path = public as $$
declare
  item_key text := item_type_input || ':' || item_id_input::text;
  own_related_key text := public.item_related_key(item_type_input, item_id_input);
  given_related_key text := case
    when related_type_input is not null and related_id_input is not null
    then related_type_input || ':' || related_id_input::text
  end;
  score numeric := 0;
begin
  -- Interesse direto no item (lead + clique em anúncio dele).
  select score
    + coalesce(sum(click_count), 0) * 10
    + coalesce(sum(case when last_seen_at > now() - interval '30 days' then 5 else 0 end), 0)
    into score
  from public.sales_leads
  where user_id = target_user_id
    and source_type = item_type_input
    and source_id = item_id_input;

  select score + count(*) * 10 into score
  from public.ad_events e
  join public.ad_creatives a on a.id = e.creative_id
  where e.user_id = target_user_id
    and e.kind = 'click'
    and a.destination_type = item_type_input
    and a.destination_id = item_id_input;

  -- Interesse no item atrelado a este (o do cadastro e o do anúncio).
  select score + coalesce(sum(click_count), 0) * 6 into score
  from public.sales_leads
  where user_id = target_user_id
    and (source_type || ':' || source_id::text) in (own_related_key, given_related_key);

  select score + count(*) * 6 into score
  from public.ad_events e
  join public.ad_creatives a on a.id = e.creative_id
  where e.user_id = target_user_id
    and e.kind = 'click'
    and (a.destination_type || ':' || a.destination_id::text) in (own_related_key, given_related_key);

  -- Este item é o atrelado de algo que a pessoa clicou.
  select score + coalesce(sum(click_count), 0) * 6 into score
  from public.sales_leads l
  where l.user_id = target_user_id
    and public.item_related_key(l.source_type, l.source_id) = item_key;

  select score + count(*) * 6 into score
  from public.ad_events e
  join public.ad_creatives a on a.id = e.creative_id
  where e.user_id = target_user_id
    and e.kind = 'click'
    and public.item_related_key(a.destination_type, a.destination_id) = item_key;

  -- Afinidade leve com o tipo (clicou em outros desafios etc.).
  select score + least(count(*), 5) into score
  from public.sales_leads
  where user_id = target_user_id
    and source_type = item_type_input
    and source_id <> item_id_input;

  return score;
end;
$$;
revoke all on function public.sales_interest_score(uuid, text, uuid, text, uuid)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Anúncios para exibir: público certo + ordem por interesse.
-- Sem desligar ofertas; fechar só espaça aquele criativo no dia.
-- ------------------------------------------------------------
create or replace function public.get_ads(placement_input text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if auth.uid() is null or not public.current_user_active() then
    return '[]'::jsonb;
  end if;
  if placement_input not in ('feed','stories','global') then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(row_data order by sort_score desc, sort_created desc), '[]'::jsonb)
    into result
  from (
    select
      ((to_jsonb(a)
        - 'audience_gender' - 'audience_age_min' - 'audience_age_max'
        - 'related_type' - 'related_id')
        || jsonb_build_object(
        'destination_title', public.sales_source_title(a.destination_type, a.destination_id),
        'impressions_today', (
          select count(*) from public.ad_events e
          where e.creative_id = a.id and e.user_id = auth.uid()
            and e.kind = 'impression'
            and e.created_at >= date_trunc('day', now())
        )
      )) as row_data,
      public.sales_interest_score(
        auth.uid(), a.destination_type, a.destination_id, a.related_type, a.related_id
      ) as sort_score,
      a.created_at as sort_created
    from public.ad_creatives a
    where a.is_active
      and placement_input = any(a.placements)
      and (a.starts_at is null or a.starts_at <= now())
      and (a.ends_at is null or a.ends_at > now())
      and public.sales_source_title(a.destination_type, a.destination_id) is not null
      and public.audience_matches(
        auth.uid(), a.audience_gender, a.audience_age_min, a.audience_age_max)
      and public.item_audience_matches(auth.uid(), a.destination_type, a.destination_id)
      and not public.user_already_has_source(auth.uid(), a.destination_type, a.destination_id)
      and (
        select count(*) from public.ad_events e
        where e.creative_id = a.id and e.user_id = auth.uid()
          and e.kind = 'impression'
          and e.created_at >= date_trunc('day', now())
      ) < a.max_impressions_per_day
      and not exists (
        select 1 from public.ad_events e
        where e.creative_id = a.id and e.user_id = auth.uid()
          and e.kind = 'dismiss'
          and e.created_at >= date_trunc('day', now())
      )
  ) rows;
  return result;
end;
$$;
revoke all on function public.get_ads(text) from public, anon;
grant execute on function public.get_ads(text) to authenticated;

-- ------------------------------------------------------------
-- Banners da coluna da direita (computador): só item real
-- publicado/ativo, do público da pessoa, que ela ainda não tem,
-- ordenado pelo interesse real dela. Sem banner, a tela volta
-- às sugestões de pessoas.
-- ------------------------------------------------------------
create or replace function public.get_side_banners()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if auth.uid() is null or not public.current_user_active() then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(row_data order by sort_score desc, sort_created desc), '[]'::jsonb)
    into result
  from (
    select row_data, sort_score, sort_created
    from (
      select
        jsonb_build_object(
          'item_type', 'challenge',
          'item_id', c.id,
          'title', c.title,
          'subtitle', c.subtitle,
          'cover_path', c.cover_path,
          'cover_bucket', 'program-media',
          'price_cents', c.price_cents,
          'currency', c.currency,
          'cta_label', case when c.price_cents = 0 then 'Entrar grátis' else 'Quero participar' end
        ) as row_data,
        public.sales_interest_score(auth.uid(), 'challenge', c.id, c.related_type, c.related_id) as sort_score,
        c.created_at as sort_created
      from public.challenges c
      where c.status = 'published'
        and (c.ends_on is null or c.ends_on >= current_date)
        and (c.max_participants is null
             or public.challenge_spots_taken(c.id) < c.max_participants)
        and public.audience_matches(
          auth.uid(), c.audience_gender, c.audience_age_min, c.audience_age_max)
        and not public.user_already_has_source(auth.uid(), 'challenge', c.id)

      union all

      select
        jsonb_build_object(
          'item_type', 'program',
          'item_id', p.id,
          'title', p.title,
          'subtitle', p.subtitle,
          'cover_path', p.cover_path,
          'cover_bucket', 'program-media',
          'price_cents', p.price_cents,
          'currency', p.currency,
          'cta_label', 'Ver programa'
        ),
        public.sales_interest_score(auth.uid(), 'program', p.id, p.related_type, p.related_id),
        p.created_at
      from public.training_programs p
      where p.status = 'published'
        and public.audience_matches(
          auth.uid(), p.audience_gender, p.audience_age_min, p.audience_age_max)
        and not public.user_already_has_source(auth.uid(), 'program', p.id)

      union all

      select
        jsonb_build_object(
          'item_type', 'product',
          'item_id', pr.id,
          'title', pr.name,
          'subtitle', (
            select cat.name from public.product_categories cat
            where cat.id = pr.category_id
          ),
          'cover_path', (
            select img.storage_path from public.product_images img
            where img.product_id = pr.id
            order by img.position limit 1
          ),
          'cover_bucket', 'product-media',
          'price_cents', pr.price_cents,
          'currency', pr.currency,
          'cta_label', 'Ver produto'
        ),
        public.sales_interest_score(auth.uid(), 'product', pr.id, pr.related_type, pr.related_id),
        pr.created_at
      from public.products pr
      where pr.status = 'active'
        and (
          pr.stock_quantity > 0
          or exists (
            select 1 from public.product_variants v
            where v.product_id = pr.id and v.is_active and v.stock_quantity > 0
          )
        )
        and public.audience_matches(
          auth.uid(), pr.audience_gender, pr.audience_age_min, pr.audience_age_max)
        and not public.user_already_has_source(auth.uid(), 'product', pr.id)
    ) banners
    order by sort_score desc, sort_created desc
    limit 8
  ) rows;
  return result;
end;
$$;
revoke all on function public.get_side_banners() from public, anon;
grant execute on function public.get_side_banners() to authenticated;

-- ------------------------------------------------------------
-- Sem desligar ofertas: aviso e cupom do Admin não são mais
-- barrados por preferência de ofertas. A notificação continua
-- respeitando a permissão do aparelho (push) e o limite de
-- frequência contra spam.
-- ------------------------------------------------------------
create or replace function public.admin_list_leads(p_limit integer default 300)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode ver os leads.';
  end if;
  select coalesce(jsonb_agg(row_data order by sort_seen desc), '[]'::jsonb)
    into result
  from (
    select
      (to_jsonb(l) || jsonb_build_object(
        'source_title', public.sales_source_title(l.source_type, l.source_id),
        'creative_title', (select title from public.ad_creatives where id = l.creative_id),
        'user', jsonb_build_object(
          'id', p.id, 'username', p.username, 'display_name', p.display_name,
          'avatar_path', p.avatar_path, 'avatar_external_url', p.avatar_external_url
        )
      )) as row_data,
      l.last_seen_at as sort_seen
    from public.sales_leads l
    join public.profiles p on p.id = l.user_id
    order by l.last_seen_at desc
    limit greatest(1, least(coalesce(p_limit, 300), 1000))
  ) rows;
  return result;
end;
$$;
revoke all on function public.admin_list_leads(integer) from public, anon;
grant execute on function public.admin_list_leads(integer) to authenticated;

create or replace function public.admin_notify_lead(
  target_lead_id uuid,
  message_input text
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  lead_row public.sales_leads;
  clean text := nullif(trim(coalesce(message_input, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode notificar leads.';
  end if;
  if clean is null or char_length(clean) > 500 then
    raise exception 'Escreva uma mensagem curta (até 500 caracteres).';
  end if;
  select * into lead_row from public.sales_leads where id = target_lead_id for update;
  if not found then
    raise exception 'Lead não encontrado.';
  end if;
  if lead_row.last_notified_at is not null
     and lead_row.last_notified_at > now() - interval '24 hours' then
    raise exception 'Você já avisou esta pessoa nas últimas 24 horas. Espere um pouco para não virar spam.';
  end if;
  insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
  values (lead_row.user_id, auth.uid(), 'offer', lead_row.source_type, lead_row.source_id, clean);
  update public.sales_leads
     set last_notified_at = now(),
         stage = case when stage in ('new','interested') then 'talking' else stage end,
         updated_at = now()
   where id = lead_row.id;
  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'notify_sales_lead', 'sales_lead', lead_row.id,
          jsonb_build_object('message', clean));
  return jsonb_build_object('sent', true);
end;
$$;
revoke all on function public.admin_notify_lead(uuid, text) from public, anon;
grant execute on function public.admin_notify_lead(uuid, text) to authenticated;

create or replace function public.admin_create_coupon(
  discount_type_input text,
  discount_value_input integer,
  target_type_input text default 'any',
  target_id_input uuid default null,
  target_user_id uuid default null,
  lead_id_input uuid default null,
  valid_days_input integer default 7,
  code_input text default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  coupon_row public.coupons;
  lead_row public.sales_leads;
  clean_code text := nullif(upper(trim(coalesce(code_input, ''))), '');
  notified boolean := false;
begin
  if not public.is_platform_admin() then
    raise exception 'Somente o admin da plataforma pode criar cupom.';
  end if;
  if discount_type_input not in ('percent','fixed') or coalesce(discount_value_input, 0) <= 0 then
    raise exception 'Informe o desconto do cupom.';
  end if;
  if discount_type_input = 'percent' and discount_value_input > 90 then
    raise exception 'Desconto em porcentagem vai até 90%%.';
  end if;
  if target_type_input not in ('any','challenge','program','product') then
    raise exception 'Destino do cupom inválido.';
  end if;
  if target_type_input <> 'any'
     and public.sales_source_title(target_type_input, target_id_input) is null then
    raise exception 'Destino do cupom não encontrado.';
  end if;

  if lead_id_input is not null then
    select * into lead_row from public.sales_leads where id = lead_id_input for update;
    if not found then
      raise exception 'Lead não encontrado.';
    end if;
    target_user_id := coalesce(target_user_id, lead_row.user_id);
    if target_type_input = 'any' then
      target_type_input := lead_row.source_type;
      target_id_input := lead_row.source_id;
    end if;
  end if;

  insert into public.coupons (
    code, discount_type, discount_value, target_type, target_id,
    user_id, lead_id, expires_at, created_by
  ) values (
    coalesce(clean_code, public.generate_coupon_code()),
    discount_type_input, discount_value_input, target_type_input, target_id_input,
    target_user_id, lead_id_input,
    case when coalesce(valid_days_input, 0) > 0
      then now() + make_interval(days => valid_days_input) end,
    auth.uid()
  )
  returning * into coupon_row;

  if lead_row.id is not null then
    update public.sales_leads
       set stage = case when stage = 'bought' then stage else 'coupon_sent' end,
           updated_at = now()
     where id = lead_row.id;
    if lead_row.last_notified_at is null
       or lead_row.last_notified_at <= now() - interval '1 hour' then
      insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id, message)
      values (
        lead_row.user_id, auth.uid(), 'offer', lead_row.source_type, lead_row.source_id,
        'Você ganhou um cupom da Movah: ' || coupon_row.code || ' (' ||
        case when coupon_row.discount_type = 'percent'
          then coupon_row.discount_value || '% de desconto'
          else public.format_brl(coupon_row.discount_value) || ' de desconto' end ||
        ') para ' || coalesce(public.sales_source_title(lead_row.source_type, lead_row.source_id), 'sua compra') ||
        case when coupon_row.expires_at is not null
          then ', válido até ' || to_char(coupon_row.expires_at at time zone 'America/Sao_Paulo', 'DD/MM') || '.'
          else '.' end ||
        ' Use o código na hora de entrar/comprar.'
      );
      update public.sales_leads set last_notified_at = now() where id = lead_row.id;
      notified := true;
    end if;
  end if;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'create_coupon', 'coupon', coupon_row.id,
          jsonb_build_object(
            'code', coupon_row.code,
            'discount_type', coupon_row.discount_type,
            'discount_value', coupon_row.discount_value,
            'target_type', coupon_row.target_type,
            'target_id', coupon_row.target_id,
            'user_id', coupon_row.user_id,
            'lead_id', coupon_row.lead_id
          ));

  return jsonb_build_object('coupon', to_jsonb(coupon_row), 'notified', notified);
end;
$$;
revoke all on function public.admin_create_coupon(text, integer, text, uuid, uuid, uuid, integer, text) from public, anon;
grant execute on function public.admin_create_coupon(text, integer, text, uuid, uuid, uuid, integer, text) to authenticated;

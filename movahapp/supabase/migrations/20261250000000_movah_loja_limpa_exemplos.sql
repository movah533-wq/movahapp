-- Movah: loja mais limpa + mais exemplos (produtos, programas e desafios).
-- Exemplo aparece marcado na vitrine, mas nunca é comprado, não entra
-- em carrinho/matrícula/participação, não vira lead e não aparece em
-- banner/anúncio. Apagável de uma vez no Admin.

alter table public.training_programs
  add column if not exists is_example boolean not null default false;
alter table public.challenges
  add column if not exists is_example boolean not null default false;

-- Travas no banco: exemplo não gera pagamento, matrícula nem participação.
create or replace function public.block_example_payment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.program_id is not null and exists (
        select 1 from public.training_programs p where p.id = new.program_id and p.is_example))
     or (new.challenge_id is not null and exists (
        select 1 from public.challenges c where c.id = new.challenge_id and c.is_example)) then
    raise exception 'Item de exemplo não está à venda.';
  end if;
  return new;
end;
$$;
revoke all on function public.block_example_payment() from public, anon, authenticated;
drop trigger if exists payments_block_example on public.payments;
create trigger payments_block_example
  before insert on public.payments
  for each row execute function public.block_example_payment();

create or replace function public.block_example_enrollment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.training_programs p where p.id = new.program_id and p.is_example) then
    raise exception 'Programa de exemplo não está à venda.';
  end if;
  return new;
end;
$$;
revoke all on function public.block_example_enrollment() from public, anon, authenticated;
drop trigger if exists program_enrollments_block_example on public.program_enrollments;
create trigger program_enrollments_block_example
  before insert on public.program_enrollments
  for each row execute function public.block_example_enrollment();

create or replace function public.block_example_participant()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.challenges c where c.id = new.challenge_id and c.is_example) then
    raise exception 'Desafio de exemplo não está à venda.';
  end if;
  return new;
end;
$$;
revoke all on function public.block_example_participant() from public, anon, authenticated;
drop trigger if exists challenge_participants_block_example on public.challenge_participants;
create trigger challenge_participants_block_example
  before insert on public.challenge_participants
  for each row execute function public.block_example_participant();

-- Anúncio não aponta para exemplo.
create or replace function public.block_example_ad_destination()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.destination_type = 'product' and exists (
        select 1 from public.products p where p.id = new.destination_id and p.is_example))
     or (new.destination_type = 'program' and exists (
        select 1 from public.training_programs p where p.id = new.destination_id and p.is_example))
     or (new.destination_type = 'challenge' and exists (
        select 1 from public.challenges c where c.id = new.destination_id and c.is_example)) then
    raise exception 'Anúncio não pode apontar para item de exemplo.';
  end if;
  return new;
end;
$$;
revoke all on function public.block_example_ad_destination() from public, anon, authenticated;
drop trigger if exists ad_creatives_block_example on public.ad_creatives;
create trigger ad_creatives_block_example
  before insert or update of destination_type, destination_id on public.ad_creatives
  for each row execute function public.block_example_ad_destination();

-- Apagar exemplos de uma vez (só admin).
create or replace function public.delete_example_programs()
returns integer language plpgsql security definer set search_path = public as $$
declare deleted_count integer;
begin
  if not public.is_platform_admin() then
    raise exception 'Só a administração pode apagar os programas de exemplo.';
  end if;
  delete from public.training_programs where is_example;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;
revoke all on function public.delete_example_programs() from public, anon;
grant execute on function public.delete_example_programs() to authenticated;

create or replace function public.delete_example_challenges()
returns integer language plpgsql security definer set search_path = public as $$
declare deleted_count integer;
begin
  if not public.is_platform_admin() then
    raise exception 'Só a administração pode apagar os desafios de exemplo.';
  end if;
  delete from public.challenges where is_example;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;
revoke all on function public.delete_example_challenges() from public, anon;
grant execute on function public.delete_example_challenges() to authenticated;

create or replace function public.record_sales_interest(
  source_type_input text,
  source_id_input uuid,
  creative_id_input uuid default null,
  event_kind_input text default 'view'
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  lead_row public.sales_leads;
begin
  if auth.uid() is null or not public.current_user_active() then
    return jsonb_build_object('lead', false);
  end if;
  -- Admin mexendo no próprio app não vira lead.
  if public.is_platform_admin() then
    return jsonb_build_object('lead', false);
  end if;
  if (source_type_input = 'product' and exists (
        select 1 from public.products p where p.id = source_id_input and p.is_example))
     or (source_type_input = 'program' and exists (
        select 1 from public.training_programs p where p.id = source_id_input and p.is_example))
     or (source_type_input = 'challenge' and exists (
        select 1 from public.challenges c where c.id = source_id_input and c.is_example)) then
    return jsonb_build_object('lead', false, 'example', true);
  end if;
  if source_type_input not in ('challenge','program','product')
     or public.sales_source_title(source_type_input, source_id_input) is null then
    return jsonb_build_object('lead', false);
  end if;
  if public.user_already_has_source(auth.uid(), source_type_input, source_id_input) then
    return jsonb_build_object('lead', false, 'already_has', true);
  end if;

  insert into public.sales_leads (
    user_id, source_type, source_id, creative_id, stage, click_count
  ) values (
    auth.uid(), source_type_input, source_id_input, creative_id_input,
    case when event_kind_input = 'click' then 'new' else 'interested' end, 1
  )
  on conflict (user_id, source_type, source_id) do update
    set click_count = public.sales_leads.click_count + 1,
        last_seen_at = now(),
        updated_at = now(),
        creative_id = coalesce(excluded.creative_id, public.sales_leads.creative_id),
        stage = case
          when public.sales_leads.stage = 'bought' then 'bought'
          when public.sales_leads.stage = 'lost' then 'interested'
          when public.sales_leads.stage = 'new' and event_kind_input = 'view' then 'interested'
          else public.sales_leads.stage
        end
  returning * into lead_row;

  return jsonb_build_object('lead', true, 'lead_id', lead_row.id, 'stage', lead_row.stage);
end;
$$;
revoke all on function public.record_sales_interest(text, uuid, uuid, text) from public, anon;
grant execute on function public.record_sales_interest(text, uuid, uuid, text) to authenticated;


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
        and not c.is_example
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
        and not p.is_example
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
        and not pr.is_example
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


-- Mais 18 produtos de exemplo: 6 por categoria, 36 no total.
with owner as (
  select id from public.profiles where username = 'movah' and role = 'admin'
  union all
  select id from public.profiles where role = 'admin'
  limit 1
), seed(slug, category_slug, name, description, price_cents, compare_at_price_cents, stock_quantity, audience_gender) as (
  values
  ('exemplo-omega-3','suplementos','Ômega 3 — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',5990,7490,30,'all'),
  ('exemplo-multivitaminico','suplementos','Multivitamínico — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',4990,null,28,'all'),
  ('exemplo-glutamina','suplementos','Glutamina 300 g — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',6490,7990,20,'all'),
  ('exemplo-calca-moletom-masculina','roupa-masculina','Calça de Moletom Masculina — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',9990,12990,24,'male'),
  ('exemplo-manga-longa-masculina','roupa-masculina','Camiseta Manga Longa Masculina — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',6990,null,26,'male'),
  ('exemplo-bermuda-compressao-masculina','roupa-masculina','Bermuda de Compressão Masculina — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',7990,9990,22,'male'),
  ('exemplo-conjunto-feminino','roupa-feminina','Conjunto de Academia Feminino — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',13990,16990,18,'female'),
  ('exemplo-cropped-feminino','roupa-feminina','Cropped de Treino Feminino — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',5490,6990,27,'female'),
  ('exemplo-macaquinho-feminino','roupa-feminina','Macaquinho de Academia Feminino — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',11990,null,16,'female'),
  ('exemplo-coqueteleira','acessorios','Coqueteleira 600 ml — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',3490,4490,50,'all'),
  ('exemplo-munhequeira','acessorios','Munhequeira de Treino — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',2990,null,40,'all'),
  ('exemplo-toalha-treino','acessorios','Toalha de Treino — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',2490,3290,45,'all'),
  ('exemplo-kettlebell','equipamentos','Kettlebell 8 kg — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',12990,15990,10,'all'),
  ('exemplo-banco-treino','equipamentos','Banco de Treino Ajustável — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',34990,42990,6,'all'),
  ('exemplo-aveia','alimentacao','Aveia em Flocos 500 g — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',1490,null,60,'all'),
  ('exemplo-mix-castanhas','alimentacao','Mix de Castanhas 200 g — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',2990,3790,35,'all'),
  ('exemplo-chocolate-proteico','alimentacao','Chocolate Proteico — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',990,1290,90,'all'),
  ('exemplo-granola','alimentacao','Granola 400 g — Exemplo','Produto de exemplo para ver a loja, sem marca de terceiros. Preço ilustrativo; confira as informações do produto real antes de comprar.',2290,null,38,'all')
)
insert into public.products (
  category_id, slug, name, description, price_cents, compare_at_price_cents,
  currency, stock_quantity, sku, status, is_example, audience_gender, created_by
)
select
  cat.id, seed.slug, seed.name, seed.description, seed.price_cents,
  seed.compare_at_price_cents, 'BRL', seed.stock_quantity,
  'EXEMPLO-' || upper(replace(seed.slug, 'exemplo-', '')),
  'active', true, seed.audience_gender, owner.id
from seed
join public.product_categories cat on cat.slug = seed.category_slug
cross join owner
on conflict (slug) do update
  set category_id = excluded.category_id, name = excluded.name,
      description = excluded.description, price_cents = excluded.price_cents,
      compare_at_price_cents = excluded.compare_at_price_cents,
      stock_quantity = excluded.stock_quantity, sku = excluded.sku,
      status = 'active', is_example = true,
      audience_gender = excluded.audience_gender;

insert into public.product_images (product_id, storage_path, alt_text, position)
select p.id, 'examples/' || p.slug || '.svg', p.name || ' — imagem ilustrativa de exemplo', 0
from public.products p
where p.is_example
  and not exists (select 1 from public.product_images i where i.product_id = p.id);

insert into public.product_variants (product_id, name, price_cents, stock_quantity, is_active)
select p.id, v.name, v.price_cents, v.stock_quantity, true
from public.products p
join (values
  ('exemplo-calca-moletom-masculina','P',9990,6),('exemplo-calca-moletom-masculina','M',9990,10),('exemplo-calca-moletom-masculina','G',9990,8),
  ('exemplo-conjunto-feminino','P',13990,5),('exemplo-conjunto-feminino','M',13990,8),('exemplo-conjunto-feminino','G',13990,5),
  ('exemplo-macaquinho-feminino','P',11990,5),('exemplo-macaquinho-feminino','M',11990,7),('exemplo-macaquinho-feminino','G',11990,4),
  ('exemplo-coqueteleira','Preta',3490,25),('exemplo-coqueteleira','Roxa',3490,25)
) as v(slug, name, price_cents, stock_quantity) on v.slug = p.slug
where p.is_example
  and not exists (
    select 1 from public.product_variants existing
    where existing.product_id = p.id and existing.name = v.name
  );

-- 6 programas de exemplo, com módulos e aulas.
with owner as (
  select id from public.profiles where username = 'movah' and role = 'admin'
  union all
  select id from public.profiles where role = 'admin'
  limit 1
), seed(slug, title, subtitle, description, price_cents, level, goal, duration_days, audience_gender) as (
  values
  ('exemplo-programa-casa-iniciante','Treino em Casa para Iniciantes — Exemplo','Comece no seu ritmo, sem equipamentos','Programa de exemplo para ver como a tela fica. Treinos curtos em casa, com progressão simples e sem promessa de resultado.',4990,'iniciante','constância',30,'all'),
  ('exemplo-programa-musculacao-base','Musculação Base — Exemplo','Os exercícios fundamentais, bem explicados','Programa de exemplo para ver como a tela fica. Base de musculação com técnica e progressão, sem promessa de resultado.',7990,'iniciante','força',56,'all'),
  ('exemplo-programa-mobilidade','Mobilidade e Alongamento — Exemplo','Soltar o corpo em poucos minutos','Programa de exemplo para ver como a tela fica. Rotinas leves de mobilidade para o dia a dia.',0,'todos','mobilidade',14,'all'),
  ('exemplo-programa-corrida-5km','Primeiros 5 km — Exemplo','Do caminhar ao correr, passo a passo','Programa de exemplo para ver como a tela fica. Progressão gradual de caminhada e corrida, sem promessa de resultado.',5990,'iniciante','corrida',42,'all'),
  ('exemplo-programa-feminino-casa','Treino Feminino em Casa — Exemplo','Força e disposição sem sair de casa','Programa de exemplo para ver como a tela fica. Treinos em casa com o peso do corpo e acessórios simples.',6990,'todos','treino em casa',28,'female'),
  ('exemplo-programa-forca-halteres','Força com Halteres — Exemplo','Treino completo com um par de halteres','Programa de exemplo para ver como a tela fica. Exercícios de força com halteres e progressão de carga.',8990,'intermediario','força',35,'all')
)
insert into public.training_programs (
  slug, title, subtitle, description, cover_path, level, goal, duration_days,
  price_cents, currency, status, is_example, audience_gender, created_by, published_at
)
select seed.slug, seed.title, seed.subtitle, seed.description,
  'examples/' || seed.slug || '.svg', seed.level, seed.goal, seed.duration_days,
  seed.price_cents, 'BRL', 'published', true, seed.audience_gender, owner.id, now()
from seed cross join owner
on conflict (slug) do update
  set title = excluded.title, subtitle = excluded.subtitle,
      description = excluded.description, cover_path = excluded.cover_path,
      level = excluded.level, goal = excluded.goal,
      duration_days = excluded.duration_days, price_cents = excluded.price_cents,
      status = 'published', is_example = true,
      audience_gender = excluded.audience_gender, published_at = now();

delete from public.program_modules
where program_id in (select id from public.training_programs where is_example);

insert into public.program_modules (program_id, title, description, position)
select p.id, m.title, m.description, m.position
from public.training_programs p
cross join (values
  ('Módulo 1 — Começando', 'Base e preparação, no seu ritmo.', 0),
  ('Módulo 2 — Ganhando ritmo', 'Progressão simples, semana a semana.', 1),
  ('Módulo 3 — Mantendo a constância', 'Fechamento e próximos passos.', 2)
) as m(title, description, position)
where p.is_example;

insert into public.program_lessons (module_id, title, description, lesson_type, duration_seconds, is_preview, position)
select m.id, l.title, l.description, 'video', l.duration_seconds, (m.position = 0 and l.position = 0), l.position
from public.program_modules m
join public.training_programs p on p.id = m.program_id and p.is_example
cross join (values
  ('Aula de exemplo 1 — boas-vindas e aquecimento', 'Videoaula de exemplo para ver como a tela fica.', 600, 0),
  ('Aula de exemplo 2 — treino guiado', 'Videoaula de exemplo para ver como a tela fica.', 1200, 1),
  ('Aula de exemplo 3 — volta à calma', 'Videoaula de exemplo para ver como a tela fica.', 480, 2)
) as l(title, description, duration_seconds, position);

insert into public.program_lesson_contents (lesson_id, body)
select l.id,
  'Conteúdo de exemplo para testar a tela da aula. No programa de verdade, aqui entra a videoaula e as orientações da Movah. Respeite seu corpo e pare se sentir dor ou mal-estar.'
from public.program_lessons l
join public.program_modules m on m.id = l.module_id
join public.training_programs p on p.id = m.program_id and p.is_example
on conflict (lesson_id) do update set body = excluded.body;

-- 4 desafios de exemplo, com 7 dias montados de cada um.
with owner as (
  select id from public.profiles where username = 'movah' and role = 'admin'
  union all
  select id from public.profiles where role = 'admin'
  limit 1
), seed(slug, title, subtitle, description, duration_days, price_cents, max_participants, audience_gender) as (
  values
  ('exemplo-desafio-21-dias','Desafio 21 Dias de Constância — Exemplo','Um passo por dia, junto com a turma','Desafio de exemplo para ver como a tela fica. Videoaulas, receitas e tarefas diárias, sem promessa de resultado.',21,2990,30,'all'),
  ('exemplo-desafio-7-dias-agua','Desafio 7 Dias de Água e Movimento — Exemplo','Hábitos simples para começar','Desafio de exemplo para ver como a tela fica. Lembretes de água, caminhada e tarefas leves.',7,0,null,'all'),
  ('exemplo-desafio-14-dias-casa','Desafio 14 Dias de Treino em Casa — Exemplo','Treino curto todo dia','Desafio de exemplo para ver como a tela fica. Treinos em casa com receitas práticas.',14,1990,50,'all'),
  ('exemplo-desafio-30-dias-habitos','Desafio 30 Dias de Hábitos — Exemplo','Rotina saudável, um dia de cada vez','Desafio de exemplo para ver como a tela fica. Tarefas de rotina, treino e alimentação, sem promessa de resultado.',30,3990,40,'all')
)
insert into public.challenges (
  slug, title, subtitle, description, cover_path, duration_days,
  price_cents, currency, max_participants, status, is_example,
  audience_gender, created_by, published_at
)
select seed.slug, seed.title, seed.subtitle, seed.description,
  'examples/' || seed.slug || '.svg', seed.duration_days,
  seed.price_cents, 'BRL', seed.max_participants, 'published', true,
  seed.audience_gender, owner.id, now()
from seed cross join owner
on conflict (slug) do update
  set title = excluded.title, subtitle = excluded.subtitle,
      description = excluded.description, cover_path = excluded.cover_path,
      duration_days = excluded.duration_days, price_cents = excluded.price_cents,
      max_participants = excluded.max_participants, status = 'published',
      is_example = true, audience_gender = excluded.audience_gender,
      published_at = now();

delete from public.challenge_days
where challenge_id in (select id from public.challenges where is_example);

insert into public.challenge_days (challenge_id, day_number, title, description)
select c.id, d.day_number, d.title, 'Dia de exemplo para ver como a tela fica.'
from public.challenges c
cross join (values
  (1, 'Começando'), (2, 'Ganhando ritmo'), (3, 'Cuidando da alimentação'),
  (4, 'Treino do dia'), (5, 'Descanso ativo'), (6, 'Repetindo o que funcionou'),
  (7, 'Fechando a semana')
) as d(day_number, title)
where c.is_example;

insert into public.challenge_items (
  day_id, item_type, title, body, ingredients, preparation, image_path, position
)
select d.id, i.item_type, i.title, i.body, i.ingredients, i.preparation,
  case when i.item_type = 'video' then c.cover_path else null end, i.position
from public.challenge_days d
join public.challenges c on c.id = d.challenge_id and c.is_example
cross join (values
  ('video', 'Videoaula de exemplo do dia',
   'Videoaula de exemplo para ver como a tela fica. No desafio de verdade, aqui entra o vídeo do dia.',
   '', '', 0),
  ('recipe', 'Receita de exemplo — omelete simples',
   'Receita de exemplo, prática para o dia a dia.',
   '2 ovos, tomate picado, cheiro-verde e uma pitada de sal.',
   'Bata os ovos, misture o tomate e o cheiro-verde e leve à frigideira antiaderente em fogo baixo até firmar.', 1),
  ('task', 'Tarefa de exemplo do dia',
   'Marque como feito quando completar: caminhar 15 minutos e beber um copo de água.',
   '', '', 2)
) as i(item_type, title, body, ingredients, preparation, position);

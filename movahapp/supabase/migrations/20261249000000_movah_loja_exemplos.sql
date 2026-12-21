-- Loja Movah estilo marketplace + produtos de exemplo honestos.
-- Exemplo aparece na vitrine marcado, mas nunca entra no carrinho,
-- não vira lead, não aparece em banner/anúncio e pode ser apagado
-- de uma vez no Admin.

alter table public.products
  add column if not exists is_example boolean not null default false;

create index if not exists products_example_idx
  on public.products (is_example, status, category_id);

-- Carrinho: produto de exemplo não entra, mesmo fora da interface.
drop policy if exists cart_items_insert_own on public.cart_items;
create policy cart_items_insert_own on public.cart_items
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.current_user_active()
    and exists (
      select 1 from public.products p
      where p.id = cart_items.product_id
        and p.status = 'active'
        and not p.is_example
    )
    and (
      variant_id is null
      or exists (
        select 1 from public.product_variants v
        where v.id = cart_items.variant_id
          and v.product_id = cart_items.product_id
          and v.is_active
      )
    )
  );

-- Vendas confirmadas de verdade, só o total por produto.
create or replace function public.product_sales_counts()
returns table (product_id uuid, sold_quantity integer)
language sql stable security definer set search_path = public as $$
  select oi.product_id, sum(oi.quantity)::integer
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  join public.products p on p.id = oi.product_id
  where oi.product_id is not null
    and not p.is_example
    and o.status in ('paid','processing','shipped','delivered')
    and o.confirmed_at is not null
  group by oi.product_id;
$$;
revoke all on function public.product_sales_counts() from public, anon;
grant execute on function public.product_sales_counts() to authenticated;

-- Apagar todos os exemplos de uma vez (só admin).
create or replace function public.delete_example_products()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  deleted_count integer;
begin
  if not public.is_platform_admin() then
    raise exception 'Só a administração pode apagar os produtos de exemplo.';
  end if;
  delete from public.cart_items
  where product_id in (select id from public.products where is_example);
  delete from public.products where is_example;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;
revoke all on function public.delete_example_products() from public, anon;
grant execute on function public.delete_example_products() to authenticated;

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
  if source_type_input = 'product' and exists (
    select 1 from public.products p where p.id = source_id_input and p.is_example
  ) then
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

-- Correção: a validação de atrelado não pode procurar campo de
-- anúncio numa linha de produto/programa/desafio.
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
  row_json jsonb := to_jsonb(new);
begin
  if new.related_type is null then
    return new;
  end if;
  if own_type is not null and new.related_type = own_type and new.related_id = new.id then
    raise exception 'Um item não pode ser atrelado a ele mesmo.';
  end if;
  if tg_table_name = 'ad_creatives'
     and new.related_type = row_json ->> 'destination_type'
     and new.related_id::text = row_json ->> 'destination_id' then
    raise exception 'O item atrelado do anúncio não pode ser o próprio destino dele.';
  end if;
  if public.sales_source_title(new.related_type, new.related_id) is null then
    raise exception 'O item atrelado escolhido não existe mais. Escolha outro.';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_audience_related() from public, anon, authenticated;


-- Categorias da vitrine (as que já existem são reaproveitadas).
insert into public.product_categories (slug, name, description, position, is_active) values
  ('suplementos', 'Suplementos', 'Proteína, creatina e apoio para a rotina de treino.', 0, true),
  ('roupa-masculina', 'Roupa masculina', 'Peças de treino para ele.', 1, true),
  ('roupa-feminina', 'Roupa feminina', 'Peças de treino para ela.', 2, true),
  ('acessorios', 'Acessórios', 'Garrafa, luva, bolsa e itens do dia a dia.', 3, true),
  ('equipamentos', 'Equipamentos', 'Para treinar em casa ou na academia.', 4, true),
  ('alimentacao', 'Alimentação', 'Lanches e itens práticos para a rotina.', 5, true)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      position = excluded.position,
      is_active = true;

-- 18 produtos de exemplo. Preço ilustrativo, sem marca de terceiros.
with owner as (
  select id from public.profiles where username = 'movah' and role = 'admin'
  union all
  select id from public.profiles where role = 'admin'
  limit 1
), seed(slug, category_slug, name, description, price_cents, compare_at_price_cents, stock_quantity, audience_gender) as (
  values
  ('exemplo-whey-protein','suplementos','Whey Protein 900 g — Exemplo','Produto de exemplo para ver a loja. Pote ilustrativo de proteína em pó, sem marca de terceiros. Leia o rótulo do produto real antes de usar; suplemento não é medicamento e não promete resultado.',12990,15990,24,'all'),
  ('exemplo-creatina','suplementos','Creatina Monohidratada 300 g — Exemplo','Produto de exemplo para ver a loja. Pote ilustrativo, sem marca de terceiros. Suplemento não é medicamento e não promete resultado; siga o rótulo do produto real.',6990,8990,32,'all'),
  ('exemplo-pre-treino','suplementos','Pré-Treino 300 g — Exemplo','Produto de exemplo para ver a loja. Embalagem ilustrativa, sem marca de terceiros. Pode conter cafeína no produto real: confira o rótulo e fale com um profissional de saúde se tiver alguma condição.',8990,null,18,'all'),
  ('exemplo-camiseta-masculina','roupa-masculina','Camiseta Dry Fit Masculina — Exemplo','Produto de exemplo para ver a loja. Camiseta ilustrativa de treino, leve e respirável, nos tamanhos P, M, G e GG.',5990,7990,40,'male'),
  ('exemplo-shorts-masculino','roupa-masculina','Shorts de Treino Masculino — Exemplo','Produto de exemplo para ver a loja. Shorts ilustrativo para musculação e corrida, com bolso lateral.',6990,null,35,'male'),
  ('exemplo-regata-masculina','roupa-masculina','Regata de Treino Masculina — Exemplo','Produto de exemplo para ver a loja. Regata ilustrativa, modelagem confortável para treinar.',4990,6490,28,'male'),
  ('exemplo-legging-feminina','roupa-feminina','Legging de Academia Feminina — Exemplo','Produto de exemplo para ver a loja. Legging ilustrativa de cintura alta, tecido firme e confortável para treinar.',8990,11990,36,'female'),
  ('exemplo-top-feminino','roupa-feminina','Top de Treino Feminino — Exemplo','Produto de exemplo para ver a loja. Top ilustrativo com sustentação para treinos do dia a dia.',5990,7490,30,'female'),
  ('exemplo-shorts-feminino','roupa-feminina','Shorts de Academia Feminino — Exemplo','Produto de exemplo para ver a loja. Shorts ilustrativo, leve e confortável para musculação e caminhada.',6490,null,26,'female'),
  ('exemplo-garrafa-termica','acessorios','Garrafa Térmica 750 ml — Exemplo','Produto de exemplo para ver a loja. Garrafa ilustrativa para água gelada durante o treino e o dia.',5490,6990,45,'all'),
  ('exemplo-luva-treino','acessorios','Luva de Treino — Exemplo','Produto de exemplo para ver a loja. Luva ilustrativa para pegada mais firme nos exercícios.',4490,null,22,'all'),
  ('exemplo-bolsa-academia','acessorios','Bolsa de Academia — Exemplo','Produto de exemplo para ver a loja. Bolsa ilustrativa com espaço para roupa, tênis e garrafa.',11990,14990,15,'all'),
  ('exemplo-halteres','equipamentos','Par de Halteres 5 kg — Exemplo','Produto de exemplo para ver a loja. Par ilustrativo para treinar em casa. Confira o peso e a pegada do produto real antes de comprar.',14990,18990,12,'all'),
  ('exemplo-corda-pular','equipamentos','Corda de Pular Ajustável — Exemplo','Produto de exemplo para ver a loja. Corda ilustrativa com ajuste de tamanho para aquecimento e cardio.',3990,4990,38,'all'),
  ('exemplo-tapete-yoga','equipamentos','Tapete de Yoga e Alongamento — Exemplo','Produto de exemplo para ver a loja. Tapete ilustrativo para alongamento, mobilidade e exercícios no chão.',7990,null,20,'all'),
  ('exemplo-faixa-elastica','equipamentos','Kit de Faixas Elásticas — Exemplo','Produto de exemplo para ver a loja. Kit ilustrativo com intensidades diferentes para treinar em casa.',5990,7990,34,'all'),
  ('exemplo-pasta-amendoim','alimentacao','Pasta de Amendoim 500 g — Exemplo','Produto de exemplo para ver a loja. Pote ilustrativo, sem marca de terceiros. Confira ingredientes e alergênicos no rótulo do produto real.',3490,4290,42,'all'),
  ('exemplo-barra-proteina','alimentacao','Barra de Proteína — Exemplo','Produto de exemplo para ver a loja. Barra ilustrativa para um lanche prático. Confira ingredientes e alergênicos no rótulo do produto real.',1290,null,80,'all')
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
  set category_id = excluded.category_id,
      name = excluded.name,
      description = excluded.description,
      price_cents = excluded.price_cents,
      compare_at_price_cents = excluded.compare_at_price_cents,
      stock_quantity = excluded.stock_quantity,
      sku = excluded.sku,
      status = 'active',
      is_example = true,
      audience_gender = excluded.audience_gender;

-- Imagem ilustrativa de cada exemplo (arquivo do próprio aplicativo).
delete from public.product_images
where product_id in (select id from public.products where is_example);
insert into public.product_images (product_id, storage_path, alt_text, position)
select id, 'examples/' || slug || '.svg', name || ' — imagem ilustrativa de exemplo', 0
from public.products
where is_example;

-- Variações de exemplo (tamanho/sabor), para ver a página completa.
delete from public.product_variants
where product_id in (select id from public.products where is_example);
insert into public.product_variants (product_id, name, price_cents, stock_quantity, is_active)
select p.id, v.name, v.price_cents, v.stock_quantity, true
from public.products p
join (values
  ('exemplo-whey-protein','Chocolate',12990,10),
  ('exemplo-whey-protein','Baunilha',12990,8),
  ('exemplo-whey-protein','Morango',13490,6),
  ('exemplo-camiseta-masculina','P',5990,8),
  ('exemplo-camiseta-masculina','M',5990,14),
  ('exemplo-camiseta-masculina','G',5990,12),
  ('exemplo-camiseta-masculina','GG',6490,6),
  ('exemplo-legging-feminina','P',8990,9),
  ('exemplo-legging-feminina','M',8990,15),
  ('exemplo-legging-feminina','G',8990,12),
  ('exemplo-top-feminino','P',5990,8),
  ('exemplo-top-feminino','M',5990,13),
  ('exemplo-top-feminino','G',5990,9),
  ('exemplo-garrafa-termica','Preta',5490,20),
  ('exemplo-garrafa-termica','Roxa',5490,15),
  ('exemplo-garrafa-termica','Laranja',5990,10)
) as v(slug, name, price_cents, stock_quantity) on v.slug = p.slug
where p.is_example;

-- Atrelados de exemplo, para ver "Você também pode gostar".
update public.products p
set related_type = 'product', related_id = other.id
from public.products other
where p.is_example and other.is_example
  and (
    (p.slug = 'exemplo-whey-protein' and other.slug = 'exemplo-creatina') or
    (p.slug = 'exemplo-creatina' and other.slug = 'exemplo-whey-protein') or
    (p.slug = 'exemplo-legging-feminina' and other.slug = 'exemplo-top-feminino') or
    (p.slug = 'exemplo-top-feminino' and other.slug = 'exemplo-legging-feminina') or
    (p.slug = 'exemplo-camiseta-masculina' and other.slug = 'exemplo-shorts-masculino') or
    (p.slug = 'exemplo-halteres' and other.slug = 'exemplo-faixa-elastica')
  );

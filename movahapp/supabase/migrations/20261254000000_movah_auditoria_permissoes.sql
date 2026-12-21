-- Auditoria completa de permissões (2026-12-21): correções encontradas
-- testando cada papel simulando sessão no banco.

-- 1) Evolução não salvava pra ninguém: a variável "value" colidia com a
-- coluna value do jsonb_each_text e toda gravação morria com
-- 'column reference "value" is ambiguous'.
create or replace function public.validate_evolution_measurements()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  item record;
  measure_value numeric;
begin
  for item in select e.key, e.value as raw from jsonb_each_text(coalesce(new.measurements, '{}'::jsonb)) e
  loop
    if item.key not in ('cintura_cm', 'peito_cm', 'braco_cm', 'coxa_cm') then
      raise exception 'Medida desconhecida na evolução.' using errcode = '22023';
    end if;
    if item.raw !~ '^[0-9]+(\.[0-9]+)?$' then
      raise exception 'Medida da evolução precisa ser um número.' using errcode = '22023';
    end if;
    measure_value := item.raw::numeric;
    if measure_value < 10 or measure_value > 300 then
      raise exception 'Medida da evolução fora do plausível (10 a 300 cm).' using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;

-- 2) Check-in de desafio: a condição comparava a coluna com ela mesma
-- (sempre verdadeira). Quem participa de dois desafios conseguia marcar
-- feito em item do outro desafio. Agora o item precisa ser do desafio.
drop policy if exists challenge_checkins_insert_own on public.challenge_checkins;
create policy challenge_checkins_insert_own on public.challenge_checkins
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.current_user_active()
    and public.is_challenge_participant(challenge_id)
    and exists (
      select 1
      from public.challenge_items i
      join public.challenge_days d on d.id = i.day_id
      where i.id = challenge_checkins.item_id
        and d.challenge_id = challenge_checkins.challenge_id
    )
  );

-- 3) Carrinho: trocar o produto de um item já no carrinho (update) não
-- pode cair num produto de exemplo, igual já era barrado na entrada.
create or replace function public.validate_cart_item_stock()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  product_row public.products;
  variant_row public.product_variants;
  available_quantity integer;
begin
  if tg_op = 'UPDATE'
     and new.quantity < old.quantity
     and new.user_id = old.user_id
     and new.product_id = old.product_id
     and new.variant_id is not distinct from old.variant_id then
    return new;
  end if;

  select * into product_row from public.products where id = new.product_id;
  if not found or product_row.status <> 'active' or product_row.is_example then
    raise exception 'Este produto não está mais disponível na loja.';
  end if;

  if new.variant_id is not null then
    select * into variant_row
    from public.product_variants
    where id = new.variant_id and product_id = new.product_id;
    if not found or not variant_row.is_active then
      raise exception 'Esta opção do produto não está mais disponível.';
    end if;
  elsif exists (
    select 1 from public.product_variants
    where product_id = new.product_id and is_active
  ) then
    raise exception 'Escolha a opção do produto "%" antes de colocar no carrinho.', product_row.name;
  end if;

  available_quantity := public.available_stock_quantity(new.product_id, new.variant_id);

  if available_quantity <= 0 then
    raise exception '"%" está esgotado no momento (estoque reservado por pedidos aguardando Pix conta como indisponível).', product_row.name;
  end if;

  if new.quantity > available_quantity then
    raise exception 'Quantidade maior que o estoque disponível de "%" (disponível: %).', product_row.name, available_quantity;
  end if;

  return new;
end;
$$;

notify pgrst, 'reload schema';

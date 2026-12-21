-- Movah: lista de mercado das receitas (desafios e programas).
-- Receita ganha ingredientes estruturados (item, quantidade, unidade,
-- seção do mercado). A pessoa gera a lista, marca comprado / não achei /
-- substituição no mercado e a lista fica salva, só dela.

-- Programa também pode ter aula de receita.
do $$
declare
  constraint_name text;
begin
  select conname into constraint_name
  from pg_constraint
  where conrelid = 'public.program_lessons'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%lesson_type%';
  if constraint_name is not null then
    execute format('alter table public.program_lessons drop constraint %I', constraint_name);
  end if;
end $$;
alter table public.program_lessons
  add constraint program_lessons_lesson_type_check
  check (lesson_type in ('video','text','workout','live','recipe'));

create table if not exists public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  challenge_item_id uuid references public.challenge_items(id) on delete cascade,
  lesson_id uuid references public.program_lessons(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  quantity numeric check (quantity is null or quantity > 0),
  unit text not null default '' check (char_length(unit) <= 30),
  section text not null default 'outros'
    check (section in ('hortifruti','acougue','frios','mercearia','padaria','bebidas','outros')),
  position int not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  check ((challenge_item_id is null) <> (lesson_id is null))
);
create index if not exists recipe_ingredients_challenge_item_idx
  on public.recipe_ingredients (challenge_item_id, position);
create index if not exists recipe_ingredients_lesson_idx
  on public.recipe_ingredients (lesson_id, position);

create table if not exists public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 180),
  source_type text not null check (source_type in ('challenge','program')),
  source_id uuid not null,
  scope_label text not null default '' check (char_length(scope_label) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shopping_lists_user_idx
  on public.shopping_lists (user_id, source_type, source_id, updated_at desc);

create table if not exists public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shopping_lists(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  quantity numeric check (quantity is null or quantity > 0),
  unit text not null default '' check (char_length(unit) <= 30),
  section text not null default 'outros'
    check (section in ('hortifruti','acougue','frios','mercearia','padaria','bebidas','outros')),
  status text not null default 'pending'
    check (status in ('pending','bought','not_found','substituted')),
  substitute_name text not null default '' check (char_length(substitute_name) <= 160),
  position int not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shopping_list_items_list_idx
  on public.shopping_list_items (list_id, position);

alter table public.recipe_ingredients enable row level security;
alter table public.shopping_lists enable row level security;
alter table public.shopping_list_items enable row level security;

-- Ingrediente segue a receita: participante do desafio, quem tem acesso
-- à aula (ou prévia gratuita) e admin. Ninguém vê receita paga sem entrar.
drop policy if exists recipe_ingredients_select on public.recipe_ingredients;
create policy recipe_ingredients_select on public.recipe_ingredients
  for select to authenticated
  using (
    public.is_platform_admin()
    or (
      challenge_item_id is not null
      and exists (
        select 1
        from public.challenge_items i
        join public.challenge_days d on d.id = i.day_id
        where i.id = challenge_item_id
          and public.is_challenge_participant(d.challenge_id)
      )
    )
    or (lesson_id is not null and public.can_view_lesson_content(lesson_id))
  );
drop policy if exists recipe_ingredients_write_admin on public.recipe_ingredients;
create policy recipe_ingredients_write_admin on public.recipe_ingredients
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- Lista de mercado é da pessoa: só ela lê, cria, marca e apaga.
drop policy if exists shopping_lists_own on public.shopping_lists;
create policy shopping_lists_own on public.shopping_lists
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.current_user_active());

drop policy if exists shopping_list_items_own on public.shopping_list_items;
create policy shopping_list_items_own on public.shopping_list_items
  for all to authenticated
  using (exists (
    select 1 from public.shopping_lists l
    where l.id = list_id and l.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.shopping_lists l
    where l.id = list_id and l.user_id = auth.uid()
  ));

grant select, insert, update, delete on public.recipe_ingredients to authenticated;
grant select, insert, update, delete on public.shopping_lists to authenticated;
grant select, insert, update, delete on public.shopping_list_items to authenticated;

-- Exemplos: receitas de desafio variam por dia, com ingredientes comuns
-- de qualquer mercado, pra lista de mercado nascer cheia no teste.
update public.challenge_items i
set title = seed.title,
    body = seed.body,
    ingredients = seed.ingredients_text,
    preparation = seed.preparation
from public.challenge_days d
join public.challenges c on c.id = d.challenge_id and c.is_example
cross join (values
  (1, 'Receita de exemplo — omelete simples',
   'Receita de exemplo, prática para o dia a dia.',
   '2 ovos; 1 tomate; 1 maço de cheiro-verde; sal a gosto.',
   'Bata os ovos, misture o tomate picado e o cheiro-verde e leve à frigideira antiaderente em fogo baixo até firmar.'),
  (2, 'Receita de exemplo — frango com arroz e cenoura',
   'Receita de exemplo com coisas de qualquer mercado.',
   '500 g de peito de frango; 1 xícara de arroz; 2 cenouras; 2 dentes de alho; 1 cebola; azeite e sal a gosto.',
   'Refogue o alho e a cebola, doure o frango em cubos, junte a cenoura ralada e sirva com o arroz cozido.'),
  (3, 'Receita de exemplo — salada de atum com grão-de-bico',
   'Receita de exemplo, sem fogão.',
   '1 lata de atum; 1 lata de grão-de-bico; 1 tomate; 1/2 cebola roxa; 1 limão; azeite e sal a gosto.',
   'Escorra o atum e o grão-de-bico, misture com o tomate e a cebola picados e tempere com limão, azeite e sal.'),
  (4, 'Receita de exemplo — carne moída com abobrinha',
   'Receita de exemplo para o jantar.',
   '500 g de carne moída; 1 abobrinha; 1 cebola; 2 dentes de alho; 1 tomate; sal e páprica a gosto.',
   'Refogue a cebola e o alho, doure a carne, junte o tomate e a abobrinha em cubos e cozinhe até amaciar.'),
  (5, 'Receita de exemplo — vitamina de banana com aveia',
   'Receita de exemplo para o café da manhã.',
   '2 bananas; 300 ml de leite; 3 colheres de aveia; 1 colher de mel (opcional).',
   'Bata tudo no liquidificador e beba na hora.'),
  (6, 'Receita de exemplo — peixe assado com batata-doce',
   'Receita de exemplo de forno.',
   '2 filés de peixe; 2 batatas-doces; 1 limão; 2 dentes de alho; azeite e sal a gosto.',
   'Tempere o peixe com limão, alho e sal. Asse com a batata-doce em rodelas até dourar.'),
  (7, 'Receita de exemplo — sopa de legumes com feijão',
   'Receita de exemplo para fechar a semana.',
   '2 xícaras de feijão cozido; 2 batatas; 1 cenoura; 1 abobrinha; 1 cebola; cheiro-verde a gosto.',
   'Cozinhe os legumes em cubos na água, junte o feijão já cozido, ajuste o sal e finalize com cheiro-verde.')
) as seed(day_number, title, body, ingredients_text, preparation)
where i.day_id = d.id
  and i.item_type = 'recipe'
  and d.day_number = seed.day_number;

delete from public.recipe_ingredients
where challenge_item_id in (
  select i.id
  from public.challenge_items i
  join public.challenge_days d on d.id = i.day_id
  join public.challenges c on c.id = d.challenge_id and c.is_example
);

insert into public.recipe_ingredients
  (challenge_item_id, name, quantity, unit, section, position)
select i.id, seed.name, seed.quantity, seed.unit, seed.section, seed.position
from public.challenge_items i
join public.challenge_days d on d.id = i.day_id
join public.challenges c on c.id = d.challenge_id and c.is_example
cross join (values
  (1, 'Ovo', 2::numeric, 'un', 'frios', 0),
  (1, 'Tomate', 1::numeric, 'un', 'hortifruti', 1),
  (1, 'Cheiro-verde', 1::numeric, 'maço', 'hortifruti', 2),
  (1, 'Sal', null::numeric, 'a gosto', 'mercearia', 3),
  (2, 'Peito de frango', 500::numeric, 'g', 'acougue', 0),
  (2, 'Arroz', 1::numeric, 'xícara', 'mercearia', 1),
  (2, 'Cenoura', 2::numeric, 'un', 'hortifruti', 2),
  (2, 'Alho', 2::numeric, 'dentes', 'hortifruti', 3),
  (2, 'Cebola', 1::numeric, 'un', 'hortifruti', 4),
  (2, 'Azeite', null::numeric, 'a gosto', 'mercearia', 5),
  (3, 'Atum em lata', 1::numeric, 'lata', 'mercearia', 0),
  (3, 'Grão-de-bico em lata', 1::numeric, 'lata', 'mercearia', 1),
  (3, 'Tomate', 1::numeric, 'un', 'hortifruti', 2),
  (3, 'Cebola roxa', 0.5::numeric, 'un', 'hortifruti', 3),
  (3, 'Limão', 1::numeric, 'un', 'hortifruti', 4),
  (4, 'Carne moída', 500::numeric, 'g', 'acougue', 0),
  (4, 'Abobrinha', 1::numeric, 'un', 'hortifruti', 1),
  (4, 'Cebola', 1::numeric, 'un', 'hortifruti', 2),
  (4, 'Alho', 2::numeric, 'dentes', 'hortifruti', 3),
  (4, 'Tomate', 1::numeric, 'un', 'hortifruti', 4),
  (5, 'Banana', 2::numeric, 'un', 'hortifruti', 0),
  (5, 'Leite', 300::numeric, 'ml', 'frios', 1),
  (5, 'Aveia', 3::numeric, 'colheres', 'mercearia', 2),
  (5, 'Mel', 1::numeric, 'colher', 'mercearia', 3),
  (6, 'Filé de peixe', 2::numeric, 'un', 'acougue', 0),
  (6, 'Batata-doce', 2::numeric, 'un', 'hortifruti', 1),
  (6, 'Limão', 1::numeric, 'un', 'hortifruti', 2),
  (6, 'Alho', 2::numeric, 'dentes', 'hortifruti', 3),
  (7, 'Feijão cozido', 2::numeric, 'xícaras', 'mercearia', 0),
  (7, 'Batata', 2::numeric, 'un', 'hortifruti', 1),
  (7, 'Cenoura', 1::numeric, 'un', 'hortifruti', 2),
  (7, 'Abobrinha', 1::numeric, 'un', 'hortifruti', 3),
  (7, 'Cebola', 1::numeric, 'un', 'hortifruti', 4),
  (7, 'Cheiro-verde', 1::numeric, 'maço', 'hortifruti', 5)
) as seed(day_number, name, quantity, unit, section, position)
where i.day_id = d.id
  and i.item_type = 'recipe'
  and d.day_number = seed.day_number;

-- Exemplos: uma aula de receita em cada programa de exemplo
-- (Módulo 2, última aula), com ingredientes comuns de mercado.
update public.program_lessons l
set title = 'Receita de exemplo — frango com legumes da feira',
    description = 'Receita de exemplo com coisas de qualquer mercado. Gere a lista de mercado e marque no celular.',
    lesson_type = 'recipe'
from public.program_modules m
join public.training_programs p on p.id = m.program_id and p.is_example
where l.module_id = m.id and m.position = 1 and l.position = 2;

insert into public.program_lesson_contents (lesson_id, body)
select l.id,
  'Ingredientes: 500 g de peito de frango; 1 abobrinha; 2 cenouras; 1 cebola; 2 dentes de alho; 1 xícara de arroz; azeite e sal a gosto.' || E'\n\n' ||
  'Modo de preparo: refogue o alho e a cebola no azeite, doure o frango em cubos, junte a cenoura e a abobrinha picadas e cozinhe até amaciar. Sirva com o arroz cozido.'
from public.program_lessons l
join public.program_modules m on m.id = l.module_id
join public.training_programs p on p.id = m.program_id and p.is_example
where m.position = 1 and l.position = 2
on conflict (lesson_id) do update set body = excluded.body;

delete from public.recipe_ingredients
where lesson_id in (
  select l.id
  from public.program_lessons l
  join public.program_modules m on m.id = l.module_id
  join public.training_programs p on p.id = m.program_id and p.is_example
);

insert into public.recipe_ingredients
  (lesson_id, name, quantity, unit, section, position)
select l.id, seed.name, seed.quantity, seed.unit, seed.section, seed.position
from public.program_lessons l
join public.program_modules m on m.id = l.module_id
join public.training_programs p on p.id = m.program_id and p.is_example
cross join (values
  ('Peito de frango', 500::numeric, 'g', 'acougue', 0),
  ('Abobrinha', 1::numeric, 'un', 'hortifruti', 1),
  ('Cenoura', 2::numeric, 'un', 'hortifruti', 2),
  ('Cebola', 1::numeric, 'un', 'hortifruti', 3),
  ('Alho', 2::numeric, 'dentes', 'hortifruti', 4),
  ('Arroz', 1::numeric, 'xícara', 'mercearia', 5),
  ('Azeite', null::numeric, 'a gosto', 'mercearia', 6),
  ('Sal', null::numeric, 'a gosto', 'mercearia', 7)
) as seed(name, quantity, unit, section, position)
where m.position = 1 and l.position = 2;

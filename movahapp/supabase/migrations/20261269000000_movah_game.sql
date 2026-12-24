-- ============================================================
-- Movah — Movah Game: missões diárias, pontos e níveis (2026-12-23)
-- Missões saudáveis prontas + missões que só o dono (admin)
-- cadastra no Admin. A pessoa aceita a missão do dia e prova
-- que fez com foto, texto ou os dois. A prova é privada por
-- padrão; mostrar no feed/perfil é escolha da pessoa. Depois
-- de 30 dias a foto/texto da prova somem pra gastar pouco
-- banco — os pontos ficam pra sempre e sobem o nível.
-- Pontos são calculados pelo banco a partir da missão: a
-- pessoa não edita ponto, data nem missão de ninguém, cada
-- missão vale uma vez por dia e prova privada não tem bypass
-- de admin/moderador. Moderador não cadastra missão (é área
-- do dono). Nenhum dado de saúde entra aqui: é só "fiz a
-- missão", sem peso, medida ou promessa de resultado.
-- O "hoje" é o dia no fuso de São Paulo, igual no aplicativo.
-- ============================================================

-- ------------------------------------------------------------
-- Quem pode ver o nível/provas públicas de alguém: a própria
-- pessoa ou quem já pode ver o perfil dela (público ou
-- seguidor aceito). Bloqueado nunca vê, suspenso some e não
-- há bypass de admin/moderador.
-- ------------------------------------------------------------
create or replace function public.can_view_game_profile(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles target
      where target.id = target_id
        and (
          target.id = auth.uid()
          or (
            target.is_suspended = false
            and not public.is_blocked_between(auth.uid(), target.id)
            and (
              target.is_private = false
              or exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid()
                  and f.following_id = target.id
                  and f.status = 'accepted'
              )
            )
          )
        )
    );
$$;

revoke all on function public.can_view_game_profile(uuid) from public;
grant execute on function public.can_view_game_profile(uuid) to authenticated;

-- ------------------------------------------------------------
-- Missões: prontas da Movah + cadastradas pelo dono no Admin.
-- ------------------------------------------------------------
create table if not exists public.game_missions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 80),
  description text not null default '' check (char_length(description) <= 200),
  points int not null default 10 check (points between 1 and 1000),
  icon text not null default 'trophy' check (char_length(icon) between 1 and 30),
  is_active boolean not null default true,
  is_preset boolean not null default false,
  sort_order int not null default 100,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists game_missions_preset_title_idx
  on public.game_missions (lower(title)) where is_preset;
create index if not exists game_missions_active_idx
  on public.game_missions (is_active, sort_order, created_at);

alter table public.game_missions enable row level security;

-- Todo mundo vê as missões ativas; inativa só o dono (no Admin).
drop policy if exists game_missions_select on public.game_missions;
create policy game_missions_select on public.game_missions
  for select to authenticated
  using (is_active or public.is_platform_admin());

-- Cadastrar/editar/apagar missão é só do dono (admin).
-- Moderador não tem essa área, igual ao comercial.
drop policy if exists game_missions_insert on public.game_missions;
create policy game_missions_insert on public.game_missions
  for insert to authenticated
  with check (public.is_platform_admin());

drop policy if exists game_missions_update on public.game_missions;
create policy game_missions_update on public.game_missions
  for update to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists game_missions_delete on public.game_missions;
create policy game_missions_delete on public.game_missions
  for delete to authenticated
  using (public.is_platform_admin());

grant select, insert, update, delete on public.game_missions to authenticated;

-- Missões prontas: linguagem simples, sem promessa de
-- resultado de saúde e sem pedir dado sensível. O dono pode
-- editar, desativar ou apagar qualquer uma no Admin depois.
insert into public.game_missions (title, description, points, icon, is_preset, sort_order) values
  ('Beber 2 litros de água', 'Ao longo do dia, no seu ritmo. Vale garrafinha do lado.', 20, 'droplet', true, 10),
  ('Caminhar ou correr 3 km', 'Na rua, na esteira ou no parque. No seu ritmo.', 30, 'activity', true, 20),
  ('Treinar hoje', 'Musculação, aula, esporte ou treino em casa: vale o que você fez.', 30, 'dumbbell', true, 30),
  ('Dormir cedo', 'Tente deitar mais cedo hoje e descansar bem.', 15, 'moon', true, 40),
  ('Comer uma fruta', 'Qualquer fruta, do jeito que você gosta.', 10, 'apple', true, 50),
  ('Alongar por 10 minutos', 'Pescoço, costas, pernas... sem forçar, só soltar o corpo.', 15, 'timer', true, 60),
  ('Levantar e se mexer', 'Ficou muito tempo sentado? Levanta, anda um pouco e volta.', 10, 'flame', true, 70),
  ('Tomar um ar lá fora', 'Uns 15 minutos ao ar livre, caminhando ou só respirando.', 10, 'globe', true, 80),
  ('Respirar fundo por 5 minutos', 'Para, respira devagar e relaxa um pouco.', 10, 'heart', true, 90),
  ('Dançar uma música', 'Coloca aquela música e dança do seu jeito.', 10, 'music', true, 100),
  ('Incentivar alguém', 'Manda uma mensagem de incentivo pra um amigo hoje.', 10, 'users', true, 110),
  ('Pausa do celular', 'Fica 30 minutos longe do celular e aproveita o momento.', 10, 'eyeOff', true, 120),
  ('Trocar o refrigerante por água', 'Hoje, na refeição, vai de água.', 15, 'droplet', true, 130),
  ('Deixar o treino de amanhã pronto', 'Roupa e mochila separadas: amanhã fica mais fácil.', 10, 'checkCircle', true, 140)
on conflict (lower(title)) where is_preset do nothing;

-- ------------------------------------------------------------
-- Aceites e provas: uma linha por pessoa, missão e dia.
-- Aceitar cria a linha; provar completa e o banco congela os
-- pontos da missão naquele momento. Apagar a missão depois
-- não apaga ponto de ninguém (título e pontos ficam na linha).
-- ------------------------------------------------------------
create table if not exists public.game_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission_id uuid references public.game_missions(id) on delete set null,
  mission_title text not null default '',
  points_awarded int not null default 0 check (points_awarded >= 0),
  status text not null default 'accepted' check (status in ('accepted', 'completed')),
  completion_date date not null default public.movah_today(),
  proof_text text check (proof_text is null or char_length(proof_text) <= 500),
  proof_photo_path text,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  accepted_at timestamptz not null default now(),
  completed_at timestamptz,
  proof_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Missão diária: uma vez por dia por missão.
create unique index if not exists game_completions_once_a_day_idx
  on public.game_completions (user_id, mission_id, completion_date)
  where mission_id is not null;
create index if not exists game_completions_user_idx
  on public.game_completions (user_id, status, completion_date desc);
create index if not exists game_completions_public_idx
  on public.game_completions (visibility, status, completed_at desc);

alter table public.game_completions enable row level security;

-- Prova privada é só da pessoa — sem bypass de admin nem de
-- moderador. Pública aparece pra quem pode ver o perfil dela.
drop policy if exists game_completions_select on public.game_completions;
create policy game_completions_select on public.game_completions
  for select to authenticated
  using (
    user_id = auth.uid()
    or (
      status = 'completed'
      and visibility = 'public'
      and public.can_view_game_profile(user_id)
    )
  );

-- Aceitar: só a própria missão, só a de hoje, conta ativa.
drop policy if exists game_completions_insert on public.game_completions;
create policy game_completions_insert on public.game_completions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and completion_date = public.movah_today()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_suspended = false
    )
    and exists (
      select 1 from public.game_missions m
      where m.id = mission_id and m.is_active
    )
  );

-- Provar/editar a prova: só a própria linha.
drop policy if exists game_completions_update on public.game_completions;
create policy game_completions_update on public.game_completions
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Desistir só antes de provar: missão feita e ponto ganho
-- ficam registrados (a prova pode voltar a ser privada).
drop policy if exists game_completions_delete on public.game_completions;
create policy game_completions_delete on public.game_completions
  for delete to authenticated
  using (user_id = auth.uid() and status = 'accepted');

grant select, insert, update, delete on public.game_completions to authenticated;

-- O banco manda nos pontos, na data e no prazo da prova:
-- nada disso é editável pela pessoa.
create or replace function public.protect_game_completion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  mission public.game_missions%rowtype;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and new.user_id <> auth.uid() then
      raise exception 'Você só aceita missão pra você.';
    end if;
    select * into mission from public.game_missions where id = new.mission_id;
    if not found or (auth.uid() is not null and not mission.is_active) then
      raise exception 'Essa missão não está disponível hoje.';
    end if;
    new.mission_title := mission.title;
    new.status := 'accepted';
    new.points_awarded := 0;
    new.proof_text := null;
    new.proof_photo_path := null;
    new.visibility := 'private';
    new.completed_at := null;
    new.proof_expires_at := null;
    if auth.uid() is not null then
      new.completion_date := public.movah_today();
    end if;
    new.accepted_at := now();
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  -- Apagar a missão no Admin desliga o vínculo (on delete set
  -- null) sem apagar ponto de ninguém: essa atualização vem do
  -- próprio banco (profundidade > 1), nunca da pessoa — se a
  -- pessoa tentasse desligar na mão pra repetir a missão no
  -- mesmo dia, o mission_id volta ao valor antigo abaixo.
  if pg_trigger_depth() > 1
     and old.mission_id is not null and new.mission_id is null
     and new.user_id = old.user_id and new.status = old.status
     and new.points_awarded = old.points_awarded then
    return new;
  end if;
  if auth.uid() is not null and old.user_id <> auth.uid() then
    raise exception 'Você só mexe na sua própria missão.';
  end if;
  new.user_id := old.user_id;
  new.mission_id := old.mission_id;
  new.mission_title := old.mission_title;
  new.completion_date := old.completion_date;
  new.accepted_at := old.accepted_at;
  new.created_at := old.created_at;
  new.updated_at := now();

  if old.status = 'completed' and new.status <> 'completed' then
    raise exception 'Missão já feita não volta atrás. A prova pode voltar a ser privada.';
  end if;

  if old.status = 'accepted' and new.status = 'completed' then
    if auth.uid() is not null and old.completion_date <> public.movah_today() then
      raise exception 'Essa missão era de outro dia. Aceita a de hoje pra valer.';
    end if;
    if coalesce(trim(new.proof_text), '') = '' and new.proof_photo_path is null then
      raise exception 'Conta como foi ou manda uma foto pra provar a missão.';
    end if;
    select * into mission from public.game_missions where id = old.mission_id;
    if not found then
      raise exception 'Essa missão não existe mais. Aceita outra de hoje.';
    end if;
    -- Pontos vêm da missão, nunca do que a pessoa mandar.
    new.points_awarded := mission.points;
    new.mission_title := mission.title;
    new.completed_at := now();
    -- Foto/texto da prova somem em 30 dias; os pontos ficam.
    new.proof_expires_at := now() + interval '30 days';
  elsif old.status = 'completed' then
    new.points_awarded := old.points_awarded;
    new.completed_at := old.completed_at;
    new.proof_expires_at := old.proof_expires_at;
    -- Depois dos 30 dias só pode apagar a prova (limpeza), nunca
    -- trocar por outra: ponto fica, foto/texto não voltam.
    if old.proof_expires_at is not null and old.proof_expires_at <= now()
       and (new.proof_text is not null or new.proof_photo_path is not null)
       and (new.proof_text is distinct from old.proof_text
            or new.proof_photo_path is distinct from old.proof_photo_path) then
      raise exception 'Essa prova já passou dos 30 dias e saiu do banco. Os pontos continuam seus.';
    end if;
  else
    -- Ainda só aceita: sem prova e sem ponto até completar.
    new.points_awarded := 0;
    new.proof_text := null;
    new.proof_photo_path := null;
    new.visibility := 'private';
    new.completed_at := null;
    new.proof_expires_at := null;
  end if;

  if new.proof_photo_path is not null
     and new.proof_photo_path not like (old.user_id::text || '/%') then
    raise exception 'A foto da prova precisa ser da sua pasta.';
  end if;
  if new.proof_text is not null then
    new.proof_text := nullif(trim(new.proof_text), '');
  end if;
  return new;
end;
$$;

drop trigger if exists protect_game_completion_trigger on public.game_completions;
create trigger protect_game_completion_trigger
  before insert or update on public.game_completions
  for each row execute function public.protect_game_completion();

-- ------------------------------------------------------------
-- Foto da prova: bucket privado próprio, na pasta da pessoa.
-- Leitura segue a prova: privada só o dono lê (sem bypass de
-- admin/moderador); pública, quem pode ver o perfil. A
-- miniatura leve (.w360/.w720/.w1080.webp) vale a mesma regra
-- da foto original, igual ao resto da Movah.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('game-media','game-media',false,10485760,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.game_storage_can_read(object_name text)
returns boolean language plpgsql stable security definer set search_path = public, storage as $$
declare
  base_name text := regexp_replace(object_name, '\.w(360|720|1080)\.webp$', '');
begin
  if auth.uid() is null then return false; end if;
  return exists (
    select 1 from public.game_completions c
    where c.proof_photo_path = base_name
      and (
        c.user_id = auth.uid()
        or (
          c.status = 'completed'
          and c.visibility = 'public'
          and (c.proof_expires_at is null or c.proof_expires_at > now())
          and public.can_view_game_profile(c.user_id)
        )
      )
  );
end;
$$;

create or replace function public.game_storage_can_write(object_name text)
returns boolean language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
begin
  return auth.uid() is not null
    and public.current_user_active()
    and public.safe_uuid(parts[1]) = auth.uid();
end;
$$;

revoke all on function public.game_storage_can_read(text) from public;
grant execute on function public.game_storage_can_read(text) to authenticated;
revoke all on function public.game_storage_can_write(text) from public;
grant execute on function public.game_storage_can_write(text) to authenticated;

drop policy if exists movah_game_media_select on storage.objects;
create policy movah_game_media_select on storage.objects
  for select to authenticated
  using (bucket_id = 'game-media' and public.game_storage_can_read(name));
drop policy if exists movah_game_media_insert on storage.objects;
create policy movah_game_media_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'game-media' and public.game_storage_can_write(name));
drop policy if exists movah_game_media_update on storage.objects;
create policy movah_game_media_update on storage.objects
  for update to authenticated
  using (bucket_id = 'game-media' and public.game_storage_can_write(name))
  with check (bucket_id = 'game-media' and public.game_storage_can_write(name));
drop policy if exists movah_game_media_delete on storage.objects;
create policy movah_game_media_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'game-media' and public.game_storage_can_write(name));

-- ------------------------------------------------------------
-- Pontos e nível: soma das missões feitas. O nível/nome/selo
-- é calculado no aplicativo a partir dos pontos (tabela única
-- em lib/game.ts); o banco entrega só os pontos verdadeiros.
-- ------------------------------------------------------------
create or replace function public.game_profile_summary(target_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when not public.can_view_game_profile(target_id) then null
    else jsonb_build_object(
      'total_points', coalesce((
        select sum(c.points_awarded)::int from public.game_completions c
        where c.user_id = target_id and c.status = 'completed'
      ), 0),
      'missions_done', (
        select count(*)::int from public.game_completions c
        where c.user_id = target_id and c.status = 'completed'
      ),
      'today_done', (
        select count(*)::int from public.game_completions c
        where c.user_id = target_id and c.status = 'completed'
          and c.completion_date = public.movah_today()
      ),
      'today_points', coalesce((
        select sum(c.points_awarded)::int from public.game_completions c
        where c.user_id = target_id and c.status = 'completed'
          and c.completion_date = public.movah_today()
      ), 0)
    )
  end;
$$;

revoke all on function public.game_profile_summary(uuid) from public;
grant execute on function public.game_profile_summary(uuid) to authenticated;

-- Selos de nível pros avatares: pontos de quem já pontuou e
-- pode ser visto por quem está olhando. Uma chamada pra tela
-- toda, sem baixar prova de ninguém.
create or replace function public.game_badges()
returns table (user_id uuid, total_points int)
language sql stable security definer set search_path = public as $$
  select c.user_id, sum(c.points_awarded)::int as total_points
  from public.game_completions c
  where c.status = 'completed'
    and public.can_view_game_profile(c.user_id)
  group by c.user_id
  having sum(c.points_awarded) > 0
  limit 1000;
$$;

revoke all on function public.game_badges() from public;
grant execute on function public.game_badges() to authenticated;

-- Ranking entre amigos: eu + quem eu sigo + quem me segue
-- (aceitos), respeitando perfil privado (privado só aparece
-- pra seguidor aceito), bloqueado fora e suspenso fora.
create or replace function public.game_ranking()
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_path text,
  total_points int,
  missions_done int,
  is_me boolean
)
language sql stable security definer set search_path = public as $$
  with friends as (
    select auth.uid() as id
    union
    select f.following_id from public.follows f
    where f.follower_id = auth.uid() and f.status = 'accepted'
    union
    select f.follower_id from public.follows f
    where f.following_id = auth.uid() and f.status = 'accepted'
  )
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_path,
    coalesce(sum(c.points_awarded), 0)::int,
    count(c.id)::int,
    p.id = auth.uid()
  from friends fr
  join public.profiles p on p.id = fr.id
  left join public.game_completions c
    on c.user_id = p.id and c.status = 'completed'
  where auth.uid() is not null
    and public.can_view_game_profile(p.id)
  group by p.id, p.username, p.display_name, p.avatar_path
  order by coalesce(sum(c.points_awarded), 0) desc, count(c.id) desc, p.username
  limit 200;
$$;

revoke all on function public.game_ranking() from public;
grant execute on function public.game_ranking() to authenticated;

-- Provas públicas recentes de quem eu sigo, pro feed:
-- só o que a pessoa escolheu mostrar, dentro dos 30 dias.
create or replace function public.game_friends_proofs(max_rows int default 12)
returns table (
  id uuid,
  user_id uuid,
  username text,
  display_name text,
  avatar_path text,
  mission_title text,
  points_awarded int,
  proof_text text,
  proof_photo_path text,
  completed_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select
    c.id, c.user_id, p.username, p.display_name, p.avatar_path,
    c.mission_title, c.points_awarded, c.proof_text,
    c.proof_photo_path, c.completed_at
  from public.game_completions c
  join public.profiles p on p.id = c.user_id
  where auth.uid() is not null
    and c.status = 'completed'
    and c.visibility = 'public'
    and (c.proof_expires_at is null or c.proof_expires_at > now())
    and exists (
      select 1 from public.follows f
      where f.follower_id = auth.uid()
        and f.following_id = c.user_id
        and f.status = 'accepted'
    )
    and public.can_view_game_profile(c.user_id)
  order by c.completed_at desc
  limit greatest(1, least(coalesce(max_rows, 12), 30));
$$;

revoke all on function public.game_friends_proofs(int) from public;
grant execute on function public.game_friends_proofs(int) to authenticated;

-- Limpeza dos 30 dias: apaga foto/texto das minhas provas
-- vencidas e devolve os caminhos pra o aplicativo apagar os
-- arquivos. Pontos e registro da missão ficam.
create or replace function public.game_cleanup_my_expired_proofs()
returns table (photo_path text)
language plpgsql security definer set search_path = public as $$
declare
  old_paths text[];
begin
  if auth.uid() is null then return; end if;
  -- Guarda os caminhos antes de limpar: depois do update eles
  -- já são null e o aplicativo não saberia que arquivo apagar.
  select array_agg(c.proof_photo_path) into old_paths
  from public.game_completions c
  where c.user_id = auth.uid()
    and c.status = 'completed'
    and c.proof_expires_at is not null
    and c.proof_expires_at <= now()
    and c.proof_photo_path is not null;
  update public.game_completions c
  set proof_text = null, proof_photo_path = null, updated_at = now()
  where c.user_id = auth.uid()
    and c.status = 'completed'
    and c.proof_expires_at is not null
    and c.proof_expires_at <= now()
    and (c.proof_text is not null or c.proof_photo_path is not null);
  if old_paths is not null then
    return query select unnest(old_paths);
  end if;
end;
$$;

revoke all on function public.game_cleanup_my_expired_proofs() from public;
grant execute on function public.game_cleanup_my_expired_proofs() to authenticated;

-- Tempo real: selo de nível atualiza sem recarregar a tela.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'game_completions'
  ) then
    execute 'alter publication supabase_realtime add table public.game_completions';
  end if;
end $$;

notify pgrst, 'reload schema';

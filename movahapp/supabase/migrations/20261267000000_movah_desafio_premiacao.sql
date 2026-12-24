-- ============================================================
-- Movah — Desafio com premiação (2026-12-23)
-- Prêmio cadastrado pelo dono (admin) no próprio desafio:
-- título/texto, imagem, quantidade de ganhadores e regras.
-- Ganha quem fica no topo do ranking de PARTICIPAÇÃO (itens
-- feitos: videoaulas, receitas e tarefas marcadas) — sem
-- sorteio, sem peso/medida e sem promessa de resultado.
-- Empate: quem entrou primeiro fica na frente (critério que o
-- ranking já usava). Só ganha quem participou (1+ item feito).
-- Regras visíveis antes de entrar: desafio publicado com
-- prêmio exige regras escritas. Só admin cadastra/edita prêmio
-- (política challenges_write_admin já existente; moderador não
-- tem área comercial). Participante só marca/desmarca o
-- próprio item; depois que o desafio com prêmio termina, os
-- itens marcados ficam fechados para o resultado não mudar.
-- Desafios continuam só para maiores de 18 anos (regra já
-- existente na entrada).
-- ============================================================

alter table public.challenges
  add column if not exists prize_title text
    check (prize_title is null or char_length(btrim(prize_title)) between 3 and 140),
  add column if not exists prize_description text not null default ''
    check (char_length(prize_description) <= 10000),
  add column if not exists prize_image_path text,
  add column if not exists prize_winners_count int
    check (prize_winners_count is null or prize_winners_count between 1 and 1000),
  add column if not exists prize_rules text not null default ''
    check (char_length(prize_rules) <= 20000);

-- Prêmio de verdade precisa dizer quantos ganham; e prêmio
-- publicado precisa de regras escritas para a pessoa ler
-- antes de entrar (nada de regra escondida ou sorteio).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.challenges'::regclass
      and conname = 'challenges_prize_complete_check'
  ) then
    alter table public.challenges
      add constraint challenges_prize_complete_check
      check (
        prize_title is null
        or (
          prize_winners_count is not null
          and (status <> 'published' or char_length(btrim(prize_rules)) >= 10)
        )
      );
  end if;
end;
$$;

-- O desafio terminou? Arquivado, ou a data de término já
-- passou (no dia do término ainda está valendo, igual à
-- entrada de gente nova). Fuso de São Paulo, como o resto.
create or replace function public.challenge_has_ended(target_challenge_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.challenges c
    where c.id = target_challenge_id
      and (c.status = 'archived'
           or (c.ends_on is not null and c.ends_on < public.movah_today()))
  );
$$;

revoke all on function public.challenge_has_ended(uuid) from public, anon;
grant execute on function public.challenge_has_ended(uuid) to authenticated;

-- ------------------------------------------------------------
-- Ranking de participação (o mesmo de antes, agora com
-- posição, pontos, dias com item feito e zona do prêmio).
-- Só para quem está no desafio e admin, como já era.
-- ------------------------------------------------------------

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
      where cp.challenge_id = target_challenge_id and cp.status = 'active'
      group by p.id, p.username, p.display_name, p.avatar_path,
               p.avatar_external_url, cp.joined_at
    ) ranked
  ) rows;
  return result;
end;
$$;

revoke all on function public.challenge_ranking(uuid) from public, anon;
grant execute on function public.challenge_ranking(uuid) to authenticated;

-- ------------------------------------------------------------
-- Ganhadores: calculados dos dados reais ao encerrar — o topo
-- do ranking de participação, na quantidade cadastrada, só
-- com quem fez pelo menos 1 item. Antes de encerrar, volta
-- vazio (ninguém é ganhador ainda). Desafio publicado: quem
-- está logado pode ver o resultado (transparência); rascunho
-- ou arquivado: só participante e admin, como o resto.
-- ------------------------------------------------------------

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
      where cp.challenge_id = target_challenge_id and cp.status = 'active'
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

-- ------------------------------------------------------------
-- Resultado fechado: desafio com prêmio que terminou não
-- aceita marcar nem desmarcar item (o ranking/ganhadores não
-- mudam depois do fim). Excluir conta, item ou o próprio
-- desafio continua funcionando (cascata não é travada).
-- ------------------------------------------------------------

create or replace function public.protect_challenge_prize_checkins()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  challenge_row public.challenges;
  target_user uuid := coalesce(new.user_id, old.user_id);
  target_item uuid := coalesce(new.item_id, old.item_id);
  target_challenge uuid := coalesce(new.challenge_id, old.challenge_id);
begin
  select * into challenge_row from public.challenges where id = target_challenge;
  if not found or challenge_row.prize_title is null then
    return coalesce(new, old);
  end if;
  if challenge_row.status = 'archived'
     or (challenge_row.ends_on is not null
         and challenge_row.ends_on < public.movah_today()) then
    -- Cascata de exclusão (conta apagada ou item/desafio
    -- excluído) não é tentativa de mudar o resultado.
    if tg_op = 'DELETE' and (
      not exists (select 1 from public.profiles p where p.id = target_user)
      or not exists (select 1 from public.challenge_items i where i.id = target_item)
    ) then
      return old;
    end if;
    raise exception 'Este desafio já terminou: os itens marcados estão fechados para a premiação.';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists challenge_checkins_prize_freeze on public.challenge_checkins;
create trigger challenge_checkins_prize_freeze
  before insert or delete on public.challenge_checkins
  for each row execute function public.protect_challenge_prize_checkins();

-- ------------------------------------------------------------
-- Imagem do prêmio no bucket program-media, caminho:
-- challenges/{challenge_id}/prize/arquivo
-- Mesma leitura da capa: publicado, todo mundo logado vê
-- (a pessoa vê o prêmio antes de entrar); arquivado, só
-- participante e admin. Conteúdo dos dias continua fechado.
-- (Função recriada a partir da versão atual, só com o ramo
-- 'prize' a mais.)
-- ------------------------------------------------------------

create or replace function public.storage_can_read(bucket text, object_name text)
returns boolean
language plpgsql stable security definer set search_path = public, storage as $$
declare
  parts text[] := storage.foldername(object_name);
  -- Miniatura leve da foto (mesma pasta, sufixo .w360/.w720/.w1080.webp):
  -- vale a mesma regra de leitura da foto original.
  base_name text := regexp_replace(object_name, '\.w(360|720|1080)\.webp$', '');
begin
  if auth.uid() is null then return false; end if;
  if public.is_platform_admin() and bucket in ('program-media','product-media') then return true; end if;

  if bucket = 'avatars' then
    return public.safe_uuid(parts[1]) is not null and public.can_view_basic_profile(public.safe_uuid(parts[1]));
  elsif bucket = 'post-media' then
    return public.safe_uuid(parts[2]) is not null and public.can_view_post(public.safe_uuid(parts[2]));
  elsif bucket = 'story-media' then
    return public.safe_uuid(parts[2]) is not null and public.can_view_story(public.safe_uuid(parts[2]));
  elsif bucket = 'message-media' then
    return public.safe_uuid(parts[1]) is not null and public.is_conversation_participant(public.safe_uuid(parts[1]));
  elsif bucket = 'evolution-media' then
    return exists (
      select 1 from public.evolution_entries e
      where e.photo_path = base_name and public.can_view_evolution(e.id)
    );
  elsif bucket = 'program-media' then
    if parts[1] = 'ads' then
      return public.safe_uuid(parts[2]) is not null and exists (
        select 1 from public.ad_creatives a
        where a.id = public.safe_uuid(parts[2]) and a.is_active
          and (a.starts_at is null or a.starts_at <= now())
          and (a.ends_at is null or a.ends_at > now())
      );
    elsif parts[1] = 'challenges' then
      if parts[3] in ('cover', 'prize') then
        return public.safe_uuid(parts[2]) is not null and exists (
          select 1 from public.challenges c
          where c.id = public.safe_uuid(parts[2])
            and (c.status = 'published' or public.is_challenge_participant(c.id))
        );
      elsif parts[3] = 'items' then
        return public.safe_uuid(parts[2]) is not null
          and public.is_challenge_participant(public.safe_uuid(parts[2]))
          and public.challenge_has_started(public.safe_uuid(parts[2]));
      end if;
      return false;
    elsif parts[2] = 'cover' then
      return public.safe_uuid(parts[1]) is not null and exists (
        select 1 from public.training_programs p
        where p.id = public.safe_uuid(parts[1])
          and (p.status = 'published' or public.has_program_access(p.id))
      );
    elsif parts[2] = 'lessons' then
      return public.safe_uuid(parts[3]) is not null and public.can_view_lesson_content(public.safe_uuid(parts[3]));
    end if;
    return false;
  elsif bucket = 'product-media' then
    return public.safe_uuid(parts[1]) is not null and exists (
      select 1 from public.products p
      where p.id = public.safe_uuid(parts[1]) and p.status = 'active'
    );
  end if;
  return false;
end;
$$;

notify pgrst, 'reload schema';

"use client";

/**
 * Movah Game: missões diárias saudáveis, pontos e níveis.
 * Aceita a missão do dia, prova com foto, texto ou os dois.
 * A prova nasce privada — mostrar no feed/perfil é escolha da
 * pessoa — e foto/texto somem depois de 30 dias pra gastar
 * pouco banco (os pontos ficam). Pontos e regras são do banco;
 * aqui é só a tela, em abas (Missões, Ranking, Níveis e Meu
 * progresso — uma seção por vez). Nível no perfil é só o número com o selo;
 * nome/faixa/tabela completa moram nesta tela.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "@/components/icons";
import MediaPicker from "@/components/MediaPicker";
import { Avatar, Empty, Loading, Modal, SignedImage } from "@/components/ui";
import { GameSeal, hasGameCrown } from "@/components/GameBadge";
import { movahToday } from "@/components/WorkoutCheckin";
import {
  GAME_LEVELS,
  GAME_MISSION_ICONS,
  GAME_TIER_LABEL,
  gameLevelForPoints,
  gameProgress,
  type GameCompletion,
  type GameMission,
  type GameSummary,
} from "@/lib/game";
import { optimizeMediaForUpload } from "@/lib/mediaCompression";
import { uploadMediaWithVariants, withVariantPaths } from "@/lib/mediaVariants";
import { getSupabase, safeFileName, signedUrl, signedUrls, timeAgo } from "@/lib/supabase";
import type { Profile } from "@/lib/types";

function missionIcon(icon: string): IconName {
  return (GAME_MISSION_ICONS as readonly string[]).includes(icon)
    ? (icon as IconName)
    : "trophy";
}

async function loadSummary(userId: string): Promise<GameSummary | null> {
  const { data, error } = await getSupabase().rpc("game_profile_summary", { target_id: userId });
  if (error || !data) return null;
  const summary = data as GameSummary;
  return {
    total_points: Number(summary.total_points) || 0,
    missions_done: Number(summary.missions_done) || 0,
    today_done: Number(summary.today_done) || 0,
    today_points: Number(summary.today_points) || 0,
  };
}

/**
 * No perfil fica só o número do nível com o selo (o nome
 * engraçado e a tabela completa ficam dentro do Movah Game).
 */
export function GameLevelChip({ profileId, onOpenGame }: { profileId: string; onOpenGame?: () => void }) {
  const [summary, setSummary] = useState<GameSummary | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadSummary(profileId)
      .catch(() => null)
      .then((fresh) => { if (!cancelled) setSummary(fresh); });
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string }>).detail;
      if (detail?.userId === profileId) {
        void loadSummary(profileId).then((fresh) => { if (!cancelled) setSummary(fresh); });
      }
    };
    window.addEventListener("movah-game-changed", onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("movah-game-changed", onChanged);
    };
  }, [profileId]);
  if (!summary) return null;
  const level = gameLevelForPoints(summary.total_points);
  const content = (
    <>
      <Icon name={hasGameCrown(level.tier) ? "crown" : "game"} size={14} />
      Nível {level.level}
    </>
  );
  const label = `Movah Game: nível ${level.level}, faixa ${GAME_TIER_LABEL[level.tier]}, ${summary.total_points} pontos`;
  if (onOpenGame) {
    return (
      <button
        type="button"
        className={`badge game-level-chip game-tier-${level.tier}`}
        aria-label={`${label}. Abrir o Movah Game`}
        title={`${label} — abrir o Movah Game`}
        onClick={onOpenGame}
      >
        {content}
      </button>
    );
  }
  return (
    <span className={`badge game-level-chip game-tier-${level.tier}`} role="img" aria-label={label} title={label}>
      {content}
    </span>
  );
}

/** Foto da prova com URL assinada e miniatura leve. */
function GameProofPhoto({ path, className }: { path: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void signedUrl("game-media", path).then((fresh) => {
      if (!cancelled) setUrl(fresh);
    });
    return () => { cancelled = true; };
  }, [path]);
  if (!url) return <span className={`game-proof-photo-loading ${className ?? ""}`} aria-hidden="true" />;
  return (
    <SignedImage
      bucket="game-media"
      path={path}
      url={url}
      alt="Foto da prova da missão"
      className={className}
      transformWidth={720}
    />
  );
}

function proofStillVisible(completion: GameCompletion): boolean {
  if (!completion.proof_text && !completion.proof_photo_path) return false;
  return !completion.proof_expires_at || new Date(completion.proof_expires_at) > new Date();
}

// ----------------------------------------------------------------
// Tela do Movah Game.
// ----------------------------------------------------------------

type GameTab = "missoes" | "ranking" | "niveis" | "progresso";

const GAME_TABS: Array<{ id: GameTab; label: string; icon: IconName }> = [
  { id: "missoes", label: "Missões", icon: "checkCircle" },
  { id: "ranking", label: "Ranking", icon: "trophy" },
  { id: "niveis", label: "Níveis", icon: "list" },
  { id: "progresso", label: "Meu progresso", icon: "chart" },
];

interface RankingRow {
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  avatar_url?: string | null;
  total_points: number;
  missions_done: number;
  is_me: boolean;
}

export function GameView({
  me,
  onNotice,
  onError,
  onOpenProfile,
  backBar,
}: {
  me: Profile;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onOpenProfile: (profileId: string) => void;
  backBar?: ReactNode;
}) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [missions, setMissions] = useState<GameMission[]>([]);
  const [today, setToday] = useState<GameCompletion[]>([]);
  const [history, setHistory] = useState<GameCompletion[]>([]);
  const [summary, setSummary] = useState<GameSummary | null>(null);
  const [ranking, setRanking] = useState<RankingRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [proofFor, setProofFor] = useState<{ mission: GameMission; completion: GameCompletion } | null>(null);
  // Uma seção por vez: a tela abre nas missões do dia e a pessoa
  // escolhe Ranking, Níveis ou Meu progresso nas abas.
  const [tab, setTab] = useState<GameTab>("missoes");

  const load = useCallback(async () => {
    const supabase = getSupabase();
    // Provas vencidas (30 dias) saem do banco e do Storage;
    // os pontos ficam. Melhor esforço: falhar não trava a tela.
    try {
      const { data: expired } = await supabase.rpc("game_cleanup_my_expired_proofs");
      const paths = Array.isArray(expired)
        ? (expired as Array<{ photo_path: string }>).map((row) => row.photo_path).filter(Boolean)
        : [];
      if (paths.length) {
        await supabase.storage.from("game-media").remove(withVariantPaths(paths));
      }
    } catch {
      // Idem.
    }
    const [missionsResult, todayResult, historyResult, summaryResult, rankingResult] = await Promise.all([
      supabase.from("game_missions").select("*").eq("is_active", true)
        .order("sort_order", { ascending: true }).order("created_at", { ascending: true }),
      supabase.from("game_completions").select("*")
        .eq("user_id", me.id).eq("completion_date", movahToday()),
      supabase.from("game_completions").select("*")
        .eq("user_id", me.id).eq("status", "completed")
        .order("completed_at", { ascending: false }).limit(20),
      loadSummary(me.id),
      supabase.rpc("game_ranking"),
    ]);
    if (missionsResult.error) throw missionsResult.error;
    setMissions((missionsResult.data ?? []) as GameMission[]);
    setToday((todayResult.data ?? []) as GameCompletion[]);
    setHistory((historyResult.data ?? []) as GameCompletion[]);
    setSummary(summaryResult);
    const rows = (Array.isArray(rankingResult.data) ? rankingResult.data : []) as RankingRow[];
    const avatarUrls = await signedUrls("avatars", rows.map((row) => row.avatar_path));
    setRanking(rows.map((row) => ({
      ...row,
      total_points: Number(row.total_points) || 0,
      missions_done: Number(row.missions_done) || 0,
      avatar_url: row.avatar_path ? avatarUrls.get(row.avatar_path) ?? null : null,
    })));
  }, [me.id]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    void load()
      .catch(() => { if (!cancelled) setLoadError("Não deu pra carregar o Movah Game agora. Tenta de novo."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [load]);

  const todayByMission = useMemo(
    () => new Map(today.filter((row) => row.mission_id).map((row) => [row.mission_id as string, row])),
    [today],
  );
  const progress = gameProgress(summary?.total_points ?? 0);

  async function refreshAfterChange(previousPoints: number) {
    await load();
    const fresh = await loadSummary(me.id);
    if (fresh) {
      window.dispatchEvent(new CustomEvent("movah-game-changed", {
        detail: { userId: me.id, totalPoints: fresh.total_points },
      }));
      const before = gameLevelForPoints(previousPoints);
      const after = gameLevelForPoints(fresh.total_points);
      if (after.level > before.level) {
        onNotice(`Você subiu pro Nível ${after.level}: ${after.name}!`);
        return true;
      }
    }
    return false;
  }

  async function accept(mission: GameMission) {
    if (busyId) return;
    setBusyId(mission.id);
    try {
      const { data, error } = await getSupabase()
        .from("game_completions")
        .insert({ user_id: me.id, mission_id: mission.id })
        .select("*")
        .single();
      if (error) throw error;
      setToday((rows) => [...rows, data as GameCompletion]);
      onNotice(`Missão aceita: ${mission.title}. Quando fizer, volta aqui e prova.`);
    } catch {
      onError("Não deu pra aceitar agora. Tenta de novo.");
      void load().catch(() => undefined);
    } finally {
      setBusyId(null);
    }
  }

  async function giveUp(mission: GameMission, completion: GameCompletion) {
    if (busyId) return;
    setBusyId(mission.id);
    try {
      const { error } = await getSupabase()
        .from("game_completions").delete().eq("id", completion.id);
      if (error) throw error;
      setToday((rows) => rows.filter((row) => row.id !== completion.id));
      onNotice("Missão deixada pra lá. Amanhã tem de novo.");
    } catch {
      onError("Não deu pra desistir agora. Tenta de novo.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleVisibility(completion: GameCompletion) {
    if (busyId) return;
    setBusyId(completion.id);
    const next = completion.visibility === "public" ? "private" : "public";
    try {
      const { error } = await getSupabase()
        .from("game_completions").update({ visibility: next }).eq("id", completion.id);
      if (error) throw error;
      onNotice(next === "public"
        ? "Prova visível no seu perfil e no feed de quem te segue."
        : "Prova privada de novo — só você vê.");
      await load();
    } catch {
      onError("Não deu pra mudar agora. Tenta de novo.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <>
        {backBar}
        <Loading text="Carregando o Movah Game..." />
      </>
    );
  }
  if (loadError) {
    return (
      <>
        {backBar}
        <Empty title="Movah Game">
          <p>{loadError}</p>
          <button type="button" className="btn" onClick={() => { setLoadError(""); setLoading(true); void load().finally(() => setLoading(false)); }}>
            Tentar de novo
          </button>
        </Empty>
      </>
    );
  }

  return (
    <section className="game-view" aria-label="Movah Game">
      {backBar}
      {tab !== "progresso" && (
        <header className="card game-top">
          <GameSeal points={summary?.total_points ?? 0} />
          <div className="game-top-text">
            <p className="game-hero-kicker"><Icon name="game" size={15} /> Movah Game</p>
            <strong>Nível {progress.current.level} · {progress.current.name}</strong>
            <span className="muted small">
              {summary?.total_points ?? 0} XP · {summary?.missions_done ?? 0}{" "}
              {(summary?.missions_done ?? 0) === 1 ? "missão feita" : "missões feitas"}
              {(summary?.today_done ?? 0) > 0 && <> · hoje: +{summary?.today_points} XP</>}
            </span>
            {progress.next ? (
              <>
              <span className="game-xp-label">
                Experiência (XP): faltam {progress.missing} XP pro Nível {progress.next.level} · {progress.next.name}
              </span>
              <span
                className="game-progress game-xp-bar"
                role="progressbar"
                aria-valuemin={progress.current.points}
                aria-valuemax={progress.next.points}
                aria-valuenow={summary?.total_points ?? 0}
                aria-label={`Progresso pro nível ${progress.next.level}`}
              >
                <span style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
              </span>
              </>
            ) : (
              <span className="game-xp-label">Experiência (XP) no topo: nível máximo alcançado.</span>
            )}
          </div>
        </header>
      )}

      <nav className="game-tabs" role="tablist" aria-label="Seções do Movah Game">
        {GAME_TABS.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`game-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`game-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className={tab === item.id ? "active" : ""}
            onClick={() => setTab(item.id)}
            onKeyDown={(event) => {
              const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
              if (!keys.includes(event.key)) return;
              event.preventDefault();
              const nextIndex = event.key === "Home" ? 0
                : event.key === "End" ? GAME_TABS.length - 1
                : (index + (event.key === "ArrowRight" ? 1 : -1) + GAME_TABS.length) % GAME_TABS.length;
              const next = GAME_TABS[nextIndex];
              setTab(next.id);
              document.getElementById(`game-tab-${next.id}`)?.focus();
            }}
          >
            <Icon name={item.icon} size={19} />
            <span>{item.label}</span>
            {item.id === "missoes" && missions.length > 0 && (
              <small className="game-tab-count" aria-label={`${summary?.today_done ?? 0} de ${missions.length} missões feitas hoje`}>
                {summary?.today_done ?? 0}/{missions.length}
              </small>
            )}
          </button>
        ))}
      </nav>

      {tab === "missoes" && (
      <section className="card game-section" role="tabpanel" id="game-panel-missoes" aria-labelledby="game-tab-missoes" aria-label="Missões de hoje">
        <h3>Missões de hoje</h3>
        <p className="muted small">
          Missão de uso do aplicativo completa sozinha quando você faz a ação de verdade,
          sem provar nada. As outras você aceita, faz no seu ritmo e prova com foto, texto
          ou os dois — a prova nasce privada e, depois de 30 dias, foto e texto somem,
          mas a experiência (XP) fica.
        </p>
        {missions.length === 0 ? (
          <p className="muted">Nenhuma missão ativa hoje. Volta amanhã.</p>
        ) : (
          <ul className="game-missions">
            {missions.map((mission) => {
              const completion = todayByMission.get(mission.id);
              const done = completion?.status === "completed";
              return (
                <li key={mission.id} className={`game-mission${done ? " done" : ""}`}>
                  <span className="game-mission-icon" aria-hidden="true">
                    <Icon name={done ? "checkCircle" : missionIcon(mission.icon)} size={22} />
                  </span>
                  <div className="game-mission-text">
                    <strong>{mission.title}</strong>
                    {mission.description && <span>{mission.description}</span>}
                    <span className="game-mission-points">+{mission.points} XP{mission.action_key ? " · automática, completa sozinha" : ""}</span>
                    {done && completion && proofStillVisible(completion) && (
                      <span className="game-mission-proof">
                        {completion.proof_photo_path && (
                          <GameProofPhoto path={completion.proof_photo_path} className="game-mission-proof-photo" />
                        )}
                        {completion.proof_text && <em>“{completion.proof_text}”</em>}
                        <small>{completion.visibility === "public" ? "Visível no perfil e no feed" : "Só você vê"}</small>
                      </span>
                    )}
                  </div>
                  <div className="game-mission-actions">
                    {!done && mission.action_key && (
                      <span className="muted small">Faça no aplicativo que ela completa sozinha.</span>
                    )}
                    {!completion && !mission.action_key && (
                      <button
                        type="button"
                        className="btn small"
                        disabled={busyId === mission.id}
                        onClick={() => void accept(mission)}
                      >
                        {busyId === mission.id ? "Aguarde…" : "Aceitar missão"}
                      </button>
                    )}
                    {completion && !done && !mission.action_key && (
                      <>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => setProofFor({ mission, completion })}
                        >
                          <Icon name="check" size={16} /> Provar que fiz
                        </button>
                        <button
                          type="button"
                          className="btn secondary small"
                          disabled={busyId === mission.id}
                          onClick={() => void giveUp(mission, completion)}
                        >
                          Desistir
                        </button>
                      </>
                    )}
                    {done && completion && (
                      <>
                        <span className="game-done-label"><Icon name="check" size={16} /> Feita · +{completion.points_awarded}</span>
                        {proofStillVisible(completion) && !mission.action_key && (
                          <>
                            <button
                              type="button"
                              className="btn secondary small"
                              onClick={() => setProofFor({ mission, completion })}
                            >
                              Editar prova
                            </button>
                            <button
                              type="button"
                              className="btn secondary small"
                              disabled={busyId === completion.id}
                              onClick={() => void toggleVisibility(completion)}
                            >
                              {completion.visibility === "public" ? "Voltar a privado" : "Mostrar no perfil e feed"}
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      {tab === "ranking" && (
      <section className="card game-section" role="tabpanel" id="game-panel-ranking" aria-labelledby="game-tab-ranking" aria-label="Ranking entre amigos">
        <h3>Ranking entre amigos</h3>
        <p className="muted small">Você, quem você segue e quem te segue. Perfil privado só aparece pra seguidor aceito.</p>
        {ranking.length <= 1 ? (
          <p className="muted">Siga amigos pra disputar o ranking com eles. Por enquanto é só você aqui.</p>
        ) : null}
        <ol className="game-ranking">
          {ranking.map((row, index) => {
            const level = gameLevelForPoints(row.total_points);
            const profile = {
              id: row.user_id,
              username: row.username,
              display_name: row.display_name,
              avatar_path: row.avatar_path,
              avatar_url: row.avatar_url,
            } as Profile;
            return (
              <li key={row.user_id} className={row.is_me ? "me" : ""}>
                <span className={`game-rank-position pos-${index + 1}`}>{index + 1}º</span>
                <Avatar profile={profile} size={42} />
                <button
                  type="button"
                  className="game-rank-person"
                  onClick={() => onOpenProfile(row.user_id)}
                  aria-label={`Abrir perfil de @${row.username}`}
                >
                  <strong>{row.display_name}{row.is_me ? " (você)" : ""}</strong>
                  <span>@{row.username} · Nível {level.level} · {level.name}</span>
                </button>
                <span className="game-rank-points">
                  <GameSeal points={row.total_points} />
                  <strong>{row.total_points}</strong>
                  <small>{row.missions_done} {row.missions_done === 1 ? "missão" : "missões"}</small>
                </span>
              </li>
            );
          })}
        </ol>
      </section>
      )}

      {tab === "niveis" && (
      <section className="card game-section" role="tabpanel" id="game-panel-niveis" aria-labelledby="game-tab-niveis" aria-label="Tabela de níveis">
        <h3>Escada de níveis</h3>
        <p className="muted small">
          Você está no Nível {progress.current.level} · {progress.current.name}
          {progress.next
            ? <> — faltam {progress.missing} pontos pro Nível {progress.next.level}.</>
            : <> — o topo da escada.</>}
        </p>
        <ol className="game-levels">
          {GAME_LEVELS.map((level) => {
            const reached = (summary?.total_points ?? 0) >= level.points;
            const isCurrent = level.level === progress.current.level;
            return (
              <li key={level.level} className={`${reached ? "reached" : ""}${isCurrent ? " current" : ""}`}>
                <span className={`game-seal game-tier-${level.tier}`} aria-hidden="true">
                  <Icon name={hasGameCrown(level.tier) ? "crown" : "trophy"} size={15} />
                </span>
                <span className="game-level-name">
                  <strong>Nível {level.level} · {level.name}</strong>
                  <small>{GAME_TIER_LABEL[level.tier]}{isCurrent ? " · você está aqui" : ""}</small>
                </span>
                <span className="game-level-points">{level.points} pontos</span>
                {reached && <Icon name="check" size={17} className="game-level-check" />}
              </li>
            );
          })}
        </ol>
      </section>
      )}

      {tab === "progresso" && (
        <div className="game-tab-panel" role="tabpanel" id="game-panel-progresso" aria-labelledby="game-tab-progresso">
      <header className="card game-hero">
        <GameSeal points={summary?.total_points ?? 0} big />
        <div className="game-hero-text">
          <p className="game-hero-kicker"><Icon name="game" size={16} /> Movah Game</p>
          <h2>Nível {progress.current.level} · {progress.current.name}</h2>
          <p className="muted">
            Faixa {GAME_TIER_LABEL[progress.current.tier]} · {summary?.total_points ?? 0} XP · {summary?.missions_done ?? 0}{" "}
            {(summary?.missions_done ?? 0) === 1 ? "missão feita" : "missões feitas"}
            {(summary?.today_done ?? 0) > 0 && <> · hoje: +{summary?.today_points} XP</>}
          </p>
          {progress.next ? (
            <>
              <div
                className="game-progress"
                role="progressbar"
                aria-valuemin={progress.current.points}
                aria-valuemax={progress.next.points}
                aria-valuenow={summary?.total_points ?? 0}
                aria-label={`Progresso pro nível ${progress.next.level}`}
              >
                <span style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
              </div>
              <p className="muted small">
                Faltam {progress.missing} pontos pro Nível {progress.next.level} · {progress.next.name}
              </p>
            </>
          ) : (
            <p className="muted small">Você chegou no topo da escada. Lenda!</p>
          )}
        </div>
      </header>

        <section className="card game-section" aria-label="Suas missões feitas">
          <h3>Suas missões feitas</h3>
          {history.length === 0 ? (
            <p className="muted">Nenhuma missão feita ainda. Aceita a primeira na aba Missões e ela aparece aqui.</p>
          ) : (
          <ul className="game-history">
            {history.map((completion) => (
              <li key={completion.id}>
                {completion.proof_photo_path && proofStillVisible(completion) ? (
                  <GameProofPhoto path={completion.proof_photo_path} className="game-history-photo" />
                ) : (
                  <span className="game-mission-icon" aria-hidden="true"><Icon name="checkCircle" size={20} /></span>
                )}
                <span className="game-history-text">
                  <strong>{completion.mission_title}</strong>
                  <small>
                    +{completion.points_awarded} pontos
                    {completion.completed_at ? ` · ${timeAgo(completion.completed_at)}` : ""}
                    {proofStillVisible(completion)
                      ? completion.visibility === "public" ? " · visível no perfil e feed" : " · só você vê"
                      : " · prova já saiu (30 dias), pontos ficam"}
                  </small>
                  {completion.proof_text && proofStillVisible(completion) && <em>“{completion.proof_text}”</em>}
                </span>
                {proofStillVisible(completion) && (
                  <button
                    type="button"
                    className="btn secondary small"
                    disabled={busyId === completion.id}
                    onClick={() => void toggleVisibility(completion)}
                  >
                    {completion.visibility === "public" ? "Voltar a privado" : "Mostrar"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          )}
        </section>
        </div>
      )}

      {proofFor && (
        <GameProofModal
          me={me}
          mission={proofFor.mission}
          completion={proofFor.completion}
          onClose={() => setProofFor(null)}
          onError={onError}
          onDone={async (message) => {
            const previousPoints = summary?.total_points ?? 0;
            setProofFor(null);
            const leveledUp = await refreshAfterChange(previousPoints).catch(() => false);
            if (!leveledUp) onNotice(message);
          }}
        />
      )}
    </section>
  );
}

function GameProofModal({
  me,
  mission,
  completion,
  onClose,
  onError,
  onDone,
}: {
  me: Profile;
  mission: GameMission;
  completion: GameCompletion;
  onClose: () => void;
  onError: (message: string) => void;
  onDone: (message: string) => Promise<void>;
}) {
  const editing = completion.status === "completed";
  const [text, setText] = useState(completion.proof_text ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [visibility, setVisibility] = useState<"private" | "public">(completion.visibility);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");
  const hasPhoto = Boolean(files.length || (completion.proof_photo_path && !removePhoto));

  async function submit() {
    if (busy) return;
    if (!text.trim() && !hasPhoto) {
      setLocalError("Conta como foi ou manda uma foto pra provar a missão.");
      return;
    }
    setBusy(true);
    setLocalError("");
    const supabase = getSupabase();
    let uploadedPath: string | null = null;
    try {
      let photoPath = removePhoto ? null : completion.proof_photo_path;
      if (files[0]) {
        // Foto comprimida no aparelho + miniatura leve, mesmo
        // caminho de mídia do resto da Movah.
        const result = await optimizeMediaForUpload(files[0], { maxDimension: 1280, quality: 0.82 });
        uploadedPath = `${me.id}/${completion.id}/${Date.now()}-${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("game-media", uploadedPath, result.file);
        if (uploadError) throw uploadError;
        photoPath = uploadedPath;
      }
      const { error } = await supabase
        .from("game_completions")
        .update({
          status: "completed",
          proof_text: text.trim() || null,
          proof_photo_path: photoPath,
          visibility,
        })
        .eq("id", completion.id);
      if (error) throw error;
      // Foto trocada/removida: a antiga sai do Storage.
      if (completion.proof_photo_path && completion.proof_photo_path !== photoPath) {
        await supabase.storage.from("game-media")
          .remove(withVariantPaths([completion.proof_photo_path]))
          .catch(() => undefined);
      }
      await onDone(editing
        ? "Prova atualizada."
        : `Missão feita! +${mission.points} pontos pra você.`);
    } catch {
      if (uploadedPath) {
        await supabase.storage.from("game-media")
          .remove(withVariantPaths([uploadedPath]))
          .catch(() => undefined);
      }
      setLocalError("Não deu pra salvar a prova agora. Confira a conexão e tenta de novo.");
      onError("Não deu pra salvar a prova agora. Tenta de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={editing ? "Editar prova" : "Provar que fez"} onClose={onClose}>
      <div className="form game-proof-form">
        <p className="muted">
          <strong>{mission.title}</strong> · +{mission.points} pontos.
          Prova com foto, texto ou os dois — do seu jeito.
        </p>
        {completion.proof_photo_path && !removePhoto && !files.length && (
          <div className="game-proof-current">
            <GameProofPhoto path={completion.proof_photo_path} className="game-proof-current-photo" />
            <button type="button" className="btn secondary small" onClick={() => setRemovePhoto(true)}>
              Tirar esta foto
            </button>
          </div>
        )}
        <MediaPicker
          label={completion.proof_photo_path && !removePhoto ? "Trocar a foto da prova" : "Foto da prova (opcional)"}
          files={files}
          onChange={(next) => { setFiles(next); if (next.length) setRemovePhoto(false); }}
          allowPhoto
          allowVideo={false}
          maxSizeMb={25}
          onError={setLocalError}
        />
        <label>
          Como foi? (opcional se mandar foto)
          <textarea
            rows={3}
            maxLength={500}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Ex.: caminhei no parque depois do almoço"
          />
        </label>
        <fieldset className="game-visibility">
          <legend>Quem pode ver esta prova?</legend>
          <label>
            <input
              type="radio"
              name="game-visibility"
              checked={visibility === "private"}
              onChange={() => setVisibility("private")}
            />
            <span><strong>Só eu</strong> — privada, ninguém mais vê (nem a administração).</span>
          </label>
          <label>
            <input
              type="radio"
              name="game-visibility"
              checked={visibility === "public"}
              onChange={() => setVisibility("public")}
            />
            <span><strong>Mostrar</strong> — aparece no meu perfil e no feed de quem me segue.</span>
          </label>
          <p className="muted small">Foto e texto somem depois de 30 dias pra gastar pouco banco. Os pontos ficam pra sempre.</p>
        </fieldset>
        {localError && <div className="error" role="alert">{localError}</div>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="button" className="btn" disabled={busy} onClick={() => void submit()}>
            {busy ? "Salvando…" : editing ? "Salvar prova" : `Fiz! Ganhar +${mission.points} pontos`}
          </button>
          <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>
            Voltar
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ----------------------------------------------------------------
// Feed: provas públicas recentes de quem a pessoa segue.
// Só aparece se houver prova escolhida pra mostrar.
// ----------------------------------------------------------------

interface FriendProof {
  id: string;
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  avatar_url?: string | null;
  mission_title: string;
  points_awarded: number;
  proof_text: string | null;
  proof_photo_path: string | null;
  completed_at: string;
}

export function GameFeedProofs({
  onOpenProfile,
  onOpenGame,
}: {
  onOpenProfile: (profileId: string) => void;
  onOpenGame: () => void;
}) {
  const [proofs, setProofs] = useState<FriendProof[]>([]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error } = await getSupabase().rpc("game_friends_proofs", { max_rows: 12 });
      if (error || !Array.isArray(data) || cancelled) return;
      const rows = data as FriendProof[];
      const avatarUrls = await signedUrls("avatars", rows.map((row) => row.avatar_path));
      if (cancelled) return;
      setProofs(rows.map((row) => ({
        ...row,
        avatar_url: row.avatar_path ? avatarUrls.get(row.avatar_path) ?? null : null,
      })));
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  if (!proofs.length) return null;
  return (
    <section className="card game-feed" aria-label="Missões dos amigos no Movah Game">
      <div className="game-feed-head">
        <h3><Icon name="game" size={19} /> Missões dos amigos</h3>
        <button type="button" className="btn secondary small" onClick={onOpenGame}>
          Abrir o Movah Game
        </button>
      </div>
      <div className="game-feed-rail">
        {proofs.map((proof) => (
          <article key={proof.id} className="game-feed-card">
            {proof.proof_photo_path && (
              <GameProofPhoto path={proof.proof_photo_path} className="game-feed-photo" />
            )}
            <div className="game-feed-person">
              <Avatar
                profile={{
                  id: proof.user_id,
                  username: proof.username,
                  display_name: proof.display_name,
                  avatar_path: proof.avatar_path,
                  avatar_url: proof.avatar_url,
                } as Profile}
                size={34}
              />
              <button type="button" onClick={() => onOpenProfile(proof.user_id)}>
                <strong>{proof.display_name}</strong>
                <span>@{proof.username} · {timeAgo(proof.completed_at)}</span>
              </button>
            </div>
            <p><strong>{proof.mission_title}</strong> · +{proof.points_awarded} pontos</p>
            {proof.proof_text && <p className="muted">“{proof.proof_text}”</p>}
          </article>
        ))}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------
// Perfil: provas que a pessoa escolheu mostrar (as próprias
// incluem as privadas, marcadas "só você vê"). Sem prova
// visível, a seção nem aparece.
// ----------------------------------------------------------------

export function GameProfileProofs({ profileId, isMine }: { profileId: string; isMine: boolean }) {
  const [proofs, setProofs] = useState<GameCompletion[]>([]);
  const reload = useCallback(async () => {
    const { data, error } = await getSupabase()
      .from("game_completions")
      .select("*")
      .eq("user_id", profileId)
      .eq("status", "completed")
      .order("completed_at", { ascending: false })
      .limit(12);
    if (error || !Array.isArray(data)) return;
    setProofs((data as GameCompletion[]).filter(proofStillVisible));
  }, [profileId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload().catch(() => undefined);
    const onChanged = () => { void reload().catch(() => undefined); };
    window.addEventListener("movah-game-changed", onChanged);
    return () => window.removeEventListener("movah-game-changed", onChanged);
  }, [reload]);
  if (!proofs.length) return null;
  return (
    <section className="game-profile-proofs" aria-label="Missões do Movah Game">
      <h3><Icon name="game" size={18} /> Movah Game</h3>
      <div className="game-profile-rail">
        {proofs.map((proof) => (
          <article key={proof.id} className="game-profile-card">
            {proof.proof_photo_path && (
              <GameProofPhoto path={proof.proof_photo_path} className="game-feed-photo" />
            )}
            <p><strong>{proof.mission_title}</strong> · +{proof.points_awarded} pontos</p>
            {proof.proof_text && <p className="muted">“{proof.proof_text}”</p>}
            <small className="muted">
              {proof.completed_at ? timeAgo(proof.completed_at) : ""}
              {isMine && proof.visibility === "private" ? " · só você vê" : ""}
            </small>
          </article>
        ))}
      </div>
    </section>
  );
}

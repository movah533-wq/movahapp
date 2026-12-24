"use client";

/**
 * Selo de treino do dia: um toque marca "treinei hoje" (e outro
 * desmarca, ainda hoje). A sequência de dias seguidos e a semana
 * vêm das marcações reais no banco. É só isso: nenhum dado de
 * saúde entra aqui. Quem treinou hoje ganha uma chamazinha junto
 * do avatar (canto inferior esquerdo, pra não brigar com a
 * bolinha verde de online nem com o selo de música, que ficam do
 * lado direito). Perfil privado só mostra pra seguidor aceito e
 * bloqueado nunca vê — quem garante é o banco.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "@/components/icons";
import { getSupabase } from "@/lib/supabase";

export interface WorkoutSummary {
  trained_today: boolean;
  streak: number;
  last_7_days: string[];
}

/** O dia de hoje no fuso de São Paulo, igual ao banco. */
export function movahToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDays(date: string, amount: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + amount));
  return value.toISOString().slice(0, 10);
}

const WEEKDAY_LABELS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function weekdayLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return WEEKDAY_LABELS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}

export function streakLabel(streak: number): string {
  return streak === 1 ? "1 dia" : `${streak} dias seguidos`;
}

async function loadSummary(userId: string): Promise<WorkoutSummary | null> {
  const { data, error } = await getSupabase().rpc("workout_summary", { target_id: userId });
  if (error || !data) return null;
  const summary = data as WorkoutSummary;
  return {
    trained_today: Boolean(summary.trained_today),
    streak: Number(summary.streak) || 0,
    last_7_days: Array.isArray(summary.last_7_days) ? summary.last_7_days : [],
  };
}

// ----------------------------------------------------------------
// Selos de hoje pros avatares (uma chamada pra tela toda).
// ----------------------------------------------------------------

const WorkoutBadgeContext = createContext<ReadonlyMap<string, number>>(new Map());

/** Sequência de quem treinou hoje; null se não treinou (ou não pode ver). */
export function useWorkoutBadge(userId?: string | null): number | null {
  const badges = useContext(WorkoutBadgeContext);
  if (!userId) return null;
  return badges.get(userId) ?? null;
}

export function WorkoutBadgeProvider({ meId, children }: { meId: string; children: ReactNode }) {
  const [badges, setBadges] = useState<ReadonlyMap<string, number>>(new Map());
  const reloadTimer = useRef<number | null>(null);

  const reload = useCallback(async () => {
    try {
      const { data, error } = await getSupabase().rpc("workout_badges");
      if (error || !Array.isArray(data)) return;
      setBadges(new Map(
        (data as Array<{ user_id: string; streak: number }>).map((row) => [row.user_id, Number(row.streak) || 1]),
      ));
    } catch {
      // Selo é enfeite vivo: falhar aqui nunca quebra o app.
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    const supabase = getSupabase();
    const channel = supabase
      .channel(`movah-workout-${meId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "workout_checkins" },
        () => {
          // Junta rajadas (várias marcações) numa leitura só.
          if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
          reloadTimer.current = window.setTimeout(() => { void reload(); }, 600);
        },
      )
      .subscribe();
    // Eu marquei/desmarquei: meu selo muda na hora, sem esperar a volta.
    const onMine = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; trainedToday: boolean; streak: number }>).detail;
      if (!detail || detail.userId !== meId) return;
      setBadges((current) => {
        const next = new Map(current);
        if (detail.trainedToday) next.set(meId, Math.max(1, detail.streak));
        else next.delete(meId);
        return next;
      });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    window.addEventListener("movah-workout-changed", onMine);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
      window.removeEventListener("movah-workout-changed", onMine);
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [meId, reload]);

  return <WorkoutBadgeContext.Provider value={badges}>{children}</WorkoutBadgeContext.Provider>;
}

// ----------------------------------------------------------------
// Semana (últimos 7 dias) e cartão de marcar.
// ----------------------------------------------------------------

function WorkoutWeek({ summary }: { summary: WorkoutSummary }) {
  const today = movahToday();
  const done = new Set(summary.last_7_days);
  const days = Array.from({ length: 7 }, (_, index) => addDays(today, index - 6));
  return (
    <span className="workout-week" aria-label={`Últimos 7 dias: ${done.size} com treino marcado`}>
      {days.map((date) => (
        <span
          key={date}
          className={`workout-day${done.has(date) ? " done" : ""}${date === today ? " today" : ""}`}
          title={`${weekdayLabel(date)}${date === today ? " (hoje)" : ""}${done.has(date) ? ": treinou" : ""}`}
        >
          <small>{date === today ? "hoje" : weekdayLabel(date)}</small>
          {done.has(date) ? <Icon name="flame" size={15} /> : <span className="workout-day-dot" aria-hidden="true" />}
        </span>
      ))}
    </span>
  );
}

function useWorkoutSummary(userId: string) {
  const [summary, setSummary] = useState<WorkoutSummary | null>(null);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    const fresh = await loadSummary(userId).catch(() => null);
    setSummary(fresh);
    setLoaded(true);
    return fresh;
  }, [userId]);
  useEffect(() => {
    let cancelled = false;
    void loadSummary(userId)
      .catch(() => null)
      .then((fresh) => {
        if (cancelled) return;
        setSummary(fresh);
        setLoaded(true);
      });
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string }>).detail;
      if (detail?.userId === userId) void reload();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    window.addEventListener("movah-workout-changed", onChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener("movah-workout-changed", onChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reload, userId]);
  return { summary, loaded, reload, setSummary };
}

/**
 * Cartão do próprio treino: marcar/desmarcar hoje com um toque.
 * Vai no início (feed) e no próprio perfil.
 */
export function WorkoutTodayCard({
  meId,
  onNotice,
  onError,
}: {
  meId: string;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const { summary, loaded, reload } = useWorkoutSummary(meId);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (busy || !summary) return;
    setBusy(true);
    const today = movahToday();
    try {
      const supabase = getSupabase();
      if (summary.trained_today) {
        const { error } = await supabase
          .from("workout_checkins")
          .delete()
          .eq("user_id", meId)
          .eq("checkin_date", today);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("workout_checkins")
          .insert({ user_id: meId, checkin_date: today });
        // Já estava marcado (outra tela/aparelho): vale como marcado.
        if (error && error.code !== "23505") throw error;
      }
      const fresh = await reload();
      window.dispatchEvent(new CustomEvent("movah-workout-changed", {
        detail: {
          userId: meId,
          trainedToday: Boolean(fresh?.trained_today),
          streak: fresh?.streak ?? 0,
        },
      }));
      onNotice(fresh?.trained_today
        ? (fresh.streak > 1 ? `Treino de hoje marcado. ${streakLabel(fresh.streak)}!` : "Treino de hoje marcado.")
        : "Treino de hoje desmarcado.");
    } catch {
      onError("Não deu pra salvar agora. Tenta de novo.");
      void reload();
    } finally {
      setBusy(false);
    }
  }

  if (!loaded || !summary) return null;
  const trained = summary.trained_today;
  return (
    <section className={`card workout-card${trained ? " trained" : ""}`} aria-label="Treino de hoje">
      <div className="workout-card-main">
        <span className="workout-card-flame" aria-hidden="true">
          <Icon name="flame" size={24} />
        </span>
        <div className="workout-card-text">
          <strong>{trained ? "Treino de hoje marcado" : "Treino de hoje"}</strong>
          <span>
            {trained
              ? (summary.streak > 1 ? streakLabel(summary.streak) : "Primeiro dia da sequência")
              : summary.streak > 0
                ? `${streakLabel(summary.streak)} — marca o de hoje pra continuar`
                : "Treinou hoje? Marca aqui."}
          </span>
        </div>
        <button
          type="button"
          className={trained ? "btn secondary workout-toggle" : "btn workout-toggle"}
          onClick={() => void toggle()}
          disabled={busy}
          aria-pressed={trained}
        >
          {busy ? "Aguarde…" : trained ? <><Icon name="check" size={17} />Desmarcar</> : <><Icon name="flame" size={17} />Treinei hoje</>}
        </button>
      </div>
      <WorkoutWeek summary={summary} />
    </section>
  );
}

/**
 * Resumo no perfil de outra pessoa: selo, sequência e semana.
 * Só aparece se houver algo pra mostrar e quem olha puder ver
 * (privado sem aceite e bloqueado nem recebem os dados).
 */
export function WorkoutProfileSummary({ profileId }: { profileId: string }) {
  const { summary, loaded } = useWorkoutSummary(profileId);
  if (!loaded || !summary) return null;
  if (!summary.trained_today && summary.streak === 0 && summary.last_7_days.length === 0) return null;
  return (
    <section className="workout-profile" aria-label="Treino">
      <div className="workout-profile-head">
        <span className="workout-card-flame small" aria-hidden="true">
          <Icon name="flame" size={18} />
        </span>
        <strong>
          {summary.trained_today ? "Treinou hoje" : "Treino"}
          {summary.streak > 0 && <> · {streakLabel(summary.streak)}</>}
        </strong>
        <span className="workout-profile-week-count">
          {summary.last_7_days.length} de 7 dias
        </span>
      </div>
      <WorkoutWeek summary={summary} />
    </section>
  );
}

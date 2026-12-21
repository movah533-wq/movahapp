"use client";

import { Icon, type IconName } from "@/components/icons";
import { Empty, Loading, MovahLoader } from "@/components/ui";
import { loadEvolution } from "@/lib/data";
import { friendlyErrorMessage } from "@/lib/auth";
import {
  acceptHealthConsent,
  ageFromBirthYear,
  addVacuumSession,
  addWaterLog,
  calculateBmi,
  deleteMyHealthData,
  deleteVacuumSession,
  deleteWaterLog,
  estimateCalories,
  formatDuration,
  formatMl,
  implausibleBodyMessage,
  loadHealthConsent,
  loadHealthProfile,
  loadVacuumSessions,
  loadWaterLogsSince,
  localDayKey,
  revokeHealthConsent,
  saveHealthProfile,
  startOfLocalDay,
  suggestedWaterGoalMl,
  type ActivityLevel,
  type CalorieGoal,
  type HealthConsentStatus,
  type HealthProfile,
  type SexForFormula,
  type VacuumSession,
  type WaterLog,
} from "@/lib/health";
import { formatDate, getSupabase } from "@/lib/supabase";
import type { EvolutionEntry, Profile } from "@/lib/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Área Saúde pra leigos: ferramentas separadas em cards grandes, cada
 * uma com sua tela simples, passo a passo e linguagem comum.
 * Privacidade intacta: consentimento específico revogável, dados em
 * tabelas privadas só do dono, admin não lê, sem diagnóstico,
 * prescrição ou promessa de resultado.
 */

type Tool = "home" | "water" | "bmi" | "vacuum" | "calories" | "privacy";

interface HealthViewProps {
  me: Profile;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onOpenEvolution: () => void;
  onOpenPrograms: () => void;
  onOpenShop: () => void;
  backBar?: import("react").ReactNode;
}

function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

const CUP_ML = 250;

function cupsOf(ml: number): number {
  return Math.round((ml / CUP_ML) * 10) / 10;
}

function cupsLabel(ml: number): string {
  const cups = cupsOf(ml);
  const text = cups.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return `${text} ${cups === 1 ? "copo" : "copos"}`;
}

export default function HealthView({ me, onNotice, onError, onOpenEvolution, onOpenPrograms, onOpenShop, backBar }: HealthViewProps) {
  const [consent, setConsent] = useState<HealthConsentStatus | null>(null);
  const [profile, setProfile] = useState<HealthProfile | null>(null);
  const [waterLogs, setWaterLogs] = useState<WaterLog[]>([]);
  const [vacuumSessions, setVacuumSessions] = useState<VacuumSession[]>([]);
  const [evolution, setEvolution] = useState<EvolutionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [tool, setTool] = useState<Tool>("home");
  const [vacuumActive, setVacuumActive] = useState(false);

  const loadAll = useCallback(async () => {
    const status = await loadHealthConsent(me.id);
    setConsent(status);
    if (status.state !== "active") {
      setLoading(false);
      return;
    }
    const since = startOfLocalDay(new Date());
    since.setDate(since.getDate() - 6);
    const [healthProfile, water, vacuum, evolutionRows] = await Promise.all([
      loadHealthProfile(me.id),
      loadWaterLogsSince(me.id, since),
      loadVacuumSessions(me.id),
      loadEvolution(me.id),
    ]);
    setProfile(healthProfile);
    setWaterLogs(water);
    setVacuumSessions(vacuum);
    setEvolution(evolutionRows);
    setLoading(false);
  }, [me.id]);

  // Busca de dados no Supabase ao montar; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadAll().catch((err) => { onError(errorMessage(err)); setLoading(false); }); }, [loadAll, onError]);

  const latestWeight = useMemo(() => {
    const withWeight = evolution.filter((entry) => entry.weight_kg);
    return withWeight.length ? withWeight[withWeight.length - 1] : null;
  }, [evolution]);

  if (loading || consent === null) {
    return (
      <div className="list">
        {backBar}
        <Loading inline text="Carregando sua área Saúde..." />
      </div>
    );
  }

  if (consent.state === "unavailable") {
    return (
      <div className="list">
        {backBar}
        <Empty title="Saúde indisponível no momento">
          <p>As ferramentas de saúde ainda não abriram. Nada foi guardado. Tente de novo daqui a pouco.</p>
        </Empty>
      </div>
    );
  }

  if (consent.state !== "active") {
    return (
      <>
        {backBar}
        <ConsentScreen
        revokedAt={consent.state === "revoked" ? consent.consent.revoked_at : null}
        onAccepted={() => { setLoading(true); void loadAll(); }}
          onNotice={onNotice}
          onError={onError}
        />
      </>
    );
  }

  const goal = profile?.water_goal_ml ?? 2000;
  const todayKey = localDayKey(new Date());
  const todayTotal = waterLogs
    .filter((log) => localDayKey(new Date(log.logged_at)) === todayKey)
    .reduce((sum, log) => sum + log.amount_ml, 0);
  const bmi = latestWeight?.weight_kg && profile?.height_cm
    ? calculateBmi(latestWeight.weight_kg, profile.height_cm)
    : null;

  const back = () => {
    if (tool === "vacuum" && vacuumActive
      && !window.confirm("Você está no meio do vácuo. Sair agora descarta essa sessão, sem guardar. Sair mesmo assim?")) {
      return;
    }
    setVacuumActive(false);
    setTool("home");
  };

  if (tool === "water") {
    return (
      <ToolShell title="Água do dia" phrase="Toque num copo cada vez que beber água." onBack={back}>
        <WaterTool
          me={me} profile={profile} logs={waterLogs}
          latestWeightKg={latestWeight?.weight_kg ?? null}
          onLogsChanged={setWaterLogs} onProfileSaved={setProfile}
          onNotice={onNotice} onError={onError}
        />
      </ToolShell>
    );
  }

  if (tool === "bmi") {
    return (
      <ToolShell title="Meu peso e IMC" phrase="Um número simples pra acompanhar seu peso." onBack={back}>
        <BmiTool
          me={me} profile={profile} evolution={evolution} latestWeight={latestWeight}
          onProfileSaved={setProfile} onOpenEvolution={onOpenEvolution}
          onNotice={onNotice} onError={onError}
        />
      </ToolShell>
    );
  }

  if (tool === "vacuum") {
    return (
      <ToolShell title="Vácuo abdominal" phrase="Exercício pra fortalecer a barriga, com cronômetro." onBack={back}>
        <VacuumTool
          me={me} sessions={vacuumSessions} onSessionsChanged={setVacuumSessions}
          onActiveChange={setVacuumActive}
          onNotice={onNotice} onError={onError}
        />
      </ToolShell>
    );
  }

  if (tool === "calories") {
    return (
      <ToolShell title="Calorias do dia" phrase="Quanto comer por dia pro seu objetivo, mais ou menos." onBack={back}>
        <CaloriesTool
          me={me} profile={profile} latestWeightKg={latestWeight?.weight_kg ?? null}
          onProfileSaved={setProfile} onOpenPrograms={onOpenPrograms} onOpenShop={onOpenShop}
          onError={onError}
        />
      </ToolShell>
    );
  }

  if (tool === "privacy") {
    return (
      <ToolShell title="Meus dados de saúde" phrase="Você manda: dá pra apagar ou parar de guardar quando quiser." onBack={back}>
        <section className="card panel">
          <p className="muted">
            Você aceitou guardar seus dados de saúde em {formatDate(consent.consent.accepted_at)}.
            Só você vê essas informações — nem quem administra a Movah consegue ler.
            Ao exportar seus dados em Configurações, a Saúde vai junto.
          </p>
          <HealthPrivacyControls
            meId={me.id}
            evolutionCount={evolution.length}
            onOpenEvolution={onOpenEvolution}
            onNotice={onNotice}
            onError={onError}
            onChanged={() => { setTool("home"); setLoading(true); void loadAll(); }}
          />
        </section>
      </ToolShell>
    );
  }

  const tools: Array<{
    id: Tool; icon: IconName; title: string; phrase: string; status: string;
  }> = [
    {
      id: "water", icon: "droplet", title: "Água do dia",
      phrase: "Quantos copos você já tomou hoje",
      status: todayTotal >= goal
        ? "Meta de hoje batida. Parabéns!"
        : `${cupsLabel(todayTotal)} de ${cupsLabel(goal)} hoje`,
    },
    {
      id: "bmi", icon: "chart", title: "Meu peso e IMC",
      phrase: "Veja se seu peso está numa faixa saudável",
      status: bmi
        ? `Seu IMC é ${bmi.bmi.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}`
        : "Toque pra descobrir o seu",
    },
    {
      id: "vacuum", icon: "timer", title: "Vácuo abdominal",
      phrase: "Exercício pra fortalecer a barriga, com cronômetro",
      status: vacuumSessions.length
        ? `Última vez: ${formatDate(vacuumSessions[0].performed_at)}`
        : "Nunca fez? A gente te ensina",
    },
    {
      id: "calories", icon: "flame", title: "Calorias do dia",
      phrase: "Quanto comer pro seu objetivo, mais ou menos",
      status: "Responda 3 perguntinhas rápidas",
    },
  ];

  return (
    <div className="list">
      {backBar}
      <section className="card panel">
        <h1><Icon name="activity" size={24} /> Saúde</h1>
        <p className="muted">
          Ferramentas simples pra cuidar de você no dia a dia. Toque numa delas pra começar.
          Tudo aqui é <strong>só seu</strong> — ninguém mais vê.
        </p>
      </section>

      <div className="health-tools">
        {tools.map((item) => (
          <button key={item.id} type="button" className="health-tool-card" onClick={() => setTool(item.id)}>
            <span className="health-tool-icon"><Icon name={item.icon} size={30} /></span>
            <span className="health-tool-text">
              <strong>{item.title}</strong>
              <span>{item.phrase}</span>
              <span className="health-tool-status">{item.status}</span>
            </span>
            <Icon name="chevronRight" size={24} />
          </button>
        ))}
      </div>

      <button type="button" className="health-privacy-link" onClick={() => setTool("privacy")}>
        <Icon name="lock" size={18} />
        <span>Meus dados de saúde — quem vê, como apagar</span>
        <Icon name="chevronRight" size={18} />
      </button>
    </div>
  );
}

function ToolShell({
  title, phrase, onBack, children,
}: {
  title: string;
  phrase: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="list">
      <button type="button" className="health-back" onClick={onBack}>
        <Icon name="back" size={20} /> Voltar pra Saúde
      </button>
      <section className="card panel">
        <h1>{title}</h1>
        <p className="muted">{phrase}</p>
      </section>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Consentimento em linguagem simples                                  */
/* ------------------------------------------------------------------ */

function ConsentScreen({
  revokedAt, onAccepted, onNotice, onError,
}: {
  revokedAt: string | null;
  onAccepted: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);

  async function accept() {
    if (!understood) {
      onError("Marque a caixinha pra confirmar que entendeu.");
      return;
    }
    setBusy(true);
    try {
      await acceptHealthConsent();
      onNotice("Pronto! Sua área Saúde está aberta — tudo privado, só seu.");
      onAccepted();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const points: Array<{ icon: IconName; title: string; text: string }> = [
    {
      icon: "droplet", title: "O que fica guardado",
      text: "Só o que você usar nas ferramentas: os copos de água, sua altura, seu ano de nascimento, as sessões de vácuo e seu objetivo. O peso que você digita nas contas de IMC e calorias não fica guardado aqui — peso guardado é só o que você registra na sua evolução.",
    },
    {
      icon: "eyeOff", title: "Quem vê: só você",
      text: "Não aparece no seu perfil e nem quem administra a Movah consegue ler. Também não usamos isso pra propaganda.",
    },
    {
      icon: "trash", title: "Você pode apagar quando quiser",
      text: "Dá pra apagar tudo sem excluir sua conta, e parar de guardar a qualquer momento. Se excluir a conta, a Saúde apaga junto.",
    },
    {
      icon: "heart", title: "É uma ajuda, não um médico",
      text: "Os números são contas aproximadas pra você se acompanhar. Eles não dizem se você está doente nem substituem um profissional de saúde.",
    },
  ];

  return (
    <div className="list">
      <section className="card panel">
        <h1><Icon name="activity" size={24} /> Saúde</h1>
        <p>
          Aqui tem ferramentas simples pra cuidar de você: <strong>água do dia</strong>,{" "}
          <strong>peso e IMC</strong>, <strong>vácuo abdominal</strong> e{" "}
          <strong>calorias do dia</strong>.
        </p>
        <p className="muted">
          Como são informações da sua saúde, a lei pede uma permissão sua, separada,
          antes de guardar qualquer coisa. É rapidinho:
        </p>
        {revokedAt && (
          <p className="notice">
            Você parou de guardar dados de saúde em {formatDate(revokedAt)}.
            Pra voltar a usar as ferramentas, é só aceitar de novo aqui embaixo.
          </p>
        )}
      </section>

      <div className="health-tools">
        {points.map((point) => (
          <div className="health-tool-card static" key={point.title}>
            <span className="health-tool-icon"><Icon name={point.icon} size={28} /></span>
            <span className="health-tool-text">
              <strong>{point.title}</strong>
              <span>{point.text}</span>
            </span>
          </div>
        ))}
      </div>

      <section className="card panel">
        <label className="checkbox">
          <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
          <span>Entendi e deixo a Movah guardar minhas informações de saúde só pra essas ferramentas, visíveis só pra mim. Sei que posso apagar e parar quando quiser.</span>
        </label>
        <button type="button" className="btn health-big-btn" disabled={busy || !understood} onClick={() => void accept()}>
          <Icon name="checkCircle" size={20} />{busy ? "Abrindo..." : "Aceito, quero usar"}
        </button>
        <p className="muted small">
          Se não aceitar, nada de saúde é guardado — e o resto da Movah continua normal.
        </p>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Água do dia: copos tocáveis                                         */
/* ------------------------------------------------------------------ */

function WaterTool({
  me, profile, logs, latestWeightKg, onLogsChanged, onProfileSaved, onNotice, onError,
}: {
  me: Profile;
  profile: HealthProfile | null;
  logs: WaterLog[];
  latestWeightKg: number | null;
  onLogsChanged: (logs: WaterLog[]) => void;
  onProfileSaved: (p: HealthProfile) => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState("");
  const goal = profile?.water_goal_ml ?? 2000;
  const goalCups = Math.max(1, Math.round(goal / CUP_ML));
  const todayKey = localDayKey(new Date());
  const todayLogs = logs.filter((log) => localDayKey(new Date(log.logged_at)) === todayKey);
  const todayTotal = todayLogs.reduce((sum, log) => sum + log.amount_ml, 0);
  const filledCups = Math.min(goalCups, Math.floor(todayTotal / CUP_ML));
  const percent = Math.min(100, Math.round((todayTotal / goal) * 100));
  const suggestion = latestWeightKg ? suggestedWaterGoalMl(latestWeightKg) : null;

  const last7 = useMemo(() => {
    const days: Array<{ key: string; label: string; total: number }> = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const day = new Date();
      day.setDate(day.getDate() - offset);
      const key = localDayKey(day);
      days.push({
        key,
        label: offset === 0 ? "Hoje" : day.toLocaleDateString("pt-BR", { weekday: "long" }).replace("-feira", ""),
        total: logs
          .filter((log) => localDayKey(new Date(log.logged_at)) === key)
          .reduce((sum, log) => sum + log.amount_ml, 0),
      });
    }
    return days;
  }, [logs]);

  async function add(amountMl: number, what: string) {
    if (!amountMl || amountMl < 10 || amountMl > 5000) {
      onError("Esse valor não parece certo. Tente entre um golinho e 5 litros.");
      return;
    }
    setBusy(true);
    try {
      const log = await addWaterLog(me.id, amountMl);
      onLogsChanged([...logs, log]);
      setCustom("");
      const total = todayTotal + amountMl;
      onNotice(total >= goal
        ? `${what} registrado. Meta de hoje batida, parabéns!`
        : `${what} registrado. Faltam ${cupsLabel(goal - total)} pra meta de hoje.`);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function undoLast() {
    const last = todayLogs[todayLogs.length - 1];
    if (!last) return;
    setBusy(true);
    try {
      await deleteWaterLog(last.id);
      onLogsChanged(logs.filter((log) => log.id !== last.id));
      onNotice("Pronto, desfiz o último registro.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveGoal(newGoalMl: number, message: string) {
    const clamped = Math.max(500, Math.min(8000, newGoalMl));
    setBusy(true);
    try {
      const saved = await saveHealthProfile(me.id, { water_goal_ml: clamped });
      onProfileSaved(saved);
      onNotice(message);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="card panel health-center">
        <div className="health-big-number" aria-live="polite">
          {cupsLabel(todayTotal)} <span className="muted">de {cupsLabel(goal)}</span>
        </div>
        <p className="muted">
          Isso é {formatMl(todayTotal)} de {formatMl(goal)} por dia. Um copo aqui vale 250 ml,
          mais ou menos um copo de requeijão cheio.
        </p>
        <div className="health-cups" aria-label={`Você já tomou ${filledCups} de ${goalCups} copos hoje`}>
          {Array.from({ length: goalCups }, (_, index) => (
            <span key={index} className={`health-cup${index < filledCups ? " filled" : ""}`}>
              <Icon name="droplet" size={26} />
            </span>
          ))}
        </div>
        <div className="health-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Quanto da meta de água você já tomou hoje">
          <div className="health-progress-fill" style={{ width: `${percent}%` }} />
        </div>
        {todayTotal >= goal
          ? <p className="success">Meta de hoje batida! Continue bebendo quando der sede, sem exagero.</p>
          : <p className="muted">Faltam {cupsLabel(goal - todayTotal)}. Que tal um copo agora?</p>}
      </section>

      <section className="card panel">
        <h2>Bebi água</h2>
        <p className="muted">Toque no tamanho que você tomou:</p>
        <div className="health-choice-grid">
          <button type="button" className="health-choice" disabled={busy} onClick={() => void add(200, "Copo pequeno")}>
            <Icon name="droplet" size={26} />
            <strong>Copo pequeno</strong>
            <span>200 ml</span>
          </button>
          <button type="button" className="health-choice" disabled={busy} onClick={() => void add(250, "Copo")}>
            <Icon name="droplet" size={30} />
            <strong>Um copo</strong>
            <span>250 ml</span>
          </button>
          <button type="button" className="health-choice" disabled={busy} onClick={() => void add(500, "Garrafa")}>
            <Icon name="droplet" size={34} />
            <strong>Uma garrafa</strong>
            <span>500 ml</span>
          </button>
        </div>
        <div className="row" style={{ flexWrap: "wrap", marginTop: "0.8rem" }}>
          <button type="button" className="btn secondary" disabled={busy || todayLogs.length === 0} onClick={() => void undoLast()}>
            <Icon name="refresh" size={17} />Toquei sem querer, desfazer
          </button>
        </div>
        <details className="health-details">
          <summary>Outro tamanho</summary>
          <form className="row health-inline-form" onSubmit={(e) => { e.preventDefault(); void add(Number(custom), "Registro"); }}>
            <label className="grow">Quantos ml você tomou?
              <input type="number" min="10" max="5000" step="10" value={custom}
                onChange={(e) => setCustom(e.target.value)} placeholder="Ex.: 350" />
            </label>
            <button className="btn" disabled={busy || !custom}>Registrar</button>
          </form>
        </details>
      </section>

      <section className="card panel">
        <h2>Sua meta por dia</h2>
        <p className="muted">
          Hoje sua meta é <strong>{cupsLabel(goal)}</strong> ({formatMl(goal)}).
          {suggestion !== null && suggestion !== goal
            ? ` Pelo seu peso (${latestWeightKg} kg), uma conta comum sugere uns ${cupsLabel(suggestion)} por dia. É só uma ideia geral: calor, treino e sua saúde mudam a necessidade.`
            : " Você pode aumentar ou diminuir quando quiser."}
        </p>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="button" className="btn secondary" disabled={busy || goal <= 500}
            onClick={() => void saveGoal(goal - CUP_ML, `Meta diminuída pra ${cupsLabel(goal - CUP_ML)} por dia.`)}>
            <Icon name="minus" size={17} />Um copo a menos
          </button>
          <button type="button" className="btn secondary" disabled={busy || goal >= 8000}
            onClick={() => void saveGoal(goal + CUP_ML, `Meta aumentada pra ${cupsLabel(goal + CUP_ML)} por dia.`)}>
            <Icon name="plus" size={17} />Um copo a mais
          </button>
          {suggestion !== null && suggestion !== goal && (
            <button type="button" className="btn" disabled={busy}
              onClick={() => void saveGoal(suggestion, `Meta ajustada pra ${cupsLabel(suggestion)} por dia.`)}>
              Usar a sugestão pelo meu peso
            </button>
          )}
        </div>
      </section>

      <section className="card panel">
        <p className="notice" style={{ margin: 0 }}>
          <strong>Um cuidado:</strong> se um médico já te pediu pra controlar a
          quantidade de líquido (problema no rim, no coração ou outro), vale o
          que ele orientou — não a meta daqui. Beber água demais também faz mal.
        </p>
      </section>

      <section className="card panel">
        <h2>Sua semana</h2>
        <div className="health-week">
          {last7.map((day) => (
            <div className="health-week-row" key={day.key}>
              <span className="health-week-label">{day.label}</span>
              <span className="health-week-track">
                <span
                  className={`health-week-fill${day.total >= goal ? " reached" : ""}`}
                  style={{ width: `${Math.min(100, Math.round((day.total / goal) * 100))}%` }}
                />
              </span>
              <span className="health-week-value">
                {day.total === 0 ? "nada ainda" : cupsLabel(day.total)}
                {day.total >= goal ? " ✓" : ""}
              </span>
            </div>
          ))}
        </div>
        <p className="muted small">A barrinha cheia quer dizer que você bateu a meta naquele dia.</p>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Peso e IMC: faixa visual explicada                                  */
/* ------------------------------------------------------------------ */

const BMI_BANDS = [
  { max: 18.5, label: "Abaixo", text: "Seu peso está abaixo da faixa mais comum pra sua altura. Se você perdeu peso sem querer, vale conversar com um profissional de saúde." },
  { max: 25, label: "Faixa saudável", text: "Seu peso está dentro da faixa considerada saudável pra sua altura. Continue cuidando de você." },
  { max: 30, label: "Acima", text: "Seu peso está um pouco acima da faixa mais comum pra sua altura. Pequenas mudanças na rotina já ajudam — e um profissional pode te orientar melhor." },
  { max: Infinity, label: "Bem acima", text: "Seu peso está bem acima da faixa mais comum pra sua altura. Vale procurar um profissional de saúde pra um plano seguro, no seu ritmo." },
];

function BmiTool({
  me, profile, evolution, latestWeight, onProfileSaved, onOpenEvolution, onNotice, onError,
}: {
  me: Profile;
  profile: HealthProfile | null;
  evolution: EvolutionEntry[];
  latestWeight: EvolutionEntry | null;
  onProfileSaved: (p: HealthProfile) => void;
  onOpenEvolution: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [weight, setWeight] = useState(latestWeight?.weight_kg ? String(latestWeight.weight_kg) : "");
  const [height, setHeight] = useState(profile?.height_cm ? String(profile.height_cm) : "");
  const [busy, setBusy] = useState(false);
  const [showResult, setShowResult] = useState(Boolean(latestWeight?.weight_kg && profile?.height_cm));

  const weightKg = Number(String(weight).replace(",", "."));
  const heightCm = Number(String(height).replace(",", "."));
  const valid = weightKg >= 20 && weightKg <= 500 && heightCm >= 100 && heightCm <= 250;
  const result = valid ? calculateBmi(weightKg, heightCm) : null;
  const band = result ? BMI_BANDS.find((item) => result.bmi < item.max) ?? BMI_BANDS[BMI_BANDS.length - 1] : null;
  // Posição do marcador numa régua de 14 a 40.
  const marker = result ? Math.max(0, Math.min(100, ((result.bmi - 14) / 26) * 100)) : 0;

  const weightHistory = evolution.filter((entry) => entry.weight_kg).slice(-6).reverse();

  async function calculate() {
    const implausible = implausibleBodyMessage({ weightKg, heightCm });
    if (!valid || implausible) {
      onError(implausible ?? "Confira seu peso e sua altura: peso em quilos (ex.: 72) e altura em centímetros (ex.: 172).");
      return;
    }
    setBusy(true);
    try {
      if (heightCm !== profile?.height_cm) {
        const saved = await saveHealthProfile(me.id, { height_cm: heightCm });
        onProfileSaved(saved);
      }
      setShowResult(true);
      onNotice("Pronto! Sua altura ficou guardada aqui na Saúde, só pra você.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="card panel">
        <h2>O que é o IMC?</h2>
        <p className="muted">
          É uma conta simples que compara seu <strong>peso</strong> com sua <strong>altura</strong>,
          pra dizer se você está numa faixa de peso comum pra pessoas da sua altura.
          Não é exame e não diz se você está doente — é só um ponto de partida.
        </p>
      </section>

      <section className="card panel">
        <h2>Seus números</h2>
        <div className="health-big-fields">
          <label>Seu peso hoje (quilos)
            <input type="number" inputMode="decimal" step="0.1" min="20" max="500" value={weight}
              onChange={(e) => { setWeight(e.target.value); setShowResult(false); }} placeholder="Ex.: 72" />
            {latestWeight?.weight_kg && (
              <span className="muted small">
                Veio da sua evolução, de {formatDate(latestWeight.recorded_on)}. Mudar aqui é só pra testar a conta: o peso digitado não fica guardado na Saúde.
              </span>
            )}
          </label>
          <label>Sua altura (centímetros)
            <input type="number" inputMode="decimal" step="0.1" min="100" max="250" value={height}
              onChange={(e) => { setHeight(e.target.value); setShowResult(false); }} placeholder="Ex.: 172 quer dizer 1,72 m" />
          </label>
        </div>
        <button type="button" className="btn health-big-btn" disabled={busy || !weight || !height} onClick={() => void calculate()}>
          {busy ? "Calculando..." : "Ver meu resultado"}
        </button>
        {!latestWeight?.weight_kg && (
          <p className="muted">
            Dica: registrando seu peso na evolução, ele aparece aqui sozinho e você
            acompanha a mudança com o tempo.{" "}
            <button type="button" className="btn secondary small" onClick={onOpenEvolution}>
              Registrar peso na evolução
            </button>
          </p>
        )}
      </section>

      {showResult && result && band && (
        <section className="card panel health-center" aria-live="polite">
          <p className="muted">Seu IMC é</p>
          <div className="health-huge-number">
            {result.bmi.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}
          </div>
          <p><strong>{band.label}</strong></p>
          <div className="health-bmi-gauge" aria-label={`Seu IMC ${result.bmi.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}, faixa: ${band.label}`}>
            <span className="health-bmi-marker" style={{ left: `${marker}%` }} />
          </div>
          <div className="health-bmi-labels">
            <span>Abaixo</span><span>Saudável</span><span>Acima</span><span>Bem acima</span>
          </div>
          <p className="muted">{band.text}</p>
          <p className="notice">
            <strong>Um cuidado:</strong> essa conta não sabe diferenciar músculo de gordura.
            Quem treina e tem bastante músculo pode dar um IMC alto sem estar acima do peso.
            Ela também <strong>não vale na gravidez</strong> e pode enganar em
            pessoas mais velhas (o corpo muda com a idade). Nesses casos, e pra
            saber como você está de verdade, só um profissional de saúde.
          </p>
        </section>
      )}

      {weightHistory.length > 1 && (
        <section className="card panel">
          <h2>Seu peso com o tempo</h2>
          <p className="muted">Dos registros da sua evolução, do mais novo pro mais antigo:</p>
          <div className="list">
            {weightHistory.map((entry, index) => {
              const previous = weightHistory[index + 1];
              const diff = previous?.weight_kg ? entry.weight_kg! - previous.weight_kg : null;
              return (
                <div className="list-item" key={entry.id}>
                  <span className="grow">{formatDate(entry.recorded_on)}</span>
                  <strong>{entry.weight_kg} kg</strong>
                  {diff !== null && diff !== 0 && (
                    <span className="badge">
                      {diff > 0 ? `+${diff.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}` : diff.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Vácuo abdominal: passo a passo + cronômetro grande                  */
/* ------------------------------------------------------------------ */

type VacuumPhase = "idle" | "hold" | "rest" | "done";

const VACUUM_LEVELS = [
  { id: "start", label: "Estou começando", detail: "Segurar 10 segundos, 3 vezes", hold: 10, rest: 30, sets: 3 },
  { id: "normal", label: "Já faço há um tempo", detail: "Segurar 15 segundos, 4 vezes", hold: 15, rest: 30, sets: 4 },
  { id: "strong", label: "Quero puxar mais", detail: "Segurar 25 segundos, 4 vezes", hold: 25, rest: 40, sets: 4 },
] as const;

function VacuumTool({
  me, sessions, onSessionsChanged, onActiveChange, onNotice, onError,
}: {
  me: Profile;
  sessions: VacuumSession[];
  onSessionsChanged: (sessions: VacuumSession[]) => void;
  onActiveChange?: (active: boolean) => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [level, setLevel] = useState<(typeof VACUUM_LEVELS)[number]>(VACUUM_LEVELS[0]);
  const [phase, setPhase] = useState<VacuumPhase>("idle");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [setsDone, setSetsDone] = useState(0);
  const [totalHold, setTotalHold] = useState(0);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [pendingSave, setPendingSave] = useState<{ total: number; sets: number } | null>(null);
  const savedRef = useRef(false);
  // Cronômetro pelo relógio de parede: guardamos a hora em que a
  // fase termina, não contamos "ticks". Se o aparelho travar a tela
  // ou o navegador atrasar o timer, o tempo continua certo.
  const phaseEndsAtRef = useRef(0);
  const pausedRemainingMsRef = useRef(0);
  const holdAccumulatedMsRef = useRef(0);
  const holdStartedAtRef = useRef(0);

  const saveSession = useCallback(async (total: number, sets: number): Promise<boolean> => {
    if (total <= 0 || savedRef.current) return savedRef.current;
    savedRef.current = true;
    setBusy(true);
    setSaveState("saving");
    setPendingSave({ total, sets });
    try {
      const session = await addVacuumSession(me.id, total, sets, level.hold);
      onSessionsChanged([session, ...sessions]);
      setSaveState("saved");
      setPendingSave(null);
      onNotice(`Guardado! Você segurou ${formatDuration(total)} no total, em ${sets} ${sets === 1 ? "vez" : "vezes"}.`);
      return true;
    } catch (err) {
      savedRef.current = false;
      setSaveState("failed");
      onError(
        `Não consegui guardar esta sessão de vácuo (${errorMessage(err)}). ` +
        "Ela ainda NÃO está no seu histórico — toque em Tentar guardar de novo.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }, [me.id, level.hold, sessions, onSessionsChanged, onNotice, onError]);

  const inSession = phase === "hold" || phase === "rest";
  useEffect(() => { onActiveChange?.(inSession); }, [inSession, onActiveChange]);

  useEffect(() => {
    if (!running || !inSession) return;
    const tick = () => {
      const now = Date.now();
      if (phase === "hold") {
        setTotalHold(Math.floor((holdAccumulatedMsRef.current + now - holdStartedAtRef.current) / 1000));
      }
      const remainingMs = phaseEndsAtRef.current - now;
      if (remainingMs > 0) {
        setSecondsLeft(Math.ceil(remainingMs / 1000));
        return;
      }
      if (phase === "hold") {
        holdAccumulatedMsRef.current += level.hold * 1000;
        setTotalHold(Math.floor(holdAccumulatedMsRef.current / 1000));
        const nextSets = setsDone + 1;
        setSetsDone(nextSets);
        if (nextSets >= level.sets) {
          setPhase("done");
          setRunning(false);
          setSecondsLeft(0);
        } else {
          setPhase("rest");
          phaseEndsAtRef.current = now + level.rest * 1000;
          setSecondsLeft(level.rest);
        }
      } else {
        setPhase("hold");
        holdStartedAtRef.current = now;
        phaseEndsAtRef.current = now + level.hold * 1000;
        setSecondsLeft(level.hold);
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [running, inSession, phase, setsDone, level]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (phase === "done" && saveState === "idle") void saveSession(totalHold, setsDone);
  }, [phase, totalHold, setsDone, saveSession, saveState]);

  function start() {
    savedRef.current = false;
    setSaveState("idle");
    setPendingSave(null);
    holdAccumulatedMsRef.current = 0;
    holdStartedAtRef.current = Date.now();
    phaseEndsAtRef.current = Date.now() + level.hold * 1000;
    setSetsDone(0);
    setTotalHold(0);
    setPhase("hold");
    setSecondsLeft(level.hold);
    setRunning(true);
  }

  function togglePause() {
    if (running) {
      pausedRemainingMsRef.current = Math.max(0, phaseEndsAtRef.current - Date.now());
      if (phase === "hold") {
        holdAccumulatedMsRef.current += Date.now() - holdStartedAtRef.current;
        setTotalHold(Math.floor(holdAccumulatedMsRef.current / 1000));
      }
      setRunning(false);
    } else {
      phaseEndsAtRef.current = Date.now() + pausedRemainingMsRef.current;
      if (phase === "hold") holdStartedAtRef.current = Date.now();
      setRunning(true);
    }
  }

  function reset() {
    setPhase("idle");
    setRunning(false);
    setSecondsLeft(0);
    setSetsDone(0);
    setTotalHold(0);
    holdAccumulatedMsRef.current = 0;
    savedRef.current = false;
    setSaveState("idle");
    setPendingSave(null);
  }

  function discard() {
    if (!window.confirm("Descartar essa sessão de vácuo? Nada fica guardado.")) return;
    reset();
  }

  async function finishEarly() {
    const heldMs = holdAccumulatedMsRef.current
      + (phase === "hold" && running ? Date.now() - holdStartedAtRef.current : 0);
    const total = Math.floor(heldMs / 1000);
    setRunning(false);
    setTotalHold(total);
    setPhase("done");
    setSecondsLeft(0);
    await saveSession(total, setsDone);
  }

  async function removeSession(session: VacuumSession) {
    if (!window.confirm("Apagar esse registro do seu histórico?")) return;
    try {
      await deleteVacuumSession(session.id);
      onSessionsChanged(sessions.filter((row) => row.id !== session.id));
      onNotice("Registro apagado.");
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  const steps = [
    "Fique em pé ou deitado, com a barriga relaxada.",
    "Solte todo o ar pela boca, devagar.",
    "Sem puxar ar de novo, traga o umbigo pra dentro e pra cima, como se quisesse encostar nas costas.",
    "Segure assim até o cronômetro mandar soltar. Depois respire normal no descanso.",
  ];

  return (
    <>
      {!inSession && phase !== "done" && (
        <>
          <section className="card panel">
            <h2>Como faz?</h2>
            <ol className="health-steps">
              {steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <p className="muted">
              É um exercício de respiração e barriga pra dentro. Comece devagar:
              segurar pouco tempo, bem feito, vale mais que forçar.
            </p>
            <p className="notice">
              <strong>Não faça</strong> se você está grávida, tem hérnia, pressão alta
              sem controle, refluxo forte, dor na barriga ou fez cirurgia há pouco
              tempo — nesses casos, só com liberação de um profissional de saúde.
              Sentiu tontura, falta de ar ou dor? <strong>Pare na hora.</strong>
            </p>
          </section>

          <section className="card panel">
            <h2>Escolha seu ritmo</h2>
            <div className="health-choice-list">
              {VACUUM_LEVELS.map((item) => (
                <button
                  key={item.id} type="button"
                  className={`health-choice wide${level.id === item.id ? " selected" : ""}`}
                  aria-pressed={level.id === item.id}
                  onClick={() => setLevel(item)}
                >
                  <strong>{item.label}</strong>
                  <span>{item.detail}, com descanso entre elas</span>
                </button>
              ))}
            </div>
            <button type="button" className="btn health-big-btn" onClick={start} disabled={busy}>
              <Icon name="play" size={20} />Começar agora
            </button>
          </section>
        </>
      )}

      {inSession && (
        <section className="card panel health-center" aria-live="polite">
          <div className="health-timer-phase">
            {phase === "hold" ? "Segure a barriga pra dentro" : "Solte e respire"}
          </div>
          <div className="health-timer-count">{secondsLeft}</div>
          <p className="muted">segundos</p>
          <div className="health-set-dots" aria-label={`Vez ${Math.min(setsDone + 1, level.sets)} de ${level.sets}`}>
            {Array.from({ length: level.sets }, (_, index) => (
              <span key={index} className={`health-set-dot${index < setsDone ? " done" : index === setsDone ? " current" : ""}`} />
            ))}
          </div>
          <p className="muted">
            Vez {Math.min(setsDone + 1, level.sets)} de {level.sets} ·
            já segurou {formatDuration(totalHold)} no total
          </p>
          <div className="row" style={{ flexWrap: "wrap", justifyContent: "center" }}>
            <button type="button" className="btn secondary health-touch-btn" onClick={togglePause}>
              <Icon name={running ? "pause" : "play"} size={19} />{running ? "Pausar" : "Continuar"}
            </button>
            <button type="button" className="btn health-touch-btn" disabled={busy || totalHold === 0} onClick={() => void finishEarly()}>
              <Icon name="check" size={19} />Terminar e guardar
            </button>
            <button type="button" className="btn danger health-touch-btn" disabled={busy} onClick={discard}>
              Descartar
            </button>
          </div>
        </section>
      )}

      {phase === "done" && (
        <section className="card panel health-center">
          <div className="health-huge-number">{saveState === "failed" ? "!" : "✓"}</div>
          <h2>Você conseguiu!</h2>
          <p className="muted">
            Segurou {formatDuration(pendingSave?.total ?? totalHold)} no total, em{" "}
            {(pendingSave?.sets ?? setsDone)} {(pendingSave?.sets ?? setsDone) === 1 ? "vez" : "vezes"}.
            {busy || saveState === "saving"
              ? " Guardando..."
              : saveState === "failed"
                ? " Mas atenção: ainda NÃO ficou guardado no seu histórico."
                : " Já ficou guardado no seu histórico, só pra você."}
          </p>
          {saveState === "failed" && pendingSave && (
            <div className="list" role="alert">
              <p className="notice" style={{ margin: 0 }}>
                Não guardou desta vez (pode ser a conexão). Sua sessão continua
                aqui na tela — tente guardar de novo antes de sair.
              </p>
              <button
                type="button"
                className="btn health-touch-btn"
                disabled={busy}
                onClick={() => void saveSession(pendingSave.total, pendingSave.sets)}
              >
                {busy ? "Tentando guardar..." : "Tentar guardar de novo"}
              </button>
            </div>
          )}
          <button type="button" className="btn secondary health-touch-btn" disabled={busy} onClick={reset}>
            {saveState === "failed" ? "Descartar sem guardar" : "Fazer de novo"}
          </button>
        </section>
      )}

      {sessions.length > 0 && (
        <section className="card panel">
          <h2>Suas últimas vezes</h2>
          <div className="list">
            {sessions.slice(0, 10).map((session) => (
              <div className="list-item" key={session.id}>
                <span className="grow">
                  {formatDate(session.performed_at)} · segurou {formatDuration(session.total_hold_seconds)} · {session.sets_completed} {session.sets_completed === 1 ? "vez" : "vezes"}
                </span>
                <button type="button" className="btn secondary small" aria-label="Apagar esse registro"
                  onClick={() => void removeSession(session)}>
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Calorias: perguntas uma por vez, resultado explicado                */
/* ------------------------------------------------------------------ */

const GOAL_OPTIONS: Array<{ id: CalorieGoal; label: string; detail: string }> = [
  { id: "lose", label: "Quero emagrecer", detail: "Comer um pouco menos do que gasto" },
  { id: "maintain", label: "Quero manter meu peso", detail: "Comer mais ou menos o que gasto" },
  { id: "gain", label: "Quero ganhar massa", detail: "Comer um pouco mais e treinar" },
];

const ROUTINE_OPTIONS: Array<{ id: ActivityLevel; label: string; detail: string }> = [
  { id: "sedentary", label: "Quase não me exercito", detail: "Trabalho sentado e pouco movimento" },
  { id: "light", label: "Treino leve, 1 a 3 vezes na semana", detail: "Caminhada, treino leve, bicicleta" },
  { id: "moderate", label: "Treino 3 a 5 vezes na semana", detail: "Musculação ou esporte com regularidade" },
  { id: "active", label: "Treino quase todo dia", detail: "Treino forte 6 a 7 vezes na semana" },
  { id: "very_active", label: "Treino forte e trabalho pesado", detail: "Muito esforço físico o dia todo" },
];

function CaloriesTool({
  me, profile, latestWeightKg, onProfileSaved, onOpenPrograms, onOpenShop, onError,
}: {
  me: Profile;
  profile: HealthProfile | null;
  latestWeightKg: number | null;
  onProfileSaved: (p: HealthProfile) => void;
  onOpenPrograms: () => void;
  onOpenShop: () => void;
  onError: (m: string) => void;
}) {
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<CalorieGoal>(profile?.calorie_goal ?? "maintain");
  const [routine, setRoutine] = useState<ActivityLevel>(profile?.activity_level ?? "light");
  const [weight, setWeight] = useState(latestWeightKg ? String(latestWeightKg) : "");
  const [height, setHeight] = useState(profile?.height_cm ? String(profile.height_cm) : "");
  // Ano de nascimento (não envelhece errado): quem só tem a idade
  // antiga guardada começa com o ano aproximado e confirma ao salvar.
  const [birthYear, setBirthYear] = useState(
    profile?.birth_year ? String(profile.birth_year)
    : profile?.age_years ? String(new Date().getFullYear() - profile.age_years)
    : "",
  );
  const [sex, setSex] = useState<SexForFormula | "">(profile?.sex_for_formula ?? "");
  const [busy, setBusy] = useState(false);

  const weightKg = Number(String(weight).replace(",", "."));
  const heightCm = Number(String(height).replace(",", "."));
  const birthYearNumber = Number(birthYear);
  const ageYears = birthYearNumber ? ageFromBirthYear(birthYearNumber) : 0;
  const dataValid =
    weightKg >= 20 && weightKg <= 500 &&
    heightCm >= 100 && heightCm <= 250 &&
    ageYears >= 18 && ageYears <= 120 &&
    sex !== "";

  const estimate = dataValid
    ? estimateCalories({ sex: sex as SexForFormula, weightKg, heightCm, ageYears, activity: routine, goal })
    : null;

  async function showResult() {
    const implausible = implausibleBodyMessage({ weightKg, heightCm, ageYears });
    if (!dataValid || implausible) {
      onError(implausible ?? "Confira os números: peso em quilos, altura em centímetros (ex.: 172) e seu ano de nascimento.");
      return;
    }
    setBusy(true);
    try {
      const saved = await saveHealthProfile(me.id, {
        height_cm: heightCm,
        birth_year: birthYearNumber,
        age_years: null,
        sex_for_formula: sex as SexForFormula,
        activity_level: routine,
        calorie_goal: goal,
      });
      onProfileSaved(saved);
      setStep(3);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const goalText =
    goal === "lose" ? "emagrecer devagar, sem passar fome"
    : goal === "gain" ? "ganhar massa junto com o treino"
    : "manter seu peso como está";

  return (
    <>
      <div className="health-step-dots" aria-label={`Passo ${Math.min(step + 1, 4)} de 4`}>
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className={`health-set-dot${index < step ? " done" : index === step ? " current" : ""}`} />
        ))}
      </div>

      {step === 0 && (
        <section className="card panel">
          <h2>1. Qual é o seu objetivo?</h2>
          <div className="health-choice-list">
            {GOAL_OPTIONS.map((item) => (
              <button key={item.id} type="button"
                className={`health-choice wide${goal === item.id ? " selected" : ""}`}
                aria-pressed={goal === item.id}
                onClick={() => { setGoal(item.id); setStep(1); }}>
                <strong>{item.label}</strong>
                <span>{item.detail}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="card panel">
          <h2>2. Como é sua rotina de movimento?</h2>
          <p className="muted">Seja sincero: é isso que mais muda a conta.</p>
          <div className="health-choice-list">
            {ROUTINE_OPTIONS.map((item) => (
              <button key={item.id} type="button"
                className={`health-choice wide${routine === item.id ? " selected" : ""}`}
                aria-pressed={routine === item.id}
                onClick={() => { setRoutine(item.id); setStep(2); }}>
                <strong>{item.label}</strong>
                <span>{item.detail}</span>
              </button>
            ))}
          </div>
          <button type="button" className="health-back" onClick={() => setStep(0)}>
            <Icon name="back" size={18} /> Voltar
          </button>
        </section>
      )}

      {step === 2 && (
        <section className="card panel">
          <h2>3. Só mais alguns números</h2>
          <p className="muted">Altura e ano de nascimento ficam guardados só aqui na Saúde, pra você não digitar de novo. O peso digitado aqui é só pra conta e não fica guardado — peso guardado é o da sua evolução.</p>
          <div className="health-big-fields">
            <label>Seu peso (quilos)
              <input type="number" inputMode="decimal" step="0.1" min="20" max="500" value={weight}
                onChange={(e) => setWeight(e.target.value)} placeholder="Ex.: 72" />
            </label>
            <label>Sua altura (centímetros)
              <input type="number" inputMode="decimal" step="0.1" min="100" max="250" value={height}
                onChange={(e) => setHeight(e.target.value)} placeholder="Ex.: 172 quer dizer 1,72 m" />
            </label>
            <label>Seu ano de nascimento
              <input type="number" inputMode="numeric" min="1900" max={new Date().getFullYear() - 18} value={birthYear}
                onChange={(e) => setBirthYear(e.target.value)} placeholder="Ex.: 1995" />
              <span className="muted small">Assim a conta acerta sua idade sozinha, ano após ano.</span>
            </label>
          </div>
          <p className="muted">
            A conta muda um pouco entre corpo feminino e masculino. Qual usar pra você?
          </p>
          <div className="health-choice-grid two">
            <button type="button" className={`health-choice${sex === "female" ? " selected" : ""}`}
              aria-pressed={sex === "female"} onClick={() => setSex("female")}>
              <strong>Feminino</strong>
            </button>
            <button type="button" className={`health-choice${sex === "male" ? " selected" : ""}`}
              aria-pressed={sex === "male"} onClick={() => setSex("male")}>
              <strong>Masculino</strong>
            </button>
          </div>
          <button type="button" className="btn health-big-btn" disabled={busy || !weight || !height || !birthYear || !sex}
            onClick={() => void showResult()}>
            {busy ? "Calculando..." : "Ver quanto comer por dia"}
          </button>
          <button type="button" className="health-back" onClick={() => setStep(1)}>
            <Icon name="back" size={18} /> Voltar
          </button>
        </section>
      )}

      {step === 3 && estimate && (
        <>
          <section className="card panel health-center" aria-live="polite">
            <p className="muted">Pra {goalText}, tente comer por dia mais ou menos</p>
            <div className="health-huge-number">
              {estimate.targetMin.toLocaleString("pt-BR")} a {estimate.targetMax.toLocaleString("pt-BR")}
            </div>
            <p><strong>calorias por dia</strong></p>
            <p className="muted">
              Caloria é a medida da energia da comida. Pense assim: seu corpo gasta umas{" "}
              {estimate.tdee.toLocaleString("pt-BR")} por dia com sua rotina atual — a faixa
              acima é o ajuste pro seu objetivo. Não precisa acertar o número exato todo dia;
              ficar perto da faixa já ajuda.
            </p>
            {estimate.floored && (
              <p className="notice">
                <strong>Seguramos a faixa num piso seguro:</strong> comer abaixo de{" "}
                {estimate.floor.toLocaleString("pt-BR")} calorias por dia seria menos
                do que seu corpo gasta só pra existir. A Movah não recomenda
                apertar abaixo disso — se quiser ir além, só com um profissional
                de saúde acompanhando de perto.
              </p>
            )}
          </section>

          <section className="card panel">
            <h2>E como montar o prato?</h2>
            <p className="muted">
              Uma divisão simples que funciona pra muita gente. Os números são por dia,
              mais ou menos:
            </p>
            <div className="health-plate" aria-hidden="true">
              <span className="health-plate-part protein" style={{ width: "30%" }} />
              <span className="health-plate-part carbs" style={{ width: "45%" }} />
              <span className="health-plate-part fat" style={{ width: "25%" }} />
            </div>
            <div className="list">
              <div className="list-item">
                <span className="health-plate-dot protein" />
                <span className="grow">
                  <strong>Proteína — o que constrói o músculo</strong><br />
                  <span className="muted">Frango, ovo, peixe, carne, feijão, iogurte, whey.</span>
                </span>
                <strong>{estimate.proteinG} g/dia</strong>
              </div>
              <div className="list-item">
                <span className="health-plate-dot carbs" />
                <span className="grow">
                  <strong>Carboidrato — a energia do treino</strong><br />
                  <span className="muted">Arroz, batata, pão, macarrão, fruta, aveia.</span>
                </span>
                <strong>{estimate.carbsG} g/dia</strong>
              </div>
              <div className="list-item">
                <span className="health-plate-dot fat" />
                <span className="grow">
                  <strong>Gordura boa — ajuda o corpo a funcionar</strong><br />
                  <span className="muted">Azeite, castanhas, abacate, gema do ovo.</span>
                </span>
                <strong>{estimate.fatG} g/dia</strong>
              </div>
            </div>
            <p className="muted small">
              Exemplo prático: um filé de frango do tamanho da palma da mão tem umas 30 g de
              proteína. Não precisa pesar tudo — use os números como referência.
            </p>
          </section>

          <section className="card panel">
            <p className="notice">
              Isso é uma <strong>conta aproximada</strong>, não uma dieta feita pra você: ela não
              conhece seus exames nem sua história, e <strong>não substitui nutricionista ou
              médico</strong>. Nenhum número aqui promete resultado.
            </p>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button type="button" className="btn secondary health-touch-btn" onClick={() => setStep(0)}>
                <Icon name="refresh" size={18} />Refazer a conta
              </button>
            </div>
          </section>

          {/* Venda separada do resultado: opcional, sem relação com a
              conta acima e sem promessa de resultado. */}
          <section className="card panel">
            <h2>Se quiser, conheça a Movah</h2>
            <p className="muted">
              Programas e produtos oficiais, vendidos só pelo dono da plataforma.
              Isso é opcional e não muda nada do resultado acima — nenhum
              programa ou produto promete resultado.
            </p>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button type="button" className="btn secondary health-touch-btn" onClick={onOpenPrograms}>
                <Icon name="dumbbell" size={18} />Ver programas
              </button>
              <button type="button" className="btn secondary health-touch-btn" onClick={onOpenShop}>
                <Icon name="shop" size={18} />Ver loja
              </button>
            </div>
          </section>
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Privacidade: revogar / apagar, em linguagem simples                 */
/* ------------------------------------------------------------------ */

export function HealthPrivacyControls({
  meId, evolutionCount, onOpenEvolution, onNotice, onError, onChanged,
}: {
  meId: string;
  /** Quantos registros de evolução existem (undefined = conferir aqui). */
  evolutionCount?: number;
  onOpenEvolution?: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onChanged?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [loadedCount, setLoadedCount] = useState<number | null>(null);
  const count = evolutionCount ?? loadedCount;

  useEffect(() => {
    if (evolutionCount !== undefined) return;
    let cancelled = false;
    void getSupabase()
      .from("evolution_entries")
      .select("id", { count: "exact", head: true })
      .eq("user_id", meId)
      .then(({ count: total }) => { if (!cancelled) setLoadedCount(total ?? 0); });
    return () => { cancelled = true; };
  }, [evolutionCount, meId]);

  async function run(action: () => Promise<void>, confirmText: string, doneText: string) {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await action();
      onNotice(doneText);
      onChanged?.();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteEvolution() {
    if (!window.confirm(
      "Apagar TODA a sua evolução (fotos, pesos, medidas e anotações)? " +
      "Isso é separado da Saúde e não dá pra recuperar.",
    )) return;
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("delete_my_evolution_entries");
      if (error) throw error;
      setLoadedCount(0);
      onNotice(`Evolução apagada (${Number(data ?? 0)} registro(s)). As fotos saem de vez.`);
      onChanged?.();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // Honestidade: apagar a Saúde NÃO apaga a evolução (peso/foto de lá
  // continuam). Quem quer apagar os dois tem o botão separado abaixo.
  const evolutionWarning = count
    ? ` Atenção: sua evolução (${count} registro(s), com fotos e pesos) NÃO é apagada junto — ela continua no seu perfil. Se quiser, apague a evolução separadamente no botão abaixo.`
    : " Sua evolução (fotos e pesos do perfil) é separada e não é apagada junto.";

  return (
    <div className="health-choice-list">
      <button
        type="button" className="health-choice wide" disabled={busy}
        onClick={() => void run(
          () => revokeHealthConsent(false),
          "Parar de guardar dados de saúde? As ferramentas fecham e nada novo é guardado. O que já está guardado continua só seu, e você pode apagar depois.",
          "Pronto: parei de guardar dados de saúde. O que já existia continua privado, só seu.",
        )}
      >
        <strong>Parar de guardar (manter o que já tem)</strong>
        <span>Fecha as ferramentas, mas não apaga seu histórico</span>
      </button>
      <button
        type="button" className="health-choice wide" disabled={busy}
        onClick={() => void run(
          () => deleteMyHealthData(),
          `Apagar tudo da Saúde (água, vácuo e seus números), sem excluir sua conta? Não dá pra recuperar.${evolutionWarning}`,
          "Apaguei tudo da Saúde. Sua conta e sua evolução continuam como estavam.",
        )}
      >
        <strong>Apagar tudo da Saúde</strong>
        <span>Sem excluir sua conta — e sem apagar sua evolução, que é separada</span>
      </button>
      <button
        type="button" className="health-choice wide danger" disabled={busy}
        onClick={() => void run(
          () => revokeHealthConsent(true),
          `Parar de guardar E apagar tudo da Saúde? Não dá pra recuperar.${evolutionWarning}`,
          "Pronto: parei de guardar e apaguei seus dados de saúde. Sua evolução continua como estava.",
        )}
      >
        <strong>Parar de guardar e apagar tudo</strong>
        <span>Fecha as ferramentas e apaga o histórico de uma vez (evolução não entra)</span>
      </button>
      {count !== null && count > 0 && (
        <button
          type="button" className="health-choice wide danger" disabled={busy}
          onClick={() => void deleteEvolution()}
        >
          <strong>Apagar minha evolução também ({count} registro{count === 1 ? "" : "s"})</strong>
          <span>Fotos, pesos, medidas e anotações da linha do tempo — separado da Saúde</span>
        </button>
      )}
      {count !== null && count > 0 && onOpenEvolution && (
        <button type="button" className="health-choice wide" disabled={busy} onClick={onOpenEvolution}>
          <strong>Ver minha evolução antes de decidir</strong>
          <span>Abre sua linha do tempo no perfil</span>
        </button>
      )}
    </div>
  );
}

/** Bloco de Saúde dentro de Configurações: status + revogar/apagar. */
export function HealthSettingsSection({
  me, onNotice, onError, onOpenHealth,
}: {
  me: Profile;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onOpenHealth: () => void;
}) {
  const [status, setStatus] = useState<HealthConsentStatus | null>(null);
  const load = useCallback(async () => {
    setStatus(await loadHealthConsent(me.id));
  }, [me.id]);
  // Busca de dados no Supabase ao montar; setState ocorre após await.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="card panel">
      <h2><Icon name="activity" size={20} /> Minha saúde</h2>
      {status === null ? (
        <p className="muted" role="status" aria-label="Carregando"><MovahLoader small /></p>
      ) : status.state === "active" ? (
        <>
          <p className="muted">
            As ferramentas de saúde estão <strong>ligadas</strong> desde {formatDate(status.consent.accepted_at)}.
            Só você vê essas informações — nem quem administra a Movah consegue ler.
          </p>
          <div className="row" style={{ flexWrap: "wrap", marginBottom: "0.8rem" }}>
            <button type="button" className="btn secondary health-touch-btn" onClick={onOpenHealth}>
              <Icon name="activity" size={18} />Abrir a Saúde
            </button>
          </div>
          <HealthPrivacyControls meId={me.id} onNotice={onNotice} onError={onError} onChanged={() => void load()} />
        </>
      ) : status.state === "revoked" ? (
        <>
          <p className="muted">
            Você <strong>parou de guardar</strong> dados de saúde em {formatDate(status.consent.revoked_at)}.
            Se ainda tiver algo guardado, dá pra apagar aqui embaixo.
          </p>
          <div className="row" style={{ flexWrap: "wrap", marginBottom: "0.8rem" }}>
            <button type="button" className="btn secondary health-touch-btn" onClick={onOpenHealth}>
              <Icon name="activity" size={18} />Abrir a Saúde
            </button>
          </div>
          <HealthPrivacyControls meId={me.id} onNotice={onNotice} onError={onError} onChanged={() => void load()} />
        </>
      ) : (
        <>
          <p className="muted">
            Você ainda não usa as ferramentas de saúde (água, peso e IMC, vácuo e calorias).
            Nada é guardado sem a sua permissão, dada na própria área Saúde.
          </p>
          <button type="button" className="btn secondary health-touch-btn" onClick={onOpenHealth}>
            <Icon name="activity" size={18} />Conhecer a Saúde
          </button>
        </>
      )}
    </section>
  );
}

"use client";

import { Icon } from "@/components/icons";
import { Empty, Loading } from "@/components/ui";
import { loadEvolution } from "@/lib/data";
import { friendlyErrorMessage } from "@/lib/auth";
import {
  ACTIVITY_FACTORS,
  acceptHealthConsent,
  addVacuumSession,
  addWaterLog,
  calculateBmi,
  deleteMyHealthData,
  deleteVacuumSession,
  deleteWaterLog,
  estimateCalories,
  formatDuration,
  formatMl,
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
import { formatDate } from "@/lib/supabase";
import type { EvolutionEntry, Profile } from "@/lib/types";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Área Saúde em Minha jornada (Lote 5): água do dia, IMC ligado à
 * evolução, vácuo com cronômetro e calculadora de calorias/macros.
 * Só depois do consentimento específico de dado de saúde. Tudo privado:
 * sem botão de compartilhar (compartilhar, só publicando por vontade
 * própria no feed/evolução). Sem diagnóstico, prescrição ou promessa.
 */

interface HealthViewProps {
  me: Profile;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onOpenEvolution: () => void;
  onOpenPrograms: () => void;
  onOpenShop: () => void;
}

function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

export default function HealthView({ me, onNotice, onError, onOpenEvolution, onOpenPrograms, onOpenShop }: HealthViewProps) {
  const [consent, setConsent] = useState<HealthConsentStatus | null>(null);
  const [profile, setProfile] = useState<HealthProfile | null>(null);
  const [waterLogs, setWaterLogs] = useState<WaterLog[]>([]);
  const [vacuumSessions, setVacuumSessions] = useState<VacuumSession[]>([]);
  const [evolution, setEvolution] = useState<EvolutionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [understood, setUnderstood] = useState(false);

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

  async function accept() {
    if (!understood) {
      onError("Confirme que você leu e entendeu como seus dados de saúde serão tratados.");
      return;
    }
    setBusy(true);
    try {
      await acceptHealthConsent();
      onNotice("Consentimento de saúde registrado. Bem-vindo(a) à sua área Saúde — tudo privado, só seu.");
      setLoading(true);
      await loadAll();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading || consent === null) return <Loading text="Carregando sua área Saúde..." />;

  if (consent.state === "unavailable") {
    return (
      <Empty title="Área Saúde indisponível no momento">
        <p>
          O banco de dados ainda não liberou as ferramentas de saúde. Nada foi
          coletado. Tente de novo em instantes; se continuar, avise a Movah.
        </p>
      </Empty>
    );
  }

  if (consent.state !== "active") {
    return (
      <div className="list">
        <section className="card panel">
          <h1><Icon name="activity" size={24} /> Saúde</h1>
          <p>
            Ferramentas para acompanhar sua rotina: <strong>água do dia</strong>,{" "}
            <strong>IMC</strong> ligado à sua evolução, <strong>vácuo</strong> com
            cronômetro e <strong>calculadora de calorias e macros</strong>.
          </p>
          <h2>Antes de começar: seu consentimento</h2>
          <p>
            Dado de saúde é <strong>dado sensível</strong> pela LGPD, então ele só é
            guardado com a sua autorização específica — separada do aceite geral
            da Movah. Leia com calma:
          </p>
          <ul className="health-consent-list">
            <li><strong>Para quê:</strong> só para as ferramentas funcionarem para você (registrar água e vácuo, calcular IMC e calorias).</li>
            <li><strong>O que guarda:</strong> altura, idade, sexo usado na fórmula, meta de água, nível de atividade, objetivo, registros de água e sessões de vácuo. O peso vem da sua evolução, que você já registra.</li>
            <li><strong>Quem vê: só você.</strong> Fica em área privada própria, fora do perfil público. A administração da Movah <strong>não vê seus dados de saúde individuais</strong>, nem pelo painel, nem pela API. Não usamos dado de saúde para propaganda.</li>
            <li><strong>Sem diagnóstico nem prescrição:</strong> os números são estimativas declaradas (a fórmula aparece na tela) e não substituem profissional de saúde.</li>
            <li><strong>Você manda:</strong> pode exportar tudo junto com seus dados, apagar os dados de saúde sem excluir a conta e revogar este consentimento quando quiser em Configurações ou aqui na Saúde. Revogar para a coleta na hora; você escolhe apagar ou manter o que já foi guardado.</li>
            <li><strong>Excluir a conta apaga também a Saúde.</strong> Nada é compartilhado automaticamente: compartilhar, só se você publicar por vontade própria.</li>
          </ul>
          {consent.state === "revoked" && (
            <p className="notice">
              Você revogou o consentimento de saúde em {formatDate(consent.consent.revoked_at)}.
              A coleta está parada. Para voltar a usar as ferramentas, aceite de novo abaixo.
            </p>
          )}
          <label className="checkbox">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            <span>Li e entendo: autorizo a Movah a guardar meus dados de saúde só para as ferramentas acima, visíveis só para mim, e sei que posso revogar e apagar quando quiser.</span>
          </label>
          <button type="button" className="btn" disabled={busy || !understood} onClick={() => void accept()}>
            <Icon name="checkCircle" size={19} />{busy ? "Registrando..." : "Aceito e quero usar a área Saúde"}
          </button>
          <p className="muted small">
            Sem aceitar, nenhuma ferramenta de saúde coleta nada — o resto da Movah
            continua funcionando normalmente.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="list">
      <section className="card panel">
        <h1><Icon name="activity" size={24} /> Saúde</h1>
        <p className="muted">
          Só você vê o que está aqui — a administração não lê seus dados de saúde.
          Os números são estimativas para acompanhar sua rotina, não diagnóstico
          nem prescrição. Em dúvida sobre sua saúde, procure um profissional.
        </p>
      </section>

      <HealthProfileCard
        me={me}
        profile={profile}
        latestWeightKg={latestWeight?.weight_kg ?? null}
        onSaved={setProfile}
        onNotice={onNotice}
        onError={onError}
      />

      <WaterCard
        me={me}
        profile={profile}
        logs={waterLogs}
        latestWeightKg={latestWeight?.weight_kg ?? null}
        onLogsChanged={setWaterLogs}
        onProfileSaved={setProfile}
        onNotice={onNotice}
        onError={onError}
      />

      <BmiCard
        profile={profile}
        evolution={evolution}
        latestWeight={latestWeight}
        onOpenEvolution={onOpenEvolution}
      />

      <VacuumCard
        me={me}
        sessions={vacuumSessions}
        onSessionsChanged={setVacuumSessions}
        onNotice={onNotice}
        onError={onError}
      />

      <CaloriesCard
        profile={profile}
        latestWeightKg={latestWeight?.weight_kg ?? null}
        onOpenPrograms={onOpenPrograms}
        onOpenShop={onOpenShop}
      />

      <section className="card panel">
        <h2><Icon name="lock" size={20} /> Seus dados de saúde</h2>
        <p className="muted">
          Consentimento aceito em {formatDate(consent.consent.accepted_at)} (versão {consent.consent.version}).
          A exportação em Configurações inclui a Saúde. Aqui você pode apagar os
          dados ou revogar o consentimento — revogar para a coleta na hora.
        </p>
        <HealthPrivacyControls
          onNotice={onNotice}
          onError={onError}
          onChanged={() => { setLoading(true); void loadAll(); }}
        />
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function HealthProfileCard({
  me, profile, latestWeightKg, onSaved, onNotice, onError,
}: {
  me: Profile;
  profile: HealthProfile | null;
  latestWeightKg: number | null;
  onSaved: (p: HealthProfile) => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [form, setForm] = useState({
    height_cm: profile?.height_cm ? String(profile.height_cm) : "",
    age_years: profile?.age_years ? String(profile.age_years) : "",
    sex_for_formula: (profile?.sex_for_formula ?? "") as SexForFormula | "",
    water_goal_ml: String(profile?.water_goal_ml ?? 2000),
    activity_level: (profile?.activity_level ?? "light") as ActivityLevel,
    calorie_goal: (profile?.calorie_goal ?? "maintain") as CalorieGoal,
  });
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const height = form.height_cm ? Number(form.height_cm) : null;
    const age = form.age_years ? Number(form.age_years) : null;
    const goal = Number(form.water_goal_ml);
    if (height !== null && (height < 100 || height > 250)) {
      onError("Altura fora do esperado: informe entre 100 e 250 cm, ou deixe em branco.");
      return;
    }
    if (age !== null && (age < 18 || age > 120)) {
      onError("A Movah é só para maiores de 18 anos: informe sua idade entre 18 e 120, ou deixe em branco.");
      return;
    }
    if (!goal || goal < 500 || goal > 8000) {
      onError("Meta de água entre 500 ml e 8 L por dia.");
      return;
    }
    setBusy(true);
    try {
      const saved = await saveHealthProfile(me.id, {
        height_cm: height,
        age_years: age,
        sex_for_formula: form.sex_for_formula || null,
        water_goal_ml: goal,
        activity_level: form.activity_level,
        calorie_goal: form.calorie_goal,
      });
      onSaved(saved);
      onNotice("Dados de saúde salvos — privados, só seus.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card panel">
      <h2>Seus dados para os cálculos</h2>
      <p className="muted">
        Ficam só na área Saúde, nunca no perfil público. Preencha o que quiser:
        altura libera o IMC; idade, sexo e atividade liberam a calculadora de
        calorias. {latestWeightKg
          ? `Peso atual vem da evolução: ${latestWeightKg} kg.`
          : "Registre seu peso na Evolução para o IMC e as calorias usarem o peso mais recente."}
      </p>
      <form className="form" onSubmit={submit}>
        <div className="form-row">
          <label>Altura (cm)
            <input type="number" step="0.1" min="100" max="250" value={form.height_cm}
              onChange={(e) => setForm({ ...form, height_cm: e.target.value })} placeholder="Ex.: 172" />
          </label>
          <label>Idade (anos)
            <input type="number" min="18" max="120" value={form.age_years}
              onChange={(e) => setForm({ ...form, age_years: e.target.value })} placeholder="Ex.: 30" />
          </label>
        </div>
        <div className="form-row">
          <label>Sexo usado na fórmula de calorias
            <select value={form.sex_for_formula}
              onChange={(e) => setForm({ ...form, sex_for_formula: e.target.value as SexForFormula | "" })}>
              <option value="">Prefiro não informar agora</option>
              <option value="female">Feminino</option>
              <option value="male">Masculino</option>
            </select>
          </label>
          <label>Meta de água por dia (ml)
            <input type="number" step="50" min="500" max="8000" required value={form.water_goal_ml}
              onChange={(e) => setForm({ ...form, water_goal_ml: e.target.value })} />
          </label>
        </div>
        <div className="form-row">
          <label>Nível de atividade
            <select value={form.activity_level}
              onChange={(e) => setForm({ ...form, activity_level: e.target.value as ActivityLevel })}>
              {(Object.entries(ACTIVITY_FACTORS) as Array<[ActivityLevel, { label: string }]>).map(([key, value]) => (
                <option key={key} value={key}>{value.label}</option>
              ))}
            </select>
          </label>
          <label>Objetivo na calculadora
            <select value={form.calorie_goal}
              onChange={(e) => setForm({ ...form, calorie_goal: e.target.value as CalorieGoal })}>
              <option value="maintain">Manter o peso</option>
              <option value="lose">Perder peso</option>
              <option value="gain">Ganhar peso/massa</option>
            </select>
          </label>
        </div>
        <button className="btn" disabled={busy}>{busy ? "Salvando..." : "Salvar meus dados"}</button>
      </form>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function WaterCard({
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
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const goal = profile?.water_goal_ml ?? 2000;
  const todayKey = localDayKey(new Date());
  const todayLogs = logs.filter((log) => localDayKey(new Date(log.logged_at)) === todayKey);
  const todayTotal = todayLogs.reduce((sum, log) => sum + log.amount_ml, 0);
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
        label: offset === 0 ? "Hoje" : day.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", ""),
        total: logs
          .filter((log) => localDayKey(new Date(log.logged_at)) === key)
          .reduce((sum, log) => sum + log.amount_ml, 0),
      });
    }
    return days;
  }, [logs]);
  const maxDay = Math.max(goal, ...last7.map((day) => day.total), 1);

  async function add(amountMl: number) {
    if (!amountMl || amountMl < 10 || amountMl > 5000) {
      onError("Informe entre 10 ml e 5 L por registro.");
      return;
    }
    setBusy(true);
    try {
      const log = await addWaterLog(me.id, amountMl);
      onLogsChanged([...logs, log]);
      setCustom("");
      onNotice(`+${formatMl(amountMl)} registrados. Hoje: ${formatMl(todayTotal + amountMl)} de ${formatMl(goal)}.`);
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
      onNotice(`Registro de ${formatMl(last.amount_ml)} desfeito.`);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function applySuggestion() {
    if (!suggestion) return;
    setBusy(true);
    try {
      const saved = await saveHealthProfile(me.id, { water_goal_ml: suggestion });
      onProfileSaved(saved);
      onNotice(`Meta de água atualizada para ${formatMl(suggestion)} por dia. Você pode mudar quando quiser nos dados acima.`);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card panel">
      <h2><Icon name="droplet" size={20} /> Água do dia</h2>
      <div className="health-big-number" aria-live="polite">
        {formatMl(todayTotal)} <span className="muted">de {formatMl(goal)} ({percent}%)</span>
      </div>
      <div className="health-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso da água de hoje">
        <div className="health-progress-fill" style={{ width: `${percent}%` }} />
      </div>
      {todayTotal >= goal && <p className="success">Meta de hoje alcançada. Continue ouvindo seu corpo — sem exagero.</p>}
      <div className="row" style={{ flexWrap: "wrap" }}>
        {[200, 300, 500].map((amount) => (
          <button key={amount} type="button" className="btn secondary" disabled={busy} onClick={() => void add(amount)}>
            <Icon name="plus" size={17} />{amount} ml
          </button>
        ))}
        <button type="button" className="btn secondary" disabled={busy || todayLogs.length === 0} onClick={() => void undoLast()}>
          <Icon name="refresh" size={17} />Desfazer último
        </button>
      </div>
      <form className="row health-inline-form" onSubmit={(e) => { e.preventDefault(); void add(Number(custom)); }}>
        <label className="grow">Outro valor (ml)
          <input type="number" min="10" max="5000" step="10" value={custom}
            onChange={(e) => setCustom(e.target.value)} placeholder="Ex.: 350" />
        </label>
        <button className="btn" disabled={busy || !custom}>Registrar</button>
      </form>
      {suggestion !== null && suggestion !== goal && (
        <p className="muted">
          Sugestão pelo seu peso da evolução ({latestWeightKg} kg × 35 ml/kg):{" "}
          <strong>{formatMl(suggestion)}/dia</strong>. É uma estimativa geral, não
          prescrição — calor, treino e sua saúde mudam a necessidade.{" "}
          <button type="button" className="btn secondary small" disabled={busy} onClick={() => void applySuggestion()}>
            Usar essa meta
          </button>
        </p>
      )}
      <h3>Últimos 7 dias</h3>
      <div className="health-history" aria-label="Histórico de água dos últimos 7 dias">
        {last7.map((day) => (
          <div className="health-history-day" key={day.key}>
            <div className="health-history-bar-wrap">
              <div
                className={`health-history-bar${day.total >= goal ? " reached" : ""}`}
                style={{ height: `${Math.max(4, Math.round((day.total / maxDay) * 100))}%` }}
                title={`${day.label}: ${formatMl(day.total)}`}
              />
            </div>
            <span className="health-history-label">{day.label}</span>
            <span className="health-history-value">{formatMl(day.total)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function BmiCard({
  profile, evolution, latestWeight, onOpenEvolution,
}: {
  profile: HealthProfile | null;
  evolution: EvolutionEntry[];
  latestWeight: EvolutionEntry | null;
  onOpenEvolution: () => void;
}) {
  const height = profile?.height_cm ?? null;
  const current = latestWeight?.weight_kg && height
    ? calculateBmi(latestWeight.weight_kg, height)
    : null;
  const history = height
    ? evolution.filter((entry) => entry.weight_kg).slice(-8).reverse()
    : [];

  return (
    <section className="card panel">
      <h2><Icon name="chart" size={20} /> IMC (índice de massa corporal)</h2>
      {!height || !latestWeight?.weight_kg ? (
        <>
          <p className="muted">
            Para calcular, a Movah usa sua <strong>altura da área Saúde</strong> e o{" "}
            <strong>peso mais recente da sua evolução</strong>.
            {!height && " Falta sua altura nos dados acima."}
            {!latestWeight?.weight_kg && " Falta um registro de peso na evolução."}
          </p>
          {!latestWeight?.weight_kg && (
            <button type="button" className="btn secondary" onClick={onOpenEvolution}>
              <Icon name="chart" size={18} />Registrar peso na evolução
            </button>
          )}
        </>
      ) : (
        <>
          <div className="health-big-number">
            {current!.bmi.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}
            <span className="muted"> faixa {current!.rangeLabel}</span>
          </div>
          <p className="muted">
            Peso {latestWeight.weight_kg} kg ({formatDate(latestWeight.recorded_on)}) ÷
            altura {height} cm ao quadrado.
          </p>
          {history.length > 1 && (
            <>
              <h3>Histórico pelos pesos da evolução</h3>
              <div className="list">
                {history.map((entry) => {
                  const result = calculateBmi(entry.weight_kg!, height);
                  return (
                    <div className="list-item" key={entry.id}>
                      <span className="grow">{formatDate(entry.recorded_on)} · {entry.weight_kg} kg</span>
                      <span className="badge">IMC {result.bmi.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
      <p className="notice">
        O IMC é uma <strong>estimativa populacional</strong> (faixas da OMS para
        adultos): ele <strong>não é diagnóstico</strong> e{" "}
        <strong>não distingue músculo de gordura</strong> — quem treina pode ter
        IMC alto com pouca gordura. Para avaliar sua saúde de verdade, procure
        um profissional.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */

type VacuumPhase = "idle" | "hold" | "rest" | "done";

function VacuumCard({
  me, sessions, onSessionsChanged, onNotice, onError,
}: {
  me: Profile;
  sessions: VacuumSession[];
  onSessionsChanged: (sessions: VacuumSession[]) => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [holdTarget, setHoldTarget] = useState(15);
  const [restTarget, setRestTarget] = useState(30);
  const [setsTarget, setSetsTarget] = useState(3);
  const [phase, setPhase] = useState<VacuumPhase>("idle");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [setsDone, setSetsDone] = useState(0);
  const [totalHold, setTotalHold] = useState(0);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const savedRef = useRef(false);

  const saveSession = useCallback(async (total: number, sets: number) => {
    if (total <= 0 || savedRef.current) return;
    savedRef.current = true;
    setBusy(true);
    try {
      const session = await addVacuumSession(me.id, total, sets, holdTarget);
      onSessionsChanged([session, ...sessions]);
      onNotice(`Sessão de vácuo salva: ${formatDuration(total)} segurando em ${sets} série(s).`);
    } catch (err) {
      savedRef.current = false;
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [me.id, holdTarget, sessions, onSessionsChanged, onNotice, onError]);

  // Cronômetro: 1 tick por segundo enquanto estiver rodando.
  useEffect(() => {
    if (!running || phase === "idle" || phase === "done") return;
    const timer = window.setInterval(() => {
      if (phase === "hold") setTotalHold((value) => value + 1);
      if (secondsLeft > 1) {
        setSecondsLeft(secondsLeft - 1);
        return;
      }
      if (phase === "hold") {
        const nextSets = setsDone + 1;
        setSetsDone(nextSets);
        if (nextSets >= setsTarget) {
          setPhase("done");
          setRunning(false);
          setSecondsLeft(0);
        } else {
          setPhase("rest");
          setSecondsLeft(restTarget);
        }
      } else {
        setPhase("hold");
        setSecondsLeft(holdTarget);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, phase, secondsLeft, setsDone, setsTarget, holdTarget, restTarget]);

  // Terminou todas as séries: salva sozinho, uma vez.
  useEffect(() => {
    if (phase === "done") void saveSession(totalHold, setsDone);
  }, [phase, totalHold, setsDone, saveSession]);

  function start() {
    savedRef.current = false;
    setSetsDone(0);
    setTotalHold(0);
    setPhase("hold");
    setSecondsLeft(holdTarget);
    setRunning(true);
  }

  function reset() {
    setPhase("idle");
    setRunning(false);
    setSecondsLeft(0);
    setSetsDone(0);
    setTotalHold(0);
    savedRef.current = false;
  }

  async function finishEarly() {
    setRunning(false);
    await saveSession(totalHold, setsDone);
    reset();
  }

  async function removeSession(session: VacuumSession) {
    if (!window.confirm("Excluir esta sessão de vácuo do histórico?")) return;
    try {
      await deleteVacuumSession(session.id);
      onSessionsChanged(sessions.filter((row) => row.id !== session.id));
      onNotice("Sessão excluída.");
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  const inSession = phase === "hold" || phase === "rest";

  return (
    <section className="card panel">
      <h2><Icon name="timer" size={20} /> Vácuo (stomach vacuum)</h2>
      <p className="muted">
        Como fazer, de forma segura: expire o ar, puxe o umbigo para dentro e
        para cima como se quisesse encostar nas costas, segure sem forçar a
        respiração e solte devagar. Comece com tempos curtos, em pé ou deitado,
        e aumente aos poucos.
      </p>
      <p className="notice">
        <strong>Não faça</strong> se estiver grávida, com hérnia, pressão alta não
        controlada, refluxo importante, dor abdominal ou pós-cirurgia recente —
        nesses casos, só com liberação de profissional de saúde.{" "}
        <strong>Pare na hora</strong> se sentir tontura, falta de ar, dor ou
        mal-estar, e procure um profissional se persistir. Isto é orientação
        geral de exercício, não diagnóstico nem tratamento.
      </p>

      {!inSession && phase !== "done" && (
        <div className="form">
          <div className="form-row">
            <label>Segurar por série (segundos)
              <input type="number" min="3" max="120" value={holdTarget}
                onChange={(e) => setHoldTarget(Math.max(3, Math.min(120, Number(e.target.value) || 15)))} />
            </label>
            <label>Descanso entre séries (segundos)
              <input type="number" min="5" max="180" value={restTarget}
                onChange={(e) => setRestTarget(Math.max(5, Math.min(180, Number(e.target.value) || 30)))} />
            </label>
          </div>
          <label>Séries
            <input type="number" min="1" max="20" value={setsTarget}
              onChange={(e) => setSetsTarget(Math.max(1, Math.min(20, Number(e.target.value) || 3)))} />
          </label>
          <button type="button" className="btn" onClick={start} disabled={busy}>
            <Icon name="play" size={18} />Começar sessão
          </button>
        </div>
      )}

      {inSession && (
        <div className="health-timer" aria-live="polite">
          <div className="health-timer-phase">
            {phase === "hold" ? "Segure o vácuo" : "Solte e respire"}
          </div>
          <div className="health-timer-count">{secondsLeft}s</div>
          <p className="muted">
            Série {Math.min(setsDone + 1, setsTarget)} de {setsTarget} ·
            tempo segurando até agora: {formatDuration(totalHold)}
          </p>
          <div className="row" style={{ flexWrap: "wrap", justifyContent: "center" }}>
            <button type="button" className="btn secondary" onClick={() => setRunning((value) => !value)}>
              <Icon name={running ? "pause" : "play"} size={18} />{running ? "Pausar" : "Continuar"}
            </button>
            <button type="button" className="btn" disabled={busy || totalHold === 0} onClick={() => void finishEarly()}>
              <Icon name="check" size={18} />Encerrar e salvar
            </button>
            <button type="button" className="btn danger" disabled={busy} onClick={reset}>
              Descartar
            </button>
          </div>
        </div>
      )}

      {phase === "done" && (
        <div className="health-timer">
          <div className="health-timer-phase">Sessão completa</div>
          <p className="muted">
            {setsDone} série(s) · {formatDuration(totalHold)} segurando no total.
            {busy ? " Salvando..." : " Salvo no seu histórico privado."}
          </p>
          <button type="button" className="btn secondary" onClick={reset}>Nova sessão</button>
        </div>
      )}

      {sessions.length > 0 && (
        <>
          <h3>Histórico de sessões</h3>
          <div className="list">
            {sessions.slice(0, 10).map((session) => (
              <div className="list-item" key={session.id}>
                <span className="grow">
                  {formatDate(session.performed_at)} · {formatDuration(session.total_hold_seconds)} segurando · {session.sets_completed} série(s)
                </span>
                <button type="button" className="btn secondary small" aria-label="Excluir sessão de vácuo"
                  onClick={() => void removeSession(session)}>
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */

function CaloriesCard({
  profile, latestWeightKg, onOpenPrograms, onOpenShop,
}: {
  profile: HealthProfile | null;
  latestWeightKg: number | null;
  onOpenPrograms: () => void;
  onOpenShop: () => void;
}) {
  const [weight, setWeight] = useState(latestWeightKg ? String(latestWeightKg) : "");
  const weightKg = Number(weight);
  const ready = Boolean(
    profile?.sex_for_formula && profile?.height_cm && profile?.age_years && weightKg >= 20 && weightKg <= 500,
  );
  const estimate = ready
    ? estimateCalories({
        sex: profile!.sex_for_formula!,
        weightKg,
        heightCm: profile!.height_cm!,
        ageYears: profile!.age_years!,
        activity: profile!.activity_level,
        goal: profile!.calorie_goal,
      })
    : null;
  const goalLabel =
    profile?.calorie_goal === "lose" ? "perder peso"
    : profile?.calorie_goal === "gain" ? "ganhar peso/massa"
    : "manter o peso";

  return (
    <section className="card panel">
      <h2><Icon name="flame" size={20} /> Calorias e macros (estimativa)</h2>
      <p className="muted">
        Conta pela fórmula <strong>Mifflin-St Jeor</strong> (taxa metabólica basal
        a partir de peso, altura, idade e sexo), multiplicada pelo seu nível de
        atividade. O peso abaixo vem da evolução e você pode ajustar só para
        esta conta — o ajuste não é salvo.
      </p>
      <label>Peso para esta conta (kg)
        <input type="number" step="0.1" min="20" max="500" value={weight}
          onChange={(e) => setWeight(e.target.value)} placeholder="Ex.: 72,5" />
      </label>
      {!ready ? (
        <p className="muted">
          Para estimar, preencha nos dados acima: altura, idade, sexo usado na
          fórmula, atividade e objetivo — e informe um peso válido.
        </p>
      ) : (
        <>
          <div className="health-calorie-grid">
            <div className="health-calorie-box">
              <span className="muted small">Taxa metabólica basal (TMB)</span>
              <strong>{estimate!.bmr.toLocaleString("pt-BR")} kcal/dia</strong>
            </div>
            <div className="health-calorie-box">
              <span className="muted small">Gasto total estimado (TDEE)</span>
              <strong>{estimate!.tdee.toLocaleString("pt-BR")} kcal/dia</strong>
            </div>
            <div className="health-calorie-box highlight">
              <span className="muted small">Faixa estimada para {goalLabel}</span>
              <strong>
                {estimate!.targetMin.toLocaleString("pt-BR")} a {estimate!.targetMax.toLocaleString("pt-BR")} kcal/dia
              </strong>
            </div>
          </div>
          <p>
            Macros estimados no meio da faixa (proteína 30%, gordura 25%,
            carboidrato 45% das calorias):{" "}
            <strong>{estimate!.proteinG} g de proteína</strong>,{" "}
            <strong>{estimate!.fatG} g de gordura</strong> e{" "}
            <strong>{estimate!.carbsG} g de carboidrato</strong> por dia.
          </p>
          {profile?.calorie_goal === "lose" && estimate!.targetMin < estimate!.bmr && (
            <p className="notice">
              Atenção: o começo desta faixa fica abaixo da sua taxa basal estimada.
              Comer muito abaixo do gasto pode fazer mal — não siga faixa agressiva
              sem acompanhamento profissional.
            </p>
          )}
        </>
      )}
      <p className="notice">
        Isto é uma <strong>estimativa</strong>, não prescrição de dieta: a conta não
        conhece seu histórico, exames nem rotina, e <strong>não substitui
        nutricionista ou médico</strong>. Nenhum número aqui promete resultado.
      </p>
      <p className="muted">
        Quer acompanhamento de verdade? Veja os programas e produtos oficiais da
        Movah, vendidos só pelo dono da plataforma — sem promessa de resultado,
        como manda a lei.
      </p>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button type="button" className="btn secondary" onClick={onOpenPrograms}>
          <Icon name="dumbbell" size={18} />Ver programas
        </button>
        <button type="button" className="btn secondary" onClick={onOpenShop}>
          <Icon name="shop" size={18} />Ver loja
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

/** Revogar consentimento / apagar dados de saúde (Saúde e Configurações). */
export function HealthPrivacyControls({
  onNotice, onError, onChanged,
}: {
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onChanged?: () => void;
}) {
  const [busy, setBusy] = useState(false);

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

  return (
    <div className="row" style={{ flexWrap: "wrap" }}>
      <button
        type="button" className="btn secondary" disabled={busy}
        onClick={() => void run(
          () => revokeHealthConsent(false),
          "Revogar o consentimento de saúde? A coleta para na hora e as ferramentas fecham. Os dados já guardados ficam privados, só seus, e você pode exportar ou apagar depois.",
          "Consentimento de saúde revogado. A coleta parou; seus dados guardados continuam privados.",
        )}
      >
        Revogar consentimento (manter dados)
      </button>
      <button
        type="button" className="btn danger" disabled={busy}
        onClick={() => void run(
          () => revokeHealthConsent(true),
          "Revogar e APAGAR todos os seus dados de saúde (perfil de saúde, água e vácuo)? Não dá para recuperar.",
          "Consentimento revogado e dados de saúde apagados.",
        )}
      >
        Revogar e apagar meus dados de saúde
      </button>
      <button
        type="button" className="btn danger" disabled={busy}
        onClick={() => void run(
          () => deleteMyHealthData(),
          "Apagar todos os seus dados de saúde (perfil de saúde, água e vácuo), sem excluir sua conta? Não dá para recuperar. O consentimento continua ativo para você recomeçar do zero.",
          "Dados de saúde apagados. Sua conta continua ativa.",
        )}
      >
        Apagar dados de saúde (sem excluir a conta)
      </button>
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
      <h2><Icon name="activity" size={20} /> Saúde e consentimento</h2>
      {status === null ? (
        <p className="muted">Carregando status da área Saúde...</p>
      ) : status.state === "active" ? (
        <>
          <p className="muted">
            Consentimento de saúde <strong>ativo</strong> desde {formatDate(status.consent.accepted_at)}{" "}
            (versão {status.consent.version}). Só você vê seus dados de saúde; a
            administração não lê dados individuais. A exportação acima inclui a Saúde.
          </p>
          <div className="row" style={{ flexWrap: "wrap", marginBottom: "0.8rem" }}>
            <button type="button" className="btn secondary" onClick={onOpenHealth}>
              <Icon name="activity" size={18} />Abrir área Saúde
            </button>
          </div>
          <HealthPrivacyControls onNotice={onNotice} onError={onError} onChanged={() => void load()} />
        </>
      ) : status.state === "revoked" ? (
        <>
          <p className="muted">
            Consentimento de saúde <strong>revogado</strong> em {formatDate(status.consent.revoked_at)}.
            A coleta está parada. Se ainda houver dados guardados, você pode
            exportar acima ou apagar aqui.
          </p>
          <div className="row" style={{ flexWrap: "wrap", marginBottom: "0.8rem" }}>
            <button type="button" className="btn secondary" onClick={onOpenHealth}>
              <Icon name="activity" size={18} />Abrir área Saúde
            </button>
          </div>
          <HealthPrivacyControls onNotice={onNotice} onError={onError} onChanged={() => void load()} />
        </>
      ) : (
        <>
          <p className="muted">
            Você ainda não usa a área Saúde (água, IMC, vácuo e calorias). Nada de
            saúde é coletado sem o seu consentimento específico, dado na própria
            área Saúde em Minha jornada.
          </p>
          <button type="button" className="btn secondary" onClick={onOpenHealth}>
            <Icon name="activity" size={18} />Conhecer a área Saúde
          </button>
        </>
      )}
    </section>
  );
}

import { getSupabase } from "@/lib/supabase";

/**
 * Área Saúde (Lote 5). Dado de saúde é sensível (LGPD): fica em tabelas
 * privadas próprias (health_*), só do dono — a administração não lê
 * dado individual. Coleta só com consentimento específico ativo; o
 * banco também barra escrita sem aceite vigente (RLS).
 * Nada aqui diagnostica, prescreve ou promete resultado: são
 * estimativas declaradas, com a fórmula/fonte mostradas na tela.
 */

/** Versão vigente do consentimento de saúde. Subiu a versão, pede aceite de novo. */
export const HEALTH_CONSENT_VERSION = "2026-12-21.1";

export interface HealthConsent {
  user_id: string;
  version: string;
  accepted_at: string;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

export type SexForFormula = "female" | "male";
export type ActivityLevel = "sedentary" | "light" | "moderate" | "active" | "very_active";
export type CalorieGoal = "maintain" | "lose" | "gain";

export interface HealthProfile {
  user_id: string;
  height_cm: number | null;
  /** Legado: idade digitada uma vez (não envelhece sozinha). */
  age_years: number | null;
  /** Ano de nascimento: a idade da conta se atualiza sozinha. */
  birth_year: number | null;
  sex_for_formula: SexForFormula | null;
  water_goal_ml: number;
  activity_level: ActivityLevel;
  calorie_goal: CalorieGoal;
  created_at: string;
  updated_at: string;
}

export interface WaterLog {
  id: string;
  user_id: string;
  amount_ml: number;
  logged_at: string;
  created_at: string;
}

export interface VacuumSession {
  id: string;
  user_id: string;
  total_hold_seconds: number;
  sets_completed: number;
  hold_seconds_target: number | null;
  performed_at: string;
  created_at: string;
}

export type HealthConsentStatus =
  | { state: "active"; consent: HealthConsent }
  | { state: "revoked"; consent: HealthConsent }
  | { state: "missing" }
  | { state: "unavailable" };

export async function loadHealthConsent(userId: string): Promise<HealthConsentStatus> {
  const { data, error } = await getSupabase()
    .from("health_consents")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.warn("Consentimento de saúde indisponível no banco:", error.message);
    return { state: "unavailable" };
  }
  if (!data) return { state: "missing" };
  const consent = data as HealthConsent;
  if (consent.revoked_at) return { state: "revoked", consent };
  if (consent.version !== HEALTH_CONSENT_VERSION) return { state: "missing" };
  return { state: "active", consent };
}

export async function acceptHealthConsent(): Promise<HealthConsent> {
  const { data, error } = await getSupabase().rpc("accept_health_consent", {
    p_version: HEALTH_CONSENT_VERSION,
  });
  if (error) throw new Error(error.message);
  return data as HealthConsent;
}

export async function revokeHealthConsent(deleteData: boolean): Promise<void> {
  const { error } = await getSupabase().rpc("revoke_health_consent", {
    p_delete_data: deleteData,
  });
  if (error) throw new Error(error.message);
}

export async function deleteMyHealthData(): Promise<void> {
  const { error } = await getSupabase().rpc("delete_my_health_data");
  if (error) throw new Error(error.message);
}

export async function loadHealthProfile(userId: string): Promise<HealthProfile | null> {
  const { data, error } = await getSupabase()
    .from("health_profiles")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as HealthProfile | null) ?? null;
}

export async function saveHealthProfile(
  userId: string,
  values: Partial<Omit<HealthProfile, "user_id" | "created_at" | "updated_at">>,
): Promise<HealthProfile> {
  const { data, error } = await getSupabase()
    .from("health_profiles")
    .upsert({ user_id: userId, ...values, updated_at: new Date().toISOString() })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as HealthProfile;
}

/** Início do dia local (fuso do aparelho), para água/histórico baterem com o relógio da pessoa. */
export function startOfLocalDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function localDayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export async function loadWaterLogsSince(userId: string, since: Date): Promise<WaterLog[]> {
  const { data, error } = await getSupabase()
    .from("health_water_logs")
    .select("*")
    .eq("user_id", userId)
    .gte("logged_at", since.toISOString())
    .order("logged_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as WaterLog[];
}

export async function addWaterLog(userId: string, amountMl: number): Promise<WaterLog> {
  const { data, error } = await getSupabase()
    .from("health_water_logs")
    .insert({ user_id: userId, amount_ml: amountMl })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as WaterLog;
}

export async function deleteWaterLog(id: string): Promise<void> {
  const { error } = await getSupabase().from("health_water_logs").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function loadVacuumSessions(userId: string, limit = 20): Promise<VacuumSession[]> {
  const { data, error } = await getSupabase()
    .from("health_vacuum_sessions")
    .select("*")
    .eq("user_id", userId)
    .order("performed_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as VacuumSession[];
}

export async function addVacuumSession(
  userId: string,
  totalHoldSeconds: number,
  setsCompleted: number,
  holdSecondsTarget: number,
): Promise<VacuumSession> {
  const { data, error } = await getSupabase()
    .from("health_vacuum_sessions")
    .insert({
      user_id: userId,
      total_hold_seconds: totalHoldSeconds,
      sets_completed: setsCompleted,
      hold_seconds_target: holdSecondsTarget,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as VacuumSession;
}

export async function deleteVacuumSession(id: string): Promise<void> {
  const { error } = await getSupabase().from("health_vacuum_sessions").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/* ------------------------------------------------------------------ */
/* Estimativas declaradas (fórmula/fonte sempre mostradas na tela)     */
/* ------------------------------------------------------------------ */

/** Sugestão de água: 35 ml por kg de peso. Estimativa geral, não prescrição. */
export function suggestedWaterGoalMl(weightKg: number): number {
  return Math.min(8000, Math.max(500, Math.round((weightKg * 35) / 100) * 100));
}

export interface BmiResult {
  bmi: number;
  rangeLabel: string;
}

/** IMC = peso / altura². Faixas populacionais da OMS para adultos. */
export function calculateBmi(weightKg: number, heightCm: number): BmiResult {
  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  const rangeLabel =
    bmi < 18.5 ? "Abaixo de 18,5"
    : bmi < 25 ? "18,5 a 24,9"
    : bmi < 30 ? "25 a 29,9"
    : "30 ou mais";
  return { bmi, rangeLabel };
}

export const ACTIVITY_FACTORS: Record<ActivityLevel, { label: string; factor: number }> = {
  sedentary: { label: "Sedentário (pouco ou nenhum exercício)", factor: 1.2 },
  light: { label: "Leve (exercício leve 1 a 3 dias/semana)", factor: 1.375 },
  moderate: { label: "Moderado (exercício moderado 3 a 5 dias/semana)", factor: 1.55 },
  active: { label: "Ativo (exercício intenso 6 a 7 dias/semana)", factor: 1.725 },
  very_active: { label: "Muito ativo (treino intenso + trabalho físico)", factor: 1.9 },
};

/** TMB por Mifflin-St Jeor. Peso em kg, altura em cm, idade em anos. */
export function basalMetabolicRate(
  sex: SexForFormula,
  weightKg: number,
  heightCm: number,
  ageYears: number,
): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears;
  return sex === "male" ? base + 5 : base - 161;
}

export interface CalorieEstimate {
  bmr: number;
  tdee: number;
  /** Piso de segurança aplicado (kcal/dia): nunca abaixo dele. */
  floor: number;
  /** true quando o piso segurou a faixa (déficit cortado). */
  floored: boolean;
  /** Faixa estimada para o objetivo escolhido (kcal/dia). */
  targetMin: number;
  targetMax: number;
  /** Macros estimados no meio da faixa: proteína 30%, gordura 25%, carboidrato 45%. */
  proteinG: number;
  fatG: number;
  carbsG: number;
}

export function estimateCalories(input: {
  sex: SexForFormula;
  weightKg: number;
  heightCm: number;
  ageYears: number;
  activity: ActivityLevel;
  goal: CalorieGoal;
}): CalorieEstimate {
  const bmr = basalMetabolicRate(input.sex, input.weightKg, input.heightCm, input.ageYears);
  const tdee = bmr * ACTIVITY_FACTORS[input.activity].factor;
  // Piso de segurança: a faixa nunca fica abaixo do gasto basal
  // (TMB) nem do mínimo absoluto comum (1.200 kcal feminino /
  // 1.500 masculino). Déficit que furaria o piso é cortado, não
  // recomendado — comer abaixo do basal sem acompanhamento faz mal.
  const floor = Math.max(bmr, input.sex === "female" ? 1200 : 1500);
  let [targetMin, targetMax] =
    input.goal === "lose" ? [tdee - 500, tdee - 300]
    : input.goal === "gain" ? [tdee + 250, tdee + 500]
    : [tdee - 100, tdee + 100];
  const floored = targetMin < floor;
  if (floored) {
    targetMin = floor;
    targetMax = Math.max(targetMax, floor);
  }
  const midpoint = (targetMin + targetMax) / 2;
  return {
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    floor: Math.round(floor),
    floored,
    targetMin: Math.round(targetMin),
    targetMax: Math.round(targetMax),
    proteinG: Math.round((midpoint * 0.3) / 4),
    fatG: Math.round((midpoint * 0.25) / 9),
    carbsG: Math.round((midpoint * 0.45) / 4),
  };
}

export function formatMl(ml: number): string {
  return ml >= 1000
    ? `${(ml / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} L`
    : `${ml} ml`;
}

export function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds}s`;
  return seconds === 0 ? `${minutes}min` : `${minutes}min ${seconds}s`;
}

/**
 * Combinação de números que não fecha (ex.: altura em metros
 * digitada como centímetro, peso trocado): devolve a explicação
 * simples pra tela, ou null quando está tudo plausível.
 */
export function implausibleBodyMessage(input: {
  weightKg: number;
  heightCm: number;
  ageYears?: number;
}): string | null {
  const { weightKg, heightCm, ageYears } = input;
  if (!(weightKg >= 20 && weightKg <= 500)) {
    return "Confira seu peso em quilos (ex.: 72). Esse número não parece um peso de adulto.";
  }
  if (!(heightCm >= 100 && heightCm <= 250)) {
    return "Confira sua altura em centímetros (ex.: 172 quer dizer 1,72 m).";
  }
  if (ageYears !== undefined && !(ageYears >= 18 && ageYears <= 120)) {
    return "Confira seu ano de nascimento: a Movah e as ferramentas de saúde são para maiores de 18 anos.";
  }
  const bmi = weightKg / ((heightCm / 100) ** 2);
  if (bmi < 12 || bmi > 70) {
    return "Peso e altura não combinam: um dos dois provavelmente foi digitado trocado. Confira os dois números e tente de novo.";
  }
  return null;
}

/** Idade aproximada a partir do ano de nascimento (sem guardar o dia). */
export function ageFromBirthYear(birthYear: number): number {
  return new Date().getFullYear() - birthYear;
}

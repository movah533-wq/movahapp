/**
 * Movah Game: tabela única de níveis. Os pontos vêm do banco
 * (soma das missões feitas); aqui mora só a escada divertida —
 * nome, faixa (bronze, prata, ouro com coroa, diamante, lenda)
 * e quantos pontos pra chegar em cada nível. No perfil aparece
 * só "Nível X" com o selo; a tabela completa fica no Movah Game.
 */

export type GameTier = "bronze" | "prata" | "ouro" | "diamante" | "lenda";

export interface GameLevel {
  level: number;
  name: string;
  /** Pontos totais pra chegar neste nível. */
  points: number;
  tier: GameTier;
}

export const GAME_TIER_LABEL: Record<GameTier, string> = {
  bronze: "Bronze",
  prata: "Prata",
  ouro: "Ouro",
  diamante: "Diamante",
  lenda: "Lenda",
};

export const GAME_LEVELS: GameLevel[] = [
  { level: 1, name: "Iniciante", points: 0, tier: "bronze" },
  { level: 2, name: "Guerreiro", points: 100, tier: "bronze" },
  { level: 3, name: "Big Strong", points: 250, tier: "bronze" },
  { level: 4, name: "Tanque", points: 450, tier: "prata" },
  { level: 5, name: "Fera do Treino", points: 700, tier: "prata" },
  { level: 6, name: "Monstro Gentil", points: 1000, tier: "prata" },
  { level: 7, name: "Majestade do Treino", points: 1400, tier: "ouro" },
  { level: 8, name: "Fúria Dourada", points: 1900, tier: "ouro" },
  { level: 9, name: "Titã", points: 2500, tier: "ouro" },
  { level: 10, name: "Diamante Bruto", points: 3300, tier: "diamante" },
  { level: 11, name: "Trono de Diamante", points: 4300, tier: "diamante" },
  { level: 12, name: "Mestre Supremo", points: 5500, tier: "diamante" },
  { level: 13, name: "Lenda da Movah", points: 7000, tier: "lenda" },
  { level: 14, name: "Mito Imortal", points: 9000, tier: "lenda" },
  { level: 15, name: "Lenda Eterna", points: 12000, tier: "lenda" },
];

export interface GameProgress {
  current: GameLevel;
  next: GameLevel | null;
  /** Pontos que faltam pro próximo nível (0 no último). */
  missing: number;
  /** 0..1 dentro do nível atual. */
  fraction: number;
}

export function gameLevelForPoints(totalPoints: number): GameLevel {
  let current = GAME_LEVELS[0];
  for (const level of GAME_LEVELS) {
    if (totalPoints >= level.points) current = level;
  }
  return current;
}

export function gameProgress(totalPoints: number): GameProgress {
  const current = gameLevelForPoints(totalPoints);
  const next = GAME_LEVELS.find((level) => level.level === current.level + 1) ?? null;
  if (!next) return { current, next: null, missing: 0, fraction: 1 };
  const span = next.points - current.points;
  const done = Math.max(0, totalPoints - current.points);
  return {
    current,
    next,
    missing: Math.max(0, next.points - totalPoints),
    fraction: span > 0 ? Math.min(1, done / span) : 1,
  };
}

/** Ícones que uma missão pode usar (prontas e do Admin). */
export const GAME_MISSION_ICONS = [
  "trophy", "droplet", "activity", "dumbbell", "moon", "apple",
  "timer", "flame", "globe", "heart", "music", "users",
  "eyeOff", "checkCircle", "crown", "game", "camera", "message", "play",
] as const;

export interface GameMission {
  id: string;
  title: string;
  description: string;
  points: number;
  icon: string;
  is_active: boolean;
  is_preset: boolean;
  sort_order: number;
  action_key?: string | null;
  created_at: string;
}

export interface GameCompletion {
  id: string;
  user_id: string;
  mission_id: string | null;
  mission_title: string;
  points_awarded: number;
  status: "accepted" | "completed";
  completion_date: string;
  proof_text: string | null;
  proof_photo_path: string | null;
  visibility: "private" | "public";
  completed_at: string | null;
  proof_expires_at: string | null;
  created_at: string;
}

export interface GameSummary {
  total_points: number;
  missions_done: number;
  today_done: number;
  today_points: number;
}

// Temas de cor da Movah: a pessoa escolhe a cor do fundo, dos
// cards, do perfil/feed, do menu e da barra superior. A escolha
// fica salva na conta (user_settings.theme) e neste aparelho
// (pra aplicar antes da tela pintar). Quem não mexer continua
// no visual Movah padrão. A paleta é derivada de uma cor base
// sempre em tons escuros, com texto claro de contraste alto —
// cor personalizada nunca quebra a leitura.

export type ThemePreset = { id: string; label: string; base: string };

export const THEME_PRESETS: ThemePreset[] = [
  { id: "movah", label: "Movah", base: "#7c3aed" },
  { id: "azul", label: "Azul", base: "#2563eb" },
  { id: "turquesa", label: "Turquesa", base: "#0d9488" },
  { id: "verde", label: "Verde", base: "#059669" },
  { id: "rosa", label: "Rosa", base: "#db2777" },
  { id: "vermelho", label: "Vermelho", base: "#dc2626" },
  { id: "laranja", label: "Laranja", base: "#ea580c" },
  { id: "grafite", label: "Grafite", base: "#475569" },
  { id: "preto", label: "Preto", base: "#000000" },
  { id: "branco", label: "Branco", base: "#ffffff" },
];

export const THEME_STORAGE_KEY = "movah-theme-choice";
export const THEME_VARS_KEY = "movah-theme-vars";

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s: s * 100, l: l * 100 };
}

const hsl = (h: number, s: number, l: number, a?: number) =>
  a === undefined
    ? `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(s)}% ${Math.round(l)}%)`
    : `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(s)}% ${Math.round(l)}% / ${a})`;

// Paleta escura derivada da cor base. Fundo e cards bem escuros,
// texto quase branco: contraste sempre alto, qualquer cor.
export function themeVars(base: string): Record<string, string> {
  const { h, s } = hexToHsl(base);
  const sat = Math.min(Math.max(s, 18), 70);
  return {
    "--bg": hsl(h, sat * 0.8, 4),
    "--bg-2": hsl(h, sat * 0.8, 7),
    "--card": hsl(h, sat * 0.75, 10),
    "--card-2": hsl(h, sat * 0.7, 15),
    "--text": hsl(h, 30, 97),
    "--muted": hsl(h, 32, 82),
    "--line": hsl(h, 70, 80, 0.18),
    "--accent": hsl(h, 85, 64),
    "--accent-2": hsl(h + 42, 90, 60),
    "--theme-deep": hsl(h, sat * 0.85, 6),
    "--theme-nav-a": hsl(h, sat * 0.8, 13),
    "--theme-nav-b": hsl(h, sat * 0.85, 7),
    "--theme-topbar": hsl(h, sat * 0.8, 6, 0.9),
    "--theme-glow": hsl(h, 85, 55, 0.3),
    "--theme-btn-a": hsl(h, 75, 24),
    "--theme-btn-b": hsl(h + 26, 78, 25),
    "--theme-btn-c": hsl(h + 54, 82, 26),
    "--theme-active": hsl(h, 80, 55, 0.22),
    "--theme-select": hsl(h, sat * 0.8, 12),
  };
}

// Preto e branco de verdade: paletas próprias, sem tingir de cor.
// O degradê Movah continua nos botões e destaques. No branco o
// texto é escuro e os cards são claros (contraste conferido:
// texto sobre fundo acima de 15:1, muted acima de 7:1).
const PRETO_VARS: Record<string, string> = {
  "--bg": "#000000",
  "--bg-2": "#0a0a0a",
  "--card": "#111111",
  "--card-2": "#1c1c1c",
  "--text": "#ffffff",
  "--muted": "#c9c9c9",
  "--line": "rgba(255,255,255,.16)",
  "--accent": "#a855f7",
  "--accent-2": "#fb923c",
  "--theme-deep": "#000000",
  "--theme-nav-a": "#171717",
  "--theme-nav-b": "#050505",
  "--theme-topbar": "rgba(0,0,0,.92)",
  "--theme-glow": "rgba(124,58,237,.16)",
  "--theme-btn-a": "#6d28d9",
  "--theme-btn-b": "#a21caf",
  "--theme-btn-c": "#c2410c",
  "--theme-active": "rgba(168,85,247,.22)",
  "--theme-select": "#141414",
};

const BRANCO_VARS: Record<string, string> = {
  "--bg": "#ffffff",
  "--bg-2": "#f4f4f6",
  "--card": "#ffffff",
  "--card-2": "#f2f2f5",
  "--text": "#16121d",
  "--muted": "#524c5e",
  "--line": "rgba(22,18,29,.15)",
  "--accent": "#7c3aed",
  "--accent-2": "#ea580c",
  "--theme-deep": "#ececf0",
  "--theme-nav-a": "#ffffff",
  "--theme-nav-b": "#f4f4f6",
  "--theme-topbar": "rgba(255,255,255,.92)",
  "--theme-glow": "rgba(124,58,237,.10)",
  "--theme-btn-a": "#6d28d9",
  "--theme-btn-b": "#a21caf",
  "--theme-btn-c": "#c2410c",
  "--theme-active": "rgba(124,58,237,.14)",
  "--theme-select": "#ffffff",
};

// Variáveis de um tema pronto (prévia nas Configurações).
export function presetThemeVars(preset: ThemePreset): Record<string, string> {
  if (preset.id === "preto") return PRETO_VARS;
  if (preset.id === "branco") return BRANCO_VARS;
  return themeVars(preset.base);
}

export function themeBaseColor(choice: string): string | null {
  if (!choice || choice === "movah") return null;
  if (choice.startsWith("custom:")) {
    const hex = choice.slice("custom:".length);
    return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : null;
  }
  return THEME_PRESETS.find((preset) => preset.id === choice)?.base ?? null;
}

const VAR_NAMES = [
  "--bg", "--bg-2", "--card", "--card-2", "--text", "--muted", "--line",
  "--accent", "--accent-2", "--theme-deep", "--theme-nav-a", "--theme-nav-b",
  "--theme-topbar", "--theme-glow", "--theme-btn-a", "--theme-btn-b",
  "--theme-btn-c", "--theme-active", "--theme-select",
];

// Aplica na hora. Com persist (padrão), guarda neste aparelho e
// avisa que é a cor da própria pessoa. Sem persist, é só visita:
// o perfil de outra pessoa aparece na cor dela e nada fica salvo
// neste aparelho — ao sair, a cor própria volta. "movah" é o padrão.
export function applyTheme(choice: string, persist = true) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const base = themeBaseColor(choice);
  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, choice);
    } catch { /* aparelho sem armazenamento: vale só nesta abertura */ }
    window.dispatchEvent(new CustomEvent("movah-own-theme", { detail: choice }));
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!base) {
    root.dataset.movahTheme = "movah";
    for (const name of VAR_NAMES) root.style.removeProperty(name);
    if (persist) {
      try { window.localStorage.removeItem(THEME_VARS_KEY); } catch { /* idem */ }
    }
    if (meta) meta.setAttribute("content", "#050308");
    return;
  }
  const preset = THEME_PRESETS.find((item) => item.id === choice);
  const vars = preset ? presetThemeVars(preset) : themeVars(base);
  root.dataset.movahTheme = choice.startsWith("custom:") ? "custom" : choice;
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  if (persist) {
    try {
      window.localStorage.setItem(THEME_VARS_KEY, JSON.stringify(vars));
    } catch { /* idem */ }
  }
  if (meta) meta.setAttribute("content", vars["--bg"]);
}

export function storedThemeChoice(): string {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) || "movah";
  } catch {
    return "movah";
  }
}

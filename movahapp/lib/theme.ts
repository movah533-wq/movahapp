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
    "--theme-btn-a": hsl(h, 75, 32),
    "--theme-btn-b": hsl(h + 26, 78, 34),
    "--theme-btn-c": hsl(h + 54, 82, 36),
    "--theme-active": hsl(h, 80, 55, 0.22),
    "--theme-select": hsl(h, sat * 0.8, 12),
  };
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

// Aplica na hora e guarda neste aparelho. "movah" volta ao padrão.
export function applyTheme(choice: string) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const base = themeBaseColor(choice);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch { /* aparelho sem armazenamento: vale só nesta abertura */ }
  if (!base) {
    root.dataset.movahTheme = "movah";
    for (const name of VAR_NAMES) root.style.removeProperty(name);
    try { window.localStorage.removeItem(THEME_VARS_KEY); } catch { /* idem */ }
    return;
  }
  const vars = themeVars(base);
  root.dataset.movahTheme = choice.startsWith("custom:") ? "custom" : choice;
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  try {
    window.localStorage.setItem(THEME_VARS_KEY, JSON.stringify(vars));
  } catch { /* idem */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", vars["--bg"]);
}

export function storedThemeChoice(): string {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) || "movah";
  } catch {
    return "movah";
  }
}

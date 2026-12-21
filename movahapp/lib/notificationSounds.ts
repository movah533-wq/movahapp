// Sons de notificação gerados via WebAudio (sem arquivo externo).
// Cada tipo de evento tem um padrão próprio e reconhecível.
// Vale com o app aberto; o áudio só desbloqueia após a primeira interação.
const PREF_KEY = "movah-notification-sounds";
let audioContext: AudioContext | null = null;
let unlocked = false;

export function notificationSoundsEnabled(): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(PREF_KEY) !== "off";
}

/**
 * Marca que uma tela de fora vai abrir (galeria, câmera do aparelho,
 * compartilhar, Google): a página some de cena por causa dela, não
 * porque a pessoa fechou a Movah — o som de descida não toca aí.
 * A camada de abertura (SplashIntro) lê esta marca.
 */
export function markExternalUiOpening() {
  if (typeof window === "undefined") return;
  (window as Window & { __movahExternalUiAt?: number }).__movahExternalUiAt = Date.now();
}

export function setNotificationSoundsEnabled(enabled: boolean) {
  window.localStorage.setItem(PREF_KEY, enabled ? "on" : "off");
}

export function unlockNotificationSounds() {
  if (unlocked || typeof window === "undefined") return;
  try {
    audioContext = audioContext ?? new window.AudioContext();
    void audioContext.resume();
    unlocked = true;
  } catch {
    // Navegador sem WebAudio: segue sem som, sem quebrar o app.
  }
}

type Note = [frequency: number, startMs: number, durationMs: number];
const PATTERNS: Record<string, Note[]> = {
  message: [[880, 0, 110], [1174.66, 120, 160]],
  like: [[659.25, 0, 90], [987.77, 95, 140]],
  story_like: [[783.99, 0, 90], [1046.5, 95, 90], [1318.51, 190, 150]],
  comment: [[523.25, 0, 100], [783.99, 110, 100], [1046.5, 220, 160]],
  follow: [[392, 0, 110], [523.25, 120, 110], [659.25, 240, 180]],
  follow_request: [[440, 0, 120], [440, 180, 120]],
  follow_accepted: [[523.25, 0, 100], [659.25, 110, 100], [783.99, 220, 200]],
  mention: [[1046.5, 0, 90], [1046.5, 140, 90], [1567.98, 280, 170]],
  // Administração: venda tem som de caixa registradora (agudo, em cascata),
  // bem diferente de curtida/mensagem pra o dono reconhecer na hora.
  admin_sale: [[1318.51, 0, 90], [1567.98, 90, 90], [2093, 180, 220]],
  admin_report: [[392, 0, 130], [392, 170, 130], [311.13, 340, 220]],
  admin_user: [[523.25, 0, 100], [659.25, 110, 100], [783.99, 220, 100], [1046.5, 330, 200]],
  // "Já paguei" do comprador: caixa registradora ainda mais chamativa.
  admin_pix_reported: [[1567.98, 0, 90], [2093, 90, 90], [2637.02, 180, 260]],
  admin_buyer_cancelled: [[659.25, 0, 120], [523.25, 140, 200]],
  admin_address_corrected: [[783.99, 0, 100], [987.77, 120, 180]],
};
const DEFAULT_PATTERN: Note[] = [[587.33, 0, 110], [880, 130, 160]];

export function playNotificationSound(type: string, dedupeKey?: string) {
  if (!unlocked || !notificationSoundsEnabled() || typeof window === "undefined") return;
  // Várias abas abertas não tocam juntas: a primeira aba reserva o som
  // daquele aviso (pela notificação, ou pelo tipo numa janela curta) e
  // as outras calam. O push do sistema já é silenciado com o app na
  // frente (service worker), então sobra um som só.
  try {
    const claimKey = `movah-sound-claim:${dedupeKey ?? type}`;
    const now = Date.now();
    const last = Number(window.localStorage.getItem(claimKey) ?? 0);
    if (now - last < (dedupeKey ? 15000 : 1500)) return;
    window.localStorage.setItem(claimKey, String(now));
  } catch {
    // Sem armazenamento: toca nesta aba mesmo.
  }
  try {
    audioContext = audioContext ?? new window.AudioContext();
    const ctx = audioContext;
    if (ctx.state === "suspended") void ctx.resume();
    const notes = PATTERNS[type] ?? DEFAULT_PATTERN;
    // Mensagem toca duas vezes: é o som que a pessoa não pode perder.
    const repeats = type === "message" ? [0, 460] : [0];
    const start = ctx.currentTime + 0.01;
    // Compressor segura os picos: dá pra subir bem o ganho sem
    // distorcer nem estourar no alto-falante do celular.
    const master = ctx.createGain();
    master.gain.value = 0.95;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.18;
    master.connect(compressor).connect(ctx.destination);
    for (const repeatMs of repeats) {
      for (const [frequency, offsetMs, durationMs] of notes) {
        const at = start + (repeatMs + offsetMs) / 1000;
        const duration = durationMs / 1000;
        // Fundamental forte + harmônico: o alto-falante pequeno do
        // celular reproduz mal seno puro, o harmônico faz soar alto.
        for (const [wave, peak, freq] of [
          ["sine", 0.62, frequency],
          ["triangle", 0.34, frequency],
          ["sine", 0.14, frequency * 2],
        ] as Array<[OscillatorType, number, number]>) {
          const oscillator = ctx.createOscillator();
          const gain = ctx.createGain();
          oscillator.type = wave;
          oscillator.frequency.value = freq;
          gain.gain.setValueAtTime(0, at);
          gain.gain.linearRampToValueAtTime(peak, at + 0.012);
          gain.gain.setValueAtTime(peak, at + Math.max(0.012, duration - 0.05));
          gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
          oscillator.connect(gain).connect(master);
          oscillator.start(at);
          oscillator.stop(at + duration + 0.02);
        }
      }
    }
  } catch {
    // Sem áudio disponível: ignora.
  }
}

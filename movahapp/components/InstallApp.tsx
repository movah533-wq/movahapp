"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import MovahLogo from "@/components/MovahLogo";
import { Icon } from "@/components/icons";
import { Loading } from "@/components/ui";
import {
  cadastroUrlWithNext,
  hardNavigate,
  currentSharedNext,
  isInstalledApp,
  loginUrlWithNext,
  markEnteredApp,
  safeNextPath,
} from "@/lib/auth";
import { markExternalUiOpening } from "@/lib/notificationSounds";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Platform = "unknown" | "ios" | "android" | "desktop" | "other";
type InstallOutcome = "accepted" | "dismissed" | "unavailable";

function isStandaloneDisplay(): boolean {
  // Detecção única compartilhada (lib/auth), incluindo minimal-ui.
  return isInstalledApp();
}

/** Abrir a Movah com remontagem: na raiz, só trocar o hash não sai
 * da página de baixar (o app já montou como landing). */
function openMovahApp() {
  markEnteredApp();
  hardNavigate("/#/inicio");
}

type WindowWithInstallPrompt = Window & {
  __movahInstallPrompt?: BeforeInstallPromptEvent | null;
};

function detectPlatform(): Platform {
  const ua = window.navigator.userAgent;
  const ipadOs = window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1;
  if (/iphone|ipad|ipod/i.test(ua) || ipadOs) return "ios";
  if (/android/i.test(ua)) return "android";
  if (/windows|macintosh|linux|cros/i.test(ua)) return "desktop";
  return "other";
}

function isIosSafari(): boolean {
  const ua = window.navigator.userAgent;
  return /safari/i.test(ua) && !/crios|fxios|edgios|opios|gsa|instagram|fbav|fban|line\//i.test(ua);
}

function useInstallState() {
  const [platform, setPlatform] = useState<Platform>("unknown");
  // Já nasce sabendo se é o aplicativo instalado: nada de piscar o
  // bloco "Baixar o aplicativo" dentro dele no login/cadastro.
  const [standalone, setStandalone] = useState(() =>
    typeof window !== "undefined" && isStandaloneDisplay());
  const [iosSafari, setIosSafari] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [promptWaited, setPromptWaited] = useState(false);

  useEffect(() => {
    const detected = detectPlatform();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlatform(detected);
    setStandalone(isStandaloneDisplay());
    setIosSafari(detected === "ios" && isIosSafari());

    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => undefined);
    }

    // O convite pode ter chegado antes desta tela montar: o script inicial
    // (app/layout.tsx) guarda o evento pra gente não perder a instalação.
    const stashed = (window as WindowWithInstallPrompt).__movahInstallPrompt;
    if (stashed) {
      setInstallEvent(stashed);
      setPromptWaited(true);
    }
    const onPrompt = (event: Event) => {
      event.preventDefault();
      (window as WindowWithInstallPrompt).__movahInstallPrompt =
        event as BeforeInstallPromptEvent;
      setInstallEvent(event as BeforeInstallPromptEvent);
      setPromptWaited(true);
    };
    const onInstalled = () => {
      (window as WindowWithInstallPrompt).__movahInstallPrompt = null;
      setInstalled(true);
      setInstallEvent(null);
    };
    const media = window.matchMedia("(display-mode: standalone)");
    const onDisplayChange = () => setStandalone(isStandaloneDisplay());
    const timer = window.setTimeout(() => setPromptWaited(true), 1200);

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    media.addEventListener("change", onDisplayChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media.removeEventListener("change", onDisplayChange);
    };
  }, []);

  // Toque rápido demais: o convite do navegador pode chegar um
  // instante depois da página abrir. Espera breve antes de desistir
  // e cair no passo a passo.
  async function waitForPrompt(timeoutMs = 900): Promise<BeforeInstallPromptEvent | null> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const stashed = (window as WindowWithInstallPrompt).__movahInstallPrompt;
      if (stashed) {
        setInstallEvent(stashed);
        return stashed;
      }
      if (Date.now() >= deadline) return null;
      await new Promise((resolve) => window.setTimeout(resolve, 90));
    }
  }

  async function install(provided?: BeforeInstallPromptEvent | null): Promise<InstallOutcome> {
    const event = provided ?? installEvent;
    if (!event) return "unavailable";
    (window as WindowWithInstallPrompt).__movahInstallPrompt = null;
    setInstallEvent(null);
    try {
      await event.prompt();
      const choice = await event.userChoice.catch(() => null);
      if (choice?.outcome === "accepted") {
        setInstalled(true);
        return "accepted";
      }
      return "dismissed";
    } catch {
      return "dismissed";
    }
  }

  return {
    platform,
    standalone,
    iosSafari,
    canInstall: installEvent !== null,
    installed,
    promptWaited,
    install,
    waitForPrompt,
  };
}

function DotsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="25" height="25" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="25"
      height="25"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 15V3.5m0 0L8 7.5M12 3.5l4 4" />
      <path d="M5.5 11H4.5v8.5h15V11h-1" />
    </svg>
  );
}

function PlusSquareIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="25"
      height="25"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  );
}

function Step({
  number,
  icon,
  title,
  visual,
  children,
}: {
  number: number;
  icon: React.ReactNode;
  title: string;
  visual?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li className="install-step">
      <span className="install-step-head">
        <span className="install-step-number" aria-hidden="true">{number}</span>
        <span className="install-step-icon" aria-hidden="true">{icon}</span>
        <span className="install-step-text">
          <strong>{title}</strong>
          <span>{children}</span>
        </span>
      </span>
      {visual}
    </li>
  );
}

/**
 * Desenho de cada passo da instalação, com o lugar de tocar destacado em
 * degradê e anel pulsante: a pessoa bate o olho e entende onde tocar.
 */
function StepVisual({ kind }: { kind: string }) {
  if (kind === "android-menu") {
    return (
      <span className="iv" aria-hidden="true">
        <span className="iv-bar">
          <span className="iv-address">movah.vercel.app</span>
          <span className="iv-tap"><DotsIcon /></span>
        </span>
        <span className="iv-page-lines"><i /><i className="short" /></span>
      </span>
    );
  }
  if (kind === "android-install") {
    return (
      <span className="iv" aria-hidden="true">
        <span className="iv-sheet">
          <span className="iv-row"><i className="iv-row-dot" />Nova guia</span>
          <span className="iv-row hot">
            <Icon name="download" size={19} />Instalar aplicativo
            <span className="iv-tap small"><Icon name="check" size={14} /></span>
          </span>
          <span className="iv-row"><i className="iv-row-dot" />Favoritos</span>
        </span>
      </span>
    );
  }
  if (kind === "android-confirm") {
    return (
      <span className="iv" aria-hidden="true">
        <span className="iv-dialog">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/movah-icon-v2.png" alt="" />
          <strong>Instalar a Movah?</strong>
          <span className="iv-dialog-btns">
            <span className="iv-btn">Cancelar</span>
            <span className="iv-btn hot">Instalar</span>
          </span>
        </span>
      </span>
    );
  }
  if (kind === "ios-share") {
    return (
      <span className="iv" aria-hidden="true">
        <span className="iv-page-lines"><i /><i className="short" /></span>
        <span className="iv-bar bottom spread">
          <span className="iv-bar-ghost">‹</span>
          <span className="iv-tap"><ShareIcon /></span>
          <span className="iv-bar-ghost">▣</span>
        </span>
      </span>
    );
  }
  if (kind === "ios-add-home") {
    return (
      <span className="iv" aria-hidden="true">
        <span className="iv-sheet">
          <span className="iv-row"><i className="iv-row-dot" />Copiar link</span>
          <span className="iv-row hot">
            <PlusSquareIcon />Adicionar à Tela de Início
            <span className="iv-tap small"><Icon name="check" size={14} /></span>
          </span>
          <span className="iv-row"><i className="iv-row-dot" />Favoritos</span>
        </span>
      </span>
    );
  }
  return (
    <span className="iv" aria-hidden="true">
      <span className="iv-dialog ios">
        <span className="iv-dialog-top">
          <span>Cancelar</span>
          <span className="iv-btn hot">Adicionar</span>
        </span>
        <span className="iv-dialog-app">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/movah-icon-v2.png" alt="" />
          <strong>Movah</strong>
        </span>
      </span>
    </span>
  );
}

/**
 * Botão bem visível no login e no cadastro. Quando o navegador oferece a
 * instalação direta, instala dali mesmo; nos outros casos leva pra página
 * /instalar, onde fica o passo a passo do aparelho.
 */
export function DownloadAppButton() {
  const router = useRouter();
  const { standalone, canInstall, installed, install, waitForPrompt, platform } = useInstallState();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const alreadyApp = standalone || installed;

  // Dentro do aplicativo instalado o bloco de baixar não aparece:
  // a pessoa já está com o app na mão.
  if (standalone) return null;

  // Tocar em baixar SEMPRE faz alguma coisa: instala direto quando o
  // navegador oferece; senão abre a página de instalar já com o passo a
  // passo do aparelho na tela.
  async function onClick() {
    if (alreadyApp) {
      // Já instalou: o botão principal abre a Movah, não baixa de novo.
      openMovahApp();
      return;
    }
    setBusy(true);
    setMessage("");
    // Toque rápido: espera breve pelo convite do navegador antes de
    // mandar pro passo a passo.
    const promptEvent = canInstall ? null : platform === "ios" ? null : await waitForPrompt();
    const outcome = canInstall || promptEvent ? await install(promptEvent) : "unavailable";
    setBusy(false);
    if (outcome === "accepted") {
      setMessage("Pronto! Abra a Movah pelo ícone na tela inicial.");
    } else if (outcome === "unavailable" || outcome === "dismissed") {
      // Preserva o destino compartilhado (?next=) através do baixar.
      const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
      router.push(next === "/" ? "/instalar?baixar=1" : `/instalar?baixar=1&next=${encodeURIComponent(next)}`);
    }
  }

  return (
    <div className="auth-download">
      <div className="auth-download-head">
        <span className="auth-download-tile" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/movah-icon-v2.png" alt="" />
        </span>
        <span className="auth-download-copy">
          <strong>Leve a Movah no celular</strong>
          <span>Baixe o aplicativo ou continue online por aqui.</span>
        </span>
      </div>
      <button
        type="button"
        className="btn auth-download-btn"
        disabled={busy}
        onClick={() => void onClick()}
      >
        <Icon name="download" size={21} />
        {busy ? "Abrindo a instalação..." : alreadyApp ? "Abrir a Movah" : "Baixar o aplicativo"}
      </button>
      {alreadyApp && (
        <p className="auth-download-message">
          Você já está com o app.{" "}
          <button type="button" className="install-online-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={openMovahApp}>
            Abrir a Movah
          </button>
        </p>
      )}
      {message && <p className="auth-download-message" role="status">{message}</p>}
    </div>
  );
}

/**
 * Celular desenhado em código com a cara da Movah: barra de cima, stories,
 * publicação e menu de baixo. É ilustração da interface, sem pessoa nem
 * número inventado.
 */
function PhoneMockup() {
  return (
    <div className="install-phone-stage" aria-hidden="true">
      <div className="install-phone">
        <div className="install-phone-notch" />
        <div className="install-phone-screen">
          <div className="mock-topbar">
            <Icon name="menu" size={17} />
            <span className="mock-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/movah-icon-v2.png" alt="" />
            </span>
            <span className="mock-topbar-icons">
              <Icon name="message" size={16} />
              <Icon name="bell" size={16} />
            </span>
          </div>

          <div className="mock-stories">
            <span className="mock-story yours"><i>+</i></span>
            <span className="mock-story ring-a" />
            <span className="mock-story ring-b" />
            <span className="mock-story ring-c" />
            <span className="mock-story ring-d" />
          </div>

          <div className="mock-post">
            <div className="mock-post-head">
              <span className="mock-avatar" />
              <span className="mock-lines">
                <i className="mock-line strong" />
                <i className="mock-line short" />
              </span>
              <Icon name="more" size={16} />
            </div>
            <div className="mock-media">
              <Icon name="dumbbell" size={54} />
              <span className="mock-media-badge">
                <Icon name="reels" size={15} /> Movah Play
              </span>
            </div>
            <div className="mock-actions">
              <Icon name="heart" size={19} />
              <Icon name="comment" size={19} />
              <Icon name="share" size={18} />
              <span className="mock-actions-end"><Icon name="bookmark" size={18} /></span>
            </div>
            <span className="mock-line wide" />
            <span className="mock-line mid" />
          </div>

          <div className="mock-bottomnav">
            <Icon name="home" size={19} />
            <Icon name="compass" size={19} />
            <span className="mock-create"><Icon name="plus" size={18} /></span>
            <Icon name="reels" size={19} />
            <span className="mock-avatar small" />
          </div>
        </div>
      </div>
    </div>
  );
}

const SHOWCASE = [
  {
    icon: "home" as const,
    title: "Feed e stories",
    text: "Acompanhe quem treina com você e mostre o seu dia a dia.",
    motif: "stories",
  },
  {
    icon: "reels" as const,
    title: "Movah Play",
    text: "Treinos, dicas e bastidores em vídeos rápidos de assistir.",
    motif: "reels",
  },
  {
    icon: "chart" as const,
    title: "Evolução em linha do tempo",
    text: "Fotos, pesos e medidas semana a semana — privados por padrão.",
    motif: "timeline",
  },
  {
    icon: "activity" as const,
    title: "Saúde no dia a dia",
    text: "Água, peso e IMC, vácuo e calorias explicados de um jeito simples.",
    motif: "health",
  },
  {
    icon: "dumbbell" as const,
    title: "Programas de treino",
    text: "Programas pra seguir no seu ritmo, direto no celular.",
    motif: "programs",
  },
  {
    icon: "shop" as const,
    title: "Loja fitness",
    text: "Suplementos e roupas de academia sem sair da Movah.",
    motif: "shop",
  },
  {
    icon: "message" as const,
    title: "Mensagens",
    text: "Converse com a comunidade, mande foto, vídeo e responda citando.",
    motif: "messages",
  },
];

function ShowcaseMotif({ motif }: { motif: string }) {
  if (motif === "stories") {
    return (
      <span className="motif motif-stories" aria-hidden="true">
        <i className="ring-a" /><i className="ring-b" /><i className="ring-c" /><i className="ring-d" />
      </span>
    );
  }
  if (motif === "timeline") {
    return (
      <span className="motif motif-timeline" aria-hidden="true">
        <i /><i /><i /><i />
      </span>
    );
  }
  if (motif === "messages") {
    return (
      <span className="motif motif-messages" aria-hidden="true">
        <i className="bubble left" /><i className="bubble right" />
      </span>
    );
  }
  if (motif === "health") {
    return (
      <span className="motif motif-health" aria-hidden="true">
        <i /><i /><i /><i /><i />
      </span>
    );
  }
  return (
    <span className={`motif motif-${motif}`} aria-hidden="true">
      <i /><i /><i />
    </span>
  );
}

export default function InstallApp() {
  const router = useRouter();
  // No navegador, a página de baixar é a primeira tela sempre — mesmo
  // pra quem já está logado (Entrar leva pra conta). Só dentro do
  // aplicativo instalado ela não aparece: se o ícone cair aqui
  // (atalho criado a partir desta página), vai pra entrada do app,
  // que decide feed (logado) ou login (sem sessão).
  // Dentro do app instalado, a página de baixar nunca aparece: nem
  // um flash dela enquanto redireciona — fica o carregamento do M.
  const [redirectingToApp] = useState(() =>
    typeof window !== "undefined" &&
    window.location.pathname === "/instalar" &&
    isInstalledApp());
  useEffect(() => {
    if (redirectingToApp) router.replace("/");
  }, [redirectingToApp, router]);
  // Destino compartilhado preservado: Entrar/Cadastrar levam junto.
  const [next] = useState(() =>
    typeof window === "undefined"
      ? "/"
      : safeNextPath(new URLSearchParams(window.location.search).get("next")) !== "/"
        ? safeNextPath(new URLSearchParams(window.location.search).get("next"))
        : currentSharedNext());
  const {
    platform,
    standalone,
    iosSafari,
    canInstall,
    installed,
    install,
    waitForPrompt,
  } = useInstallState();
  const [guide, setGuide] = useState<"android" | "ios" | "desktop" | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("conta-excluida") === "1"
      ? "Sua conta foi excluída. Obrigado por ter feito parte da Movah."
      : "");
  const stepsRef = useRef<HTMLElement | null>(null);

  const activeGuide = guide ?? (platform === "ios" ? "ios" : platform === "desktop" ? "desktop" : "android");
  const alreadyApp = standalone || installed;

  function revealSteps() {
    // O passo a passo abre no aparelho de quem está vendo a página,
    // detectado na hora do toque (sem depender de estado que pode ainda
    // não ter montado): Android vê Android, iPhone vê iPhone. A aba do
    // outro aparelho continua disponível pra trocar.
    setGuide((current) => current ?? (detectPlatform() === "ios" ? "ios" : detectPlatform() === "desktop" ? "desktop" : "android"));
    setShowSteps(true);
    window.setTimeout(() => {
      stepsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("baixar") === "1") {
      // Só na chegada à página, vindo de um botão de baixar.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      revealSteps();
    }
  }, []);

  async function onInstallClick() {
    setMessage("");
    if (alreadyApp) {
      // Já instalou neste aparelho: botão principal abre a Movah.
      openMovahApp();
      return;
    }
    if (activeGuide !== "ios") {
      setBusy(true);
      const promptEvent = canInstall ? null : await waitForPrompt();
      const outcome = canInstall || promptEvent ? await install(promptEvent) : "unavailable";
      setBusy(false);
      if (outcome === "accepted") {
        setMessage("Pronto! Agora abra a Movah pelo ícone na tela inicial.");
        return;
      }
      if (outcome === "dismissed") {
        setMessage("Você fechou a instalação. Se mudar de ideia, é só seguir o passo a passo abaixo.");
      }
    }
    revealSteps();
  }

  async function sharePage() {
    const url = `${window.location.origin}/instalar`;
    const shareData = {
      title: "Movah",
      text: "Instale a Movah no seu celular: evolução, treinos e comunidade fitness.",
      url,
    };
    try {
      if (navigator.share) {
        markExternalUiOpening();
        await navigator.share(shareData);
        return;
      }
      await navigator.clipboard.writeText(url);
      setMessage("Link copiado. É só colar onde quiser compartilhar.");
    } catch {
      // A pessoa pode fechar o compartilhamento; não é erro pra mostrar.
    }
  }

  if (redirectingToApp) {
    return <main className="auth-wrap"><Loading text="Abrindo a Movah..." /></main>;
  }
  return (
    <main className="install-wrap landing">
      <div className="install-glow install-glow-one" aria-hidden="true" />
      <div className="install-glow install-glow-two" aria-hidden="true" />

      <header className="landing-topbar">
        <MovahLogo className="landing-topbar-logo" />
        <nav className="landing-topbar-actions" aria-label="Entrar na Movah">
          <Link className="landing-login-link" href={loginUrlWithNext(next)}>Entrar</Link>
          <Link className="landing-signup-btn" href={cadastroUrlWithNext(next)}>Cadastrar</Link>
        </nav>
      </header>

      <section className="install-hero">
        <div className="install-copy">
          
          <h1>
            Sua evolução, na palma da <span className="install-grad-text">mão</span>.
          </h1>
          <p className="install-lead">
            A rede social fitness pra acompanhar sua evolução e treinar junto
            de quem também está em movimento.
          </p>
          <p className="age-seal" aria-label="Somente para maiores de 18 anos">
            <strong>18+</strong> Somente para maiores de 18 anos
          </p>

          <div className="install-actions">
            <button
              type="button"
              className="btn install-main-btn"
              disabled={busy}
              onClick={() => void onInstallClick()}
            >
              <Icon name="download" size={23} />
              {busy ? "Abrindo a instalação..." : alreadyApp ? "Abrir a Movah" : "Baixar o aplicativo"}
            </button>
            {alreadyApp ? (
              <p className="install-ready" role="status">
                <Icon name="checkCircle" size={20} /> Você já está com o app.{" "}
                <button type="button" className="install-online-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={openMovahApp}>Abrir a Movah</button>
              </p>
            ) : (
              <Link className="install-online-link" href={loginUrlWithNext(next)}>
                Prefere não baixar? Use online agora
              </Link>
            )}
          </div>

          {message && <p className="install-message" role="status">{message}</p>}
        </div>

        <PhoneMockup />
      </section>

      <section className="landing-showcase" aria-labelledby="landing-showcase-title">
        <div className="install-section-head">
          <p className="install-eyebrow">Dentro da Movah</p>
          <h2 id="landing-showcase-title">Tudo da sua jornada, num lugar só</h2>
        </div>
        <ul className="landing-showcase-grid">
          {SHOWCASE.map((item) => (
            <li key={item.title} className="landing-showcase-card">
              <ShowcaseMotif motif={item.motif} />
              <span className="landing-showcase-copy">
                <strong><Icon name={item.icon} size={19} /> {item.title}</strong>
                <span>{item.text}</span>
              </span>
            </li>
          ))}
        </ul>

        {/* Fechamento: um único CTA, bem depois do hero. O "usar online"
            já apareceu lá em cima, então aqui não repete. */}
        <div className="install-final-cta">
            <p className="landing-final-phrase">Sua evolução merece companhia.</p>
            <button
              type="button"
              className="btn install-main-btn"
              disabled={busy}
              onClick={() => void onInstallClick()}
            >
              <Icon name="download" size={23} />
              {busy ? "Abrindo a instalação..." : alreadyApp ? "Abrir a Movah" : "Baixar o aplicativo"}
            </button>
            <button type="button" className="install-share-link" onClick={() => void sharePage()}>
              <Icon name="share" size={16} /> Compartilhar com alguém
            </button>
          </div>
      </section>

      {showSteps && (
        <section className="install-guide card" ref={stepsRef} aria-labelledby="install-guide-title">
          <div className="install-guide-head">
            <div>
              <p className="install-eyebrow">Passo a passo</p>
              <h2 id="install-guide-title">
                {activeGuide === "ios" ? "Instalar no iPhone ou iPad" : activeGuide === "desktop" ? "Instalar no computador" : "Instalar no Android"}
              </h2>
            </div>
            <div className="install-guide-tabs" role="tablist" aria-label="Escolher aparelho">
              <button
                type="button"
                role="tab"
                aria-selected={activeGuide === "android"}
                className={activeGuide === "android" ? "active" : ""}
                onClick={() => { setGuide("android"); setShowSteps(true); }}
              >
                Android
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeGuide === "ios"}
                className={activeGuide === "ios" ? "active" : ""}
                onClick={() => { setGuide("ios"); setShowSteps(true); }}
              >
                iPhone
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeGuide === "desktop"}
                className={activeGuide === "desktop" ? "active" : ""}
                onClick={() => { setGuide("desktop"); setShowSteps(true); }}
              >
                Computador
              </button>
            </div>
          </div>

          {alreadyApp && (
            <p className="notice install-browser-note">
              Você já está com o app neste aparelho. Se quiser instalar de novo ou
              em outro celular, é só seguir o passo a passo abaixo.
            </p>
          )}
          {activeGuide === "desktop" ? (
              <ol className="install-steps">
                <Step number={1} icon={<Icon name="download" size={25} />} title="Use o Chrome ou o Edge">
                  No computador, a Movah instala pelo Chrome ou pelo Edge atualizado.
                </Step>
                <Step number={2} icon={<DotsIcon />} title="Menu do navegador">
                  Clique nos três pontinhos no canto de cima e procure “Instalar a Movah”
                  ou “Aplicativos” → “Instalar este site como aplicativo”. Se aparecer um
                  ícone de instalar na barra de endereço, pode clicar nele.
                </Step>
                <Step number={3} icon={<Icon name="home" size={25} />} title="Confirme a instalação">
                  Depois é só abrir a Movah pelo ícone na área de trabalho ou no menu de aplicativos.
                </Step>
              </ol>
            ) : activeGuide === "ios" ? (
              <>
                {platform === "ios" && !iosSafari && (
                  <p className="notice install-browser-note">
                    Você está em outro navegador. Abra <strong>movah.vercel.app/instalar</strong> no
                    <strong> Safari</strong> pra conseguir adicionar à tela de início.
                  </p>
                )}
                <ol className="install-steps">
                  <Step number={1} icon={<ShareIcon />} title="Toque em Compartilhar" visual={<StepVisual kind="ios-share" />}>
                    É o quadradinho com a setinha pra cima, na barra do Safari.
                  </Step>
                  <Step number={2} icon={<PlusSquareIcon />} title="Adicionar à Tela de Início" visual={<StepVisual kind="ios-add-home" />}>
                    Role as opções e toque em “Adicionar à Tela de Início”.
                  </Step>
                  <Step number={3} icon={<Icon name="checkCircle" size={25} />} title="Toque em Adicionar" visual={<StepVisual kind="ios-confirm" />}>
                    Pronto: a Movah aparece na tela de início, como aplicativo.
                  </Step>
                </ol>
              </>
            ) : (
              <ol className="install-steps">
                <Step number={1} icon={<DotsIcon />} title="Abra o menu do navegador" visual={<StepVisual kind="android-menu" />}>
                  Toque nos três pontinhos, no canto de cima da tela.
                </Step>
                <Step number={2} icon={<Icon name="download" size={25} />} title="Instalar aplicativo" visual={<StepVisual kind="android-install" />}>
                  Toque em “Instalar aplicativo” ou “Adicionar à tela inicial”.
                </Step>
                <Step number={3} icon={<Icon name="home" size={25} />} title="Confirme a instalação" visual={<StepVisual kind="android-confirm" />}>
                  Depois é só abrir a Movah pelo ícone na tela inicial.
                </Step>
              </ol>
          )}
        </section>
      )}

      <footer className="install-footer">
        <span>Movah — fitness, saúde e bem-estar</span>
        <nav className="legal-links" aria-label="Documentos da Movah">
          <Link href="/termos">Termos de Uso</Link>
          <Link href="/privacidade">Privacidade</Link>
          <Link href="/regras">Regras da Comunidade</Link>
        </nav>
      </footer>
    </main>
  );
}

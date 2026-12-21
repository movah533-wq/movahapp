"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import MovahLogo from "@/components/MovahLogo";
import { Icon } from "@/components/icons";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Platform = "unknown" | "ios" | "android" | "desktop" | "other";
type InstallOutcome = "accepted" | "dismissed" | "unavailable";

function isStandaloneDisplay(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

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
  const [standalone, setStandalone] = useState(false);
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
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
      setPromptWaited(true);
    };
    const onInstalled = () => {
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

  async function install(): Promise<InstallOutcome> {
    if (!installEvent) return "unavailable";
    const event = installEvent;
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
  children,
}: {
  number: number;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="install-step">
      <span className="install-step-number" aria-hidden="true">{number}</span>
      <span className="install-step-icon" aria-hidden="true">{icon}</span>
      <span className="install-step-text">
        <strong>{title}</strong>
        <span>{children}</span>
      </span>
    </li>
  );
}

/**
 * Botão bem visível no login e no cadastro. Quando o navegador oferece a
 * instalação direta, instala dali mesmo; nos outros casos leva pra página
 * /instalar, onde fica o passo a passo do aparelho.
 */
export function DownloadAppButton() {
  const router = useRouter();
  const { standalone, canInstall, installed, install } = useInstallState();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  if (standalone) return null;

  async function onClick() {
    if (installed) {
      router.push("/");
      return;
    }
    if (!canInstall) {
      router.push("/instalar");
      return;
    }
    setBusy(true);
    setMessage("");
    const outcome = await install();
    setBusy(false);
    if (outcome === "accepted") {
      setMessage("Pronto! Abra a Movah pelo ícone na tela inicial.");
    } else if (outcome === "dismissed") {
      setMessage("Sem problema. Toque de novo quando quiser ver como instalar.");
    } else {
      router.push("/instalar");
    }
  }

  return (
    <div className="auth-download">
      <button
        type="button"
        className="btn secondary auth-download-btn"
        disabled={busy}
        onClick={() => void onClick()}
      >
        <Icon name="download" size={21} />
        {busy ? "Abrindo a instalação..." : installed ? "Abrir a Movah" : "Baixar o aplicativo"}
      </button>
      {message && <p className="auth-download-message" role="status">{message}</p>}
    </div>
  );
}

export default function InstallApp() {
  const {
    platform,
    standalone,
    iosSafari,
    canInstall,
    installed,
    promptWaited,
    install,
  } = useInstallState();
  const [guide, setGuide] = useState<"android" | "ios" | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const stepsRef = useRef<HTMLElement | null>(null);

  const activeGuide = guide ?? (platform === "ios" ? "ios" : "android");
  const alreadyApp = standalone || installed;
  const manualStepsVisible =
    !alreadyApp &&
    (showSteps || activeGuide === "ios" || (promptWaited && !canInstall));

  function revealSteps() {
    setShowSteps(true);
    window.setTimeout(() => {
      stepsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  async function onInstallClick() {
    setMessage("");
    if (canInstall && activeGuide !== "ios") {
      setBusy(true);
      const outcome = await install();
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
        await navigator.share(shareData);
        return;
      }
      await navigator.clipboard.writeText(url);
      setMessage("Link copiado. É só colar onde quiser compartilhar.");
    } catch {
      // A pessoa pode fechar o compartilhamento; não é erro pra mostrar.
    }
  }

  return (
    <main className="install-wrap">
      <div className="install-glow install-glow-one" aria-hidden="true" />
      <div className="install-glow install-glow-two" aria-hidden="true" />

      <section className="install-hero">
        <div className="install-copy">
          <MovahLogo className="install-logo" />
          <p className="install-eyebrow">Aplicativo Movah</p>
          <h1>Sua evolução, seus treinos e sua comunidade no celular.</h1>
          <p className="install-lead">
            A Movah é a rede social fitness pra acompanhar sua evolução, treinar e
            estar junto de quem também está em movimento.
          </p>

          <ul className="install-features" aria-label="O que você encontra na Movah">
            <li><Icon name="chart" size={20} /><span><strong>Evolução</strong> em linha do tempo</span></li>
            <li><Icon name="dumbbell" size={20} /><span><strong>Treinos</strong> e programas</span></li>
            <li><Icon name="users" size={20} /><span><strong>Comunidade</strong> fitness</span></li>
          </ul>

          {alreadyApp ? (
            <div className="install-actions">
              <p className="install-ready" role="status">
                <Icon name="checkCircle" size={22} /> Você já está com o app.
              </p>
              <Link className="btn install-main-btn" href="/">
                Abrir a Movah
              </Link>
            </div>
          ) : (
            <div className="install-actions">
              <button
                type="button"
                className="btn install-main-btn"
                disabled={busy}
                onClick={() => void onInstallClick()}
              >
                <Icon name="download" size={23} />
                {busy ? "Abrindo a instalação..." : "Instalar o app"}
              </button>
              <Link className="btn secondary install-secondary-btn" href="/">
                Usar no navegador
              </Link>
            </div>
          )}

          {message && <p className="install-message" role="status">{message}</p>}

          {!alreadyApp && (
            <button type="button" className="install-share-link" onClick={() => void sharePage()}>
              <Icon name="share" size={17} /> Compartilhar esta página
            </button>
          )}
        </div>

        <div className="install-phone" aria-hidden="true">
          <div className="install-phone-notch" />
          <div className="install-phone-screen">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/movah-icon-v2.png" alt="" className="install-phone-icon" />
            <strong>movah</strong>
            <span className="install-phone-line wide" />
            <span className="install-phone-line" />
            <span className="install-phone-button">Entrar</span>
            <span className="install-phone-dots"><i /><i /><i /></span>
          </div>
        </div>
      </section>

      {!alreadyApp && (
        <section className="install-guide card" ref={stepsRef} aria-labelledby="install-guide-title">
          <div className="install-guide-head">
            <div>
              <p className="install-eyebrow">Passo a passo</p>
              <h2 id="install-guide-title">
                {activeGuide === "ios" ? "Instalar no iPhone ou iPad" : "Instalar no Android"}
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
            </div>
          </div>

          {manualStepsVisible ? (
            activeGuide === "ios" ? (
              <>
                {platform === "ios" && !iosSafari && (
                  <p className="notice install-browser-note">
                    Você está em outro navegador. Abra <strong>movah.vercel.app/instalar</strong> no
                    <strong> Safari</strong> pra conseguir adicionar à tela de início.
                  </p>
                )}
                <ol className="install-steps">
                  <Step number={1} icon={<Icon name="compass" size={25} />} title="Abra no Safari">
                    Entre em movah.vercel.app/instalar pelo Safari.
                  </Step>
                  <Step number={2} icon={<ShareIcon />} title="Toque em Compartilhar">
                    É o quadradinho com a setinha pra cima, na barra do Safari.
                  </Step>
                  <Step number={3} icon={<PlusSquareIcon />} title="Adicionar à Tela de Início">
                    Role as opções e toque em “Adicionar à Tela de Início”.
                  </Step>
                  <Step number={4} icon={<Icon name="checkCircle" size={25} />} title="Toque em Adicionar">
                    Pronto: a Movah aparece na tela de início, como aplicativo.
                  </Step>
                </ol>
              </>
            ) : (
              <ol className="install-steps">
                <Step number={1} icon={<DotsIcon />} title="Abra o menu do navegador">
                  Toque nos três pontinhos, no canto de cima da tela.
                </Step>
                <Step number={2} icon={<Icon name="download" size={25} />} title="Instalar aplicativo">
                  Toque em “Instalar aplicativo” ou “Adicionar à tela inicial”.
                </Step>
                <Step number={3} icon={<Icon name="home" size={25} />} title="Confirme a instalação">
                  Depois é só abrir a Movah pelo ícone na tela inicial.
                </Step>
              </ol>
            )
          ) : (
            <p className="install-guide-ready">
              Toque em <strong>Instalar o app</strong> aqui em cima e confirme. Em poucos
              segundos a Movah fica na sua tela inicial.
            </p>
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

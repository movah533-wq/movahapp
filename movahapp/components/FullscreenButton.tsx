"use client";

import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/**
 * Botão de tela cheia / instalar app.
 *
 * O navegador não permite entrar em tela cheia sozinho ao abrir a página:
 * precisa de um toque da pessoa. Depois do toque, a barra do navegador some.
 * Quando a Movah estiver publicada em HTTPS, o botão "Instalar app" também
 * aparece (se o navegador oferecer) e o atalho abre direto em tela toda.
 */
export default function FullscreenButton({ className = "btn secondary small" }: { className?: string }) {
  const [fullscreen, setFullscreen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [standalone] = useState(
    () =>
      typeof window !== "undefined" &&
      (window.matchMedia("(display-mode: fullscreen)").matches ||
        window.matchMedia("(display-mode: standalone)").matches),
  );

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    const onInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("beforeinstallprompt", onInstall);
    };
  }, []);

  if (standalone) return null;

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen({ navigationUI: "hide" } as FullscreenOptions);
      }
    } catch {
      // Alguns navegadores recusam; nesse caso o modo instalado (HTTPS) resolve.
    }
  }

  async function install() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice.catch(() => undefined);
    setInstallPrompt(null);
  }

  return (
    <>
      <button type="button" className={className} onClick={toggleFullscreen}>
        {fullscreen ? "Sair da tela cheia" : "Tela cheia (como app)"}
      </button>
      {installPrompt ? (
        <button type="button" className={className} onClick={install}>
          Instalar app
        </button>
      ) : null}
    </>
  );
}

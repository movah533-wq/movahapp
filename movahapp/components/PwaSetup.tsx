"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { friendlyErrorMessage } from "@/lib/auth";
import { Icon } from "@/components/icons";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const INSTALL_DISMISSED_KEY = "movah-install-dismissed-at";
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "";

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

/**
 * Registra o service worker (cache só da casca pública), avisa quando há
 * versão nova sem prender a pessoa na antiga e convida a instalar o app
 * depois do login — com instrução do iPhone, onde não há botão automático.
 */
export default function PwaSetup({ onNotice }: { onNotice: (message: string) => void }) {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [updateReady, setUpdateReady] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === "undefined") return true;
    if (isStandalone()) return true;
    try {
      const dismissedAt = Number(window.localStorage.getItem(INSTALL_DISMISSED_KEY) ?? 0);
      return Date.now() - dismissedAt < 14 * 24 * 60 * 60 * 1000;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      let refreshing = false;
      const onControllerChange = () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      navigator.serviceWorker
        .register("/sw.js")
        .then((registration) => {
          if (registration.waiting && navigator.serviceWorker.controller) {
            setUpdateReady(registration.waiting);
          }
          registration.addEventListener("updatefound", () => {
            const worker = registration.installing;
            if (!worker) return;
            worker.addEventListener("statechange", () => {
              if (worker.state === "installed" && navigator.serviceWorker.controller) {
                setUpdateReady(worker);
              }
            });
          });
          // Procura versão nova ao voltar para o app, sem ficar preso na velha.
          const checkUpdate = () => {
            if (document.visibilityState === "visible") void registration.update().catch(() => undefined);
          };
          document.addEventListener("visibilitychange", checkUpdate);
        })
        .catch(() => undefined);
      return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    }
  }, []);

  useEffect(() => {
    if (dismissed) return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isIos()) setShowIosHelp(true);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [dismissed]);

  function dismissInstall() {
    setDismissed(true);
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
    } catch {
      // Só esconde nesta sessão.
    }
  }

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice.catch(() => null);
    setInstallEvent(null);
    if (choice?.outcome === "accepted") {
      onNotice("Movah instalada. Abra pelo ícone na tela inicial.");
      setDismissed(true);
    } else {
      dismissInstall();
    }
  }

  return (
    <>
      {updateReady && (
        <div className="pwa-banner" role="status">
          <span>Tem uma versão nova da Movah.</span>
          <button
            type="button"
            className="btn small"
            onClick={() => updateReady.postMessage({ type: "SKIP_WAITING" })}
          >
            Atualizar agora
          </button>
          <button type="button" className="btn secondary small" onClick={() => setUpdateReady(null)}>
            Depois
          </button>
        </div>
      )}
      {!dismissed && (installEvent || showIosHelp) && (
        <section className="card panel pwa-install" aria-label="Instalar a Movah">
          <div className="grow">
            <strong>Instale a Movah no aparelho</strong>
            {showIosHelp && !installEvent ? (
              <p className="muted small">
                No iPhone: toque em <strong>Compartilhar</strong> no Safari e depois em{" "}
                <strong>“Adicionar à Tela de Início”</strong>. A Movah abre em tela toda, como aplicativo.
              </p>
            ) : (
              <p className="muted small">Abre em tela toda, como aplicativo, direto da tela inicial.</p>
            )}
          </div>
          {installEvent && (
            <button type="button" className="btn small" onClick={() => void install()}>
              <Icon name="download" size={17} />Instalar
            </button>
          )}
          <button type="button" className="btn secondary small" onClick={dismissInstall}>
            Agora não
          </button>
        </section>
      )}
    </>
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/**
 * Avisos no aparelho (push). Só ativa de verdade com a chave pública
 * VAPID configurada pelo dono e consentimento da pessoa; sem isso,
 * explica honestamente que ainda não está ativo — nada simulado.
 */
export function PushSetup({
  meId,
  onNotice,
  onError,
}: {
  meId: string;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [state, setState] = useState<"checking" | "unsupported" | "off" | "on" | "denied">("checking");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (!cancelled) setState("unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (!cancelled) setState("denied");
        return;
      }
      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (!cancelled) setState(subscription ? "on" : "off");
      } catch {
        if (!cancelled) setState("off");
      }
    }
    void check();
    return () => { cancelled = true; };
  }, []);

  if (!VAPID_PUBLIC_KEY) {
    return (
      <div className="notice">
        Avisos no aparelho (push) ainda não estão ativos na Movah. Por enquanto, as notificações
        aparecem dentro do app, com som por tipo. Quando o dono ativar, esta opção aparece aqui.
      </div>
    );
  }
  if (state === "unsupported") {
    return (
      <div className="notice">
        Este navegador não suporta avisos no aparelho. No iPhone, instale a Movah na tela inicial
        para poder ativar.
      </div>
    );
  }
  if (state === "denied") {
    return (
      <div className="notice">
        Os avisos estão bloqueados nas configurações do navegador. Libere as notificações da
        Movah por lá para ativar aqui.
      </div>
    );
  }

  async function enable() {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        onError("Sem a sua permissão, os avisos no aparelho não são ativados.");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      });
      const json = subscription.toJSON();
      const { error } = await getSupabase().from("push_subscriptions").upsert(
        {
          user_id: meId,
          endpoint: subscription.endpoint,
          p256dh: json.keys?.p256dh ?? "",
          auth_key: json.keys?.auth ?? "",
          user_agent: window.navigator.userAgent.slice(0, 500),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "endpoint" },
      );
      if (error) throw error;
      setState("on");
      onNotice("Avisos no aparelho ativados neste aparelho.");
    } catch (err) {
      onError(friendlyErrorMessage(err, "Não foi possível ativar os avisos agora. Tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await getSupabase().from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
        await subscription.unsubscribe();
      }
      setState("off");
      onNotice("Avisos no aparelho desativados neste aparelho.");
    } catch (err) {
      onError(friendlyErrorMessage(err, "Não foi possível desativar agora. Tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row" style={{ flexWrap: "wrap" }}>
      <span className="grow">
        Avisos no aparelho: <strong>{state === "on" ? "ativados neste aparelho" : "desativados"}</strong>
      </span>
      {state === "on" ? (
        <button type="button" className="btn secondary small" disabled={busy} onClick={() => void disable()}>
          Desativar neste aparelho
        </button>
      ) : (
        <button type="button" className="btn small" disabled={busy || state === "checking"} onClick={() => void enable()}>
          Ativar avisos neste aparelho
        </button>
      )}
    </div>
  );
}

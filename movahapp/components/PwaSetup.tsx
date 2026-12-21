"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Icon } from "@/components/icons";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const INSTALL_DISMISSED_KEY = "movah-install-dismissed-at";
const PUSH_INVITE_DISMISSED_KEY = "movah-push-invite-dismissed-at";
// Chave PÚBLICA VAPID da Movah: ela é pública por desenho e pode ficar no
// código. A chave privada vive só nos secrets da função de envio no
// Supabase (supabase/functions/movah-push), nunca aqui.
const VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
  "BOiUMqz2qZFI-ehOOhWrS5bk9IXgqNWwyMjc_ii_io8uYGf9nAjgQydIJkYtqK_mSpztbDVV3xj_m3EO3ORnrd8";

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
      // Antes de mostrar o aviso push, o service worker pergunta se a
      // pessoa já está com aquela conversa aberta na frente (aí o som
      // interno já tocou e o aviso do sistema duplicaria).
      const onSwMessage = (event: MessageEvent) => {
        if (!event.data || event.data.type !== "MOVAH_PUSH_CHECK") return;
        const w = window as unknown as { __movahViewingConversation?: () => string | null };
        const viewing = w.__movahViewingConversation?.() ?? null;
        event.ports[0]?.postMessage({ viewing: viewing !== null && viewing === event.data.conversationId });
      };
      navigator.serviceWorker.addEventListener("message", onSwMessage);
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
      return () => {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      };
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

type PushState = "checking" | "unsupported" | "ios-install" | "off" | "on" | "denied";

function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function saveSubscription(meId: string, subscription: PushSubscription): Promise<void> {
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
}

function usePushState(meId: string) {
  const [state, setState] = useState<PushState>("checking");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      if (!pushSupported()) {
        // No iPhone sem instalar, o PushManager nem existe: explica o caminho.
        if (!cancelled) setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (!cancelled) setState("denied");
        return;
      }
      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (subscription && Notification.permission === "granted") {
          // Re-sincroniza: se o aparelho trocou o endereço de aviso,
          // o banco fica com o atual em vez de um morto.
          await saveSubscription(meId, subscription).catch(() => undefined);
          if (!cancelled) setState("on");
        } else if (!cancelled) {
          setState("off");
        }
      } catch {
        if (!cancelled) setState("off");
      }
    }
    void check();
    return () => { cancelled = true; };
  }, [meId]);

  async function enable(): Promise<boolean> {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return false;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      });
      await saveSubscription(meId, subscription);
      setState("on");
      return true;
    } catch {
      setState("off");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function disable(): Promise<boolean> {
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await getSupabase().from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
        await subscription.unsubscribe();
      }
      setState("off");
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { state, busy, enable, disable };
}

const PUSH_EXPLAINER =
  "Com os avisos ativados, o celular toca e mostra a notificação mesmo com a Movah " +
  "fechada ou a tela bloqueada — mensagem, curtida, comentário, seguidor e avisos " +
  "de venda pra quem é admin. O som e o volume são os do próprio aparelho: a Movah " +
  "não controla o volume do toque.";

/**
 * Avisos no aparelho (push), em Configurações. Ativar pede a permissão do
 * sistema e guarda a assinatura deste aparelho no banco (só do dono);
 * desativar apaga a assinatura de verdade.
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
  const { state, busy, enable, disable } = usePushState(meId);

  if (state === "ios-install") {
    return (
      <div className="notice">
        <strong>Avisos no aparelho:</strong> no iPhone, eles só funcionam com a Movah na
        tela de início. Toque em <strong>Compartilhar</strong> no Safari, depois em{" "}
        <strong>“Adicionar à Tela de Início”</strong>, abra a Movah pelo ícone e volte aqui
        para ativar. {PUSH_EXPLAINER}
      </div>
    );
  }
  if (state === "unsupported") {
    return (
      <div className="notice">
        Este navegador não suporta avisos no aparelho. No Android, abra a Movah no Chrome
        (de preferência instalada na tela inicial); no iPhone, instale na tela de início.
      </div>
    );
  }
  if (state === "denied") {
    return (
      <div className="notice">
        Os avisos estão bloqueados nas configurações do aparelho/navegador. Libere as
        notificações da Movah por lá e volte aqui para ativar.
      </div>
    );
  }

  return (
    <div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <span className="grow">
          Avisos no aparelho:{" "}
          <strong>{state === "on" ? "ativados neste aparelho" : "desativados"}</strong>
        </span>
        {state === "on" ? (
          <button
            type="button"
            className="btn secondary small"
            disabled={busy}
            onClick={() => void disable().then((ok) =>
              ok ? onNotice("Avisos desativados neste aparelho.") : onError("Não foi possível desativar agora. Tente de novo."),
            )}
          >
            Desativar neste aparelho
          </button>
        ) : (
          <button
            type="button"
            className="btn small"
            disabled={busy || state === "checking"}
            onClick={() => void enable().then((ok) =>
              ok
                ? onNotice("Avisos ativados: o celular toca mesmo com a tela bloqueada.")
                : onError("Sem a sua permissão, os avisos não são ativados."),
            )}
          >
            Ativar avisos neste aparelho
          </button>
        )}
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>{PUSH_EXPLAINER}</p>
      {state === "on" && (
        <p className="muted small" style={{ marginBottom: 0 }}>
          O aviso chega mas <strong>não faz som</strong>? Confira no celular: abra as
          configurações de notificações do Chrome/Movah e deixe o <strong>som ligado</strong>{" "}
          (categoria de notificações em “Alertas”/com som), desligue o{" "}
          <strong>Não Perturbe</strong> e suba o <strong>volume de notificações</strong>.
          Quem toca é o aparelho — a Movah não controla esse volume.
        </p>
      )}
    </div>
  );
}

/**
 * Convite pra ativar os avisos, no momento certo: na tela de Notificações,
 * quando a pessoa já está vendo o valor deles — nunca na chegada ao app.
 * Some por 14 dias se dispensado e pra sempre depois de ativar.
 */
export function PushInvite({
  meId,
  onNotice,
  onError,
}: {
  meId: string;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const { state, busy, enable } = usePushState(meId);
  const [dismissed, setDismissed] = useState(() => {
    try {
      const dismissedAt = Number(window.localStorage.getItem(PUSH_INVITE_DISMISSED_KEY) ?? 0);
      return Date.now() - dismissedAt < 14 * 24 * 60 * 60 * 1000;
    } catch {
      return false;
    }
  });

  if (dismissed || state === "checking" || state === "on" || state === "denied" || state === "unsupported") {
    return null;
  }

  function dismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(PUSH_INVITE_DISMISSED_KEY, String(Date.now()));
    } catch {
      // Só esconde nesta sessão.
    }
  }

  return (
    <section className="card panel" aria-label="Ativar avisos no aparelho">
      <strong>Receba avisos mesmo com o celular bloqueado</strong>
      {state === "ios-install" ? (
        <p className="muted small">
          No iPhone, primeiro adicione a Movah à tela de início (Compartilhar →
          “Adicionar à Tela de Início”), abra pelo ícone e ative os avisos em
          Configurações. O som e o volume são os do aparelho.
        </p>
      ) : (
        <p className="muted small">
          Mensagem, curtida e venda nova tocam no aparelho mesmo com a Movah fechada.
          O som e o volume são os do próprio celular.
        </p>
      )}
      <div className="row" style={{ flexWrap: "wrap" }}>
        {state === "off" && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void enable().then((ok) =>
              ok
                ? onNotice("Avisos ativados: o celular toca mesmo com a tela bloqueada.")
                : onError("Sem a sua permissão, os avisos não são ativados."),
            )}
          >
            Ativar avisos
          </button>
        )}
        <button type="button" className="btn secondary small" onClick={dismiss}>
          Agora não
        </button>
      </div>
    </section>
  );
}

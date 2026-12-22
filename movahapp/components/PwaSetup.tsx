"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Icon } from "@/components/icons";
import { isInstalledApp } from "@/lib/auth";
import { claimPushSubscription, serviceWorkerReady } from "@/lib/push";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const INSTALL_DISMISSED_KEY = "movah-install-dismissed-at";
const PUSH_INVITE_DISMISSED_KEY = "movah-push-invite-dismissed-at";
// Regra do dono: aviso vem ATIVADO por padrão. Só fica desativado quem
// desativou de propósito — esta marca guarda essa escolha por conta
// neste aparelho, pra nunca reativar nem ficar convidando de novo.
const PUSH_DISABLED_PREFIX = "movah-push-disabled:";

function pushDisabledByChoice(meId: string): boolean {
  try {
    return window.localStorage.getItem(PUSH_DISABLED_PREFIX + meId) === "1";
  } catch {
    return false;
  }
}

function setPushDisabledByChoice(meId: string, disabled: boolean) {
  try {
    if (disabled) window.localStorage.setItem(PUSH_DISABLED_PREFIX + meId, "1");
    else window.localStorage.removeItem(PUSH_DISABLED_PREFIX + meId);
  } catch {
    // Sem armazenamento: vale só nesta sessão.
  }
}

function pushInviteDismissedRecently(): boolean {
  try {
    const dismissedAt = Number(window.localStorage.getItem(PUSH_INVITE_DISMISSED_KEY) ?? 0);
    return Date.now() - dismissedAt < 14 * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}
// Chave PÚBLICA VAPID da Movah: ela é pública por desenho e pode ficar no
// código. A chave privada vive só nos secrets da função de envio no
// Supabase (supabase/functions/movah-push), nunca aqui.
const VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
  "BOiUMqz2qZFI-ehOOhWrS5bk9IXgqNWwyMjc_ii_io8uYGf9nAjgQydIJkYtqK_mSpztbDVV3xj_m3EO3ORnrd8";

function isStandalone(): boolean {
  return isInstalledApp();
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

function isDesktopLike(): boolean {
  return window.matchMedia("(min-width: 901px) and (pointer: fine)").matches;
}

function useDesktopLike(): boolean {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 901px) and (pointer: fine)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return desktop;
}

/**
 * Registra o service worker (cache só da casca pública), avisa quando há
 * versão nova sem prender a pessoa na antiga e convida a instalar o app
 * depois do login — com instrução do iPhone, onde não há botão automático.
 */
export default function PwaSetup({ meId, onNotice, onError, hideInstallCard = false }: { meId: string; onNotice: (message: string) => void; onError: (message: string) => void; hideInstallCard?: boolean }) {
  const push = usePushState(meId);
  const desktop = useDesktopLike();
  const [pushDismissed, setPushDismissed] = useState(() => pushInviteDismissedRecently());
  // Aviso ativado é o padrão: logo ao entrar, quem ainda não ativou
  // (e nunca desativou de propósito) vê o convite com explicação
  // simples. A janelinha de permissão é do próprio aparelho — só
  // aparece depois do toque em "Ativar avisos".
  const showPushPrompt =
    !pushDismissed && !push.disabledByChoice && push.state === "off" && !hideInstallCard;

  function dismissPushPrompt() {
    setPushDismissed(true);
    try {
      window.localStorage.setItem(PUSH_INVITE_DISMISSED_KEY, String(Date.now()));
    } catch {
      // Só esconde nesta sessão.
    }
  }
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [iosStepsOpen, setIosStepsOpen] = useState(false);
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
      let hadController = Boolean(navigator.serviceWorker.controller);
      // Não recarrega com campo focado com conteúdo: texto escrito
      // (legenda, mensagem, comentário) não pode sumir por causa de
      // versão nova. Espera a pessoa sair do campo ou apagar o texto.
      const hasFocusedContent = () => {
        const active = document.activeElement as HTMLElement | null;
        if (!active) return false;
        if (active.tagName === "TEXTAREA") {
          return Boolean((active as HTMLTextAreaElement).value.trim());
        }
        if (active.tagName === "INPUT") {
          const input = active as HTMLInputElement;
          const textLike = ["text", "search", "email", "password", "tel", "url", "number", "date", ""]
            .includes(input.type.toLowerCase());
          return textLike && Boolean(input.value.trim());
        }
        return Boolean(active.isContentEditable && active.textContent?.trim());
      };
      // Versão nova NUNCA recarrega no meio do uso: recarregar com a
      // pessoa na frente parece o app fechando sozinho. A troca fica
      // pendente e só acontece quando o app sai da frente (segundo
      // plano/tela bloqueada) — ao voltar, já está na versão nova,
      // sem interromper nada e sem perder texto digitado.
      let updatePending = false;
      const reloadInBackground = () => {
        if (!updatePending || refreshing) return;
        if (document.visibilityState !== "hidden") return;
        if (hasFocusedContent()) return; // rascunho digitado não se perde
        try {
          const lastReload = Number(window.sessionStorage.getItem("movah-sw-reloaded") ?? 0);
          if (Date.now() - lastReload < 60000) return;
          window.sessionStorage.setItem("movah-sw-reloaded", String(Date.now()));
        } catch { /* segue sem a marca */ }
        refreshing = true;
        window.location.reload();
      };
      const onControllerChange = () => {
        // Na primeira instalação não há o que trocar.
        if (!hadController) {
          hadController = true;
          return;
        }
        updatePending = true;
        reloadInBackground();
      };
      document.addEventListener("visibilitychange", reloadInBackground);
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      // Antes de mostrar o aviso push, o service worker pergunta se a
      // pessoa já está com aquela conversa aberta na frente (aí o som
      // interno já tocou e o aviso do sistema duplicaria).
      const onSwMessage = (event: MessageEvent) => {
        if (!event.data || event.data.type !== "MOVAH_PUSH_CHECK") return;
        const w = window as unknown as { __movahViewingConversation?: () => string | null };
        const viewing = w.__movahViewingConversation?.() ?? null;
        event.ports[0]?.postMessage({
          viewing: viewing !== null && viewing === event.data.conversationId,
          // App aberto na frente: o som interno já toca; o aviso do
          // sistema entra mudo pra não duplicar o som.
          foreground: document.visibilityState === "visible" && document.hasFocus(),
        });
      };
      navigator.serviceWorker.addEventListener("message", onSwMessage);
      let checkUpdate: (() => void) | null = null;
      let updateTimer = 0;
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((registration) => {
          if (registration.waiting && navigator.serviceWorker.controller) {
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
          }
          void registration.update().catch(() => undefined);
          registration.addEventListener("updatefound", () => {
            const worker = registration.installing;
            if (!worker) return;
            worker.addEventListener("statechange", () => {
              if (worker.state === "installed" && navigator.serviceWorker.controller) {
                worker.postMessage({ type: "SKIP_WAITING" });
              }
            });
          });
          // Procura versão nova ao voltar para o app, sem ficar preso na velha.
          checkUpdate = () => {
            if (document.visibilityState === "visible") void registration.update().catch(() => undefined);
          };
          document.addEventListener("visibilitychange", checkUpdate);
          // App aberto por horas também procura versão nova sozinho.
          updateTimer = window.setInterval(checkUpdate, 15 * 60 * 1000);
        })
        .catch(() => undefined);
      return () => {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
        document.removeEventListener("visibilitychange", reloadInBackground);
        if (checkUpdate) document.removeEventListener("visibilitychange", checkUpdate);
        if (updateTimer) window.clearInterval(updateTimer);
      };
    }
  }, []);

  useEffect(() => {
    if (dismissed) return;
    const stashed = (window as Window & { __movahInstallPrompt?: BeforeInstallPromptEvent | null })
      .__movahInstallPrompt;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (stashed) setInstallEvent(stashed);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      (window as Window & { __movahInstallPrompt?: BeforeInstallPromptEvent | null })
        .__movahInstallPrompt = event as BeforeInstallPromptEvent;
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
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
    if (!installEvent) {
      // Sem convite do navegador: mostra o passo a passo aqui mesmo.
      setIosStepsOpen(true);
      return;
    }
    const event = installEvent;
    (window as Window & { __movahInstallPrompt?: BeforeInstallPromptEvent | null })
      .__movahInstallPrompt = null;
    setInstallEvent(null);
    try {
      await event.prompt();
      const choice = await event.userChoice.catch(() => null);
      if (choice?.outcome === "accepted") {
        onNotice("Movah instalada. Abra pelo ícone na tela inicial.");
        setDismissed(true);
        return;
      }
    } catch {
      // Cai no passo a passo abaixo.
    }
    // Fechou ou não deu: o passo a passo aparece, nunca fica sem acontecer nada.
    setIosStepsOpen(true);
  }

  return (
    <>
      {showPushPrompt && (
        <aside className="install-float-card" aria-label="Ativar avisos da Movah">
          <button
            type="button"
            className="install-float-close"
            aria-label="Agora não"
            onClick={dismissPushPrompt}
          >
            <Icon name="close" size={16} />
          </button>
          <span className="install-float-tile" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/movah-icon-v2.png" alt="" />
          </span>
          <span className="install-float-copy">
            <strong>Ative os avisos da Movah</strong>
            <span>
              {desktop
                ? "Mensagem, curtida, comentário e seguidor novo sobem como card na tela e tocam som, mesmo com a aba fechada."
                : "Mensagem, curtida, comentário e seguidor novo tocam e aparecem na tela, mesmo com a Movah fechada ou o celular bloqueado."}{" "}
              O aparelho vai pedir sua permissão — toque em <strong>Permitir</strong>. Dá pra
              desativar quando quiser em Configurações.
            </span>
            <span className="row" style={{ flexWrap: "wrap", marginTop: ".35rem" }}>
              <button
                type="button"
                className="btn small install-float-btn"
                disabled={push.busy}
                onClick={() => void push.enable().then((ok) =>
                  ok
                    ? onNotice(desktop
                        ? "Avisos ativados neste computador. Em Configurações você pode enviar um teste."
                        : "Avisos ativados: o celular toca mesmo com a tela bloqueada.")
                    : onError("Sem a sua permissão, os avisos não são ativados. Você pode ativar depois em Configurações."),
                )}
              >
                Ativar avisos
              </button>
              <button type="button" className="btn secondary small" onClick={dismissPushPrompt}>
                Agora não
              </button>
            </span>
          </span>
        </aside>
      )}
      {!dismissed && !hideInstallCard && !showPushPrompt && (
        <aside className="install-float-card" aria-label="Baixar o aplicativo da Movah">
          <button
            type="button"
            className="install-float-close"
            aria-label="Fechar convite para baixar o aplicativo"
            onClick={dismissInstall}
          >
            <Icon name="close" size={16} />
          </button>
          <span className="install-float-tile" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/movah-icon-v2.png" alt="" />
          </span>
          <span className="install-float-copy">
            <strong>Baixe o aplicativo da Movah</strong>
            <span>Tela toda e avisos no celular, direto da tela inicial.</span>
            {iosStepsOpen && (
              <span className="install-float-steps">
                {showIosHelp ? (
                  <>
                    No Safari, toque em <strong>Compartilhar</strong> e depois em{" "}
                    <strong>“Adicionar à Tela de Início”</strong>.
                  </>
                ) : (
                  <>
                    Toque nos <strong>três pontinhos</strong> do navegador e depois em{" "}
                    <strong>“Instalar aplicativo”</strong>.
                  </>
                )}
              </span>
            )}
          </span>
          {installEvent ? (
            <button type="button" className="btn small install-float-btn" onClick={() => void install()}>
              <Icon name="download" size={16} />Instalar
            </button>
          ) : showIosHelp ? (
            <button
              type="button"
              className="btn small install-float-btn"
              onClick={() => setIosStepsOpen((open) => !open)}
            >
              <Icon name="download" size={16} />Instalar
            </button>
          ) : (
            <a className="btn small install-float-btn" href="/instalar?baixar=1">
              <Icon name="download" size={16} />Instalar
            </a>
          )}
        </aside>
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
  // Claim: o endpoint passa a ser desta conta (sai da anterior).
  await claimPushSubscription(meId, subscription);
}

function usePushState(meId: string) {
  const [state, setState] = useState<PushState>("checking");
  const [busy, setBusy] = useState(false);
  const [disabledByChoice, setDisabledByChoice] = useState(() => pushDisabledByChoice(meId));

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
        const registration = await serviceWorkerReady();
        const subscription = await registration.pushManager.getSubscription();
        if (subscription && Notification.permission === "granted") {
          // Re-sincroniza e reivindica o endpoint pra conta atual.
          // "Ativado" só depois de salvar de verdade: se a gravação
          // falhar, a tela mostra desativado, nunca um falso ativado.
          try {
            await saveSubscription(meId, subscription);
            // Está ativado de verdade: qualquer marca antiga de
            // "desativado" não vale mais.
            setPushDisabledByChoice(meId, false);
            if (!cancelled) { setDisabledByChoice(false); setState("on"); }
          } catch {
            if (!cancelled) setState("off");
          }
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
      const registration = await serviceWorkerReady();
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      });
      await saveSubscription(meId, subscription);
      setPushDisabledByChoice(meId, false);
      setDisabledByChoice(false);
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
      const registration = await serviceWorkerReady();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await getSupabase().from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
        await subscription.unsubscribe();
      }
      // Desativou de propósito: fica desativado até a pessoa
      // reativar em Configurações. Nada de convite de novo.
      setPushDisabledByChoice(meId, true);
      setDisabledByChoice(true);
      setState("off");
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendTest(): Promise<{ ok: boolean; message: string }> {
    setBusy(true);
    try {
      const registration = await serviceWorkerReady();
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription || Notification.permission !== "granted") {
        setState(Notification.permission === "denied" ? "denied" : "off");
        return { ok: false, message: "Ative os avisos neste aparelho antes de enviar o teste." };
      }
      // Garante que o servidor conhece exatamente a assinatura deste
      // navegador/aparelho; o teste nunca vai para os outros aparelhos.
      await saveSubscription(meId, subscription);
      const { data, error } = await getSupabase().functions.invoke("movah-push", {
        body: { type: "push_test", endpoint: subscription.endpoint },
      });
      if (error) {
        let message = "Não foi possível enviar o aviso de teste agora. Tente de novo.";
        const context = (error as { context?: Response }).context;
        if (context) {
          const detail = (await context.clone().json().catch(() => null)) as { error?: string } | null;
          if (detail?.error === "cooldown") {
            message = "O teste acabou de ser enviado. Espere alguns segundos para testar de novo.";
          } else if (detail?.error === "subscription_not_found") {
            message = "Este aparelho não está registrado. Desative e ative os avisos de novo.";
          }
        }
        return { ok: false, message };
      }
      const result = data as { ok?: boolean; sent?: number } | null;
      if (!result?.ok || result.sent !== 1) {
        return { ok: false, message: "Não foi possível confirmar o teste agora. Tente de novo." };
      }
      return {
        ok: true,
        message: isDesktopLike()
          ? "Teste enviado. O card da Movah deve subir na tela do computador e tocar o som do sistema."
          : "Teste enviado. O aviso da Movah deve aparecer neste aparelho e tocar o som do sistema.",
      };
    } catch {
      return { ok: false, message: "Não foi possível enviar o aviso de teste agora. Tente de novo." };
    } finally {
      setBusy(false);
    }
  }

  return { state, busy, disabledByChoice, enable, disable, sendTest };
}

const PUSH_EXPLAINER_MOBILE =
  "Com os avisos ativados, o celular toca e mostra a notificação mesmo com a Movah " +
  "fechada ou a tela bloqueada — mensagem, curtida, comentário, seguidor e avisos " +
  "de venda pra quem é admin. O som e o volume são os do próprio aparelho: a Movah " +
  "não controla o volume do toque.";

const PUSH_EXPLAINER_DESKTOP =
  "No computador, permita as notificações uma vez: quando chegar mensagem, sobe um " +
  "card da Movah na tela e toca o som do sistema, mesmo com a aba da Movah fechada, " +
  "enquanto o Chrome ou o Edge estiver aberto. Instalar a Movah como aplicativo no " +
  "computador deixa a experiência ainda melhor. Com o navegador totalmente fechado, " +
  "o aviso depende do navegador e do sistema, então pode só aparecer quando ele abrir de novo.";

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
  const { state, busy, enable, disable, sendTest } = usePushState(meId);
  const desktop = useDesktopLike();
  const explainer = desktop ? PUSH_EXPLAINER_DESKTOP : PUSH_EXPLAINER_MOBILE;

  if (state === "ios-install") {
    return (
      <div className="notice">
        <strong>Avisos no aparelho:</strong> no iPhone, eles só funcionam com a Movah na
        tela de início. Toque em <strong>Compartilhar</strong> no Safari, depois em{" "}
        <strong>“Adicionar à Tela de Início”</strong>, abra a Movah pelo ícone e volte aqui
        para ativar. {explainer}
      </div>
    );
  }
  if (state === "unsupported") {
    return (
      <div className="notice">
        Este navegador não suporta avisos no aparelho. No computador, abra a Movah no
        Chrome ou no Edge atualizado; no Android, use o Chrome (de preferência instalada
        na tela inicial); no iPhone, instale na tela de início.
      </div>
    );
  }
  if (state === "denied") {
    return (
      <div className="notice">
        Os avisos estão bloqueados nas configurações do aparelho/navegador.{" "}
        {desktop
          ? "No Chrome ou no Edge, clique no cadeado ao lado do endereço da Movah, permita as notificações e volte aqui para ativar."
          : "Libere as notificações da Movah por lá e volte aqui para ativar."}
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
                ? onNotice(desktop
                    ? "Avisos ativados neste computador. Envie um teste para ver o card subir."
                    : "Avisos ativados: o celular toca mesmo com a tela bloqueada.")
                : onError("Sem a sua permissão, os avisos não são ativados."),
            )}
          >
            Ativar avisos neste aparelho
          </button>
        )}
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>{explainer}</p>
      {state === "on" && (
        <div className="row" style={{ flexWrap: "wrap", marginTop: "0.75rem" }}>
          <button
            type="button"
            className="btn secondary small"
            disabled={busy}
            onClick={() => void sendTest().then((result) =>
              result.ok ? onNotice(result.message) : onError(result.message),
            )}
          >
            {busy ? "Enviando teste..." : "Enviar aviso de teste neste aparelho"}
          </button>
          <span className="muted small">
            {desktop
              ? "Depois de clicar, você pode minimizar ou fechar a aba: o card deve subir na tela."
              : "O teste chega só neste aparelho e não entra na aba de notificações."}
          </span>
        </div>
      )}
      {state === "on" && (
        <p className="muted small" style={{ marginBottom: 0 }}>
          O aviso chega mas <strong>não faz som</strong>?{" "}
          {desktop ? (
            <>
              Confira se o Chrome/Edge e a Movah estão permitidos nas notificações do
              Windows/macOS, se o <strong>Não Perturbe/Foco</strong> está desligado e se o
              volume do computador está audível. Quem toca é o sistema — a Movah não
              controla esse volume.
            </>
          ) : (
            <>
              Confira no celular: abra as configurações de notificações do Chrome/Movah e
              deixe o <strong>som ligado</strong> (categoria de notificações em
              “Alertas”/com som), desligue o <strong>Não Perturbe</strong> e suba o{" "}
              <strong>volume de notificações</strong>. Quem toca é o aparelho — a Movah
              não controla esse volume.
            </>
          )}
        </p>
      )}
    </div>
  );
}

/**
 * Convite pra ativar os avisos na tela de Notificações, reforçando o
 * card da entrada. Aviso ativado é o padrão: some por 14 dias se a
 * pessoa dispensar, pra sempre depois de ativar — e nunca aparece
 * pra quem desativou de propósito em Configurações.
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
  const { state, busy, disabledByChoice, enable } = usePushState(meId);
  const desktop = useDesktopLike();
  const [dismissed, setDismissed] = useState(() => pushInviteDismissedRecently());

  if (dismissed || disabledByChoice || state === "checking" || state === "on" || state === "denied" || state === "unsupported") {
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
      <strong>{desktop ? "Receba um card na tela quando chegar mensagem" : "Receba avisos mesmo com o celular bloqueado"}</strong>
      {state === "ios-install" ? (
        <p className="muted small">
          No iPhone, primeiro adicione a Movah à tela de início (Compartilhar →
          “Adicionar à Tela de Início”), abra pelo ícone e ative os avisos em
          Configurações. O som e o volume são os do aparelho.
        </p>
      ) : (
        <p className="muted small">
          {desktop
            ? "Mensagem, curtida e venda nova sobem como card no computador e tocam o som do sistema, mesmo com a aba fechada enquanto o navegador estiver aberto."
            : "Mensagem, curtida e venda nova tocam no aparelho mesmo com a Movah fechada. O som e o volume são os do próprio celular."}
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
                ? onNotice(desktop
                    ? "Avisos ativados neste computador. Em Configurações você pode enviar um teste."
                    : "Avisos ativados: o celular toca mesmo com a tela bloqueada.")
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

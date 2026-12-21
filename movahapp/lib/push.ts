import { getSupabase } from "@/lib/supabase";

/**
 * serviceWorker.ready com teto: se o service worker travar (nunca
 * ativar), quem chamou recebe erro e mostra saída — nada de botão
 * girando pra sempre em ativar/desativar/testar avisos.
 */
export async function serviceWorkerReady(timeoutMs = 6000): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new Error("service worker timeout")), timeoutMs);
    }),
  ]);
}

/**
 * Assinatura de avisos (push) deste aparelho.
 *
 * Um aparelho pode trocar de conta: o endpoint é o mesmo, então salvar
 * é sempre um "claim" — a assinatura passa a ser da conta atual e sai
 * da anterior. Sem isso, o aparelho continuava recebendo aviso da
 * conta antiga (ou a gravação era barrada pela regra do dono anterior
 * e a tela fingia que estava ativado).
 */
export async function claimPushSubscription(
  meId: string,
  subscription: PushSubscription,
): Promise<void> {
  const json = subscription.toJSON();
  const { error } = await getSupabase().rpc("claim_push_subscription", {
    p_endpoint: subscription.endpoint,
    p_p256dh: json.keys?.p256dh ?? "",
    p_auth_key: json.keys?.auth ?? "",
    p_user_agent: window.navigator.userAgent.slice(0, 500),
  });
  if (!error) return;
  // Banco ainda sem a função nova (janela de publicação): grava do
  // jeito antigo. Se o endpoint for de outra conta, isso falha — e
  // quem chama mostra "desativado", nunca um "ativado" de mentira.
  const missingRpc = /claim_push_subscription|function.*does not exist|pgrst202/i.test(
    `${error.code ?? ""} ${error.message}`,
  );
  if (!missingRpc) throw error;
  const { error: upsertError } = await getSupabase().from("push_subscriptions").upsert(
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
  if (upsertError) throw upsertError;
}

/**
 * Desvincula os avisos deste aparelho da conta que está saindo:
 * apaga a linha no banco (ainda com sessão) e cancela a assinatura no
 * navegador. Chamar ANTES do signOut. Falha aqui não trava a saída,
 * mas tentamos sempre — aviso da conta anterior no aparelho é vazamento.
 */
export async function detachPushSubscription(): Promise<void> {
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    const registration = await serviceWorkerReady(2500).catch(() => null);
    if (!registration) return;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    await getSupabase()
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", subscription.endpoint)
      .then(() => undefined, () => undefined);
    await subscription.unsubscribe().catch(() => undefined);
  } catch {
    // Sair da conta nunca fica preso por causa do push.
  }
}

/**
 * Troca de senha derruba os avisos dos OUTROS aparelhos: apaga as
 * assinaturas da conta, menos a deste aparelho (que continua
 * recebendo). A regra do banco só deixa apagar as próprias linhas.
 * Se não der pra saber qual é a deste aparelho, apaga todas — aviso
 * em aparelho que perdeu a sessão é pior que reativar aqui.
 * Devolve false se a limpeza falhou (quem chamou avisa a pessoa).
 */
export async function revokeOtherPushSubscriptions(meId: string): Promise<boolean> {
  try {
    let currentEndpoint: string | null = null;
    let knownCurrent = false;
    if ("serviceWorker" in navigator && "PushManager" in window) {
      const registration = await serviceWorkerReady(2500).catch(() => null);
      if (registration) {
        const subscription = await registration.pushManager.getSubscription().catch(() => null);
        currentEndpoint = subscription?.endpoint ?? null;
        knownCurrent = true;
      }
    } else {
      knownCurrent = true;
    }
    let query = getSupabase().from("push_subscriptions").delete().eq("user_id", meId);
    if (knownCurrent && currentEndpoint) query = query.neq("endpoint", currentEndpoint);
    const { error } = await query;
    return !error;
  } catch {
    return false;
  }
}

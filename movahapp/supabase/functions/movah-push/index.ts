// Movah — envio de notificação push (Web Push / VAPID).
//
// Disparada pelo banco (trigger em public.notifications via pg_net) a cada
// notificação interna nova. A chave privada VAPID e o segredo compartilhado
// vivem SÓ nos secrets desta função no Supabase — nunca neste arquivo, no
// repositório ou no frontend. A chave pública correspondente está no app
// (components/PwaSetup.tsx), porque ela é pública por desenho.
//
// Segurança: o disparo do banco exige o cabeçalho x-movah-push-secret igual
// ao secret. O aviso de teste das Configurações é o único outro caminho: ele
// exige a sessão da própria pessoa, só envia para a assinatura daquele
// aparelho, tem texto fixo e espera entre testes (claim_push_test no banco).
// Assinatura morta (404/410 do serviço de push) é apagada do banco. Nenhum
// dado de saúde/evolução passa por aqui.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("MOVAH_VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("MOVAH_VAPID_PRIVATE_KEY") ?? "";
const PUSH_SECRET = Deno.env.get("MOVAH_PUSH_SECRET") ?? "";
const VAPID_SUBJECT = "https://movah.vercel.app";

interface NotificationPayload {
  notification_id?: string;
  recipient_id?: string;
  actor_id?: string | null;
  type?: string;
  entity_type?: string | null;
  entity_id?: string | null;
  // Mensagem exata que gerou o aviso (corpo certo, sem pegar a
  // última da conversa se outra chegou no meio).
  message_id?: string | null;
  message?: string;
  // Só no aviso de teste: assinatura exata deste navegador/aparelho.
  endpoint?: string;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-movah-push-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: corsHeaders });
}

interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
}

function base64UrlToBytes(value: string): Uint8Array {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  // Chave secreta nova (sb_secret_...) vai só no apikey; JWT antigo
  // (service_role) também vai como Bearer. Misturar dá 403 no PostgREST.
  const headers: Record<string, string> = {
    apikey: SERVICE_ROLE_KEY,
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (SERVICE_ROLE_KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${SERVICE_ROLE_KEY}`;
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers });
}

async function authenticatedUserId(request: Request): Promise<string | null> {
  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return null;
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SERVICE_ROLE_KEY,
        Authorization: authorization,
      },
    });
    if (!response.ok) return null;
    const user = (await response.json()) as { id?: string };
    return typeof user.id === "string" && user.id ? user.id : null;
  } catch {
    return null;
  }
}

async function vapidJwt(audience: string): Promise<string> {
  const header = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToBase64Url(
    new TextEncoder().encode(
      JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: VAPID_SUBJECT }),
    ),
  );
  const unsigned = `${header}.${claims}`;
  const publicBytes = base64UrlToBytes(VAPID_PUBLIC_KEY);
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: bytesToBase64Url(publicBytes.slice(1, 33)),
      y: bytesToBase64Url(publicBytes.slice(33, 65)),
      d: VAPID_PRIVATE_KEY,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

/** Criptografa o payload no formato aes128gcm (RFC 8291). */
async function encryptPayload(subscription: PushSubscriptionRow, payload: string): Promise<Uint8Array> {
  const uaPublic = base64UrlToBytes(subscription.p256dh);
  const authSecret = base64UrlToBytes(subscription.auth_key);

  const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const ephemeralPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, ephemeral.privateKey, 256),
  );

  const encoder = new TextEncoder();
  async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
    const baseKey = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
    return new Uint8Array(
      await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, baseKey, length * 8),
    );
  }

  // IKM = HKDF(auth_secret, ECDH secret, "WebPush: info" || 0x00 || ua_public || ephemeral_public)
  const ikm = await hkdf(
    authSecret,
    sharedSecret,
    concatBytes(encoder.encode("WebPush: info"), new Uint8Array([0]), uaPublic, ephemeralPublic),
    32,
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, concatBytes(encoder.encode("Content-Encoding: aes128gcm"), new Uint8Array([0])), 16);
  const nonce = await hkdf(salt, ikm, concatBytes(encoder.encode("Content-Encoding: nonce"), new Uint8Array([0])), 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  // Registro único: texto + delimitador 0x02 (último registro).
  const plaintext = concatBytes(encoder.encode(payload), new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, plaintext),
  );

  // Cabeçalho aes128gcm: salt(16) || record size(4) || keyid len(1) || keyid(ephemeral public)
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concatBytes(salt, recordSize, new Uint8Array([ephemeralPublic.length]), ephemeralPublic, ciphertext);
}

async function sendPush(
  subscription: PushSubscriptionRow,
  payload: string,
  ttlSeconds: number,
): Promise<"sent" | "dead" | "failed"> {
  try {
    const endpoint = new URL(subscription.endpoint);
    const jwt = await vapidJwt(endpoint.origin);
    const body = await encryptPayload(subscription, payload);
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${jwt}, k=${VAPID_PUBLIC_KEY}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(ttlSeconds),
        Urgency: "high",
      },
      body,
    });
    if (response.status === 404 || response.status === 410) return "dead";
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

function destinationUrl(notification: NotificationPayload): string {
  const type = notification.type ?? "";
  const entityId = notification.entity_id ?? "";
  if (type === "admin_sale" || type === "admin_pix_reported" || type === "admin_buyer_cancelled" || type === "admin_address_corrected") {
    return "/admin?section=orders";
  }
  if (type === "admin_report") return "/admin?section=reports";
  if (type === "admin_user") return "/admin?section=users";
  switch (notification.entity_type) {
    case "conversation":
      return entityId ? `/?conversa=${entityId}` : "/#/mensagens";
    case "post":
      return entityId ? `/?post=${entityId}` : "/";
    case "profile":
      return entityId ? `/?profile=${entityId}` : "/";
    case "program":
      return entityId ? `/?programa=${entityId}` : "/#/compras";
    case "product":
      return entityId ? `/?produto=${entityId}` : "/#/loja";
    case "order":
    case "payment":
      return "/#/compras";
    case "story":
      return entityId ? `/?story=${entityId}` : "/#/inicio";
    case "challenge":
      // Desafio/oferta abre o desafio, nunca o perfil de quem mandou.
      return entityId ? `/?desafio=${entityId}` : "/#/desafios";
    default:
      if (type === "message" && entityId) return `/?conversa=${entityId}`;
      if (notification.actor_id) return `/?profile=${notification.actor_id}`;
      return "/#/notificacoes";
  }
}

function tagFor(notification: NotificationPayload): string {
  if (notification.entity_type === "conversation" && notification.entity_id) {
    return `movah-conversa-${notification.entity_id}`;
  }
  if (notification.type?.startsWith("admin_")) return `movah-${notification.type}`;
  if (notification.entity_type && notification.entity_id) {
    return `movah-${notification.entity_type}-${notification.entity_id}`;
  }
  return `movah-${notification.type ?? "aviso"}`;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") {
    return new Response("method not allowed", { status: 405, headers: corsHeaders });
  }
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return jsonResponse({ ok: false, error: "push not configured" }, 503);
  }

  let notification: NotificationPayload;
  try {
    notification = await request.json();
  } catch {
    return new Response("invalid json", { status: 400, headers: corsHeaders });
  }

  const fromDatabase = Boolean(PUSH_SECRET) &&
    timingSafeEqual(request.headers.get("x-movah-push-secret") ?? "", PUSH_SECRET);
  const isTest = !fromDatabase && notification.type === "push_test";
  let recipientId = notification.recipient_id ?? "";

  if (isTest) {
    // Teste das Configurações: a sessão manda, nunca um recipient_id vindo
    // do navegador. Só a assinatura exata deste aparelho recebe, com texto
    // fixo definido aqui e espera entre testes reservada no banco.
    const userId = await authenticatedUserId(request);
    const endpoint = typeof notification.endpoint === "string" ? notification.endpoint : "";
    if (!userId || !endpoint || endpoint.length > 2000) {
      return jsonResponse({ ok: false, error: "unauthorized" }, 401);
    }
    recipientId = userId;
    notification = { type: "push_test", endpoint };
    const claimResponse = await rest("rpc/claim_push_test", {
      method: "POST",
      body: JSON.stringify({ p_user_id: userId, p_endpoint: endpoint }),
    });
    if (!claimResponse.ok) {
      return jsonResponse(
        { ok: false, error: "test claim failed", upstream: claimResponse.status },
        502,
      );
    }
    const claim = (await claimResponse.json().catch(() => null)) as string | null;
    if (claim === "cooldown") return jsonResponse({ ok: false, error: "cooldown" }, 429);
    if (claim !== "ok") {
      return jsonResponse({ ok: false, error: "subscription_not_found" }, 404);
    }
  } else if (!fromDatabase) {
    return new Response("unauthorized", { status: 401, headers: corsHeaders });
  }

  if (!recipientId || (!isTest && recipientId === notification.actor_id)) {
    return jsonResponse({ ok: true, sent: 0, skipped: true });
  }

  const endpointFilter = isTest && notification.endpoint
    ? `&endpoint=eq.${encodeURIComponent(notification.endpoint)}`
    : "";
  const subscriptionsResponse = await rest(
    `push_subscriptions?user_id=eq.${encodeURIComponent(recipientId)}${endpointFilter}` +
      `&select=id,endpoint,p256dh,auth_key`,
  );
  if (!subscriptionsResponse.ok) {
    return jsonResponse(
      { ok: false, error: "subscriptions lookup failed", upstream: subscriptionsResponse.status },
      502,
    );
  }
  const subscriptions = (await subscriptionsResponse.json()) as PushSubscriptionRow[];
  if (subscriptions.length === 0) {
    return isTest
      ? jsonResponse({ ok: false, error: "subscription_not_found" }, 404)
      : jsonResponse({ ok: true, sent: 0 });
  }

  // Quem mandou (nome de exibição) e, em mensagem, um trecho curto —
  // o mesmo padrão das redes; mídia vira aviso genérico, sem expor arquivo.
  let actorName = "Movah";
  if (!isTest && notification.actor_id) {
    const actorResponse = await rest(
      `profiles?id=eq.${encodeURIComponent(notification.actor_id)}&select=display_name,username`,
    );
    if (actorResponse.ok) {
      const rows = (await actorResponse.json()) as Array<{ display_name?: string; username?: string }>;
      actorName = rows[0]?.display_name?.trim() || (rows[0]?.username ? `@${rows[0].username}` : "Movah");
    }
  }
  let body = isTest
    ? "Funcionou: os avisos da Movah estão ativos neste aparelho."
    : (notification.message ?? "Você tem uma novidade na Movah.").trim();
  let groupTitle = "";
  if (!isTest && notification.type === "message" && notification.entity_id) {
    const conversationResponse = await rest(
      `conversations?id=eq.${encodeURIComponent(notification.entity_id)}&select=type,title`,
    );
    if (conversationResponse.ok) {
      const rows = (await conversationResponse.json()) as Array<{ type?: string; title?: string | null }>;
      if (rows[0]?.type === "group" && rows[0].title) groupTitle = rows[0].title;
    }
    const messageFilter = notification.message_id
      ? `id=eq.${encodeURIComponent(notification.message_id)}`
      : `conversation_id=eq.${encodeURIComponent(notification.entity_id)}` +
        `&sender_id=eq.${encodeURIComponent(notification.actor_id ?? "")}` +
        `&order=created_at.desc&limit=1`;
    const messageResponse = await rest(
      `messages?${messageFilter}&select=body,media_type,deleted_at`,
    );
    if (messageResponse.ok) {
      const rows = (await messageResponse.json()) as Array<{ body?: string | null; media_type?: string | null; deleted_at?: string | null }>;
      if (rows[0]?.deleted_at) body = "Mensagem apagada.";
      const text = rows[0]?.deleted_at ? null : rows[0]?.body?.trim();
      if (text) body = text.length > 120 ? `${text.slice(0, 117)}…` : text;
      else if (rows[0]?.media_type === "image") body = "Enviou uma foto.";
      else if (rows[0]?.media_type === "video") body = "Enviou um vídeo.";
      else if (rows[0]?.media_type) body = "Enviou um arquivo.";
    }
  }

  const title = isTest
    ? "Movah — aviso de teste"
    : notification.type?.startsWith("admin_")
      ? "Movah Admin"
      : groupTitle
        ? `${groupTitle} · ${actorName}`
        : actorName;
  const payload = JSON.stringify({
    title,
    body,
    url: isTest ? "/#/inicio" : destinationUrl(notification),
    // Tag única no teste: cada clique sobe um card novo e toca de novo,
    // sem agrupar com mensagem nem com o teste anterior.
    tag: isTest ? `movah-push-test-${Date.now()}` : tagFor(notification),
    type: notification.type ?? "system",
    conversationId: !isTest && notification.entity_type === "conversation"
      ? notification.entity_id
      : null,
  });
  const ttl = isTest ? 5 * 60 : notification.type === "message" ? 24 * 60 * 60 : 3 * 24 * 60 * 60;

  let sent = 0;
  let removed = 0;
  let failed = 0;
  await Promise.all(
    subscriptions.map(async (subscription) => {
      const result = await sendPush(subscription, payload, ttl);
      if (result === "sent") sent++;
      else if (result === "dead") {
        removed++;
        await rest(`push_subscriptions?id=eq.${encodeURIComponent(subscription.id)}`, { method: "DELETE" })
          .catch(() => undefined);
      } else failed++;
    }),
  );
  return jsonResponse({ ok: true, sent, removed, failed });
});

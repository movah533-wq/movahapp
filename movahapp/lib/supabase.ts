import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Movah";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabaseAnonKey && !supabaseUrl.includes("SEU-PROJETO"),
);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured || !supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "A Movah ainda não está pronta para entrar. Tente de novo mais tarde.",
    );
  }
  if (!client) {
    client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    // Trocou de conta (ou saiu) neste aparelho: nenhuma URL assinada
    // da conta anterior continua guardada.
    let lastUserId: string | null | undefined;
    client.auth.onAuthStateChange((_event, session) => {
      const userId = session?.user.id ?? null;
      if (lastUserId !== undefined && lastUserId !== userId) clearSignedUrlCache();
      lastUserId = userId;
    });
  }
  return client;
}

/**
 * URLs assinadas valem 1 hora. Guardamos em memória e no aparelho
 * (só a URL e o vencimento, nunca a mídia) para reabrir o app não
 * trocar o endereço de toda foto e baixar tudo de novo: com a mesma
 * URL, o navegador reaproveita o que já tem. Vencida, renova. Ao
 * trocar de conta no mesmo aparelho, o cache inteiro é apagado.
 */
const SIGNED_URL_TTL_SECONDS = 60 * 60;
const SIGNED_CACHE_KEY = "movah-signed-urls";
const signedUrlCache = new Map<string, { url: string; issuedAt: number; expiresAt: number }>();

function loadSignedCache() {
  try {
    const raw = window.localStorage.getItem(SIGNED_CACHE_KEY);
    if (!raw) return;
    const entries = JSON.parse(raw) as Array<[string, { url: string; issuedAt: number; expiresAt: number }]>;
    const now = Date.now();
    for (const [key, value] of entries) {
      if (value && value.expiresAt > now + 5 * 60 * 1000) signedUrlCache.set(key, value);
    }
  } catch {
    // Cache ilegível: começa vazio, sem quebrar nada.
  }
}

let signedCacheSaveTimer: number | null = null;
function saveSignedCache() {
  if (signedCacheSaveTimer !== null) return;
  signedCacheSaveTimer = window.setTimeout(() => {
    signedCacheSaveTimer = null;
    try {
      const now = Date.now();
      const entries = [...signedUrlCache.entries()]
        .filter(([, value]) => value.expiresAt > now + 5 * 60 * 1000)
        .slice(-300);
      window.localStorage.setItem(SIGNED_CACHE_KEY, JSON.stringify(entries));
    } catch {
      // Sem espaço/permissão: o cache em memória continua valendo.
    }
  }, 800);
}

export function clearSignedUrlCache() {
  signedUrlCache.clear();
  try {
    window.localStorage.removeItem(SIGNED_CACHE_KEY);
  } catch {
    // Idem.
  }
}

if (typeof window !== "undefined") loadSignedCache();

function cacheKey(bucket: string, path: string) {
  return `${bucket}\n${path}`;
}

export function signedUrlIssuedAt(bucket: string, path: string | null | undefined): number | null {
  if (!path) return null;
  return signedUrlCache.get(cacheKey(bucket, path))?.issuedAt ?? null;
}

export async function signedUrl(
  bucket: string,
  path: string | null | undefined,
  forceRenew = false,
): Promise<string | null> {
  if (!path) return null;
  const key = cacheKey(bucket, path);
  const cached = signedUrlCache.get(key);
  if (!forceRenew && cached && cached.expiresAt > Date.now() + 5 * 60 * 1000) return cached.url;
  const { data, error } = await getSupabase().storage
    .from(bucket)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error) return cached?.url ?? null;
  const now = Date.now();
  signedUrlCache.set(key, { url: data.signedUrl, issuedAt: now, expiresAt: now + SIGNED_URL_TTL_SECONDS * 1000 });
  saveSignedCache();
  return data.signedUrl;
}

export async function signedUrls(
  bucket: string,
  paths: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const result = new Map<string, string>();
  if (!unique.length) return result;
  const missing: string[] = [];
  for (const path of unique) {
    const cached = signedUrlCache.get(cacheKey(bucket, path));
    if (cached && cached.expiresAt > Date.now() + 5 * 60 * 1000) result.set(path, cached.url);
    else missing.push(path);
  }
  if (!missing.length) return result;
  const { data, error } = await getSupabase().storage
    .from(bucket)
    .createSignedUrls(missing, SIGNED_URL_TTL_SECONDS);
  if (error || !data) {
    // Sem rede: devolve o que ainda estiver em memória, mesmo vencendo.
    for (const path of missing) {
      const cached = signedUrlCache.get(cacheKey(bucket, path));
      if (cached) result.set(path, cached.url);
    }
    return result;
  }
  const now = Date.now();
  for (const item of data) {
    if (item.path && item.signedUrl) {
      signedUrlCache.set(cacheKey(bucket, item.path), {
        url: item.signedUrl,
        issuedAt: now,
        expiresAt: now + SIGNED_URL_TTL_SECONDS * 1000,
      });
      result.set(item.path, item.signedUrl);
    }
  }
  saveSignedCache();
  return result;
}

/**
 * Assinatura em lote para componentes: vários pedidos no mesmo
 * instante (grade, feed) viram uma chamada só ao Storage.
 */
const batchedSignQueue = new Map<string, Array<(url: string | null) => void>>();
let batchedSignTimer: number | null = null;

export function signedUrlBatched(bucket: string, path: string): Promise<string | null> {
  const cached = signedUrlCache.get(cacheKey(bucket, path));
  if (cached && cached.expiresAt > Date.now() + 5 * 60 * 1000) return Promise.resolve(cached.url);
  return new Promise((resolve) => {
    const key = `${bucket}\n${path}`;
    const waiters = batchedSignQueue.get(key) ?? [];
    waiters.push(resolve);
    batchedSignQueue.set(key, waiters);
    if (batchedSignTimer !== null) return;
    batchedSignTimer = window.setTimeout(() => {
      batchedSignTimer = null;
      const pending = [...batchedSignQueue.entries()];
      batchedSignQueue.clear();
      const byBucket = new Map<string, string[]>();
      for (const [pendingKey] of pending) {
        const [pendingBucket, ...rest] = pendingKey.split("\n");
        const list = byBucket.get(pendingBucket) ?? [];
        list.push(rest.join("\n"));
        byBucket.set(pendingBucket, list);
      }
      void Promise.all(
        [...byBucket.entries()].map(async ([pendingBucket, paths]) => {
          const urls = await signedUrls(pendingBucket, paths).catch(() => new Map<string, string>());
          for (const pathItem of paths) {
            const pendingEntry = pending.find(([k]) => k === `${pendingBucket}\n${pathItem}`);
            pendingEntry?.[1].forEach((waiter) => waiter(urls.get(pathItem) ?? null));
          }
        }),
      );
    }, 20);
  });
}

export function safeFileName(name: string): string {
  const ext = name.includes(".") ? name.split(".").pop() : "bin";
  return `${crypto.randomUUID()}.${(ext || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin"}`;
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function formatMoney(cents: number, currency = "BRL"): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(cents / 100);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(value));
}

export function timeAgo(value: string): string {
  const seconds = Math.max(1, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "agora";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `há ${days} d`;
  return formatDate(value);
}

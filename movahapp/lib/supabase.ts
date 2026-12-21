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
      "Supabase não configurado. Preencha NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY em .env.local.",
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
  }
  return client;
}

/**
 * URLs assinadas valem 1 hora. Guardamos em memória (nunca em disco nem
 * no cache do service worker) e renovamos antes de vencer, para a mídia
 * não quebrar com o app aberto por muito tempo.
 */
const SIGNED_URL_TTL_SECONDS = 60 * 60;
const signedUrlCache = new Map<string, { url: string; issuedAt: number; expiresAt: number }>();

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
  return result;
}

const TRANSFORM_OFF_KEY = "movah-img-transform-off";

/**
 * Versão menor da foto para a tela (transformação de imagem do Storage).
 * Se o plano não tiver transformação, o carregamento falha uma vez, o
 * componente volta para a foto original e marcamos aqui para não tentar
 * de novo neste aparelho — nunca fica imagem quebrada por causa disso.
 */
export function displayImageUrl(url: string | null | undefined, width = 1080): string | null {
  if (!url) return null;
  if (!url.includes("/storage/v1/object/sign/")) return url;
  try {
    if (window.localStorage.getItem(TRANSFORM_OFF_KEY) === "1") return url;
  } catch {
    return url;
  }
  const rendered = url.replace("/storage/v1/object/sign/", "/storage/v1/render/image/sign/");
  const separator = rendered.includes("?") ? "&" : "?";
  return `${rendered}${separator}width=${width}&quality=75&resize=contain`;
}

export function markImageTransformUnavailable() {
  try {
    window.localStorage.setItem(TRANSFORM_OFF_KEY, "1");
  } catch {
    // Sem armazenamento local: o fallback por imagem continua valendo.
  }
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

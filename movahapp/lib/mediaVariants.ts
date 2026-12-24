"use client";

/**
 * Miniaturas leves geradas no aparelho, junto da foto original.
 *
 * A transformação de imagem do Storage não está habilitada neste
 * projeto (o endpoint responde FeatureNotEnabled), então sem isto
 * toda grade/avatar/feed baixava a foto inteira. Agora, ao enviar uma
 * foto, sobem também versões menores (360/720/1080 de largura, WebP)
 * no mesmo bucket e na mesma pasta — mesmas regras de leitura da
 * original — e a tela baixa só o tamanho que vai mostrar. A foto
 * inteira continua guardada e é usada quando a miniatura não existe
 * (foto antiga) ou não serve.
 *
 * Foto antiga sem miniatura: quando o dono (ou admin, no comercial)
 * vê a própria foto, as miniaturas são geradas e enviadas em segundo
 * plano, uma vez — depois disso ela abre leve pra todo mundo.
 */

import { getSupabase } from "@/lib/supabase";
import { optimizeMediaForUpload } from "@/lib/mediaCompression";

export const VARIANT_WIDTHS = [360, 720, 1080] as const;
export type VariantWidth = (typeof VARIANT_WIDTHS)[number];

/** Largura de miniatura certa pra largura que a tela pediu. */
export function variantWidthFor(requested: number): VariantWidth {
  if (requested <= 360) return 360;
  if (requested <= 720) return 720;
  return 1080;
}

export function variantPath(path: string, width: VariantWidth): string {
  return `${path}.w${width}.webp`;
}

/** Expande caminhos com as miniaturas, pra apagar junto da original. */
export function withVariantPaths(paths: Array<string | null | undefined>): string[] {
  const expanded: string[] = [];
  for (const path of paths) {
    if (!path) continue;
    expanded.push(path);
    if (!/\.w(360|720|1080)\.webp$/.test(path)) {
      for (const width of VARIANT_WIDTHS) expanded.push(variantPath(path, width));
    }
  }
  return [...new Set(expanded)];
}

const MISSING_KEY = "movah-variant-missing";

function missingSet(): Set<string> {
  try {
    return new Set(JSON.parse(window.sessionStorage.getItem(MISSING_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function variantKnownMissing(bucket: string, path: string, width: VariantWidth): boolean {
  return missingSet().has(`${bucket}\n${path}\n${width}`);
}

export function markVariantMissing(bucket: string, path: string, width: VariantWidth) {
  try {
    const set = missingSet();
    set.add(`${bucket}\n${path}\n${width}`);
    window.sessionStorage.setItem(MISSING_KEY, JSON.stringify([...set].slice(-400)));
  } catch {
    // Sem armazenamento de sessão: só tenta de novo na próxima montagem.
  }
}

function clearVariantMissing(bucket: string, path: string) {
  try {
    const set = missingSet();
    for (const width of VARIANT_WIDTHS) set.delete(`${bucket}\n${path}\n${width}`);
    window.sessionStorage.setItem(MISSING_KEY, JSON.stringify([...set]));
  } catch {
    // Idem.
  }
}

async function imageWidth(file: Blob): Promise<number> {
  try {
    const bitmap = await createImageBitmap(file);
    const width = bitmap.width;
    bitmap.close();
    return width;
  } catch {
    return 0;
  }
}

/**
 * Gera e envia as miniaturas de uma foto já enviada. Melhor esforço:
 * falha aqui nunca derruba o envio da original (a tela volta pra ela).
 */
async function uploadVariants(bucket: string, path: string, file: File, upsert: boolean) {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return;
  const width = await imageWidth(file);
  const jobs: Array<Promise<unknown>> = [];
  for (const variantWidth of VARIANT_WIDTHS) {
    // Só vale gerar se a original é bem maior que a miniatura e
    // pesada o bastante pra economia aparecer na tela.
    if (width && width <= variantWidth * 1.15) continue;
    const minBytes = variantWidth === 360 ? 50_000 : variantWidth === 720 ? 110_000 : 200_000;
    if (file.size < minBytes) continue;
    jobs.push(
      optimizeMediaForUpload(file, {
        maxDimension: variantWidth,
        quality: variantWidth === 1080 ? 0.78 : 0.72,
      })
        .then((result) =>
          getSupabase().storage.from(bucket).upload(variantPath(path, variantWidth), result.file, {
            contentType: result.file.type,
            upsert,
          }),
        )
        .catch(() => undefined),
    );
  }
  await Promise.all(jobs);
}

/**
 * Envia a mídia e, sendo foto, as miniaturas leves junto.
 * Mesmo retorno do upload do Storage: `{ error }` da original.
 */
export async function uploadMediaWithVariants(
  bucket: string,
  path: string,
  file: File,
  options: { upsert?: boolean } = {},
): Promise<{ error: Error | null }> {
  const { error } = await getSupabase().storage.from(bucket).upload(path, file, {
    contentType: file.type,
    upsert: options.upsert ?? false,
  });
  if (error) return { error: error as Error };
  await uploadVariants(bucket, path, file, options.upsert ?? false).catch(() => undefined);
  return { error: null };
}

// ---- Preenchimento das fotos antigas (sem miniatura) ----

const backfillAttempted = new Set<string>();
let backfillRunning = 0;
const backfillQueue: Array<() => Promise<void>> = [];

function drainBackfillQueue() {
  while (backfillRunning < 2 && backfillQueue.length) {
    const job = backfillQueue.shift();
    if (!job) return;
    backfillRunning += 1;
    void job()
      .catch(() => undefined)
      .finally(() => {
        backfillRunning -= 1;
        drainBackfillQueue();
      });
  }
}

let sessionUserCache: { id: string | null; role: string | null; at: number } | null = null;

async function sessionUser(): Promise<{ id: string | null; role: string | null }> {
  if (sessionUserCache && Date.now() - sessionUserCache.at < 60_000) return sessionUserCache;
  try {
    const supabase = getSupabase();
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id ?? null;
    let role: string | null = null;
    if (id) {
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", id).maybeSingle();
      role = (profile as { role?: string } | null)?.role ?? null;
    }
    sessionUserCache = { id, role, at: Date.now() };
  } catch {
    sessionUserCache = { id: null, role: null, at: Date.now() };
  }
  return sessionUserCache;
}

/** Quem pode escrever a miniatura neste caminho (mesmas pastas das regras do Storage). */
async function canBackfill(bucket: string, path: string): Promise<boolean> {
  const parts = path.split("/");
  const { id, role } = await sessionUser();
  if (!id) return false;
  if (bucket === "program-media" || bucket === "product-media") {
    return role === "admin" || role === "moderator";
  }
  if (bucket === "message-media") return parts[1] === id;
  // avatars, post-media, story-media, evolution-media, game-media: pasta do dono.
  return parts[0] === id;
}

/**
 * Foto antiga apareceu na tela sem miniatura: se quem está vendo é o
 * dono (ou admin no comercial), gera as miniaturas em segundo plano
 * a partir da foto que já baixou. Silencioso e uma vez por sessão.
 */
export function maybeBackfillVariants(bucket: string, path: string, originalUrl: string) {
  const key = `${bucket}\n${path}`;
  if (backfillAttempted.has(key)) return;
  backfillAttempted.add(key);
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (connection?.saveData || connection?.effectiveType === "2g" || connection?.effectiveType === "slow-2g") return;

  backfillQueue.push(async () => {
    if (!(await canBackfill(bucket, path))) return;
    const response = await fetch(originalUrl);
    if (!response.ok) return;
    const blob = await response.blob();
    // Já é leve: miniatura não mudaria a abertura.
    if (blob.size < 160_000 || !blob.type.startsWith("image/") || blob.type === "image/gif") return;
    const file = new File([blob], path.split("/").pop() || "foto.jpg", { type: blob.type });
    await uploadVariants(bucket, path, file, false);
    clearVariantMissing(bucket, path);
  });
  drainBackfillQueue();
}

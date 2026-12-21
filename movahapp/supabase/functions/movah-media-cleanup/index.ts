// Movah — limpeza de mídia de publicações temporárias expiradas.
//
// Disparada pelo banco (pg_cron -> expire_temporary_posts -> pg_net)
// quando um post temporário de 24h vence. O banco apaga o post e
// enfileira os caminhos em public.media_cleanup_queue; esta função
// remove os arquivos de verdade pela API do Storage (service_role) e
// só então tira as linhas da fila. Se algo falhar, a linha fica na
// fila com o erro registrado e a próxima rodada tenta de novo —
// nada é dado como apagado sem ter apagado.
//
// Segurança: exige o cabeçalho x-movah-cleanup-secret igual ao secret
// MOVAH_CLEANUP_SECRET (mesmo segredo compartilhado da config do
// banco, que vive só nos secrets da função e na tabela fechada).

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CLEANUP_SECRET = Deno.env.get("MOVAH_CLEANUP_SECRET") ?? "";

const ALLOWED_BUCKETS = new Set(["post-media", "story-media"]);
const BATCH_LIMIT = 200;

interface QueueRow {
  id: string;
  bucket: string;
  storage_path: string;
}

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function serviceHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: SERVICE_ROLE_KEY,
    "Content-Type": "application/json",
    ...extra,
  };
  if (SERVICE_ROLE_KEY.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${SERVICE_ROLE_KEY}`;
  }
  return headers;
}

async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: serviceHeaders((init.headers as Record<string, string>) ?? {}),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !CLEANUP_SECRET) {
    return jsonResponse({ error: "not_configured" }, 500);
  }
  const provided = req.headers.get("x-movah-cleanup-secret") ?? "";
  if (!timingSafeEqual(provided, CLEANUP_SECRET)) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const queueResponse = await rest(
    `media_cleanup_queue?select=id,bucket,storage_path&order=created_at.asc&limit=${BATCH_LIMIT}`,
  );
  if (!queueResponse.ok) {
    return jsonResponse({ error: "queue_read_failed", status: queueResponse.status }, 502);
  }
  const rows = (await queueResponse.json()) as QueueRow[];
  if (!rows.length) return jsonResponse({ removed: 0, pending: 0 });

  let removed = 0;
  const failures: Array<{ id: string; error: string }> = [];

  // Agrupa por bucket e remove em lote pela API do Storage.
  const byBucket = new Map<string, QueueRow[]>();
  for (const row of rows) {
    if (!ALLOWED_BUCKETS.has(row.bucket)) {
      failures.push({ id: row.id, error: `bucket não permitido: ${row.bucket}` });
      continue;
    }
    const list = byBucket.get(row.bucket) ?? [];
    list.push(row);
    byBucket.set(row.bucket, list);
  }

  for (const [bucket, bucketRows] of byBucket) {
    const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}`, {
      method: "DELETE",
      headers: serviceHeaders(),
      body: JSON.stringify({ prefixes: bucketRows.map((row) => row.storage_path) }),
    });
    if (response.ok) {
      // Remover caminho que já não existe também é sucesso (idempotente).
      const ids = bucketRows.map((row) => row.id);
      const deleteResponse = await rest(
        `media_cleanup_queue?id=in.(${ids.join(",")})`,
        { method: "DELETE" },
      );
      if (deleteResponse.ok) {
        removed += bucketRows.length;
      } else {
        for (const row of bucketRows) {
          failures.push({ id: row.id, error: `fila: HTTP ${deleteResponse.status}` });
        }
      }
    } else {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      for (const row of bucketRows) {
        failures.push({ id: row.id, error: `storage: HTTP ${response.status} ${detail}` });
      }
    }
  }

  // Registra a falha nas linhas que ficaram, para a próxima rodada.
  for (const failure of failures) {
    await rest(`media_cleanup_queue?id=eq.${failure.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ last_error: failure.error.slice(0, 500) }),
    }).catch(() => undefined);
  }

  return jsonResponse({ removed, pending: rows.length - removed });
});

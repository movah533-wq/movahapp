import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

/**
 * Exclusão definitiva de usuário, somente no servidor.
 * Ordem importa:
 * 1) inventaria arquivos no Storage;
 * 2) anonimiza pedidos/pagamentos (ficam por obrigação fiscal,
 *    sem identificar a pessoa) — antes de apagar, senão o vínculo
 *    some e o endereço continua gravado;
 * 3) apaga o usuário do Supabase Auth (o perfil e todo o conteúdo
 *    caem pelas cascatas do banco: posts, comentários, evolução,
 *    mensagens, matrículas, consentimento etc.);
 * 4) remove os arquivos do Storage.
 * A chave service_role nunca vai para o cliente.
 */

export interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  role: "user" | "moderator" | "admin";
  is_suspended: boolean;
  avatar_path: string | null;
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export interface ServerClients {
  authClient: SupabaseClient;
  service: SupabaseClient;
}

export function serverClients(): ServerClients | NextResponse {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !anonKey || supabaseUrl.includes("SEU-PROJETO")) {
    return jsonError("A exclusão de conta está indisponível no momento. Nenhuma conta foi excluída.", 503);
  }
  if (!serviceRoleKey) {
    return jsonError(
      "Exclusão definitiva indisponível no momento. Nenhuma conta foi excluída. " +
        "Avise a Movah pelo canal de contato para excluir sua conta manualmente.",
      503,
    );
  }
  return {
    authClient: createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    service: createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

export async function callerFromRequest(
  request: Request,
  authClient: SupabaseClient,
): Promise<User | NextResponse> {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";
  if (!token) return jsonError("Sessão não informada. Entre de novo e tente outra vez.", 401);
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data.user) return jsonError("Sessão inválida ou expirada. Entre de novo.", 401);
  return data.user;
}

export async function loadProfile(
  service: SupabaseClient,
  id: string,
): Promise<ProfileRow | null> {
  const { data, error } = await service
    .from("profiles")
    .select("id,username,display_name,role,is_suspended,avatar_path")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as ProfileRow | null) ?? null;
}

export async function isSoleActiveAdmin(
  service: SupabaseClient,
  target: ProfileRow,
): Promise<boolean> {
  if (target.role !== "admin" || target.is_suspended) return false;
  const { count, error } = await service
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin")
    .eq("is_suspended", false);
  if (error) throw error;
  return (count ?? 0) <= 1;
}

const PAGE = 1000;

/** Lê todas as linhas de uma consulta, paginando (sem teto silencioso). */
async function collectAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

async function collectStoragePaths(
  service: SupabaseClient,
  target: ProfileRow,
): Promise<Map<string, string[]>> {
  const paths = new Map<string, string[]>();
  const seen = new Map<string, Set<string>>();
  const add = (bucket: string, path: string | null | undefined) => {
    if (!path) return;
    // Miniaturas leves (.w360/.w720/.w1080.webp) saem junto da
    // original, senão ficam órfãs no Storage depois da exclusão.
    const expanded = /\.w(360|720|1080)\.webp$/.test(path)
      ? [path]
      : [path, `${path}.w360.webp`, `${path}.w720.webp`, `${path}.w1080.webp`];
    const bucketSeen = seen.get(bucket) ?? new Set<string>();
    const current = paths.get(bucket) ?? [];
    for (const item of expanded) {
      if (bucketSeen.has(item)) continue;
      bucketSeen.add(item);
      current.push(item);
    }
    seen.set(bucket, bucketSeen);
    paths.set(bucket, current);
  };
  add("avatars", target.avatar_path);

  // Paginado: conta com milhares de posts/stories/mensagens não pode
  // deixar arquivo órfão por teto de leitura (o padrão do PostgREST
  // cortaria em 1.000 linhas sem avisar).
  const [posts, stories, evolution, messages, gameProofs] = await Promise.all([
    collectAll<{ id: string }>((from, to) =>
      service.from("posts").select("id").eq("author_id", target.id)
        .order("created_at", { ascending: true }).range(from, to)),
    collectAll<{ storage_path: string }>((from, to) =>
      service.from("stories").select("storage_path").eq("author_id", target.id)
        .order("created_at", { ascending: true }).range(from, to)),
    collectAll<{ photo_path: string | null }>((from, to) =>
      service.from("evolution_entries").select("photo_path").eq("user_id", target.id)
        .order("recorded_on", { ascending: true }).range(from, to)),
    collectAll<{ media_path: string | null }>((from, to) =>
      service.from("messages").select("media_path").eq("sender_id", target.id)
        .not("media_path", "is", null)
        .order("created_at", { ascending: true }).range(from, to)),
    collectAll<{ proof_photo_path: string | null }>((from, to) =>
      service.from("game_completions").select("proof_photo_path").eq("user_id", target.id)
        .not("proof_photo_path", "is", null)
        .order("created_at", { ascending: true }).range(from, to)),
  ]);
  const postIds = posts.map((post) => post.id);
  for (let index = 0; index < postIds.length; index += 200) {
    const chunk = postIds.slice(index, index + 200);
    const media = await collectAll<{ storage_path: string }>((from, to) =>
      service.from("post_media").select("storage_path").in("post_id", chunk)
        .order("created_at", { ascending: true }).range(from, to));
    for (const item of media) add("post-media", item.storage_path);
  }
  for (const story of stories) add("story-media", story.storage_path);
  for (const entry of evolution) add("evolution-media", entry.photo_path);
  for (const message of messages) add("message-media", message.media_path);
  for (const proof of gameProofs) add("game-media", proof.proof_photo_path);
  return paths;
}

/**
 * Remove os arquivos; o que falhar entra na fila de limpeza
 * (media_cleanup_queue) pra rotina apagar depois — aviso não fica
 * só no retorno de quem já excluiu a conta.
 */
async function removeStoragePaths(
  service: SupabaseClient,
  pathsByBucket: Map<string, string[]>,
): Promise<string[]> {
  const warnings: string[] = [];
  const failed: Array<{ bucket: string; storage_path: string }> = [];
  for (const [bucket, paths] of pathsByBucket.entries()) {
    for (let index = 0; index < paths.length; index += 100) {
      const batch = paths.slice(index, index + 100);
      const { error } = await service.storage.from(bucket).remove(batch);
      if (error) {
        warnings.push(`${bucket}: ${error.message}`);
        for (const storage_path of batch) failed.push({ bucket, storage_path });
      }
    }
  }
  if (failed.length) {
    for (let index = 0; index < failed.length; index += 500) {
      const { error } = await service
        .from("media_cleanup_queue")
        .upsert(failed.slice(index, index + 500), { onConflict: "bucket,storage_path" });
      if (error) warnings.push(`fila de limpeza: ${error.message}`);
    }
    // Dispara a rotina de limpeza já (sem esperar o próximo ciclo).
    await service.rpc("dispatch_media_cleanup").then(
      () => undefined,
      () => undefined,
    );
  }
  return warnings;
}

export interface DeleteUserResult {
  authAccountExisted: boolean;
  ordersAnonymized: number;
  paymentsAnonymized: number;
  warnings: string[];
}

/**
 * Executa a exclusão. Lança erro com mensagem em pt-BR se algo
 * impedir — nunca finge que excluiu.
 */
export async function deleteUserAccount(
  service: SupabaseClient,
  target: ProfileRow,
  audit: { actorId: string | null; action: string; reason?: string },
): Promise<DeleteUserResult> {
  let storagePaths: Map<string, string[]>;
  try {
    storagePaths = await collectStoragePaths(service, target);
  } catch {
    throw new Error("Não foi possível preparar a exclusão agora. Nenhuma conta foi excluída.");
  }

  // Auditoria sem identificar a pessoa excluída (sem username/nome).
  const { error: requestAuditError } = await service.from("moderation_actions").insert({
    actor_id: audit.actorId,
    action: `${audit.action}_requested`,
    target_type: "profile",
    target_id: target.id,
    details: { target_role: target.role, reason: audit.reason || null },
  });
  if (requestAuditError) {
    throw new Error("Não foi possível concluir a exclusão agora. Nenhuma conta foi excluída.");
  }

  const { data: anonymized, error: anonymizeError } = await service.rpc(
    "anonymize_user_commerce",
    { target_user_id: target.id },
  );
  if (anonymizeError) {
    throw new Error(
      "Não foi possível concluir a exclusão agora. " +
        "Nenhuma conta foi excluída.",
    );
  }
  const counts = (anonymized ?? {}) as {
    orders_anonymized?: number;
    payments_anonymized?: number;
  };

  const { data: authUser, error: authUserError } = await service.auth.admin.getUserById(target.id);
  if (authUserError && authUserError.status !== 404) {
    throw new Error(
      "Não foi possível concluir a exclusão agora. A conta ainda existe; tente de novo ou avise a Movah.",
    );
  }

  if (authUser.user) {
    const { error: deleteAuthError } = await service.auth.admin.deleteUser(target.id);
    if (deleteAuthError) {
      throw new Error(
        "Pedidos e pagamentos já foram anonimizados, mas a conta de acesso ainda " +
          "não foi excluída. A conta ainda existe; tente de novo ou avise a Movah. " +
          `Detalhe técnico: ${deleteAuthError.message}`,
      );
    }
  } else {
    const { error: deleteProfileError } = await service
      .from("profiles")
      .delete()
      .eq("id", target.id);
    if (deleteProfileError) {
      throw new Error(`Não foi possível excluir o perfil: ${deleteProfileError.message}`);
    }
  }

  const storageWarnings = await removeStoragePaths(service, storagePaths);

  const { error: completionAuditError } = await service.from("moderation_actions").insert({
    actor_id: audit.actorId,
    action: audit.action,
    target_type: "profile",
    target_id: target.id,
    details: {
      target_role: target.role,
      reason: audit.reason || null,
      auth_account_existed: Boolean(authUser.user),
      orders_anonymized: counts.orders_anonymized ?? 0,
      payments_anonymized: counts.payments_anonymized ?? 0,
      storage_cleanup_warnings: storageWarnings,
    },
  });

  return {
    authAccountExisted: Boolean(authUser.user),
    ordersAnonymized: counts.orders_anonymized ?? 0,
    paymentsAnonymized: counts.payments_anonymized ?? 0,
    warnings: [
      ...storageWarnings.map((warning) => `Arquivo entrou na fila de limpeza para remoção (${warning}).`),
      ...(completionAuditError
        ? ["Conta excluída, mas o registro final de auditoria falhou; a solicitação inicial ficou registrada."]
        : []),
    ],
  };
}

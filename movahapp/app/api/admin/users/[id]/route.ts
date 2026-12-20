import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  role: "user" | "moderator" | "admin";
  is_suspended: boolean;
  avatar_path: string | null;
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function collectStoragePaths(
  service: SupabaseClient,
  target: ProfileRow,
): Promise<Map<string, string[]>> {
  const paths = new Map<string, string[]>();
  const add = (bucket: string, path: string | null | undefined) => {
    if (!path) return;
    const current = paths.get(bucket) ?? [];
    if (!current.includes(path)) current.push(path);
    paths.set(bucket, current);
  };

  add("avatars", target.avatar_path);

  const [postsResult, storiesResult, evolutionResult, messagesResult] = await Promise.all([
    service.from("posts").select("id").eq("author_id", target.id),
    service.from("stories").select("storage_path").eq("author_id", target.id),
    service.from("evolution_entries").select("photo_path").eq("user_id", target.id),
    service.from("messages").select("media_path").eq("sender_id", target.id).not("media_path", "is", null),
  ]);

  for (const result of [postsResult, storiesResult, evolutionResult, messagesResult]) {
    if (result.error) throw result.error;
  }

  const postIds = (postsResult.data ?? []).map((post: { id: string }) => post.id);
  if (postIds.length) {
    const { data: media, error } = await service
      .from("post_media")
      .select("storage_path")
      .in("post_id", postIds);
    if (error) throw error;
    for (const item of media ?? []) add("post-media", item.storage_path as string);
  }

  for (const story of storiesResult.data ?? []) add("story-media", story.storage_path as string);
  for (const entry of evolutionResult.data ?? []) add("evolution-media", entry.photo_path as string | null);
  for (const message of messagesResult.data ?? []) add("message-media", message.media_path as string | null);

  return paths;
}

async function removeStoragePaths(
  service: SupabaseClient,
  pathsByBucket: Map<string, string[]>,
): Promise<string[]> {
  const warnings: string[] = [];
  for (const [bucket, paths] of pathsByBucket.entries()) {
    for (let index = 0; index < paths.length; index += 100) {
      const batch = paths.slice(index, index + 100);
      const { error } = await service.storage.from(bucket).remove(batch);
      if (error) warnings.push(`${bucket}: ${error.message}`);
    }
  }
  return warnings;
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: targetId } = await context.params;
  if (!UUID_PATTERN.test(targetId)) {
    return jsonError("Usuário inválido.", 400);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !anonKey || supabaseUrl.includes("SEU-PROJETO")) {
    return jsonError("Supabase não configurado no servidor.", 503);
  }
  if (!serviceRoleKey) {
    return jsonError(
      "Exclusão definitiva indisponível: configure SUPABASE_SERVICE_ROLE_KEY somente no servidor. Nenhum usuário foi excluído.",
      503,
    );
  }

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";
  if (!token) {
    return jsonError("Sessão administrativa não informada.", 401);
  }

  let confirmationUsername = "";
  let reason = "";
  try {
    const body = (await request.json()) as {
      confirmationUsername?: unknown;
      reason?: unknown;
    };
    confirmationUsername = typeof body.confirmationUsername === "string"
      ? body.confirmationUsername.trim().replace(/^@/, "")
      : "";
    reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  } catch {
    return jsonError("Confirmação de exclusão inválida.", 400);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerData, error: callerError } = await authClient.auth.getUser(token);
  if (callerError || !callerData.user) {
    return jsonError("Sessão inválida ou expirada.", 401);
  }

  const callerId = callerData.user.id;
  if (callerId === targetId) {
    return jsonError("Você não pode excluir a própria conta pelo painel administrativo.", 403);
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: callerProfile, error: callerProfileError } = await service
    .from("profiles")
    .select("id,username,display_name,role,is_suspended,avatar_path")
    .eq("id", callerId)
    .maybeSingle();
  if (callerProfileError) {
    return jsonError("Não foi possível confirmar o papel administrativo.", 500);
  }
  if (!callerProfile || callerProfile.role !== "admin" || callerProfile.is_suspended) {
    return jsonError("Somente um admin ativo pode excluir usuários.", 403);
  }

  const { data: targetProfile, error: targetProfileError } = await service
    .from("profiles")
    .select("id,username,display_name,role,is_suspended,avatar_path")
    .eq("id", targetId)
    .maybeSingle();
  if (targetProfileError) {
    return jsonError("Não foi possível carregar o usuário alvo.", 500);
  }
  if (!targetProfile) {
    return jsonError("Usuário não encontrado.", 404);
  }

  const target = targetProfile as ProfileRow;
  if (confirmationUsername !== target.username) {
    return jsonError("Digite exatamente o nome de usuário para confirmar a exclusão.", 400);
  }

  if (target.role === "admin" && !target.is_suspended) {
    const { count, error: adminCountError } = await service
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin")
      .eq("is_suspended", false);
    if (adminCountError) {
      return jsonError("Não foi possível verificar os administradores ativos.", 500);
    }
    if ((count ?? 0) <= 1) {
      return jsonError("A Movah precisa manter pelo menos um admin ativo.", 409);
    }
  }

  let storagePaths: Map<string, string[]>;
  try {
    storagePaths = await collectStoragePaths(service, target);
  } catch {
    return jsonError("Não foi possível inventariar os arquivos do usuário. Nenhum usuário foi excluído.", 500);
  }

  const auditDetails = {
    target_username: target.username,
    target_display_name: target.display_name,
    target_role: target.role,
    reason: reason || null,
  };

  const { error: requestAuditError } = await service.from("moderation_actions").insert({
    actor_id: callerId,
    action: "delete_user_requested",
    target_type: "profile",
    target_id: target.id,
    details: auditDetails,
  });
  if (requestAuditError) {
    return jsonError("Não foi possível registrar a auditoria. Nenhum usuário foi excluído.", 500);
  }

  const { data: authUser, error: authUserError } = await service.auth.admin.getUserById(target.id);
  if (authUserError && authUserError.status !== 404) {
    return jsonError("Não foi possível consultar o usuário no Supabase Auth. Nenhum usuário foi excluído.", 502);
  }

  if (authUser.user) {
    const { error: deleteAuthError } = await service.auth.admin.deleteUser(target.id);
    if (deleteAuthError) {
      return jsonError(`Não foi possível excluir o usuário do Supabase Auth: ${deleteAuthError.message}`, 502);
    }
  } else {
    // Perfil órfão sem conta Auth: remove o perfil e deixa as cascatas do banco
    // limparem os dados relacionados. Não finge que havia uma conta Auth.
    const { error: deleteProfileError } = await service.from("profiles").delete().eq("id", target.id);
    if (deleteProfileError) {
      return jsonError(`Não foi possível excluir o perfil órfão: ${deleteProfileError.message}`, 502);
    }
  }

  const storageWarnings = await removeStoragePaths(service, storagePaths);

  const { error: completionAuditError } = await service.from("moderation_actions").insert({
    actor_id: callerId,
    action: "delete_user",
    target_type: "profile",
    target_id: target.id,
    details: {
      ...auditDetails,
      auth_account_existed: Boolean(authUser.user),
      storage_cleanup_warnings: storageWarnings,
    },
  });

  return NextResponse.json({
    ok: true,
    deletedUserId: target.id,
    username: target.username,
    authAccountExisted: Boolean(authUser.user),
    warnings: [
      ...storageWarnings.map((warning) => `Arquivo não removido do Storage (${warning}).`),
      ...(completionAuditError
        ? ["Usuário excluído, mas o registro final de auditoria falhou; a solicitação inicial ficou registrada."]
        : []),
    ],
  });
}

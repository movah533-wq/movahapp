import { NextResponse } from "next/server";
import {
  callerFromRequest,
  deleteUserAccount,
  isSoleActiveAdmin,
  jsonError,
  loadProfile,
  serverClients,
} from "@/lib/server/deleteUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Admin exclui um usuário. Quem já comprou também pode ser excluído:
 * pedidos/pagamentos são anonimizados (ficam por obrigação fiscal,
 * sem identificar a pessoa) em vez de bloquear a exclusão.
 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: targetId } = await context.params;
  if (!UUID_PATTERN.test(targetId)) {
    return jsonError("Usuário inválido.", 400);
  }

  const clients = serverClients();
  if (clients instanceof NextResponse) return clients;
  const { authClient, service } = clients;

  const caller = await callerFromRequest(request, authClient);
  if (caller instanceof NextResponse) return caller;
  if (caller.id === targetId) {
    return jsonError(
      "Você não pode excluir a própria conta pelo painel administrativo. Use Configurações na Movah.",
      403,
    );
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

  let callerProfile;
  let target;
  try {
    callerProfile = await loadProfile(service, caller.id);
    target = await loadProfile(service, targetId);
  } catch {
    return jsonError("Não foi possível carregar os perfis. Nenhum usuário foi excluído.", 500);
  }
  if (!callerProfile || callerProfile.role !== "admin" || callerProfile.is_suspended) {
    return jsonError("Somente um admin ativo pode excluir usuários.", 403);
  }
  if (!target) return jsonError("Usuário não encontrado.", 404);
  if (confirmationUsername !== target.username) {
    return jsonError("Digite exatamente o nome de usuário para confirmar a exclusão.", 400);
  }

  try {
    if (await isSoleActiveAdmin(service, target)) {
      return jsonError("A Movah precisa manter pelo menos um admin ativo.", 409);
    }
  } catch {
    return jsonError("Não foi possível verificar os administradores ativos. Nenhum usuário foi excluído.", 500);
  }

  try {
    const result = await deleteUserAccount(service, target, {
      actorId: caller.id,
      action: "delete_user",
      reason,
    });
    return NextResponse.json({
      ok: true,
      deletedUserId: target.id,
      username: target.username,
      ...result,
    });
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : "Não foi possível excluir o usuário.",
      502,
    );
  }
}

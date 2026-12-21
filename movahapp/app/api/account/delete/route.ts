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

/**
 * Exclusão da própria conta pelo usuário (Configurações).
 * Confirmação forte: digitar o próprio nome de usuário e, para quem
 * tem senha, confirmar a senha atual. Quem entra só com Google
 * confirma pelo nome de usuário na sessão ativa.
 */
export async function POST(request: Request) {
  const clients = serverClients();
  if (clients instanceof NextResponse) return clients;
  const { authClient, service } = clients;

  const caller = await callerFromRequest(request, authClient);
  if (caller instanceof NextResponse) return caller;

  let confirmationUsername = "";
  let password = "";
  try {
    const body = (await request.json()) as {
      confirmationUsername?: unknown;
      password?: unknown;
    };
    confirmationUsername = typeof body.confirmationUsername === "string"
      ? body.confirmationUsername.trim().replace(/^@/, "")
      : "";
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return jsonError("Confirmação de exclusão inválida.", 400);
  }

  let profile;
  try {
    profile = await loadProfile(service, caller.id);
  } catch {
    return jsonError("Não foi possível carregar sua conta. Nenhuma conta foi excluída.", 500);
  }
  if (!profile) return jsonError("Perfil não encontrado. Nenhuma conta foi excluída.", 404);

  if (confirmationUsername !== profile.username) {
    return jsonError("Digite exatamente o seu nome de usuário para confirmar a exclusão.", 400);
  }

  const hasPasswordIdentity = (caller.identities ?? []).some(
    (identity) => identity.provider === "email",
  );
  if (hasPasswordIdentity) {
    if (!password) {
      return jsonError("Confirme sua senha atual para excluir a conta.", 400);
    }
    if (!caller.email) {
      return jsonError("Não foi possível confirmar sua senha. Nenhuma conta foi excluída.", 400);
    }
    const { error: reauthError } = await authClient.auth.signInWithPassword({
      email: caller.email,
      password,
    });
    if (reauthError) {
      return jsonError("Senha atual incorreta. Nenhuma conta foi excluída.", 403);
    }
  }

  try {
    if (await isSoleActiveAdmin(service, profile)) {
      return jsonError(
        "Você é o único admin ativo da Movah. Promova outro admin antes de excluir sua conta, " +
          "para a plataforma não ficar sem administração.",
        409,
      );
    }
  } catch {
    return jsonError("Não foi possível verificar os administradores ativos. Nenhuma conta foi excluída.", 500);
  }

  try {
    const result = await deleteUserAccount(service, profile, {
      actorId: null,
      action: "delete_own_account",
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : "Não foi possível excluir sua conta.",
      502,
    );
  }
}

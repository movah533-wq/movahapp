/**
 * Erros de autenticação em pt-BR simples e destino pós-login seguro.
 * O Supabase devolve mensagens em inglês; aqui cada caso conhecido
 * vira uma frase clara com o próximo passo. Desconhecido cai numa
 * mensagem genérica em português (nunca inglês cru na tela).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Destino interno seguro para voltar depois do login/cadastro.
 * Aceita só rotas da própria Movah: "/", "/admin" e links
 * compartilhados "/?post=<id>", "/?profile=<id>", "/?programa=<id>",
 * "/?produto=<id>". Qualquer outra coisa (URL externa, //dominio,
 * javascript:) vira "/".
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return "/";
  }
  if (decoded === "/admin") return "/admin";
  if (decoded === "/") return "/";
  const match = decoded.match(/^\/?\?(post|profile|programa|produto)=([0-9a-f-]{36})$/i);
  if (match && UUID.test(match[2])) return `/?${match[1].toLowerCase()}=${match[2]}`;
  return "/";
}

/** Link compartilhado atual (se houver), para preservar no login. */
export function currentSharedNext(): string {
  if (typeof window === "undefined") return "/";
  const params = new URLSearchParams(window.location.search);
  for (const key of ["post", "profile", "programa", "produto"]) {
    const value = params.get(key);
    if (value && UUID.test(value)) return `/?${key}=${value}`;
  }
  return window.location.pathname === "/admin" ? "/admin" : "/";
}

export function loginUrlWithNext(next: string): string {
  const safe = safeNextPath(next);
  return safe === "/" ? "/login" : `/login?next=${encodeURIComponent(safe)}`;
}

export function cadastroUrlWithNext(next: string): string {
  const safe = safeNextPath(next);
  return safe === "/" ? "/cadastro" : `/cadastro?next=${encodeURIComponent(safe)}`;
}

interface AuthErrorLike {
  message?: string;
  code?: string;
  status?: number;
}

export function authErrorMessage(err: unknown, fallback = "Não foi possível concluir agora. Confira sua conexão e tente de novo."): string {
  const like = (err ?? {}) as AuthErrorLike;
  const raw = String(like.message ?? (err instanceof Error ? err.message : "") ?? "");
  const code = String(like.code ?? "");
  const text = `${code} ${raw}`.toLowerCase();

  if (/invalid login credentials|invalid_credentials/.test(text)) {
    return "E-mail ou senha incorretos. Confira e tente de novo — ou toque em “Esqueci minha senha”.";
  }
  if (/email not confirmed|email_not_confirmed/.test(text)) {
    return "Seu e-mail ainda não foi confirmado. Abra o link que enviamos (veja também o spam) ou reenvie a confirmação abaixo.";
  }
  if (/user already registered|already been registered|user_already_exists|email_exists/.test(text)) {
    return "Este e-mail já tem conta na Movah. Toque em “Entrar” — se esqueceu a senha, use “Esqueci minha senha”.";
  }
  if (/password should be at least|password.*too short|weak_password|password is too weak/.test(text)) {
    return "A senha precisa ter pelo menos 8 caracteres. Use uma senha mais longa e tente de novo.";
  }
  if (/same password|new password should be different/.test(text)) {
    return "A nova senha precisa ser diferente da atual.";
  }
  if (/invalid email|unable to validate email|email address.*invalid/.test(text)) {
    return "Esse e-mail não parece válido. Confira a digitação e tente de novo.";
  }
  if (/rate limit|too many requests|over_email_send_rate_limit|over_request_rate_limit/.test(text) || like.status === 429) {
    return "Muitas tentativas em pouco tempo. Espere alguns minutos e tente de novo.";
  }
  if (/otp_expired|token has expired|link is invalid|expired|invalid.*token|flow_state_expired|bad_code_verifier/.test(text)) {
    return "Este link expirou ou já foi usado. Solicite um novo link e tente de novo.";
  }
  if (/access_denied|user cancelled|user canceled|cancelled|canceled/.test(text)) {
    return "Você cancelou a entrada com Google. Nada foi alterado — pode tentar de novo ou entrar com e-mail e senha.";
  }
  if (/provider is not enabled|unsupported provider/.test(text)) {
    return "A entrada com Google está indisponível no momento. Entre com e-mail e senha.";
  }
  if (/signup.*disabled|signups not allowed/.test(text)) {
    return "Novos cadastros estão pausados no momento. Tente de novo mais tarde.";
  }
  if (/network|failed to fetch|fetch failed|timeout|timed out/.test(text)) {
    return "Sem conexão com o servidor agora. Confira sua internet e tente de novo.";
  }
  if (/duplicate key|profiles_username|unique constraint/.test(text)) {
    return "Este nome de usuário já está em uso. Escolha outro e tente de novo.";
  }
  if (/somente para maiores de 18/.test(text)) {
    return "A Movah é somente para maiores de 18 anos. Não é possível criar a conta.";
  }
  // Mensagem já em português vinda do nosso banco: mantém.
  if (/[ãõçáéíóúâêôà]/i.test(raw) && !/supabase|postgres|relation|column/i.test(raw)) return raw;
  return fallback;
}

/** Regra de senha visível, igual à conferência do cadastro. */
export const PASSWORD_RULE = "Pelo menos 8 caracteres.";

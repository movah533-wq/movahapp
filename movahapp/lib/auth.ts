/**
 * Erros de autenticação em pt-BR simples e destino pós-login seguro.
 * O Supabase devolve mensagens em inglês; aqui cada caso conhecido
 * vira uma frase clara com o próximo passo. Desconhecido cai numa
 * mensagem genérica em português (nunca inglês cru na tela).
 */

import { detachPushSubscription } from "@/lib/push";
import { getSupabase } from "@/lib/supabase";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Destino interno seguro para voltar depois do login/cadastro.
 * Aceita só rotas da própria Movah: "/", "/admin" e links
 * compartilhados "/?post=<id>", "/?profile=<id>", "/?programa=<id>",
 * "/?produto=<id>", "/?conversa=<id>", "/?story=<id>". Qualquer outra coisa (URL externa, //dominio,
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
  const match = decoded.match(/^\/?\?(post|profile|programa|produto|conversa|story|desafio)=([0-9a-f-]{36})$/i);
  if (match && UUID.test(match[2])) return `/?${match[1].toLowerCase()}=${match[2]}`;
  return "/";
}

/** Link compartilhado atual (se houver), para preservar no login. */
export function currentSharedNext(): string {
  if (typeof window === "undefined") return "/";
  const params = new URLSearchParams(window.location.search);
  for (const key of ["post", "profile", "programa", "produto", "conversa", "story", "desafio"]) {
    const value = params.get(key);
    if (value && UUID.test(value)) return `/?${key}=${value}`;
  }
  return window.location.pathname === "/admin" ? "/admin" : "/";
}

/**
 * Entrada do aplicativo (feed). A raiz "/" no navegador é sempre a
 * página de baixar, mesmo pra quem já está logado; entrar na conta
 * é pelo endereço do app, com a tela no hash. Atualizar dentro do
 * app mantém o hash, então continua no app.
 */
export const APP_HOME = "/#/inicio";

const ENTERED_APP_KEY = "movah-entered-app";

/**
 * Marca que a pessoa entrou no aplicativo de propósito nesta aba
 * (Entrar/Cadastrar da página de baixar, clique em aviso push).
 * É o que separa "abriu o endereço com hash numa navegação nova"
 * (cai na página de baixar, regra do dono) de "entrou pelo Entrar"
 * (vai pro feed) e de "atualizou dentro do app" (continua no app).
 */
export function markEnteredApp() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(ENTERED_APP_KEY, "1");
  } catch {
    // Sem armazenamento de sessão: vale o tipo de navegação.
  }
}

export function enteredAppThisSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(ENTERED_APP_KEY) === "1";
  } catch {
    return false;
  }
}

/** Depois de entrar/cadastrar/confirmar: destino guardado ou o feed. */
export function destinationAfterAuth(next: string): string {
  markEnteredApp();
  const safe = safeNextPath(next);
  return safe === "/" ? APP_HOME : safe;
}

/**
 * getSession com teto, pras telas de entrar/cadastrar: se a leitura
 * da sessão travar, devolve null e o formulário aparece (saída),
 * em vez de prender a pessoa no carregamento pra sempre.
 */
export async function sessionUserWithTimeout(timeoutMs = 6000): Promise<{ id: string } | null> {
  const result = await Promise.race([
    getSupabase().auth.getSession(),
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
  ]);
  return result?.data.session?.user ?? null;
}

/**
 * Pra onde vai ao sair da conta: no navegador, volta pra página de
 * baixar (raiz); no aplicativo instalado, volta pra tela de login.
 */
const FROM_APP_KEY = "movah-from-app";

/**
 * Captura o "?origem=app" do ícone instalado: guarda na sessão (vale
 * pra aba inteira, inclusive depois de navegar pro login) e tira da
 * URL, pra atualizar/compartilhar não carregar a marca junto.
 */
export function captureAppOrigin(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("origem") === "app") {
      window.sessionStorage.setItem(FROM_APP_KEY, "1");
      params.delete("origem");
      const query = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
      );
      return true;
    }
    return window.sessionStorage.getItem(FROM_APP_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Única detecção de "aplicativo instalado" do app inteiro: modos de
 * exibição do manifesto (fullscreen/standalone/minimal-ui), o sinal
 * do iPhone e a marca de sessão do ícone (?origem=app capturado).
 * Nenhuma tela deve reinventar essa conta.
 */
export function isInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    captureAppOrigin()
  );
}

export function signOutDestination(): string {
  if (typeof window === "undefined") return "/";
  return isInstalledApp() ? "/login" : "/";
}

/**
 * Limpa o estado de sessão da conta que saiu (conversa, rascunhos,
 * perfil, rolagem, busca): nada disso pode vazar pra próxima conta
 * que entrar no mesmo aparelho/aba. A marca do ícone instalado fica.
 */
export function clearMovahSessionState() {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith("movah-") && key !== FROM_APP_KEY && key !== "movah-splash-seen") {
        keys.push(key);
      }
    }
    for (const key of keys) window.sessionStorage.removeItem(key);
  } catch {
    // Sem armazenamento de sessão: nada pra limpar.
  }
}

/**
 * Sair da conta de verdade: desvincula o push deste aparelho, limpa o
 * estado da sessão e navega com remontagem completa. Navegação só de
 * hash/roteador deixava o feed montado na tela depois de sair no
 * navegador (a raiz com "#/inicio" continuava mostrando o app).
 */
/**
 * Navegação com remontagem garantida: trocar só o hash (ex.: sair de
 * "/#/inicio" pra "/") não remonta nada e o feed continuava na tela.
 * Mesmo caminho = replace + reload; caminho diferente já navega inteiro.
 */
export function hardNavigate(destination: string) {
  const target = new URL(destination, window.location.origin);
  const samePath = target.pathname === window.location.pathname;
  window.location.replace(destination);
  if (samePath) window.location.reload();
}

export async function signOutMovah(): Promise<void> {
  const destination = signOutDestination();
  await detachPushSubscription();
  clearMovahSessionState();
  await getSupabase().auth.signOut().catch(() => undefined);
  hardNavigate(destination);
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
    return "Sem conexão agora. Confira sua internet e tente de novo.";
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

/**
 * Erro comum de uso diário em pt-BR simples, com o próximo passo.
 * Cobre rede/offline, permissão (RLS), duplicidade, arquivo grande e
 * registro sumido. Desconhecido cai na mensagem genérica em português.
 */
export function friendlyErrorMessage(
  err: unknown,
  fallback = "Algo não saiu como esperado. Tente de novo em instantes.",
): string {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "Você está sem internet agora. O que você escreveu continua aqui — reconecte e tente de novo.";
  }
  const like = (err ?? {}) as AuthErrorLike & { details?: string; hint?: string };
  const raw = String(like.message ?? (err instanceof Error ? err.message : "") ?? "");
  const text = `${like.code ?? ""} ${raw} ${like.details ?? ""}`.toLowerCase();
  if (/aborterror|the user aborted|operation was aborted/.test(text)) {
    return "Ação cancelada. Nada foi enviado.";
  }
  if (/failed to fetch|networkerror|network request failed|load failed|timeout|timed out|econnreset|fetch failed/.test(text)) {
    return "A conexão falhou no meio do caminho. Confira sua internet e tente de novo — nada do que você escreveu foi perdido.";
  }
  if (/row-level security|permission denied|not authorized|insufficient_privilege|42501/.test(text)) {
    return "Você não tem permissão para fazer isso nesta conta.";
  }
  if (/duplicate key|unique constraint|already exists|23505/.test(text)) {
    return "Isso já existe. Atualize a tela para ver o estado mais recente.";
  }
  if (/foreign key|23503/.test(text)) {
    return "Esse conteúdo não está mais disponível. Atualize a tela e tente de novo.";
  }
  if (/check constraint|23514|violates check/.test(text)) {
    return "Algum campo está fora do formato aceito. Confira o que você preencheu e tente de novo.";
  }
  if (/payload too large|entity too large|file size|maximum allowed size|413/.test(text)) {
    return "O arquivo é grande demais para enviar. Escolha um menor e tente de novo.";
  }
  if (/invalid input syntax for type uuid|22p02/.test(text)) {
    return "Esse link ou conteúdo não é válido. Volte e tente de novo.";
  }
  if (/object not found|bucket not found|not found/.test(text)) {
    return "Não encontramos esse conteúdo. Ele pode ter sido excluído.";
  }
  if (/jwt expired|session.*expired|refresh token|invalid jwt|pgrst301/.test(text)) {
    return "Sua sessão expirou. Entre de novo para continuar.";
  }
  if (/rate limit|too many requests|429/.test(text) || like.status === 429) {
    return "Muitas tentativas em pouco tempo. Espere um pouco e tente de novo.";
  }
  // Erros de autenticação e mensagens já em português do nosso banco.
  const authMessage = authErrorMessage(err, "");
  if (authMessage) return authMessage;
  return fallback;
}

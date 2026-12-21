"use client";
import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { DownloadAppButton } from "@/components/InstallApp";
import { Loading, PasswordField } from "@/components/ui";
import { authErrorMessage, cadastroUrlWithNext, destinationAfterAuth, safeNextPath, sessionUserWithTimeout } from "@/lib/auth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [deletedNotice] = useState(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("conta-excluida") === "1");
  const [next] = useState(() =>
    typeof window === "undefined" ? "/" : safeNextPath(new URLSearchParams(window.location.search).get("next")));
  // Enquanto confere se já está logado, fica o carregamento do M —
  // nada de piscar o formulário pra quem vai direto pro feed.
  const [checkingSession, setCheckingSession] = useState(isSupabaseConfigured && !deletedNotice);
  // Já logado não fica no login: vai direto pro aplicativo (feed).
  // É o Entrar da página de baixar e o ícone instalado sem sessão
  // caindo aqui já com a conta salva.
  useEffect(() => {
    if (!isSupabaseConfigured || deletedNotice) return;
    let cancelled = false;
    // Com teto: se a leitura da sessão travar, o formulário
    // aparece em vez de prender no carregamento.
    sessionUserWithTimeout()
      .then((user) => {
        if (cancelled) return;
        if (user) router.replace(destinationAfterAuth(next));
        else setCheckingSession(false);
      })
      .catch(() => { if (!cancelled) setCheckingSession(false); });
    return () => {
      cancelled = true;
    };
  }, [deletedNotice, next, router]);
  if (!isSupabaseConfigured) return <SetupNotice />;
  if (checkingSession) return <main className="auth-wrap"><Loading text="Abrindo a Movah..." /></main>;
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    const { error: authError } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (authError) {
      setError(authErrorMessage(authError));
      setNeedsConfirmation(/email not confirmed|email_not_confirmed/i.test(`${authError.code ?? ""} ${authError.message}`));
      return;
    }
    router.push(destinationAfterAuth(next)); router.refresh();
  }
  async function resendConfirmation() {
    if (!email.trim()) { setError("Digite seu e-mail acima para reenviar a confirmação."); return; }
    setResending(true); setError(""); setMessage("");
    const callback = new URL("/auth/callback", window.location.origin);
    if (next !== "/") callback.searchParams.set("next", next);
    const { error: resendError } = await getSupabase().auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: callback.toString() },
    });
    setResending(false);
    if (resendError) setError(authErrorMessage(resendError));
    else setMessage("Confirmação reenviada. Confira sua caixa de entrada e também o spam/lixo eletrônico.");
  }
  return <main className="auth-wrap"><section className="card auth-card">
    <MovahLogo className="brand-logo" />
    <p className="tagline">Sua jornada fitness, sua comunidade, sua evolução.</p>
    <DownloadAppButton />
    {deletedNotice && <div className="success">Sua conta foi excluída. Obrigado por ter feito parte da Movah.</div>}
    {next !== "/" && next !== "/admin" && <div className="notice">Entre para ver o conteúdo que compartilharam com você.</div>}
    <GoogleAuthButton label="Continuar com Google" />
    <form className="form" onSubmit={submit}>
      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="success" role="status">{message}</div>}
      <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <PasswordField label="Senha" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      <button className="btn" disabled={loading}>{loading ? "Entrando..." : "Entrar"}</button>
      {needsConfirmation && (
        <button type="button" className="btn secondary" disabled={resending} onClick={() => void resendConfirmation()}>
          {resending ? "Reenviando..." : "Reenviar e-mail de confirmação"}
        </button>
      )}
    </form>
    <p className="muted"><Link href={next === "/" ? "/recuperar-senha" : `/recuperar-senha?next=${encodeURIComponent(next)}`}>Esqueci minha senha</Link></p>
    <p className="muted">Ainda não tem conta? <Link href={cadastroUrlWithNext(next)}><strong>Cadastre-se</strong></Link></p>
    <p className="muted small legal-links">
      <Link href="/termos">Termos de Uso</Link>
      <Link href="/privacidade">Privacidade</Link>
      <Link href="/regras">Regras da Comunidade</Link>
    </p>
  </section></main>;
}

"use client";
import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { DownloadAppButton } from "@/components/InstallApp";
import { Loading, PasswordField } from "@/components/ui";
import { PASSWORD_RULE, authErrorMessage, destinationAfterAuth, loginUrlWithNext, safeNextPath, sessionUserWithTimeout } from "@/lib/auth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { PRIVACY_VERSION, TERMS_VERSION, isAdultBirthDate } from "@/lib/legal";

type UsernameState = "idle" | "checking" | "available" | "taken" | "invalid";

export default function CadastroPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameCheck, setUsernameCheck] = useState<{ username: string; state: UsernameState } | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [next] = useState(() =>
    typeof window === "undefined" ? "/" : safeNextPath(new URLSearchParams(window.location.search).get("next")));
  const checkSeq = useRef(0);
  const [checkingSession, setCheckingSession] = useState(isSupabaseConfigured);
  const [emailAlreadyRegistered, setEmailAlreadyRegistered] = useState(false);

  // Já logado não fica no cadastro: vai direto pro aplicativo.
  useEffect(() => {
    if (!isSupabaseConfigured) return;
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
    return () => { cancelled = true; };
  }, [next, router]);

  const cleanUsernameInput = username.trim().toLowerCase();
  const usernameState: UsernameState = !cleanUsernameInput
    ? "idle"
    : !/^[a-z0-9_.]{3,30}$/.test(cleanUsernameInput)
      ? "invalid"
      : usernameCheck?.username === cleanUsernameInput
        ? usernameCheck.state
        : "checking";

  // Disponibilidade do nome de usuário enquanto digita (com pausa).
  useEffect(() => {
    const clean = username.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(clean)) return;
    const seq = ++checkSeq.current;
    const timer = window.setTimeout(() => {
      void getSupabase().rpc("username_available", { p_username: clean }).then(({ data, error: rpcError }) => {
        if (checkSeq.current !== seq) return;
        setUsernameCheck({ username: clean, state: rpcError ? "idle" : data ? "available" : "taken" });
      }, () => { if (checkSeq.current === seq) setUsernameCheck({ username: clean, state: "idle" }); });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [username]);

  if (!isSupabaseConfigured) return <SetupNotice />;
  if (checkingSession) return <main className="auth-wrap"><Loading text="Abrindo a Movah..." /></main>;

  function callbackUrl() {
    const callback = new URL("/auth/callback", window.location.origin);
    if (next !== "/") callback.searchParams.set("next", next);
    return callback.toString();
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(cleanUsername)) {
      setLoading(false); setError("O nome de usuário deve ter 3 a 30 caracteres: letras minúsculas, números, ponto ou underline."); return;
    }
    if (usernameState === "taken") {
      setLoading(false); setError("Este nome de usuário já está em uso. Escolha outro para continuar."); return;
    }
    if (password.length < 8) {
      setLoading(false); setError("A senha precisa ter pelo menos 8 caracteres."); return;
    }
    if (password !== passwordConfirm) {
      setLoading(false); setError("A confirmação não bate com a senha. Digite as duas iguais."); return;
    }
    if (!birthDate) {
      setLoading(false); setError("Informe sua data de nascimento. A Movah é somente para maiores de 18 anos."); return;
    }
    if (!isAdultBirthDate(birthDate)) {
      setLoading(false); setError("A Movah é somente para maiores de 18 anos. Não é possível criar a conta."); return;
    }
    if (!accepted) {
      setLoading(false); setError("Para criar a conta, aceite os Termos de Uso e a Política de Privacidade."); return;
    }
    const { data, error: authError } = await getSupabase().auth.signUp({
      email: email.trim(), password,
      options: {
        data: {
          display_name: displayName.trim(),
          username: cleanUsername,
          birth_date: birthDate,
          adult_declared: "true",
          terms_version: TERMS_VERSION,
          privacy_version: PRIVACY_VERSION,
        },
        emailRedirectTo: callbackUrl(),
      },
    });
    setLoading(false);
    if (authError) {
      if (/already registered|already been registered|user_already_exists|email_exists/i.test(`${authError.code ?? ""} ${authError.message}`)) {
        setEmailAlreadyRegistered(true);
      }
      setError(authErrorMessage(authError));
      return;
    }
    // E-mail já cadastrado: por segurança o Supabase responde como se
    // tivesse criado, mas sem identidade nova. Mensagem clara em vez
    // de "confira seu e-mail" pra uma conta que já existe.
    if (!data.session && data.user && (data.user.identities?.length ?? 0) === 0) {
      setEmailAlreadyRegistered(true);
      setError("Este e-mail já tem conta na Movah. Toque em “Entrar” — se esqueceu a senha, use “Esqueci minha senha” na tela de entrar.");
      return;
    }
    if (data.session) { router.push(destinationAfterAuth(next)); router.refresh(); }
    else {
      setAwaitingConfirmation(true);
      setMessage("Conta criada. Confira seu e-mail para confirmar o cadastro — veja também o spam/lixo eletrônico — e depois faça login.");
    }
  }

  async function resendConfirmation() {
    if (!email.trim()) { setError("Digite seu e-mail acima para reenviar a confirmação."); return; }
    setResending(true); setError("");
    const { error: resendError } = await getSupabase().auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: callbackUrl() },
    });
    setResending(false);
    if (resendError) setError(authErrorMessage(resendError));
    else setMessage("Confirmação reenviada. Confira sua caixa de entrada e também o spam/lixo eletrônico.");
  }

  const usernameHint = {
    idle: "3 a 30 caracteres: letras minúsculas, números, ponto ou underline.",
    checking: "Conferindo disponibilidade...",
    available: "Nome de usuário disponível.",
    taken: "Este nome de usuário já está em uso. Tente outro.",
    invalid: "Use 3 a 30 caracteres: letras minúsculas, números, ponto ou underline.",
  }[usernameState];

  return <main className="auth-wrap"><section className="card auth-card">
    <MovahLogo className="brand-logo" />
    <p className="tagline">Crie sua conta e comece a registrar sua evolução.</p>
    <DownloadAppButton />
    {next !== "/" && next !== "/admin" && <div className="notice">Crie sua conta para ver o conteúdo que compartilharam com você.</div>}
    <GoogleAuthButton label="Cadastrar com Google" />
    <p className="muted small">A Movah é somente para maiores de 18 anos. Quem entra com Google confirma a maioridade e aceita os documentos na tela seguinte.</p>
    <form className="form" onSubmit={submit}>
      {error && <div className="error" role="alert">{error}</div>}
      {emailAlreadyRegistered && (
        <p className="muted"><Link href={loginUrlWithNext(next)}><strong>Entrar com este e-mail</strong></Link></p>
      )}
      {message && <div className="success" role="status">{message}</div>}
      <label>Nome<input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" /></label>
      <label>Nome de usuário
        <input required value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} placeholder="seu.usuario" autoComplete="username" aria-describedby="username-hint" />
        <span id="username-hint" className={`field-hint ${usernameState === "available" ? "ok" : usernameState === "taken" || usernameState === "invalid" ? "bad" : ""}`} role="status">
          {usernameHint}
        </span>
      </label>
      <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <PasswordField label="Senha" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      <p className="muted small">{PASSWORD_RULE}{password.length > 0 && password.length < 8 ? ` Faltam ${8 - password.length}.` : ""}</p>
      <PasswordField label="Confirmar senha" required minLength={8} value={passwordConfirm} onChange={(e) => setPasswordConfirm(e.target.value)} autoComplete="new-password" />
      <label>Data de nascimento (privada, não aparece no perfil)
        <input type="date" required value={birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBirthDate(e.target.value)} autoComplete="bday" />
      </label>
      <label className="checkbox">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        <span>
          Declaro que tenho 18 anos ou mais e aceito os{" "}
          <Link href="/termos" target="_blank">Termos de Uso</Link>, a{" "}
          <Link href="/privacidade" target="_blank">Política de Privacidade</Link> e as{" "}
          <Link href="/regras" target="_blank">Regras da Comunidade</Link>.
        </span>
      </label>
      <button className="btn" disabled={loading || usernameState === "taken"}>{loading ? "Criando..." : "Criar conta"}</button>
      {awaitingConfirmation && (
        <button type="button" className="btn secondary" disabled={resending} onClick={() => void resendConfirmation()}>
          {resending ? "Reenviando..." : "Reenviar e-mail de confirmação"}
        </button>
      )}
    </form>
    <p className="muted">Já tem conta? <Link href={loginUrlWithNext(next)}><strong>Entrar</strong></Link></p>
  </section></main>;
}

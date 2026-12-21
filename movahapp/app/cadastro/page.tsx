"use client";
import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { PasswordField } from "@/components/ui";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { PRIVACY_VERSION, TERMS_VERSION, isAdultBirthDate } from "@/lib/legal";

export default function CadastroPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  if (!isSupabaseConfigured) return <SetupNotice />;
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(cleanUsername)) {
      setLoading(false); setError("O nome de usuário deve ter 3 a 30 caracteres: letras minúsculas, números, ponto ou underline."); return;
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
      email, password,
      options: {
        data: {
          display_name: displayName.trim(),
          username: cleanUsername,
          birth_date: birthDate,
          adult_declared: "true",
          terms_version: TERMS_VERSION,
          privacy_version: PRIVACY_VERSION,
        },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setLoading(false);
    if (authError) { setError(authError.message); return; }
    if (data.session) { router.push("/"); router.refresh(); }
    else setMessage("Conta criada. Confira seu e-mail para confirmar o cadastro e depois faça login.");
  }
  return <main className="auth-wrap"><section className="card auth-card">
    <MovahLogo className="brand-logo" />
    <p className="tagline">Crie sua conta e comece a registrar sua evolução.</p>
    <GoogleAuthButton label="Cadastrar com Google" />
    <p className="muted small">A Movah é somente para maiores de 18 anos. Quem entra com Google confirma a maioridade e aceita os documentos na tela seguinte.</p>
    <form className="form" onSubmit={submit}>
      {error && <div className="error">{error}</div>}
      {message && <div className="success">{message}</div>}
      <label>Nome<input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" /></label>
      <label>Nome de usuário<input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="seu.usuario" autoComplete="username" /></label>
      <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <PasswordField label="Senha" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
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
      <button className="btn" disabled={loading}>{loading ? "Criando..." : "Criar conta"}</button>
    </form>
    <p className="muted">Já tem conta? <Link href="/login"><strong>Entrar</strong></Link></p>
  </section></main>;
}

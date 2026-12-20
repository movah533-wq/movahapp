"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { PasswordField } from "@/components/ui";
import { APP_NAME, getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export default function CadastroPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
    const { data, error: authError } = await getSupabase().auth.signUp({
      email, password,
      options: { data: { display_name: displayName.trim(), username: cleanUsername }, emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    setLoading(false);
    if (authError) { setError(authError.message); return; }
    if (data.session) { router.push("/"); router.refresh(); }
    else setMessage("Conta criada. Confira seu e-mail para confirmar o cadastro e depois faça login.");
  }
  return <main className="auth-wrap"><section className="card auth-card">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="brand-logo" src="/movah-logo.webp" alt={APP_NAME} />
    <p className="tagline">Crie sua conta e comece a registrar sua evolução.</p>
    <GoogleAuthButton label="Cadastrar com Google" />
    <form className="form" onSubmit={submit}>
      {error && <div className="error">{error}</div>}
      {message && <div className="success">{message}</div>}
      <label>Nome<input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" /></label>
      <label>Nome de usuário<input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="seu.usuario" autoComplete="username" /></label>
      <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <PasswordField label="Senha" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      <button className="btn" disabled={loading}>{loading ? "Criando..." : "Criar conta"}</button>
    </form>
    <p className="muted">Já tem conta? <Link href="/login"><strong>Entrar</strong></Link></p>
  </section></main>;
}

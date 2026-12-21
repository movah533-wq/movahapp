"use client";
import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { PasswordField } from "@/components/ui";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [deletedNotice] = useState(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("conta-excluida") === "1");
  if (!isSupabaseConfigured) return <SetupNotice />;
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError("");
    const { error: authError } = await getSupabase().auth.signInWithPassword({ email, password });
    setLoading(false);
    if (authError) { setError(authError.message); return; }
    const next = new URLSearchParams(window.location.search).get("next");
    router.push(next === "/admin" ? "/admin" : "/"); router.refresh();
  }
  return <main className="auth-wrap"><section className="card auth-card">
    <MovahLogo className="brand-logo" />
    <p className="tagline">Sua jornada fitness, sua comunidade, sua evolução.</p>
    {deletedNotice && <div className="success">Sua conta foi excluída. Obrigado por ter feito parte da Movah.</div>}
    <GoogleAuthButton label="Continuar com Google" />
    <form className="form" onSubmit={submit}>
      {error && <div className="error">{error}</div>}
      <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <PasswordField label="Senha" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      <button className="btn" disabled={loading}>{loading ? "Entrando..." : "Entrar"}</button>
    </form>
    <p className="muted"><Link href="/recuperar-senha">Esqueci minha senha</Link></p>
    <p className="muted">Ainda não tem conta? <Link href="/cadastro"><strong>Cadastre-se</strong></Link></p>
    <p className="muted small legal-links">
      <Link href="/termos">Termos de Uso</Link>
      <Link href="/privacidade">Privacidade</Link>
      <Link href="/regras">Regras da Comunidade</Link>
    </p>
  </section></main>;
}

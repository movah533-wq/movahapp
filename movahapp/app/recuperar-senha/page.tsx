"use client";
import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";
import { FormEvent, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import { authErrorMessage } from "@/lib/auth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
export default function RecuperarSenhaPage() {
  const [email, setEmail] = useState(""); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [loading, setLoading] = useState(false);
  if (!isSupabaseConfigured) return <SetupNotice />;
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    const { error: authError } = await getSupabase().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/redefinir-senha` });
    setLoading(false);
    if (authError) setError(authErrorMessage(authError));
    else setMessage("Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha. Confira também o spam/lixo eletrônico.");
  }
  return <main className="auth-wrap"><section className="card auth-card">
    <MovahLogo className="brand-logo" />
    <p className="tagline">Recupere o acesso à sua conta.</p>
    <form className="form" onSubmit={submit}>{error && <div className="error" role="alert">{error}</div>}{message && <div className="success" role="status">{message}</div>}
      <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <button className="btn" disabled={loading}>{loading ? "Enviando..." : "Enviar link"}</button></form>
    <p className="muted"><Link href="/login">Voltar para o login</Link></p></section></main>;
}

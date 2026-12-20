"use client";
import Link from "next/link";
import { FormEvent, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import { APP_NAME, getSupabase, isSupabaseConfigured } from "@/lib/supabase";
export default function RecuperarSenhaPage() {
  const [email, setEmail] = useState(""); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [loading, setLoading] = useState(false);
  if (!isSupabaseConfigured) return <SetupNotice />;
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    const { error: authError } = await getSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/redefinir-senha` });
    setLoading(false);
    if (authError) setError(authError.message);
    else setMessage("Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.");
  }
  return <main className="auth-wrap"><section className="card auth-card">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="brand-logo" src="/movah-logo.webp" alt={APP_NAME} />
    <p className="tagline">Recupere o acesso à sua conta.</p>
    <form className="form" onSubmit={submit}>{error && <div className="error">{error}</div>}{message && <div className="success">{message}</div>}
      <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <button className="btn" disabled={loading}>{loading ? "Enviando..." : "Enviar link"}</button></form>
    <p className="muted"><Link href="/login">Voltar para o login</Link></p></section></main>;
}

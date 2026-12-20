"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import { PasswordField } from "@/components/ui";
import { APP_NAME, getSupabase, isSupabaseConfigured } from "@/lib/supabase";
export default function RedefinirSenhaPage() {
  const router = useRouter(); const [password, setPassword] = useState(""); const [error, setError] = useState(""); const [ready, setReady] = useState(false); const [loading, setLoading] = useState(false);
  useEffect(() => { if (!isSupabaseConfigured) return; getSupabase().auth.getSession().then(({ data }) => setReady(Boolean(data.session))); }, []);
  if (!isSupabaseConfigured) return <SetupNotice />;
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError("");
    const { error: authError } = await getSupabase().auth.updateUser({ password });
    setLoading(false);
    if (authError) { setError(authError.message); return; }
    router.push("/");
  }
  return <main className="auth-wrap"><section className="card auth-card">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="brand-logo" src="/movah-logo.webp" alt={APP_NAME} />
    <p className="tagline">Defina uma nova senha.</p>
    {!ready && <div className="notice">Abra esta página pelo link enviado ao seu e-mail. Se o link expirou, solicite outro.</div>}
    <form className="form" onSubmit={submit}>{error && <div className="error">{error}</div>}
      <PasswordField label="Nova senha" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      <button className="btn" disabled={loading || !ready}>{loading ? "Salvando..." : "Salvar nova senha"}</button></form>
    <p className="muted"><Link href="/recuperar-senha">Solicitar novo link</Link></p></section></main>;
}

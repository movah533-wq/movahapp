"use client";
import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import { PasswordField } from "@/components/ui";
import { PASSWORD_RULE, authErrorMessage } from "@/lib/auth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
export default function RedefinirSenhaPage() {
  const router = useRouter(); const [password, setPassword] = useState(""); const [error, setError] = useState(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const linkError = params.get("error_description") || params.get("error")
      || hash.get("error_description") || hash.get("error");
    return linkError ? authErrorMessage({ message: linkError }) : "";
  }); const [ready, setReady] = useState(false); const [checking, setChecking] = useState(true); const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    getSupabase().auth.getSession().then(({ data }) => {
      setReady(Boolean(data.session));
      setChecking(false);
    });
  }, []);
  if (!isSupabaseConfigured) return <SetupNotice />;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) { setError("A senha precisa ter pelo menos 8 caracteres."); return; }
    setLoading(true); setError("");
    const { error: authError } = await getSupabase().auth.updateUser({ password });
    setLoading(false);
    if (authError) { setError(authErrorMessage(authError)); return; }
    router.push("/");
  }
  return <main className="auth-wrap"><section className="card auth-card">
    <MovahLogo className="brand-logo" />
    <p className="tagline">Defina uma nova senha.</p>
    {!checking && !ready && <div className="notice">Abra esta página pelo link enviado ao seu e-mail. Se o link expirou ou já foi usado, solicite outro abaixo.</div>}
    <form className="form" onSubmit={submit}>{error && <div className="error" role="alert">{error}</div>}
      <PasswordField label="Nova senha" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      <p className="muted small">{PASSWORD_RULE}</p>
      <button className="btn" disabled={loading || !ready}>{loading ? "Salvando..." : "Salvar nova senha"}</button></form>
    <p className="muted"><Link href="/recuperar-senha">Solicitar novo link</Link> · <Link href="/login">Voltar para o login</Link></p></section></main>;
}

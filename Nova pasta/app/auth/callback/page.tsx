"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const next = params.get("next") === "/admin" ? "/admin" : "/";
    const supabase = getSupabase();

    async function finish() {
      // Login com Google (OAuth/PKCE) volta com ?code=...; confirmação de
      // e-mail pode voltar já com a sessão detectada pela URL.
      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          setError(exchangeError.message);
          return;
        }
        router.replace(next);
        router.refresh();
        return;
      }
      const { data, error: authError } = await supabase.auth.getSession();
      if (authError) setError(authError.message);
      else router.replace(data.session ? next : "/login");
    }

    finish();
  }, [router]);

  if (!isSupabaseConfigured) return <SetupNotice />;
  return (
    <main className="auth-wrap">
      <section className="card auth-card">
        <h1>Confirmando sua conta...</h1>
        {error && <div className="error">{error}</div>}
      </section>
    </main>
  );
}

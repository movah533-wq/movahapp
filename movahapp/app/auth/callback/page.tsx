"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import MovahLogo from "@/components/MovahLogo";
import SetupNotice from "@/components/SetupNotice";
import { authErrorMessage, destinationAfterAuth, loginUrlWithNext, safeNextPath } from "@/lib/auth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [next] = useState(() =>
    typeof window === "undefined" ? "/" : safeNextPath(new URLSearchParams(window.location.search).get("next")));

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const params = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const code = params.get("code");
    const destination = safeNextPath(params.get("next"));
    // Cancelamento/erro no Google volta com ?error=access_denied (ou no hash).
    const providerError = params.get("error_description") || params.get("error")
      || hash.get("error_description") || hash.get("error");
    const supabase = getSupabase();

    async function finish() {
      if (providerError) {
        setError(authErrorMessage({ message: providerError }));
        return;
      }
      // Login com Google (OAuth/PKCE) volta com ?code=...; confirmação de
      // e-mail pode voltar já com a sessão detectada pela URL.
      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          // Código já trocado (recarregar a página) com sessão ativa não é erro.
          const { data } = await supabase.auth.getSession();
          if (data.session) {
            router.replace(destinationAfterAuth(destination));
            router.refresh();
            return;
          }
          setError(authErrorMessage(exchangeError));
          return;
        }
        router.replace(destinationAfterAuth(destination));
        router.refresh();
        return;
      }
      const { data, error: authError } = await supabase.auth.getSession();
      if (authError) setError(authErrorMessage(authError));
      else if (data.session) {
        router.replace(destinationAfterAuth(destination));
        router.refresh();
      } else {
        setError("Não encontramos uma sessão ativa. Entre de novo para continuar.");
      }
    }

    void finish();
  }, [router]);

  if (!isSupabaseConfigured) return <SetupNotice />;
  return (
    <main className="auth-wrap">
      <section className="card auth-card">
        <MovahLogo className="brand-logo" />
        <h1>{error ? "Não deu para concluir a entrada" : "Confirmando sua conta..."}</h1>
        {error ? (
          <>
            <div className="error" role="alert">{error}</div>
            <p className="muted">Nada foi perdido: você pode tentar de novo ou voltar para o login.</p>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <Link className="btn" href={loginUrlWithNext(next)}>Tentar de novo</Link>
              <Link className="btn secondary" href="/login">Voltar para o login</Link>
            </div>
          </>
        ) : (
          <p className="muted">Só um instante, estamos confirmando sua entrada na Movah.</p>
        )}
      </section>
    </main>
  );
}

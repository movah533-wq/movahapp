"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import MovahLogo from "@/components/MovahLogo";
import { Loading } from "@/components/ui";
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
      // Nada de ficar preso no "confirmando" pra sempre: se a rede
      // travar, vira erro simples com caminho pra tentar de novo.
      const timeout = window.setTimeout(() => {
        setError("A confirmação demorou demais. Confira sua conexão e tente entrar de novo.");
      }, 15000);
      try {
        await confirm();
      } finally {
        window.clearTimeout(timeout);
      }
    }

    async function confirm() {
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
      // A sessão do link pode levar um instante pra ser detectada.
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const { data, error: authError } = await supabase.auth.getSession();
        if (authError) {
          setError(authErrorMessage(authError));
          return;
        }
        if (data.session) {
          router.replace(destinationAfterAuth(destination));
          router.refresh();
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 400));
      }
      setError("Não encontramos uma sessão ativa. Entre de novo para continuar.");
    }

    void finish();
  }, [router]);

  if (!isSupabaseConfigured) return <SetupNotice />;
  if (!error) {
    return (
      <main className="auth-wrap">
        <Loading text="Confirmando sua entrada..." />
        <p className="muted" style={{ textAlign: "center" }}>Só um instante, estamos confirmando sua entrada.</p>
      </main>
    );
  }
  return (
    <main className="auth-wrap">
      <section className="card auth-card">
        <MovahLogo className="brand-logo" />
        <h1>Não deu para concluir a entrada</h1>
        {error ? (
          <>
            <div className="error" role="alert">{error}</div>
            <p className="muted">Nada foi perdido: você pode tentar de novo ou voltar para o login.</p>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <Link className="btn" href={loginUrlWithNext(next)}>Tentar de novo</Link>
              <Link className="btn secondary" href="/login">Voltar para o login</Link>
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}

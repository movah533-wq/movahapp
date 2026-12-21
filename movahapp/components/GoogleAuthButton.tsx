"use client";

import { useEffect, useState } from "react";
import { authErrorMessage, safeNextPath } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { markExternalUiOpening } from "@/lib/notificationSounds";

/** Botão "Continuar com Google" (login e cadastro são o mesmo fluxo OAuth).
 * Preserva o destino (link compartilhado) através do callback. */
export default function GoogleAuthButton({ label = "Continuar com Google" }: { label?: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Voltar do Google pelo botão voltar (página restaurada do cache)
  // não pode deixar o botão preso em "Abrindo o Google...".
  useEffect(() => {
    const reset = () => setLoading(false);
    window.addEventListener("pageshow", reset);
    const timer = loading ? window.setTimeout(reset, 20000) : null;
    return () => {
      window.removeEventListener("pageshow", reset);
      if (timer) window.clearTimeout(timer);
    };
  }, [loading]);

  async function signInWithGoogle() {
    setLoading(true);
    setError("");
    const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
    const callback = new URL("/auth/callback", window.location.origin);
    if (next !== "/") callback.searchParams.set("next", next);
    markExternalUiOpening();
    const { error: authError } = await getSupabase().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callback.toString(),
        queryParams: { access_type: "offline", prompt: "select_account" },
      },
    });
    if (authError) {
      setLoading(false);
      setError(authErrorMessage(authError, "Não foi possível abrir o login com Google. Tente de novo ou entre com e-mail e senha."));
    }
  }

  return (
    <div className="google-auth">
      <button type="button" className="btn google" onClick={signInWithGoogle} disabled={loading}>
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
        </svg>
        {loading ? "Abrindo o Google..." : label}
      </button>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="auth-divider" aria-hidden="true"><span>ou</span></div>
    </div>
  );
}

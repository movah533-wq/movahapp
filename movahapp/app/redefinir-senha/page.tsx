"use client";
import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import SetupNotice from "@/components/SetupNotice";
import { PasswordField } from "@/components/ui";
import { PASSWORD_RULE, authErrorMessage, destinationAfterAuth, loginUrlWithNext, safeNextPath } from "@/lib/auth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { revokeOtherPushSubscriptions } from "@/lib/push";

export default function RedefinirSenhaPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const linkError = params.get("error_description") || params.get("error")
      || hash.get("error_description") || hash.get("error");
    return linkError ? authErrorMessage({ message: linkError }) : "";
  });
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [next] = useState(() =>
    typeof window === "undefined" ? "/" : safeNextPath(new URLSearchParams(window.location.search).get("next")));

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = getSupabase();
    // O link do e-mail pode demorar um instante para virar sessão:
    // escuta o evento em vez de nascer travada.
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setReady(true);
        setChecking(false);
      }
    });
    // A sessão do link do e-mail pode demorar um instante pra ser
    // detectada: só mostra o aviso de "abra pelo link" depois de uma
    // espera de verdade sem sessão — nada de aviso errado piscando
    // pra quem chegou pelo link certo.
    let settled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        settled = true;
        setReady(true);
        setChecking(false);
      }
    });
    const timer = window.setTimeout(() => {
      if (!settled) setChecking(false);
    }, 3000);
    return () => {
      window.clearTimeout(timer);
      subscription.subscription.unsubscribe();
    };
  }, []);

  if (!isSupabaseConfigured) return <SetupNotice />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      setError("A senha precisa ter pelo menos 8 caracteres.");
      return;
    }
    if (password !== passwordConfirm) {
      setError("A confirmação não bate com a nova senha. Digite as duas iguais.");
      return;
    }
    setLoading(true);
    setError("");
    const supabase = getSupabase();
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      setLoading(false);
      setReady(false);
      setError("Este link expirou ou já foi usado. Solicite um novo link abaixo e tente de novo.");
      return;
    }
    const { error: authError } = await supabase.auth.updateUser({ password });
    if (authError) {
      setLoading(false);
      setError(authErrorMessage(authError));
      return;
    }
    // Derruba as outras sessões: só este aparelho continua conectado.
    await supabase.auth.signOut({ scope: "others" }).catch(() => undefined);
    // E os avisos (push) dos outros aparelhos junto.
    if (sessionData.session.user?.id) {
      await revokeOtherPushSubscriptions(sessionData.session.user.id);
    }
    setLoading(false);
    setDone(true);
    window.setTimeout(() => router.push(destinationAfterAuth(next)), 900);
  }

  return (
    <main className="auth-wrap">
      <section className="card auth-card">
        <MovahLogo className="brand-logo" />
        <p className="tagline">Defina uma nova senha.</p>
        {done ? (
          <div className="success" role="status">
            Senha alterada. As outras sessões foram encerradas. Entrando na Movah...
          </div>
        ) : (
          <>
            {!checking && !ready && (
              <div className="notice">
                Abra esta página pelo link enviado ao seu e-mail. Se o link expirou ou já foi
                usado, solicite outro abaixo — você já pode digitar a nova senha enquanto isso.
              </div>
            )}
            {checking && <p className="muted small">Conferindo seu link...</p>}
            <form className="form" onSubmit={submit}>
              {error && <div className="error" role="alert">{error}</div>}
              <PasswordField
                label="Nova senha"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
              <PasswordField
                label="Confirmar nova senha"
                required
                minLength={8}
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                autoComplete="new-password"
              />
              <p className="muted small">
                {PASSWORD_RULE} Ao salvar, as outras sessões (outros aparelhos) são encerradas.
              </p>
              <button className="btn" disabled={loading}>
                {loading ? "Salvando..." : "Salvar nova senha"}
              </button>
            </form>
          </>
        )}
        <p className="muted">
          <Link href={next === "/" ? "/recuperar-senha" : `/recuperar-senha?next=${encodeURIComponent(next)}`}>Solicitar novo link</Link> ·{" "}
          <Link href={loginUrlWithNext(next)}>Voltar para o login</Link>
        </p>
      </section>
    </main>
  );
}

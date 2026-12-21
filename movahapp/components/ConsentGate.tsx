"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, ReactNode, useEffect, useState } from "react";
import MovahLogo from "@/components/MovahLogo";
import { Loading } from "@/components/ui";
import {
  isAdultBirthDate,
  loadMyConsent,
  recordLegalConsent,
  type ConsentStatus,
} from "@/lib/legal";
import { signOutDestination } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import type { Profile } from "@/lib/types";

/**
 * Portão de aceite: quem entrou com Google (sem aceite no cadastro),
 * quem já usava a Movah antes dos documentos ou quem está numa versão
 * antiga confirma uma única vez — maioridade (18+) e aceite dos
 * Termos/Privacidade — antes de usar o app. O registro fica no banco
 * com versão e data/hora (user_legal_consents).
 */
export default function ConsentGate({
  me,
  children,
}: {
  me: Profile;
  children: ReactNode;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<ConsentStatus | null>(null);
  const [birthDate, setBirthDate] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadMyConsent(me.id).then((result) => {
      if (!cancelled) setStatus(result);
    });
    return () => { cancelled = true; };
  }, [me.id]);

  if (status === null) {
    return (
      <main className="auth-wrap">
        <Loading text="Carregando sua conta..." />
      </main>
    );
  }
  // "unavailable": banco ainda sem a migration do aceite (janela de
  // publicação). Não trava quem já usa; o portão aparece com o SQL.
  if (status.state !== "missing") return <>{children}</>;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!birthDate) {
      setError("Informe sua data de nascimento para confirmar a maioridade.");
      return;
    }
    if (!isAdultBirthDate(birthDate)) {
      setError("A Movah é somente para maiores de 18 anos. Não é possível continuar com esta data de nascimento.");
      return;
    }
    if (!accepted) {
      setError("Para continuar, aceite os Termos de Uso e a Política de Privacidade.");
      return;
    }
    setBusy(true);
    try {
      await recordLegalConsent(birthDate);
      setStatus({ state: "accepted" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível registrar o aceite. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await getSupabase().auth.signOut();
    router.replace(signOutDestination());
  }

  return (
    <main className="auth-wrap">
      <section className="card auth-card consent-card">
        <MovahLogo className="brand-logo" />
        <h1>Confirmação rápida, @{me.username}</h1>
        <p className="muted">
          A Movah é uma rede de fitness somente para maiores de 18 anos.
          Confirme sua maioridade e aceite os documentos para continuar.
          É uma confirmação única; sua data de nascimento fica privada e
          não aparece no seu perfil.
        </p>
        <form className="form" onSubmit={submit}>
          {error && <div className="error" role="alert">{error}</div>}
          <label>
            Data de nascimento
            <input
              type="date"
              required
              value={birthDate}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setBirthDate(e.target.value)}
              autoComplete="bday"
            />
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            <span>
              Declaro que tenho 18 anos ou mais e aceito os{" "}
              <Link href="/termos" target="_blank">Termos de Uso</Link>, a{" "}
              <Link href="/privacidade" target="_blank">Política de Privacidade</Link> e as{" "}
              <Link href="/regras" target="_blank">Regras da Comunidade</Link> da Movah.
            </span>
          </label>
          <button className="btn" disabled={busy}>
            {busy ? "Registrando..." : "Confirmar e entrar"}
          </button>
          <button type="button" className="btn secondary" onClick={() => void signOut()} disabled={busy}>
            Sair da conta
          </button>
        </form>
      </section>
    </main>
  );
}

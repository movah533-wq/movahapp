"use client";

import Link from "next/link";
import { FormEvent, ReactNode, useEffect, useState } from "react";
import MovahLogo from "@/components/MovahLogo";
import { Loading } from "@/components/ui";
import {
  isAdultBirthDate,
  loadMyConsent,
  PRIVACY_VERSION,
  recordLegalConsent,
  TERMS_VERSION,
  type ConsentStatus,
} from "@/lib/legal";
import { friendlyErrorMessage, signOutMovah } from "@/lib/auth";
import type { Profile } from "@/lib/types";

/**
 * Portão de aceite: quem entrou com Google (sem aceite no cadastro),
 * quem já usava a Movah antes dos documentos ou quem está numa versão
 * antiga confirma uma única vez — maioridade (18+) e aceite dos
 * Termos/Privacidade — antes de usar o app. O registro fica no banco
 * com versão e data/hora (user_legal_consents).
 */
// Aceite conferido em paralelo com a abertura: a tela inicial já
// dispara a leitura enquanto o feed carrega, e o portão reaproveita
// o resultado em vez de esperar uma segunda ida ao banco.
//
// Confirmou uma vez, não pede de novo: o resultado "aceito" fica
// guardado nesta sessão (trocar entre app e administração não
// reconfere do zero) e marcado no aparelho por conta e versão dos
// documentos. A marca só é escrita depois de o banco confirmar o
// aceite; se a versão dos documentos mudar, a marca não vale e a
// confirmação volta uma única vez, como a regra legal pede.
const consentPreload = new Map<string, Promise<ConsentStatus>>();
const consentKnown = new Map<string, ConsentStatus>();
const CONSENT_MARKER_PREFIX = "movah-consent:";

function consentMarkerValue(): string {
  return `${TERMS_VERSION}|${PRIVACY_VERSION}`;
}

function readConsentMarker(userId: string): boolean {
  try {
    return window.localStorage.getItem(`${CONSENT_MARKER_PREFIX}${userId}`) === consentMarkerValue();
  } catch {
    return false;
  }
}

function writeConsentMarker(userId: string): void {
  try {
    window.localStorage.setItem(`${CONSENT_MARKER_PREFIX}${userId}`, consentMarkerValue());
  } catch {
    // Aparelho sem espaço/permissão: vale o registro na conta.
  }
}

function clearConsentMarker(userId: string): void {
  try {
    window.localStorage.removeItem(`${CONSENT_MARKER_PREFIX}${userId}`);
  } catch {
    // Nada a fazer.
  }
}

/** Registra o aceite confirmado (banco) nesta sessão e no aparelho. */
function rememberConsent(userId: string, status: ConsentStatus): void {
  if (status.state === "accepted") {
    consentKnown.set(userId, status);
    consentPreload.set(userId, Promise.resolve(status));
    writeConsentMarker(userId);
  } else if (status.state === "missing") {
    consentKnown.set(userId, status);
    clearConsentMarker(userId);
  }
}

export function preloadConsent(userId: string): void {
  if (consentKnown.has(userId) || consentPreload.has(userId)) return;
  const pending = loadMyConsent(userId)
    .then((status) => {
      rememberConsent(userId, status);
      return status;
    })
    .catch(() => ({ state: "error" as const }));
  consentPreload.set(userId, pending);
}

export default function ConsentGate({
  me,
  children,
}: {
  me: Profile;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<ConsentStatus | null>(() => {
    const known = consentKnown.get(me.id);
    if (known) return known;
    // Já confirmou neste aparelho na versão vigente: entra direto,
    // sem piscar a tela de confirmação a cada troca de tela/entrada.
    if (typeof window !== "undefined" && readConsentMarker(me.id)) {
      return { state: "accepted" };
    }
    return null;
  });
  const [birthDate, setBirthDate] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    // Aceite já conhecido nesta sessão: nada a reconferir.
    if (loadAttempt === 0 && consentKnown.get(me.id)?.state === "accepted") return;
    let cancelled = false;
    const pending = loadAttempt === 0
      ? consentPreload.get(me.id) ?? loadMyConsent(me.id)
      : loadMyConsent(me.id);
    void pending.then((result) => {
      if (cancelled) return;
      rememberConsent(me.id, result);
      setStatus((current) => {
        // Entrando pela marca do aparelho, só uma resposta definitiva
        // do banco de que falta confirmação volta a pedir; falha de
        // conexão não faz quem já confirmou confirmar de novo.
        if (current?.state === "accepted" && result.state === "error") return current;
        return result;
      });
    }).catch(() => {
      if (!cancelled) {
        setStatus((current) => current?.state === "accepted" ? current : { state: "error" });
      }
    });
    return () => { cancelled = true; };
  }, [me.id, loadAttempt]);

  if (status === null) {
    return (
      <main className="auth-wrap">
        <Loading text="Carregando sua conta..." />
      </main>
    );
  }
  // "unavailable": banco ainda sem a migration do aceite (janela de
  // publicação). Não trava quem já usa; o portão aparece com o SQL.
  if (status.state === "accepted" || status.state === "unavailable") return <>{children}</>;
  if (status.state === "error") {
    // Erro ao conferir o aceite: não libera sem conferir, mas também
    // não trava — tentar de novo ou sair.
    return (
      <main className="auth-wrap">
        <section className="card auth-card consent-card">
          <MovahLogo className="brand-logo" />
          <h1>Não deu para conferir sua conta</h1>
          <p className="muted">
            A conexão falhou no meio do caminho. Confira sua internet e tente de novo —
            nada do que você já fez foi perdido.
          </p>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button type="button" className="btn" onClick={() => { setStatus(null); setLoadAttempt((n) => n + 1); }}>
              Tentar de novo
            </button>
            <button type="button" className="btn secondary" onClick={() => void signOutMovah()}>
              Sair da conta
            </button>
          </div>
        </section>
      </main>
    );
  }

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
      // Fica registrado na conta, nesta sessão e no aparelho:
      // trocar de tela ou entrar de novo não pede outra vez.
      rememberConsent(me.id, { state: "accepted" });
      setStatus({ state: "accepted" });
    } catch (err) {
      setError(friendlyErrorMessage(err, "Não foi possível registrar o aceite. Tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await signOutMovah();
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

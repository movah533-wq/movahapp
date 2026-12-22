"use client";

import { useEffect } from "react";

/**
 * Proteção de tela: um erro numa parte do app não fecha a Movah
 * inteira nem deixa tela branca. Mostra recuperação simples e, se
 * foi arquivo de versão antiga (atualização no meio do uso),
 * recarrega uma vez sozinho pra pegar a versão nova.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    const message = `${error?.name ?? ""} ${error?.message ?? ""}`;
    const chunkError =
      /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(message);
    if (!chunkError) return;
    try {
      const last = Number(window.sessionStorage.getItem("movah-chunk-reload") ?? 0);
      if (Date.now() - last < 60000) return;
      window.sessionStorage.setItem("movah-chunk-reload", String(Date.now()));
    } catch { /* segue sem a marca */ }
    window.location.reload();
  }, [error]);

  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        padding: "1.5rem",
        background: "#050308",
        color: "#fff",
        textAlign: "center",
      }}
    >
      <div style={{ display: "grid", gap: "1rem", justifyItems: "center", maxWidth: 360 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/movah-icon-v2.png" alt="" width={72} height={72} style={{ borderRadius: 18 }} />
        <strong style={{ fontSize: "1.2rem" }}>Algo travou aqui</strong>
        <p style={{ margin: 0, color: "rgba(255,255,255,.72)", lineHeight: 1.5 }}>
          Não foi você. Toque em tentar de novo que a Movah volta de onde estava.
        </p>
        <button
          type="button"
          onClick={() => reset()}
          style={{
            minHeight: 52,
            padding: ".8rem 1.6rem",
            border: 0,
            borderRadius: 999,
            background: "linear-gradient(120deg,#7c3aed,#d946ef 55%,#f97316)",
            color: "#fff",
            fontWeight: 850,
            fontSize: "1rem",
            cursor: "pointer",
          }}
        >
          Tentar de novo
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            minHeight: 44,
            padding: ".6rem 1.2rem",
            border: "1px solid rgba(255,255,255,.3)",
            borderRadius: 999,
            background: "transparent",
            color: "#fff",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Recarregar a Movah
        </button>
      </div>
    </main>
  );
}

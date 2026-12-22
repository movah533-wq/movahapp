"use client";

import { useEffect } from "react";

/**
 * Guarda contra arquivo de versão antiga: quando uma atualização
 * entra no meio do uso, um pedaço do app pode tentar carregar
 * arquivo que não existe mais e a tela morre. Aqui isso vira uma
 * recarga única e controlada, em vez de o app fechar sozinho.
 */
export default function AppGuard() {
  useEffect(() => {
    const reloadOnce = () => {
      try {
        const last = Number(window.sessionStorage.getItem("movah-chunk-reload") ?? 0);
        if (Date.now() - last < 60000) return;
        window.sessionStorage.setItem("movah-chunk-reload", String(Date.now()));
      } catch { /* segue sem a marca */ }
      window.location.reload();
    };
    const isChunkError = (value: unknown) => {
      const text = value instanceof Error ? `${value.name} ${value.message}` : String(value ?? "");
      return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(text);
    };
    const onError = (event: ErrorEvent) => {
      if (isChunkError(event.error ?? event.message)) reloadOnce();
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (isChunkError(event.reason)) reloadOnce();
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}

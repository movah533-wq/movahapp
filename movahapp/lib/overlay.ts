"use client";

/**
 * Pilha de camadas (modal, folha de opções, story, publicar).
 * - O botão voltar do aparelho fecha só a camada do topo, sem navegar
 *   pra tela anterior por baixo dela.
 * - Esc também só age na camada do topo (quem usa confere isTopOverlay).
 * Cada camada ganha uma entrada própria no histórico ao abrir; fechar
 * pelo botão/Esc consome essa entrada sem disparar a navegação do app.
 */

interface OverlayEntry {
  id: string;
  close: () => void;
}

const stack: OverlayEntry[] = [];
let listenerInstalled = false;
let swallowNextPop = false;
let sequence = 0;

function installListener() {
  if (listenerInstalled || typeof window === "undefined") return;
  listenerInstalled = true;
  // Captura: roda antes do ouvinte de navegação do app, pra voltar
  // fechar a camada em vez de trocar de tela por baixo dela.
  window.addEventListener(
    "popstate",
    (event) => {
      if (swallowNextPop) {
        swallowNextPop = false;
        event.stopImmediatePropagation();
        return;
      }
      const top = stack[stack.length - 1];
      if (!top) return;
      const state = event.state as { movahOverlay?: string } | null;
      if (state?.movahOverlay === top.id) return; // ainda estamos nela
      event.stopImmediatePropagation();
      stack.pop();
      top.close();
    },
    true,
  );
}

/**
 * Registra a camada e devolve a função de fechamento programático
 * (botão fechar, Esc, ação concluída). Chamar a função mais de uma
 * vez não faz nada.
 */
export function openOverlay(close: () => void): { id: string; release: () => void } {
  installListener();
  sequence += 1;
  const id = `overlay-${sequence}`;
  const entry: OverlayEntry = { id, close };
  stack.push(entry);
  try {
    const current = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.pushState({ ...current, movahOverlay: id }, "", window.location.href);
  } catch {
    // Sem histórico (ex.: iframe restrito): Esc/botão continuam valendo.
  }
  let released = false;
  return {
    id,
    release: () => {
      if (released) return;
      released = true;
      const index = stack.indexOf(entry);
      if (index >= 0) stack.splice(index, 1);
      const state = window.history.state as { movahOverlay?: string } | null;
      if (state?.movahOverlay === id) {
        // Consome a entrada que criamos sem deixar o app navegar.
        swallowNextPop = true;
        window.history.back();
      }
    },
  };
}

export function isTopOverlay(id: string | null): boolean {
  return Boolean(id) && stack[stack.length - 1]?.id === id;
}

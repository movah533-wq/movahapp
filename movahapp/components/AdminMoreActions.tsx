"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Ações secundárias do Admin agrupadas num dropdown "Mais ações",
 * pra tela ficar limpa: só o principal fica visível.
 * Menu com fundo sólido; fecha ao escolher uma opção.
 */
export default function AdminMoreActions({
  label = "Mais ações",
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement | null>(null);

  // Um dropdown aberto por vez: clicar fora ou Esc fecha.
  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const el = ref.current;
      if (el?.open && event.target instanceof Node && !el.contains(event.target)) el.open = false;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && ref.current?.open) ref.current.open = false;
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <details
      ref={ref}
      className="admin-more-actions"
      onToggle={(event) => {
        if (!event.currentTarget.open) return;
        document
          .querySelectorAll<HTMLDetailsElement>("details.admin-more-actions[open]")
          .forEach((other) => { if (other !== event.currentTarget) other.open = false; });
      }}
    >
      <summary
        className="admin-tool-btn"
        aria-haspopup="menu"
        aria-label={label}
        title={label}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.9" />
          <circle cx="12" cy="12" r="1.9" />
          <circle cx="19" cy="12" r="1.9" />
        </svg>
      </summary>
      <div
        className="admin-more-actions-menu"
        role="menu"
        onClick={(event) => {
          const details = event.currentTarget.closest("details");
          if (details) details.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

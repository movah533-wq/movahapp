"use client";

import type { ReactNode } from "react";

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
  return (
    <details className="admin-more-actions">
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

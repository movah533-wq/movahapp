"use client";

import { useId, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";

/**
 * Texto comprido sem jogar na tela: só o título pequeno, com
 * cara de clicável, e um resumo curto sempre visível quando ele
 * importa pra decisão. Tocou, abre o texto inteiro; tocou de
 * novo, volta ao título.
 */
export function Accordion({
  title,
  summary,
  children,
  defaultOpen = false,
  className = "",
}: {
  title: ReactNode;
  /** Resumo em linguagem simples, sempre visível. */
  summary?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <div className={`accordion ${className}`.trim()}>
      <button
        type="button"
        className="accordion-head"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="accordion-title">{title}</span>
        <span className={`accordion-chevron${open ? " open" : ""}`} aria-hidden="true">
          <Icon name="chevronDown" size={20} />
        </span>
      </button>
      {summary && <div className="accordion-summary">{summary}</div>}
      {open && (
        <div className="accordion-body" id={panelId}>
          {children}
        </div>
      )}
    </div>
  );
}

"use client";

import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import type { Profile } from "@/lib/types";
import { IconButton } from "@/components/icons";

export function Avatar({ profile, size }: { profile?: Profile | null; size?: number }) {
  const initials = (profile?.display_name || profile?.username || "M")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
  return (
    <span className="avatar" style={size ? { width: size, height: size } : undefined} aria-hidden="true">
      {profile?.avatar_url ? (
        // URLs assinadas do Supabase Storage; next/image exigiria domínio dinâmico configurado.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={profile.avatar_url} alt="" />
      ) : (
        initials
      )}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="card empty">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <section className={`card modal ${wide ? "" : "story-viewer"}`}>
        <div className="row">
          <h2 className="grow">{title}</h2>
          <IconButton icon="close" label="Fechar" onClick={onClose} />
        </div>
        {children}
      </section>
    </div>
  );
}

/** Progresso da otimização de vídeo no aparelho, com cancelar (envia o original). */
export function MediaOptimizeProgress({
  percent,
  label,
  onCancel,
}: {
  percent: number;
  label: string;
  onCancel: () => void;
}) {
  return (
    <div className="media-optimize" role="status" aria-live="polite">
      <div className="media-optimize-row">
        <span>{label}</span>
        <button type="button" className="btn secondary small" onClick={onCancel}>
          Cancelar e enviar original
        </button>
      </div>
      <div
        className="media-optimize-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={label}
      >
        <span style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
      </div>
    </div>
  );
}

export function Loading({ text = "Carregando..." }: { text?: string }) {
  return <section className="card empty">{text}</section>;
}

export function PasswordField({
  label,
  ...props
}: { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <label>
      {label}
      <span className="password-field">
        <input {...props} type={visible ? "text" : "password"} />
        <IconButton
          icon={visible ? "eyeOff" : "eye"}
          label={visible ? "Ocultar senha" : "Mostrar senha"}
          active={visible}
          onClick={() => setVisible((value) => !value)}
        />
      </span>
    </label>
  );
}

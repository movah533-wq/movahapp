"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from "react";
import type { Profile } from "@/lib/types";
import { IconButton } from "@/components/icons";
import {
  displayImageUrl,
  markImageTransformUnavailable,
  signedUrl,
  signedUrlIssuedAt,
} from "@/lib/supabase";

/**
 * Foto do Storage que não quebra com o app aberto: usa versão menor para
 * a tela (com volta automática para a original se a transformação não
 * estiver disponível), renova a URL assinada ao voltar para o app ou se
 * o carregamento falhar, e carrega preguiçosa fora da tela.
 */
export function SignedImage({
  bucket,
  path,
  url,
  alt,
  className,
  style,
  transformWidth = 1080,
  eager = false,
  width,
  height,
}: {
  bucket?: string;
  path?: string | null;
  url?: string | null;
  alt: string;
  className?: string;
  style?: CSSProperties;
  transformWidth?: number;
  eager?: boolean;
  width?: number;
  height?: number;
}) {
  const [src, setSrc] = useState<string | null>(() => displayImageUrl(url, transformWidth));
  const stageRef = useRef(0); // 0 transformada, 1 original, 2 renovada, 3 desistiu
  const issuedAtRef = useRef(0);

  useEffect(() => {
    stageRef.current = 0;
    issuedAtRef.current = (bucket && path ? signedUrlIssuedAt(bucket, path) : null) ?? Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSrc(displayImageUrl(url, transformWidth));
  }, [bucket, path, url, transformWidth]);

  useEffect(() => {
    if (!bucket || !path) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // URL assinada vale 1h: voltando depois de 50min, renova antes de quebrar.
      if (Date.now() - issuedAtRef.current < 50 * 60 * 1000) return;
      void signedUrl(bucket, path, true).then((fresh) => {
        if (fresh) {
          issuedAtRef.current = Date.now();
          stageRef.current = 0;
          setSrc(displayImageUrl(fresh, transformWidth));
        }
      });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [bucket, path, transformWidth]);

  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={className}
      style={style}
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={eager ? "high" : "low"}
      draggable={false}
      onError={() => {
        if (stageRef.current === 0 && url && src !== url) {
          // Transformação indisponível neste plano/aparelho: original já.
          markImageTransformUnavailable();
          stageRef.current = 1;
          setSrc(url);
          return;
        }
        if (stageRef.current < 2 && bucket && path) {
          stageRef.current = 2;
          void signedUrl(bucket, path, true).then((fresh) => {
            if (fresh) {
              issuedAtRef.current = Date.now();
              setSrc(fresh);
            } else {
              stageRef.current = 3;
            }
          });
          return;
        }
        stageRef.current = 3;
      }}
    />
  );
}

export function Avatar({ profile, size }: { profile?: Profile | null; size?: number }) {
  const initials = (profile?.display_name || profile?.username || "M")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
  return (
    <span className="avatar" style={size ? { width: size, height: size } : undefined} aria-hidden="true">
      {profile?.avatar_url ? (
        <SignedImage
          bucket={profile.avatar_path ? "avatars" : undefined}
          path={profile.avatar_path}
          url={profile.avatar_url}
          alt=""
          transformWidth={192}
          width={size ?? 48}
          height={size ?? 48}
        />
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
          Pular e enviar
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

/**
 * Animação de carregamento da Movah: o M parado com o brilho em
 * degradê correndo pela moldura colorida do ícone, como uma barrinha
 * de progresso andando pela borda, e "movah" escrito embaixo, como a
 * logo completa. A versão pequenininha (botão/conversa) é só o M.
 * Leve (só CSS) e respeita quem prefere menos movimento.
 */
export function MovahLoader({ small = false }: { small?: boolean }) {
  const grad = `movah-loader-grad-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <span className={small ? "movah-loader small" : "movah-loader"} aria-hidden="true">
      <span className="movah-loader-mark">
        <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id={grad} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#7c00ff" />
              <stop offset="38%" stopColor="#c026d3" />
              <stop offset="68%" stopColor="#ec008c" />
              <stop offset="100%" stopColor="#ff6a00" />
            </linearGradient>
          </defs>
          <rect x="7" y="7" width="86" height="86" rx="24" fill="#050308" stroke={`url(#${grad})`} strokeWidth="4" opacity="0.35" />
          <rect
            className="movah-loader-runner"
            x="7"
            y="7"
            width="86"
            height="86"
            rx="24"
            fill="none"
            stroke={`url(#${grad})`}
            strokeWidth="6"
            strokeLinecap="round"
            pathLength="100"
            strokeDasharray="30 70"
          />
          <path
            d="M26 76 L26 28 L39 28 L50 43 L61 28 L74 28 L74 76 L60 63 L60 45 L50 57 L40 45 L40 63 Z"
            fill={`url(#${grad})`}
          />
        </svg>
      </span>
      {!small && <span className="movah-loader-word">movah</span>}
    </span>
  );
}

export function Loading({ text = "Carregando" }: { text?: string }) {
  // M com o brilho na moldura e "movah" embaixo, bem no meio da
  // tela. Nada de texto "carregando": ele fica só no aria-label,
  // pra leitor de tela.
  return (
    <section className="movah-loading" role="status" aria-label={text}>
      <MovahLoader />
    </section>
  );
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

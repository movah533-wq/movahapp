"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type InputHTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import type { Profile } from "@/lib/types";
import { Icon, IconButton } from "@/components/icons";
import { useListeningPresence, useOpenListeningPresence } from "@/components/ListeningPresence";
import { useOnlinePresence } from "@/components/OnlinePresence";
import { streakLabel, useWorkoutBadge } from "@/components/WorkoutCheckin";
import { GameAvatarBadge, useGamePoints } from "@/components/GameBadge";
import { isTopOverlay, openOverlay } from "@/lib/overlay";
import { lockScroll } from "@/lib/scrollLock";
import { signedUrl, signedUrlBatched, signedUrlIssuedAt } from "@/lib/supabase";
import {
  markVariantMissing,
  maybeBackfillVariants,
  variantKnownMissing,
  variantPath,
  variantWidthFor,
} from "@/lib/mediaVariants";

/**
 * Foto do Storage que não quebra com o app aberto e baixa só o
 * tamanho que a tela mostra: usa a miniatura leve gerada no envio
 * (360/720/1080 conforme o pedido); se ela não existe (foto antiga),
 * volta pra original e o dono preenche as miniaturas em segundo
 * plano. Renova a URL assinada ao voltar pro app ou se falhar, e só
 * carrega quando está perto da tela.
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
  onLoad,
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
  onLoad?: (image: HTMLImageElement) => void;
}) {
  const variantWidth = variantWidthFor(transformWidth);
  const canVariant = Boolean(bucket && path && url && url.includes("/storage/v1/object/sign/"));
  const [src, setSrc] = useState<string | null>(canVariant ? null : url ?? null);
  // Só carrega quando está perto da tela (economia de dados de
  // verdade, não só lazy do navegador): fora da vista, nem a URL
  // assinada é usada. Quem é eager (topo da tela) carrega já.
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [nearViewport, setNearViewport] = useState(eager);
  useEffect(() => {
    if (nearViewport) return;
    const element = imgRef.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [nearViewport]);
  // 0 miniatura, 1 original, 2 original renovada, 3 desistiu
  const stageRef = useRef(0);
  const issuedAtRef = useRef(0);
  const originalUrlRef = useRef<string | null>(url ?? null);

  useEffect(() => {
    stageRef.current = 0;
    originalUrlRef.current = url ?? null;
    issuedAtRef.current = (bucket && path ? signedUrlIssuedAt(bucket, path) : null) ?? Date.now();
    if (!canVariant || !nearViewport) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSrc(canVariant && !nearViewport ? null : url ?? null);
      return;
    }
    if (!bucket || !path || variantKnownMissing(bucket, path, variantWidth)) {
      stageRef.current = 1;
      setSrc(url ?? null);
      return;
    }
    let cancelled = false;
    void signedUrlBatched(bucket, variantPath(path, variantWidth)).then((variantUrl) => {
      if (cancelled) return;
      if (variantUrl) {
        stageRef.current = 0;
        setSrc(variantUrl);
      } else {
        stageRef.current = 1;
        setSrc(url ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bucket, path, url, variantWidth, canVariant, nearViewport]);

  useEffect(() => {
    if (!bucket || !path) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // URL assinada vale 1h: voltando depois de 50min, renova antes de quebrar.
      if (Date.now() - issuedAtRef.current < 50 * 60 * 1000) return;
      void signedUrl(bucket, path, true).then((fresh) => {
        if (fresh) {
          issuedAtRef.current = Date.now();
          originalUrlRef.current = fresh;
          stageRef.current = 1;
          setSrc(fresh);
        }
      });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [bucket, path]);

  if (!url && !src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      src={nearViewport && src ? src : undefined}
      alt={alt}
      className={className}
      style={style}
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={eager ? "high" : "auto"}
      draggable={false}
      onLoad={(event) => {
        onLoad?.(event.currentTarget);
        // Caiu pra original porque a miniatura não existe: se quem
        // vê é o dono, ela é gerada em segundo plano pra próxima vez.
        if (stageRef.current >= 1 && bucket && path && originalUrlRef.current) {
          maybeBackfillVariants(bucket, path, originalUrlRef.current);
        }
      }}
      onError={() => {
        if (stageRef.current === 0 && bucket && path) {
          // Miniatura não existe (foto antiga): original já, e não
          // tenta a mesma miniatura de novo nesta sessão.
          markVariantMissing(bucket, path, variantWidth);
          stageRef.current = 1;
          setSrc(originalUrlRef.current);
          return;
        }
        if (stageRef.current < 2 && bucket && path) {
          stageRef.current = 2;
          void signedUrl(bucket, path, true).then((fresh) => {
            if (fresh) {
              issuedAtRef.current = Date.now();
              originalUrlRef.current = fresh;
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


/**
 * Capa leve de vídeo (poster): miniatura gerada no envio, com volta
 * pra capa original se ela não existir. Sem capa, undefined.
 */
export function useVariantPoster(
  bucket: string,
  path: string | null | undefined,
  fallbackUrl: string | null | undefined,
  width: 360 | 720 | 1080 = 720,
): string | undefined {
  const [poster, setPoster] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!path || !fallbackUrl) return;
    if (variantKnownMissing(bucket, path, width)) return;
    let cancelled = false;
    void signedUrlBatched(bucket, variantPath(path, width)).then((variantUrl) => {
      if (cancelled) return;
      if (!variantUrl) {
        setPoster(fallbackUrl);
        return;
      }
      // Confere se a miniatura existe antes de virar poster: poster
      // quebrado não tem volta automática no <video>.
      const probe = new Image();
      probe.onload = () => { if (!cancelled) setPoster(variantUrl); };
      probe.onerror = () => {
        markVariantMissing(bucket, path, width);
        if (!cancelled) setPoster(fallbackUrl);
      };
      probe.src = variantUrl;
    });
    return () => {
      cancelled = true;
    };
  }, [bucket, path, fallbackUrl, width]);
  return path && !variantKnownMissing(bucket, path, width) ? poster : fallbackUrl ?? undefined;
}

/**
 * Faz o vídeo parado mostrar o primeiro frame em vez de fundo vazio:
 * alguns navegadores só pintam o frame depois de avançar um tiquinho.
 */
export function primeVideoFrame(video: HTMLVideoElement) {
  try {
    if (video.paused && video.currentTime < 0.1 && Number.isFinite(video.duration) && video.duration > 0.2) {
      video.currentTime = 0.1;
    }
  } catch {
    // Sem frame disponível: o play por cima continua indicando o vídeo.
  }
}

/**
 * Miniatura de vídeo: capa escolhida pela pessoa quando houver; senão,
 * o primeiro frame do próprio vídeo — nunca só o fundo vazio. Só busca
 * o frame quando a miniatura está perto da tela.
 */
export function VideoThumb({
  src,
  coverUrl,
  coverPath,
  className,
}: {
  src?: string | null;
  coverUrl?: string | null;
  coverPath?: string | null;
  className?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    if (nearViewport || coverUrl) return;
    const element = videoRef.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "400px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [nearViewport, coverUrl]);

  if (coverUrl) {
    return (
      <SignedImage
        bucket={coverPath ? "post-media" : undefined}
        path={coverPath}
        url={coverUrl}
        alt=""
        className={className}
        transformWidth={360}
        width={360}
        height={360}
      />
    );
  }
  if (!src) return null;
  return (
    <video
      ref={videoRef}
      className={className}
      src={nearViewport ? `${src}#t=0.1` : undefined}
      muted
      playsInline
      preload="metadata"
      aria-hidden="true"
      tabIndex={-1}
      onLoadedMetadata={(event) => primeVideoFrame(event.currentTarget)}
    />
  );
}

// Foto de pessoa abre o perfil dela em todo lugar (stories,
// feed, mensagens, comentários...). Quem monta a tela principal
// entrega o abridor aqui; sem ele (Admin, onboarding), a foto é
// só foto. O selo de música continua com o toque dele, e onde o
// toque é do story a tela pede linkToProfile={false}.
const ProfileOpenContext = createContext<((profileId: string) => void) | null>(null);

export function ProfileOpenProvider({ onOpenProfile, children }: { onOpenProfile: (profileId: string) => void; children: ReactNode }) {
  return <ProfileOpenContext.Provider value={onOpenProfile}>{children}</ProfileOpenContext.Provider>;
}

// Nome ou @ ao lado da foto abre o perfil igual à foto: clicar só
// na foto e o nome ficar morto é estranho. O toque para aqui
// (stopPropagation) pra não disparar o vizinho — conversa, story,
// notificação e submenu continuam abrindo pelo resto da linha.
export function ProfileName({
  profile,
  className,
  children,
}: {
  profile?: { id?: string | null; username?: string | null; co_participant_only?: boolean | null } | null;
  className?: string;
  children: ReactNode;
}) {
  const openProfile = useContext(ProfileOpenContext);
  const canOpenProfile = Boolean(openProfile && profile?.id && !profile.co_participant_only);
  if (!canOpenProfile) return <span className={className}>{children}</span>;
  return (
    <span
      className={`profile-name-link${className ? ` ${className}` : ""}`}
      role="button"
      tabIndex={0}
      aria-label={`Abrir perfil de @${profile?.username ?? "usuario"}`}
      title={`Ver perfil de @${profile?.username ?? "usuario"}`}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onClick={(event: ReactMouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        if (profile?.id) openProfile?.(profile.id);
      }}
      onKeyDown={(event: ReactKeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          if (profile?.id) openProfile?.(profile.id);
        }
      }}
    >
      {children}
    </span>
  );
}

export function Avatar({ profile, size, linkToProfile = true, hideWorkoutBadge = false, hideGameBadge = false }: { profile?: Profile | null; size?: number; linkToProfile?: boolean; hideWorkoutBadge?: boolean; hideGameBadge?: boolean }) {
  const openProfile = useContext(ProfileOpenContext);
  const canOpenProfile = Boolean(
    linkToProfile && openProfile && profile?.id && !profile.co_participant_only,
  );
  const initials = (profile?.display_name || profile?.username || "M")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
  // Presença de escuta: ouvindo Rádio/podcast ou assistindo ao
  // Play, o avatar ganha anel animado e selo de equalizador.
  // Tocar no selo mostra o que está tocando e deixa ouvir junto,
  // sem roubar o toque normal do avatar (perfil, story...).
  const presence = useListeningPresence(profile?.id);
  const openPresence = useOpenListeningPresence();
  // Bolinha verde: online agora de verdade. Convive com o selo
  // de ouvindo música sem um cobrir o outro.
  const onlineNow = useOnlinePresence(profile?.id);
  // Selo de treino do dia: chamazinha no canto inferior esquerdo
  // (online e música ficam do lado direito, sem empilhar). No
  // próprio story a tela pede pra esconder e não poluir o "+".
  const workoutStreak = useWorkoutBadge(hideWorkoutBadge ? null : profile?.id);
  // Selo de nível do Movah Game: canto superior esquerdo, o
  // único livre (online/música à direita, chamazinha embaixo
  // à esquerda). No próprio story a tela pede pra esconder.
  const gamePoints = useGamePoints(hideGameBadge ? null : profile?.id);
  return (
    <span
      className={`avatar-wrap${presence ? " listening" : ""}${onlineNow ? " online" : ""}${canOpenProfile ? " avatar-link" : ""}`}
      {...(canOpenProfile ? {
        role: "button" as const,
        tabIndex: 0,
        "aria-label": `Abrir perfil de @${profile?.username ?? "usuario"}`,
        title: `Ver perfil de @${profile?.username ?? "usuario"}`,
        onClick: (event: ReactMouseEvent) => {
          event.preventDefault();
          event.stopPropagation();
          if (profile?.id) openProfile?.(profile.id);
        },
        onKeyDown: (event: ReactKeyboardEvent) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            if (profile?.id) openProfile?.(profile.id);
          }
        },
      } : {})}
    >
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
      {gamePoints !== null && <GameAvatarBadge points={gamePoints} />}
      {workoutStreak !== null && (
        <span
          className="workout-badge"
          role="img"
          aria-label={workoutStreak > 1 ? `Treinou hoje, ${streakLabel(workoutStreak)}` : "Treinou hoje"}
          title={workoutStreak > 1 ? `Treinou hoje · ${streakLabel(workoutStreak)}` : "Treinou hoje"}
        >
          <Icon name="flame" size={11} />
          {workoutStreak > 1 && <span>{workoutStreak}</span>}
        </span>
      )}
      {onlineNow && (
        <span className="online-dot" role="img" aria-label="Online agora" title="Online agora" />
      )}
      {presence && (
        <span
          className="listening-badge"
          role="button"
          tabIndex={0}
          aria-label={`Ouvindo agora: ${presence.title}. Toque para ouvir junto`}
          title={`Ouvindo agora: ${presence.title}`}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            openPresence(presence, profile);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              openPresence(presence, profile);
            }
          }}
        >
          <span className="listening-eq" aria-hidden="true"><i /><i /><i /></span>
        </span>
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
  const panelRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const unlockScroll = lockScroll();
    const overlay = openOverlay(() => onCloseRef.current());
    // Foco entra no modal (primeiro campo/botão útil) e volta pra quem
    // abriu ao fechar; Esc e voltar do aparelho fecham só esta camada.
    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel || panel.contains(document.activeElement)) return;
      const target = panel.querySelector<HTMLElement>(
        "input, textarea, select, [data-autofocus]",
      ) ?? panel.querySelector<HTMLElement>("button:not([disabled])");
      target?.focus();
    }, 30);
    function onKeyDown(event: KeyboardEvent) {
      if (!isTopOverlay(overlay.id)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = [...panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.offsetParent !== null || element === document.activeElement);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      overlay.release();
      unlockScroll();
      previouslyFocused?.focus?.();
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section ref={panelRef} className={`card modal ${wide ? "" : "story-viewer"}`}>
        <div className="row">
          <h2 className="grow">{title}</h2>
          <IconButton icon="close" label="Fechar" onClick={onClose} />
        </div>
        {children}
      </section>
    </div>
  );
}

/**
 * Confirmação visual da Movah (fundo sólido, acima de qualquer tela):
 * substitui o confirm() do navegador nas exclusões e ações sem volta.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <div className="confirm-dialog">
        <p>{message}</p>
        <div className="confirm-dialog-actions">
          <button type="button" className="btn secondary" data-autofocus onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? "btn-danger" : ""}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {danger && <Icon name="trash" size={18} />}
            {busy ? "Aguarde…" : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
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
          Enviar agora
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
            d="M30.0 72.3 Q26 76 26.0 70.5 L26.0 31.8 Q26 28 29.8 28.0 L37.1 28.0 Q39 28 40.1 29.6 L46.9 38.8 Q50 43 53.1 38.8 L59.9 29.6 Q61 28 62.9 28.0 L70.2 28.0 Q74 28 74.0 31.8 L74.0 70.5 Q74 76 70.0 72.3 L61.2 64.1 Q60 63 60.0 61.3 L60.0 50.5 Q60 45 56.5 49.2 L52.9 53.5 Q50 57 47.1 53.5 L43.5 49.2 Q40 45 40.0 50.5 L40.0 61.3 Q40 63 38.8 64.1 L30.0 72.3 Z"
            fill={`url(#${grad})`}
          />
        </svg>
      </span>
      {!small && <span className="movah-loader-word">movah</span>}
    </span>
  );
}

export function Loading({ text = "Carregando", inline = false }: { text?: string; inline?: boolean }) {
  // M com o brilho na moldura e "movah" embaixo, bem no meio.
  // Nada de texto "carregando": ele fica só no aria-label, pra
  // leitor de tela. `inline` é o carregamento de uma parte da tela
  // (aula, lista, seção do Admin): fica na área dele, sem cobrir o
  // aplicativo todo. Sem `inline` é a tela de entrada/atualização.
  if (inline) {
    return (
      <section className="movah-loading-area" role="status" aria-label={text}>
        <MovahLoader />
      </section>
    );
  }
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

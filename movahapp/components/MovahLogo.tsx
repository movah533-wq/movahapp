import { useId } from "react";

/**
 * Logo oficial da Movah recriada em SVG, sem fundo:
 * quadrado arredondado em degradê roxo-magenta-laranja, círculo central
 * com play e anilhas laterais, nome "movah" branco ao lado.
 * Flutua sobre qualquer fundo do app, sem retângulo preto.
 */
export default function MovahLogo({ className = "brand-logo" }: { className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const grad = `movah-grad-${uid}`;
  return (
    <svg
      className={className}
      viewBox="0 0 290 100"
      role="img"
      aria-label="Movah"
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <linearGradient id={grad} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#7c00ff" />
          <stop offset="38%" stopColor="#c026d3" />
          <stop offset="68%" stopColor="#ec008c" />
          <stop offset="100%" stopColor="#ff6a00" />
        </linearGradient>
      </defs>
      {/* Quadrado arredondado */}
      <rect x="7" y="7" width="86" height="86" rx="24" fill="none" stroke={`url(#${grad})`} strokeWidth="7" />
      {/* Barra do halter atrás do círculo */}
      <rect x="18" y="45" width="64" height="10" rx="5" fill={`url(#${grad})`} />
      {/* Anilhas laterais */}
      <rect x="17" y="35" width="11" height="30" rx="5.5" fill={`url(#${grad})`} />
      <rect x="72" y="35" width="11" height="30" rx="5.5" fill={`url(#${grad})`} />
      {/* Círculo central */}
      <circle cx="50" cy="50" r="21" fill="none" stroke={`url(#${grad})`} strokeWidth="7" />
      {/* Play */}
      <path d="M44 39.5 L61 50 L44 60.5 Z" fill={`url(#${grad})`} stroke={`url(#${grad})`} strokeWidth="4" strokeLinejoin="round" />
      {/* Nome */}
      <text
        x="106"
        y="68"
        fill="#ffffff"
        fontSize="56"
        fontWeight="800"
        letterSpacing="-2"
        style={{ fontFamily: "inherit" }}
      >
        movah
      </text>
    </svg>
  );
}

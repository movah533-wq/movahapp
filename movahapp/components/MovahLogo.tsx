import { useId } from "react";

/**
 * Logo oficial da Movah recriada em SVG, sem fundo atrás:
 * letra M em degradê roxo-magenta-laranja dentro de quadrado
 * arredondado preto com borda em degradê e "movah" branco em
 * minúsculas ao lado (o M aparece no ícone e no nome mesmo).
 * Com `markOnly`, vai só o M — é como ela fica na barra superior
 * dentro do aplicativo, bem no centro.
 */
export default function MovahLogo({
  className = "brand-logo",
  markOnly = false,
}: {
  className?: string;
  markOnly?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const grad = `movah-grad-${uid}`;
  return (
    <svg
      className={className}
      viewBox={markOnly ? "0 0 100 100" : "0 0 274 100"}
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
      {/* Quadrado arredondado preto com borda em degradê */}
      <rect x="7" y="7" width="86" height="86" rx="24" fill="#050308" stroke={`url(#${grad})`} strokeWidth="4" />
      {/* Letra M geométrica, pernas com ponta */}
      <path
        d="M26 76 L26 28 L39 28 L50 43 L61 28 L74 28 L74 76 L60 63 L60 45 L50 57 L40 45 L40 63 Z"
        fill={`url(#${grad})`}
      />
      {/* Nome */}
      {!markOnly && (
        <text
          x="106"
          y="68"
          fill="#ffffff"
          fontSize="56"
          fontWeight="800"
          letterSpacing="-2"
          textLength="158"
          lengthAdjust="spacingAndGlyphs"
          style={{ fontFamily: "inherit" }}
        >
          movah
        </text>
      )}
    </svg>
  );
}

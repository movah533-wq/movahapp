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
      {/* Letra M com cantos arredondados (movimento), pernas com ponta suave */}
      <path
        d="M30.0 72.3 Q26 76 26.0 70.5 L26.0 31.8 Q26 28 29.8 28.0 L37.1 28.0 Q39 28 40.1 29.6 L46.9 38.8 Q50 43 53.1 38.8 L59.9 29.6 Q61 28 62.9 28.0 L70.2 28.0 Q74 28 74.0 31.8 L74.0 70.5 Q74 76 70.0 72.3 L61.2 64.1 Q60 63 60.0 61.3 L60.0 50.5 Q60 45 56.5 49.2 L52.9 53.5 Q50 57 47.1 53.5 L43.5 49.2 Q40 45 40.0 50.5 L40.0 61.3 Q40 63 38.8 64.1 L30.0 72.3 Z"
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

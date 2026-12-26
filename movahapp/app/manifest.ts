import type { MetadataRoute } from "next";

/**
 * Manifesto do app instalável (PWA). Com a Movah publicada em HTTPS, a pessoa
 * instala na tela inicial e ela abre em tela toda, sem barra do navegador,
 * como um aplicativo.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Movah — fitness, saúde e bem-estar",
    short_name: "Movah",
    description: "Rede social de fitness, saúde e bem-estar com evolução, programas de treinamento e loja fitness.",
    // O ícone instalado abre direto no aplicativo (feed), nunca na
    // página de baixar: start_url é a raiz do app, marcada como
    // origem=app pra tela inicial saber que veio do ícone mesmo se
    // o aparelho não reportar o modo tela cheia.
    id: "/",
    start_url: "/?origem=app",
    scope: "/",
    launch_handler: { client_mode: "focus-existing" },
    display: "fullscreen",
    display_override: ["fullscreen", "standalone", "minimal-ui"],
    // Sem trava de orientação: virar o celular de lado precisa girar
    // de verdade pra videoaula/Podcasts/Rádio tomarem a tela inteira.
    // Com "portrait" o app instalado nunca girava e a regra de tela
    // inteira no horizontal nunca era acionada.
    orientation: "any",
    background_color: "#050308",
    theme_color: "#050308",
    lang: "pt-BR",
    icons: [
      { src: "/movah-icon-192-v2.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/movah-icon-v2.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/movah-icon-v2.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      // Silhueta branca transparente: o sistema pinta por cima dela no
      // ícone pequeno da notificação e em ícones temáticos.
      { src: "/movah-badge.svg", sizes: "any", type: "image/svg+xml", purpose: "monochrome" },
      { src: "/movah-badge.png", sizes: "192x192", type: "image/png", purpose: "monochrome" },
    ],
  };
}

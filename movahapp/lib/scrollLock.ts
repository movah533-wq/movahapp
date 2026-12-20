// Trava de rolagem central e contada.
// Telas imersivas (story, câmera, criar, menu) travam a rolagem do fundo;
// quando a última fecha, a rolagem volta sempre. Antes cada tela guardava o
// valor anterior e restaurava — com telas aninhadas/re-render, o valor
// guardado era "hidden" e o feed ficava travado depois de fechar.
let lockCount = 0;
let previousBodyOverflow = "";
let previousHtmlOverflow = "";

export function lockScroll(): () => void {
  if (typeof document === "undefined") return () => undefined;
  if (lockCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
  }
  lockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    }
  };
}

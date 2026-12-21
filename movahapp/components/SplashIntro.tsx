/**
 * Abertura da Movah: o M sozinho, grande no centro, afasta pra trás
 * (encolhe e sobe um pouco) e "movah" aparece escrito embaixo dele,
 * separado, formando a composição final no meio da tela — que fica
 * parada um tempo bom pra ler antes de sair, com um som curto de
 * revelação gerado em código (sem arquivo externo). No total são
 * cerca de 3,3 segundos; tocar na tela pula.
 *
 * A marcação já nasce no HTML e a animação é CSS puro, então ela roda
 * desde o primeiro instante, com o aplicativo carregando atrás — não
 * atrasa nada. O scriptzinho logo depois dela decide na hora se mostra
 * (só na página inicial, uma vez por abertura/sessão), tenta tocar o
 * som (se o aparelho bloquear som automático, toca no primeiro toque),
 * deixa pular tocando na tela e remove a camada no fim.
 */
export default function SplashIntro() {
  return (
    <>
      <div className="splash-intro" id="movah-splash" aria-hidden="true">
        <svg className="splash-logo" viewBox="0 0 320 300" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="splash-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#7c00ff" />
              <stop offset="38%" stopColor="#c026d3" />
              <stop offset="68%" stopColor="#ec008c" />
              <stop offset="100%" stopColor="#ff6a00" />
            </linearGradient>
            <radialGradient id="splash-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ec008c" stopOpacity="0.55" />
              <stop offset="60%" stopColor="#7c00ff" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#7c00ff" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* M da logo oficial: quadrado preto arredondado, borda e letra em degradê */}
          <g className="splash-mark">
            <g transform="translate(105 42) scale(1.1)">
              <circle cx="50" cy="50" r="66" fill="url(#splash-glow)" />
              <rect x="7" y="7" width="86" height="86" rx="24" fill="#050308" stroke="url(#splash-grad)" strokeWidth="4" />
              <path
                d="M26 76 L26 28 L39 28 L50 43 L61 28 L74 28 L74 76 L60 63 L60 45 L50 57 L40 45 L40 63 Z"
                fill="url(#splash-grad)"
              />
            </g>
          </g>
          {/* Nome embaixo do M, separado */}
          <g className="splash-word">
            <text
              x="160"
              y="228"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="62"
              fontWeight="800"
              letterSpacing="-2"
              textLength="196"
              lengthAdjust="spacingAndGlyphs"
              style={{ fontFamily: "inherit" }}
            >
              movah
            </text>
          </g>
        </svg>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `
(function () {
  var splash = document.getElementById("movah-splash");
  if (!splash) return;
  var seen = false;
  try { seen = window.sessionStorage.getItem("movah-splash-seen") === "1"; } catch (e) {}
  if (window.location.pathname !== "/" || seen) { splash.remove(); return; }
  try { window.sessionStorage.setItem("movah-splash-seen", "1"); } catch (e) {}

  var soundsOff = false;
  try { soundsOff = window.localStorage.getItem("movah-notification-sounds") === "off"; } catch (e) {}
  var played = false;
  function revealSound() {
    if (played || soundsOff) return;
    played = true;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var start = ctx.currentTime + 0.02;
      var master = ctx.createGain();
      master.gain.value = 0.9;
      var compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 18;
      compressor.ratio.value = 8;
      master.connect(compressor).connect(ctx.destination);
      // Subida suave de descoberta, acompanhando as letras chegando.
      var sweep = ctx.createOscillator();
      var sweepGain = ctx.createGain();
      sweep.type = "sine";
      sweep.frequency.setValueAtTime(392, start);
      sweep.frequency.exponentialRampToValueAtTime(1567.98, start + 1.15);
      sweepGain.gain.setValueAtTime(0, start);
      sweepGain.gain.linearRampToValueAtTime(0.1, start + 0.4);
      sweepGain.gain.exponentialRampToValueAtTime(0.001, start + 1.3);
      sweep.connect(sweepGain).connect(master);
      sweep.start(start);
      sweep.stop(start + 1.4);
      // Brilho em cascata quando a logo se forma no meio.
      var notes = [[523.25, 1.05], [659.25, 1.25], [783.99, 1.45], [1046.5, 1.7]];
      notes.forEach(function (note, index) {
        var at = start + note[1];
        var duration = index === notes.length - 1 ? 0.65 : 0.34;
        [["sine", 0.5, note[0]], ["triangle", 0.26, note[0]], ["sine", 0.12, note[0] * 2]].forEach(function (part) {
          var osc = ctx.createOscillator();
          var gain = ctx.createGain();
          osc.type = part[0];
          osc.frequency.value = part[2];
          gain.gain.setValueAtTime(0, at);
          gain.gain.linearRampToValueAtTime(part[1], at + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
          osc.connect(gain).connect(master);
          osc.start(at);
          osc.stop(at + duration + 0.05);
        });
      });
      window.setTimeout(function () { ctx.close().catch(function () {}); }, 3400);
    } catch (e) {}
  }

  // Tenta tocar já na abertura (no app instalado costuma liberar).
  // Se o aparelho bloquear som sem toque, toca no primeiro toque.
  var probe = null;
  try {
    var ProbeCtx = window.AudioContext || window.webkitAudioContext;
    if (ProbeCtx && !soundsOff) {
      probe = new ProbeCtx();
      if (probe.state === "running") {
        probe.close().catch(function () {});
        revealSound();
      } else {
        probe.resume().then(function () {
          if (probe.state === "running") {
            probe.close().catch(function () {});
            revealSound();
          }
        }).catch(function () {});
      }
    }
  } catch (e) {}
  function firstTouch() {
    if (probe) { probe.close().catch(function () {}); probe = null; }
    revealSound();
  }
  window.addEventListener("pointerdown", firstTouch, { once: true });
  window.addEventListener("keydown", firstTouch, { once: true });

  // Toque na tela pula a animação; sem toque, ela sai sozinha no fim.
  var gone = false;
  function dismiss() {
    if (gone) return;
    gone = true;
    splash.classList.add("splash-intro-done");
    window.setTimeout(function () { splash.remove(); }, 320);
  }
  splash.addEventListener("pointerdown", dismiss);
  window.setTimeout(dismiss, 3350);
})();
`,
        }}
      />
    </>
  );
}

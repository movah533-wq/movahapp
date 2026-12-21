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
 *
 * Atualizar a tela (puxar pra atualizar / recarregar) NÃO repete a
 * abertura: nesse caso aparece só a animação de carregamento — o M
 * com o brilho correndo na moldura — por cerca de 2 segundos, mesmo
 * que a atualização seja rápida, antes de mostrar o conteúdo.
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
      {/* Carregamento de atualização: só o M, brilho correndo na
          moldura. Nasce escondido; o script mostra só quando a
          página foi recarregada (puxar pra atualizar). */}
      <div className="refresh-loading" id="movah-refresh-loading" role="status" aria-label="Atualizando" hidden>
        <span className="movah-loader" aria-hidden="true">
          <span className="movah-loader-mark">
            <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
              <defs>
                <linearGradient id="refresh-loader-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#7c00ff" />
                  <stop offset="38%" stopColor="#c026d3" />
                  <stop offset="68%" stopColor="#ec008c" />
                  <stop offset="100%" stopColor="#ff6a00" />
                </linearGradient>
              </defs>
              <rect x="7" y="7" width="86" height="86" rx="24" fill="#050308" stroke="url(#refresh-loader-grad)" strokeWidth="4" opacity="0.35" />
              <rect
                className="movah-loader-runner"
                x="7"
                y="7"
                width="86"
                height="86"
                rx="24"
                fill="none"
                stroke="url(#refresh-loader-grad)"
                strokeWidth="6"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray="30 70"
              />
              <path
                d="M26 76 L26 28 L39 28 L50 43 L61 28 L74 28 L74 76 L60 63 L60 45 L50 57 L40 45 L40 63 Z"
                fill="url(#refresh-loader-grad)"
              />
            </svg>
          </span>
        </span>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `
(function () {
  var splash = document.getElementById("movah-splash");
  var refresh = document.getElementById("movah-refresh-loading");
  if (!splash) { if (refresh) refresh.remove(); return; }
  // Como a página chegou: abrir o app é uma coisa, atualizar
  // (puxar pra atualizar / recarregar) é outra. Atualizar nunca
  // repete a abertura — mostra só o carregamento da moldura.
  var navType = "";
  try {
    var entries = window.performance.getEntriesByType("navigation");
    if (entries && entries[0]) navType = entries[0].type || "";
  } catch (e) {}
  if (!navType && window.performance && window.performance.navigation) {
    navType = window.performance.navigation.type === 1 ? "reload"
      : window.performance.navigation.type === 2 ? "back_forward" : "navigate";
  }
  // Marca persistente de "o app estava vivo": enquanto a Movah está
  // aberta e visível, ela anota o horário a cada poucos segundos. No PWA instalado, puxar pra atualizar pode
  // reiniciar a tela e perder a marca de sessão, parecendo abertura
  // nova — mas o horário anotado continua lá. Se o app estava vivo
  // segundos atrás, isto é atualização, não abertura. A abertura de
  // verdade só volta depois de o app ficar fechado um tempo.
  var aliveAt = 0;
  try { aliveAt = Number(window.localStorage.getItem("movah-alive-at")) || 0; } catch (e) {}
  var aliveAge = aliveAt ? Date.now() - aliveAt : Infinity;
  function beat() {
    if (document.visibilityState === "hidden" && beat.skipHidden) return;
    try { window.localStorage.setItem("movah-alive-at", String(Date.now())); } catch (e) {}
  }
  beat.skipHidden = true;
  beat();
  window.setInterval(beat, 4000);
  // Som curto de "acabou de fechar": descida suave, par do som de
  // abertura, quando o app sai de cena (fecha, troca de app, bloqueia
  // a tela). Não toca ao atualizar a tela, porque aí a tela continua
  // visível. Limite honesto: se a pessoa matar o app de verdade, o
  // aparelho pode cortar o som — só o teste no celular confirma.
  var closeSoundsOff = false;
  try { closeSoundsOff = window.localStorage.getItem("movah-notification-sounds") === "off"; } catch (e) {}
  var closeCtx = null;
  function armCloseSound() {
    if (closeCtx || closeSoundsOff) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) { closeCtx = new Ctx(); if (closeCtx.state === "suspended") closeCtx.resume().catch(function () {}); }
    } catch (e) {}
  }
  window.addEventListener("pointerdown", armCloseSound);
  var closePlayed = false;
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") { closePlayed = false; return; }
    if (closePlayed || closeSoundsOff) return;
    closePlayed = true;
    try {
      armCloseSound();
      if (!closeCtx) return;
      if (closeCtx.state === "suspended") closeCtx.resume().catch(function () {});
      var start = closeCtx.currentTime + 0.01;
      var master = closeCtx.createGain();
      master.gain.value = 0.55;
      master.connect(closeCtx.destination);
      // Descida suave: espelho da subida da abertura, mais curta.
      [[783.99, 0], [659.25, 0.13], [523.25, 0.26], [392, 0.4]].forEach(function (note, index) {
        var at = start + note[1];
        var duration = index === 3 ? 0.45 : 0.26;
        [["sine", 0.42], ["triangle", 0.2]].forEach(function (part) {
          var osc = closeCtx.createOscillator();
          var gain = closeCtx.createGain();
          osc.type = part[0];
          osc.frequency.value = note[0];
          gain.gain.setValueAtTime(0, at);
          gain.gain.linearRampToValueAtTime(part[1], at + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
          osc.connect(gain).connect(master);
          osc.start(at);
          osc.stop(at + duration + 0.05);
        });
      });
    } catch (e) {}
  });
  var sessionSeen = false;
  try { sessionSeen = window.sessionStorage.getItem("movah-splash-seen") === "1"; } catch (e) {}
  var wasJustAlive = aliveAge < 45000;
  var isRefresh = navType === "reload" ||
    (window.location.pathname === "/" && wasJustAlive && !sessionSeen && navType !== "back_forward");
  if (isRefresh) {
    splash.remove();
    try { window.sessionStorage.setItem("movah-splash-seen", "1"); } catch (e) {}
    if (!refresh) return;
    refresh.removeAttribute("hidden");
    var startedAt = Date.now();
    var pageLoaded = document.readyState === "complete";
    window.addEventListener("load", function () { pageLoaded = true; });
    // Fica visível por cerca de 2 segundos mesmo se atualizar
    // rápido; se a página demorar, espera ela terminar (com teto
    // pra nunca prender a pessoa na animação).
    var check = window.setInterval(function () {
      var elapsed = Date.now() - startedAt;
      if ((elapsed >= 2000 && pageLoaded) || elapsed >= 6000) {
        window.clearInterval(check);
        refresh.classList.add("refresh-loading-done");
        window.setTimeout(function () { refresh.remove(); }, 320);
      }
    }, 100);
    return;
  }
  if (refresh) refresh.remove();
  if (window.location.pathname !== "/" || sessionSeen || wasJustAlive || navType === "back_forward") { splash.remove(); return; }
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

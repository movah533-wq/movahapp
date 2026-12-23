import { deflateSync } from "node:zlib";

/**
 * Ícones da Movah gerados por código: letra M em degradê
 * roxo-magenta-laranja dentro de quadrado arredondado preto com
 * borda em degradê (mesma geometria de components/MovahLogo.tsx,
 * viewBox 0 0 100 100). Gerar por rota evita depender de arquivo
 * binário novo no repositório.
 *
 * - "color": ícone do aplicativo/PWA, favicon e aviso de notificação.
 * - "badge": silhueta branca sobre transparente; o Android usa só o
 *   canal alfa no ícone pequeno da barra de status.
 */

type Pt = { x: number; y: number };
type Rgb = [number, number, number];

/* M com cantos arredondados: mesma curva do SVG da logo, amostrada. */
const M_POINTS: Pt[] = [
  { x: 30.0, y: 72.3 }, { x: 28.3, y: 73.6 }, { x: 27.0, y: 73.7 }, { x: 26.3, y: 72.7 },
  { x: 26.0, y: 70.5 }, { x: 26.0, y: 31.8 }, { x: 26.2, y: 30.1 }, { x: 26.9, y: 28.9 },
  { x: 28.1, y: 28.2 }, { x: 29.8, y: 28.0 }, { x: 37.1, y: 28.0 }, { x: 38.0, y: 28.1 },
  { x: 38.8, y: 28.4 }, { x: 39.5, y: 28.9 }, { x: 40.1, y: 29.6 }, { x: 46.9, y: 38.8 },
  { x: 48.5, y: 40.4 }, { x: 50.0, y: 40.9 }, { x: 51.5, y: 40.4 }, { x: 53.1, y: 38.8 },
  { x: 59.9, y: 29.6 }, { x: 60.5, y: 28.9 }, { x: 61.2, y: 28.4 }, { x: 62.0, y: 28.1 },
  { x: 62.9, y: 28.0 }, { x: 70.2, y: 28.0 }, { x: 71.9, y: 28.2 }, { x: 73.0, y: 28.9 },
  { x: 73.8, y: 30.1 }, { x: 74.0, y: 31.8 }, { x: 74.0, y: 70.5 }, { x: 73.7, y: 72.7 },
  { x: 73.0, y: 73.7 }, { x: 71.7, y: 73.6 }, { x: 70.0, y: 72.3 }, { x: 61.2, y: 64.1 },
  { x: 60.7, y: 63.5 }, { x: 60.3, y: 62.9 }, { x: 60.1, y: 62.1 }, { x: 60.0, y: 61.3 },
  { x: 60.0, y: 50.5 }, { x: 59.8, y: 48.4 }, { x: 59.1, y: 47.4 }, { x: 58.0, y: 47.7 },
  { x: 56.5, y: 49.2 }, { x: 52.9, y: 53.5 }, { x: 51.5, y: 54.8 }, { x: 50.0, y: 55.2 },
  { x: 48.5, y: 54.8 }, { x: 47.1, y: 53.5 }, { x: 43.5, y: 49.2 }, { x: 42.0, y: 47.7 },
  { x: 40.9, y: 47.4 }, { x: 40.2, y: 48.4 }, { x: 40.0, y: 50.5 }, { x: 40.0, y: 61.3 },
  { x: 39.9, y: 62.1 }, { x: 39.7, y: 62.9 }, { x: 39.3, y: 63.5 }, { x: 38.8, y: 64.1 },
];

function inRoundedRect(p: Pt, x: number, y: number, w: number, h: number, r: number): boolean {
  const cx = Math.max(x + r, Math.min(p.x, x + w - r));
  const cy = Math.max(y + r, Math.min(p.y, y + h - r));
  const dx = p.x - cx;
  const dy = p.y - cy;
  return dx * dx + dy * dy <= r * r && p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
}

function inPolygon(p: Pt, points: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/* Borda do quadrado: traço centrado no retângulo 7,7 86x86 rx24. */
function inBorder(p: Pt, halfWidth: number): boolean {
  return (
    inRoundedRect(p, 7 - halfWidth, 7 - halfWidth, 86 + halfWidth * 2, 86 + halfWidth * 2, 24 + halfWidth) &&
    !inRoundedRect(p, 7 + halfWidth, 7 + halfWidth, 86 - halfWidth * 2, 86 - halfWidth * 2, 24 - halfWidth)
  );
}

const GRADIENT_STOPS: Array<[number, Rgb]> = [
  [0, [0x7c, 0x00, 0xff]],
  [0.38, [0xc0, 0x26, 0xd3]],
  [0.68, [0xec, 0x00, 0x8c]],
  [1, [0xff, 0x6a, 0x00]],
];

function gradientAt(p: Pt): Rgb {
  const t = Math.max(0, Math.min(1, (p.x + p.y) / 200));
  for (let i = 1; i < GRADIENT_STOPS.length; i++) {
    const [t1, c1] = GRADIENT_STOPS[i];
    if (t <= t1) {
      const [t0, c0] = GRADIENT_STOPS[i - 1];
      const f = (t - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return GRADIENT_STOPS[GRADIENT_STOPS.length - 1][1];
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const SS = 4; // supersampling por eixo, para bordas suaves

function renderPng(size: number, variant: "color" | "badge"): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  let offset = 0;
  for (let y = 0; y < size; y++) {
    raw[offset++] = 0; // filtro None
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const p = {
            x: ((x + (sx + 0.5) / SS) / size) * 100,
            y: ((y + (sy + 0.5) / SS) / size) * 100,
          };
          if (variant === "badge") {
            // Silhueta: borda um pouco mais grossa pra ler no tamanho
            // mínimo da barra de status, M branco, resto transparente.
            if (inBorder(p, 3.5) || inPolygon(p, M_POINTS)) {
              r += 255;
              g += 255;
              b += 255;
              a += 255;
            }
          } else if (inBorder(p, 2) || inPolygon(p, M_POINTS)) {
            const [gr, gg, gb] = gradientAt(p);
            r += gr;
            g += gg;
            b += gb;
            a += 255;
          } else {
            // Fundo preto da identidade, opaco (ícone de app).
            r += 0x05;
            g += 0x03;
            b += 0x08;
            a += 255;
          }
        }
      }
      const samples = SS * SS;
      raw[offset++] = Math.round(r / samples);
      raw[offset++] = Math.round(g / samples);
      raw[offset++] = Math.round(b / samples);
      raw[offset++] = Math.round(a / samples);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bits por canal
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const cache = new Map<string, Buffer>();

export function movahIconResponse(size: number, variant: "color" | "badge"): Response {
  const key = `${variant}-${size}`;
  let png = cache.get(key);
  if (!png) {
    png = renderPng(size, variant);
    cache.set(key, png);
  }
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.length),
      "Cache-Control": "public, max-age=604800, immutable",
    },
  });
}

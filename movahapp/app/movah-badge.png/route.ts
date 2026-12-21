import { deflateSync } from "node:zlib";

/* Badge monocromático da Movah gerado por código.
   O Android usa só a silhueta (canal alfa) no ícone pequeno da barra
   de status, então o desenho é branco sobre transparente, sem fundo.
   Gerar por rota evita depender de arquivo binário no repositório:
   /movah-badge.png sempre existe em qualquer publicação. */

const SIZE = 192;
const SS = 4; // supersampling por eixo, para bordas suaves

type Pt = { x: number; y: number };

function inRoundedRect(p: Pt, x: number, y: number, w: number, h: number, r: number): boolean {
  const cx = Math.max(x + r, Math.min(p.x, x + w - r));
  const cy = Math.max(y + r, Math.min(p.y, y + h - r));
  const dx = p.x - cx;
  const dy = p.y - cy;
  return dx * dx + dy * dy <= r * r && p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy)));
  const dx = p.x - (a.x + t * vx);
  const dy = p.y - (a.y + t * vy);
  return Math.hypot(dx, dy);
}

function inTriangle(p: Pt, a: Pt, b: Pt, c: Pt): boolean {
  const sign = (p1: Pt, p2: Pt, p3: Pt) => (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const d1 = sign(p, a, b);
  const d2 = sign(p, b, c);
  const d3 = sign(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/* Mesma geometria de public/movah-badge.svg (viewBox 0 0 100 100). */
function covered(p: Pt): boolean {
  // Moldura arredondada: traço de 9 centrado no retângulo 8,8 84x84 rx24
  if (
    inRoundedRect(p, 3.5, 3.5, 93, 93, 28.5) &&
    !inRoundedRect(p, 12.5, 12.5, 75, 75, 19.5)
  ) {
    return true;
  }
  // Barras laterais do halter
  if (inRoundedRect(p, 18, 45, 13, 10, 5)) return true;
  if (inRoundedRect(p, 69, 45, 13, 10, 5)) return true;
  if (inRoundedRect(p, 16, 34, 11, 32, 5.5)) return true;
  if (inRoundedRect(p, 73, 34, 11, 32, 5.5)) return true;
  // Anel central: círculo r21 com traço de 8
  const d = Math.hypot(p.x - 50, p.y - 50);
  if (Math.abs(d - 21) <= 4) return true;
  // Play: triângulo preenchido com traço de 4 e cantos arredondados
  const a = { x: 44, y: 39.5 };
  const b = { x: 61, y: 50 };
  const c = { x: 44, y: 60.5 };
  if (inTriangle(p, a, b, c)) return true;
  if (distToSegment(p, a, b) <= 2 || distToSegment(p, b, c) <= 2 || distToSegment(p, c, a) <= 2) {
    return true;
  }
  return false;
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

function renderPng(): Buffer {
  const raw = Buffer.alloc(SIZE * (1 + SIZE * 4));
  let offset = 0;
  for (let y = 0; y < SIZE; y++) {
    raw[offset++] = 0; // filtro None
    for (let x = 0; x < SIZE; x++) {
      let hits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const p = {
            x: ((x + (sx + 0.5) / SS) / SIZE) * 100,
            y: ((y + (sy + 0.5) / SS) / SIZE) * 100,
          };
          if (covered(p)) hits++;
        }
      }
      const alpha = Math.round((hits / (SS * SS)) * 255);
      raw[offset++] = 255;
      raw[offset++] = 255;
      raw[offset++] = 255;
      raw[offset++] = alpha;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bits por canal
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

let cached: Buffer | null = null;

export function GET(): Response {
  cached ??= renderPng();
  return new Response(new Uint8Array(cached), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(cached.length),
      "Cache-Control": "public, max-age=604800, immutable",
    },
  });
}

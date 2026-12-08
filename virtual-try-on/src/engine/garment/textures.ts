import * as THREE from 'three';
import type { GarmentSpec } from './spec';

/**
 * Texturas de tela generadas por código (sin imágenes externas).
 *
 * UV del cuerpo: u rodea el torso (0 = centro de la espalda, 0.5 = centro del
 * pecho), v baja del cuello (0) al bajo (1). El contorno mide ~3 anchos de
 * hombro y el alto ~1.75, así que dibujamos con una corrección de aspecto para
 * que los estampados no salgan estirados.
 */
const SIZE = 1024;
const BODY_ASPECT = 1.75 / 3.0; // escala X para formas isotrópicas en el cuerpo
const SLEEVE_ASPECT = 1.0;

export interface GarmentTextures {
  bodyMap: THREE.Texture;
  bodyBump: THREE.Texture;
  sleeveMap: THREE.Texture;
  sleeveBump: THREE.Texture;
}

type Ctx = CanvasRenderingContext2D;

function makeCanvas(): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  return [c, c.getContext('2d')!];
}

/** Generador pseudoaleatorio determinista: misma prenda, misma textura. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shade(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  if (amount >= 0) c.lerp(new THREE.Color('#ffffff'), amount);
  else c.lerp(new THREE.Color('#000000'), -amount);
  return `#${c.getHexString()}`;
}

function speckle(ctx: Ctx, count: number, color: string, alpha: number, size: number, rand: () => number) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) ctx.fillRect(rand() * SIZE, rand() * SIZE, size, size);
  ctx.restore();
}

function hLines(ctx: Ctx, spacing: number, color: string, alpha: number, width = 1) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  for (let y = 0; y < SIZE; y += spacing) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(SIZE, y + 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

function vLines(ctx: Ctx, spacing: number, color: string, alpha: number, width = 1) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  for (let x = 0; x < SIZE; x += spacing) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, SIZE);
    ctx.stroke();
  }
  ctx.restore();
}

/** Patrón base de la tela (color o relieve según `bump`). */
function paintFabric(ctx: Ctx, spec: GarmentSpec, aspect: number, bump: boolean, seed: number) {
  const f = spec.fabric;
  const rand = rng(seed);
  const base = bump ? '#808080' : f.color;
  const accent = bump ? '#a0a0a0' : (f.accent ?? shade(f.color, 0.6));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, SIZE, SIZE);

  switch (f.pattern) {
    case 'jersey':
      hLines(ctx, 4, bump ? '#606060' : shade(f.color, -0.12), bump ? 0.6 : 0.25);
      speckle(ctx, 9000, bump ? '#ffffff' : shade(f.color, 0.15), 0.15, 2, rand);
      break;
    case 'fleece':
      speckle(ctx, 20000, bump ? '#a8a8a8' : shade(f.color, 0.1), 0.25, 3, rand);
      speckle(ctx, 20000, bump ? '#585858' : shade(f.color, -0.1), 0.25, 3, rand);
      break;
    case 'rib':
      vLines(ctx, Math.round(10 * aspect) + 2, bump ? '#303030' : shade(f.color, -0.25), 0.7, 3);
      speckle(ctx, 6000, bump ? '#ffffff' : shade(f.color, 0.12), 0.12, 2, rand);
      break;
    case 'knit': {
      // Punto de jersey grueso: columnas de "V".
      const cw = Math.round(22 * aspect) + 6;
      const ch = 16;
      ctx.save();
      ctx.lineWidth = 3;
      for (let x = 0; x < SIZE + cw; x += cw) {
        for (let y = 0; y < SIZE + ch; y += ch) {
          ctx.strokeStyle = bump ? '#c0c0c0' : shade(f.color, 0.18);
          ctx.globalAlpha = 0.7;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + cw / 2, y + ch);
          ctx.lineTo(x + cw, y);
          ctx.stroke();
          ctx.strokeStyle = bump ? '#404040' : shade(f.color, -0.25);
          ctx.globalAlpha = 0.5;
          ctx.beginPath();
          ctx.moveTo(x, y + 3);
          ctx.lineTo(x + cw / 2, y + ch + 3);
          ctx.lineTo(x + cw, y + 3);
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }
    case 'stripes': {
      // Rayas marineras: en el cuerpo y en las mangas rodean el contorno.
      const period = 46;
      if (!bump) {
        ctx.fillStyle = accent;
        for (let y = 0; y < SIZE; y += period) ctx.fillRect(0, y + period * 0.55, SIZE, period * 0.45);
      }
      hLines(ctx, 4, bump ? '#606060' : '#000000', bump ? 0.6 : 0.06);
      speckle(ctx, 8000, '#ffffff', bump ? 0.15 : 0.06, 2, rand);
      break;
    }
    case 'plaid': {
      // Cuadros de franela: bandas anchas cruzadas + líneas finas.
      const period = 180;
      if (!bump) {
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = accent;
        for (let x = 0; x < SIZE; x += period * aspect) ctx.fillRect(x, 0, period * aspect * 0.42, SIZE);
        for (let y = 0; y < SIZE; y += period) ctx.fillRect(0, y, SIZE, period * 0.42);
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = '#111111';
        for (let x = 0; x < SIZE; x += period * aspect) ctx.fillRect(x + period * aspect * 0.18, 0, period * aspect * 0.06, SIZE);
        for (let y = 0; y < SIZE; y += period) ctx.fillRect(0, y + period * 0.18, SIZE, period * 0.06);
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = '#f2e6c8';
        for (let x = 0; x < SIZE; x += period * aspect) ctx.fillRect(x + period * aspect * 0.7, 0, 2, SIZE);
        for (let y = 0; y < SIZE; y += period) ctx.fillRect(0, y + period * 0.7, SIZE, 2);
        ctx.restore();
      }
      speckle(ctx, 25000, bump ? '#b0b0b0' : '#ffffff', bump ? 0.3 : 0.07, 2, rand);
      break;
    }
    case 'denim': {
      // Sarga diagonal con hilos blancos y desgaste.
      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = bump ? '#b0b0b0' : shade(f.color, 0.22);
      ctx.globalAlpha = bump ? 0.8 : 0.35;
      for (let k = -SIZE; k < SIZE * 2; k += 6) {
        ctx.beginPath();
        ctx.moveTo(k, 0);
        ctx.lineTo(k - SIZE * 0.6, SIZE);
        ctx.stroke();
      }
      ctx.restore();
      speckle(ctx, 30000, '#ffffff', bump ? 0.15 : 0.1, 2, rand);
      if (!bump) {
        const g = ctx.createRadialGradient(SIZE / 2, SIZE * 0.45, 40, SIZE / 2, SIZE * 0.45, SIZE * 0.5);
        g.addColorStop(0, 'rgba(255,255,255,0.16)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, SIZE, SIZE);
      }
      break;
    }
  }
}

function stitchLine(ctx: Ctx, pts: [number, number][], color: string, bump: boolean) {
  ctx.save();
  ctx.strokeStyle = bump ? '#303030' : color;
  ctx.lineWidth = bump ? 4 : 2.5;
  ctx.setLineDash([9, 6]);
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.restore();
}

function band(ctx: Ctx, y0: number, y1: number, spec: GarmentSpec, bump: boolean, ribSpacing: number) {
  ctx.save();
  ctx.fillStyle = bump ? '#7a7a7a' : shade(spec.fabric.color, -0.06);
  ctx.fillRect(0, y0, SIZE, y1 - y0);
  ctx.strokeStyle = bump ? '#2a2a2a' : shade(spec.fabric.color, -0.3);
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 3;
  for (let x = 0; x < SIZE; x += ribSpacing) {
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = bump ? '#202020' : 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, y0 < 1 ? y1 - 3 : y0, SIZE, 3);
  ctx.restore();
}

function paintPrint(ctx: Ctx, kind: 'wave' | 'logo', spec: GarmentSpec, bump: boolean) {
  const cx = SIZE * 0.5;
  const cy = SIZE * 0.33;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(BODY_ASPECT, 1);
  const light = new THREE.Color(spec.fabric.color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.6;
  const ink = bump ? '#9a9a9a' : (spec.fabric.accent ?? (light ? '#1f2c4a' : '#f4f1ea'));
  if (kind === 'wave') {
    // Sol y olas: gráfico simétrico (se lee igual en modo espejo).
    ctx.fillStyle = bump ? '#a0a0a0' : '#f29a3c';
    ctx.beginPath();
    ctx.arc(0, -10, 105, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    for (let r = 0; r < 4; r++) {
      ctx.beginPath();
      for (let x = -150; x <= 150; x += 6) {
        const y = 18 + r * 34 + Math.sin((x / 150) * Math.PI * 2) * 9;
        if (x === -150) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else {
    // Emblema pequeño a la altura del corazón (lado izquierdo de la persona).
    ctx.translate(150, -40);
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bump ? '#808080' : spec.fabric.color;
    ctx.beginPath();
    ctx.moveTo(-20, 14);
    ctx.lineTo(0, -18);
    ctx.lineTo(20, 14);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function paintBody(ctx: Ctx, spec: GarmentSpec, bump: boolean) {
  paintFabric(ctx, spec, BODY_ASPECT, bump, 7);
  const thread = spec.fabric.pattern === 'denim' ? '#d9a441' : shade(spec.fabric.color, -0.3);

  // Costuras laterales.
  for (const u of [0.25, 0.75]) stitchLine(ctx, [[u * SIZE, 0], [u * SIZE, SIZE]], thread, bump);
  // Cuello y bajo.
  if (spec.neckline === 'crew' || spec.neckline === 'v' || spec.neckline === 'scoop') {
    band(ctx, 0, 26, spec, bump, 8);
  }
  if (spec.ribbedBands) band(ctx, SIZE - 70, SIZE, spec, bump, 9);
  else stitchLine(ctx, [[0, SIZE - 22], [SIZE, SIZE - 22]], thread, bump);

  if (spec.placket) {
    ctx.save();
    ctx.fillStyle = bump ? 'rgba(160,160,160,0.6)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(SIZE * 0.5 - 16, 0, 32, SIZE);
    ctx.restore();
    stitchLine(ctx, [[SIZE * 0.5 - 16, 0], [SIZE * 0.5 - 16, SIZE]], thread, bump);
    stitchLine(ctx, [[SIZE * 0.5 + 16, 0], [SIZE * 0.5 + 16, SIZE]], thread, bump);
    for (let y = 90; y < SIZE - 40; y += 125) {
      ctx.save();
      ctx.fillStyle = bump ? '#d0d0d0' : spec.fabric.pattern === 'denim' ? '#b8bcc2' : '#efe9dc';
      ctx.beginPath();
      ctx.ellipse(SIZE * 0.5, y, 9, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  if (spec.fabric.pattern === 'denim') {
    // Bolsillos de pecho con solapa y canesú.
    for (const side of [-1, 1]) {
      const x = SIZE * 0.5 + side * 115;
      ctx.save();
      ctx.fillStyle = bump ? '#909090' : shade(spec.fabric.color, 0.05);
      ctx.fillRect(x - 40, 300, 80, 110);
      ctx.restore();
      stitchLine(ctx, [[x - 40, 300], [x - 40, 410], [x, 430], [x + 40, 410], [x + 40, 300], [x - 40, 300]], thread, bump);
      stitchLine(ctx, [[x - 44, 290], [x + 44, 290]], thread, bump);
    }
    stitchLine(ctx, [[0, 250], [SIZE, 250]], thread, bump);
  }
  if (spec.hood) {
    // Bolsillo canguro.
    const y0 = SIZE * 0.62;
    stitchLine(ctx, [[SIZE * 0.36, SIZE * 0.9], [SIZE * 0.39, y0], [SIZE * 0.61, y0], [SIZE * 0.64, SIZE * 0.9]], thread, bump);
    ctx.save();
    ctx.fillStyle = bump ? '#5a5a5a' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(SIZE * 0.35, SIZE * 0.9 - 4, SIZE * 0.3, 6);
    ctx.restore();
  }
  if (spec.fabric.print) paintPrint(ctx, spec.fabric.print, spec, bump);
}

function paintSleeve(ctx: Ctx, spec: GarmentSpec, bump: boolean) {
  paintFabric(ctx, spec, SLEEVE_ASPECT, bump, 13);
  const thread = spec.fabric.pattern === 'denim' ? '#d9a441' : shade(spec.fabric.color, -0.3);
  stitchLine(ctx, [[SIZE * 0.5, 0], [SIZE * 0.5, SIZE]], thread, bump);
  if (spec.ribbedBands || spec.sleeve > 0.85) {
    if (spec.ribbedBands) band(ctx, SIZE - 90, SIZE, spec, bump, 10);
    else {
      ctx.save();
      ctx.fillStyle = bump ? '#909090' : shade(spec.fabric.color, 0.03);
      ctx.fillRect(0, SIZE - 70, SIZE, 70);
      ctx.restore();
      stitchLine(ctx, [[0, SIZE - 70], [SIZE, SIZE - 70]], thread, bump);
    }
  } else {
    stitchLine(ctx, [[0, SIZE - 40], [SIZE, SIZE - 40]], thread, bump);
  }
}

function toTexture(canvas: HTMLCanvasElement, color: boolean): THREE.Texture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const cache = new Map<string, GarmentTextures>();

export function getGarmentTextures(spec: GarmentSpec): GarmentTextures {
  const key = JSON.stringify(spec);
  const hit = cache.get(key);
  if (hit) return hit;
  const make = (painter: (ctx: Ctx, s: GarmentSpec, bump: boolean) => void, bump: boolean) => {
    const [c, ctx] = makeCanvas();
    painter(ctx, spec, bump);
    return toTexture(c, !bump);
  };
  const textures: GarmentTextures = {
    bodyMap: make(paintBody, false),
    bodyBump: make(paintBody, true),
    sleeveMap: make(paintSleeve, false),
    sleeveBump: make(paintSleeve, true),
  };
  cache.set(key, textures);
  return textures;
}

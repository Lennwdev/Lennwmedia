import * as THREE from 'three';
import { SILHOUETTE_LEVELS, type BodyFrame } from '../body';

export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Fracción de σ que ocupa el canesú (del cuello a la línea de hombros). */
export const YOKE_SIGMA = 0.22;
const CHEST_TAU = 0.22;

/**
 * Índices de una rejilla filas×(cols+1) con costura duplicada para las UV.
 * Orden de los triángulos elegido para que las normales apunten hacia fuera.
 */
export function gridIndex(rows: number, cols: number): number[] {
  const idx: number[] = [];
  const stride = cols + 1;
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = a + 1;
      const d = b + 1;
      idx.push(a, b, c, c, b, d);
    }
  }
  return idx;
}

export interface TorsoParams {
  ease: number;
  hemFlare: number;
  dropShoulder: number;
  /** Largo respecto a la línea de cadera. */
  length: number;
  ribbedBands: boolean;
  /** Escala global (el oclusor del cuerpo usa < 1 para quedar por dentro). */
  scale: number;
  /** Usar el contorno medido en la máscara. */
  useSilhouette: boolean;
}

/**
 * Superficie paramétrica del torso F(u, σ): u rodea el cuerpo y σ baja del
 * cuello (0) al bajo (1, o algo más en bajos de camisa). Se recalcula cada
 * fotograma a partir del BodyFrame, por eso la prenda "se ajusta" al cuerpo.
 */
export class TorsoShape {
  private body!: BodyFrame;
  private p!: TorsoParams;
  private sw = 1;
  private aN = 0;
  private bN = 0;
  private hN = 0;
  private aS = 0;
  private aG = new Float32Array(SILHOUETTE_LEVELS);
  private bG = new Float32Array(SILHOUETTE_LEVELS);
  private tmpSide = new THREE.Vector3();
  private tmpFwd = new THREE.Vector3();
  private tmpCenter = new THREE.Vector3();

  configure(body: BodyFrame, p: TorsoParams): void {
    this.body = body;
    this.p = p;
    const sw = body.shoulderWidth;
    const e = p.ease;
    this.sw = sw;
    this.aN = sw * 0.21 * (1 + e * 0.5);
    this.bN = sw * 0.2 * (1 + e * 0.5);
    this.hN = sw * 0.26;
    this.aS = sw * 0.5 * (1.14 + p.dropShoulder * 0.3) + e * sw * 0.25;

    // Perfil anatómico (modelo) en niveles τ = 0 (hombros) .. 1 (caderas).
    const keys: [number, number][] = [
      [0, sw * 0.5 * 1.1],
      [CHEST_TAU, sw * 0.5 * 0.98],
      [0.62, sw * 0.5 * 0.86],
      [1, Math.max(body.hipWidth * 0.5 * 1.5, sw * 0.5 * 0.9)],
    ];
    const model = (tau: number) => {
      for (let k = 1; k < keys.length; k++) {
        if (tau <= keys[k][0]) {
          const [t0, v0] = keys[k - 1];
          const [t1, v1] = keys[k];
          return THREE.MathUtils.lerp(v0, v1, smoothstep(0, 1, (tau - t0) / (t1 - t0)));
        }
      }
      return keys[keys.length - 1][1];
    };

    const n = SILHOUETTE_LEVELS;
    const aBody = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const tau = i / (n - 1);
      let a = model(tau);
      const measured = p.useSilhouette ? body.silhouette?.[i] : undefined;
      if (measured !== undefined && Number.isFinite(measured) && tau >= CHEST_TAU) {
        // El contorno medido manda, acotado para que un brazo pegado al cuerpo no lo infle.
        a = THREE.MathUtils.clamp(measured, a * 0.8, a * 1.3);
      }
      aBody[i] = a;
    }
    let straight = 0;
    for (let i = 0; i < n; i++) if (i / (n - 1) >= CHEST_TAU) straight = Math.max(straight, aBody[i]);
    const loose = THREE.MathUtils.clamp(e * 5, 0, 0.85);
    for (let i = 0; i < n; i++) {
      const a = THREE.MathUtils.lerp(aBody[i], straight, loose);
      this.aG[i] = (a * (1 + e * 0.6) + e * sw * 0.12) * p.scale;
      this.bG[i] = (aBody[i] * 0.7 * (1 + e * 0.8) + e * sw * 0.1) * p.scale;
    }
    this.aN *= p.scale;
    this.bN *= p.scale;
    this.aS *= p.scale;
  }

  private profile(arr: Float32Array, tau: number): number {
    const n = arr.length;
    const x = THREE.MathUtils.clamp(tau, 0, 1) * (n - 1);
    const i = Math.min(n - 2, Math.floor(x));
    return THREE.MathUtils.lerp(arr[i], arr[i + 1], x - i);
  }

  /** Evalúa la superficie. `radial` recibe la dirección hacia fuera (aprox. normal). */
  eval(u: number, sigma: number, out: THREE.Vector3, radial?: THREE.Vector3): void {
    const b = this.body;
    const p = this.p;
    const sw = this.sw;
    let a: number;
    let depth: number;
    const side = this.tmpSide;
    const fwd = this.tmpFwd;
    const center = this.tmpCenter;

    if (sigma < YOKE_SIGMA) {
      const s = sigma / YOKE_SIGMA;
      const bTop = this.profile(this.bG, 0.1);
      // Hombro redondeado: el ancho se satura y la altura cae al final del canesú.
      a = this.aN + (this.aS - this.aN) * (1 - Math.pow(1 - s, 2.2));
      depth = this.bN + (bTop - this.bN) * (1 - Math.pow(1 - s, 3));
      const h = this.hN * (1 - Math.pow(s, 1.6));
      center.copy(b.shoulderMid).addScaledVector(b.up, h).addScaledVector(b.fwdTop, -sw * 0.05 * (1 - s) * (1 - s));
      side.copy(b.sideTop);
      fwd.copy(b.fwdTop);
    } else {
      const t = (sigma - YOKE_SIGMA) / (1 - YOKE_SIGMA);
      const tau = t * p.length;
      const chestA = this.profile(this.aG, CHEST_TAU);
      a = tau < CHEST_TAU
        ? THREE.MathUtils.lerp(this.aS, chestA, smoothstep(0, 1, tau / CHEST_TAU))
        : this.profile(this.aG, tau);
      depth = this.profile(this.bG, Math.max(tau, 0.1));
      // Vuelo en el bajo y bajo recogido de canalé (sudaderas).
      const flare = p.hemFlare * sw * Math.pow(smoothstep(0.55, 1, t), 2);
      a += flare;
      depth += flare * 0.6;
      if (p.ribbedBands) {
        const pull = 1 - 0.08 * smoothstep(0.93, 1, t);
        a *= pull;
        depth *= pull;
      }
      center.copy(b.shoulderMid).lerp(b.hipMid, tau);
      const k = THREE.MathUtils.clamp(tau, 0, 1);
      side.copy(b.sideTop).lerp(b.sideBottom, k).normalize();
      fwd.copy(b.fwdTop).lerp(b.fwdBottom, k).normalize();
    }

    // Sección superelíptica (más "cuadrada" que una elipse, como un torso real).
    const phi = u * Math.PI * 2;
    const cx = -Math.sin(phi);
    const cz = -Math.cos(phi);
    const sx = Math.sign(cx) * Math.pow(Math.abs(cx), 0.8);
    const sz = Math.sign(cz) * Math.pow(Math.abs(cz), 0.8);
    const bEff = depth * (cz > 0 ? 1.05 : 0.95);
    out.copy(center).addScaledVector(side, a * sx).addScaledVector(fwd, bEff * sz);
    if (radial) radial.copy(side).multiplyScalar(cx).addScaledVector(fwd, cz).normalize();
  }
}

/**
 * Barrido de un tubo a lo largo de una curva con marcos de transporte paralelo
 * (sin giros bruscos). Se usa para mangas, capucha y oclusores de brazos.
 *
 * - `thetas`: ángulo de cada columna de vértices (θ = 0 apunta a `initialNormal`,
 *   es decir, al frente). Puede repetir ángulos para separar tiras de UV.
 * - `fractions`: posición de cada fila a lo largo de la curva (0..1); por
 *   defecto, reparto uniforme.
 */
export function sweepTube(
  curve: THREE.Curve<THREE.Vector3>,
  rows: number,
  thetas: ArrayLike<number>,
  radiusAt: (row: number, theta: number) => number,
  initialNormal: THREE.Vector3,
  positions: Float32Array,
  fractions?: ArrayLike<number>,
): void {
  const T = new THREE.Vector3();
  const N = new THREE.Vector3().copy(initialNormal);
  const B = new THREE.Vector3();
  const c = new THREE.Vector3();
  let k = 0;
  for (let i = 0; i < rows; i++) {
    const along = THREE.MathUtils.clamp(fractions ? fractions[i] : i / (rows - 1), 0, 1);
    curve.getPointAt(along, c);
    curve.getTangentAt(along, T);
    N.addScaledVector(T, -N.dot(T));
    if (N.lengthSq() < 1e-8) N.set(T.y, -T.x, 0);
    N.normalize();
    B.crossVectors(T, N);
    for (let j = 0; j < thetas.length; j++) {
      const theta = thetas[j];
      const r = radiusAt(i, theta);
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      positions[k++] = c.x + (N.x * ct - B.x * st) * r;
      positions[k++] = c.y + (N.y * ct - B.y * st) * r;
      positions[k++] = c.z + (N.z * ct - B.z * st) * r;
    }
  }
}

/** Columnas de un anillo completo (0..2π, con la costura duplicada). */
export function ringThetas(cols: number): Float32Array {
  return Float32Array.from({ length: cols + 1 }, (_, j) => (j / cols) * Math.PI * 2);
}

/**
 * Columnas en dos tiras, delantera (-π/2..π/2) y trasera (π/2..3π/2), con los
 * bordes duplicados: cada mitad puede leer una zona distinta de la textura.
 */
export function splitThetas(cols: number): { thetas: Float32Array; strips: number[]; front: boolean[] } {
  const half = cols / 2;
  const thetas: number[] = [];
  const front: boolean[] = [];
  for (let j = 0; j <= half; j++) {
    thetas.push(-Math.PI / 2 + (j / half) * Math.PI);
    front.push(true);
  }
  for (let j = 0; j <= half; j++) {
    thetas.push(Math.PI / 2 + (j / half) * Math.PI);
    front.push(false);
  }
  return { thetas: Float32Array.from(thetas), strips: [half + 1, half + 1], front };
}

/** Índices para filas × columnas agrupadas en tiras independientes. */
export function stripIndex(rows: number, strips: number[]): number[] {
  const idx: number[] = [];
  const stride = strips.reduce((a, b) => a + b, 0);
  let start = 0;
  for (const n of strips) {
    for (let i = 0; i < rows - 1; i++) {
      for (let j = start; j < start + n - 1; j++) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    start += n;
  }
  return idx;
}

export function tubeUVs(rows: number, cols: number): Float32Array {
  const uv = new Float32Array(rows * (cols + 1) * 2);
  let k = 0;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j <= cols; j++) {
      uv[k++] = j / cols;
      uv[k++] = 1 - i / (rows - 1);
    }
  }
  return uv;
}

export function makeDynamicGeometry(vertexCount: number, index: number[], uv: Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

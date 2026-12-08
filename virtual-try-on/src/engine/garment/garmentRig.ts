import * as THREE from 'three';
import type { ArmFrame, BodyFrame } from '../body';
import { gridIndex, makeDynamicGeometry, smoothstep, sweepTube, TorsoShape, tubeUVs, YOKE_SIGMA } from './geometry';
import type { GarmentSpec } from './spec';
import { getGarmentTextures } from './textures';

const TORSO_ROWS = 42;
const TORSO_COLS = 64;
const SLEEVE_ROWS = 26;
const SLEEVE_COLS = 28;
const HOOD_ROWS = 22;
const HOOD_COLS = 14;
const COLLAR_ROWS = 4;

/** Oscurece la cara interior de la tela (DoubleSide), como en una prenda real. */
function patchInnerShading(mat: THREE.Material): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      '#include <dithering_fragment>\n  if (!gl_FrontFacing) gl_FragColor.rgb *= 0.72;',
    );
  };
}

function fabricMaterial(spec: GarmentSpec, map: THREE.Texture, bump: THREE.Texture): THREE.MeshPhysicalMaterial {
  const f = spec.fabric;
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: f.pattern === 'denim' || f.pattern === 'knit' ? 2.2 : 1.2,
    roughness: f.roughness,
    metalness: 0,
    sheen: f.sheen,
    sheenRoughness: 0.75,
    sheenColor: new THREE.Color(f.color).lerp(new THREE.Color('#ffffff'), 0.5),
    side: THREE.DoubleSide,
  });
  patchInnerShading(mat);
  return mat;
}

/** Corte del escote y sisas: σ en el que empieza cada columna u. */
function necklineStart(spec: GarmentSpec, u: number): number {
  const df = Math.abs(u - 0.5); // distancia al centro del pecho
  const db = Math.min(u, 1 - u); // distancia al centro de la espalda
  let s = 0;
  switch (spec.neckline) {
    case 'crew':
      s = 0.035 * smoothstep(0.14, 0, df);
      break;
    case 'collar':
      s = 0.045 * smoothstep(0.12, 0, df);
      break;
    case 'scoop': {
      // Sin manga el escote se estrecha para dejar sitio a los tirantes.
      const w = spec.sleeve === 0 ? 0.1 : 0.2;
      s = 0.2 * smoothstep(w, 0.02, df) + 0.05 * smoothstep(w * 0.8, 0, db);
      break;
    }
    case 'v':
      s = 0.3 * Math.pow(Math.max(0, 1 - df / 0.085), 1.15);
      break;
  }
  if (spec.sleeve === 0) {
    // Sin manga: sisas profundas que dejan tirantes.
    const strap = spec.strapWidth ?? 0.06;
    const ds = Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75));
    s = Math.max(s, 0.36 * smoothstep(0.14 - strap * 0.5, 0.05, ds));
  }
  return s;
}

function hemEnd(spec: GarmentSpec, u: number): number {
  return spec.shirttail ? 1 + 0.05 * Math.cos(4 * Math.PI * u) : 1;
}

interface SpringState {
  pos: Float32Array;
  vel: Float32Array;
  ready: boolean;
}

/**
 * Prenda 3D que se reconstruye sobre el cuerpo en cada fotograma: torso,
 * mangas, cuello y capucha, con algo de inercia en el bajo.
 */
export class GarmentRig {
  readonly group = new THREE.Group();
  private spec: GarmentSpec;
  private shape = new TorsoShape();
  private torso: THREE.Mesh;
  private sleeves: THREE.Mesh[] = [];
  private collar: THREE.Mesh | null = null;
  private hood: THREE.Mesh | null = null;
  private bodyMat: THREE.MeshPhysicalMaterial;
  private sleeveMat: THREE.MeshPhysicalMaterial;
  private torsoU: Float32Array;
  private torsoSigma: Float32Array;
  private spring: SpringState;
  private wireframe = false;

  constructor(spec: GarmentSpec) {
    this.spec = spec;
    const tex = getGarmentTextures(spec);
    this.bodyMat = fabricMaterial(spec, tex.bodyMap, tex.bodyBump);
    this.sleeveMat = fabricMaterial(spec, tex.sleeveMap, tex.sleeveBump);

    // Torso: rejilla con σ de inicio/fin distinto por columna (escote, sisas, bajo).
    const stride = TORSO_COLS + 1;
    const count = TORSO_ROWS * stride;
    this.torsoU = new Float32Array(count);
    this.torsoSigma = new Float32Array(count);
    const uv = new Float32Array(count * 2);
    for (let j = 0; j <= TORSO_COLS; j++) {
      const u = j / TORSO_COLS;
      const s0 = necklineStart(spec, u);
      const s1 = hemEnd(spec, u);
      for (let i = 0; i < TORSO_ROWS; i++) {
        const k = i * stride + j;
        // Más filas cerca del cuello: el canesú curva mucho en poco espacio.
        const sigma = THREE.MathUtils.lerp(s0, s1, Math.pow(i / (TORSO_ROWS - 1), 1.3));
        this.torsoU[k] = u;
        this.torsoSigma[k] = sigma;
        uv[k * 2] = u;
        uv[k * 2 + 1] = 1 - sigma;
      }
    }
    this.torso = new THREE.Mesh(makeDynamicGeometry(count, gridIndex(TORSO_ROWS, TORSO_COLS), uv), this.bodyMat);
    this.torso.frustumCulled = false;
    this.group.add(this.torso);
    this.spring = { pos: new Float32Array(count * 3), vel: new Float32Array(count * 3), ready: false };

    if (spec.sleeve > 0) {
      for (let s = 0; s < 2; s++) {
        const g = makeDynamicGeometry(SLEEVE_ROWS * (SLEEVE_COLS + 1), gridIndex(SLEEVE_ROWS, SLEEVE_COLS), tubeUVs(SLEEVE_ROWS, SLEEVE_COLS));
        const m = new THREE.Mesh(g, this.sleeveMat);
        m.frustumCulled = false;
        this.sleeves.push(m);
        this.group.add(m);
      }
    }
    if (spec.neckline === 'collar') {
      const cuv = new Float32Array(COLLAR_ROWS * stride * 2);
      for (let i = 0; i < COLLAR_ROWS; i++)
        for (let j = 0; j <= TORSO_COLS; j++) {
          cuv[(i * stride + j) * 2] = j / TORSO_COLS;
          cuv[(i * stride + j) * 2 + 1] = 0.98 - i * 0.03;
        }
      this.collar = new THREE.Mesh(makeDynamicGeometry(COLLAR_ROWS * stride, gridIndex(COLLAR_ROWS, TORSO_COLS), cuv), this.bodyMat);
      this.collar.frustumCulled = false;
      this.group.add(this.collar);
    }
    if (spec.hood) {
      const g = makeDynamicGeometry(HOOD_ROWS * (HOOD_COLS + 1), gridIndex(HOOD_ROWS, HOOD_COLS), tubeUVs(HOOD_ROWS, HOOD_COLS));
      this.hood = new THREE.Mesh(g, this.bodyMat);
      this.hood.frustumCulled = false;
      this.group.add(this.hood);
    }
  }

  setWireframe(on: boolean): void {
    this.wireframe = on;
    this.bodyMat.wireframe = on;
    this.sleeveMat.wireframe = on;
  }

  get isWireframe(): boolean {
    return this.wireframe;
  }

  /** Reinicia la inercia (p. ej. al perder y recuperar a la persona). */
  resetDynamics(): void {
    this.spring.ready = false;
  }

  update(body: BodyFrame, useSilhouette = true): void {
    const spec = this.spec;
    this.shape.configure(body, {
      ease: spec.ease,
      hemFlare: spec.hemFlare,
      dropShoulder: spec.dropShoulder,
      length: spec.length,
      ribbedBands: !!spec.ribbedBands,
      scale: 1,
      useSilhouette,
    });
    this.updateTorso(body);
    if (this.sleeves.length) {
      this.updateSleeve(this.sleeves[0], body, body.left, 1);
      this.updateSleeve(this.sleeves[1], body, body.right, -1);
    }
    if (this.collar) this.updateCollar(body);
    if (this.hood) this.updateHood(body);
  }

  private updateTorso(body: BodyFrame): void {
    const spec = this.spec;
    const attr = this.torso.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const p = new THREE.Vector3();
    const radial = new THREE.Vector3();
    const sw = body.shoulderWidth;
    const { pos, vel } = this.spring;
    const reset = !this.spring.ready;
    const looseness = 0.4 + spec.ease * 6;
    const damping = 0.55;

    for (let k = 0; k < this.torsoU.length; k++) {
      const u = this.torsoU[k];
      const sigma = this.torsoSigma[k];
      this.shape.eval(u, sigma, p, radial);
      // Pliegues de caída: ondas verticales suaves, más marcadas en prendas holgadas.
      const fold = smoothstep(0.4, 1.05, sigma);
      const drape = sw * 0.011 * looseness * fold * (Math.sin(u * Math.PI * 2 * 7 + sigma * 3) * 0.6 + Math.sin(u * Math.PI * 2 * 3 + 1.3) * 0.4);
      p.addScaledVector(radial, drape);

      const i3 = k * 3;
      if (reset || Math.abs(pos[i3] - p.x) + Math.abs(pos[i3 + 1] - p.y) > sw * 0.8) {
        pos[i3] = p.x;
        pos[i3 + 1] = p.y;
        pos[i3 + 2] = p.z;
        vel[i3] = vel[i3 + 1] = vel[i3 + 2] = 0;
      } else {
        // Muelle amortiguado: la parte baja de la prenda llega con un poco de retraso.
        const sway = smoothstep(YOKE_SIGMA + 0.2, 1.05, sigma) * 0.7 * (1 - spec.stiffness * 0.7);
        const kSpring = 1 - sway;
        for (let c = 0; c < 3; c++) {
          const target = c === 0 ? p.x : c === 1 ? p.y : p.z;
          vel[i3 + c] = vel[i3 + c] * damping * sway + (target - pos[i3 + c]) * kSpring;
          pos[i3 + c] += vel[i3 + c];
        }
      }
      arr[i3] = pos[i3];
      arr[i3 + 1] = pos[i3 + 1];
      arr[i3 + 2] = pos[i3 + 2];
    }
    this.spring.ready = true;
    attr.needsUpdate = true;
    this.torso.geometry.computeVertexNormals();
  }

  private updateSleeve(mesh: THREE.Mesh, body: BodyFrame, arm: ArmFrame, sideSign: number): void {
    const spec = this.spec;
    const sw = body.shoulderWidth;
    const e = spec.ease;
    const outward = body.sideTop.clone().multiplyScalar(sideSign);
    // Raíz de la manga dentro del torso para que la unión no se vea.
    // La parte alta de la manga debe quedar por debajo del canesú del torso,
    // si no, aparece una "hombrera" sobre el hombro.
    const root = arm.shoulder.clone().lerp(body.shoulderMid, 0.22).addScaledVector(body.up, -sw * 0.04);
    const shoulder = arm.shoulder.clone().addScaledVector(body.up, -sw * 0.02).addScaledVector(outward, sw * spec.dropShoulder * 0.12);
    const upperLen = arm.shoulder.distanceTo(arm.elbow);
    const foreLen = arm.elbow.distanceTo(arm.wrist);
    const armLen = upperLen + foreLen;
    const elbowFrac = upperLen / Math.max(1e-3, armLen);
    const rootLen = root.distanceTo(shoulder);

    // Punto final de la manga a lo largo del brazo.
    const reach = spec.sleeve * armLen;
    const pts = [root, shoulder];
    if (reach <= upperLen) {
      pts.push(arm.shoulder.clone().lerp(arm.elbow, reach / upperLen));
    } else {
      pts.push(arm.elbow.clone(), arm.elbow.clone().lerp(arm.wrist, Math.min(1, (reach - upperLen) / foreLen)));
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const total = curve.getLength();

    const u1 = new THREE.Vector3().subVectors(arm.elbow, arm.shoulder).normalize();
    const u2 = new THREE.Vector3().subVectors(arm.wrist, arm.elbow).normalize();
    const bend = Math.acos(THREE.MathUtils.clamp(u1.dot(u2), -1, 1)) / (Math.PI / 2);
    const short = spec.sleeve < 0.5;

    const radiusAt = (along: number, theta: number) => {
      const dist = along * total - rootLen; // distancia desde el hombro
      const a = dist / armLen; // 0 hombro .. 1 muñeca
      let r: number;
      if (a < 0) r = sw * 0.18;
      else if (a < elbowFrac) r = THREE.MathUtils.lerp(sw * 0.17, sw * 0.13, a / elbowFrac);
      else r = THREE.MathUtils.lerp(sw * 0.13, sw * 0.1, (a - elbowFrac) / (1 - elbowFrac));
      r = r * (1 + e * 1.3) + spec.dropShoulder * sw * 0.03;
      if (short) r *= 1 + 0.1 * smoothstep(0.7, 1, along);
      // Arrugas en el codo al doblar el brazo y fruncido en la muñeca.
      const elbowWave = Math.exp(-Math.pow((a - elbowFrac) / 0.07, 2));
      r += sw * 0.014 * bend * elbowWave * Math.sin(a * 90 + theta * 2);
      if (spec.sleeve > 0.85) r += sw * 0.007 * smoothstep(0.8, 0.97, a) * Math.sin(a * 120 + theta * 3);
      return r;
    };

    const attr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    sweepTube(curve, SLEEVE_ROWS, SLEEVE_COLS, radiusAt, body.fwdTop, attr.array as Float32Array);
    attr.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  private updateCollar(body: BodyFrame): void {
    const mesh = this.collar!;
    const attr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const sw = body.shoulderWidth;
    const base = new THREE.Vector3();
    const radial = new THREE.Vector3();
    const p = new THREE.Vector3();
    const stride = TORSO_COLS + 1;
    for (let j = 0; j <= TORSO_COLS; j++) {
      const u = j / TORSO_COLS;
      const sigma = necklineStart(this.spec, u);
      this.shape.eval(u, sigma, base, radial);
      const front = smoothstep(0.2, 0.03, Math.abs(u - 0.5));
      // Cuello camisero: sube (pie) y se dobla hacia fuera; puntas delanteras más largas.
      const profile: [number, number][] = [
        [0, 0],
        [sw * 0.008, sw * 0.05],
        [sw * 0.04, sw * 0.045],
        [sw * (0.08 + 0.04 * front), -sw * (0.01 + 0.09 * front)],
      ];
      // En el centro delantero el cuello queda abierto.
      const open = smoothstep(0.035, 0.0, Math.abs(u - 0.5));
      for (let i = 0; i < COLLAR_ROWS; i++) {
        const [out, up] = profile[i];
        p.copy(base)
          .addScaledVector(radial, out * (1 - open))
          .addScaledVector(body.up, up * (1 - open));
        const k = (i * stride + j) * 3;
        arr[k] = p.x;
        arr[k + 1] = p.y;
        arr[k + 2] = p.z;
      }
    }
    attr.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  private updateHood(body: BodyFrame): void {
    const sw = body.shoulderWidth;
    const pts: THREE.Vector3[] = [];
    const radial = new THREE.Vector3();
    // Capucha recogida: rodea el cuello por detrás, de un lado del escote al otro.
    for (let k = 0; k <= 8; k++) {
      const u = 0.3 - (k / 8) * 0.6; // 0.3 → 0 (espalda) → -0.3
      const uu = (u + 1) % 1;
      const p = new THREE.Vector3();
      this.shape.eval(uu, 0.015, p, radial);
      const back = Math.cos((u / 0.3) * (Math.PI / 2)); // 1 en la espalda, 0 en los extremos
      p.addScaledVector(radial, sw * (0.03 + 0.07 * back)).addScaledVector(body.up, sw * (0.01 + 0.05 * back));
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const attr = this.hood!.geometry.getAttribute('position') as THREE.BufferAttribute;
    sweepTube(
      curve,
      HOOD_ROWS,
      HOOD_COLS,
      (along) => sw * (0.015 + 0.09 * Math.pow(Math.sin(Math.PI * along), 1.6)),
      body.up,
      attr.array as Float32Array,
    );
    attr.needsUpdate = true;
    this.hood!.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.bodyMat.dispose();
    this.sleeveMat.dispose();
  }
}

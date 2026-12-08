import * as THREE from 'three';

/** Índices de MediaPipe Pose (izquierda/derecha = de la persona, no de la imagen). */
export const LM = {
  NOSE: 0,
  L_EYE: 2,
  R_EYE: 5,
  L_EAR: 7,
  R_EAR: 8,
  MOUTH_L: 9,
  MOUTH_R: 10,
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_ELBOW: 13,
  R_ELBOW: 14,
  L_WRIST: 15,
  R_WRIST: 16,
  L_PINKY: 17,
  R_PINKY: 18,
  L_INDEX: 19,
  R_INDEX: 20,
  L_HIP: 23,
  R_HIP: 24,
} as const;

export const LANDMARK_COUNT = 33;

export interface ArmFrame {
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
  hand: THREE.Vector3;
  handRadius: number;
}

/**
 * Modelo corporal derivado de los 33 puntos: ejes del torso, medidas y perfil
 * de silueta. Es la "malla de referencia" sobre la que se ajusta la prenda.
 * Unidades: las del espacio de render (en la cámara, 1 unidad = 1 píxel del vídeo).
 */
export interface BodyFrame {
  shoulderMid: THREE.Vector3;
  hipMid: THREE.Vector3;
  shoulderWidth: number;
  hipWidth: number;
  torsoLength: number;
  /** Eje vertical del torso (hacia la cabeza). */
  up: THREE.Vector3;
  /** Eje lateral (hacia el lado izquierdo de la persona) en hombros y caderas. */
  sideTop: THREE.Vector3;
  sideBottom: THREE.Vector3;
  /** Eje frontal (sale del pecho) en hombros y caderas. */
  fwdTop: THREE.Vector3;
  fwdBottom: THREE.Vector3;
  head: THREE.Vector3;
  headRadius: number;
  left: ArmFrame;
  right: ArmFrame;
  /**
   * Semi-anchos reales del cuerpo medidos en la máscara de segmentación,
   * desde la línea de hombros (t=0) a la de caderas (t=1). NaN = sin dato.
   */
  silhouette: Float32Array | null;
}

export const SILHOUETTE_LEVELS = 14;

const v = () => new THREE.Vector3();
const at = (p: Float32Array, i: number) => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);

function frameAt(side: THREE.Vector3, upRef: THREE.Vector3) {
  const s = side.clone().normalize();
  const u = upRef.clone().sub(s.clone().multiplyScalar(upRef.dot(s))).normalize();
  const f = v().crossVectors(s, u).normalize();
  return { s, u, f };
}

/**
 * Construye el BodyFrame a partir de 33 puntos ya en espacio de render
 * (x a la derecha de la imagen, y arriba, z hacia la cámara).
 */
export function buildBodyFrame(points: Float32Array, silhouette: Float32Array | null = null): BodyFrame {
  const ls = at(points, LM.L_SHOULDER);
  const rs = at(points, LM.R_SHOULDER);
  let lh = at(points, LM.L_HIP);
  let rh = at(points, LM.R_HIP);

  const shoulderMid = v().addVectors(ls, rs).multiplyScalar(0.5);
  const shoulderWidth = Math.max(1e-3, ls.distanceTo(rs));
  let hipMid = v().addVectors(lh, rh).multiplyScalar(0.5);

  // Longitud de torso plausible: si las caderas salen de cuadro, MediaPipe las
  // extrapola; acotamos a proporciones humanas para evitar prendas deformes.
  const torsoVec = v().subVectors(shoulderMid, hipMid);
  const rawLen = torsoVec.length();
  const torsoLength = THREE.MathUtils.clamp(rawLen, shoulderWidth * 1.15, shoulderWidth * 1.9);
  if (rawLen < 1e-3) torsoVec.set(0, 1, 0);
  const upRaw = torsoVec.normalize();
  if (Math.abs(torsoLength - rawLen) > 1e-3) {
    const correctedMid = shoulderMid.clone().addScaledVector(upRaw, -torsoLength);
    const delta = v().subVectors(correctedMid, hipMid);
    lh = lh.add(delta);
    rh = rh.add(delta);
    hipMid = correctedMid;
  }

  const top = frameAt(v().subVectors(ls, rs), upRaw);
  const hipSide = v().subVectors(lh, rh);
  // Si las caderas están casi superpuestas (perfil), usamos el eje de hombros.
  const bottom = hipSide.length() > shoulderWidth * 0.2 ? frameAt(hipSide, upRaw) : top;
  // Mantener coherencia de orientación entre hombros y caderas.
  if (bottom.s.dot(top.s) < 0) bottom.s.negate();
  if (bottom.f.dot(top.f) < 0) bottom.f.negate();

  const earL = at(points, LM.L_EAR);
  const earR = at(points, LM.R_EAR);
  const nose = at(points, LM.NOSE);
  const earMid = v().addVectors(earL, earR).multiplyScalar(0.5);
  const headRadius = Math.max(earL.distanceTo(earR) * 0.62, shoulderWidth * 0.26);
  // Centro del cráneo: entre las orejas, ligeramente detrás de la nariz.
  const head = earMid.clone().lerp(nose, 0.25);

  const arm = (s: number, e: number, w: number, idx: number, pinky: number): ArmFrame => {
    const wrist = at(points, w);
    const hand = v().addVectors(at(points, idx), at(points, pinky)).multiplyScalar(0.5).lerp(wrist, 0.35);
    return {
      shoulder: at(points, s),
      elbow: at(points, e),
      wrist,
      hand,
      handRadius: THREE.MathUtils.clamp(wrist.distanceTo(hand) * 0.85, shoulderWidth * 0.07, shoulderWidth * 0.14),
    };
  };

  return {
    shoulderMid,
    hipMid,
    shoulderWidth,
    hipWidth: Math.max(lh.distanceTo(rh), shoulderWidth * 0.45),
    torsoLength,
    up: top.u,
    sideTop: top.s,
    sideBottom: bottom.s,
    fwdTop: top.f,
    fwdBottom: bottom.f,
    head,
    headRadius,
    left: arm(LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST, LM.L_INDEX, LM.L_PINKY),
    right: arm(LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST, LM.R_INDEX, LM.R_PINKY),
    silhouette,
  };
}

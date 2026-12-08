import { buildBodyFrame, LANDMARK_COUNT, LM, type BodyFrame } from '../body';

/**
 * Maniquí invisible ("ghost mannequin", como en la fotografía de e-commerce):
 * una pose canónica de frente. La usan el visor de producto y el escáner de
 * fotos, que proyecta la prenda 3D sobre ella para casarla con la imagen.
 * Unidades: 1 = 1 px de la vista frontal; +x es la izquierda de la persona
 * (derecha de la imagen), +y arriba, +z hacia la cámara.
 */
/** `spread`: separación extra de los brazos (0 = pose canónica). */
export function mannequinBody(spread = 0): BodyFrame {
  const p = new Float32Array(LANDMARK_COUNT * 3);
  const set = (i: number, x: number, y: number, z: number) => p.set([x, y, z], i * 3);
  set(LM.NOSE, 0, 235, 70);
  set(LM.L_EAR, 72, 245, -5);
  set(LM.R_EAR, -72, 245, -5);
  set(LM.L_SHOULDER, 170, 0, 0);
  set(LM.R_SHOULDER, -170, 0, 0);
  const e = 235 + spread * 0.5;
  const wr = 262 + spread;
  set(LM.L_ELBOW, e, -285, -15);
  set(LM.R_ELBOW, -e, -285, -15);
  set(LM.L_WRIST, wr, -540, 25);
  set(LM.R_WRIST, -wr, -540, 25);
  set(LM.L_INDEX, wr + 8, -610, 35);
  set(LM.R_INDEX, -wr - 8, -610, 35);
  set(LM.L_PINKY, wr + 23, -595, 20);
  set(LM.R_PINKY, -wr - 23, -595, 20);
  set(LM.L_HIP, 105, -500, 0);
  set(LM.R_HIP, -105, -500, 0);
  return buildBodyFrame(p);
}

export const MANNEQUIN: BodyFrame = mannequinBody();
/** Longitud del brazo del maniquí (hombro → muñeca) en anchos de hombro. */
export const MANNEQUIN_ARM = (Math.hypot(65, 285, 15) + Math.hypot(27, 255, 40)) / 340;
/** Distancia hombros → caderas en anchos de hombro. */
export const MANNEQUIN_TORSO = 500 / 340;

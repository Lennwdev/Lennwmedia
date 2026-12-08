import type { GarmentSpec } from './spec';

/** Lado de la persona (no de la imagen): en una foto frontal, 'left' sale a la derecha. */
export type Side = 'left' | 'right';

/**
 * Cómo se pega una foto de producto sobre la malla 3D. La genera el escáner
 * (`scan/scanGarment.ts`) a partir de una foto 2D de la tienda.
 */
export interface PhotoMapping {
  /** Atlas: la foto recortada (parte delantera) + tela continuada (parte trasera). */
  atlas: HTMLCanvasElement;
  /** UV del torso para el punto (u, σ) de la superficie; `front` indica la tira. */
  torsoUV(u: number, sigma: number, front: boolean): [number, number];
  /**
   * UV de la manga: `q` recorre la manga (0 hombro .. 1 puño; < 0 dentro del
   * torso) y `theta` la rodea (0 = delante).
   */
  sleeveUV(side: Side, q: number, theta: number, front: boolean): [number, number];
}

/** Lo que el motor necesita para vestir a alguien. */
export interface Garment {
  id: string;
  spec: GarmentSpec;
  photo?: PhotoMapping;
}

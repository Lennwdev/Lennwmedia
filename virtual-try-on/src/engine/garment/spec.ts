/**
 * Definición paramétrica de una prenda superior.
 *
 * En producción esto se sustituye por un modelo glTF con esqueleto exportado
 * desde CLO3D / Marvelous Designer; la interfaz con el motor (ajustarse a un
 * BodyFrame cada fotograma) se mantiene igual.
 */
export type Neckline = 'crew' | 'v' | 'scoop' | 'collar';
export type Pattern = 'jersey' | 'stripes' | 'plaid' | 'denim' | 'knit' | 'rib' | 'fleece';

export interface FabricSpec {
  pattern: Pattern;
  color: string;
  /** Color secundario (rayas, cuadros, costuras). */
  accent?: string;
  roughness: number;
  /** Brillo aterciopelado propio de los tejidos (0..1). */
  sheen: number;
  /** Estampado en el pecho. */
  print?: 'wave' | 'logo';
}

export interface GarmentSpec {
  /** Fracción del brazo cubierta por la manga: 0 sin manga, ~0.35 corta, 1 larga. */
  sleeve: number;
  /** Largo del cuerpo respecto a la línea de cadera (1 = a la cadera). */
  length: number;
  /** Holgura: 0.02 ajustada, 0.08 regular, 0.18 oversize. */
  ease: number;
  /** Vuelo en el bajo. */
  hemFlare: number;
  /** Hombro caído (oversize). */
  dropShoulder: number;
  neckline: Neckline;
  /** Ancho de los tirantes para prendas sin manga (fracción del hombro). */
  strapWidth?: number;
  /** Bajo de camisa (más largo delante y detrás). */
  shirttail?: boolean;
  /** Puños y bajo de canalé. */
  ribbedBands?: boolean;
  /** Capucha recogida a la espalda. */
  hood?: boolean;
  /** Tapeta con botones. */
  placket?: boolean;
  /** Rigidez de la tela (0 fluida .. 1 rígida): afecta al balanceo. */
  stiffness: number;
  fabric: FabricSpec;
}

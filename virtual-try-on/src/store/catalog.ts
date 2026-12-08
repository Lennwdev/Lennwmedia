import type { FabricSpec, GarmentSpec } from '../engine/garment/spec';
import type { ScanHints } from '../engine/scan/scanGarment';

export interface Colorway {
  name: string;
  /** Color de la muestra (swatch). */
  color: string;
  accent?: string;
  /** Foto del producto. Si falta, se usa `catalog/<id>-<n>.jpg`. */
  image?: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  fit: string;
  description: string;
  badge?: string;
  sizes: string[];
  colorways: Colorway[];
  /** Atributos de ficha que ayudan al escáner (cuello, capucha…). */
  hints?: ScanHints;
  /**
   * Solo para la demo: receta con la que se generaron las fotos de ejemplo
   * (`npm run catalog:photos`). Una tienda real no la necesita: basta la foto.
   */
  shape?: Omit<GarmentSpec, 'fabric'>;
  fabric?: Omit<FabricSpec, 'color' | 'accent'>;
}

const SIZES = ['XS', 'S', 'M', 'L', 'XL'];

/** Catálogo de demostración de la tienda ficticia "LNW Studio". */
export const CATALOG: Product[] = [
  {
    id: 'essential-tee',
    name: 'Camiseta Essential',
    category: 'Camisetas',
    price: 19.95,
    fit: 'Regular',
    description: 'Punto jersey de algodón peinado, cuello redondo de canalé. El básico que combina con todo.',
    badge: 'Más vendido',
    sizes: SIZES,
    colorways: [
      { name: 'Blanco roto', color: '#eeeae2' },
      { name: 'Negro', color: '#1d1d1f' },
      { name: 'Azul marino', color: '#1f2c4a' },
      { name: 'Terracota', color: '#b45a3c' },
    ],
    shape: { sleeve: 0.32, length: 1.02, ease: 0.07, hemFlare: 0.02, dropShoulder: 0, neckline: 'crew', stiffness: 0.3 },
    fabric: { pattern: 'jersey', roughness: 0.88, sheen: 0.35, print: 'logo' },
  },
  {
    id: 'wave-oversize',
    name: 'Camiseta Oversize Wave',
    category: 'Camisetas',
    price: 25.95,
    fit: 'Oversize',
    description: 'Corte amplio con hombro caído y estampado frontal de sol y olas.',
    badge: 'Nuevo',
    sizes: SIZES,
    colorways: [
      { name: 'Arena', color: '#d9cbb2', accent: '#2b4c6f' },
      { name: 'Verde salvia', color: '#8fa38a', accent: '#f4f1ea' },
      { name: 'Carbón', color: '#2e2f33', accent: '#f4f1ea' },
    ],
    shape: { sleeve: 0.4, length: 1.08, ease: 0.17, hemFlare: 0.05, dropShoulder: 0.6, neckline: 'crew', stiffness: 0.25 },
    fabric: { pattern: 'jersey', roughness: 0.9, sheen: 0.3, print: 'wave' },
  },
  {
    id: 'breton',
    name: 'Camiseta Marinera',
    category: 'Camisetas',
    price: 29.95,
    fit: 'Regular',
    description: 'Rayas bretonas de manga larga en algodón grueso.',
    sizes: SIZES,
    colorways: [
      { name: 'Crudo / marino', color: '#f1ede4', accent: '#1f2c4a' },
      { name: 'Crudo / rojo', color: '#f1ede4', accent: '#a8322d' },
    ],
    shape: { sleeve: 0.95, length: 1.04, ease: 0.07, hemFlare: 0.02, dropShoulder: 0, neckline: 'scoop', stiffness: 0.35 },
    fabric: { pattern: 'stripes', roughness: 0.85, sheen: 0.3 },
  },
  {
    id: 'flannel',
    name: 'Camisa Franela Cuadros',
    category: 'Camisas',
    price: 39.95,
    fit: 'Regular',
    description: 'Franela cepillada de cuadros con cuello camisero, tapeta de botones y bajo redondeado.',
    sizes: SIZES,
    colorways: [
      { name: 'Rojo leñador', color: '#9e2b25', accent: '#1a1a1a' },
      { name: 'Verde bosque', color: '#2f4a36', accent: '#0f1a2e' },
      { name: 'Azul glaciar', color: '#3c5c84', accent: '#e8e2d0' },
    ],
    shape: {
      sleeve: 1,
      length: 1.12,
      ease: 0.1,
      hemFlare: 0.03,
      dropShoulder: 0.1,
      neckline: 'collar',
      shirttail: true,
      placket: true,
      stiffness: 0.5,
    },
    fabric: { pattern: 'plaid', roughness: 0.92, sheen: 0.5 },
  },
  {
    id: 'hoodie',
    name: 'Sudadera Capucha Oversize',
    category: 'Sudaderas',
    price: 49.95,
    fit: 'Oversize',
    description: 'Felpa perchada con capucha, bolsillo canguro y puños de canalé.',
    badge: 'Tendencia',
    sizes: SIZES,
    colorways: [
      { name: 'Gris jaspeado', color: '#9a9ca0' },
      { name: 'Lila', color: '#b7a6cf' },
      { name: 'Verde oliva', color: '#5d6440' },
      { name: 'Negro', color: '#222225' },
    ],
    shape: {
      sleeve: 1,
      length: 1.1,
      ease: 0.18,
      hemFlare: 0,
      dropShoulder: 0.7,
      neckline: 'crew',
      ribbedBands: true,
      hood: true,
      stiffness: 0.6,
    },
    fabric: { pattern: 'fleece', roughness: 0.95, sheen: 0.6 },
  },
  {
    id: 'tank-rib',
    name: 'Top Tirantes Canalé',
    category: 'Tops',
    price: 15.95,
    fit: 'Ajustado',
    description: 'Canalé elástico ajustado con escote redondo amplio.',
    sizes: SIZES,
    colorways: [
      { name: 'Blanco', color: '#f3f1ec' },
      { name: 'Negro', color: '#1c1c1e' },
      { name: 'Mostaza', color: '#c99a2e' },
    ],
    shape: { sleeve: 0, length: 0.98, ease: 0.02, hemFlare: 0, dropShoulder: 0, neckline: 'scoop', strapWidth: 0.07, stiffness: 0.2 },
    fabric: { pattern: 'rib', roughness: 0.8, sheen: 0.25 },
  },
  {
    id: 'denim-jacket',
    name: 'Chaqueta Denim',
    category: 'Chaquetas',
    price: 59.95,
    fit: 'Regular',
    description: 'Denim rígido con pespuntes dorados, bolsillos de pecho y botones metálicos.',
    sizes: SIZES,
    colorways: [
      { name: 'Índigo', color: '#2f4a73' },
      { name: 'Lavado claro', color: '#6f8db3' },
      { name: 'Negro lavado', color: '#3a3b40' },
    ],
    shape: {
      sleeve: 1,
      length: 0.95,
      ease: 0.12,
      hemFlare: 0,
      dropShoulder: 0.15,
      neckline: 'collar',
      placket: true,
      stiffness: 0.9,
    },
    fabric: { pattern: 'denim', roughness: 0.82, sheen: 0.15 },
  },
  {
    id: 'v-sweater',
    name: 'Jersey Cuello Pico',
    category: 'Punto',
    price: 44.95,
    fit: 'Regular',
    description: 'Punto grueso de lana merino con cuello de pico y bajo de canalé.',
    sizes: SIZES,
    colorways: [
      { name: 'Camel', color: '#b8864f' },
      { name: 'Burdeos', color: '#6b2633' },
      { name: 'Crema', color: '#e8dfcc' },
    ],
    shape: {
      sleeve: 0.97,
      length: 1.02,
      ease: 0.1,
      hemFlare: 0,
      dropShoulder: 0.1,
      neckline: 'v',
      ribbedBands: true,
      stiffness: 0.45,
    },
    fabric: { pattern: 'knit', roughness: 0.95, sheen: 0.55 },
  },
];

// Los objetos GarmentSpec se memorizan: el motor compara por referencia.
const specCache = new Map<string, GarmentSpec>();

/** Receta 3D de demostración (solo productos que la traen). */
export function garmentSpec(product: Product, colorIndex: number): GarmentSpec | null {
  if (!product.shape || !product.fabric) return null;
  const key = `${product.id}:${colorIndex}`;
  let spec = specCache.get(key);
  if (!spec) {
    const c = product.colorways[colorIndex] ?? product.colorways[0];
    spec = { ...product.shape, fabric: { ...product.fabric, color: c.color, accent: c.accent } };
    specCache.set(key, spec);
  }
  return spec;
}

/** URL de la foto de producto de un color. */
export function photoUrl(product: Product, colorIndex: number): string {
  const c = product.colorways[colorIndex] ?? product.colorways[0];
  return c.image ?? `${import.meta.env.BASE_URL}catalog/${product.id}-${colorIndex}.jpg`;
}

/** Lo que la ficha del producto le dice al escáner. */
export function scanHints(product: Product): ScanHints {
  const s = product.shape;
  return {
    fit: product.fit,
    neckline: product.hints?.neckline ?? s?.neckline,
    hood: product.hints?.hood ?? s?.hood,
    placket: product.hints?.placket ?? s?.placket,
    ribbedBands: product.hints?.ribbedBands ?? s?.ribbedBands,
    sleeve: product.hints?.sleeve,
  };
}

/** Identificador estable de producto + color (caché del escáner). */
export const garmentId = (product: Product, colorIndex: number) => `${product.id}:${colorIndex}`;

export const formatPrice = (n: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n);

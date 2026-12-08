import { useEffect, useState } from 'react';
import { scanCached, type ScanResult } from '../engine/scan/scanGarment';
import { garmentId, photoUrl, scanHints, type Product } from '../store/catalog';

export interface ScanState {
  key: string;
  result?: ScanResult;
  error?: string;
}

/** Convierte (y cachea) la foto del producto en prenda 3D. */
export function useScan(product: Product, color: number): ScanState {
  const key = garmentId(product, color);
  const [state, setState] = useState<ScanState>({ key });
  useEffect(() => {
    let alive = true;
    setState((s) => (s.key === key ? s : { key }));
    scanCached(key, photoUrl(product, color), scanHints(product))
      .then((result) => alive && setState({ key, result }))
      .catch((err) => alive && setState({ key, error: err instanceof Error ? err.message : String(err) }));
    return () => {
      alive = false;
    };
  }, [key, product, color]);
  return state.key === key ? state : { key };
}

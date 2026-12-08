import { useEffect, useState } from 'react';
import type { GarmentSpec } from '../engine/garment/spec';
import { renderThumbnail } from '../engine/render/productRenderer';

/** Foto de producto generada por el propio motor 3D (maniquí invisible). */
export function Thumbnail({ spec, alt, className }: { spec: GarmentSpec; alt: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    renderThumbnail(spec).then((url) => alive && setSrc(url));
    return () => {
      alive = false;
    };
  }, [spec]);
  return src ? <img src={src} alt={alt} className={className} draggable={false} /> : <div className={`${className ?? ''} thumb-skeleton`} />;
}

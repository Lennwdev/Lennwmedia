import { useEffect, useRef, useState } from 'react';
import { ProductViewer } from '../engine/render/productRenderer';
import { formatPrice, garmentSpec, type Product } from '../store/catalog';
import { IconBag, IconCamera, IconClose } from './icons';

interface Props {
  product: Product;
  initialColor: number;
  onClose: () => void;
  onTryOn: (color: number) => void;
  onAddToCart: () => void;
}

export function ProductDetail({ product, initialColor, onClose, onTryOn, onAddToCart }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<ProductViewer | null>(null);
  const [color, setColor] = useState(initialColor);
  const [size, setSize] = useState('M');

  useEffect(() => {
    const viewer = new ProductViewer(canvasRef.current!);
    viewerRef.current = viewer;
    return () => viewer.dispose();
  }, []);

  useEffect(() => {
    viewerRef.current?.setGarment(garmentSpec(product, color));
  }, [product, color]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={product.name}>
        <button className="icon-btn sheet-close" onClick={onClose} aria-label="Cerrar">
          <IconClose />
        </button>
        <div className="sheet-viewer">
          <canvas ref={canvasRef} />
          <span className="viewer-hint">Arrastra para girar · Vista 3D</span>
        </div>
        <div className="sheet-info">
          <p className="eyebrow">{product.category}</p>
          <h2>{product.name}</h2>
          <p className="price big">{formatPrice(product.price)}</p>
          <p className="muted">{product.description}</p>

          <p className="label">
            Color: <strong>{product.colorways[color].name}</strong>
          </p>
          <div className="swatches lg">
            {product.colorways.map((c, i) => (
              <button
                key={c.name}
                className={`swatch ${i === color ? 'active' : ''}`}
                style={{ background: c.accent ? `linear-gradient(135deg, ${c.color} 50%, ${c.accent} 50%)` : c.color }}
                onClick={() => setColor(i)}
                aria-label={c.name}
              />
            ))}
          </div>

          <p className="label">
            Talla · <span className="muted">Corte {product.fit.toLowerCase()}</span>
          </p>
          <div className="sizes">
            {product.sizes.map((s) => (
              <button key={s} className={`size ${s === size ? 'active' : ''}`} onClick={() => setSize(s)}>
                {s}
              </button>
            ))}
          </div>

          <button className="btn btn-primary wide" onClick={() => onTryOn(color)}>
            <IconCamera /> Probar en mí
          </button>
          <button className="btn btn-ghost wide" onClick={onAddToCart}>
            <IconBag /> Añadir a la cesta · {size}
          </button>
        </div>
      </div>
    </div>
  );
}

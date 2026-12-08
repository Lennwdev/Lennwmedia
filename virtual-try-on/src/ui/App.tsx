import { lazy, Suspense, useCallback, useState } from 'react';
import type { Product } from '../store/catalog';
import { Catalog } from './Catalog';
import { IconBag } from './icons';
import { ProductDetail } from './ProductDetail';

// El probador (MediaPipe + WASM) se descarga solo cuando alguien pulsa "Probar".
const TryOn = lazy(() => import('./TryOn').then((m) => ({ default: m.TryOn })));

type Selection = { product: Product; color: number };

export function App() {
  const [detail, setDetail] = useState<Selection | null>(null);
  const [tryOn, setTryOn] = useState<Selection | null>(null);
  const [cart, setCart] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const addToCart = useCallback(() => {
    setCart((n) => n + 1);
    setToast('Añadido a la cesta');
    setTimeout(() => setToast(null), 2000);
  }, []);

  return (
    <>
      <header className="topbar">
        <a className="logo" href="#">
          LNW<span>Studio</span>
        </a>
        <button className="cart" aria-label={`Cesta: ${cart} artículos`}>
          <IconBag />
          {cart > 0 && <span className="cart-count">{cart}</span>}
        </button>
      </header>

      <Catalog onOpen={(product, color) => setDetail({ product, color })} onTryOn={(product, color) => setTryOn({ product, color })} />

      <footer className="site-footer">
        Tienda de demostración · Prueba técnica de probador virtual 3D en web
      </footer>

      {detail && !tryOn && (
        <ProductDetail
          product={detail.product}
          initialColor={detail.color}
          onClose={() => setDetail(null)}
          onTryOn={(color) => setTryOn({ product: detail.product, color })}
          onAddToCart={addToCart}
        />
      )}

      {tryOn && (
        <Suspense fallback={<div className="tryon" />}>
          <TryOn
            product={tryOn.product}
            color={tryOn.color}
            onChange={(product, color) => setTryOn({ product, color })}
            onClose={() => setTryOn(null)}
            onAddToCart={addToCart}
          />
        </Suspense>
      )}

      {toast && !tryOn && <div className="toast">{toast}</div>}
    </>
  );
}

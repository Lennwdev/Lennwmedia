import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { CATALOG, type Product } from "../store/catalog";
import { Catalog } from "./Catalog";
import { IconBag } from "./icons";

// El probador (MediaPipe + WASM) se descarga solo cuando alguien pulsa "Probar".
const TryOn = lazy(() => import("./TryOn").then((m) => ({ default: m.TryOn })));
// La ficha trae el motor 3D (three.js): el catálogo solo muestra fotos y carga ligero.
const ProductDetail = lazy(() =>
  import("./ProductDetail").then((m) => ({ default: m.ProductDetail })),
);

type Selection = { product: Product; color: number };

export function App() {
  const [detail, setDetail] = useState<Selection | null>(null);
  const [tryOn, setTryOn] = useState<Selection | null>(null);
  const [cart, setCart] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  // Prendas subidas por el usuario (solo en memoria, no salen del dispositivo).
  const [custom, setCustom] = useState<Product[]>([]);
  const products = useMemo(() => [...custom, ...CATALOG], [custom]);

  const uploadGarment = useCallback((file: File) => {
    const product: Product = {
      id: `custom-${Date.now()}`,
      name: file.name.replace(/\.[^.]+$/, "").slice(0, 40) || "Tu prenda",
      category: "Tus prendas",
      price: 0,
      fit: "Regular",
      description:
        "Prenda subida por ti. Se ha convertido en 3D a partir de la foto, en tu dispositivo: recorte del fondo, lectura del contorno (hombros, sisas, mangas, bajo) y proyección de la foto sobre la malla.",
      sizes: ["Única"],
      colorways: [
        {
          name: "Original",
          color: "#d9d4cb",
          image: URL.createObjectURL(file),
        },
      ],
    };
    setCustom((c) => [product, ...c]);
    setDetail({ product, color: 0 });
  }, []);

  const addToCart = useCallback(() => {
    setCart((n) => n + 1);
    setToast("Añadido a la cesta");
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

      <Catalog
        products={products}
        onOpen={(product, color) => setDetail({ product, color })}
        onTryOn={(product, color) => setTryOn({ product, color })}
        onUploadGarment={uploadGarment}
      />

      <footer className="site-footer">
        Tienda de demostración · Prueba técnica de probador virtual 3D en web
      </footer>

      {detail && !tryOn && (
        <Suspense fallback={null}>
          <ProductDetail
            product={detail.product}
            initialColor={detail.color}
            onClose={() => setDetail(null)}
            onTryOn={(color) => setTryOn({ product: detail.product, color })}
            onAddToCart={addToCart}
          />
        </Suspense>
      )}

      {tryOn && (
        <Suspense fallback={<div className="tryon" />}>
          <TryOn
            products={products}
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

import { useMemo, useRef, useState } from 'react';
import { formatPrice, photoUrl, type Product } from '../store/catalog';
import { IconCamera, IconUpload } from './icons';

interface Props {
  products: Product[];
  onOpen: (p: Product, color: number) => void;
  onTryOn: (p: Product, color: number) => void;
  onUploadGarment: (file: File) => void;
}

function ProductCard({ product, onOpen, onTryOn }: { product: Product } & Pick<Props, 'onOpen' | 'onTryOn'>) {
  const [color, setColor] = useState(0);
  return (
    <article className="card">
      <button className="card-media" onClick={() => onOpen(product, color)} aria-label={`Ver ${product.name}`}>
        <img src={photoUrl(product, color)} alt={product.name} className="card-img" draggable={false} loading="lazy" />
        {product.badge && <span className="badge">{product.badge}</span>}
      </button>
      <button className="try-chip" onClick={() => onTryOn(product, color)}>
        <IconCamera width={16} height={16} /> Probar
      </button>
      <div className="card-body">
        <div className="card-row">
          <h3>{product.name}</h3>
          <span className="price">{product.price ? formatPrice(product.price) : 'Tu foto'}</span>
        </div>
        <div className="card-row">
          <span className="muted">{product.fit}</span>
          <div className="swatches">
            {product.colorways.map((c, i) => (
              <button
                key={c.name}
                className={`swatch ${i === color ? 'active' : ''}`}
                style={{ background: c.accent ? `linear-gradient(135deg, ${c.color} 50%, ${c.accent} 50%)` : c.color }}
                onClick={() => setColor(i)}
                aria-label={c.name}
                title={c.name}
              />
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}

export function Catalog({ products, onOpen, onTryOn, onUploadGarment }: Props) {
  const categories = useMemo(() => ['Todo', ...new Set(products.map((p) => p.category))], [products]);
  const [cat, setCat] = useState('Todo');
  const fileRef = useRef<HTMLInputElement>(null);
  const items = cat === 'Todo' ? products : products.filter((p) => p.category === cat);

  return (
    <main className="catalog">
      <section className="hero">
        <div>
          <p className="eyebrow">Probador virtual 3D · Beta</p>
          <h1>Pruébatelo antes de comprarlo.</h1>
          <p className="hero-sub">
            Elige una prenda, pulsa <strong>Probar</strong> y mírate con ella puesta en tiempo real. La prenda 3D se genera a
            partir de la foto normal del producto, y la cámara se procesa en tu dispositivo: ninguna imagen sale de él.
          </p>
          <div className="hero-actions">
            <button className="btn btn-primary" onClick={() => onTryOn(products[0], 0)}>
              <IconCamera /> Abrir probador
            </button>
            <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}>
              <IconUpload /> Prueba con la foto de una prenda
            </button>
          </div>
          <p className="hero-note">
            Sirve cualquier foto de producto de una prenda superior, de frente y sobre fondo liso (como las de una tienda
            online).
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadGarment(f);
              e.target.value = '';
            }}
          />
        </div>
      </section>

      <nav className="filters" aria-label="Categorías">
        {categories.map((c) => (
          <button key={c} className={`filter ${c === cat ? 'active' : ''}`} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </nav>

      <section className="grid">
        {items.map((p) => (
          <ProductCard key={p.id} product={p} onOpen={onOpen} onTryOn={onTryOn} />
        ))}
      </section>
    </main>
  );
}

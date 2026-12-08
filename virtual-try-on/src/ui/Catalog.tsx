import { useMemo, useState } from 'react';
import { CATALOG, formatPrice, garmentSpec, type Product } from '../store/catalog';
import { IconCamera } from './icons';
import { Thumbnail } from './Thumbnail';

interface Props {
  onOpen: (p: Product, color: number) => void;
  onTryOn: (p: Product, color: number) => void;
}

function ProductCard({ product, onOpen, onTryOn }: { product: Product } & Props) {
  const [color, setColor] = useState(0);
  return (
    <article className="card">
      <button className="card-media" onClick={() => onOpen(product, color)} aria-label={`Ver ${product.name}`}>
        <Thumbnail spec={garmentSpec(product, color)} alt={product.name} className="card-img" />
        {product.badge && <span className="badge">{product.badge}</span>}
      </button>
      <button className="try-chip" onClick={() => onTryOn(product, color)}>
        <IconCamera width={16} height={16} /> Probar
      </button>
      <div className="card-body">
        <div className="card-row">
          <h3>{product.name}</h3>
          <span className="price">{formatPrice(product.price)}</span>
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

export function Catalog({ onOpen, onTryOn }: Props) {
  const categories = useMemo(() => ['Todo', ...new Set(CATALOG.map((p) => p.category))], []);
  const [cat, setCat] = useState('Todo');
  const items = cat === 'Todo' ? CATALOG : CATALOG.filter((p) => p.category === cat);

  return (
    <main className="catalog">
      <section className="hero">
        <div>
          <p className="eyebrow">Probador virtual 3D · Beta</p>
          <h1>Pruébatelo antes de comprarlo.</h1>
          <p className="hero-sub">
            Elige una prenda, pulsa <strong>Probar</strong> y mírate con ella puesta en tiempo real. La cámara se procesa en tu
            dispositivo: ninguna imagen sale de él.
          </p>
          <button className="btn btn-primary" onClick={() => onTryOn(CATALOG[0], 0)}>
            <IconCamera /> Abrir probador
          </button>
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

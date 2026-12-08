import { useEffect, useRef, useState } from "react";
import { ProductViewer } from "../engine/render/productRenderer";
import { drawScanDebug, type ScanResult } from "../engine/scan/scanGarment";
import { formatPrice, photoUrl, type Product } from "../store/catalog";
import { IconBag, IconCamera, IconClose } from "./icons";
import { useScan } from "./useScan";

interface Props {
  product: Product;
  initialColor: number;
  onClose: () => void;
  onTryOn: (color: number) => void;
  onAddToCart: () => void;
}

type Tab = "photo" | "3d" | "scan";

const METHOD_TEXT: Record<ScanResult["cutout"]["method"], string> = {
  alpha: "transparencia del PNG",
  color: "color del fondo",
  ml: "IA en el dispositivo (prenda del color del fondo)",
};

function Viewer3D({ result }: { result: ScanResult }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<ProductViewer | null>(null);
  useEffect(() => {
    const viewer = new ProductViewer(canvasRef.current!);
    viewerRef.current = viewer;
    return () => viewer.dispose();
  }, []);
  useEffect(() => viewerRef.current?.setGarment(result.garment), [result]);
  return (
    <>
      <canvas ref={canvasRef} />
      <span className="viewer-hint">
        Arrastra para girar · Prenda 3D generada desde la foto
      </span>
    </>
  );
}

function ScanInspector({ result }: { result: ScanResult }) {
  const dbgRef = useRef<HTMLCanvasElement>(null);
  const atlasRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    drawScanDebug(result, dbgRef.current!);
    const holder = atlasRef.current!;
    const atlas = result.atlas.canvas;
    const copy = document.createElement("canvas");
    copy.width = atlas.width;
    copy.height = atlas.height;
    copy.getContext("2d")!.drawImage(atlas, 0, 0);
    holder.replaceChildren(copy);
  }, [result]);
  const s = result.garment.spec;
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <div className="scan-inspector">
      <div className="scan-figures">
        <figure>
          <canvas ref={dbgRef} />
          <figcaption>1 · Recorte y medidas</figcaption>
        </figure>
        <figure>
          <div ref={atlasRef} />
          <figcaption>
            2 · Textura: delantero (foto) + espalda (tela continuada)
          </figcaption>
        </figure>
      </div>
      <dl className="scan-stats">
        <dt>Recorte</dt>
        <dd>{METHOD_TEXT[result.cutout.method]}</dd>
        <dt>Manga</dt>
        <dd>{s.sleeve === 0 ? "sin manga" : `${pct(s.sleeve)} del brazo`}</dd>
        <dt>Largo</dt>
        <dd>{pct(s.length)} hasta la cadera</dd>
        <dt>Bajo</dt>
        <dd>
          {s.shirttail
            ? "curvo (camisa)"
            : s.hemFlare > 0.02
              ? "con vuelo"
              : "recto"}
        </dd>
        <dt>Tiempo</dt>
        <dd>{Math.round(result.ms)} ms</dd>
      </dl>
    </div>
  );
}

export function ProductDetail({
  product,
  initialColor,
  onClose,
  onTryOn,
  onAddToCart,
}: Props) {
  const [color, setColor] = useState(initialColor);
  const [size, setSize] = useState(
    product.sizes.includes("M") ? "M" : product.sizes[0],
  );
  const [tab, setTab] = useState<Tab>("photo");
  const scan = useScan(product, color);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const tabs: [Tab, string][] = [
    ["photo", "Foto"],
    ["3d", "Vista 3D"],
    ["scan", "Cómo se escanea"],
  ];

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={product.name}
      >
        <button
          className="icon-btn sheet-close"
          onClick={onClose}
          aria-label="Cerrar"
        >
          <IconClose />
        </button>
        <div className={`sheet-viewer tab-${tab}`}>
          {tab === "photo" && (
            <img
              className="sheet-photo"
              src={photoUrl(product, color)}
              alt={product.name}
            />
          )}
          {tab !== "photo" && !scan.result && !scan.error && (
            <div className="viewer-status">
              <span className="spinner dark" /> Convirtiendo la foto en prenda
              3D…
            </div>
          )}
          {tab !== "photo" && scan.error && (
            <div className="viewer-status">
              No se pudo escanear: {scan.error}
            </div>
          )}
          {tab === "3d" && scan.result && <Viewer3D result={scan.result} />}
          {tab === "scan" && scan.result && (
            <ScanInspector result={scan.result} />
          )}
          <div className="viewer-tabs" role="tablist">
            {tabs.map(([t, label]) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                className={tab === t ? "active" : ""}
                onClick={() => setTab(t)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="sheet-info">
          <p className="eyebrow">{product.category}</p>
          <h2>{product.name}</h2>
          {product.price > 0 && (
            <p className="price big">{formatPrice(product.price)}</p>
          )}
          <p className="muted">{product.description}</p>

          <p className="label">
            Color: <strong>{product.colorways[color].name}</strong>
          </p>
          <div className="swatches lg">
            {product.colorways.map((c, i) => (
              <button
                key={c.name}
                className={`swatch ${i === color ? "active" : ""}`}
                style={{
                  background: c.accent
                    ? `linear-gradient(135deg, ${c.color} 50%, ${c.accent} 50%)`
                    : c.color,
                }}
                onClick={() => setColor(i)}
                aria-label={c.name}
              />
            ))}
          </div>

          <p className="label">
            Talla ·{" "}
            <span className="muted">Corte {product.fit.toLowerCase()}</span>
          </p>
          <div className="sizes">
            {product.sizes.map((s) => (
              <button
                key={s}
                className={`size ${s === size ? "active" : ""}`}
                onClick={() => setSize(s)}
              >
                {s}
              </button>
            ))}
          </div>

          <button
            className="btn btn-primary wide"
            onClick={() => onTryOn(color)}
          >
            <IconCamera /> Probar en mí
          </button>
          {product.price > 0 && (
            <button className="btn btn-ghost wide" onClick={onAddToCart}>
              <IconBag /> Añadir a la cesta · {size}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

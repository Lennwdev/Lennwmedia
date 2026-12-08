import { useEffect, useRef, useState } from 'react';
import {
  NO_DEBUG,
  TryOnSession,
  type DebugFlags,
  type SessionMetrics,
  type SessionStatus,
  type TryOnSource,
} from '../engine/tryOnSession';
import { formatPrice, photoUrl, type Product } from '../store/catalog';
import { IconBag, IconCamera, IconClose, IconDownload, IconFlip, IconLayers, IconShare, IconShield, IconUpload } from './icons';
import { useScan } from './useScan';

interface Props {
  products: Product[];
  product: Product;
  color: number;
  onChange: (p: Product, color: number) => void;
  onClose: () => void;
  onAddToCart: () => void;
}

const DEBUG_LABELS: [keyof DebugFlags, string, string][] = [
  ['skeleton', 'Esqueleto 3D', 'Puntos del cuerpo coloreados por profundidad y contorno medido'],
  ['bodyMesh', 'Cuerpo 3D', 'Malla del cuerpo que tapa la prenda (manos, cuello, escote)'],
  ['wireframe', 'Malla de la prenda', 'Geometría de la prenda reconstruida en cada fotograma'],
  ['relief', 'Relieve', 'Normales de superficie: muestra el volumen 3D'],
  ['mask', 'Silueta', 'Segmentación persona / fondo'],
];

// Dentro de un iframe aislado (p. ej. una vista previa) el navegador bloquea la cámara.
const EMBEDDED = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

const PHASE_TEXT: Record<string, string> = {
  'loading-model': 'Cargando el modelo de cuerpo 3D…',
  'starting-source': 'Iniciando la cámara…',
};

export function TryOn({ products, product, color, onChange, onClose, onAddToCart }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<TryOnSession | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<SessionStatus>({ phase: 'idle' });
  const [metrics, setMetrics] = useState<SessionMetrics | null>(null);
  const [debug, setDebug] = useState<DebugFlags>(NO_DEBUG);
  const [debugOpen, setDebugOpen] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [sourceKind, setSourceKind] = useState<'camera' | 'file' | null>(null);
  const [photo, setPhoto] = useState<{ url: string; blob: Blob } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const session = new TryOnSession(stageRef.current!, { onStatus: setStatus, onMetrics: setMetrics });
    sessionRef.current = session;
    const auto = new URLSearchParams(location.search).get('autostart');
    if (auto === 'camera') start({ kind: 'camera', facingMode: 'user' });
    return () => {
      session.destroy();
      sessionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // La prenda 3D sale de la foto del producto (se escanea una vez y se cachea).
  const scan = useScan(product, color);
  useEffect(() => {
    if (scan.result) sessionRef.current?.setGarment(scan.result.garment);
  }, [scan.result]);
  useEffect(() => {
    if (scan.error) setToast(`No se pudo convertir la foto: ${scan.error}`);
  }, [scan.error]);

  useEffect(() => {
    sessionRef.current?.setDebug(debug);
  }, [debug]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !photo && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, photo]);

  function start(source: TryOnSource) {
    setSourceKind(source.kind);
    sessionRef.current?.start(source);
  }

  function flip() {
    const next = facing === 'user' ? 'environment' : 'user';
    setFacing(next);
    start({ kind: 'camera', facingMode: next });
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) start({ kind: 'file', file });
    e.target.value = '';
  }

  async function capture() {
    try {
      const blob = await sessionRef.current!.capture();
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'No se pudo capturar');
    }
  }

  async function share() {
    if (!photo) return;
    const file = new File([photo.blob], `lnw-${product.id}.jpg`, { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: product.name, text: `¿Qué tal me queda? ${product.name}` }).catch(() => {});
    } else {
      setToast('Tu navegador no permite compartir: usa Descargar');
    }
  }

  function closePhoto() {
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto(null);
  }

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const running = status.phase === 'running';
  const busy = status.phase === 'loading-model' || status.phase === 'starting-source';

  return (
    <div className="tryon">
      <div className="tryon-stage-wrap" ref={stageRef} />

      {/* Barra superior */}
      <header className="tryon-top">
        <button className="icon-btn glass" onClick={onClose} aria-label="Cerrar probador">
          <IconClose />
        </button>
        <div className="tryon-title glass">
          <strong>{product.name}</strong>
          <span>
            {product.colorways[color].name}
            {product.price > 0 && ` · ${formatPrice(product.price)}`}
          </span>
        </div>
        <button
          className={`icon-btn glass ${debugOpen ? 'on' : ''}`}
          onClick={() => setDebugOpen((v) => !v)}
          aria-label="Capas técnicas"
          title="Capas técnicas"
        >
          <IconLayers />
        </button>
      </header>

      {debugOpen && (
        <aside className="debug-panel glass">
          <p className="debug-title">Capas técnicas</p>
          {DEBUG_LABELS.map(([key, label, help]) => (
            <label key={key} className="toggle">
              <input type="checkbox" checked={debug[key]} onChange={(e) => setDebug({ ...debug, [key]: e.target.checked })} />
              <span>
                <strong>{label}</strong>
                <small>{help}</small>
              </span>
            </label>
          ))}
          {metrics && (
            <dl className="metrics">
              <dt>FPS</dt>
              <dd>{metrics.fps.toFixed(0)}</dd>
              <dt>Inferencia</dt>
              <dd>{metrics.inferenceMs.toFixed(1)} ms</dd>
              <dt>Modelo</dt>
              <dd>
                {metrics.model} · {metrics.delegate}
              </dd>
              <dt>Resolución</dt>
              <dd>{metrics.resolution}</dd>
              <dt>Contorno real</dt>
              <dd>{metrics.silhouette ? 'activo' : 'no disponible'}</dd>
            </dl>
          )}
        </aside>
      )}

      {/* Consentimiento y elección de fuente */}
      {status.phase === 'idle' && (
        <div className="tryon-center">
          <div className="consent glass">
            <IconShield width={36} height={36} />
            <h2>{EMBEDDED ? 'Pruébatelo con una foto' : 'Pruébatelo con tu cámara'}</h2>
            <p>
              Detectamos tu postura y la forma de tu torso <strong>en este dispositivo</strong>. Ninguna imagen se envía ni se
              guarda.
            </p>
            <ul>
              <li>Colócate a 1,5–2 m, con el torso a la vista.</li>
              <li>Mejor con buena luz y fondo despejado.</li>
            </ul>
            {EMBEDDED ? (
              <>
                <button className="btn btn-primary wide" onClick={() => fileRef.current?.click()}>
                  <IconUpload /> Subir una foto o vídeo
                </button>
                <p className="note">
                  En esta vista previa el navegador bloquea la cámara. Usa una foto de cuerpo entero o de cintura para arriba, o
                  ejecuta la app en local para probar con la cámara en tiempo real.
                </p>
              </>
            ) : (
              <>
                <button className="btn btn-primary wide" onClick={() => start({ kind: 'camera', facingMode: facing })}>
                  <IconCamera /> Activar cámara
                </button>
                <button className="btn btn-ghost-light wide" onClick={() => fileRef.current?.click()}>
                  <IconUpload /> Subir una foto o vídeo
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {busy && (
        <div className="tryon-center">
          <div className="loader glass">
            <span className="spinner" />
            {PHASE_TEXT[status.phase]}
          </div>
        </div>
      )}

      {status.phase === 'error' && (
        <div className="tryon-center">
          <div className="consent glass">
            <h2>No pudimos empezar</h2>
            <p>{status.message}</p>
            <button className="btn btn-primary wide" onClick={() => start({ kind: 'camera', facingMode: facing })}>
              Reintentar
            </button>
            <button className="btn btn-ghost-light wide" onClick={() => fileRef.current?.click()}>
              <IconUpload /> Subir una foto o vídeo
            </button>
          </div>
        </div>
      )}

      {running && !scan.result && !scan.error && (
        <div className="hint glass">
          <span className="spinner" /> Convirtiendo la foto en prenda 3D…
        </div>
      )}
      {running && scan.result && metrics?.hint && <div className="hint glass">{metrics.hint}</div>}
      {toast && <div className="toast">{toast}</div>}

      {/* Panel inferior: cambiar prenda, color y capturar */}
      <footer className="tryon-bottom" hidden={!running}>
        <div className="rail" role="list">
          {products.map((p) => (
            <button
              key={p.id}
              role="listitem"
              className={`rail-item ${p.id === product.id ? 'active' : ''}`}
              onClick={() => onChange(p, 0)}
              title={p.name}
            >
              <img src={photoUrl(p, p.id === product.id ? color : 0)} alt={p.name} draggable={false} />
            </button>
          ))}
        </div>
        <div className="controls">
          <div className="swatches lg">
            {product.colorways.map((c, i) => (
              <button
                key={c.name}
                className={`swatch ${i === color ? 'active' : ''}`}
                style={{ background: c.accent ? `linear-gradient(135deg, ${c.color} 50%, ${c.accent} 50%)` : c.color }}
                onClick={() => onChange(product, i)}
                aria-label={c.name}
              />
            ))}
          </div>
          <button className="shutter" onClick={capture} disabled={!running} aria-label="Hacer foto" />
          <div className="controls-right">
            <button className="icon-btn glass" onClick={() => fileRef.current?.click()} aria-label="Subir foto o vídeo" title="Subir foto o vídeo">
              <IconUpload />
            </button>
            {sourceKind === 'camera' && (
              <button className="icon-btn glass" onClick={flip} aria-label="Cambiar cámara" title="Cambiar cámara">
                <IconFlip />
              </button>
            )}
          </div>
        </div>
      </footer>

      <input ref={fileRef} type="file" accept="image/*,video/*" hidden onChange={onFile} />

      {photo && (
        <div className="photo-backdrop">
          <div className="photo-card">
            <img src={photo.url} alt="Tu prueba" />
            <div className="photo-actions">
              <a className="btn btn-ghost-light" href={photo.url} download={`lnw-${product.id}.jpg`}>
                <IconDownload /> Descargar
              </a>
              <button className="btn btn-ghost-light" onClick={share}>
                <IconShare /> Compartir
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  onAddToCart();
                  setToast('Añadido a la cesta');
                }}
              >
                <IconBag /> Añadir · {formatPrice(product.price)}
              </button>
            </div>
            <button className="icon-btn glass photo-close" onClick={closePhoto} aria-label="Cerrar foto">
              <IconClose />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

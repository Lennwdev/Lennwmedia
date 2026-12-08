/**
 * Filtro One Euro (Casiez et al., 2012): suaviza el temblor de los puntos del
 * cuerpo cuando la persona está quieta sin añadir retraso cuando se mueve rápido.
 */
class LowPass {
  private y = 0;
  private initialized = false;

  filter(x: number, alpha: number): number {
    if (!this.initialized) {
      this.y = x;
      this.initialized = true;
      return x;
    }
    this.y = alpha * x + (1 - alpha) * this.y;
    return this.y;
  }

  last(): number {
    return this.y;
  }

  reset(): void {
    this.initialized = false;
  }
}

const alphaFor = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuroFilter {
  private x = new LowPass();
  private dx = new LowPass();
  private lastTime = -1;

  constructor(
    private minCutoff = 1.2,
    private beta = 0.02,
    private dCutoff = 1.0,
  ) {}

  filter(value: number, timeSec: number): number {
    const first = this.lastTime < 0;
    const dt = first ? 1 / 30 : Math.max(1e-3, timeSec - this.lastTime);
    this.lastTime = timeSec;
    const derivative = first ? 0 : (value - this.x.last()) / dt;
    const edx = this.dx.filter(derivative, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.x.filter(value, alphaFor(cutoff, dt));
  }

  reset(): void {
    this.x.reset();
    this.dx.reset();
    this.lastTime = -1;
  }
}

/** Banco de filtros para N puntos 3D. */
export class PointFilterBank {
  private filters: OneEuroFilter[];

  constructor(count: number, minCutoff = 1.2, beta = 0.02) {
    this.filters = Array.from({ length: count * 3 }, () => new OneEuroFilter(minCutoff, beta));
  }

  apply(points: Float32Array, timeSec: number): void {
    for (let i = 0; i < points.length; i++) {
      points[i] = this.filters[i].filter(points[i], timeSec);
    }
  }

  reset(): void {
    this.filters.forEach((f) => f.reset());
  }
}

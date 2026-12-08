import * as THREE from 'three';
import type { ArmFrame, BodyFrame } from '../body';
import { gridIndex, makeDynamicGeometry, ringThetas, sweepTube, TorsoShape, tubeUVs } from './geometry';

const ROWS = 20;
const COLS = 32;
const ARM_ROWS = 14;
const ARM_COLS = 14;

/**
 * Cuerpo 3D invisible que solo escribe profundidad (oclusor).
 *
 * Gracias a él: por el escote se ve la piel del vídeo y no el interior de la
 * espalda de la prenda; una mano o un antebrazo por delante del torso tapan la
 * camiseta; la barbilla queda por delante del cuello. En modo depuración se
 * muestra como malla de relieve.
 */
export class BodyProxy {
  readonly group = new THREE.Group();
  private shape = new TorsoShape();
  private torso: THREE.Mesh;
  private neck: THREE.Mesh;
  private arms: THREE.Mesh[] = [];
  private head: THREE.Mesh;
  private hands: THREE.Mesh[] = [];
  private occluderMat = new THREE.MeshBasicMaterial({ colorWrite: false });
  private debugMat = new THREE.MeshNormalMaterial({ transparent: true, opacity: 0.55 });

  constructor() {
    const torsoUV = new Float32Array(ROWS * (COLS + 1) * 2);
    this.torso = this.addMesh(makeDynamicGeometry(ROWS * (COLS + 1), gridIndex(ROWS, COLS), torsoUV));
    this.neck = this.addMesh(makeDynamicGeometry(6 * 13, gridIndex(6, 12), tubeUVs(6, 12)));
    for (let i = 0; i < 2; i++) {
      this.arms.push(this.addMesh(makeDynamicGeometry(ARM_ROWS * (ARM_COLS + 1), gridIndex(ARM_ROWS, ARM_COLS), tubeUVs(ARM_ROWS, ARM_COLS))));
      this.hands.push(this.addMesh(new THREE.SphereGeometry(1, 16, 12)));
    }
    this.head = this.addMesh(new THREE.SphereGeometry(1, 24, 18));
    this.setDebugVisible(false);
  }

  private addMesh(g: THREE.BufferGeometry): THREE.Mesh {
    const m = new THREE.Mesh(g, this.occluderMat);
    m.frustumCulled = false;
    m.renderOrder = -1; // se dibuja antes que la prenda
    this.group.add(m);
    return m;
  }

  setDebugVisible(on: boolean): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = on ? this.debugMat : this.occluderMat;
    });
  }

  update(body: BodyFrame): void {
    const sw = body.shoulderWidth;
    this.shape.configure(body, {
      ease: 0,
      hemFlare: 0,
      dropShoulder: 0,
      length: 1.25,
      ribbedBands: false,
      scale: 0.9,
      useSilhouette: true,
    });

    const tAttr = this.torso.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = tAttr.array as Float32Array;
    const p = new THREE.Vector3();
    let k = 0;
    for (let i = 0; i < ROWS; i++) {
      // Empezamos algo por debajo del cuello para no tapar la prenda en el escote.
      const sigma = 0.08 + (i / (ROWS - 1)) * 0.92;
      for (let j = 0; j <= COLS; j++) {
        this.shape.eval(j / COLS, sigma, p);
        arr[k++] = p.x;
        arr[k++] = p.y;
        arr[k++] = p.z;
      }
    }
    tAttr.needsUpdate = true;
    this.torso.geometry.computeVertexNormals();

    // Cuello.
    const neckBase = body.shoulderMid.clone().addScaledVector(body.up, sw * 0.12).addScaledVector(body.fwdTop, -sw * 0.04);
    const neckTop = body.head.clone().addScaledVector(body.up, -body.headRadius * 0.35);
    const neckCurve = new THREE.LineCurve3(neckBase, neckTop);
    const nAttr = this.neck.geometry.getAttribute('position') as THREE.BufferAttribute;
    sweepTube(neckCurve, 6, ringThetas(12), () => sw * 0.16, body.fwdTop, nAttr.array as Float32Array);
    nAttr.needsUpdate = true;
    this.neck.geometry.computeVertexNormals();

    this.head.position.copy(body.head);
    this.head.scale.set(body.headRadius * 0.9, body.headRadius * 1.15, body.headRadius);

    this.updateArm(0, body.left, sw);
    this.updateArm(1, body.right, sw);
  }

  private updateArm(i: number, arm: ArmFrame, sw: number): void {
    const curve = new THREE.CatmullRomCurve3([arm.shoulder, arm.elbow, arm.wrist], false, 'centripetal');
    const attr = this.arms[i].geometry.getAttribute('position') as THREE.BufferAttribute;
    const radius = (row: number) => {
      const along = row / (ARM_ROWS - 1);
      return along < 0.5 ? THREE.MathUtils.lerp(sw * 0.13, sw * 0.09, along * 2) : THREE.MathUtils.lerp(sw * 0.09, sw * 0.065, (along - 0.5) * 2);
    };
    sweepTube(curve, ARM_ROWS, ringThetas(ARM_COLS), radius, new THREE.Vector3(0, 0, 1), attr.array as Float32Array);
    attr.needsUpdate = true;
    this.arms[i].geometry.computeVertexNormals();
    this.hands[i].position.copy(arm.hand);
    this.hands[i].scale.setScalar(arm.handRadius);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.occluderMat.dispose();
    this.debugMat.dispose();
  }
}

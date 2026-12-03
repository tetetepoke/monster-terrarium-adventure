import * as THREE from 'three';

/**
 * 島をマス目に分けたインスタンス描画。
 * 1つの InstancedMesh に島じゅうの木や草を入れると、カメラの後ろや影の範囲の外にあっても毎回すべて描かれる。
 * マスごとに分けると、見えないマス（視野の外・影のカメラの外）は Three.js が丸ごと飛ばしてくれる。
 */
export class Chunked {
  private meshes: (THREE.InstancedMesh | undefined)[];
  private mats: number[][];
  private cols: number[][];
  private readonly cell: number;
  total = 0;

  constructor(private scene: THREE.Object3D, private geo: THREE.BufferGeometry, private mat: THREE.Material, private span: number, private grid: number,
    private opts: { castShadow?: boolean; receiveShadow?: boolean; color?: boolean } = {}) {
    this.cell = span * 2 / grid;
    const n = grid * grid;
    this.meshes = new Array(n).fill(undefined);
    this.mats = Array.from({ length: n }, () => []);
    this.cols = Array.from({ length: n }, () => []);
  }

  private index(x: number, z: number) {
    const i = Math.min(this.grid - 1, Math.max(0, Math.floor((x + this.span) / this.cell)));
    const j = Math.min(this.grid - 1, Math.max(0, Math.floor((z + this.span) / this.cell)));
    return j * this.grid + i;
  }

  begin() { for (const m of this.mats) m.length = 0; for (const c of this.cols) c.length = 0; }

  push(matrix: THREE.Matrix4, color?: THREE.Color) {
    const e = matrix.elements, k = this.index(e[12], e[14]);
    for (let i = 0; i < 16; i++) this.mats[k].push(e[i]);
    if (this.opts.color) { const c = color ?? WHITE; this.cols[k].push(c.r, c.g, c.b); }
  }

  end() {
    this.total = 0;
    this.mats.forEach((list, k) => {
      const n = list.length / 16;
      this.total += n;
      let mesh = this.meshes[k];
      if (!n) { if (mesh) { mesh.count = 0; mesh.visible = false; } return; }
      if (!mesh || mesh.instanceMatrix.count < n) {
        if (mesh) { this.scene.remove(mesh); mesh.dispose(); }
        let cap = 16; while (cap < n) cap *= 2;
        mesh = new THREE.InstancedMesh(this.geo, this.mat, cap);
        mesh.castShadow = !!this.opts.castShadow; mesh.receiveShadow = !!this.opts.receiveShadow;
        if (this.opts.color) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        this.scene.add(mesh);
        this.meshes[k] = mesh;
      }
      (mesh.instanceMatrix.array as Float32Array).set(list);
      mesh.instanceMatrix.needsUpdate = true;
      if (this.opts.color && mesh.instanceColor) { (mesh.instanceColor.array as Float32Array).set(this.cols[k]); mesh.instanceColor.needsUpdate = true; }
      mesh.count = n; mesh.visible = true;
      mesh.computeBoundingSphere();
    });
  }

  /** 遠いマスを描かない（草のように遠くでは見えない小さなもの用）。 */
  cullFar(focus: THREE.Vector3, range: number) {
    for (const m of this.meshes) {
      if (!m || !m.count || !m.boundingSphere) continue;
      const s = m.boundingSphere;
      m.visible = Math.hypot(s.center.x - focus.x, s.center.z - focus.z) - s.radius < range;
    }
  }

  /** 見えているマスの数（計測用）。 */
  get chunks() { return this.meshes.filter((m) => m?.visible).length; }

  dispose() { for (const m of this.meshes) if (m) { this.scene.remove(m); m.dispose(); } }
}

const WHITE = new THREE.Color(1, 1, 1);

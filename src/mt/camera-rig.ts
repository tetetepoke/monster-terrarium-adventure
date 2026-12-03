// 観察カメラ（Google Earth や 3D モデルビューアのような操作）。
// 1本指：見ている場所を中心に回転（左右で360度、上下で俯瞰〜地上近く）。2本指：平行移動とピンチで拡大縮小（挟んだ場所が中心）。
// ダブルタップ：地面や物はその場所へ滑らかに移動、動物はその個体を追尾。手で操作すると追尾は解除。
// 操作は「目標の状態」を変え、描画する状態はそれを滑らかに追う。指を離した後は慣性で少し動き続ける。
import * as T from 'three';

export type Ground = {
  half: number;
  height(x: number, z: number): number;
  obstacles: { x: number; z: number; radius: number; height: number; type: string }[];
};
export type View = { target: T.Vector3; distance: number; azimuth: number; pitch: number };

/** 俯瞰（真上近く）から地上近く（動物の目線）までの角度。 */
export const PITCH_MIN = .035, PITCH_MAX = 1.47;
/** いちばん近づいたときの距離（m）。 */
export const DISTANCE_MIN = .55;
export const distanceMax = (half: number) => half * 3.4;
/** 拡大率に応じた回転の感度（ラジアン/ピクセル）。近いほど細かく動く。 */
export const rotateGain = (distance: number, half: number) => .0062 * (.5 + .5 * Math.sqrt(Math.min(1, distance / distanceMax(half))));

/** 初期視点。 */
export function homeView(half: number, aspect: number): View {
  return { target: new T.Vector3(0, -.25, 0), distance: half * (aspect < 1 ? 3.12 : 2.57), azimuth: .42, pitch: .82 };
}
/** 視点の位置（目標点のまわりの球面座標）。 */
export function eyeOf(v: View, out = new T.Vector3()) {
  return out.set(v.target.x + Math.sin(v.azimuth) * Math.cos(v.pitch) * v.distance,
    v.target.y + Math.sin(v.pitch) * v.distance, v.target.z + Math.cos(v.azimuth) * Math.cos(v.pitch) * v.distance);
}
/** 視線と地形の交点（見つからなければ undefined）。 */
export function pickGround(ground: Ground, ray: T.Ray): T.Vector3 | undefined {
  const p = new T.Vector3(), limit = ground.half * 8;
  const above = (q: T.Vector3) => q.y - Math.max(Math.hypot(q.x, q.z) <= ground.half ? ground.height(q.x, q.z) : -4.2, -.02);
  let prev = 0, step = Math.max(.05, ground.half * .01);
  let last = above(ray.at(0, p));
  for (let t = step; t < limit; t += step) {
    ray.at(t, p);
    const now = above(p);
    if (now <= 0 && last > 0) {
      let a = prev, b = t;
      for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (above(ray.at(m, p)) > 0) a = m; else b = m; }
      return ray.at(b, p).clone();
    }
    prev = t; last = now;
    if (t > ground.half * 2) step = Math.max(step, ground.half * .03);
  }
  return undefined;
}
/** 視点を地面・水面・岩・木の中に入らないよう押し出す。 */
export function keepClear(ground: Ground, eye: T.Vector3) {
  const r = Math.hypot(eye.x, eye.z);
  const floor = r <= ground.half + .3 ? Math.max(ground.height(eye.x, eye.z), 0) + .16 : -2;
  if (eye.y < floor) eye.y = floor;
  for (const o of ground.obstacles) {
    const dx = eye.x - o.x, dz = eye.z - o.z, d = Math.hypot(dx, dz), base = ground.height(o.x, o.z);
    if (o.type === 'tree') {
      // 幹の中には入らない（葉は手前で半透明になるので通り抜けてよい）。
      const trunk = .32;
      if (d < trunk && eye.y < base + o.height * .55) {
        const s = trunk / Math.max(d, 1e-3); eye.x = o.x + dx * s; eye.z = o.z + dz * s;
      }
    } else if (d < o.radius + .14 && eye.y < base + o.height * .8 + .14) eye.y = base + o.height * .8 + .14;
  }
  return eye;
}
/** 角度の差を -π〜π に。 */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export type RigOptions = {
  ground: () => Ground;
  /** 画面上の点に動物がいれば、その個体のID。 */
  pickCreature: (x: number, y: number) => number | undefined;
  /** 追尾中の個体の位置（いなくなれば undefined）。 */
  creatureAt: (id: number) => T.Vector3 | undefined;
  onFollow?: (id: number | undefined) => void;
  onActivity?: () => void;
};

export function makeRig(canvas: HTMLCanvasElement, camera: T.PerspectiveCamera, options: RigOptions) {
  let half = options.ground().half;
  const home = () => homeView(options.ground().half, camera.aspect);
  const goal: View = home(), shown: View = home();
  const velocity = { azimuth: 0, pitch: 0, x: 0, z: 0, zoom: 0 };
  let following: number | undefined, flying = false, lastInput = performance.now();
  const pointers = new Map<number, { x: number; y: number; startX: number; startY: number; at: number; button: number }>();
  let lastTap: { x: number; y: number; at: number } | undefined;
  const raycaster = new T.Raycaster(), ndc = new T.Vector2(), plane = new T.Plane(new T.Vector3(0, 1, 0), 0);

  function rayAt(x: number, y: number) {
    const rect = canvas.getBoundingClientRect();
    ndc.set((x - rect.left) / rect.width * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray;
  }
  /** 目標点の高さの水平面上の点（平行移動に使う。地形の起伏で揺れない）。 */
  function onPlane(x: number, y: number) {
    plane.constant = -goal.target.y;
    const ray = rayAt(x, y), hit = new T.Vector3();
    // 地平線より上を指したときは、遠くの点で代用して移動量を抑える。
    if (ray.direction.y > -.04) { ray.direction.y = -.04; ray.direction.normalize(); }
    return ray.intersectPlane(plane, hit) ?? undefined;
  }
  function manual() {
    lastInput = performance.now(); flying = false; options.onActivity?.();
    if (following !== undefined) { following = undefined; options.onFollow?.(undefined); }
  }
  function rotate(dx: number, dy: number, dt: number) {
    const k = rotateGain(goal.distance, half);
    goal.azimuth -= dx * k;
    goal.pitch = T.MathUtils.clamp(goal.pitch + dy * k * .85, PITCH_MIN, PITCH_MAX);
    if (dt > 0) { velocity.azimuth = T.MathUtils.lerp(velocity.azimuth, -dx * k / dt, .5); velocity.pitch = T.MathUtils.lerp(velocity.pitch, dy * k * .85 / dt, .5); }
  }
  function pan(x0: number, y0: number, x1: number, y1: number, dt: number) {
    const a = onPlane(x0, y0), b = onPlane(x1, y1);
    if (!a || !b) return;
    const dx = a.x - b.x, dz = a.z - b.z;
    goal.target.x += dx; goal.target.z += dz;
    if (dt > 0) { velocity.x = T.MathUtils.lerp(velocity.x, dx / dt, .5); velocity.z = T.MathUtils.lerp(velocity.z, dz / dt, .5); }
  }
  /** 画面上の点を中心に拡大縮小（scale < 1 で近づく）。 */
  function zoomAt(x: number, y: number, scale: number) {
    const next = T.MathUtils.clamp(goal.distance * scale, DISTANCE_MIN, distanceMax(half));
    const s = next / goal.distance;
    if (Math.abs(s - 1) < 1e-4) return;
    const anchor = pickGround(options.ground(), rayAt(x, y).clone()) ?? onPlane(x, y);
    goal.distance = next;
    if (anchor) {
      // 挟んだ場所が画面上で動かないよう、目標点をその場所へ向けて寄せる（または離す）。
      goal.target.x = anchor.x + (goal.target.x - anchor.x) * s;
      goal.target.z = anchor.z + (goal.target.z - anchor.z) * s;
      goal.target.y = anchor.y + (goal.target.y - anchor.y) * s;
    }
  }
  function flyTo(point: T.Vector3, closer = true) {
    flying = true;
    goal.target.copy(point);
    if (closer) goal.distance = T.MathUtils.clamp(Math.min(goal.distance, half * .9), DISTANCE_MIN * 3, distanceMax(half));
  }
  function doubleTap(x: number, y: number) {
    const id = options.pickCreature(x, y);
    if (id !== undefined) {
      following = id; flying = true; options.onFollow?.(id);
      goal.distance = T.MathUtils.clamp(Math.min(goal.distance, half * .55), DISTANCE_MIN * 4, distanceMax(half));
      if (goal.pitch > 1.05) goal.pitch = .75;
      return;
    }
    if (following !== undefined) { following = undefined; options.onFollow?.(undefined); }
    const hit = pickGround(options.ground(), rayAt(x, y).clone());
    if (hit) flyTo(hit);
  }

  let moved = 0, lastMove = performance.now();
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (pointers.size >= 2) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 合成イベントなど、捕捉できない場合も操作は続ける */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, at: performance.now(), button: e.button });
    // 指の本数が変わったら慣性を止め、基準を取り直す（操作が切り替わるときの飛びを防ぐ）。
    velocity.azimuth = velocity.pitch = velocity.x = velocity.z = velocity.zoom = 0;
    moved = 0; lastMove = performance.now(); lastInput = performance.now(); options.onActivity?.();
  });
  const release = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    const now = performance.now();
    // 指を止めてから離したときは慣性をつけない。
    if (now - lastMove > 90) velocity.azimuth = velocity.pitch = velocity.x = velocity.z = 0;
    if (pointers.size > 0) { velocity.azimuth = velocity.pitch = velocity.x = velocity.z = 0; return; }
    // タップ判定（短く、ほとんど動かさない）。2回続けばダブルタップ。
    if (e.type === 'pointerup' && now - p.at < 350 && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 12 && moved < 14) {
      if (lastTap && now - lastTap.at < 450 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
        lastTap = undefined; doubleTap(e.clientX, e.clientY);
      } else lastTap = { x: e.clientX, y: e.clientY, at: now };
    }
  };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const now = performance.now(), dt = Math.max(.008, (now - lastMove) / 1000);
    const x = e.clientX, y = e.clientY, dx = x - p.x, dy = y - p.y;
    if (!dx && !dy) return;
    moved += Math.hypot(dx, dy);
    if (moved < 4 && pointers.size === 1) { p.x = x; p.y = y; return; }
    manual();
    if (pointers.size === 1) {
      // マウスの右ボタン・Shift・Ctrl のドラッグは平行移動（PC向け）。
      if (p.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey) pan(p.x, p.y, x, y, dt);
      else rotate(dx, dy, dt);
    } else {
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const cx0 = (p.x + other.x) / 2, cy0 = (p.y + other.y) / 2, cx1 = (x + other.x) / 2, cy1 = (y + other.y) / 2;
        const span0 = Math.max(10, Math.hypot(p.x - other.x, p.y - other.y)), span1 = Math.max(10, Math.hypot(x - other.x, y - other.y));
        pan(cx0, cy0, cx1, cy1, dt);
        zoomAt(cx1, cy1, span0 / span1);
      }
    }
    p.x = x; p.y = y; lastMove = now;
  }, { passive: false });
  canvas.addEventListener('wheel', e => {
    e.preventDefault(); manual();
    zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * (e.ctrlKey ? .01 : .0015)));
  }, { passive: false });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('dblclick', e => e.preventDefault());

  const eye = new T.Vector3();
  return {
    goal, shown,
    get following() { return following; },
    /** 最後に手で操作してからの時間（ミリ秒）。 */
    idle: () => performance.now() - lastInput,
    reset() { manual(); flying = true; const h = home(); goal.target.copy(h.target); goal.distance = h.distance; goal.pitch = h.pitch; goal.azimuth = shown.azimuth + wrap(h.azimuth - shown.azimuth); },
    flyTo, follow(id: number | undefined) { following = id; flying = id !== undefined; options.onFollow?.(id); },
    /** 自動の巡回：ゆっくり回る。 */
    drift(dt: number) { goal.azimuth += dt * .045; },
    /** 毎フレーム：慣性、追尾、範囲の制限、補間、めり込み防止を行い、カメラを置く。戻り値は注視点。 */
    update(dt: number, preview: number) {
      const ground = options.ground(); half = ground.half;
      const touching = pointers.size > 0;
      if (!touching) {
        const decay = Math.exp(-dt * 4.2);
        goal.azimuth += velocity.azimuth * dt; goal.pitch = T.MathUtils.clamp(goal.pitch + velocity.pitch * dt, PITCH_MIN, PITCH_MAX);
        goal.target.x += velocity.x * dt; goal.target.z += velocity.z * dt;
        velocity.azimuth *= decay; velocity.pitch *= decay; velocity.x *= decay; velocity.z *= decay;
      }
      if (following !== undefined) {
        const at = options.creatureAt(following);
        if (at) goal.target.copy(at);
        else { following = undefined; options.onFollow?.(undefined); }
      }
      // 見ている場所は島の上（少し外まで）に限り、高さは地面（水面）に合わせる。
      const r = Math.hypot(goal.target.x, goal.target.z), edge = half * 1.02;
      if (r > edge) { goal.target.x *= edge / r; goal.target.z *= edge / r; }
      if (following === undefined) {
        const floor = r < half ? Math.max(ground.height(goal.target.x, goal.target.z), 0) : -.25;
        goal.target.y += (floor - goal.target.y) * Math.min(1, dt * 6);
      }
      goal.distance = T.MathUtils.clamp(goal.distance, DISTANCE_MIN, distanceMax(half));
      // 補間：手で操作中は素早く、移動や追尾はゆっくり滑らかに。
      const rate = touching ? 16 : flying ? 3.6 : following !== undefined ? 5 : 10;
      const k = 1 - Math.exp(-dt * rate);
      shown.target.lerp(goal.target, k);
      shown.distance += (goal.distance - shown.distance) * k;
      shown.azimuth += wrap(goal.azimuth - shown.azimuth) * k;
      shown.pitch += (goal.pitch - shown.pitch) * k;
      if (flying && shown.target.distanceTo(goal.target) < .02 && Math.abs(goal.distance - shown.distance) < .02) flying = following !== undefined;
      // 近づくほど注視点を少し持ち上げ、地上近くでは動物の目線の高さで見る。
      const look = shown.target.clone();
      look.y += .25 * (1 - Math.min(1, shown.distance / 6));
      eyeOf({ ...shown, target: look }, eye);
      // 世界を創る前のプレビューでは、設定画面を避けて島をずらして見せる。
      if (preview) {
        const right = new T.Vector3(Math.cos(shown.azimuth), 0, -Math.sin(shown.azimuth));
        const shift = camera.aspect >= 1 ? half * .49 : 0;
        eye.addScaledVector(right, -shift * preview); look.addScaledVector(right, -shift * preview);
        if (camera.aspect < 1) { const dz = half * .53 * preview; eye.z += dz; look.z += dz; look.y += dz * .55; eye.y += dz * .55; }
      }
      keepClear(ground, eye);
      camera.position.copy(eye); camera.lookAt(look);
      return look;
    },
  };
}
export type Rig = ReturnType<typeof makeRig>;

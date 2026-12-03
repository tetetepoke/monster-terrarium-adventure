// ミニマップ：島の地図（高さの色分け・水・川・崖）、主人公の位置と向き、近くの生き物、集落。
// タップで大きな地図に切り替える。地図の絵は世界を組み立てたときに一度だけ描く。
import type { State } from '../mt/ecosystem';
import type { AdventureGround } from './ground';
import { HORIZONTAL as S } from './scale';

/** 小さな地図に映す範囲（主人公からの半径、m）と、生き物を映す距離。 */
const NEAR = 70, SENSE = 55;

export function minimap(box: HTMLElement) {
  const small = document.createElement('canvas');
  small.width = small.height = 220;
  box.append(small);
  const base = document.createElement('canvas');
  base.width = base.height = 512;
  let ground: AdventureGround | undefined;
  let span = 1;
  let expanded = false;
  box.addEventListener('click', () => { expanded = !expanded; box.classList.toggle('expanded', expanded); });

  function draw(g: AdventureGround) {
    ground = g;
    span = g.limitRadius;
    const ctx = base.getContext('2d')!;
    const img = ctx.createImageData(base.width, base.height);
    for (let j = 0; j < base.height; j++) for (let i = 0; i < base.width; i++) {
      const x = (i / base.width * 2 - 1) * span, z = (j / base.height * 2 - 1) * span;
      const h = g.heightAt(x, z), w = g.waterAt(x, z);
      let r: number, gg: number, b: number;
      if (w !== null) { const deep = Math.min(1, (w - h) / 6); r = 52 - deep * 20; gg = 124 - deep * 40; b = 128 - deep * 20; }
      else if (h < 1.5) { r = 176; gg = 172; b = 122; }
      else {
        const k = Math.min(1, h / 30);
        r = 98 + k * 70; gg = 136 + k * 30; b = 82 + k * 60;
        const cliff = g.cliffAt(x, z);
        if (cliff > .2) { r = r * .6 + 40; gg = gg * .6 + 40; b = b * .6 + 40; }
      }
      // 等高線（崖の段ごと）
      if (w === null && Math.abs((h % 6) - 6) < .18) { r *= .82; gg *= .82; b *= .82; }
      const o = (j * base.width + i) * 4;
      img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  /** 主人公の位置（m）・向き（ラジアン）・カメラの向きで描き直す。 */
  function update(state: State, px: number, pz: number, facing: number, camYaw: number, marks: { x: number; z: number }[] = []) {
    if (!ground) return;
    const ctx = small.getContext('2d')!;
    const W = small.width, mid = W / 2;
    const view = expanded ? span : NEAR;
    const scale = W / (view * 2);
    const cx = expanded ? 0 : px, cz = expanded ? 0 : pz;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath(); ctx.arc(mid, mid, mid - 2, 0, Math.PI * 2); if (!expanded) ctx.clip();
    // 地図（北が上）
    const bs = base.width / (span * 2);
    ctx.drawImage(base, (cx - view + span) * bs, (cz - view + span) * bs, view * 2 * bs, view * 2 * bs, 0, 0, W, W);
    const toX = (x: number) => mid + (x - cx) * scale, toY = (z: number) => mid + (z - cz) * scale;
    // 集落の火
    for (const t of state.settlements ?? []) {
      if (t.abandoned !== undefined) continue;
      ctx.fillStyle = '#ffb054';
      ctx.beginPath(); ctx.arc(toX(t.x * S), toY(t.z * S), expanded ? 4 : 5, 0, Math.PI * 2); ctx.fill();
    }
    // 近くの生き物（気配）
    ctx.fillStyle = '#fff6dc';
    for (const c of state.creatures) {
      const x = c.x * S, z = c.z * S;
      if (Math.hypot(x - px, z - pz) > SENSE) continue;
      ctx.globalAlpha = c.genes.diet === 'meat' ? 1 : .75;
      ctx.fillStyle = c.genes.diet === 'meat' ? '#ff8a6a' : '#fff6dc';
      ctx.beginPath(); ctx.arc(toX(x), toY(z), 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 依頼の目印
    ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center';
    for (const m of marks) { ctx.fillStyle = '#ffd66b'; ctx.strokeStyle = '#2a1d0c'; ctx.lineWidth = 3; ctx.strokeText('?', toX(m.x), toY(m.z) + 5); ctx.fillText('?', toX(m.x), toY(m.z) + 5); }
    // カメラの向いている範囲
    const ex = toX(px), ey = toY(pz);
    // カメラの前方は地図上で (-sin yaw, -cos yaw)。canvas の角度は +x から +y（南）回り。
    const look = Math.atan2(-Math.cos(camYaw), -Math.sin(camYaw));
    ctx.fillStyle = '#ffffff22';
    ctx.beginPath(); ctx.moveTo(ex, ey);
    ctx.arc(ex, ey, expanded ? 26 : 46, look - .55, look + .55); ctx.closePath(); ctx.fill();
    // 主人公（向きの矢印）
    ctx.translate(ex, ey); ctx.rotate(Math.PI - facing);
    ctx.fillStyle = '#d5e5a5'; ctx.strokeStyle = '#17221a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(0, 3); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // 北の印
    ctx.fillStyle = '#f4f8e5'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('N', mid, 18);
  }

  return { draw, update, get expanded() { return expanded; } };
}

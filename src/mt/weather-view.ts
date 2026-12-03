// 天候と植物の描画。シミュレーションには関与せず、環境（environment.ts）と植物の状態を見た目に反映するだけ。
import * as T from 'three';
import type { Environment } from './environment';
import type { Food } from './ecosystem';

/** 雨と雪の粒。島の上空に固定数の粒を置き、落下はシェーダーで動かすため毎フレームの更新は不要。 */
export function precipitation(radius: number) {
  const count = 1400, height = 15;
  const positions = new Float32Array(count * 3), seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius * 1.05;
    positions.set([Math.cos(a) * r, Math.random() * height, Math.sin(a) * r], i * 3);
    seeds[i] = Math.random();
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
  geometry.setAttribute('seed', new T.BufferAttribute(seeds, 1));
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 }, speed: { value: 9 }, size: { value: 2 }, opacity: { value: 0 }, color: { value: new T.Color(0xcfe3ea) }, drift: { value: 0 }, pixel: { value: 1 } },
    vertexShader: `attribute float seed; uniform float time, speed, size, drift, pixel; varying float fade;
      void main(){
        vec3 p=position;
        p.y=mod(p.y-time*speed*(.75+seed*.5),${height.toFixed(1)})-1.;
        p.x+=sin(time*.9+seed*31.)*drift; p.z+=cos(time*.7+seed*17.)*drift;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=size*pixel*(30./-mv.z);
        fade=smoothstep(-1.,.5,p.y);
      }`,
    fragmentShader: `uniform vec3 color; uniform float opacity, drift; varying float fade;
      void main(){
        vec2 q=gl_PointCoord-.5;
        float shape=drift>0.? 1.-smoothstep(.2,.5,length(q)) : (1.-smoothstep(.04,.12,abs(q.x)))*(1.-smoothstep(.3,.5,abs(q.y)));
        if(shape<.02)discard;
        gl_FragColor=vec4(color,shape*opacity*fade);
      }`,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false; points.renderOrder = 3; points.visible = false;
  return {
    points,
    update(env: Environment, time: number, light: number, pixelRatio: number) {
      const amount = Math.max(env.rain, env.snow);
      points.visible = amount > .03;
      if (!points.visible) return;
      const u = material.uniforms, snowing = env.snow > env.rain;
      u.time.value = time; u.pixel.value = pixelRatio;
      u.speed.value = snowing ? 1.1 : 10 + env.storm * 4;
      u.size.value = snowing ? 2.6 : 4.2;
      u.drift.value = snowing ? .35 : 0;
      u.opacity.value = amount * (snowing ? .85 : .8) * (.45 + light * .55);
      (u.color.value as T.Color).set(snowing ? 0xf4f8fb : 0xbfd6df);
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

/** 食料になる植物の茂み。実りの量で大きさと色が変わり、季節で紅葉し雪をかぶる。 */
export function plantBushes(capacity: number) {
  const geometry = new T.IcosahedronGeometry(1, 0);
  const material = new T.MeshStandardMaterial({ roughness: 1, flatShading: true });
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.count = 0; mesh.frustumCulled = false;
  const dummy = new T.Object3D(), color = new T.Color();
  const lush = new T.Color(0x5f9a45), dry = new T.Color(0xa59a5c), fall = new T.Color(0xc0763a), snow = new T.Color(0xe8eef0), berry = new T.Color(0xc0574f), algae = new T.Color(0x3f8a6a);
  return {
    mesh,
    update(food: Food[], height: (x: number, z: number) => number, env: Environment) {
      const n = Math.min(capacity, food.length);
      for (let i = 0; i < n; i++) {
        const f = food[i];
        const grown = Math.min(1, (f.age ?? 300) / 120);
        const s = (.1 + .26 * f.amount) * (.35 + .65 * grown);
        if (f.water) { dummy.position.set(f.x, .015, f.z); dummy.scale.set(s * 1.6, s * .18, s * 1.6); }
        else { dummy.position.set(f.x, height(f.x, f.z) + s * .55, f.z); dummy.scale.set(s * 1.15, s, s * 1.15); }
        dummy.rotation.set(0, (f.x * 3.7 + f.z * 1.3) % 6.28, 0);
        dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
        if (f.water) color.copy(algae).lerp(dry, 1 - Math.min(1, f.amount * 1.5));
        else color.copy(dry).lerp(lush, Math.min(1, f.amount * 1.3)).lerp(fall, env.autumn * .7).lerp(snow, env.snowCover * .75);
        if (!f.water && f.amount > .85 && env.snowCover < .3) color.lerp(berry, .25);
        mesh.setColorAt(i, color);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}

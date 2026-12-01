import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three/webgpu";
import { Fn, cameraPosition, dot, exp, length, max, mix, normalWorld, normalize, positionWorld, pow, reflect, smoothstep, vec3, vec4 } from "three/tsl";
import { sound } from "../audio/sound";
import { useDispose } from "./dispose";
import { environment, sky } from "./backdrop";
import { eco, pulseUniforms } from "./eco";
import type { Look, QualityTier } from "./versions";
import { mulberry32, type Web } from "./web";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type Drop = {
  seg: number;
  t: number;
  r: number;
  grow: number;
  falling: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  wait: number;
};

// 精简露珠数量上限（原版 2400 颗降至 480 颗池，默认缩放下约 110~180 颗精致水珠）
export const dewCap = (tier: QualityTier) => (tier === "high" ? 480 : tier === "medium" ? 360 : 220);

export function bead(web: Web, look: Look, cap: number, seed: number) {
  const random = mulberry32(seed * 7 + 3);
  const list: Drop[] = [];
  const p = web.position;
  const aliveSpiral = web.spiral.filter((s) => web.segments[s]?.alive);
  const pool = aliveSpiral.length > 0 ? aliveSpiral : web.spiral;
  const lengths = pool.map((s) => {
    const seg = web.segments[s];
    return Math.hypot(p[seg.b * 3] - p[seg.a * 3], p[seg.b * 3 + 1] - p[seg.a * 3 + 1]);
  });
  const total = lengths.reduce((a, b) => a + b, 0);
  const want = Math.min(cap, Math.round(total * look.dew * 2));
  const [small, big] = look.dropSize;
  for (let n = 0; n < want; n++) {
    const k = Math.floor(random() * pool.length);
    // 82% 为精致细密小露珠，18% 为醒目饱满大水珠，营造真实微距大小错落感
    const isLarge = random() < 0.18;
    const r = isLarge ? small + (big - small) * (0.56 + random() * 0.44) : small + (big - small) * 0.42 * random() ** 2.1;
    list.push({ seg: pool[k], t: 0.1 + random() * 0.8, r, grow: 1, falling: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wait: 0 });
  }
  web.load.fill(0);
  const initialCount = Math.round(list.length * 0.5);
  for (let i = 0; i < initialCount; i++) {
    const d = list[i];
    const seg = web.segments[d.seg];
    web.load[seg.a] += d.r ** 3 * (1 - d.t);
    web.load[seg.b] += d.r ** 3 * d.t;
  }
  web.weigh();
  return list;
}

export function Dew({ web, drops, look, tier, active }: { web: Web; drops: Drop[]; look: Look; tier: QualityTier; active: boolean }) {
  const cap = dewCap(tier);
  const { mesh, material } = useMemo(() => {
    const geometry = new THREE.IcosahedronGeometry(1, tier === "low" ? 2 : 3);
    const material = new THREE.MeshBasicNodeMaterial();
    material.colorNode = Fn(() => {
      const N = normalize(normalWorld) as any;
      const I = normalize(positionWorld.sub(cameraPosition)) as any;
      const L = sky.toLight as any;

      const bentR = normalize(I.sub(N.mul(1.13))) as any;
      const bentG = normalize(I.sub(N.mul(1.2))) as any;
      const bentB = normalize(I.sub(N.mul(1.28))) as any;
      const seen = vec3(environment(bentR).x, environment(bentG).y, environment(bentB).z) as any;

      const mirrored = environment(reflect(I, N)) as any;
      const facing = max(dot(I.negate(), N), 0) as any;
      const fresnel = pow(facing.oneMinus(), 4) as any;
      let rgb: any = mix(seen.mul(1.12), mirrored, fresnel.mul(0.7).add(0.05));

      rgb = rgb.mul(smoothstep(0.08, 0.52, facing).mul(0.85).add(0.15));

      // 克制聚光焦散强度，保持露珠通透晶莹而不泛白糊屏
      const focusR = pow(max(dot(bentR, L), 0), 150) as any;
      const focusG = pow(max(dot(bentG, L), 0), 170) as any;
      const focusB = pow(max(dot(bentB, L), 0), 195) as any;
      const focus = vec3(focusR, focusG, focusB).mul(4.2) as any;
      const glance = pow(max(dot(reflect(I, N), L), 0), 500).mul(6.5) as any;
      rgb = rgb.add(sky.light.mul(sky.power).mul(focus.add(glance)));

      const d0 = length(positionWorld.sub(pulseUniforms.origin0)) as any;
      const b0 = d0.sub(pulseUniforms.radius0).div(0.16) as any;
      const w0 = exp(b0.mul(b0).negate()).mul(pulseUniforms.power0) as any;

      const d1 = length(positionWorld.sub(pulseUniforms.origin1)) as any;
      const b1 = d1.sub(pulseUniforms.radius1).div(0.16) as any;
      const w1 = exp(b1.mul(b1).negate()).mul(pulseUniforms.power1) as any;

      const pulseTint = pulseUniforms.color0.mul(w0).add(pulseUniforms.color1.mul(w1)).mul(1.25) as any;
      rgb = rgb.add(pulseTint.mul(fresnel.mul(0.85).add(0.35)));

      return vec4(rgb.add(vec3(1, 1, 1).mul(sky.flash.mul(0.45))), 1);
    })() as any;
    const mesh = new THREE.InstancedMesh(geometry, material, cap);
    mesh.frustumCulled = false;
    return { mesh, material };
  }, [tier, cap]);
  useDispose(mesh.geometry, material);

  const scratch = useMemo(
    () => ({
      matrix: new THREE.Matrix4(),
      at: new THREE.Vector3(),
      scale: new THREE.Vector3(),
      quiet: new THREE.Quaternion(),
      weighed: 0
    }),
    []
  );
  const lastDrip = useRef(0);

  useFrame((_, rawDelta) => {
    const visibleCount = Math.min(drops.length, Math.round(drops.length * Math.min(1, Math.max(0, eco.dewScale * 0.5))));
    mesh.count = visibleCount;
    if (!active || visibleCount === 0) return;

    const delta = Math.min(rawDelta, 1 / 20) * eco.timeScale;
    if (!(delta > 0)) return;
    const p = web.position;
    const q = web.previous;
    const { matrix, at, scale, quiet } = scratch;
    const now = performance.now();
    scratch.weighed -= delta;
    const reweigh = scratch.weighed <= 0;
    if (reweigh) {
      scratch.weighed = 0.3;
      web.load.fill(0);
    }

    for (let i = 0; i < visibleCount; i++) {
      const d = drops[i];
      if (d.falling) {
        d.vy -= 3.2 * delta;
        d.x += d.vx * delta;
        d.y += d.vy * delta;
        d.z += d.vz * delta;
        if (d.y < -3.5) {
          d.wait -= delta;
          if (d.wait <= 0) {
            let pickedSeg = -1;
            for (let attempt = 0; attempt < 6; attempt++) {
              const cand = web.spiral[Math.floor(Math.random() * web.spiral.length)];
              if (web.segments[cand]?.alive) {
                pickedSeg = cand;
                break;
              }
            }
            if (pickedSeg >= 0) {
              d.seg = pickedSeg;
              d.t = 0.1 + Math.random() * 0.8;
              d.grow = 0;
              d.falling = false;
            } else {
              d.wait = 1.5;
            }
          }
        }
      }
      const seg = web.segments[d.seg];
      if (!d.falling && seg) {
        d.grow = Math.min(1, d.grow + delta / 6);
        const a = seg.a * 3;
        const b = seg.b * 3;
        const shake = Math.max(web.shaken[seg.a], web.shaken[seg.b]);
        const heavy = d.r / look.dropSize[1];
        const shaken = shake > 0.85 + (1 - heavy) * 1.1 && Math.random() < delta * 6.5;
        const dripped = Math.random() < delta * 0.0028 * heavy ** 4 * (look.air === "neonrain" ? 3.5 : 1);
        if (!seg.alive || (web.time > 1.5 && (shaken || dripped))) {
          d.falling = true;
          d.wait = 2 + Math.random() * 8;
          const dt = 1 / 60;
          d.vx = ((p[a] - q[a]) / dt) * 0.25;
          d.vy = ((p[a + 1] - q[a + 1]) / dt) * 0.25;
          d.vz = ((p[a + 2] - q[a + 2]) / dt) * 0.25;
          if (now - lastDrip.current > 80 && d.r > 0.0045) {
            lastDrip.current = now;
            sound.playDrip(0.08 + d.r * 10, 1.5 - d.r * 45, d.x * 0.4);
          }
        }
        const r = d.r * d.grow;
        d.x = p[a] + (p[b] - p[a]) * d.t;
        d.y = p[a + 1] + (p[b + 1] - p[a + 1]) * d.t - r * 0.55;
        d.z = p[a + 2] + (p[b + 2] - p[a + 2]) * d.t;
        if (reweigh) {
          const v = r * r * r;
          web.load[seg.a] += v * (1 - d.t);
          web.load[seg.b] += v * d.t;
        }
      }
      const r = d.falling && d.y < -3.5 ? 0 : d.r * d.grow;
      at.set(d.x, d.y, d.z);
      const sag = 1.07 + Math.min(0.09, Math.max(0, (d.r - 0.008) * 9));
      const stretch = d.falling ? Math.min(1.5, sag + Math.abs(d.vy) * 0.08) : sag;
      scale.set(r / Math.sqrt(stretch / sag), r * stretch, r / Math.sqrt(stretch / sag));
      mesh.setMatrixAt(i, matrix.compose(at, quiet, scale));
    }
    if (reweigh) web.weigh();
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, visibleCount * 16);
    mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={mesh} />;
}

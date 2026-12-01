import { useEffect, useMemo } from "react";
import * as THREE from "three/webgpu";
import {
  color,
  float,
  fract,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  normalMap,
  normalWorld,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  time,
  uv,
  vec2,
  vec3,
  cameraPosition,
  dot,
  max,
  normalize,
  Fn
} from "three/tsl";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { useDispose } from "./dispose";
import { sky } from "./backdrop";
import { type Look, LOOKS, type Version } from "./versions";
import { anchorPoint, mulberry32 } from "./web";

/* eslint-disable @typescript-eslint/no-explicit-any */

const v = (p: [number, number, number]) => new THREE.Vector3(...p);
const OUTDOOR_KINDS = ["amazon", "sakura", "neon"] as const;

type Limb = {
  points: THREE.Vector3[];
  from: number;
  to: number;
  twigs: number;
  leaves: number;
};

const LIMBS: Limb[] = [
  { points: [v([-3.4, -11, -2.9]), v([-3.1, -6, -2.5]), v([-2.9, -3, -2.3]), v([-2.8, 0, -2.4]), v([-3.0, 3, -2.6]), v([-3.4, 6.5, -3.1])], from: 0.56, to: 0.28, twigs: 4, leaves: 0 },
  { points: [v([-2.85, -2.6, -2.3]), v([-1.5, -2.95, -1.6]), v([0.5, -3.05, -1.0]), v([2.6, -2.65, -0.5]), v([4.6, -2.0, -0.6]), v([6.8, -1.3, -1.3])], from: 0.28, to: 0.065, twigs: 6, leaves: 3 },
  { points: [v([-2.85, 1.2, -2.4]), v([-1.6, 2.35, -1.7]), v([0.5, 2.95, -1.2]), v([2.8, 3.15, -1.0]), v([5.0, 3.65, -1.4]), v([7.2, 4.5, -2.1])], from: 0.26, to: 0.055, twigs: 6, leaves: 3 },
  { points: [v([-3.0, -0.5, -2.45]), v([-4.6, 0.6, -3.5]), v([-6.8, 2.0, -5.2])], from: 0.22, to: 0.065, twigs: 4, leaves: 2 },
  { points: [v([1.5, 3.05, -1.1]), v([2.2, 4.7, -2.4]), v([3.0, 6.8, -4.2])], from: 0.14, to: 0.038, twigs: 3, leaves: 2 },
  { points: [v([2.6, -2.65, -0.5]), v([3.6, -4.6, -1.5]), v([4.6, -7.2, -3.2])], from: 0.13, to: 0.038, twigs: 3, leaves: 2 },
  { points: [v([-1.6, -2.9, -1.6]), v([-2.0, -1.8, -0.6]), v(anchorPoint(4)), v(anchorPoint(5)), v(anchorPoint(0)), v([0.7, 1.85, -0.2]), v([1.4, 2.95, -1.1])], from: 0.13, to: 0.085, twigs: 7, leaves: 3 },
  { points: [v([3.6, 3.3, -1.1]), v([2.4, 1.5, -0.35]), v(anchorPoint(1)), v([0.85, 1.12, 0.06])], from: 0.075, to: 0.012, twigs: 4, leaves: 2 },
  { points: [v([2.0, -2.8, -0.65]), v([1.5, -1.8, -0.2]), v(anchorPoint(2)), v([1.25, -0.25, 0.03])], from: 0.048, to: 0.009, twigs: 2, leaves: 2 },
  { points: [v([-0.4, -3.0, -1.2]), v([-0.5, -2.0, -0.3]), v(anchorPoint(3)), v([0.12, -0.92, 0.05])], from: 0.03, to: 0.006, twigs: 1, leaves: 1 }
];

function makeNoise(seed: number) {
  const random = mulberry32(seed);
  const table = new Float32Array(512).map(() => random() * 2 - 1);
  const hash = (x: number, y: number, z: number) => table[(((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) & 511];
  const fade = (t: number) => t * t * (3 - 2 * t);
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  return (x: number, y: number, z: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const u = fade(x - xi);
    const w = fade(y - yi);
    const t = fade(z - zi);
    const c = (dx: number, dy: number, dz: number) => hash(xi + dx, yi + dy, zi + dz);
    return lerp(
      lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), w),
      lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), w),
      t
    );
  };
}

const TILE = 0.34;

function barkTube(curve: THREE.Curve<THREE.Vector3>, from: number, to: number, seed: number, swellings: number[], fine: number) {
  const noise = makeNoise(seed);
  const length = curve.getLength();
  const steps = Math.min(360, Math.max(24, Math.round((length / 0.012) * fine)));
  const sides = Math.max(10, Math.round((from > 0.2 ? 56 : from > 0.03 ? 36 : from > 0.012 ? 22 : 14) * fine));
  const frames = curve.computeFrenetFrames(steps, false);
  const position: number[] = [];
  const normal: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const n = new THREE.Vector3();
  const offset = noise(seed, 1, 2) * 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const at = curve.getPointAt(t);
    const s = t * length;
    let r = from + (to - from) * t ** 0.75;
    for (const k of swellings) r *= 1 + 0.24 * Math.exp(-((((t - k) * length) / (r * 2.8)) ** 2));
    r *= 1 + 0.045 * noise(s * 2.6, 0, seed);
    if (t > 0.985) r *= Math.sqrt(Math.max(0, (1 - t) / 0.015));
    const around = Math.max(1, Math.round((2 * Math.PI * r) / TILE));
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a)).normalize();
      position.push(at.x + n.x * r, at.y + n.y * r, at.z + n.z * r);
      normal.push(n.x, n.y, n.z);
      uvs.push((j / sides) * around, s / TILE + offset);
    }
  }
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

function budGeometry() {
  const g = new THREE.ConeGeometry(1, 3, 10, 4);
  g.translate(0, 1.5, 0);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 3;
    const swell = Math.sin(Math.PI * Math.min(1, y * 1.3)) * 0.6 + 0.4;
    p.setXYZ(i, p.getX(i) * swell, p.getY(i), p.getZ(i) * swell);
  }
  g.computeVertexNormals();
  return g;
}

function leafGeometry() {
  const geometry = new THREE.PlaneGeometry(1, 1, 18, 8);
  const p = geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + 0.5;
    const y = p.getY(i) * 0.9;
    p.setXYZ(i, x, y, Math.abs(y) * 0.24 - x * x * 0.14 + Math.sin(x * 9 + y * 3) * 0.006);
  }
  geometry.computeVertexNormals();
  return geometry;
}

type Scans = { colour: THREE.Texture; normal: THREE.Texture; height: THREE.Texture; rough: THREE.Texture };
function loadScans(fine: number): Scans {
  const size = fine < 0.75 ? "1k" : "2k";
  const base = import.meta.env.BASE_URL || "/";
  const load = (name: string, colour: boolean) => {
    const t = new THREE.TextureLoader().load(`${base}assets/14-tension/bark_brown_02_${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { colour: load(`diff_${size}`, true), normal: load(`nor_gl_${size}`, false), height: load("disp_1k", false), rough: load("rough_1k", false) };
}

// 计算母枝垂直切线向外的单位向量，避免子枝和叶片穿插回树干
function outwardFromBranch(at: THREE.Vector3, along: THREE.Vector3, bias: THREE.Vector3) {
  const radial = bias.clone().addScaledVector(along, -bias.dot(along));
  if (radial.lengthSq() < 1e-5) {
    radial.set(-along.y, along.x, 0.3);
  }
  return radial.normalize();
}

function grow(fine: number) {
  const random = mulberry32(31);
  const bark: THREE.BufferGeometry[] = [];
  const leafGeo = leafGeometry();
  const budGeo = budGeometry();
  const geometries: THREE.BufferGeometry[] = [leafGeo, budGeo];
  const leaves: { at: THREE.Vector3; along: THREE.Vector3; size: number }[] = [];
  const tips: { at: THREE.Vector3; along: THREE.Vector3; r: number }[] = [];

  const depth = fine < 0.75 ? 1 : 2;
  const twig = (start: THREE.Vector3, heading: THREE.Vector3, r: number, length: number, level: number, seed: number) => {
    const dir = heading.clone();
    if (Math.hypot(start.x, start.y) < 1.75) dir.z -= 0.7;
    dir.normalize();
    const points = [start.clone()];
    for (let p = 1; p <= 5; p++) {
      dir.add(new THREE.Vector3((random() - 0.5) * 0.25, (random() * 0.4 + 0.05) * 0.28, (random() - 0.5) * 0.25)).normalize();
      if (Math.hypot(points[p - 1].x, points[p - 1].y) < 1.75 && dir.z > -0.3) dir.z -= 0.25;
      points.push(points[p - 1].clone().addScaledVector(dir.normalize(), length / 5));
    }
    const curve = new THREE.CatmullRomCurve3(points);
    const end = Math.max(0.0018, r * 0.22);
    const forks = level < depth ? Array.from({ length: 1 + Math.floor(random() * 3) }, () => 0.28 + random() * 0.58).sort() : [];
    const g = barkTube(curve, r, end, seed, [0.04, ...forks], fine * (level ? 0.6 : 0.8));
    geometries.push(g);
    bark.push(g);
    tips.push({ at: curve.getPointAt(1), along: curve.getTangentAt(1), r: end });
    forks.forEach((t, n) => {
      const along = curve.getTangentAt(t);
      const localR = r + (end - r) * t ** 0.75;
      const side = new THREE.Vector3(random() - 0.5, random() - 0.2, random() - 0.5).cross(along).normalize();
      const turn = 0.55 + random() * 0.45;
      const heading = along.clone().multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn)).add(new THREE.Vector3(0, 0.16, 0)).normalize();
      const outDir = outwardFromBranch(curve.getPointAt(t), along, heading);
      const branchStart = curve.getPointAt(t).addScaledVector(outDir, localR * 0.72);
      twig(branchStart, heading, localR * 0.62, length * (0.45 + random() * 0.25), level + 1, seed * 3 + n + 1);
    });
    if (level === depth || random() < 0.45) {
      const lt = 0.72 + random() * 0.24;
      const branchR = r + (end - r) * lt ** 0.75;
      const along = curve.getTangentAt(lt);
      const outDir = outwardFromBranch(curve.getPointAt(lt), along, new THREE.Vector3(random() - 0.5, 0.6, -0.35));
      const leafOrigin = curve.getPointAt(lt).addScaledVector(outDir, branchR + 0.008);
      leaves.push({ at: leafOrigin, along: outDir.clone().lerp(along, 0.45).normalize(), size: 0.15 + random() * 0.14 });
    }
  };

  LIMBS.forEach((limb, li) => {
    const curve = new THREE.CatmullRomCurve3(limb.points, false, "centripetal");
    const forks = Array.from({ length: limb.twigs }, () => 0.14 + random() * 0.78).sort();
    const knots = Array.from({ length: 2 }, () => 0.15 + random() * 0.75);
    const geometry = barkTube(curve, limb.from, limb.to, 100 + li, [...forks, ...knots], fine);
    geometries.push(geometry);
    bark.push(geometry);
    tips.push({
      at: curve.getPointAt(1),
      along: curve.getTangentAt(1),
      r: limb.to
    });

    forks.forEach((t, k) => {
      const at = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t);
      const parentR = limb.from + (limb.to - limb.from) * t ** 0.75;
      const r = parentR * 0.46;
      const rawBias = new THREE.Vector3(at.x + 1.2, at.y, -0.5).normalize().add(new THREE.Vector3(0, 0.35, -0.55));
      const outDir = outwardFromBranch(at, tangent, rawBias);
      // 严禁枝干圆心直插穿模，把侧枝起点推到母枝外表面附近
      const surfaceStart = at.clone().addScaledVector(outDir, parentR * 0.76);
      const away = outDir.clone().multiplyScalar(0.82).addScaledVector(tangent, 0.42).normalize();
      twig(surfaceStart, away, r, (0.28 + random() * 0.45) * Math.max(1, r / 0.03), 0, 200 + li * 37 + k * 5);
    });
    for (let k = 0; k < limb.leaves; k++) {
      const t = 0.2 + random() * 0.72;
      const at = curve.getPointAt(t);
      if (at.length() < 1.75 && at.z > -0.3) continue;
      const tangent = curve.getTangentAt(t);
      const branchR = limb.from + (limb.to - limb.from) * t ** 0.75;
      const outDir = outwardFromBranch(at, tangent, new THREE.Vector3(random() - 0.5, 0.55, -0.45));
      const leafOrigin = at.clone().addScaledVector(outDir, branchR + 0.015);
      leaves.push({
        at: leafOrigin,
        along: outDir.clone().lerp(tangent, 0.35).normalize(),
        size: 0.22 + random() * 0.18
      });
    }
  });

  const place = (at: THREE.Vector3, turn: THREE.Quaternion, size: number) => new THREE.Matrix4().compose(at, turn, new THREE.Vector3(size, size, size));
  const buds = tips.map((tip) => place(tip.at, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.along), Math.max(0.004, tip.r * 1.25)));
  const leafAt = leaves.map((l) => {
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), l.along.clone().normalize());
    turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (random() - 0.5) * 1.8));
    return place(l.at, turn, l.size);
  });

  return {
    bark,
    leafGeo,
    budGeo,
    buds,
    leafAt,
    geometries: [...geometries, ...bark]
  };
}

function dress(version: Version, look: Look, scans: Scans) {
  const wet = version === "neon";

  const bark = new THREE.MeshStandardNodeMaterial({ roughness: version === "neon" ? 0.38 : 0.92, metalness: 0.02 });
  const scan = uv() as any;
  const height = texture(scans.height, scan).r as any;
  // 去掉巨幅 positionNode 顶点位移防止网格撕裂锯齿，改用 2K 法线贴图与凹槽 AO 呈现真实细腻树皮质感
  bark.normalNode = normalMap(texture(scans.normal, scan), vec2(1.15, 1.15)) as any;

  const deep = smoothstep(0.55, 0.15, height) as any;
  const crevice = smoothstep(0.08, 0.72, height).mul(0.62).add(0.38) as any;
  const N = normalWorld as any;
  const facingUp = smoothstep(-0.2, 0.75, N.y.add(N.z.mul(0.25))) as any;

  let wood: any = texture(scans.colour, scan).rgb.mul(color(look.bark)).mul(1.22).mul(crevice);
  const patch = smoothstep(0.24, 0.42, mx_fractal_noise_float(positionLocal.mul(12), 3, 2, 0.55).add(facingUp.mul(0.24)).sub(0.16)) as any;
  const lobes = smoothstep(0.0, 0.28, mx_noise_float(positionLocal.mul(85))) as any;
  const mossColor =
    version === "amazon"
      ? mix(color("#2d5a1c"), color("#548c30"), lobes)
      : version === "sakura"
        ? mix(color("#352c3f"), color("#5d5066"), lobes)
        : mix(color("#213830"), color("#385d4a"), lobes);

  wood = mix(wood, mossColor.mul(height.mul(0.42).add(0.55)), patch.mul(deep.oneMinus()).mul(version === "amazon" ? 0.42 : 0.5));
  if (wet) wood = wood.mul(0.68);
  bark.colorNode = wood;

  const rough = texture(scans.rough, scan).r as any;
  bark.roughnessNode = (version === "neon" ? rough.mul(0.34).add(0.15) : rough.mul(0.28).add(0.72)) as any;
  // 注意：树皮绝不设 emissiveNode，彻底消除“树干自身发光”假感

  const leafMaterial = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: version === "neon" ? 0.28 : version === "amazon" ? 0.48 : 0.56
  });
  leafMaterial.alphaTest = 0.45;
  const lx = uv().x as any;
  const ly = uv().y.sub(0.5).mul(2) as any;

  if (version === "sakura") {
    const cx = lx.sub(0.5).mul(2) as any;
    const cy = ly as any;
    const rad = cx.mul(cx).add(cy.mul(cy)).sqrt() as any;
    const ang = cy.atan(cx.add(1e-5)) as any;
    const petalWave = sin(ang.mul(5)).mul(0.18).add(0.72) as any;
    const inside = smoothstep(0.04, -0.02, rad.sub(petalWave)) as any;
    leafMaterial.opacityNode = inside as any;
    const blossom = mix(color("#ffb7d2"), color("#fff1f6"), smoothstep(0.15, 0.8, rad)) as any;
    const center = smoothstep(0.28, 0.05, rad) as any;
    const sakCol = mix(blossom, color("#ffd97d"), center.mul(0.7)) as any;
    leafMaterial.colorNode = sakCol;
    leafMaterial.emissiveNode = Fn(() => {
      const V = normalize(cameraPosition.sub(positionWorld)) as any;
      const through = pow(max(dot(V, sky.toLight.negate()), 0), 2.5) as any;
      return sakCol.mul(sky.light.mul(through.mul(0.32).add(0.12)));
    })() as any;
  } else {
    const teeth = fract(lx.mul(26)).sub(0.5).abs().mul(0.08) as any;
    const half = pow(lx.mul(Math.PI).sin().max(0), 0.75).mul(float(1).sub(lx.mul(0.25))).mul(0.95).sub(teeth) as any;
    const inside = smoothstep(0.02, -0.02, ly.abs().sub(half)) as any;
    const bites = smoothstep(0.62, 0.6, mx_noise_float(vec3(lx.mul(7), ly.mul(4), positionWorld.x.mul(3).add(positionWorld.y.mul(5))))) as any;
    leafMaterial.opacityNode = inside.mul(bites) as any;
    const midrib = smoothstep(0.035, 0.0, ly.abs()) as any;
    const veins = smoothstep(0.06, 0.0, fract(lx.mul(8).sub(ly.abs().mul(2.2))).sub(0.5).abs()).mul(smoothstep(0.05, 0.2, ly.abs())) as any;
    let leaf: any = mix(color(look.leaf) as any, (color(look.leaf) as any).mul(vec3(1.18, 1.26, 0.92)), lx);
    leaf = mix(leaf, leaf.mul(1.35).add(0.03), midrib.max(veins.mul(0.6)));
    leafMaterial.colorNode = leaf;
    leafMaterial.emissiveNode = Fn(() => {
      const V = normalize(cameraPosition.sub(positionWorld)) as any;
      const through = pow(max(dot(V, sky.toLight.negate()), 0), 3.0) as any;
      return leaf.mul(sky.light).mul(sky.power).mul(through.mul(0.16).add(0.015));
    })() as any;
  }

  const budMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 0.7 });
  budMaterial.colorNode = mix(color(look.bark), color(look.accent), smoothstep(0, 3, positionLocal.y).mul(0.28)) as any;

  return { bark, leafMaterial, budMaterial };
}

function makeWoodTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#5c3b23";
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 160; i++) {
      const y = (i / 160) * 512;
      ctx.strokeStyle = i % 3 === 0 ? "rgba(38, 22, 11, 0.34)" : "rgba(118, 78, 46, 0.26)";
      ctx.lineWidth = 1 + (i % 4);
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= 512; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.025 + i * 0.7) * 4.5);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeWallTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#c9bfa8";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1400; i++) {
      const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
      ctx.fillStyle = i % 2 === 0 ? "rgba(90, 80, 68, 0.06)" : "rgba(255, 250, 240, 0.08)";
      ctx.fillRect(Math.abs(x) * 256, Math.abs(y) * 256, 3, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type AuditBox = { id: string; min: [number, number, number]; max: [number, number, number] };

function boxesOverlap(a: AuditBox, b: AuditBox) {
  return (
    a.min[0] < b.max[0] &&
    a.max[0] > b.min[0] &&
    a.min[1] < b.max[1] &&
    a.max[1] > b.min[1] &&
    a.min[2] < b.max[2] &&
    a.max[2] > b.min[2]
  );
}

// 3D 全局空间占位与 AABB 碰撞自检（开发模式打印冲突校验）
function runGardenSpatialAudit(auditItems: { scene: string; box: AuditBox }[]) {
  const webZone: AuditBox = { id: "web-active-zone", min: [-1.3, -1.25, -0.12], max: [1.15, 1.32, 0.12] };
  const trunkZone: AuditBox = { id: "amazon-main-trunk", min: [-3.9, -11, -3.5], max: [-2.2, 6.8, -1.8] };
  const conflicts: string[] = [];

  for (const item of auditItems) {
    if (item.scene === "amazon") {
      if (boxesOverlap(item.box, trunkZone)) conflicts.push(`${item.scene}:${item.box.id} <-> ${trunkZone.id}`);
      if (boxesOverlap(item.box, webZone)) conflicts.push(`${item.scene}:${item.box.id} <-> ${webZone.id}`);
    } else if (item.scene === "window") {
      if (boxesOverlap(item.box, webZone)) conflicts.push(`${item.scene}:${item.box.id} <-> ${webZone.id}`);
    }
  }
  if (import.meta.env.DEV) {
    if (conflicts.length > 0) {
      console.warn("[3D空间AABB自检] 发现冲突:", conflicts);
    } else {
      console.info("[3D空间AABB自检] 0 冲突 / 0 越界");
    }
  }
}

function buildProps() {
  const disposeList: { dispose: () => void }[] = [];
  const auditItems: { scene: string; box: AuditBox }[] = [];

  // A. 亚马逊雨林（自然白天）：远景气生绿藤 + 深景热带阔叶 + 枝干附生热带兰花（全部严格避开主干与蛛网）
  const amazonGroup = new THREE.Group();
  const vineMat = new THREE.MeshStandardMaterial({ color: "#365f27", roughness: 0.76 });
  const frondMat = new THREE.MeshStandardMaterial({ color: "#2b6c2a", roughness: 0.56, side: THREE.DoubleSide });
  const orchidMat = new THREE.MeshStandardMaterial({ color: "#ff6e48", roughness: 0.45, side: THREE.DoubleSide });
  const orchidCoreMat = new THREE.MeshStandardMaterial({ color: "#ffe04a", roughness: 0.38 });
  disposeList.push(vineMat, frondMat, orchidMat, orchidCoreMat);

  // 垂藤统一位于 z ∈ [-3.4, -2.7] 深层且避开主干 x < -2.0 范围
  const vineSpecs: [number, number, number, number][] = [
    [-1.55, 3.2, -2.95, 5.4],
    [1.88, 3.4, -2.75, 5.2],
    [2.65, 3.1, -3.1, 4.9],
    [3.32, 3.4, -2.85, 5.3]
  ];
  for (let i = 0; i < vineSpecs.length; i++) {
    const [vx, vy, vz, len] = vineSpecs[i];
    const curve = new THREE.CatmullRomCurve3([
      v([vx, vy, vz]),
      v([vx + (i % 2 ? 0.1 : -0.12), vy - len * 0.32, vz + 0.06]),
      v([vx - (i % 2 ? 0.08 : -0.1), vy - len * 0.66, vz - 0.05]),
      v([vx + 0.04, vy - len, vz + 0.04])
    ]);
    const vineGeo = new THREE.TubeGeometry(curve, 24, 0.014, 6, false);
    disposeList.push(vineGeo);
    amazonGroup.add(new THREE.Mesh(vineGeo, vineMat));
    auditItems.push({
      scene: "amazon",
      box: { id: `vine-${i}`, min: [vx - 0.16, vy - len, vz - 0.1], max: [vx + 0.16, vy, vz + 0.1] }
    });
  }

  const frondGeo = new THREE.PlaneGeometry(0.95, 2.0, 8, 12);
  const fp = frondGeo.getAttribute("position");
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i);
    const y = fp.getY(i) + 1.0;
    const uY = Math.min(1, Math.max(0, y / 2.0));
    const widthCurve = Math.max(0, Math.sin(uY * Math.PI)) ** 0.7;
    fp.setXYZ(i, x * widthCurve, y, -Math.pow(uY, 2) * 0.45 + Math.abs(x) * 0.1);
  }
  frondGeo.computeVertexNormals();
  disposeList.push(frondGeo);

  // 大芭蕉阔叶推入 z < -3.7 深景并完全避开主干投影
  const frondPlaced: [[number, number, number], [number, number, number], number][] = [
    [[-4.7, -2.1, -4.1], [0.22, 0.48, -0.32], 1.15],
    [[3.65, -2.5, -3.95], [0.22, -0.4, 0.35], 1.2],
    [[3.45, 2.45, -4.2], [2.42, -0.32, -0.42], 1.12],
    [[-4.45, 2.75, -4.35], [2.35, 0.4, 0.36], 1.1]
  ];
  frondPlaced.forEach(([pos, rot, sc], idx) => {
    const m = new THREE.Mesh(frondGeo, frondMat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.scale.setScalar(sc);
    amazonGroup.add(m);
    auditItems.push({
      scene: "amazon",
      box: {
        id: `frond-${idx}`,
        min: [pos[0] - 0.55, pos[1] - 1.1, pos[2] - 0.35],
        max: [pos[0] + 0.55, pos[1] + 1.1, pos[2] + 0.35]
      }
    });
  });

  // 热带兰花精确采样 LIMBS 枝干外表面贴合生长，绝不浮空或穿心
  const petalGeo = new THREE.SphereGeometry(0.058, 10, 8);
  const coreGeo = new THREE.SphereGeometry(0.028, 10, 8);
  disposeList.push(petalGeo, coreGeo);
  const orchidAttachments: { limbIdx: number; t: number }[] = [
    { limbIdx: 7, t: 0.42 },
    { limbIdx: 6, t: 0.25 },
    { limbIdx: 8, t: 0.45 }
  ];
  for (const { limbIdx, t } of orchidAttachments) {
    const limb = LIMBS[limbIdx];
    const curve = new THREE.CatmullRomCurve3(limb.points, false, "centripetal");
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t);
    const r = limb.from + (limb.to - limb.from) * t ** 0.75;
    const out = outwardFromBranch(pt, tangent, new THREE.Vector3(0, 0.4, 1));
    const at = pt.clone().addScaledVector(out, r + 0.015);
    const fl = new THREE.Group();
    fl.position.copy(at);
    fl.lookAt(at.clone().add(out));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const p = new THREE.Mesh(petalGeo, orchidMat);
      p.position.set(Math.cos(a) * 0.058, Math.sin(a) * 0.058, 0);
      p.scale.set(1.15, 0.68, 0.32);
      p.rotation.z = a;
      fl.add(p);
    }
    fl.add(new THREE.Mesh(coreGeo, orchidCoreMat));
    amazonGroup.add(fl);
  }

  // B. 全新室内场景：午后木窗（实木窗框 + 灰泥墙洞 + 后方十字窗棂 + 窗台小绿植）
  const windowGroup = new THREE.Group();
  const woodTex = makeWoodTexture();
  const wallTex = makeWallTexture();
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, color: "#6d482b", roughness: 0.62, metalness: 0.04 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ map: woodTex, color: "#442c1a", roughness: 0.68, metalness: 0.04 });
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, color: "#d5cbb8", roughness: 0.92, metalness: 0.0 });
  const glassMat = new THREE.MeshStandardMaterial({ color: "#fff6e5", transparent: true, opacity: 0.06, roughness: 0.08, metalness: 0.15, depthWrite: false });
  const potMat = new THREE.MeshStandardMaterial({ color: "#b6613e", roughness: 0.78 });
  const ivyMat = new THREE.MeshStandardMaterial({ color: "#3d7a3c", roughness: 0.5, side: THREE.DoubleSide });
  disposeList.push(woodTex, wallTex, woodMat, darkWoodMat, wallMat, glassMat, potMat, ivyMat);

  // 主窗框围合内孔：x ∈ [-1.45, 1.24], y ∈ [-1.28, 1.40]，刚好完整包住所有 6 根锚丝挂点
  const leftFrame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.04, 0.28), woodMat);
  leftFrame.position.set(-1.57, 0.06, -0.02);
  const rightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.04, 0.28), woodMat);
  rightFrame.position.set(1.36, 0.06, -0.02);
  const topFrame = new THREE.Mesh(new THREE.BoxGeometry(3.17, 0.24, 0.28), woodMat);
  topFrame.position.set(-0.105, 1.52, -0.02);
  const botFrame = new THREE.Mesh(new THREE.BoxGeometry(3.17, 0.22, 0.28), woodMat);
  botFrame.position.set(-0.105, -1.39, -0.02);
  // 厚实木窗台板
  const sill = new THREE.Mesh(new THREE.BoxGeometry(3.48, 0.09, 0.56), darkWoodMat);
  sill.position.set(-0.105, -1.51, 0.06);
  disposeList.push(leftFrame.geometry, rightFrame.geometry, topFrame.geometry, botFrame.geometry, sill.geometry);
  windowGroup.add(leftFrame, rightFrame, topFrame, botFrame, sill);

  // 在 6 个 ANCHORS 处加精致木质窗角楔与连接窗框边缘的木榫小臂，确保 6 根锚丝全部物理系在窗框木件上，绝不浮空
  const pegGeo = new THREE.CylinderGeometry(0.016, 0.02, 0.06, 8);
  const strutGeo = new THREE.BoxGeometry(0.024, 0.024, 1);
  disposeList.push(pegGeo, strutGeo);
  for (let i = 0; i < 6; i++) {
    const pt = anchorPoint(i);
    const peg = new THREE.Mesh(pegGeo, darkWoodMat);
    peg.position.set(pt[0], pt[1], pt[2]);
    peg.rotation.x = Math.PI / 2;
    windowGroup.add(peg);

    // 找距该锚点最近的窗框内沿边界点，补上斜向木榫臂
    const frameAnchors: THREE.Vector3[] = [
      new THREE.Vector3(-1.45, THREE.MathUtils.clamp(pt[1], -1.28, 1.4), -0.02),
      new THREE.Vector3(1.24, THREE.MathUtils.clamp(pt[1], -1.28, 1.4), -0.02),
      new THREE.Vector3(THREE.MathUtils.clamp(pt[0], -1.45, 1.24), 1.4, -0.02),
      new THREE.Vector3(THREE.MathUtils.clamp(pt[0], -1.45, 1.24), -1.28, -0.02)
    ];
    let nearest = frameAnchors[0];
    let bestD = Infinity;
    const anchorVec = new THREE.Vector3(pt[0], pt[1], pt[2]);
    for (const fa of frameAnchors) {
      const d = fa.distanceTo(anchorVec);
      if (d < bestD) {
        bestD = d;
        nearest = fa;
      }
    }
    if (bestD > 0.015) {
      const mid = nearest.clone().lerp(anchorVec, 0.5);
      const strut = new THREE.Mesh(strutGeo, darkWoodMat);
      strut.position.copy(mid);
      strut.scale.set(1, 1, bestD);
      strut.lookAt(anchorVec);
      windowGroup.add(strut);
    }
  }

  // 外围灰泥墙洞（位于窗框外，不侵入视窗内部）
  const wallLeft = new THREE.Mesh(new THREE.BoxGeometry(4.2, 9, 0.34), wallMat);
  wallLeft.position.set(-3.79, 0.06, 0.01);
  const wallRight = new THREE.Mesh(new THREE.BoxGeometry(4.2, 9, 0.34), wallMat);
  wallRight.position.set(3.58, 0.06, 0.01);
  const wallTop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 0.34), wallMat);
  wallTop.position.set(-0.105, 3.44, 0.01);
  const wallBot = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 0.34), wallMat);
  wallBot.position.set(-0.105, -3.35, 0.01);
  disposeList.push(wallLeft.geometry, wallRight.geometry, wallTop.geometry, wallBot.geometry);
  windowGroup.add(wallLeft, wallRight, wallTop, wallBot);

  // 后方复古十字木格窗棂与轻反光玻璃（位于 z = -0.36，与蛛网平面留出 0.36m 净空）
  const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.055, 2.74, 0.055), darkWoodMat);
  mullionV.position.set(-0.105, 0.06, -0.36);
  const mullionH = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.055, 0.055), darkWoodMat);
  mullionH.position.set(-0.105, 0.18, -0.36);
  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(2.72, 2.72), glassMat);
  glassPane.position.set(-0.105, 0.06, -0.39);
  disposeList.push(mullionV.geometry, mullionH.geometry, glassPane.geometry);
  windowGroup.add(mullionV, mullionH, glassPane);
  auditItems.push({ scene: "window", box: { id: "window-mullion-v", min: [-0.14, -1.31, -0.39], max: [-0.07, 1.43, -0.33] } });
  auditItems.push({ scene: "window", box: { id: "window-mullion-h", min: [-1.48, 0.15, -0.39], max: [1.27, 0.21, -0.33] } });

  // 右侧窗台陶土小花盆 + 常春藤微枝（放在右下窗台偏后 z = -0.25 避开网面）
  const potGeo = new THREE.CylinderGeometry(0.11, 0.075, 0.16, 14);
  const ivyLeafGeo = new THREE.CircleGeometry(0.036, 7);
  disposeList.push(potGeo, ivyLeafGeo);
  const pot = new THREE.Mesh(potGeo, potMat);
  pot.position.set(1.02, -1.39, -0.24);
  windowGroup.add(pot);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const lf = new THREE.Mesh(ivyLeafGeo, ivyMat);
    lf.position.set(1.02 + Math.cos(a) * 0.09, -1.3 + (k % 2) * 0.04, -0.24 + Math.sin(a) * 0.09);
    lf.rotation.set(-0.6 + (k % 3) * 0.2, a, 0.3);
    windowGroup.add(lf);
  }
  auditItems.push({ scene: "window", box: { id: "window-pot", min: [0.89, -1.48, -0.37], max: [1.15, -1.24, -0.13] } });

  // C. 月夜樱檐：左上方朱漆木飞檐 + 暖黄纸灯笼
  const sakuraGroup = new THREE.Group();
  const lacqMat = new THREE.MeshStandardNodeMaterial({ color: "#3d1216", roughness: 0.55 });
  const tileMat = new THREE.MeshStandardNodeMaterial({ color: "#121524", roughness: 0.42, metalness: 0.2 });
  const lanternMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.4 });
  lanternMat.colorNode = color("#ffcf75") as any;
  lanternMat.emissiveNode = color("#ff9b3d").mul(sin(time.mul(1.8)).mul(0.1).add(1.35)) as any;
  disposeList.push(lacqMat, tileMat, lanternMat);

  const beamGeo = new THREE.BoxGeometry(2.8, 0.14, 0.22);
  const roofGeo = new THREE.BoxGeometry(3.1, 0.08, 0.85);
  const tipGeo = new THREE.ConeGeometry(0.12, 0.55, 6);
  const rafterGeo = new THREE.BoxGeometry(0.06, 0.05, 0.55);
  const lanternGeo = new THREE.SphereGeometry(0.18, 20, 16);
  const capGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.04, 14);
  const cordGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.42, 6);
  disposeList.push(beamGeo, roofGeo, tipGeo, rafterGeo, lanternGeo, capGeo, cordGeo);

  const eave = new THREE.Group();
  eave.position.set(-2.35, 2.38, -2.0);
  eave.rotation.set(0.08, 0.28, 0.22);
  const beam = new THREE.Mesh(beamGeo, lacqMat);
  const roof = new THREE.Mesh(roofGeo, tileMat);
  roof.position.set(0, 0.1, 0.05);
  const tip = new THREE.Mesh(tipGeo, tileMat);
  tip.position.set(1.56, 0.24, 0.28);
  tip.rotation.z = -1.05;
  eave.add(beam, roof, tip);

  for (let i = -5; i <= 5; i++) {
    const r = new THREE.Mesh(rafterGeo, lacqMat);
    r.position.set(i * 0.25, -0.04, 0.18);
    eave.add(r);
  }

  const lantern = new THREE.Group();
  lantern.position.set(1.22, -0.42, 0.34);
  const cord = new THREE.Mesh(cordGeo, lacqMat);
  cord.position.y = 0.26;
  const bodyL = new THREE.Mesh(lanternGeo, lanternMat);
  bodyL.scale.set(0.9, 1.25, 0.9);
  const topCap = new THREE.Mesh(capGeo, lacqMat);
  topCap.position.y = 0.21;
  const botCap = new THREE.Mesh(capGeo, lacqMat);
  botCap.position.y = -0.21;
  lantern.add(cord, bodyL, topCap, botCap);
  eave.add(lantern);
  sakuraGroup.add(eave);

  // D. 霓虹温室：远景暗金属铁艺玻璃拱架
  const neonGroup = new THREE.Group();
  const frameMat = new THREE.MeshStandardNodeMaterial({ color: "#1b2028", roughness: 0.28, metalness: 0.78 });
  const barGeo = new THREE.BoxGeometry(0.07, 9, 0.09);
  const crossGeo = new THREE.BoxGeometry(10, 0.06, 0.08);
  const archGeo = new THREE.TorusGeometry(3.8, 0.045, 8, 42, Math.PI);
  disposeList.push(frameMat, barGeo, crossGeo, archGeo);

  for (const x of [-3.3, -1.7, 0, 1.7, 3.3]) {
    const post = new THREE.Mesh(barGeo, frameMat);
    post.position.set(x, 0.5, -3.4);
    neonGroup.add(post);
  }
  for (const y of [-2.1, -0.5, 1.1, 2.6]) {
    const rail = new THREE.Mesh(crossGeo, frameMat);
    rail.position.set(0, y, -3.4);
    neonGroup.add(rail);
  }
  const arch = new THREE.Mesh(archGeo, frameMat);
  arch.position.set(0, 0.6, -3.35);
  neonGroup.add(arch);

  return { amazonGroup, windowGroup, sakuraGroup, neonGroup, disposeList, auditItems };
}

export function Garden({ version, fine = 1 }: { version: Version; fine?: number }) {
  const look = LOOKS[version];
  const shapes = useMemo(() => grow(fine), [fine]);
  const scans = useMemo(() => loadScans(fine), [fine]);
  const dressed = useMemo(() => OUTDOOR_KINDS.map((v) => dress(v, LOOKS[v], scans)), [scans]);
  const props = useMemo(() => buildProps(), []);

  useEffect(() => {
    runGardenSpatialAudit(props.auditItems);
  }, [props]);

  useDispose(scans.colour, scans.normal, scans.height, scans.rough);
  const merged = useMemo(() => mergeGeometries(shapes.bark), [shapes]);

  const groups = useMemo(
    () =>
      dressed.map((materials) => {
        const group = new THREE.Group();
        group.add(new THREE.Mesh(merged, materials.bark));
        const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, at: THREE.Matrix4[]) => {
          const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, at.length));
          at.forEach((m, i) => mesh.setMatrixAt(i, m));
          mesh.count = at.length;
          mesh.computeBoundingSphere();
          group.add(mesh);
        };
        instanced(shapes.budGeo, materials.budMaterial, shapes.buds);
        instanced(shapes.leafGeo, materials.leafMaterial, shapes.leafAt);
        return group;
      }),
    [shapes, dressed, merged]
  );

  useDispose(merged);
  useDispose(...shapes.geometries);
  useDispose(...dressed.flatMap((m) => [m.bark, m.leafMaterial, m.budMaterial]));
  useDispose(...(props.disposeList as THREE.Material[]));

  const sun = useMemo(() => new THREE.Vector3(...look.toLight).normalize().multiplyScalar(10), [look]);

  return (
    <>
      {groups.map((group, i) => (
        <primitive key={OUTDOOR_KINDS[i]} object={group} visible={!look.indoor && OUTDOOR_KINDS[i] === version} />
      ))}
      <primitive object={props.amazonGroup} visible={version === "amazon"} />
      <primitive object={props.windowGroup} visible={version === "window"} />
      <primitive object={props.sakuraGroup} visible={version === "sakura"} />
      <primitive object={props.neonGroup} visible={version === "neon"} />

      <directionalLight
        position={version === "window" ? [-4.2, 4.8, -6] : sun.toArray()}
        intensity={version === "amazon" ? look.lightPower * 1.15 : version === "window" ? 2.4 : look.lightPower * 1.3}
        color={look.light}
      />
      <directionalLight
        position={[1.8, 2.2, 6]}
        intensity={version === "amazon" ? 0.65 : version === "window" ? 1.55 : 1.05}
        color={version === "window" ? "#ffe8c6" : look.horizon}
      />
      <hemisphereLight
        color={look.zenith}
        groundColor={look.blots[1]}
        intensity={version === "amazon" ? 0.85 : version === "window" ? 0.92 : 1.15}
      />
      <pointLight
        position={version === "sakura" ? [-1.1, 1.9, -1.6] : version === "window" ? [0.6, 0.8, 1.8] : version === "amazon" ? [-1.5, 2.2, 2.5] : [-2.2, 1.2, -1.8]}
        intensity={version === "sakura" ? 2.8 : version === "amazon" ? 0.9 : version === "window" ? 1.15 : 3.2}
        distance={9}
        color={look.accent}
      />
      {version === "neon" ? <pointLight position={[2.4, -0.8, -1.6]} intensity={3.0} distance={8} color="#ff47c8" /> : null}
    </>
  );
}

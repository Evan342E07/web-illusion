import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three/webgpu";
import { Fn, cameraPosition, color, cos, dot, float, max, mix, mx_fractal_noise_float, normalWorld, normalize, positionLocal, positionWorld, pow, sin, smoothstep, time, uniform, vec3 } from "three/tsl";
import { sound } from "../audio/sound";
import { useDispose } from "./dispose";
import { sky } from "./backdrop";
import { EVO_STAGES, eco, getEvolutionState, notifyEco, pulseUniforms, triggerPulse } from "./eco";
import type { Look, SpiderSpecies } from "./versions";
import { Kind, type Web } from "./web";

/* eslint-disable @typescript-eslint/no-explicit-any */

export const alarm = { node: -1, at: 0 };

const SEGMENTS = [0.07, 0.3, 0.08, 0.24, 0.22, 0.09];
const LENGTH = [1, 0.92, 0.64, 0.86];
const AIM = [26, 58, 102, 136].map((d) => (d * Math.PI) / 180);
const SPAN = [0.85, 0.82, 0.76, 0.85];

type KindSpec = { species: SpiderSpecies; body: number; leg: number; thick: number; topSpeed: number };

const SPECIES_SPEC: Record<SpiderSpecies, KindSpec> = {
  jewel: { species: "jewel", body: 0.145, leg: 0.32, thick: 0.92, topSpeed: 0.82 },
  tiger: { species: "tiger", body: 0.165, leg: 0.42, thick: 0.82, topSpeed: 0.88 },
  peacock: { species: "peacock", body: 0.16, leg: 0.37, thick: 0.86, topSpeed: 0.85 }
};

type Leg = {
  side: number;
  k: number;
  set: number;
  node: number;
  foot: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  swing: number;
  swingFor: number;
  toNode: number;
  low: boolean;
};

function shaped(shape: (p: THREE.Vector3) => void, wide = 32, high = 20) {
  const g = new THREE.SphereGeometry(1, wide, high);
  const p = g.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    shape(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function Spider({ web, look, species, active }: { web: Web; look: Look; species: SpiderSpecies; active: boolean }) {
  const kind = SPECIES_SPEC[species];
  const { body, leg: legLength, thick, topSpeed } = kind;

  const parts = useMemo(() => {
    const fuzz = (base: any, amount: number) =>
      Fn(() => {
        const V = normalize(cameraPosition.sub(positionWorld)) as any;
        const N = normalize(normalWorld) as any;
        const rim = pow(dot(N, V).abs().oneMinus(), 2.8) as any;
        const back = pow(max(dot(V.negate(), sky.toLight), 0), 2).mul(0.6).add(0.25) as any;
        return base.mul(0.03).add(sky.light.mul(rim.mul(back).mul(sky.power).mul(amount * 0.42)));
      })();

    const grain = mx_fractal_noise_float(positionLocal.mul(360), 2, 2, 0.5) as any;
    const x = positionLocal.x.abs() as any;
    const y = positionLocal.y as any;
    const z = positionLocal.z as any;
    const evoGlow = uniform(EVO_STAGES[0].glow);
    const evoAccent = color(species === "jewel" ? "#ff77c4" : species === "tiger" ? "#ffe46b" : "#3df2ca");

    const shell = new THREE.MeshStandardNodeMaterial({
      roughness: species === "tiger" ? 0.52 : 0.34,
      metalness: species === "jewel" ? 0.45 : species === "peacock" ? 0.3 : 0.08
    });

    const belly = new THREE.MeshStandardNodeMaterial({
      roughness: species === "tiger" ? 0.42 : 0.28,
      metalness: species === "jewel" ? 0.5 : species === "peacock" ? 0.35 : 0.06
    });

    const limb = new THREE.MeshStandardNodeMaterial({
      roughness: 0.44,
      metalness: species === "jewel" ? 0.35 : 0.14
    });

    const eye = new THREE.MeshStandardNodeMaterial({
      roughness: 0.05,
      metalness: 0.28
    });

    // 进化皇冠脊线与流光角棘专用材质
    const crownMat = new THREE.MeshStandardNodeMaterial({
      roughness: 0.24,
      metalness: 0.62
    });
    crownMat.colorNode = mix(color("#18151d"), evoAccent, float(0.45)) as any;
    crownMat.emissiveNode = evoAccent.mul(evoGlow.mul(0.55).add(pulseUniforms.alertGlow.mul(0.4))) as any;

    if (species === "jewel") {
      const shellCol = mix(color("#1b0f1b"), color("#4e223d"), grain.mul(0.5).add(0.5)) as any;
      shell.colorNode = shellCol;
      shell.emissiveNode = fuzz(shellCol, 0.6).add(evoAccent.mul(evoGlow.mul(0.18))) as any;

      const spot1 = smoothstep(0.18, 0.08, x.sub(0.38).pow(2).add(y.sub(0.15).pow(2)).sqrt()) as any;
      const spot2 = smoothstep(0.15, 0.06, x.sub(0.22).pow(2).add(y.add(0.28).pow(2)).sqrt()) as any;
      const dots = max(spot1, spot2) as any;
      const topMask = smoothstep(-0.15, 0.45, z) as any;

      belly.colorNode = mix(color("#180c18"), color("#ffb8d2"), dots.mul(topMask)) as any;
      belly.emissiveNode = Fn(() => {
        const V = normalize(cameraPosition.sub(positionWorld)) as any;
        const N = normalize(normalWorld) as any;
        const fres = pow(dot(N, V).abs().oneMinus(), 2.2) as any;
        const phase = dot(N, V).abs().mul(2.8).add(time.mul(0.18)) as any;
        const irid = vec3(cos(phase.mul(6.28)), cos(phase.mul(6.28).add(2.09)), cos(phase.mul(6.28).add(4.19))).mul(0.5).add(0.5) as any;
        const glow = dots.mul(topMask).mul(color("#ff74b8")).mul(0.55) as any;
        return irid.mul(fres).mul(float(0.68).add(evoGlow.mul(0.42))).add(glow).add(color("#ff88c2").mul(pulseUniforms.alertGlow).mul(0.35));
      })() as any;

      const band = positionLocal.y.sub(0.5).abs().mul(2).oneMinus() as any;
      const limbCol = mix(color("#140b12"), color("#e6a244"), smoothstep(0.42, 0.56, band)) as any;
      limb.colorNode = limbCol;
      limb.emissiveNode = fuzz(limbCol, 0.75);

      eye.colorNode = color("#090b10") as any;
      eye.emissiveNode = color("#1e4454").mul(float(0.08).add(pulseUniforms.alertGlow.mul(0.35))) as any;
    } else if (species === "tiger") {
      const shellCol = mix(color("#cfd6db"), color("#f5f7f9"), grain.mul(0.4).add(0.6)) as any;
      shell.colorNode = shellCol;
      shell.emissiveNode = fuzz(shellCol, 0.55).add(evoAccent.mul(evoGlow.mul(0.14))) as any;

      const stripeWave = sin(y.mul(19).add(x.mul(3.2).cos().mul(0.55))) as any;
      const darkBand = smoothstep(-0.15, 0.25, stripeWave) as any;
      const yellowWhite = mix(color("#ffd629"), color("#f3f6f8"), smoothstep(0.05, 0.62, y)) as any;
      const topMask = smoothstep(-0.18, 0.42, z) as any;
      const sideDark = smoothstep(0.58, 0.86, x) as any;

      let backCol: any = mix(yellowWhite, color("#151414"), darkBand.mul(0.92));
      backCol = mix(backCol, color("#1f1b16"), sideDark.mul(0.65));
      backCol = mix(color("#241f18"), backCol, topMask.mul(0.9).add(0.1)).mul(grain.mul(0.14).add(1));

      belly.colorNode = backCol;
      belly.emissiveNode = Fn(() => {
        const baseGlow = fuzz(backCol, 0.48) as any;
        return baseGlow.add(color("#ffe066").mul(pulseUniforms.alertGlow.mul(0.2).add(evoGlow.mul(0.12))));
      })() as any;

      const band = positionLocal.y.sub(0.5).abs().mul(2).oneMinus() as any;
      const limbCol = mix(color("#181410"), color("#ebb528"), smoothstep(0.38, 0.56, band)).mul(grain.mul(0.15).add(1)) as any;
      limb.colorNode = limbCol;
      limb.emissiveNode = fuzz(limbCol, 0.6);

      eye.colorNode = color("#07080a") as any;
      eye.emissiveNode = color("#383220").mul(float(0.05).add(pulseUniforms.alertGlow.mul(0.25))) as any;
    } else {
      const shellCol = mix(color("#0c332d"), color("#1b7365"), grain.mul(0.5).add(0.5)) as any;
      shell.colorNode = shellCol;
      shell.emissiveNode = fuzz(shellCol, 0.58).add(evoAccent.mul(evoGlow.mul(0.18))) as any;

      const distCenter = x.mul(1.15).pow(2).add(y.sub(0.05).pow(2)).sqrt() as any;
      const eyeRing1 = smoothstep(0.22, 0.14, distCenter) as any;
      const eyeRing2 = smoothstep(0.45, 0.25, distCenter) as any;
      const eyeRing3 = smoothstep(0.72, 0.45, distCenter) as any;
      const topMask = smoothstep(-0.15, 0.45, z) as any;

      let backCol: any = mix(color("#0b2c27"), color("#19876d"), eyeRing3);
      backCol = mix(backCol, color("#ff9b36"), eyeRing2.sub(eyeRing1).max(0).mul(0.85));
      backCol = mix(backCol, color("#2255ff"), eyeRing1);
      backCol = mix(color("#0b2220"), backCol, topMask.mul(0.9).add(0.1));

      belly.colorNode = backCol;
      belly.emissiveNode = Fn(() => {
        const V = normalize(cameraPosition.sub(positionWorld)) as any;
        const N = normalize(normalWorld) as any;
        const fres = pow(dot(N, V).abs().oneMinus(), 2.3) as any;
        const phase = dot(N, V).abs().mul(3.2).add(time.mul(0.14)) as any;
        const irid = vec3(cos(phase.mul(6.28)), cos(phase.mul(6.28).add(2.09)), cos(phase.mul(6.28).add(4.19))).mul(0.5).add(0.5) as any;
        return irid.mul(fres.mul(float(0.4).add(evoGlow.mul(0.32))).add(0.1)).mul(topMask).add(color("#ff52d9").mul(pulseUniforms.alertGlow).mul(0.24));
      })() as any;

      const band = positionLocal.y.sub(0.5).abs().mul(2).oneMinus() as any;
      const limbCol = mix(color("#101b22"), color("#2ce2b2"), smoothstep(0.4, 0.6, band)) as any;
      limb.colorNode = limbCol;
      limb.emissiveNode = fuzz(limbCol, 0.65);

      eye.colorNode = color("#0b0c10") as any;
      eye.emissiveNode = color("#442812").mul(float(0.06).add(pulseUniforms.alertGlow.mul(0.3))) as any;
    }

    const group = new THREE.Group();
    const geometries: THREE.BufferGeometry[] = [];
    const addTo = (
      parent: THREE.Object3D,
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      at: [number, number, number],
      scale: [number, number, number],
      tiltX = 0,
      tiltZ = 0
    ) => {
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...at);
      mesh.scale.set(...scale);
      mesh.rotation.set(tiltX, 0, tiltZ);
      parent.add(mesh);
      return mesh;
    };
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, at: [number, number, number], scale: [number, number, number], tiltX = 0, tiltZ = 0) =>
      addTo(group, geometry, material, at, scale, tiltX, tiltZ);

    const b = body;
    // 头胸部背甲：加入浅中窝与隆起眼区弧度
    add(
      shaped(
        (p) => {
          const front = Math.max(0, p.y);
          const fovea = Math.exp(-((p.x * 3.5) ** 2 + (p.y + 0.12) ** 2 * 6)) * 0.14;
          p.x *= 1 - front * 0.36;
          p.z *= 0.78 + front * 0.28 - Math.max(0, -p.z) * 0.32 - (p.z > 0 ? fovea : 0);
        },
        40,
        24
      ),
      shell,
      [0, b * 0.18, b * 0.06],
      [b * 0.21, b * 0.27, b * 0.15]
    );

    const eyeBall = new THREE.SphereGeometry(1, 12, 10);
    geometries.push(eyeBall);
    for (const [ex, ey, ez, r] of [
      [0.03, 0.43, 0.15, 0.023],
      [-0.03, 0.43, 0.15, 0.023],
      [0.036, 0.39, 0.17, 0.02],
      [-0.036, 0.39, 0.17, 0.02],
      [0.082, 0.41, 0.12, 0.014],
      [-0.082, 0.41, 0.12, 0.014],
      [0.088, 0.38, 0.13, 0.013],
      [-0.088, 0.38, 0.13, 0.013]
    ]) {
      const m = new THREE.Mesh(eyeBall, eye);
      m.position.set(ex * b, ey * b, ez * b);
      m.scale.setScalar(r * b);
      group.add(m);
    }

    // 雕刻一对带弯曲锐利毒牙的螯肢
    for (const s of [-1, 1]) {
      add(
        shaped((p) => (p.y *= 1 + Math.max(0, p.y) * 0.22)),
        shell,
        [s * b * 0.052, b * 0.45, b * 0.03],
        [b * 0.05, b * 0.082, b * 0.045],
        -0.5
      );
      add(new THREE.ConeGeometry(1, 3.2, 8), eye, [s * b * 0.05, b * 0.51, -b * 0.018], [b * 0.012, b * 0.018, b * 0.012], Math.PI * 0.78, -s * 0.25);
    }

    const abdomen = add(
      shaped(
        (p) => {
          const front = Math.max(0, p.y);
          // 添加轻微背肌点压微凹凸，提升生物写实感
          const dimple = (Math.exp(-(((Math.abs(p.x) - 0.28) * 6) ** 2 + ((p.y - 0.1) * 5) ** 2)) + Math.exp(-(((Math.abs(p.x) - 0.22) * 6) ** 2 + ((p.y + 0.22) * 5) ** 2))) * 0.055;
          if (species === "jewel") {
            p.x *= 1.45 - Math.max(0, -p.y) * 0.32;
            p.z *= 0.66 + (1 - Math.abs(p.x) * 0.4) * 0.25 - (p.z > 0 ? dimple : 0);
            p.y *= 0.92;
          } else if (species === "tiger") {
            p.x *= 1.05 - Math.max(0, -p.y) * 0.42 + Math.sin(p.y * 8) * 0.045;
            p.z *= 0.8 + front * 0.16 - (p.z > 0 ? dimple : 0);
            p.y *= 1.18;
          } else {
            p.z *= 0.95 + front * 0.15 - (p.z > 0 ? dimple : 0);
            p.x *= 1.15 - Math.max(0, -p.y) * 0.22;
          }
        },
        56,
        36
      ),
      belly,
      species === "tiger" ? [0, -b * 0.36, b * 0.11] : [0, -b * 0.28, b * 0.12],
      species === "jewel" ? [b * 0.36, b * 0.3, b * 0.22] : species === "tiger" ? [b * 0.27, b * 0.43, b * 0.22] : [b * 0.34, b * 0.38, b * 0.26]
    );

    if (species === "jewel") {
      const thornGeo = new THREE.ConeGeometry(1, 4.2, 8);
      geometries.push(thornGeo);
      for (const s of [-1, 1]) {
        // 棘刺基座内收嵌入背甲缘，避免悬浮脱离腹壳
        add(thornGeo, shell, [s * b * 0.36, -b * 0.14, b * 0.14], [b * 0.04, b * 0.056, b * 0.04], 0.15, -s * 1.18);
        add(thornGeo, shell, [s * b * 0.42, -b * 0.3, b * 0.13], [b * 0.042, b * 0.068, b * 0.042], -0.15, -s * 1.38);
        add(thornGeo, shell, [s * b * 0.18, -b * 0.48, b * 0.11], [b * 0.032, b * 0.05, b * 0.032], -0.95, -s * 0.55);
      }
    }

    // 尾部 3 对精细小纺器圆锥凸起（按品种真实腹尾轮廓紧贴表面）
    const spinY = species === "jewel" ? -b * 0.52 : species === "tiger" ? -b * 0.79 : -b * 0.61;
    const spinGeo = new THREE.ConeGeometry(1, 2.2, 8);
    geometries.push(spinGeo);
    for (const s of [-1, 1]) {
      add(spinGeo, shell, [s * b * 0.022, spinY, b * 0.075], [b * 0.015, b * 0.021, b * 0.015], Math.PI * 0.96, s * 0.12);
      add(spinGeo, shell, [s * b * 0.011, spinY - b * 0.01, b * 0.066], [b * 0.011, b * 0.016, b * 0.011], Math.PI * 1.04, s * 0.06);
    }

    const legCount = 8 * SEGMENTS.length + 2 * 3;
    const tube = new THREE.CylinderGeometry(0.8, 1, 1, 12, 1).translate(0, 0.5, 0);
    const segments = new THREE.InstancedMesh(tube, limb, legCount);
    segments.frustumCulled = false;
    const knob = new THREE.SphereGeometry(1, 10, 8);
    const joints = new THREE.InstancedMesh(knob, limb, legCount);
    joints.frustumCulled = false;
    const spike = new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0);
    const spines = new THREE.InstancedMesh(spike, limb, 8 * 13);
    spines.frustumCulled = false;

    const beamGeo = new THREE.CylinderGeometry(0.0022, 0.0022, 1, 6).translate(0, 0.5, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: "#d9f9ff",
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const silkBeam = new THREE.Mesh(beamGeo, beamMat);
    silkBeam.visible = false;
    silkBeam.frustumCulled = false;

    geometries.push(tube, knob, spike, beamGeo);

    // 五阶进化外观装饰子组（II ~ V 阶逐步显现），直接随主组与 abdomen 缩放变化
    const evoTier2 = new THREE.Group();
    const evoTier3 = new THREE.Group();
    const evoTier4 = new THREE.Group();
    const evoTier5 = new THREE.Group();
    const crestGeo = new THREE.ConeGeometry(1, 3.2, 8);
    const ridgeGeo = new THREE.SphereGeometry(1, 14, 10);
    geometries.push(crestGeo, ridgeGeo);

    // 2 阶（蜕皮 II）：头胸流线脊棱 + 腹部肩甲微隆
    for (const s of [-1, 1]) {
      addTo(evoTier2, ridgeGeo, shell, [s * b * 0.14, b * 0.18, b * 0.14], [b * 0.045, b * 0.17, b * 0.045], 0.12, s * 0.18);
      addTo(evoTier2, ridgeGeo, belly, [s * b * 0.19, -b * 0.1, b * 0.19], [b * 0.095, b * 0.11, b * 0.06], 0.25, -s * 0.32);
    }
    // 3 阶（猎手 III）：背甲猎手双侧棘 + 加长锋锐螯角
    for (const s of [-1, 1]) {
      addTo(evoTier3, crestGeo, shell, [s * b * 0.2, b * 0.08, b * 0.13], [b * 0.028, b * 0.046, b * 0.028], -0.42, -s * 0.95);
      addTo(evoTier3, crestGeo, crownMat, [s * b * 0.08, b * 0.44, b * 0.09], [b * 0.018, b * 0.038, b * 0.018], 0.48, -s * 0.28);
    }
    // 4 阶（领主 IV）：腹部两侧琉璃领主 4 对护刺 + 眼区星芒护棱
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const ay = -b * (0.14 + k * 0.12);
        const ax = b * (0.28 - k * 0.028) * (species === "jewel" ? 1.15 : species === "tiger" ? 0.88 : 1.0);
        addTo(evoTier4, crestGeo, crownMat, [s * ax, ay, b * 0.15], [b * 0.022, b * (0.044 - k * 0.004), b * 0.022], -0.18 - k * 0.14, -s * 1.18);
      }
      addTo(evoTier4, ridgeGeo, crownMat, [s * b * 0.068, b * 0.34, b * 0.17], [b * 0.026, b * 0.06, b * 0.02], 0.22, s * 0.25);
    }
    // 5 阶（完整体 V）：背部鎏金流光王冠脊线 + 尾端对称扇形角冠羽棘
    addTo(evoTier5, ridgeGeo, crownMat, [0, b * 0.16, b * 0.195], [b * 0.048, b * 0.22, b * 0.036], 0.08, 0);
    addTo(evoTier5, crestGeo, crownMat, [0, -b * 0.06, b * 0.29], [b * 0.032, b * 0.065, b * 0.032], -0.58, 0);
    for (const s of [-1, 1]) {
      addTo(evoTier5, crestGeo, crownMat, [s * b * 0.12, spinY + b * 0.04, b * 0.2], [b * 0.028, b * 0.068, b * 0.028], -1.05, -s * 0.62);
      addTo(evoTier5, crestGeo, crownMat, [s * b * 0.2, spinY + b * 0.12, b * 0.21], [b * 0.024, b * 0.058, b * 0.024], -0.82, -s * 0.96);
    }
    evoTier2.visible = false;
    evoTier3.visible = false;
    evoTier4.visible = false;
    evoTier5.visible = false;
    group.add(evoTier2, evoTier3, evoTier4, evoTier5);

    return {
      group,
      abdomen,
      evoTier2,
      evoTier3,
      evoTier4,
      evoTier5,
      evoGlow,
      segments,
      joints,
      spines,
      silkBeam,
      beamMat,
      materials: [shell, belly, limb, eye, crownMat, beamMat],
      geometries
    };
  }, [species, body]);
  useDispose(...parts.materials, ...parts.geometries);

  const state = useMemo(
    () => ({
      route: [] as number[],
      leg: 0,
      u: 0,
      speed: 0,
      dash: 0,
      frozen: 0,
      wait: 0,
      dip: 0,
      tug: 2,
      home: true,
      seen: 0,
      at: new THREE.Vector3(),
      heading: new THREE.Vector3(0, -1, 0),
      yaw: -Math.PI / 2,
      started: false,
      aiMode: "idle" as "idle" | "alert" | "chasing" | "wrapping" | "returning" | "eating" | "relocating" | "repairing",
      preyId: -1,
      eatTargetId: -1,
      relocateNode: -1,
      relocateRepairSeg: -1,
      storageNode: -1,
      alertTimer: 0,
      wrapTimer: 0,
      eatTimer: 0,
      lastEatSound: 0,
      idleSince: 0,
      repairSeg: -1,
      repairStage: "to_start" as "to_start" | "weaving",
      weaveProgress: 0,
      weaveFrom: new THREE.Vector3(),
      weaveTo: new THREE.Vector3(),
      lastPeelSound: 0,
      surfNormal: new THREE.Vector3(0, 0, 1),
      curScale: EVO_STAGES[0].scale as number,
      lastEvoStage: 1,
      evolveBurst: 0,
      digestPulse: 0,
      legs: Array.from({ length: 8 }, (_, i): Leg => {
        const side = i < 4 ? -1 : 1;
        const k = i % 4;
        return {
          side,
          k,
          set: (k + (side > 0 ? 1 : 0)) % 2,
          node: -1,
          foot: new THREE.Vector3(),
          from: new THREE.Vector3(),
          to: new THREE.Vector3(),
          swing: -1,
          swingFor: 0.1,
          toNode: -1,
          low: false
        };
      }),
      time: 0
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [web, species]
  );

  const s3 = useMemo(
    () => ({
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      d: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      want: new THREE.Vector3(),
      hip: new THREE.Vector3(),
      across: new THREE.Vector3(),
      safeFoot: new THREE.Vector3(),
      spinneret: new THREE.Vector3(),
      beamEnd: new THREE.Vector3(),
      surfPos: new THREE.Vector3(),
      surfNorm: new THREE.Vector3(0, 0, 1),
      fwd: new THREE.Vector3(0, -1, 0),
      jointRel: new THREE.Vector3(),
      joints: Array.from({ length: 7 }, () => new THREE.Vector3()),
      basis: new THREE.Matrix4(),
      invBasis: new THREE.Matrix4(),
      localJ: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      m: new THREE.Matrix4(),
      s: new THREE.Vector3(),
      y: new THREE.Vector3(0, 1, 0),
      z: new THREE.Vector3(0, 0, 1)
    }),
    []
  );

  const node = (i: number, out: THREE.Vector3) => out.set(web.position[i * 3], web.position[i * 3 + 1], web.position[i * 3 + 2]);

  const grip = (at: THREE.Vector3, reach: number, leg: Leg, avoid = -1) => {
    const p = web.position;
    const held = state.legs.map((l) => (l.swing >= 0 ? l.toNode : l.node));
    const hx = state.heading.x;
    const hy = state.heading.y;
    const rx = s3.right.x;
    const ry = s3.right.y;

    const search = (angleTol: number, minSide: number) => {
      let best = -1;
      let bestD = reach * reach;
      for (let i = 0; i < web.count; i++) {
        if (i === avoid || web.pinned[i] || held.includes(i)) continue;
        const px = p[i * 3];
        const py = p[i * 3 + 1];
        const pz = p[i * 3 + 2];

        const relX = px - state.at.x;
        const relY = py - state.at.y;
        const curBody = body * state.curScale;
        if (relX * relX + relY * relY < (curBody * 0.54) ** 2) continue;
        const localSide = (relX * rx + relY * ry) * leg.side;
        if (localSide < curBody * minSide) continue;
        const localFwd = relX * hx + relY * hy;
        const ang = Math.atan2(localSide, localFwd);
        if (Math.abs(ang - AIM[leg.k]) > angleTol) continue;

        const d = (px - at.x) ** 2 + (py - at.y) ** 2 + (pz - at.z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };

    const strict = search(0.66, 0.24);
    if (strict >= 0) return strict;
    return search(0.92, 0.16);
  };

  useFrame((_, rawDelta) => {
    const realDt = Math.min(rawDelta, 1 / 30);
    if (!active) {
      state.seen = alarm.at;
      return;
    }
    const delta = realDt * eco.timeScale;
    const s = state;
    s.time += delta;
    const { a, b, d, right, up, want, hip, across, safeFoot, joints, basis, q, m, spinneret, beamEnd, surfPos, surfNorm, fwd, jointRel } = s3;

    // 进化成长状态追踪：每吃 3 只升一阶，最高 5 阶完整体
    const evo = getEvolutionState(eco.eatenCount);
    if (eco.eatenCount === 0 && s.lastEvoStage > 1) {
      s.lastEvoStage = 1;
      s.curScale = evo.scale;
      s.evolveBurst = 0;
      s.digestPulse = 0;
    } else if (evo.stage > s.lastEvoStage) {
      s.lastEvoStage = evo.stage;
      s.evolveBurst = 1;
      triggerPulse(s.at.x, s.at.y, s.at.z, "#ffe066", 1.35, 2.3);
      triggerPulse(s.at.x, s.at.y, s.at.z, "#ff52d9", 1.05, 1.85);
      sound.playChime(0.3, 1.08, s.at.x * 0.4);
      sound.playChime(0.26, 1.48, s.at.x * 0.4);
    }
    s.curScale += (evo.scale - s.curScale) * (1 - Math.exp(-realDt * 3.5));
    s.evolveBurst = Math.max(0, s.evolveBurst - realDt * 0.48);
    s.digestPulse = Math.max(0, s.digestPulse - realDt * 0.65);
    parts.evoGlow.value += (evo.glow + s.evolveBurst * 0.9 - parts.evoGlow.value) * (1 - Math.exp(-realDt * 6));
    parts.evoTier2.visible = evo.stage >= 2;
    parts.evoTier3.visible = evo.stage >= 3;
    parts.evoTier4.visible = evo.stage >= 4;
    parts.evoTier5.visible = evo.stage >= 5;

    const effBody = body * s.curScale;
    const effLegLength = legLength * s.curScale;

    const turn = (toward: number, rate: number) => {
      const by = Math.atan2(Math.sin(toward - s.yaw), Math.cos(toward - s.yaw));
      s.yaw += by * (1 - Math.exp(-delta * rate));
      s.heading.set(Math.cos(s.yaw), Math.sin(s.yaw), 0);
    };

    // 限速连续位移：杜绝任何状态切换或断网时的视觉瞬移与位置闪烁
    const moveToward = (target: THREE.Vector3, maxSpeed: number) => {
      const dx = target.x - s.at.x;
      const dy = target.y - s.at.y;
      const dz = target.z - s.at.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1e-6) return 0;
      const stepMax = Math.max(1e-5, maxSpeed * delta);
      if (dist <= stepMax) {
        s.at.copy(target);
        return 0;
      }
      const k = stepMax / dist;
      s.at.x += dx * k;
      s.at.y += dy * k;
      s.at.z += dz * k;
      return dist - stepMax;
    };

    const currentAnchorNode = () => (s.route.length > 1 ? s.route[Math.min(s.leg + 1, s.route.length - 1)] : (s.route[0] ?? web.hub));

    const curNode = currentAnchorNode();
    const outOfBounds = Math.abs(s.at.z) > 0.75 || Math.hypot(s.at.x, s.at.y) > 2.2;
    const isRepairingNow = s.aiMode === "repairing" && s.repairStage === "weaving";

    // 仅当有「路径可达」的被困猎物时才中断去捕猎；若下方猎物因断网不可达，蜘蛛绝不卡死而是专心把路修通
    const reachablePrey = eco.prey.find((pr) => pr.phase === "trapped" && web.isNodeOnWeb(pr.node) && web.path(curNode, pr.node).length >= 1);
    const unreachablePrey = !reachablePrey ? eco.prey.find((pr) => pr.phase === "trapped" && web.isNodeOnWeb(pr.node)) : undefined;
    const lockedPrey = eco.prey.find((pr) => pr.id === s.preyId && pr.phase !== "stored" && pr.phase !== "consumed" && pr.phase !== "falling" && pr.phase !== "escaped");

    // 统一连续选丝函数：支持由网内或树枝固定锚点起手，并在重度破损时优先编织外框/放射骨架、杜绝往返空跑
    const startNextRepair = (fromNode: number) => {
      const broken = web.getBrokenSegments();
      if (broken.length === 0) return false;
      const { visited } = web.getMainConnectedSet();
      const heavyRebuild = broken.length > 60;
      const kindBonus = (kind: Kind) => (!heavyRebuild ? 0 : kind === Kind.Frame ? -0.65 : kind === Kind.Spoke ? -0.45 : kind === Kind.Hub ? -0.3 : 0);

      let chosenSeg = -1;
      let chosenStart = -1;
      let bestScore = Infinity;

      for (const segIdx of broken) {
        const seg = web.segments[segIdx];
        const anchors: [number, number][] = [
          [seg.a, seg.b],
          [seg.b, seg.a]
        ];
        for (const [startNode, endNode] of anchors) {
          if (!web.isRepairAnchorReady(startNode, visited) || web.path(fromNode, startNode).length < 1) continue;
          const ax = web.position[startNode * 3];
          const ay = web.position[startNode * 3 + 1];
          const pinPenalty = web.pinned[startNode] ? 0.35 : 0;
          const dA = Math.hypot(ax - s.at.x, ay - s.at.y) - (startNode === fromNode ? 0.25 : 0) + pinPenalty + kindBonus(seg.kind);
          let preyBias = 0;
          if (unreachablePrey) {
            web.getRepairEndpointPos(endNode, s.weaveTo, visited);
            preyBias = Math.hypot(s.weaveTo.x - unreachablePrey.position.x, s.weaveTo.y - unreachablePrey.position.y) * 0.85;
          }
          const score = dA + preyBias;
          if (score < bestScore) {
            bestScore = score;
            chosenSeg = segIdx;
            chosenStart = startNode;
          }
        }
      }

      if (chosenSeg >= 0) {
        const seg = web.segments[chosenSeg];
        if (chosenStart === seg.b) {
          const tmp = seg.a;
          seg.a = seg.b;
          seg.b = tmp;
        }
        const route = web.path(fromNode, seg.a);
        s.aiMode = "repairing";
        s.repairSeg = chosenSeg;
        s.repairStage = route.length > 1 ? "to_start" : "weaving";
        s.weaveProgress = 0;
        s.relocateRepairSeg = -1;
        s.home = false;
        s.route = route.length > 1 ? route : [seg.a];
        s.leg = 0;
        s.u = 0;
        return true;
      }

      // 第二轮兜底：跨区孤岛或全网 0 丝，锁死目标段索引 relocateRepairSeg 并飞往最近锚点直接开织
      let jumpAnchor = -1;
      let jumpSeg = -1;
      let jumpScore = Infinity;
      for (const segIdx of broken) {
        const seg = web.segments[segIdx];
        for (const anchor of [seg.a, seg.b]) {
          if (!web.isRepairAnchorReady(anchor, visited)) continue;
          const pinPenalty = web.pinned[anchor] ? 0.35 : 0;
          const score = Math.hypot(web.position[anchor * 3] - s.at.x, web.position[anchor * 3 + 1] - s.at.y) + pinPenalty + kindBonus(seg.kind);
          if (score < jumpScore) {
            jumpScore = score;
            jumpAnchor = anchor;
            jumpSeg = segIdx;
          }
        }
      }
      if (jumpAnchor >= 0 && jumpSeg >= 0) {
        if (jumpAnchor === fromNode) {
          const seg = web.segments[jumpSeg];
          if (seg.b === jumpAnchor) {
            const tmp = seg.a;
            seg.a = seg.b;
            seg.b = tmp;
          }
          s.aiMode = "repairing";
          s.repairSeg = jumpSeg;
          s.repairStage = "weaving";
          s.weaveProgress = 0;
          s.relocateRepairSeg = -1;
          s.route = [jumpAnchor];
          s.leg = 0;
          s.u = 0;
          s.home = false;
          return true;
        }
        s.aiMode = "relocating";
        s.relocateNode = jumpAnchor;
        s.relocateRepairSeg = jumpSeg;
        s.route = [jumpAnchor];
        s.leg = 0;
        s.u = 0;
        s.repairSeg = -1;
        s.home = false;
        return true;
      }
      return false;
    };

    // 断丝与越界归网安全护栏：改用平滑牵引丝模式 relocating，绝不做任何单帧瞬移
    if (s.started && !isRepairingNow && (!web.isRepairAnchorReady(curNode) || outOfBounds)) {
      if (s.aiMode === "returning" && lockedPrey) {
        lockedPrey.phase = "falling";
        lockedPrey.age = 0;
        lockedPrey.velocity.set((Math.random() - 0.5) * 0.25, -0.35, (Math.random() - 0.5) * 0.2);
      }
      if (s.aiMode !== "relocating" || s.relocateNode < 0 || !web.isRepairAnchorReady(s.relocateNode)) {
        const safeNode = outOfBounds ? web.findNearestWebNode(0, 0.1, 0) : web.findNearestWebNode(s.at.x, s.at.y, s.at.z);
        s.preyId = -1;
        s.eatTargetId = -1;
        s.repairSeg = -1;
        s.relocateRepairSeg = -1;
        s.storageNode = -1;
        if (safeNode >= 0) {
          s.aiMode = "relocating";
          s.relocateNode = safeNode;
          s.route = [safeNode];
          s.leg = 0;
          s.u = 0;
        }
      }
    } else if (s.route.length > 1 && s.leg < s.route.length - 1) {
      const nextHop = s.route[s.leg + 1];
      if (!web.isRepairAnchorReady(nextHop)) {
        const safeNode = web.findNearestWebNode(s.at.x, s.at.y, s.at.z);
        if (safeNode >= 0) {
          s.aiMode = "relocating";
          s.relocateNode = safeNode;
          s.relocateRepairSeg = -1;
          s.route = [safeNode];
          s.leg = 0;
          s.u = 0;
          s.repairSeg = -1;
        }
      }
    }

    if (reachablePrey && (s.aiMode === "idle" || s.aiMode === "repairing")) {
      s.preyId = reachablePrey.id;
      s.aiMode = "alert";
      s.alertTimer = 0.22;
      s.repairSeg = -1;
      s.route = [currentAnchorNode()];
      s.leg = 0;
      s.u = 0;
      s.home = false;
      pulseUniforms.alertGlow.value = 1;
    }

    eco.activity = s.aiMode;
    eco.brokenCount = web.countBroken();
    notifyEco();

    parts.silkBeam.visible = false;

    if (s.aiMode === "alert") {
      pulseUniforms.alertGlow.value = Math.max(pulseUniforms.alertGlow.value, 0.95);
      if (lockedPrey) {
        turn(Math.atan2(lockedPrey.position.y - s.at.y, lockedPrey.position.x - s.at.x), 12);
      }
      s.alertTimer -= realDt;
      if (s.alertTimer <= 0) {
        if (lockedPrey) {
          const route = web.path(currentAnchorNode(), lockedPrey.node);
          if (route.length > 1) {
            s.route = route;
            s.leg = 0;
            s.u = 0;
            s.home = false;
            s.dash = 0.45;
            s.frozen = 0;
            s.aiMode = "chasing";
          } else if (route.length === 1) {
            s.aiMode = "wrapping";
            s.wrapTimer = 0;
          } else {
            s.aiMode = "idle";
            s.preyId = -1;
          }
        } else {
          s.aiMode = "idle";
          s.preyId = -1;
        }
      }
    } else if (s.aiMode === "chasing") {
      pulseUniforms.alertGlow.value = Math.max(pulseUniforms.alertGlow.value, 0.75);
      if (!lockedPrey) {
        s.aiMode = "idle";
        s.preyId = -1;
      }
    } else if (s.aiMode === "wrapping") {
      pulseUniforms.alertGlow.value = Math.max(pulseUniforms.alertGlow.value, 0.55);
      if (!lockedPrey) {
        s.aiMode = "idle";
        s.preyId = -1;
      } else {
        lockedPrey.phase = "wrapping";
        s.wrapTimer += delta;
        // 放慢裹茧过程至 5.5 秒，细腻呈现蜘蛛缓慢绕丝打包过程
        lockedPrey.wrap = Math.min(1, s.wrapTimer / 5.5);

        node(lockedPrey.node, want);
        const orbitAng = s.wrapTimer * 1.45;
        const orbitR = effBody * 0.16;
        want.x += Math.cos(orbitAng) * orbitR;
        want.y += Math.sin(orbitAng) * orbitR;
        moveToward(want, topSpeed * 1.1);

        const faceToPrey = Math.atan2(lockedPrey.position.y - s.at.y, lockedPrey.position.x - s.at.x);
        turn(faceToPrey + Math.sin(s.wrapTimer * 4.2) * 0.25, 6.5);

        if (s.time - s.lastPeelSound > 0.48) {
          s.lastPeelSound = s.time;
          sound.playSilk(0.14, 1.0 + Math.random() * 0.25, s.at.x * 0.4);
        }

        spinneret.set(0, -effBody * 0.65, effBody * 0.07).applyMatrix4(basis);
        beamEnd.copy(lockedPrey.position);
        parts.silkBeam.visible = true;
        parts.beamMat.color.set(look.silk);

        if (lockedPrey.wrap >= 1) {
          lockedPrey.phase = "carrying";
          // 若网面已有旧挂茧，把新茧放到旧茧旁边；否则放到网心正下方
          const oldCocoon = eco.prey.find((pr) => pr !== lockedPrey && pr.phase === "stored" && web.isNodeOnWeb(pr.node));
          const targetNode = oldCocoon ? web.findAdjacentStorageNode(oldCocoon.node) : web.findCenterStorageNode();
          const finalNode = targetNode >= 0 ? targetNode : lockedPrey.node;
          s.storageNode = finalNode;
          const route = web.path(lockedPrey.node, finalNode);
          s.aiMode = "returning";
          s.home = true;
          if (route.length > 1) {
            s.route = route;
            s.leg = 0;
            s.u = 0;
          } else {
            lockedPrey.phase = "stored";
            lockedPrey.node = finalNode;
            lockedPrey.eatProgress = 0;
            s.preyId = -1;
            sound.playChime(0.22, 0.9, s.at.x * 0.4);
            if (oldCocoon && oldCocoon !== lockedPrey) {
              // 放下新茧后，立即转向吃掉旁边的旧茧
              s.aiMode = "eating";
              s.eatTargetId = oldCocoon.id;
              s.eatTimer = 0;
              s.lastEatSound = s.time;
            } else {
              const homeTarget = web.isNodeOnWeb(web.hub) ? web.hub : web.findNearestWebNode(0, 0.1, 0);
              const homeRoute = homeTarget >= 0 ? web.path(finalNode, homeTarget) : [];
              s.aiMode = "idle";
              s.idleSince = s.time;
              if (homeRoute.length > 1) {
                s.route = homeRoute;
                s.leg = 0;
                s.u = 0;
                s.home = true;
              }
            }
            notifyEco(true);
          }
        }
      }
    } else if (s.aiMode === "returning") {
      if (lockedPrey) {
        lockedPrey.position.copy(s.at).addScaledVector(fwd, effBody * 0.46).addScaledVector(up, effBody * 0.14);
      }
    } else if (s.aiMode === "eating") {
      // 正在进食旧丝茧（2.8 秒后消化移除，然后继续捕猎或织网）
      const eatTarget = eco.prey.find((pr) => pr.id === s.eatTargetId && pr.phase === "stored");
      if (!eatTarget || !web.isNodeOnWeb(eatTarget.node)) {
        s.eatTargetId = -1;
        s.aiMode = "idle";
        s.idleSince = s.time - 1.4;
      } else {
        s.eatTimer += delta;
        eatTarget.eatProgress = Math.min(1, s.eatTimer / 2.8);
        node(eatTarget.node, want);
        const faceEat = Math.atan2(want.y - s.at.y, want.x - s.at.x);
        turn(faceEat, 7.5);
        want.x -= Math.cos(faceEat) * effBody * 0.28;
        want.y -= Math.sin(faceEat) * effBody * 0.28;
        moveToward(want, topSpeed * 0.9);

        if (s.time - s.lastEatSound > 0.55) {
          s.lastEatSound = s.time;
          sound.playSilk(0.11, 0.78 + Math.random() * 0.22, s.at.x * 0.4);
        }
        if (s.eatTimer >= 2.8) {
          eatTarget.phase = "consumed";
          eatTarget.age = 0;
          eco.eatenCount += 1;
          s.digestPulse = 1;
          s.eatTargetId = -1;
          s.aiMode = "idle";
          s.idleSince = s.time - 1.5;
          triggerPulse(s.at.x, s.at.y, s.at.z, look.pulseColor, 0.55, 1.5);
          notifyEco(true);
        }
      }
    } else if (s.aiMode === "relocating") {
      // 平滑沿着安全牵引丝滑向最近完好网位/树枝锚点，到达即立刻编织锁定段，绝不往返空跑
      const heavyRebuild = web.countBroken() > 60;
      if (s.relocateNode < 0 || !web.isRepairAnchorReady(s.relocateNode)) {
        const nextSafe = web.findNearestWebNode(s.at.x, s.at.y, s.at.z);
        s.relocateRepairSeg = -1;
        if (nextSafe >= 0) {
          s.relocateNode = nextSafe;
        } else {
          s.aiMode = "idle";
          s.relocateNode = -1;
        }
      }
      if (s.relocateNode >= 0) {
        node(s.relocateNode, want);
        d.subVectors(want, s.at).setZ(0);
        if (d.lengthSq() > 1e-8) turn(Math.atan2(d.y, d.x), 10);
        const leftDist = moveToward(want, topSpeed * (heavyRebuild ? 1.95 : 1.55));
        spinneret.set(0, -effBody * 0.65, effBody * 0.07).applyMatrix4(basis);
        beamEnd.copy(want);
        parts.silkBeam.visible = true;
        parts.beamMat.color.set(look.silk);
        if (leftDist <= 0.025) {
          const arrivedNode = s.relocateNode;
          const pendingSeg = s.relocateRepairSeg;
          s.route = [arrivedNode];
          s.leg = 0;
          s.u = 0;
          s.relocateNode = -1;
          s.relocateRepairSeg = -1;
          const targetSeg = pendingSeg >= 0 ? web.segments[pendingSeg] : null;
          if (!reachablePrey && eco.autoRepair && targetSeg && !targetSeg.alive && (targetSeg.a === arrivedNode || targetSeg.b === arrivedNode)) {
            if (targetSeg.b === arrivedNode) {
              const tmp = targetSeg.a;
              targetSeg.a = targetSeg.b;
              targetSeg.b = tmp;
            }
            s.aiMode = "repairing";
            s.repairSeg = pendingSeg;
            s.repairStage = "weaving";
            s.weaveProgress = 0;
            s.home = false;
            notifyEco(true);
          } else if (!reachablePrey && eco.autoRepair && web.countBroken() > 0 && startNextRepair(arrivedNode)) {
            notifyEco(true);
          } else {
            s.aiMode = "idle";
            s.idleSince = s.time - 0.85;
          }
        }
      }
    } else if (s.aiMode === "repairing") {
      const seg = s.repairSeg >= 0 ? web.segments[s.repairSeg] : null;
      if (!seg || seg.alive) {
        s.repairSeg = -1;
        if (!(!reachablePrey && eco.autoRepair && startNextRepair(currentAnchorNode()))) {
          s.aiMode = "idle";
        }
      } else if (s.repairStage === "weaving") {
        const mainSet = web.getMainConnectedSet().visited;
        web.getRepairEndpointPos(seg.a, s.weaveFrom, mainSet);
        web.getRepairEndpointPos(seg.b, s.weaveTo, mainSet);
        const onMainA = web.isRepairAnchorReady(seg.a, mainSet);
        const onMainB = web.isRepairAnchorReady(seg.b, mainSet);
        if (!onMainA && !onMainB) {
          const safe = web.findNearestWebNode(s.at.x, s.at.y, s.at.z);
          s.aiMode = "idle";
          s.repairSeg = -1;
          s.idleSince = s.time - 0.7;
          if (safe >= 0) {
            s.route = [safe];
            s.leg = 0;
            s.u = 0;
          }
        } else {
          // 连续限速爬向另一端 s.weaveTo（重度重建时提速至 1.85x），绝不因风摆或固定点起手而卡死
          const heavyRebuild = web.countBroken() > 60;
          s.weaveProgress += delta;
          const leftDist = moveToward(s.weaveTo, topSpeed * (heavyRebuild ? 1.85 : 1.35));
          d.subVectors(s.weaveTo, s.at).setZ(0);
          if (d.lengthSq() > 1e-8) turn(Math.atan2(d.y, d.x), 11);

          spinneret.set(0, -effBody * 0.65, effBody * 0.07).applyMatrix4(basis);
          beamEnd.copy(s.weaveFrom);
          parts.silkBeam.visible = true;
          parts.beamMat.color.set(look.pulseColor);

          if (leftDist <= 0.026 || s.weaveProgress >= 2.6) {
            web.repairSegment(s.repairSeg);
            eco.repaired += 1;
            triggerPulse(s.weaveTo.x, s.weaveTo.y, s.weaveTo.z, look.pulseColor, 0.75, 1.8);
            sound.playChime(0.22, 1.2 + Math.random() * 0.25, s.weaveTo.x * 0.4);
            const settleNode =
              web.isNodeOnWeb(seg.b) && !web.pinned[seg.b]
                ? seg.b
                : web.isNodeOnWeb(seg.a) && !web.pinned[seg.a]
                  ? seg.a
                  : web.isRepairAnchorReady(seg.b)
                    ? seg.b
                    : seg.a;
            s.route = [settleNode];
            s.leg = 0;
            s.u = 0;
            s.repairSeg = -1;
            // 不切回 idle 发呆，立刻无缝连修下一根破丝；全部修完才回网心
            if (!(!reachablePrey && eco.autoRepair && startNextRepair(settleNode))) {
              s.aiMode = "idle";
              s.idleSince = s.time;
              const homeTarget = web.isNodeOnWeb(web.hub) ? web.hub : web.findNearestWebNode(0, 0.1, 0);
              const homeRoute = homeTarget >= 0 ? web.path(settleNode, homeTarget) : [];
              if (homeRoute.length > 1) {
                s.route = homeRoute;
                s.leg = 0;
                s.u = 0;
                s.home = true;
              }
            }
            notifyEco(true);
          }
        }
      }
    }

    if (s.aiMode === "idle") {
      if (alarm.at !== s.seen && alarm.node >= 0) {
        s.seen = alarm.at;
        const route = web.path(currentAnchorNode(), alarm.node);
        if (route.length > 1) {
          s.route = route;
          s.leg = 0;
          s.u = 0;
          s.home = false;
          s.dash = 0.35 + Math.random() * 0.25;
          s.frozen = 0;
          s.idleSince = s.time;
        }
      }

      const movingIdle = s.route.length > 1 && s.leg < s.route.length - 1;
      if (!movingIdle && eco.autoRepair && (s.wait <= 0 || web.countBroken() > 0)) {
        if (s.time - s.idleSince > 0.25) {
          if (startNextRepair(currentAnchorNode())) {
            s.wait = 0;
          }
        }
      }
    }

    const isWeaving = s.aiMode === "repairing" && s.repairStage === "weaving";
    const moving = !isWeaving && s.aiMode !== "wrapping" && s.aiMode !== "alert" && s.aiMode !== "eating" && s.aiMode !== "relocating" && s.route.length > 1 && s.leg < s.route.length - 1;
    let wanted = 0;

    if (isWeaving) {
      wanted = topSpeed * (web.countBroken() > 60 ? 1.85 : 1.35);
    } else if (moving) {
      if (s.aiMode === "chasing") {
        wanted = topSpeed * 1.32;
      } else if (s.aiMode === "returning") {
        wanted = topSpeed * 0.58;
      } else if (s.aiMode === "repairing") {
        wanted = topSpeed * (web.countBroken() > 60 ? 1.85 : 1.35);
      } else {
        // 巡检与归位全程平滑移动，去掉周期性顿挫停步感
        wanted = s.home ? topSpeed * 0.55 : topSpeed;
        const left = s.route.length - 1 - s.leg - s.u;
        if (left < 3) wanted *= 0.45 + left * 0.18;
      }
    }

    s.speed += (wanted - s.speed) * (1 - Math.exp(-delta * (wanted > s.speed ? 14 : 22)));

    if (moving) {
      node(s.route[s.leg], a);
      node(s.route[s.leg + 1], b);
      s.u += (s.speed * delta) / Math.max(1e-4, a.distanceTo(b));
      while (s.u >= 1 && s.leg < s.route.length - 1) {
        s.u -= 1;
        s.leg++;
      }
      if (s.leg >= s.route.length - 1) {
        const end = s.route[s.route.length - 1];
        s.route = [end];
        s.leg = 0;
        s.u = 0;

        if (s.aiMode === "chasing") {
          s.aiMode = "wrapping";
          s.wrapTimer = 0;
        } else if (s.aiMode === "returning") {
          // 抵达储粮挂点放下新茧；若旁边已有旧挂茧则原地转向吃掉它，否则回安全网心
          const oldCocoon = eco.prey.find((pr) => pr !== lockedPrey && pr.phase === "stored" && web.isNodeOnWeb(pr.node));
          if (lockedPrey) {
            lockedPrey.phase = "stored";
            lockedPrey.node = s.storageNode >= 0 ? s.storageNode : end;
            lockedPrey.eatProgress = 0;
            triggerPulse(s.at.x, s.at.y, s.at.z, look.pulseColor, 0.7, 1.7);
            sound.playChime(0.22, 0.88, s.at.x * 0.4);
          }
          s.preyId = -1;
          s.storageNode = -1;
          if (oldCocoon && oldCocoon !== lockedPrey) {
            s.aiMode = "eating";
            s.eatTargetId = oldCocoon.id;
            s.eatTimer = 0;
            s.lastEatSound = s.time;
          } else {
            s.aiMode = "idle";
            s.idleSince = s.time;
            const homeTarget = web.isNodeOnWeb(web.hub) ? web.hub : web.findNearestWebNode(0, 0.1, 0);
            const homeRoute = homeTarget >= 0 ? web.path(end, homeTarget) : [];
            if (homeRoute.length > 1) {
              s.route = homeRoute;
              s.leg = 0;
              s.u = 0;
              s.home = true;
            }
          }
          notifyEco(true);
        } else if (s.aiMode === "repairing" && s.repairStage === "to_start") {
          s.repairStage = "weaving";
          s.weaveProgress = 0;
        } else {
          s.wait = s.home || (eco.autoRepair && web.countBroken() > 0) ? 0 : 0.45;
          s.idleSince = s.time;
        }
      } else {
        node(s.route[s.leg], a);
        node(s.route[s.leg + 1], b);
        s3.want.copy(a).lerp(b, s.u);
        d.copy(s.at);
        moveToward(s3.want, Math.max(s.speed, topSpeed * 0.5) * 1.45);
        d.subVectors(s.at, d).setZ(0);
        if (d.lengthSq() > 1e-12) turn(Math.atan2(d.y, d.x), 8.0);
      }
    } else if (!isWeaving && s.aiMode !== "wrapping" && s.aiMode !== "alert" && s.aiMode !== "eating" && s.aiMode !== "relocating") {
      const rest = s.route[0] ?? web.hub;
      node(rest, a);
      if (!s.started) s.at.copy(a);
      else moveToward(a, topSpeed * 0.9);
      if (s.wait > 0) {
        s.wait -= delta;
        if (s.wait <= 0) {
          const homeTarget = web.isNodeOnWeb(web.hub) ? web.hub : web.findNearestWebNode(0, 0.1, 0);
          const route = homeTarget >= 0 ? web.path(rest, homeTarget) : [];
          if (route.length > 1) {
            s.route = route;
            s.leg = 0;
            s.u = 0;
            s.home = true;
          }
        }
      } else if (rest === web.hub || s.home) {
        turn(-Math.PI / 2, 2.2);
        s.tug -= delta;
        if (s.tug <= 0) {
          s.tug = 6 + Math.random() * 6;
          if (!eco.autoRepair || web.countBroken() === 0) {
            const leg = s.legs.find((l) => l.k === (Math.random() < 0.6 ? 0 : 1) && l.side === (Math.random() < 0.5 ? -1 : 1));
            if (leg && leg.swing < 0 && leg.node >= 0) {
              leg.from.copy(leg.foot);
              leg.toNode = leg.node;
              leg.swing = 0;
              leg.swingFor = 0.18;
              leg.low = true;
              web.previous[leg.node * 3 + 2] -= 0.004;
              web.previous[leg.node * 3 + 1] += 0.002;
            }
          }
        }
      }
    }

    // 大风中实时贴合当前动态网面的高度与法线姿态，彻底消除蜘蛛穿网
    web.sampleSurface(s.at.x, s.at.y, surfPos, surfNorm, curNode);
    if (s.aiMode !== "relocating") {
      s.at.z += (surfPos.z - s.at.z) * (1 - Math.exp(-realDt * 28));
      if (s.at.z < surfPos.z) s.at.z = surfPos.z;
    }
    s.surfNormal.lerp(surfNorm, 1 - Math.exp(-realDt * 14)).normalize();

    up.copy(s.surfNormal);
    fwd.copy(s.heading).addScaledVector(up, -s.heading.dot(up));
    if (fwd.lengthSq() < 1e-6) fwd.set(0, -1, 0);
    else fwd.normalize();
    right.crossVectors(fwd, up).normalize();

    const lifted = s.legs.filter((leg) => leg.swing >= 0).length;
    s.dip += (lifted / 4 - s.dip) * (1 - Math.exp(-delta * 25));
    const lift = effBody * (0.42 - Math.min(1, s.speed / topSpeed) * 0.06 - s.dip * 0.03);
    basis.makeBasis(right, fwd, up);
    basis.setPosition(s.at.x + up.x * lift, s.at.y + up.y * lift, s.at.z + up.z * lift);
    parts.group.matrixAutoUpdate = false;
    parts.group.matrix.copy(basis).scale(s3.s.setScalar(s.curScale));
    parts.group.matrixWorldNeedsUpdate = true;

    // 进食腹部吞咽蠕动收缩动效 + 消化余波 + 进化蜕变舒展波
    parts.abdomen.rotation.x = Math.sin(s.time * 1.3) * 0.035;
    let abSx = 1 + Math.sin(s.time * 1.8) * 0.025;
    let abSy = 1;
    let abSz = 1 + Math.cos(s.time * 1.8) * 0.025;
    if (s.aiMode === "eating") {
      const eatRatio = Math.min(1, s.eatTimer / 2.8);
      const gulp = Math.sin(s.eatTimer * 14);
      abSx += 0.14 * gulp + eatRatio * 0.14;
      abSy += -0.1 * gulp + eatRatio * 0.08;
      abSz += 0.16 * gulp + eatRatio * 0.16;
    }
    if (s.digestPulse > 0) {
      const dWave = Math.sin(s.digestPulse * Math.PI * 3.5) * s.digestPulse;
      abSx += dWave * 0.11;
      abSy -= dWave * 0.08;
      abSz += dWave * 0.14;
    }
    if (s.evolveBurst > 0) {
      const bWave = Math.sin(s.evolveBurst * Math.PI * 2.5) * 0.22 * s.evolveBurst;
      abSx += bWave;
      abSy += bWave * 0.7;
      abSz += bWave * 1.1;
    }
    parts.abdomen.scale.set(
      (species === "jewel" ? 0.36 : species === "tiger" ? 0.27 : 0.34) * body * abSx,
      (species === "jewel" ? 0.3 : species === "tiger" ? 0.43 : 0.38) * body * abSy,
      (species === "jewel" ? 0.22 : species === "tiger" ? 0.22 : 0.26) * body * abSz
    );

    if (parts.silkBeam.visible) {
      d.subVectors(beamEnd, spinneret);
      const len = d.length();
      if (len > 1e-4) {
        q.setFromUnitVectors(s3.y, d.divideScalar(len));
        parts.silkBeam.position.copy(spinneret);
        parts.silkBeam.quaternion.copy(q);
        parts.silkBeam.scale.set(1, len, 1);
      } else {
        parts.silkBeam.visible = false;
      }
    }

    const swinging = [0, 0];
    s.legs.forEach((leg) => leg.swing >= 0 && swinging[leg.set]++);
    let slot = 0;
    const bone = (from: THREE.Vector3, to: THREE.Vector3, r: number, joint: boolean) => {
      d.subVectors(to, from);
      const length = d.length();
      q.setFromUnitVectors(s3.y, d.divideScalar(Math.max(length, 1e-9)));
      parts.segments.setMatrixAt(slot, m.compose(from, q, s3.s.set(r, length, r)));
      parts.joints.setMatrixAt(slot, m.compose(from, q, s3.s.setScalar(joint ? r * 1.02 : 0)));
      slot++;
    };

    // 身体碰撞保护椭球参数（随当前进化缩放 effBody 等比放缩），防止任何腿关节穿入体腔
    s3.invBasis.copy(basis).invert();
    const abCenterY = species === "tiger" ? -effBody * 0.36 : -effBody * 0.28;
    const abCenterZ = species === "tiger" ? effBody * 0.11 : effBody * 0.12;
    const abHalfX = (species === "jewel" ? 0.56 : species === "tiger" ? 0.33 : 0.43) * effBody;
    const abHalfY = (species === "jewel" ? 0.32 : species === "tiger" ? 0.54 : 0.42) * effBody;
    const abHalfZ = (species === "jewel" ? 0.24 : species === "tiger" ? 0.24 : 0.28) * effBody;
    const pushJointOutOfBody = (worldPt: THREE.Vector3, legSide: number) => {
      const l = s3.localJ.copy(worldPt).applyMatrix4(s3.invBasis);
      let pushed = false;

      // 1. 腹部椭球推出
      const enx = l.x / abHalfX;
      const eny = (l.y - abCenterY) / abHalfY;
      const enz = (l.z - abCenterZ) / abHalfZ;
      const ed2 = enx * enx + eny * eny + enz * enz;
      if (ed2 < 1.0) {
        const len = Math.max(1e-4, Math.sqrt(ed2));
        const sc = 1.07 / len;
        l.x = (Math.abs(l.x) < 1e-4 ? legSide * abHalfX * 0.2 : l.x) * sc;
        if (l.x * legSide < abHalfX * 0.45 && l.y < -effBody * 0.05) {
          l.x = legSide * abHalfX * 1.06;
        }
        l.y = abCenterY + (l.y - abCenterY) * sc;
        l.z = abCenterZ + (l.z - abCenterZ) * sc;
        pushed = true;
      }

      // 2. 头胸椭球推出
      const cnx = l.x / (effBody * 0.24);
      const cny = (l.y - effBody * 0.18) / (effBody * 0.29);
      const cnz = (l.z - effBody * 0.06) / (effBody * 0.18);
      const cd2 = cnx * cnx + cny * cny + cnz * cnz;
      if (cd2 < 1.0) {
        const len = Math.max(1e-4, Math.sqrt(cd2));
        const sc = 1.06 / len;
        l.x = (Math.abs(l.x) < 1e-4 ? legSide * effBody * 0.12 : l.x) * sc;
        l.y = effBody * 0.18 + (l.y - effBody * 0.18) * sc;
        l.z = effBody * 0.06 + (l.z - effBody * 0.06) * sc;
        pushed = true;
      }

      if (pushed) worldPt.copy(l).applyMatrix4(basis);
    };

    s.legs.forEach((leg) => {
      const length = effLegLength * LENGTH[leg.k];
      const angle = AIM[leg.k] + (s.speed > 0.05 ? 0 : Math.sin(s.time * 0.7 + leg.k) * 0.03);
      hip.set(leg.side * effBody * 0.2, effBody * (0.25 - leg.k * 0.05), effBody * 0.055).applyMatrix4(basis);

      const reach = length * SPAN[leg.k];
      want
        .copy(s.at)
        .addScaledVector(fwd, Math.cos(angle) * reach)
        .addScaledVector(right, Math.sin(angle) * reach * leg.side);

      if (!s.started) {
        leg.node = grip(want, length * 0.65, leg);
        if (leg.node >= 0) node(leg.node, leg.foot);
        else leg.foot.copy(want);
      }

      if (leg.swing >= 0) {
        leg.swing += delta / leg.swingFor;
        const t = Math.min(1, leg.swing);
        if (leg.toNode >= 0) node(leg.toNode, b);
        else b.copy(leg.to);
        leg.foot.lerpVectors(leg.from, b, t * t * (3 - 2 * t)).addScaledVector(up, Math.sin(t * Math.PI) * length * (leg.low ? 0.07 : 0.16));
        if (t >= 1) {
          leg.swing = -1;
          leg.node = leg.toNode;
          leg.low = false;
        }
      } else {
        if (leg.node >= 0) node(leg.node, leg.foot);
        const far = leg.foot.distanceTo(want);
        const strained = leg.foot.distanceTo(hip) > length * 0.9;

        const relX = leg.foot.x - s.at.x;
        const relY = leg.foot.y - s.at.y;
        const localSide = (relX * right.x + relY * right.y) * leg.side;
        const localFwd = relX * fwd.x + relY * fwd.y;
        const curAng = Math.atan2(localSide, localFwd);
        const crossed = localSide < effBody * 0.22 || Math.hypot(relX, relY) < effBody * 0.45 || Math.abs(curAng - AIM[leg.k]) > 0.88;

        const urgent = strained || crossed;
        const ahead = s.legs.find((o) => o.side === leg.side && o.k === leg.k - 1);
        const due = far > length * (s.speed > 0.05 ? 0.25 : 0.19) || urgent;

        if (due && (urgent || (swinging[1 - leg.set] === 0 && !(ahead && ahead.swing >= 0 && ahead.swing < 0.5)))) {
          const swingFor = urgent ? 0.065 : s.speed > 0.05 ? Math.max(0.045, 0.11 - s.speed * 0.06) : 0.14;
          d.copy(want).addScaledVector(fwd, s.speed * swingFor);
          let target = grip(d, length * 0.38, leg, leg.node);
          if (target < 0) target = grip(d, length * 0.72, leg, leg.node);
          leg.toNode = target;
          leg.to.copy(d);
          leg.from.copy(leg.foot);
          leg.swing = 0;
          leg.swingFor = swingFor;
          leg.low = false;
          swinging[leg.set]++;
        }
      }

      safeFoot.copy(leg.foot);
      const fxRel = safeFoot.x - s.at.x;
      const fyRel = safeFoot.y - s.at.y;
      const fSide = (fxRel * right.x + fyRel * right.y) * leg.side;
      const minOutSide = leg.k >= 2 ? Math.max(effBody * 0.34, abHalfX + effBody * 0.12) : effBody * 0.34;
      if (fSide < minOutSide) {
        safeFoot.addScaledVector(right, (minOutSide - fSide) * leg.side);
      }

      const L = SEGMENTS.map((f) => f * length);
      across.subVectors(safeFoot, hip);
      const rise = across.dot(up);
      across.addScaledVector(up, -rise);
      const out = Math.max(1e-6, across.length());
      across.divideScalar(out);
      const at2 = (x: number, y: number, vec: THREE.Vector3) => vec.copy(hip).addScaledVector(across, x).addScaledVector(up, y);
      const cx = L[0] * 0.9;
      const cy = L[0] * 0.4;
      const lower = L[4] + L[5];
      const slant = 1.15;
      let ax = out - Math.cos(slant) * lower;
      let ay = rise + Math.sin(slant) * lower;
      const upper = L[1];
      const middle = L[2] + L[3];
      let dx = ax - cx;
      let dy = ay - cy;
      let span = Math.hypot(dx, dy);
      const most = (upper + middle) * 0.995;
      const least = Math.abs(upper - middle) * 1.05;
      if (span > most || span < least) {
        const to = span > most ? most : least;
        ax = cx + (dx / Math.max(span, 1e-9)) * to;
        ay = cy + (dy / Math.max(span, 1e-9)) * to;
        dx = ax - cx;
        dy = ay - cy;
        span = to;
      }
      const along = (span * span + upper * upper - middle * middle) / (2 * span);
      const h = Math.sqrt(Math.max(0, upper * upper - along * along));
      const kx = cx + (dx * along) / span - (dy * h) / span;
      const ky = cy + (dy * along) / span + (dx * h) / span;
      const pk = L[2] / middle;
      const tx = kx + (ax - kx) * pk;
      const ty = ky + (ay - ky) * pk + L[2] * 0.25;
      const fx = ax + Math.cos(slant) * lower;
      const fy = ay - Math.sin(slant) * lower;
      const mt = L[4] / lower;
      at2(0, 0, joints[0]);
      at2(cx, cy, joints[1]);
      at2(kx, ky, joints[2]);
      at2(tx, ty, joints[3]);
      at2(ax, ay, joints[4]);
      at2(ax + (fx - ax) * mt, ay + (fy - ay) * mt + L[5] * 0.15, joints[5]);
      at2(fx, fy, joints[6]);
      for (let j = 1; j <= 6; j++) pushJointOutOfBody(joints[j], leg.side);
      // 约束腿部关节保持在动态网面前侧，避免大风起伏时腿节弯入网后穿模
      for (let j = 1; j <= 5; j++) {
        const jHeight = jointRel.copy(joints[j]).sub(s.at).dot(up);
        if (jHeight < effBody * 0.04) joints[j].addScaledVector(up, effBody * 0.04 - jHeight);
      }

      // 所有蜘蛛品种腿部全面纤细化，随进化缩放等比微调
      const r = effBody * 0.032 * thick;
      const taper = [1.05, 0.92, 0.78, 0.68, 0.48, 0.3];
      for (let n = 0; n < 6; n++) bone(joints[n], joints[n + 1], r * taper[n] * (species === "tiger" && n === 3 ? 1.32 : 1), n > 0);

      let spine = s.legs.indexOf(leg) * 13;
      const spike = (base: THREE.Vector3, dir: THREE.Vector3, len: number, width: number) => {
        q.setFromUnitVectors(s3.y, dir.normalize());
        parts.spines.setMatrixAt(spine++, m.compose(base, q, s3.s.set(width, len, width)));
      };
      for (const n of [1, 2, 3, 4]) {
        d.subVectors(joints[n + 1], joints[n]).normalize();
        for (let k = 0; k < 3; k++) {
          const at = (k + 1) / 4;
          s3.b.lerpVectors(joints[n], joints[n + 1], at);
          s3.a.copy(d).multiplyScalar(0.62).addScaledVector(up, 0.5).addScaledVector(across, k % 2 ? 0.44 : -0.44);
          spike(s3.b, s3.a, r * taper[n] * 2.5, r * taper[n] * 0.14);
        }
      }
      d.subVectors(joints[6], joints[5]).normalize();
      spike(joints[6], s3.a.copy(d).addScaledVector(up, -0.9), r * 0.9, r * 0.22);
    });

    const feel = s.speed < 0.05 ? 1 : 0.2;
    for (const side of [-1, 1]) {
      const tap = Math.max(0, Math.sin(s.time * 7 + side * 1.4)) * feel;
      joints[0].set(side * effBody * 0.08, effBody * 0.4, effBody * 0.08).applyMatrix4(basis);
      joints[1].set(side * effBody * 0.13, effBody * 0.55, effBody * (0.16 - tap * 0.03)).applyMatrix4(basis);
      joints[2].set(side * effBody * 0.12, effBody * (0.68 + tap * 0.02), effBody * (0.02 - tap * 0.1)).applyMatrix4(basis);
      joints[3].set(side * effBody * 0.1, effBody * 0.74, effBody * (-0.04 - tap * 0.08)).applyMatrix4(basis);
      const r = effBody * 0.025;
      bone(joints[0], joints[1], r, false);
      bone(joints[1], joints[2], r * 0.9, true);
      bone(joints[2], joints[3], r * 1.1, true);
    }

    s.started = true;
    parts.segments.instanceMatrix.needsUpdate = true;
    parts.joints.instanceMatrix.needsUpdate = true;
    parts.spines.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <primitive object={parts.group} />
      <primitive object={parts.segments} />
      <primitive object={parts.joints} />
      <primitive object={parts.spines} />
      <primitive object={parts.silkBeam} />
    </>
  );
}

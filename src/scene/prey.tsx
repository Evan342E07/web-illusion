import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three/webgpu";
import { sound } from "../audio/sound";
import { eco, emitMist, notifyEco, triggerPulse, triggerSlowmo, type PreyItem, type PreyKind } from "./eco";
import type { Look } from "./versions";
import type { Web } from "./web";

// 微距级精雕猎物系统：萤火虫 / 月神尾凤蛾 / 宝石独角仙；撞网触发 Bass Drop 音效与慢动作，邻位换挂「吃旧挂新」，大小随猎物真实变化且贴合网面法向绝不穿帮

const MAX_ACTIVE_PREY = 2;

const PREY_SPECS: Record<PreyKind, { color: string; size: number; cocoonScale: number }> = {
  firefly: { color: "#b6ff5e", size: 0.04, cocoonScale: 0.74 },
  moth: { color: "#d8ffe8", size: 0.058, cocoonScale: 1.08 },
  beetle: { color: "#4af2c8", size: 0.072, cocoonScale: 1.48 }
};

function randomPreyKind(): PreyKind {
  const r = Math.random();
  if (r < 0.4) return "firefly";
  if (r < 0.75) return "moth";
  return "beetle";
}

// 绘制带放射状精细翅脉的半透明膜翅纹理（用于萤火虫与独角仙内翅）
function makeMembraneWingTexture(tint: string, veinTint: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 128);
    const grad = ctx.createLinearGradient(0, 64, 256, 64);
    grad.addColorStop(0, tint);
    grad.addColorStop(0.7, tint);
    grad.addColorStop(1, "rgba(255,255,255,0.08)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);

    ctx.strokeStyle = veinTint;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(4, 34);
    ctx.quadraticCurveTo(125, 22, 248, 44);
    ctx.stroke();

    ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(18, 40 + i * 5);
      ctx.quadraticCurveTo(115, 48 + i * 9, 232 - i * 16, 46 + i * 13);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 构造自然叶形曲面膜翅几何（根部锚定在原点，绝非直角平面片）
function createMembraneWingGeo(length: number, width: number) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(length * 0.3, width * 0.56, length * 0.78, width * 0.42, length, width * 0.04);
  shape.bezierCurveTo(length * 0.86, -width * 0.42, length * 0.36, -width * 0.48, 0, -width * 0.08);

  const geo = new THREE.ShapeGeometry(shape, 18);
  const pos = geo.getAttribute("position");
  const uvArr = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const u = Math.max(0, Math.min(1, px / length));
    const v = Math.max(0, Math.min(1, (py + width * 0.5) / width));
    // 赋予翅面轻柔自然拱起弧度
    const camber = Math.sin(u * Math.PI) * width * 0.14 - Math.abs(py) * 0.1;
    pos.setZ(i, camber);
    uvArr[i * 2] = u;
    uvArr[i * 2 + 1] = v;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
  geo.computeVertexNormals();
  return geo;
}

function makeMothWingTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, "#d7f8e0");
    grad.addColorStop(0.55, "#aad8c4");
    grad.addColorStop(0.88, "#d4b4cf");
    grad.addColorStop(1, "#e7cad6");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // 细腻放射翅脉
    ctx.strokeStyle = "rgba(68, 102, 86, 0.42)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 10; i++) {
      ctx.beginPath();
      ctx.moveTo(16, 256);
      ctx.quadraticCurveTo(220, 60 + i * 44, 495, 36 + i * 48);
      ctx.stroke();
    }

    // 精细鳞粉斑点与波纹边
    ctx.strokeStyle = "rgba(182, 118, 138, 0.55)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(476, 16);
    ctx.quadraticCurveTo(458, 256, 480, 496);
    ctx.stroke();

    // 精美眼斑
    ctx.beginPath();
    ctx.arc(265, 228, 58, 0, Math.PI * 2);
    ctx.fillStyle = "#f2c66d";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(265, 228, 42, 0, Math.PI * 2);
    ctx.fillStyle = "#52284e";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(265, 228, 24, 0, Math.PI * 2);
    ctx.fillStyle = "#19101a";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(276, 214, 11, 0, Math.PI * 2);
    ctx.fillStyle = "#fff9ff";
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePronotumTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(128, 128, 28, 128, 128, 136);
    g.addColorStop(0, "#ff6833");
    g.addColorStop(0.75, "#e04620");
    g.addColorStop(1, "#9a2a12");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    ctx.beginPath();
    ctx.ellipse(128, 136, 56, 76, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#161110";
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCocoonTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, "#f2efe9");
    grad.addColorStop(0.5, "#e3dfd7");
    grad.addColorStop(1, "#ece9e2");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 110; i++) {
      ctx.strokeStyle = i % 3 === 0 ? "rgba(165, 162, 155, 0.42)" : "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 1.2 + (i % 3) * 0.6;
      const y0 = ((i * 19) % 256);
      const y1 = ((i * 37 + 45) % 256);
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.quadraticCurveTo(128, (y0 + y1) * 0.5 + Math.sin(i) * 28, 256, y1);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createInsectLegs(parent: THREE.Group, mat: THREE.Material, s: number, disposables: { dispose: () => void }[]) {
  const segGeo = new THREE.CylinderGeometry(s * 0.026, s * 0.016, 1, 6);
  segGeo.translate(0, 0.5, 0);
  disposables.push(segGeo);

  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const yOff = (0.8 - k * 0.85) * s * 0.34;
      const upper = new THREE.Mesh(segGeo, mat);
      upper.position.set(side * s * 0.2, yOff, -s * 0.04);
      upper.scale.set(1, s * 0.44, 1);
      upper.rotation.set(-0.28 + k * 0.26, 0, -side * 1.12);

      const lower = new THREE.Mesh(segGeo, mat);
      lower.position.set(side * s * 0.56, yOff - s * 0.14, -s * 0.12);
      lower.scale.set(0.75, s * 0.4, 0.75);
      lower.rotation.set(0.18, 0, -side * 2.15);

      parent.add(upper, lower);
    }
  }
}

function createPreyVisual(kind: PreyKind) {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const insect = new THREE.Group();
  const s = PREY_SPECS[kind].size;

  const sphereGeo = new THREE.SphereGeometry(1, 16, 12);
  const cylGeo = new THREE.CylinderGeometry(0.8, 1, 1, 8);

  // 精致两头尖纺锤形丝茧几何体 + 顶部悬丝
  const cocoonTex = makeCocoonTexture();
  const cocoonGeo = new THREE.SphereGeometry(1, 24, 18);
  const cp = cocoonGeo.getAttribute("position");
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i);
    const y = cp.getY(i);
    const z = cp.getZ(i);
    const pinch = Math.max(0.12, 1 - Math.abs(y) ** 1.8 * 0.82);
    cp.setXYZ(i, x * pinch, y * 1.38, z * pinch);
  }
  cocoonGeo.computeVertexNormals();

  const cocoonMat = new THREE.MeshStandardMaterial({
    map: cocoonTex,
    color: "#f4f1ea",
    roughness: 0.78,
    metalness: 0.02
  });
  const threadGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 1, 5);
  threadGeo.translate(0, 0.5, 0);
  const threadMat = new THREE.MeshBasicMaterial({ color: "#e8ecee", transparent: true, opacity: 0.72 });
  disposables.push(sphereGeo, cylGeo, cocoonTex, cocoonGeo, cocoonMat, threadGeo, threadMat);

  let foreLeft: THREE.Object3D = new THREE.Object3D();
  let foreRight: THREE.Object3D = new THREE.Object3D();
  let hindLeft: THREE.Object3D | null = null;
  let hindRight: THREE.Object3D | null = null;
  let glowMat: THREE.MeshStandardMaterial | null = null;
  let haloMat: THREE.MeshBasicMaterial | null = null;

  if (kind === "firefly") {
    const darkMat = new THREE.MeshStandardMaterial({ color: "#1c1614", roughness: 0.48, metalness: 0.12 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: "#09090b", roughness: 0.08, metalness: 0.45 });
    const pronotumTex = makePronotumTexture();
    const pronotumMat = new THREE.MeshStandardMaterial({ map: pronotumTex, roughness: 0.38 });
    const elytraMat = new THREE.MeshStandardMaterial({ color: "#2b2019", roughness: 0.34, metalness: 0.16 });
    const wingTex = makeMembraneWingTexture("rgba(220, 240, 255, 0.48)", "rgba(110, 128, 145, 0.7)");
    const innerWingMat = new THREE.MeshStandardMaterial({
      map: wingTex,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      roughness: 0.25
    });
    glowMat = new THREE.MeshStandardMaterial({
      color: "#d4f86b",
      emissive: "#a4ec2e",
      emissiveIntensity: 1.55,
      roughness: 0.28
    });
    haloMat = new THREE.MeshBasicMaterial({
      color: "#baff54",
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    disposables.push(darkMat, eyeMat, pronotumTex, pronotumMat, elytraMat, wingTex, innerWingMat, glowMat, haloMat);

    const head = new THREE.Mesh(sphereGeo, darkMat);
    head.position.set(0, s * 0.7, 0.002);
    head.scale.set(s * 0.25, s * 0.21, s * 0.21);
    insect.add(head);

    // 两侧亮黑复眼 + 弯曲触角
    for (const side of [-1, 1]) {
      const fEye = new THREE.Mesh(sphereGeo, eyeMat);
      fEye.position.set(side * s * 0.18, s * 0.74, s * 0.06);
      fEye.scale.setScalar(s * 0.09);
      insect.add(fEye);

      const antCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * s * 0.1, s * 0.84, s * 0.05),
        new THREE.Vector3(side * s * 0.24, s * 1.12, s * 0.14),
        new THREE.Vector3(side * s * 0.34, s * 1.38, s * 0.06)
      ]);
      const antGeo = new THREE.TubeGeometry(antCurve, 10, s * 0.018, 5, false);
      disposables.push(antGeo);
      insect.add(new THREE.Mesh(antGeo, darkMat));
    }

    const pronotum = new THREE.Mesh(sphereGeo, pronotumMat);
    pronotum.position.set(0, s * 0.44, s * 0.08);
    pronotum.scale.set(s * 0.39, s * 0.28, s * 0.16);
    insect.add(pronotum);

    // 5 节分节锥形腹部（前 3 节深褐，后 2 节为柔光发光节，彻底去除巨大发光绿球）
    for (let seg = 0; seg < 5; seg++) {
      const t = seg / 4;
      const wScale = (1 - t * 0.42) * s * 0.3;
      const mat = seg >= 3 ? glowMat : darkMat;
      const ab = new THREE.Mesh(sphereGeo, mat);
      ab.position.set(0, s * (0.14 - seg * 0.2), -s * 0.01);
      ab.scale.set(wScale, s * 0.15, wScale * 0.78);
      insect.add(ab);
    }

    const halo = new THREE.Mesh(sphereGeo, haloMat);
    halo.position.set(0, -s * 0.56, -s * 0.01);
    halo.scale.set(s * 0.28, s * 0.28, s * 0.2);
    insect.add(halo);

    // 对称弧形微张鞘翅与下方精准锚定的叶脉透明膜翅
    const elytraGeo = new THREE.SphereGeometry(1, 12, 10, 0, Math.PI);
    const wingGeo = createMembraneWingGeo(s * 1.52, s * 0.58);
    disposables.push(elytraGeo, wingGeo);

    const eL = new THREE.Mesh(elytraGeo, elytraMat);
    eL.position.set(-s * 0.08, s * 0.18, s * 0.16);
    eL.scale.set(s * 0.24, s * 0.92, s * 0.11);
    eL.rotation.set(0.2, 0, -0.36);

    const eR = new THREE.Mesh(elytraGeo, elytraMat);
    eR.position.set(s * 0.08, s * 0.18, s * 0.16);
    eR.scale.set(s * 0.24, s * 0.92, s * 0.11);
    eR.rotation.set(0.2, Math.PI, 0.36);

    const wL = new THREE.Mesh(wingGeo, innerWingMat);
    wL.position.set(-s * 0.1, s * 0.3, s * 0.14);
    wL.rotation.y = Math.PI;
    wL.rotation.z = -0.18;

    const wR = new THREE.Mesh(wingGeo, innerWingMat);
    wR.position.set(s * 0.1, s * 0.3, s * 0.14);
    wR.rotation.z = 0.18;

    insect.add(eL, eR, wL, wR);
    foreLeft = wL;
    foreRight = wR;
    createInsectLegs(insect, darkMat, s, disposables);
  } else if (kind === "moth") {
    const bodyMat = new THREE.MeshStandardMaterial({ color: "#ecefe4", roughness: 0.78 });
    const collarMat = new THREE.MeshStandardMaterial({ color: "#b66482", roughness: 0.7 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: "#120e15", roughness: 0.08, metalness: 0.35 });
    const wingTex = makeMothWingTexture();
    const wingMat = new THREE.MeshStandardMaterial({
      map: wingTex,
      emissive: "#4d7865",
      emissiveIntensity: 0.14,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      roughness: 0.62
    });
    disposables.push(bodyMat, collarMat, eyeMat, wingTex, wingMat);

    const thorax = new THREE.Mesh(sphereGeo, bodyMat);
    thorax.position.set(0, s * 0.22, 0);
    thorax.scale.set(s * 0.26, s * 0.42, s * 0.23);
    const collar = new THREE.Mesh(sphereGeo, collarMat);
    collar.position.set(0, s * 0.55, s * 0.04);
    collar.scale.set(s * 0.21, s * 0.15, s * 0.19);
    insect.add(thorax, collar);

    // 4 节渐细绒毛腹部
    for (let seg = 0; seg < 4; seg++) {
      const ab = new THREE.Mesh(sphereGeo, bodyMat);
      ab.position.set(0, -s * (0.14 + seg * 0.18), -s * 0.02);
      const w = (1 - seg * 0.16) * s * 0.2;
      ab.scale.set(w, s * 0.16, w * 0.92);
      insect.add(ab);
    }

    for (const side of [-1, 1]) {
      const mEye = new THREE.Mesh(sphereGeo, eyeMat);
      mEye.position.set(side * s * 0.1, s * 0.65, s * 0.1);
      mEye.scale.setScalar(s * 0.065);
      insect.add(mEye);

      const antGroup = new THREE.Group();
      antGroup.position.set(side * s * 0.08, s * 0.71, s * 0.08);
      antGroup.rotation.z = -side * 0.48;
      const stem = new THREE.Mesh(cylGeo, collarMat);
      stem.position.y = s * 0.22;
      stem.scale.set(s * 0.018, s * 0.44, s * 0.018);
      antGroup.add(stem);
      for (let b = 0; b < 6; b++) {
        const barb = new THREE.Mesh(cylGeo, collarMat);
        barb.position.set(side * s * 0.055, s * (0.08 + b * 0.06), 0);
        barb.scale.set(s * 0.01, s * 0.11, s * 0.01);
        barb.rotation.z = -side * 1.1;
        antGroup.add(barb);
      }
      insect.add(antGroup);
    }

    const foreShape = new THREE.Shape();
    foreShape.moveTo(0, 0);
    foreShape.bezierCurveTo(s * 0.85, s * 0.95, s * 1.65, s * 0.65, s * 1.55, -s * 0.15);
    foreShape.bezierCurveTo(s * 1.2, -s * 0.48, s * 0.45, -s * 0.35, 0, -s * 0.25);
    const foreGeo = new THREE.ShapeGeometry(foreShape, 18);

    const hindShape = new THREE.Shape();
    hindShape.moveTo(0, 0);
    hindShape.bezierCurveTo(s * 0.8, s * 0.12, s * 1.1, -s * 0.4, s * 0.88, -s * 0.95);
    hindShape.bezierCurveTo(s * 0.72, -s * 1.35, s * 0.78, -s * 1.78, s * 0.52, -s * 1.85);
    hindShape.bezierCurveTo(s * 0.36, -s * 1.55, s * 0.48, -s * 1.12, s * 0.18, -s * 0.85);
    hindShape.bezierCurveTo(s * 0.05, -s * 0.62, 0, -s * 0.25, 0, 0);
    const hindGeo = new THREE.ShapeGeometry(hindShape, 20);

    for (const g of [foreGeo, hindGeo]) {
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      const pos = g.getAttribute("position");
      const uvArr = new Float32Array(pos.count * 2);
      const spanX = Math.max(1e-4, bb.max.x - bb.min.x);
      const spanY = Math.max(1e-4, bb.max.y - bb.min.y);
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const u = (px - bb.min.x) / spanX;
        const v = (py - bb.min.y) / spanY;
        pos.setZ(i, Math.sin(u * Math.PI * 0.9) * s * 0.08 - (1 - v) * s * 0.04);
        uvArr[i * 2] = u;
        uvArr[i * 2 + 1] = v;
      }
      g.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
      g.computeVertexNormals();
    }
    disposables.push(foreGeo, hindGeo);

    const fR = new THREE.Mesh(foreGeo, wingMat);
    fR.position.set(s * 0.12, s * 0.24, s * 0.13);
    const fL = new THREE.Mesh(foreGeo, wingMat);
    fL.position.set(-s * 0.12, s * 0.24, s * 0.13);
    fL.scale.x = -1;

    const hR = new THREE.Mesh(hindGeo, wingMat);
    hR.position.set(s * 0.1, -s * 0.04, s * 0.09);
    const hL = new THREE.Mesh(hindGeo, wingMat);
    hL.position.set(-s * 0.1, -s * 0.04, s * 0.09);
    hL.scale.x = -1;

    insect.add(fL, fR, hL, hR);
    foreLeft = fL;
    foreRight = fR;
    hindLeft = hL;
    hindRight = hR;
    createInsectLegs(insect, collarMat, s * 0.9, disposables);
  } else {
    const carapaceMat = new THREE.MeshStandardMaterial({
      color: "#155e4c",
      roughness: 0.22,
      metalness: 0.82
    });
    const elytraMat = new THREE.MeshStandardMaterial({
      color: "#1f8c6c",
      roughness: 0.18,
      metalness: 0.84
    });
    const hornMat = new THREE.MeshStandardMaterial({
      color: "#14181b",
      roughness: 0.24,
      metalness: 0.72
    });
    const wingTex = makeMembraneWingTexture("rgba(255, 212, 130, 0.58)", "rgba(130, 82, 30, 0.78)");
    const innerWingMat = new THREE.MeshStandardMaterial({
      map: wingTex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      roughness: 0.28
    });
    disposables.push(carapaceMat, elytraMat, hornMat, wingTex, innerWingMat);

    const thorax = new THREE.Mesh(sphereGeo, carapaceMat);
    thorax.position.set(0, s * 0.28, s * 0.04);
    thorax.scale.set(s * 0.46, s * 0.36, s * 0.34);
    const head = new THREE.Mesh(sphereGeo, hornMat);
    head.position.set(0, s * 0.6, -s * 0.02);
    head.scale.set(s * 0.27, s * 0.21, s * 0.21);
    insect.add(thorax, head);

    // 复眼
    for (const side of [-1, 1]) {
      const bEye = new THREE.Mesh(sphereGeo, hornMat);
      bEye.position.set(side * s * 0.21, s * 0.64, s * 0.04);
      bEye.scale.setScalar(s * 0.06);
      insect.add(bEye);
    }

    // Y 字分叉弧形独角仙主头角 + 小前胸角
    const hornCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, s * 0.62, 0),
      new THREE.Vector3(0, s * 0.98, s * 0.14),
      new THREE.Vector3(0, s * 1.24, s * 0.44)
    ]);
    const hornGeo = new THREE.TubeGeometry(hornCurve, 14, s * 0.054, 8, false);
    const forkGeo = new THREE.ConeGeometry(s * 0.046, s * 0.22, 6);
    const thorHornGeo = new THREE.ConeGeometry(s * 0.06, s * 0.24, 7);
    const hornMesh = new THREE.Mesh(hornGeo, hornMat);
    const thorHorn = new THREE.Mesh(thorHornGeo, hornMat);
    thorHorn.position.set(0, s * 0.56, s * 0.22);
    thorHorn.rotation.x = 0.62;
    disposables.push(hornGeo, forkGeo, thorHornGeo);
    insect.add(hornMesh, thorHorn);

    for (const side of [-1, 1]) {
      const tip = new THREE.Mesh(forkGeo, hornMat);
      tip.position.set(side * s * 0.08, s * 1.32, s * 0.5);
      tip.rotation.set(0.82, 0, -side * 0.48);
      insect.add(tip);
    }

    const shellGeo = new THREE.SphereGeometry(1, 16, 12, 0, Math.PI);
    const wingGeo = createMembraneWingGeo(s * 1.56, s * 0.66);
    disposables.push(shellGeo, wingGeo);

    const sL = new THREE.Mesh(shellGeo, elytraMat);
    sL.position.set(-s * 0.06, -s * 0.26, s * 0.12);
    sL.scale.set(s * 0.46, s * 0.72, s * 0.3);
    sL.rotation.set(0.2, 0.08, -0.46);

    const sR = new THREE.Mesh(shellGeo, elytraMat);
    sR.position.set(s * 0.06, -s * 0.26, s * 0.12);
    sR.scale.set(s * 0.46, s * 0.72, s * 0.3);
    sR.rotation.set(0.2, Math.PI - 0.08, 0.46);

    const wL = new THREE.Mesh(wingGeo, innerWingMat);
    wL.position.set(-s * 0.12, s * 0.12, s * 0.16);
    wL.rotation.y = Math.PI;
    wL.rotation.z = -0.12;

    const wR = new THREE.Mesh(wingGeo, innerWingMat);
    wR.position.set(s * 0.12, s * 0.12, s * 0.16);
    wR.rotation.z = 0.12;

    insect.add(sL, sR, wL, wR);
    foreLeft = wL;
    foreRight = wR;
    createInsectLegs(insect, hornMat, s * 1.08, disposables);
  }

  group.add(insect);

  const cocoon = new THREE.Group();
  const cocoonBody = new THREE.Mesh(cocoonGeo, cocoonMat);
  const hangThread = new THREE.Mesh(threadGeo, threadMat);
  cocoon.add(cocoonBody, hangThread);
  cocoon.visible = false;
  cocoon.scale.setScalar(0.001);
  group.add(cocoon);

  return { group, insect, foreLeft, foreRight, hindLeft, hindRight, cocoon, cocoonBody, hangThread, glowMat, haloMat, disposables };
}

export function PreyManager({ web, look, active }: { web: Web; look: Look; active: boolean }) {
  const container = useMemo(() => new THREE.Group(), []);
  const visualsRef = useRef(new Map<number, ReturnType<typeof createPreyVisual>>());
  const autoTimerRef = useRef(9.5);
  const lastSpawnSigRef = useRef(eco.spawnSignal);
  const lastClearSigRef = useRef(eco.clearStoredSignal);
  const p3 = useMemo(
    () => ({
      surfPos: new THREE.Vector3(),
      surfNorm: new THREE.Vector3(0, 0, 1),
      underPos: new THREE.Vector3(),
      underNorm: new THREE.Vector3(0, 0, 1),
      worldDown: new THREE.Vector3(0, -1, 0),
      tangentDown: new THREE.Vector3(0, -1, 0),
      cocoonCenter: new THREE.Vector3(),
      localCenter: new THREE.Vector3(),
      threadTip: new THREE.Vector3(),
      zAxis: new THREE.Vector3(0, 0, 1),
      yAxis: new THREE.Vector3(0, 1, 0),
      qNorm: new THREE.Quaternion(),
      qThread: new THREE.Quaternion(),
      eul: new THREE.Euler()
    }),
    []
  );

  const removeVisual = (id: number) => {
    const vis = visualsRef.current.get(id);
    if (!vis) return;
    container.remove(vis.group);
    vis.disposables.forEach((d) => d.dispose());
    visualsRef.current.delete(id);
  };

  const spawnOne = (forcedKind?: PreyKind) => {
    const activeCount = eco.prey.filter((p) => p.phase !== "stored" && p.phase !== "consumed" && p.phase !== "falling" && p.phase !== "escaped").length;
    if (activeCount >= MAX_ACTIVE_PREY) return;
    const node = web.findReachableSpiralNode();
    if (node < 0) return;

    const kind = forcedKind ?? (eco.preferredPrey === "random" ? randomPreyKind() : eco.preferredPrey);
    const nx = web.position[node * 3];
    const ny = web.position[node * 3 + 1];
    const nz = web.position[node * 3 + 2];

    const side = Math.random() < 0.5 ? -1 : 1;
    const start = new THREE.Vector3(nx + side * (1.25 + Math.random() * 0.55), ny + (Math.random() - 0.3) * 0.65, nz + 1.45 + Math.random() * 0.4);
    const item: PreyItem = {
      id: eco.nextId++,
      kind,
      phase: "approaching",
      node,
      position: start.clone(),
      start,
      velocity: new THREE.Vector3(),
      age: 0,
      wrap: 0,
      eatProgress: 0,
      struggle: 1,
      wingPhase: Math.random() * 6,
      color: PREY_SPECS[kind].color,
      size: PREY_SPECS[kind].size,
      breakCooldown: 1.5
    };
    eco.prey.push(item);

    const vis = createPreyVisual(kind);
    container.add(vis.group);
    visualsRef.current.set(item.id, vis);
    notifyEco(true);
  };

  useEffect(() => {
    const map = visualsRef.current;
    return () => {
      map.forEach((vis) => {
        container.remove(vis.group);
        vis.disposables.forEach((d) => d.dispose());
      });
      map.clear();
    };
  }, [web, container]);

  useFrame((_, rawDelta) => {
    if (!active) return;
    const realDt = Math.min(rawDelta, 1 / 20);
    const dt = realDt * eco.timeScale;

    if (eco.spawnSignal !== lastSpawnSigRef.current) {
      lastSpawnSigRef.current = eco.spawnSignal;
      spawnOne();
    }

    // 手动清空当前所有挂茧
    if (eco.clearStoredSignal !== lastClearSigRef.current) {
      lastClearSigRef.current = eco.clearStoredSignal;
      for (let i = eco.prey.length - 1; i >= 0; i--) {
        if (eco.prey[i].phase === "stored" || eco.prey[i].phase === "consumed") {
          removeVisual(eco.prey[i].id);
          eco.prey.splice(i, 1);
        }
      }
      notifyEco(true);
    }

    if (!eco.manualMode) {
      const activeCount = eco.prey.filter((p) => p.phase !== "stored" && p.phase !== "consumed" && p.phase !== "falling" && p.phase !== "escaped").length;
      if (activeCount === 0 && eco.activity === "idle") {
        autoTimerRef.current -= realDt;
        if (autoTimerRef.current <= 0) {
          spawnOne();
          autoTimerRef.current = 16 + Math.random() * 6;
        }
      }
    }

    const p = web.position;
    const mainSet = web.getMainConnectedSet().visited;

    for (let i = eco.prey.length - 1; i >= 0; i--) {
      const item = eco.prey[i];
      const vis = visualsRef.current.get(item.id);
      item.age += dt;
      item.wingPhase += dt * (item.kind === "moth" ? 28 : 56);

      const nx = p[item.node * 3];
      const ny = p[item.node * 3 + 1];
      const nz = p[item.node * 3 + 2];

      if (item.phase === "consumed") {
        const remain = Math.max(0, 1 - item.age / 0.45);
        item.position.set(nx, ny, nz);
        if (vis) {
          vis.group.position.copy(item.position);
          vis.group.scale.setScalar(Math.max(0.01, remain));
        }
        if (remain <= 0) {
          removeVisual(item.id);
          eco.prey.splice(i, 1);
          notifyEco(true);
        }
        continue;
      }

      if (item.phase === "falling") {
        // 挂丝被拉断：丝茧脱离网面重力下坠并淡出销毁
        item.velocity.y -= 6.2 * dt;
        item.position.addScaledVector(item.velocity, dt);
        if (vis) {
          vis.group.position.copy(item.position);
          vis.hangThread.visible = false;
          vis.group.rotation.x += dt * 3.5;
          vis.group.rotation.z += dt * 2.4;
        }
        if (item.position.y < -3.0) {
          removeVisual(item.id);
          eco.prey.splice(i, 1);
          notifyEco(true);
        }
        continue;
      }

      if (item.phase === "escaped") {
        item.position.addScaledVector(item.velocity, dt);
        if (vis) {
          vis.group.position.copy(item.position);
          const flap = Math.sin(item.wingPhase) * (item.kind === "moth" ? 0.8 : 0.9);
          vis.foreLeft.rotation.y = item.kind === "moth" ? flap : Math.PI + flap;
          vis.foreRight.rotation.y = -flap;
          if (vis.hindLeft && vis.hindRight) {
            const hFlap = Math.sin(item.wingPhase - 0.5) * 0.6;
            vis.hindLeft.rotation.y = hFlap;
            vis.hindRight.rotation.y = -hFlap;
          }
          vis.group.rotation.set(0.25, 0, Math.sin(item.age * 6) * 0.22);
        }
        if (item.age > 1.8 || item.position.z > 4.2 || item.position.length() > 5.0) {
          removeVisual(item.id);
          eco.prey.splice(i, 1);
          notifyEco(true);
        }
        continue;
      }

      if (item.phase === "approaching") {
        // 飞扑途中若目标节点因玩家拉断已脱网，立即重选有网螺旋节点或飞离
        if (!web.isNodeOnWeb(item.node, mainSet)) {
          const fallbackNode = web.findReachableSpiralNode();
          if (fallbackNode >= 0) {
            item.node = fallbackNode;
            item.start.copy(item.position);
            item.age = 0;
          } else {
            item.phase = "escaped";
            item.age = 0;
            item.velocity.set((Math.random() - 0.5) * 0.9, 0.85, 1.15);
            continue;
          }
        }
        const tx = p[item.node * 3];
        const ty = p[item.node * 3 + 1];
        const tz = p[item.node * 3 + 2];
        const flightDuration = 1.15;
        const k = Math.min(1, item.age / flightDuration);
        const ease = k * k * (3 - 2 * k);
        item.position.lerpVectors(item.start, new THREE.Vector3(tx, ty, tz), ease);
        item.position.x += Math.sin(k * Math.PI * 2) * 0.12 * (1 - k);
        item.position.y += Math.sin(k * Math.PI) * 0.16;

        if (k >= 1) {
          item.phase = "trapped";
          item.age = 0;
          const impact = item.kind === "beetle" ? 0.055 : item.kind === "moth" ? 0.04 : 0.028;
          web.applyImpulse(item.node, (Math.random() - 0.5) * 0.01, -impact * 0.35, -impact);
          triggerPulse(tx, ty, tz, look.pulseColor, 1.35, 2.35);
          triggerSlowmo(item.position, eco.slowmoEnabled);
          sound.playBassDrop(tx * 0.4);
          sound.playPluck(0.42, 0.72 + Math.random() * 0.15, tx * 0.4);
          notifyEco(true);
        }
      } else if (item.phase === "trapped") {
        // 防止脱网 Bug：节点不再连通于主网时，立刻飞离逃脱
        if (!web.isNodeOnWeb(item.node, mainSet)) {
          item.phase = "escaped";
          item.age = 0;
          item.velocity.set((Math.random() - 0.5) * 0.9, 0.85, 1.15);
          notifyEco(true);
          continue;
        }
        item.position.set(nx, ny, nz);
        const amp = (item.kind === "beetle" ? 0.0085 : item.kind === "moth" ? 0.0055 : 0.0038) * item.struggle;
        if (Math.random() < dt * 24) {
          web.applyImpulse(
            item.node,
            (Math.random() - 0.5) * amp,
            (Math.random() - 0.65) * amp,
            (Math.random() - 0.5) * amp * 1.4
          );
        }
        if (item.kind === "beetle") {
          item.breakCooldown -= dt;
          if (item.breakCooldown <= 0) {
            item.breakCooldown = 2.6 + Math.random() * 2;
            if (web.breakSpiralNear(item.node)) {
              triggerPulse(nx, ny, nz, "#ff6677", 0.9, 1.9);
              emitMist(nx, ny, nz, "#d6f6ff");
              sound.playSnap(0.42, 1.25, nx * 0.4);
            }
          }
        }
      } else if (item.phase === "wrapping") {
        if (!web.isNodeOnWeb(item.node, mainSet)) {
          if (item.wrap >= 0.65) {
            item.phase = "falling";
            item.velocity.set((Math.random() - 0.5) * 0.25, -0.35, (Math.random() - 0.5) * 0.2);
          } else {
            item.phase = "escaped";
            item.velocity.set((Math.random() - 0.5) * 0.9, 0.85, 1.15);
          }
          item.age = 0;
          notifyEco(true);
          continue;
        }
        item.position.set(nx, ny, nz);
        item.struggle = Math.max(0.08, 1 - item.wrap);
      } else if (item.phase === "stored") {
        // 挂茧丝被拉断：立刻转为 falling 重力掉落，绝不滞空
        if (!web.isNodeOnWeb(item.node, mainSet)) {
          item.phase = "falling";
          item.age = 0;
          item.velocity.set((Math.random() - 0.5) * 0.22, -0.32, (Math.random() - 0.5) * 0.18);
          notifyEco(true);
          continue;
        }
        item.position.set(nx, ny, nz);
        web.applyImpulse(item.node, 0, -0.00014 * dt * 60, 0);
      }

      if (vis) {
        const spec = PREY_SPECS[item.kind];
        const damp = item.phase === "wrapping" ? Math.max(0.08, 1 - item.wrap) : item.phase === "stored" ? 0 : 1;
        const flap = Math.sin(item.wingPhase) * (item.kind === "moth" ? 0.72 : 0.85) * damp;
        vis.foreLeft.rotation.y = item.kind === "moth" ? flap : Math.PI + flap;
        vis.foreRight.rotation.y = -flap;
        if (vis.hindLeft && vis.hindRight) {
          const hFlap = Math.sin(item.wingPhase - 0.5) * 0.55 * damp;
          vis.hindLeft.rotation.y = hFlap;
          vis.hindRight.rotation.y = -hFlap;
        }

        if (vis.glowMat && vis.haloMat) {
          const pulse = (1.2 + Math.sin(item.age * 7) * 0.85) * (1 - item.wrap * 0.92);
          vis.glowMat.emissiveIntensity = pulse;
          vis.haloMat.opacity = 0.16 * (1 - item.wrap);
        }

        const onWebPhase = item.phase === "trapped" || item.phase === "wrapping" || item.phase === "stored";
        if (onWebPhase) {
          web.sampleSurface(nx, ny, p3.surfPos, p3.surfNorm, item.node);
        } else {
          p3.surfPos.copy(item.position);
          p3.surfNorm.set(0, 0, 1);
        }

        if (item.phase === "approaching") {
          vis.group.position.copy(item.position);
          vis.group.rotation.set(0.35, 0, Math.sin(item.age * 4) * 0.18);
          vis.insect.position.set(0, 0, 0);
          vis.insect.rotation.set(0, 0, 0);
        } else if (item.phase === "trapped") {
          // 紧贴网面前侧表面并朝向实时网面法线，避免任何猎物陷入网后方穿模
          vis.group.position.copy(p3.surfPos).addScaledVector(p3.surfNorm, item.size * 0.45);
          p3.qNorm.setFromUnitVectors(p3.zAxis, p3.surfNorm);
          p3.eul.set(Math.sin(item.age * 24) * 0.18, Math.cos(item.age * 18) * 0.18, Math.sin(item.age * 4) * 0.42);
          vis.group.quaternion.copy(p3.qNorm).multiply(p3.qThread.setFromEuler(p3.eul));
          vis.insect.position.set(0, 0, 0);
          vis.insect.rotation.set(0, 0, 0);
        } else {
          // wrapping / carrying / stored：由组原点锚定网面节点，保证丝茧永远悬垂于网面前侧
          vis.group.position.copy(item.phase === "carrying" ? item.position : p3.surfPos);
          vis.group.rotation.set(0, 0, 0);
        }

        if (item.wrap > 0.01) {
          vis.cocoon.visible = true;
          const eatShrink = item.eatProgress > 0 ? Math.max(0.16, 1 - item.eatProgress * 0.84) : 1;
          const cw = item.size * spec.cocoonScale * (0.45 + item.wrap * 0.72) * eatShrink;
          vis.cocoon.scale.setScalar(1);
          vis.cocoonBody.scale.set(cw * 0.68, cw * 0.92, cw * 0.68);

          if (item.phase === "carrying") {
            vis.hangThread.visible = false;
            vis.cocoonBody.position.set(0, -cw * 0.45, cw * 0.65);
          } else {
            vis.hangThread.visible = true;
            // 计算网面切向正下方，使茧体随风迎向网面前侧且远低于挂点，不被身后蛛丝割穿
            p3.tangentDown.copy(p3.worldDown).addScaledVector(p3.surfNorm, -p3.worldDown.dot(p3.surfNorm));
            if (p3.tangentDown.lengthSq() > 1e-5) p3.tangentDown.normalize();
            else p3.tangentDown.set(0, -1, 0);

            const hangLen = item.phase === "stored" ? item.size * spec.cocoonScale * 0.72 : item.size * 0.18;
            const sway = item.phase === "stored" ? Math.sin(web.time * 1.8 + item.id) * 0.014 : 0;
            const chew = item.eatProgress > 0 ? Math.sin(item.age * 35) * 0.004 : 0;

            p3.cocoonCenter
              .copy(p3.surfPos)
              .addScaledVector(p3.tangentDown, hangLen + cw * 0.92)
              .addScaledVector(p3.surfNorm, cw * 0.94 + 0.014);
            p3.cocoonCenter.x += sway + chew;

            // 二次检测茧体正后方的真实动态网面 Z 高度，彻底消除风吹大变形下的穿网
            web.sampleSurface(p3.cocoonCenter.x, p3.cocoonCenter.y, p3.underPos, p3.underNorm, item.node);
            const minSafeZ = p3.underPos.z + cw * 0.94 + 0.016;
            if (p3.cocoonCenter.z < minSafeZ) p3.cocoonCenter.z = minSafeZ;

            p3.localCenter.copy(p3.cocoonCenter).sub(p3.surfPos);
            vis.cocoonBody.position.copy(p3.localCenter);
            vis.cocoonBody.rotation.set(
              item.phase === "stored" ? Math.sin(web.time * 1.6 + item.id) * 0.05 : 0,
              item.phase === "wrapping" ? vis.cocoonBody.rotation.y + dt * 3.8 : 0,
              sway * 1.5
            );

            // 悬垂丝精准连接节点原点 (0,0,0) 与茧体顶端
            p3.threadTip.copy(p3.localCenter);
            p3.threadTip.y += cw * 1.24;
            const tLen = Math.max(1e-4, p3.threadTip.length());
            p3.qThread.setFromUnitVectors(p3.yAxis, p3.threadTip.clone().divideScalar(tLen));
            vis.hangThread.position.set(0, 0, 0);
            vis.hangThread.quaternion.copy(p3.qThread);
            vis.hangThread.scale.set(1, tLen, 1);

            vis.insect.position.copy(p3.localCenter);
          }

          const insectRemain = Math.max(0.01, 1 - item.wrap * 0.88);
          vis.insect.scale.setScalar(insectRemain);
          if (item.wrap >= 0.99) vis.insect.visible = false;
        }
      }
    }
  });

  return <primitive object={container} />;
}

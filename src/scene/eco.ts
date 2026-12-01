import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";

// 全局生态状态、两路神经脉冲波 uniforms、慢动作调度及断丝水雾队列

export type PreyKind = "firefly" | "moth" | "beetle";
export type PreyPhase = "approaching" | "trapped" | "wrapping" | "carrying" | "stored" | "falling" | "escaped" | "consumed";
export type SpiderActivity = "idle" | "alert" | "chasing" | "wrapping" | "returning" | "eating" | "relocating" | "repairing";

export type PreyItem = {
  id: number;
  kind: PreyKind;
  phase: PreyPhase;
  node: number;
  position: THREE.Vector3;
  start: THREE.Vector3;
  velocity: THREE.Vector3;
  age: number;
  wrap: number;
  eatProgress: number;
  struggle: number;
  wingPhase: number;
  color: string;
  size: number;
  breakCooldown: number;
};

export type MistEvent = {
  x: number;
  y: number;
  z: number;
  color: string;
};

export const pulseUniforms = {
  origin0: uniform(new THREE.Vector3(0, 0, 0)),
  radius0: uniform(0),
  power0: uniform(0),
  color0: uniform(new THREE.Color("#ff88c2")),
  origin1: uniform(new THREE.Vector3(0, 0, 0)),
  radius1: uniform(0),
  power1: uniform(0),
  color1: uniform(new THREE.Color("#ffe066")),
  alertGlow: uniform(0),
  slowmo: uniform(0)
};

type PulseSlot = {
  active: boolean;
  radius: number;
  power: number;
  speed: number;
};

const slots: [PulseSlot, PulseSlot] = [
  { active: false, radius: 0, power: 0, speed: 2.2 },
  { active: false, radius: 0, power: 0, speed: 2.2 }
];

export const EVO_STAGES = [
  { stage: 1, name: "幼蛛 I", scale: 0.64, glow: 0.12 },
  { stage: 2, name: "蜕皮 II", scale: 0.76, glow: 0.34 },
  { stage: 3, name: "猎手 III", scale: 0.88, glow: 0.58 },
  { stage: 4, name: "领主 IV", scale: 1.0, glow: 0.82 },
  { stage: 5, name: "完整体 V", scale: 1.14, glow: 1.15 }
] as const;

export function getEvolutionState(eatenCount: number) {
  const idx = Math.min(4, Math.floor(Math.max(0, eatenCount) / 3));
  const spec = EVO_STAGES[idx];
  const isMax = idx >= 4;
  return {
    stage: spec.stage,
    name: spec.name,
    scale: spec.scale,
    glow: spec.glow,
    progress: isMax ? 3 : Math.max(0, eatenCount) % 3,
    need: 3,
    isMax
  };
}

export type EcoSnapshot = {
  activity: SpiderActivity;
  slowmoActive: boolean;
  storedCount: number;
  hasStoredCocoon: boolean;
  eatenCount: number;
  evoStage: number;
  evoName: string;
  evoProgress: number;
  evoNeed: number;
  repaired: number;
  brokenCount: number;
  activePrey: number;
  manualMode: boolean;
};

export const eco = {
  prey: [] as PreyItem[],
  mistQueue: [] as MistEvent[],
  nextId: 1,
  activity: "idle" as SpiderActivity,
  storedCount: 0,
  eatenCount: 0,
  repaired: 0,
  brokenCount: 0,
  manualMode: false,
  slowmoEnabled: true,
  autoRepair: true,
  dewScale: 2.0,
  preferredPrey: "random" as "random" | PreyKind,
  timeScale: 1,
  slowmoTimer: 0,
  slowmoDuration: 0.95,
  slowmoFocus: new THREE.Vector3(0, 0, 0),
  spawnSignal: 0,
  clearStoredSignal: 0,
  resetCameraSignal: 0
};

let snapshot: EcoSnapshot = {
  activity: "idle",
  slowmoActive: false,
  storedCount: 0,
  hasStoredCocoon: false,
  eatenCount: 0,
  evoStage: 1,
  evoName: EVO_STAGES[0].name,
  evoProgress: 0,
  evoNeed: 3,
  repaired: 0,
  brokenCount: 0,
  activePrey: 0,
  manualMode: false
};

const listeners = new Set<() => void>();
let lastNotifyAt = 0;

function buildSnapshot(): EcoSnapshot {
  const stored = eco.prey.filter((p) => p.phase === "stored").length;
  eco.storedCount = stored;
  const evo = getEvolutionState(eco.eatenCount);
  return {
    activity: eco.activity,
    slowmoActive: eco.slowmoTimer > 0.02,
    storedCount: stored,
    hasStoredCocoon: stored > 0,
    eatenCount: eco.eatenCount,
    evoStage: evo.stage,
    evoName: evo.name,
    evoProgress: evo.progress,
    evoNeed: evo.need,
    repaired: eco.repaired,
    brokenCount: eco.brokenCount,
    activePrey: eco.prey.filter((p) => p.phase !== "stored" && p.phase !== "consumed" && p.phase !== "falling" && p.phase !== "escaped").length,
    manualMode: eco.manualMode
  };
}

export function notifyEco(force = false) {
  const now = typeof performance !== "undefined" ? performance.now() : 0;
  if (!force && now - lastNotifyAt < 100) return;
  const next = buildSnapshot();
  if (
    next.activity === snapshot.activity &&
    next.slowmoActive === snapshot.slowmoActive &&
    next.storedCount === snapshot.storedCount &&
    next.eatenCount === snapshot.eatenCount &&
    next.evoStage === snapshot.evoStage &&
    next.evoProgress === snapshot.evoProgress &&
    next.repaired === snapshot.repaired &&
    next.brokenCount === snapshot.brokenCount &&
    next.activePrey === snapshot.activePrey &&
    next.manualMode === snapshot.manualMode
  ) {
    return;
  }
  snapshot = next;
  lastNotifyAt = now;
  listeners.forEach((cb) => cb());
}

export function subscribeEco(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getEcoSnapshot() {
  return snapshot;
}

// 触发神经网络信号脉冲波
export function triggerPulse(x: number, y: number, z: number, hexColor: string, strength = 1.2, speed = 2.1) {
  const idx = !slots[0].active ? 0 : !slots[1].active ? 1 : slots[0].power <= slots[1].power ? 0 : 1;
  slots[idx].active = true;
  slots[idx].radius = 0.02;
  slots[idx].power = strength;
  slots[idx].speed = speed;
  if (idx === 0) {
    pulseUniforms.origin0.value.set(x, y, z);
    pulseUniforms.radius0.value = 0.02;
    pulseUniforms.power0.value = strength;
    pulseUniforms.color0.value.set(hexColor);
  } else {
    pulseUniforms.origin1.value.set(x, y, z);
    pulseUniforms.radius1.value = 0.02;
    pulseUniforms.power1.value = strength;
    pulseUniforms.color1.value.set(hexColor);
  }
  pulseUniforms.alertGlow.value = Math.max(pulseUniforms.alertGlow.value, Math.min(1, strength));
}

// 断丝瞬间发射细碎水雾微珠队列事件
export function emitMist(x: number, y: number, z: number, color = "#e4f6ff") {
  eco.mistQueue.push({ x, y, z, color });
}

export function triggerSlowmo(focusPos: THREE.Vector3, enabled: boolean) {
  if (!enabled) return;
  eco.slowmoDuration = 0.95;
  eco.slowmoTimer = eco.slowmoDuration;
  eco.slowmoFocus.copy(focusPos);
  eco.timeScale = 0.22;
  pulseUniforms.slowmo.value = 1;
  notifyEco(true);
}

export function stepEco(rawDelta: number) {
  const realDt = Math.min(rawDelta, 1 / 20);

  for (let i = 0; i < 2; i++) {
    const s = slots[i];
    if (!s.active) continue;
    s.radius += realDt * s.speed;
    s.power *= Math.exp(-realDt * 1.45);
    if (s.power < 0.015 || s.radius > 3.2) {
      s.active = false;
      s.power = 0;
    }
    if (i === 0) {
      pulseUniforms.radius0.value = s.radius;
      pulseUniforms.power0.value = s.power;
    } else {
      pulseUniforms.radius1.value = s.radius;
      pulseUniforms.power1.value = s.power;
    }
  }

  if (eco.slowmoTimer > 0) {
    eco.slowmoTimer = Math.max(0, eco.slowmoTimer - realDt);
    const p = 1 - eco.slowmoTimer / eco.slowmoDuration;
    if (p < 0.44) {
      eco.timeScale = 0.22;
      pulseUniforms.slowmo.value = 1;
    } else {
      const k = (p - 0.44) / 0.56;
      const smooth = k * k * (3 - 2 * k);
      eco.timeScale = 0.22 + (1 - 0.22) * smooth;
      pulseUniforms.slowmo.value = 1 - smooth;
    }
    if (eco.slowmoTimer === 0) {
      eco.timeScale = 1;
      pulseUniforms.slowmo.value = 0;
      notifyEco(true);
    }
  } else {
    eco.timeScale = 1;
    pulseUniforms.slowmo.value = 0;
  }

  pulseUniforms.alertGlow.value = Math.max(0, pulseUniforms.alertGlow.value - realDt * 0.9);
  return realDt * eco.timeScale;
}

export function requestSpawnPrey() {
  eco.spawnSignal += 1;
}

export function requestClearStored() {
  eco.clearStoredSignal += 1;
}

export function requestResetCamera() {
  eco.resetCameraSignal += 1;
}

export function resetEcoForWeb() {
  eco.prey.length = 0;
  eco.mistQueue.length = 0;
  eco.activity = "idle";
  eco.slowmoTimer = 0;
  eco.timeScale = 1;
  eco.brokenCount = 0;
  eco.storedCount = 0;
  eco.eatenCount = 0;
  pulseUniforms.slowmo.value = 0;
  pulseUniforms.alertGlow.value = 0;
  slots[0].active = false;
  slots[1].active = false;
  pulseUniforms.power0.value = 0;
  pulseUniforms.power1.value = 0;
  notifyEco(true);
}

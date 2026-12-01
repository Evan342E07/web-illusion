import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three/webgpu";
import { useDispose } from "./dispose";
import { eco } from "./eco";

// 蛛丝断口细碎水雾微珠粒子：在每处断丝瞬间向四周迸发雾珠，并同步子弹时间慢动作

const MAX_MIST = 240;

type MistParticle = {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  r: number;
};

export function Mist({ active }: { active: boolean }) {
  const { mesh, material, particles, scratch } = useMemo(() => {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const material = new THREE.MeshBasicMaterial({
      color: "#e6f6ff",
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const mesh = new THREE.InstancedMesh(geo, material, MAX_MIST);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;

    const particles: MistParticle[] = Array.from({ length: MAX_MIST }, () => ({
      alive: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      r: 0
    }));

    const scratch = {
      matrix: new THREE.Matrix4(),
      at: new THREE.Vector3(),
      scale: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      cursor: 0
    };

    return { mesh, material, particles, scratch };
  }, []);
  useDispose(mesh.geometry, material);

  useFrame((_, rawDelta) => {
    if (!active) return;
    const dt = Math.min(rawDelta, 1 / 20) * eco.timeScale;

    // 消费断丝队列，每次迸发 26 颗细碎水雾微珠
    while (eco.mistQueue.length > 0) {
      const ev = eco.mistQueue.shift()!;
      for (let k = 0; k < 26; k++) {
        const p = particles[scratch.cursor];
        scratch.cursor = (scratch.cursor + 1) % MAX_MIST;
        const theta = Math.random() * Math.PI * 2;
        const phi = (Math.random() - 0.5) * Math.PI;
        const spd = 0.25 + Math.random() * 0.95;
        p.alive = true;
        p.x = ev.x + (Math.random() - 0.5) * 0.03;
        p.y = ev.y + (Math.random() - 0.5) * 0.03;
        p.z = ev.z + (Math.random() - 0.5) * 0.03;
        p.vx = Math.cos(theta) * Math.cos(phi) * spd;
        p.vy = Math.sin(phi) * spd + 0.18;
        p.vz = Math.sin(theta) * Math.cos(phi) * spd * 0.8;
        p.age = 0;
        p.life = 0.45 + Math.random() * 0.55;
        p.r = 0.002 + Math.random() * 0.0042;
      }
    }

    let aliveCount = 0;
    const { matrix, at, scale, quat } = scratch;
    for (let i = 0; i < MAX_MIST; i++) {
      const p = particles[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        continue;
      }
      const drag = Math.exp(-dt * 2.8);
      p.vx *= drag;
      p.vy = p.vy * drag - 0.85 * dt;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const t = p.age / p.life;
      const rad = p.r * (1 - t * t);
      at.set(p.x, p.y, p.z);
      scale.setScalar(rad);
      mesh.setMatrixAt(aliveCount++, matrix.compose(at, quat, scale));
    }

    mesh.count = aliveCount;
    if (aliveCount > 0) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, aliveCount * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return <primitive object={mesh} />;
}

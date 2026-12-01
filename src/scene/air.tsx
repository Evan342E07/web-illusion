import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three/webgpu";
import { Fn, attribute, cameraPosition, color, cos, cross, dot, max, mix, mod, normalize, positionGeometry, pow, sin, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import { useDispose } from "./dispose";
import { sky } from "./backdrop";
import { eco } from "./eco";
import type { Look, QualityTier } from "./versions";
import { mulberry32 } from "./web";

/* eslint-disable @typescript-eslint/no-explicit-any */

const BOX = { min: [-3.4, -3.1, -3.2], size: [6.8, 6.2, 5.8] };

export function Air({ look, tier, active }: { look: Look; tier: QualityTier; active: boolean }) {
  const kind = look.air;
  const full = { sakura: 190, pollen: 320, dust: 220, neonrain: 1600 }[kind];
  const count = Math.round(full * (tier === "low" ? 0.45 : tier === "medium" ? 0.72 : 1));

  const { mesh, material, simTime } = useMemo(() => {
    const random = mulberry32(19);
    const simTime = uniform(0);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);

    const start: number[] = [];
    const drift: number[] = [];
    for (let i = 0; i < count; i++) {
      start.push(BOX.min[0] + random() * BOX.size[0], BOX.min[1] + random() * BOX.size[1], BOX.min[2] + random() * BOX.size[2], random() * 100);
      if (kind === "neonrain") {
        drift.push(0.85, -(5.2 + random() * 2.2), (random() - 0.5) * 0.05, 0.5 + random());
      } else if (kind === "sakura") {
        drift.push(0.18 + (random() - 0.5) * 0.14, -(0.28 + random() * 0.22), (random() - 0.5) * 0.1, 0.7 + random() * 0.8);
      } else if (kind === "dust") {
        drift.push((random() - 0.35) * 0.035, 0.015 + (random() - 0.5) * 0.025, (random() - 0.5) * 0.02, 0.45 + random() * 0.85);
      } else {
        drift.push((random() - 0.5) * 0.08, 0.04 + (random() - 0.35) * 0.06, (random() - 0.5) * 0.06, 0.5 + random() * 0.9);
      }
    }
    geometry.setAttribute("aStart", new THREE.InstancedBufferAttribute(new Float32Array(start), 4));
    geometry.setAttribute("aDrift", new THREE.InstancedBufferAttribute(new Float32Array(drift), 4));
    geometry.instanceCount = count;

    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: kind === "sakura" ? THREE.NormalBlending : THREE.AdditiveBlending
    });

    const s = attribute("aStart", "vec4") as any;
    const v = attribute("aDrift", "vec4") as any;
    const seed = s.w as any;

    const wander = (
      kind === "sakura"
        ? vec3(sin(simTime.mul(0.95).add(seed)).mul(0.24), sin(simTime.mul(0.6).add(seed.mul(1.7))).mul(0.08), cos(simTime.mul(0.85).add(seed.mul(2.1))).mul(0.2))
        : kind === "dust"
          ? vec3(sin(simTime.mul(0.26).add(seed)).mul(0.14), sin(simTime.mul(0.2).add(seed.mul(1.3))).mul(0.09), cos(simTime.mul(0.24).add(seed.mul(1.9))).mul(0.1))
          : kind === "pollen"
            ? vec3(sin(simTime.mul(0.4).add(seed)).mul(0.22), sin(simTime.mul(0.28).add(seed.mul(1.5))).mul(0.14), cos(simTime.mul(0.34).add(seed.mul(2.1))).mul(0.18))
            : vec3(0, 0, 0)
    ) as any;

    const moved = s.xyz.add(v.xyz.mul(simTime)).add(wander) as any;
    const min = vec3(...BOX.min) as any;
    const span = vec3(...BOX.size) as any;
    const centre = mod(moved.sub(min), span).add(min) as any;
    const toEye = normalize(cameraPosition.sub(centre)) as any;

    let place: any;
    if (kind === "neonrain") {
      const along = normalize(v.xyz) as any;
      const side = normalize(cross(along, toEye)) as any;
      place = centre.add(side.mul(positionGeometry.x.mul(0.0022))).add(along.mul(positionGeometry.y.mul(0.09)));
    } else if (kind === "sakura") {
      const right = normalize(cross(vec3(0, 1, 0), toEye)) as any;
      const upward = cross(toEye, right) as any;
      const spin = simTime.mul(1.6).add(seed) as any;
      const cs = cos(spin) as any;
      const sn = sin(spin) as any;
      const rx = positionGeometry.x.mul(cs).sub(positionGeometry.y.mul(sn)) as any;
      const ry = positionGeometry.x.mul(sn).add(positionGeometry.y.mul(cs)) as any;
      const r = v.w.mul(0.02) as any;
      place = centre.add(right.mul(rx.mul(r))).add(upward.mul(ry.mul(r).mul(0.68)));
    } else {
      const right = normalize(cross(vec3(0, 1, 0), toEye)) as any;
      const upward = cross(toEye, right) as any;
      const r = v.w.mul(kind === "dust" ? 0.0052 : 0.0065) as any;
      place = centre.add(right.mul(positionGeometry.x.mul(r))).add(upward.mul(positionGeometry.y.mul(r)));
    }
    material.positionNode = place;

    material.colorNode = Fn(() => {
      if (kind === "sakura") {
        const px = positionGeometry.x as any;
        const py = positionGeometry.y as any;
        const notch = smoothstep(0.18, 0.0, px.abs()).mul(smoothstep(0.4, 1.0, py)).mul(0.35) as any;
        const rad = positionGeometry.xy.length().add(notch) as any;
        const mask = smoothstep(0.95, 0.55, rad) as any;
        const petal = mix(color("#ff9ec2"), color("#ffeef4"), smoothstep(-0.7, 0.6, py)) as any;
        const back = pow(max(dot(toEye.negate(), sky.toLight), 0), 2).mul(0.6).add(0.4) as any;
        return vec4(petal.mul(back).mul(1.15), mask.mul(0.88));
      }

      if (kind === "dust") {
        // 室内午后阳光下的轻柔金色浮尘
        const r = positionGeometry.xy.length() as any;
        const soft = smoothstep(1, 0.15, r) as any;
        const toward = max(dot(toEye.negate(), sky.toLight), 0) as any;
        const twinkle = sin(simTime.mul(0.9).add(seed.mul(2.1))).mul(0.28).add(0.72) as any;
        const lit = pow(toward, 2.2).mul(0.9).add(0.14).mul(sky.power).mul(twinkle).mul(0.65) as any;
        return vec4(color("#ffe9b3").mul(soft).mul(lit), 1);
      }

      if (kind === "pollen") {
        const r = positionGeometry.xy.length() as any;
        const soft = smoothstep(1, 0.1, r) as any;
        const toward = max(dot(toEye.negate(), sky.toLight), 0) as any;
        const twinkle = sin(simTime.mul(1.3).add(seed.mul(2.7))).mul(0.25).add(0.75) as any;
        const lit = pow(toward, 3.2).mul(1.25).add(0.08).mul(sky.power).mul(twinkle) as any;
        const tint = mix(color("#fff4b8"), color("#c9f88e"), sin(seed).mul(0.5).add(0.5)) as any;
        return vec4(tint.mul(soft).mul(lit), 1);
      }

      const soft = smoothstep(1, 0, positionGeometry.x.abs()).mul(smoothstep(1, 0.25, positionGeometry.y.abs())) as any;
      const neonMix = mix(color("#90efff"), color("#ff8ce3"), sin(seed.mul(2.7)).mul(0.5).add(0.5)) as any;
      const lit = sky.power.mul(0.16).add(sky.flash.mul(1.5)) as any;
      return vec4(neonMix.mul(soft).mul(lit), 1);
    })() as any;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    return { mesh, material, simTime };
  }, [kind, count]);
  useDispose(mesh.geometry, material);

  useFrame((_, rawDelta) => {
    if (!active) return;
    const dt = Math.min(rawDelta, 1 / 20) * eco.timeScale;
    simTime.value += dt;
  });

  return <primitive object={mesh} />;
}

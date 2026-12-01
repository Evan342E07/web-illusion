import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three/webgpu";
import { Fn, attribute, cameraPosition, color, cos, dot, max, mix, mx_fractal_noise_float, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, time, uniform, vec3, vec4 } from "three/tsl";
import { useDispose } from "./dispose";
import type { Look, QualityTier } from "./versions";
import { mulberry32 } from "./web";

/* eslint-disable @typescript-eslint/no-explicit-any */

export const sky = {
  zenith: uniform(new THREE.Color()),
  horizon: uniform(new THREE.Color()),
  light: uniform(new THREE.Color()),
  power: uniform(1),
  toLight: uniform(new THREE.Vector3(0, 0, -1)),
  blots: [0, 1, 2, 3].map(() => uniform(new THREE.Color())),
  flash: uniform(0)
};

const wanted = {
  zenith: new THREE.Color(),
  horizon: new THREE.Color(),
  light: new THREE.Color(),
  power: 1,
  toLight: new THREE.Vector3(),
  blots: [0, 1, 2, 3].map(() => new THREE.Color())
};

export function aim(look: Look, now: boolean) {
  wanted.zenith.set(look.zenith);
  wanted.horizon.set(look.horizon);
  wanted.light.set(look.light);
  wanted.power = look.lightPower;
  wanted.toLight.set(...look.toLight).normalize();
  look.blots.forEach((c, i) => wanted.blots[i].set(c));
  if (now) ease(1);
}

export function ease(k: number) {
  sky.zenith.value.lerp(wanted.zenith, k);
  sky.horizon.value.lerp(wanted.horizon, k);
  sky.light.value.lerp(wanted.light, k);
  sky.power.value += (wanted.power - sky.power.value) * k;
  sky.toLight.value.lerp(wanted.toLight, k).normalize();
  sky.blots.forEach((b, i) => b.value.lerp(wanted.blots[i], k));
}

export const environment = Fn(([direction]: [any]) => {
  const d = normalize(direction) as any;
  const up = smoothstep(-0.25, 0.85, d.y) as any;
  let rgb: any = mix(sky.horizon, sky.zenith, up).mul(0.55);
  const toward = max(dot(d, sky.toLight), 0) as any;
  rgb = rgb.add(sky.light.mul(pow(toward, 12).mul(0.32).add(pow(toward, 90).mul(1.2)).add(pow(toward, 1100).mul(7.5)).mul(sky.power)));

  const sway = vec3(sin(time.mul(0.25)).mul(0.06), cos(time.mul(0.19)).mul(0.04), 0) as any;
  const n1 = mx_fractal_noise_float(d.mul(2.3).add(sway), 3, 2, 0.5) as any;
  const n2 = mx_fractal_noise_float(d.mul(3.4).add(vec3(7.1, 2.3, 4.4)).sub(sway.mul(0.7)), 3, 2, 0.5) as any;
  const low = smoothstep(0.52, -0.42, d.y) as any;
  const cover = smoothstep(-0.12, 0.3, n1.add(low.mul(0.45))) as any;
  const leaf = mix(mix(sky.blots[0], sky.blots[1], smoothstep(-0.2, 0.3, n2)), mix(sky.blots[2], sky.blots[3], smoothstep(-0.1, 0.4, n2)), low) as any;
  const through = pow(toward, 4).mul(sky.power).mul(0.45).add(0.32) as any;
  rgb = mix(rgb, leaf.mul(through), cover.mul(0.92));
  return rgb.add(vec3(0.85, 0.92, 1.0).mul(sky.flash.mul(0.7)));
});

export function Backdrop() {
  const { mesh, material } = useMemo(() => {
    const material = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: true
    });
    material.colorNode = environment(normalize(positionWorld)) as any;
    material.fog = false;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), material);
    mesh.frustumCulled = false;
    return { mesh, material };
  }, []);
  useDispose(mesh.geometry, material);
  return <primitive object={mesh} />;
}

export function Bokeh({ look, tier }: { look: Look; tier: QualityTier }) {
  const count = tier === "low" ? 40 : 75;
  const { mesh, material } = useMemo(() => {
    const random = mulberry32(77);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const at: number[] = [];
    const tint: number[] = [];
    for (let i = 0; i < count; i++) {
      const spread = random();
      at.push(
        (random() - 0.5) * 24 + look.toLight[0] * 5 * spread,
        (random() - 0.4) * 13 + look.toLight[1] * 4 * spread,
        -7.0 - random() * 16,
        0.14 + random() ** 2 * 0.72
      );
      tint.push(random() * look.bokeh.length, random() * 100, 0.4 + random() * 0.55, 0);
    }
    geometry.setAttribute("aAt", new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
    geometry.setAttribute("aTint", new THREE.InstancedBufferAttribute(new Float32Array(tint), 4));
    geometry.instanceCount = count;

    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const placed = attribute("aAt", "vec4") as any;
    const t = attribute("aTint", "vec4") as any;
    const centre = placed.xyz as any;
    const toEye = normalize(cameraPosition.sub(centre)) as any;
    const right = normalize(vec3(toEye.z, 0, toEye.x.negate())) as any;
    const upward = normalize(toEye.cross(right).negate()) as any;
    material.positionNode = centre.add(right.mul(positionGeometry.x.mul(placed.w))).add(upward.mul(positionGeometry.y.mul(placed.w))) as any;

    const colours = look.bokeh.map((c) => color(c));
    const pickTint = (k: any) => colours.reduce((acc: any, c: any, i: number) => (i === 0 ? c : mix(acc, c, k.greaterThan(i).select(1, 0))), colours[0]);
    material.colorNode = Fn(() => {
      const r = positionGeometry.xy.length() as any;
      const disc = smoothstep(1, 0.93, r) as any;
      const rim = smoothstep(0.7, 0.97, r).mul(disc).mul(0.55) as any;
      const twinkle = sin(time.mul(0.75).add(t.y)).mul(0.24).add(0.76) as any;
      const toward = max(dot(normalize(centre), sky.toLight), 0) as any;
      const bright = t.z.mul(twinkle).mul(pow(toward, 1.8).mul(0.75).add(0.25)).mul(sky.power).mul(0.26) as any;
      return vec4(pickTint(t.x).mul(disc.mul(0.5).add(rim)).mul(bright), 1);
    })() as any;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    return { mesh, material };
  }, [look, count]);
  useDispose(mesh.geometry, material);
  return <primitive object={mesh} />;
}

export function useSkyEase() {
  useFrame((_, delta) => ease(1 - Math.exp(-delta * 2.5)));
}

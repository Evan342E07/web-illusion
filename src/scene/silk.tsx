import { useFrame, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three/webgpu";
import { Fn, attribute, clamp, color, cos, dot, exp, length, max, normalize, positionGeometry, positionWorld, pow, time, uniform, varying, vec2, vec3, vec4 } from "three/tsl";
import { useDispose } from "./dispose";
import { sky } from "./backdrop";
import { pulseUniforms } from "./eco";
import type { Look } from "./versions";
import type { Web } from "./web";

/* eslint-disable @typescript-eslint/no-explicit-any */

export function Silk({ web, look, active }: { web: Web; look: Look; active: boolean }) {
  const size = useThree((state) => state.size);
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;

  const { material, pixel, eye, facing, beamShift } = useMemo(() => {
    const pixel = uniform(0.001);
    const eye = uniform(new THREE.Vector3());
    const facing = uniform(new THREE.Vector3(0, 0, -1));
    const width = uniform(look.width);
    const silkColour = color(look.silk);
    const glint = uniform(look.glint);
    const iridescence = uniform(look.iridescence);
    const beamShift = uniform(new THREE.Vector2(0, 0));
    const beamDir = uniform(new THREE.Vector2(look.beamDir[0], look.beamDir[1]).normalize());
    const beamWidth = uniform(look.beamWidth);

    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    const strip = () => {
      const start = attribute("aFrom", "vec4") as any;
      const endAttr = attribute("aTo", "vec4") as any;
      const a = start.xyz as any;
      const b = endAttr.xyz as any;
      const along = normalize(b.sub(a).add(vec3(1e-7, 0, 0))) as any;
      const centre = a.add(b.sub(a).mul(positionGeometry.x)) as any;
      const wanted = width.mul(start.w) as any;
      const drawn = max(wanted, length(eye.sub(centre)).mul(pixel).mul(1.05)) as any;
      const f = facing as any;
      const side = normalize(
        vec3(along.y.mul(f.z).sub(along.z.mul(f.y)), along.z.mul(f.x).sub(along.x.mul(f.z)), along.x.mul(f.y).sub(along.y.mul(f.x)))
      ) as any;
      return { along, centre, side, wanted, drawn, meta: endAttr.w };
    };

    const placed = strip();
    material.positionNode = placed.centre.add(placed.side.mul(positionGeometry.y.mul(placed.drawn).mul(0.5))) as any;
    const passed = strip();
    const tangent = varying(passed.along) as any;
    const coverage = varying(passed.wanted.div(passed.drawn)) as any;
    const meta = varying(passed.meta) as any;
    const edge = varying(positionGeometry.y.mul(1)) as any;

    material.colorNode = Fn(() => {
      const T = normalize(tangent) as any;
      const V = normalize(eye.sub(positionWorld)) as any;
      const L = sky.toLight as any;

      const sunward = normalize(L.sub(V.mul(dot(L, V)))) as any;
      const th = dot(T, sunward) as any;
      const square = th.mul(th).oneMinus().max(0) as any;
      const into = max(dot(V.negate(), L), 0) as any;
      const near = pow(into, 3).mul(0.85).add(0.16) as any;
      const sharp = pow(square, 540).mul(near) as any;
      const rainbow = vec3(cos(th.mul(60)), cos(th.mul(60).sub(2.094)), cos(th.mul(60).sub(4.189)))
        .mul(0.5)
        .add(0.5) as any;

      const strain = clamp(meta, 0, 1) as any;
      const fresh = clamp(meta.sub(1.0), 0, 1) as any;
      const viewDot = dot(V, T).abs() as any;
      const fresnel = pow(viewDot.oneMinus(), 3.0) as any;
      const filmPhase = viewDot.mul(2.1).add(th.mul(3.4)).add(strain.mul(0.95)).add(time.mul(0.12)) as any;
      const irid = vec3(cos(filmPhase.mul(6.28318)), cos(filmPhase.mul(6.28318).add(2.094)), cos(filmPhase.mul(6.28318).add(4.189)))
        .mul(0.5)
        .add(0.5) as any;

      const soft = pow(square, 7).mul(0.12).add(0.055).mul(near.add(0.32)) as any;
      const front = pow(
        dot(T, normalize(L.add(V)))
          .abs()
          .oneMinus(),
        6
      ).mul(0.09) as any;

      // 随镜头转动的斜射局部光束遮罩：未照到区域呈现清透素雅银白丝，仅光束扫过部位折射虹彩丝光
      const p2 = positionWorld.xy.sub(beamShift) as any;
      const perp = vec2(beamDir.y.negate(), beamDir.x) as any;
      const dBeam = dot(p2, perp) as any;
      const spatialBeam = exp(dBeam.div(beamWidth).pow(2).negate()) as any;
      const graze = pow(square, 8).mul(0.55).add(fresnel.mul(0.32)).add(pow(square, 120).mul(1.1)).mul(near) as any;
      const prismMask = spatialBeam.mul(graze).clamp(0, 1.5) as any;

      const baseSilk = silkColour.mul(soft.mul(0.52).add(front.mul(0.65)).add(0.04)) as any;
      const prismColor = irid.mul(prismMask).mul(iridescence).add(rainbow.mul(sharp).mul(spatialBeam).mul(glint).mul(1.35)) as any;
      // 微水膜流光星芒高光，让风吹蛛丝在自然光下更具湿润灵动质感
      const filmWave = positionWorld.x.mul(7.5).add(positionWorld.y.mul(5.2)).sub(time.mul(1.6)) as any;
      const filmGlint = pow(cos(filmWave).mul(0.5).add(0.5), 18).mul(near).mul(0.16) as any;

      let lit: any = baseSilk.add(prismColor).add(silkColour.mul(sharp).mul(spatialBeam).mul(0.4)).add(silkColour.mul(filmGlint));

      lit = lit.add(irid.mul(strain.mul(0.85)).add(vec3(1.0, 0.9, 0.75).mul(strain.mul(0.45))));
      lit = lit.add(vec3(0.7, 0.98, 1.0).mul(fresh.mul(0.85)));

      const d0 = length(positionWorld.sub(pulseUniforms.origin0)) as any;
      const band0 = d0.sub(pulseUniforms.radius0).div(0.14) as any;
      const w0 = exp(band0.mul(band0).negate()).mul(pulseUniforms.power0) as any;

      const d1 = length(positionWorld.sub(pulseUniforms.origin1)) as any;
      const band1 = d1.sub(pulseUniforms.radius1).div(0.14) as any;
      const w1 = exp(band1.mul(band1).negate()).mul(pulseUniforms.power1) as any;

      const pulseLight = pulseUniforms.color0.mul(w0).add(pulseUniforms.color1.mul(w1)).mul(1.9) as any;

      const round = edge.abs().oneMinus().max(0).sqrt() as any;
      const baseRgb = lit.mul(sky.light).mul(sky.power).mul(0.86).add(pulseLight);

      return vec4(
        baseRgb
          .mul(coverage)
          .mul(round)
          .add(vec3(1, 1, 1).mul(sky.flash.mul(coverage).mul(0.55))),
        1
      );
    })() as any;

    return { material, pixel, eye, facing, beamShift };
  }, [look]);
  useDispose(material);

  const { mesh, from, to } = useMemo(() => {
    const count = web.segments.length;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const from = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    const to = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    geometry.setAttribute("aFrom", from);
    geometry.setAttribute("aTo", to);
    web.segments.forEach((s, i) => ((from.array as Float32Array)[i * 4 + 3] = s.kind === 2 ? 0.85 : s.kind === 0 ? 1.65 : 1.2));
    geometry.instanceCount = count;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    return { mesh, from, to };
  }, [web, material]);
  useDispose(mesh.geometry);

  useFrame(() => {
    if (!active) return;
    eye.value.copy(camera.position);
    camera.getWorldDirection(facing.value);
    beamShift.value.set(-camera.position.x * 0.28, -camera.position.y * 0.24);
    pixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(1, size.height);
    const p = web.position;
    const f = from.array as Float32Array;
    const t = to.array as Float32Array;
    web.segments.forEach((s, i) => {
      const o = i * 4;
      const end = s.alive ? s.b : s.a;
      const ax = p[s.a * 3];
      const ay = p[s.a * 3 + 1];
      const az = p[s.a * 3 + 2];
      const bx = p[end * 3];
      const by = p[end * 3 + 1];
      const bz = p[end * 3 + 2];
      f[o] = ax;
      f[o + 1] = ay;
      f[o + 2] = az;
      t[o] = bx;
      t[o + 1] = by;
      t[o + 2] = bz;
      if (!s.alive) {
        t[o + 3] = 0;
      } else {
        const dist = Math.hypot(bx - ax, by - ay, bz - az);
        const strain = Math.max(0, Math.min(1, (dist / Math.max(1e-4, s.rest) - 1) * 4.5));
        t[o + 3] = strain + s.fresh * 1.1;
      }
    });
    from.needsUpdate = true;
    to.needsUpdate = true;
  });

  return <primitive object={mesh} />;
}

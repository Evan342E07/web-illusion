import { Canvas, extend, useFrame, useThree, type ThreeToJSXElements } from "@react-three/fiber";
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three/webgpu";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { sound } from "../audio/sound";
import { Air } from "./air";
import { aim, Backdrop, Bokeh, sky, useSkyEase } from "./backdrop";
import { bead, Dew, dewCap, type Drop } from "./dew";
import { eco, emitMist, notifyEco, requestSpawnPrey, resetEcoForWeb, stepEco, triggerPulse, type PreyKind } from "./eco";
import { Garden } from "./garden";
import { Mist } from "./mist";
import { PreyManager } from "./prey";
import { Silk } from "./silk";
import { alarm, Spider } from "./spider";
import { KINDS, LOOKS, type QualityTier, type SpeciesChoice, type Version } from "./versions";
import { Kind, Web } from "./web";

/* eslint-disable @typescript-eslint/no-explicit-any */

declare module "@react-three/fiber" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface ThreeElements extends ThreeToJSXElements<typeof THREE> {}
}

extend(THREE as never);

export type SceneSettings = {
  version: Version;
  species: SpeciesChoice;
  manualMode: boolean;
  preyKind: "random" | PreyKind;
  slowmo: boolean;
  autoRepair: boolean;
  dewScale: number;
  wind: number;
  quality: QualityTier;
  respinKey: number;
};

type Spun = { key: string; web: Web; drops: Drop[] };

class SceneErrorBoundary extends Component<{ onError: (msg: string) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: Error) {
    console.error(err);
    this.props.onError(err.message || "三维场景渲染异常");
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function RigAndInteraction({
  web,
  look,
  settings,
  defaultCamPos,
  onWebExposure
}: {
  web: Web;
  look: (typeof LOOKS)[Version];
  settings: SceneSettings;
  defaultCamPos: [number, number, number];
  onWebExposure: (exp: number) => void;
}) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const dom = useThree((s) => s.gl.domElement) as HTMLCanvasElement;
  const controls = useMemo(() => {
    dom.style.touchAction = "none";
    const orbit = new OrbitControls(camera, dom);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.06;
    orbit.rotateSpeed = 0.55;
    orbit.enableZoom = true;
    orbit.enablePan = false;
    orbit.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE
    };
    orbit.minDistance = 0.75;
    orbit.maxDistance = 10.0;
    orbit.target.set(0, 0, 0);
    return orbit;
  }, [camera, dom]);

  useEffect(() => {
    return () => controls.dispose();
  }, [controls]);

  useEffect(() => {
    onWebExposure(look.exposure);
  }, [look.exposure, onWebExposure]);

  // 指针拨丝交互（命中蛛丝时锁定相机转动；多指触控立即交由原生双指缩放逻辑接管）
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const dragPlane = useMemo(() => new THREE.Plane(), []);
  const dragPoint = useMemo(() => new THREE.Vector3(), []);
  const camDir = useMemo(() => new THREE.Vector3(), []);
  const pinchOffset = useMemo(() => new THREE.Vector3(), []);
  const resetTargetPos = useMemo(() => new THREE.Vector3(), []);
  const activePointers = useRef(new Set<number>());
  const pinchState = useRef({ active: false, dist: 0 });
  const isPortraitRef = useRef(typeof window !== "undefined" ? window.innerHeight > window.innerWidth : false);
  const resetAnim = useRef(0);
  const lastResetSig = useRef(eco.resetCameraSignal);
  const tapState = useRef({ lastAt: 0, x: 0, y: 0, downX: 0, downY: 0 });
  const pull = useRef({
    node: -1,
    start: new THREE.Vector3(),
    drawn: 0,
    sangAt: 0,
    pointerId: -1
  });
  const reach = useMemo(() => (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? 0.028 : 0.0085), []);
  const getDefaultCam = useCallback((portrait: boolean): [number, number, number] => (portrait ? [0.04, 0.04, 4.95] : [0.16, 0.06, 3.05]), []);

  useEffect(() => {
    const getNdc = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    };

    const getTouchDist = (t1: Touch, t2: Touch) => Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

    const releaseGrab = () => {
      const pid = pull.current.pointerId;
      pull.current.pointerId = -1;
      web.grabbed = -1;
      if (!pinchState.current.active) controls.enabled = true;
      dom.style.cursor = "default";
      if (pid >= 0 && dom.hasPointerCapture(pid)) dom.releasePointerCapture(pid);
    };

    const onDown = (e: PointerEvent) => {
      resetAnim.current = 0;
      activePointers.current.add(e.pointerId);
      if (e.pointerType === "touch") {
        tapState.current.downX = e.clientX;
        tapState.current.downY = e.clientY;
      }
      // 手机端多指触控时立刻释放拨丝抓取并交出控制权，防止阻断双指缩放
      if (activePointers.current.size >= 2 || pinchState.current.active) {
        if (pull.current.pointerId >= 0) releaseGrab();
        return;
      }
      if (e.button !== 0 || pull.current.pointerId >= 0) return;
      const ndc = getNdc(e);
      raycaster.setFromCamera(ndc, camera);
      const r = raycaster.ray;
      const hit = web.pick(r.origin.x, r.origin.y, r.origin.z, r.direction.x, r.direction.y, r.direction.z, reach);
      if (!hit) return;

      controls.enabled = false;
      // 触摸屏不强制捕获指针，防止拦截后续加入的第二指手势
      if (e.pointerType !== "touch") {
        dom.setPointerCapture(e.pointerId);
      }
      const pt = r.at(hit.distance, new THREE.Vector3());
      camera.getWorldDirection(camDir);
      dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), pt);

      web.grabbed = hit.node;
      web.target.set([pt.x, pt.y, pt.z]);
      pull.current = {
        node: hit.node,
        start: pt.clone(),
        drawn: 0,
        sangAt: performance.now(),
        pointerId: e.pointerId
      };
      alarm.node = hit.node;
      alarm.at = performance.now();
      triggerPulse(pt.x, pt.y, pt.z, look.pulseColor, 0.85, 1.9);
      dom.style.cursor = "grabbing";
    };

    const onMove = (e: PointerEvent) => {
      if (activePointers.current.size >= 2 || pinchState.current.active) return;
      const ndc = getNdc(e);
      raycaster.setFromCamera(ndc, camera);
      const r = raycaster.ray;

      if (pull.current.pointerId === e.pointerId && web.grabbed >= 0) {
        if (r.intersectPlane(dragPlane, dragPoint)) {
          web.target.set([dragPoint.x, dragPoint.y, dragPoint.z]);
          const drawn = dragPoint.distanceTo(pull.current.start);
          pull.current.drawn = drawn;
          const now = performance.now();
          if (drawn > 0.04 && now - pull.current.sangAt > 140) {
            pull.current.sangAt = now;
            sound.playPluck(0.1 + Math.min(0.22, drawn * 0.4), 1 + drawn * 2.2, dragPoint.x * 0.4);
          }
        }
        return;
      }

      if (pull.current.pointerId < 0) {
        const hit = web.pick(r.origin.x, r.origin.y, r.origin.z, r.direction.x, r.direction.y, r.direction.z, reach);
        dom.style.cursor = hit ? "grab" : "default";
      }
    };

    const onUp = (e: PointerEvent) => {
      activePointers.current.delete(e.pointerId);
      if (pull.current.pointerId !== e.pointerId) return;
      pull.current.pointerId = -1;
      if (!pinchState.current.active) controls.enabled = true;
      dom.style.cursor = "default";
      if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);

      const node = web.grabbed;
      const drawn = pull.current.drawn;
      web.grabbed = -1;
      if (node < 0) return;
      web.previous[node * 3 + 2] += 0.014;
      const nx = web.position[node * 3];
      const ny = web.position[node * 3 + 1];
      const nz = web.position[node * 3 + 2];
      triggerPulse(nx, ny, nz, look.pulseColor, 1.15 + Math.min(0.5, drawn * 1.4), 2.25);
      sound.playPluck(0.38 + Math.min(0.45, drawn * 1.4), 0.8 + Math.min(1.2, drawn * 1.5) + Math.random() * 0.1, nx * 0.4);
      alarm.node = node;
      alarm.at = performance.now();
    };

    // 原生双指捏合缩放：无论首指是否正按在蛛丝上，双指一落下即直接平滑缩放相机视距
    const onTouchStart = (e: TouchEvent) => {
      resetAnim.current = 0;
      if (e.touches.length >= 2) {
        e.preventDefault();
        pinchState.current.active = true;
        pinchState.current.dist = getTouchDist(e.touches[0], e.touches[1]);
        if (pull.current.pointerId >= 0) releaseGrab();
        controls.enabled = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinchState.current.active && e.touches.length >= 2) {
        pinchState.current.active = true;
        pinchState.current.dist = getTouchDist(e.touches[0], e.touches[1]);
        if (pull.current.pointerId >= 0) releaseGrab();
        controls.enabled = false;
      }
      if (pinchState.current.active && e.touches.length >= 2) {
        e.preventDefault();
        const curDist = getTouchDist(e.touches[0], e.touches[1]);
        const prevDist = pinchState.current.dist;
        if (prevDist > 6 && curDist > 6) {
          const scale = prevDist / curDist;
          pinchOffset.copy(camera.position).sub(controls.target);
          const nextLen = THREE.MathUtils.clamp(pinchOffset.length() * scale, controls.minDistance, controls.maxDistance);
          pinchOffset.setLength(nextLen);
          camera.position.copy(controls.target).add(pinchOffset);
          camera.updateProjectionMatrix();
        }
        pinchState.current.dist = curDist;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      const wasPinch = pinchState.current.active;
      if (e.touches.length < 2 && pinchState.current.active) {
        pinchState.current.active = false;
        pinchState.current.dist = 0;
        if (pull.current.pointerId < 0) controls.enabled = true;
      }
      if (e.touches.length === 0) {
        if (!wasPinch && pull.current.pointerId < 0 && e.changedTouches.length === 1) {
          const t = e.changedTouches[0];
          const moved = Math.hypot(t.clientX - tapState.current.downX, t.clientY - tapState.current.downY);
          const now = performance.now();
          if (moved < 12) {
            if (now - tapState.current.lastAt < 300 && Math.hypot(t.clientX - tapState.current.x, t.clientY - tapState.current.y) < 32) {
              resetAnim.current = 0.45;
              tapState.current.lastAt = 0;
            } else {
              tapState.current.lastAt = now;
              tapState.current.x = t.clientX;
              tapState.current.y = t.clientY;
            }
          }
        }
        activePointers.current.clear();
        if (pull.current.pointerId < 0) controls.enabled = true;
      }
    };

    // 全局拦截任何落到非画布区域（如信息卡片）的双指捏合手势，彻底防止浏览器把整张网页缩放偏走
    const onWindowTouchBlock = (e: TouchEvent) => {
      if (e.touches.length >= 2) e.preventDefault();
    };
    const onGestureBlock = (e: Event) => {
      e.preventDefault();
    };
    const onResize = () => {
      isPortraitRef.current = window.innerHeight > window.innerWidth;
    };

    const onDblClick = () => {
      resetAnim.current = 0.45;
    };

    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    dom.addEventListener("touchstart", onTouchStart, { passive: false, capture: true });
    dom.addEventListener("touchmove", onTouchMove, { passive: false, capture: true });
    dom.addEventListener("touchend", onTouchEnd, { passive: true, capture: true });
    dom.addEventListener("touchcancel", onTouchEnd, { passive: true, capture: true });
    dom.addEventListener("dblclick", onDblClick);
    window.addEventListener("touchstart", onWindowTouchBlock, { passive: false, capture: true });
    window.addEventListener("touchmove", onWindowTouchBlock, { passive: false, capture: true });
    window.addEventListener("gesturestart", onGestureBlock, { passive: false, capture: true });
    window.addEventListener("gesturechange", onGestureBlock, { passive: false, capture: true });
    window.addEventListener("gestureend", onGestureBlock, { passive: false, capture: true });
    window.addEventListener("resize", onResize);
    return () => {
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      dom.removeEventListener("touchstart", onTouchStart, true);
      dom.removeEventListener("touchmove", onTouchMove, true);
      dom.removeEventListener("touchend", onTouchEnd, true);
      dom.removeEventListener("touchcancel", onTouchEnd, true);
      dom.removeEventListener("dblclick", onDblClick);
      window.removeEventListener("touchstart", onWindowTouchBlock, true);
      window.removeEventListener("touchmove", onWindowTouchBlock, true);
      window.removeEventListener("gesturestart", onGestureBlock, true);
      window.removeEventListener("gesturechange", onGestureBlock, true);
      window.removeEventListener("gestureend", onGestureBlock, true);
      window.removeEventListener("resize", onResize);
    };
  }, [camera, controls, defaultCamPos, dom, dragPlane, dragPoint, camDir, look.pulseColor, pinchOffset, raycaster, reach, web]);

  const scratch = useMemo(() => new THREE.Vector3(), []);
  const storm = useRef({ next: 5, flash: 0, thunder: -1 });

  useFrame((_, rawDelta) => {
    const realDelta = Math.min(rawDelta, 1 / 20);
    const simDelta = stepEco(realDelta);
    sound.tick(realDelta);

    const t = web.time;
    const gust = Math.max(0, Math.sin(t * 0.37) * Math.sin(t * 0.13 + 1)) * look.gusts * 3;
    web.wind = settings.wind * look.wind * (1.6 + gust) * 4;
    web.step(simDelta, settings.quality === "low" ? 6 : 10);

    for (const snap of web.snapped) {
      // 断丝瞬间迸发细碎水雾微珠并播放断丝音效
      emitMist(snap.x, snap.y, snap.z, "#e4f6ff");
      sound.playSnap(snap.kind === Kind.Spiral ? 0.38 : 0.65, snap.kind === Kind.Spiral ? 1.3 : 0.9, snap.x * 0.4);
    }
    web.snapped.length = 0;

    if (look.air === "neonrain") {
      for (let k = 0; k < 26 * simDelta * 60 * 0.1; k++) {
        const i = Math.floor(Math.random() * web.count);
        if (!web.pinned[i]) web.previous[i * 3 + 2] += 0.004 + Math.random() * 0.006;
      }
      const s = storm.current;
      s.next -= realDelta;
      if (s.next <= 0) {
        s.next = 8 + Math.random() * 14;
        s.flash = 1;
        s.thunder = 0.6 + Math.random() * 1.2;
      }
      s.flash = Math.max(0, s.flash - realDelta * 3.5);
      sky.flash.value = s.flash * (s.flash > 0.7 || (s.flash > 0.35 && s.flash < 0.5) ? 1 : 0.35);
      if (s.thunder > 0) {
        s.thunder -= realDelta;
        if (s.thunder <= 0) sound.playThunder();
      }
    } else {
      sky.flash.value = 0;
    }

    // 监听一键复位信号，以及慢动作后持久平滑回正并硬钳制 controls.target，彻底防止相机偏移出全网
    if (eco.resetCameraSignal !== lastResetSig.current) {
      lastResetSig.current = eco.resetCameraSignal;
      resetAnim.current = 0.45;
    }

    const baseFov = isPortraitRef.current ? 46 : 36;
    const targetFov = eco.slowmoTimer > 0 ? baseFov - 2.2 : baseFov;
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-realDelta * 6));
      camera.updateProjectionMatrix();
    }

    if (resetAnim.current > 0) {
      resetAnim.current = Math.max(0, resetAnim.current - realDelta);
      const [dx, dy, dz] = getDefaultCam(isPortraitRef.current);
      const k = 1 - Math.exp(-realDelta * 10);
      resetTargetPos.set(dx, dy, dz);
      camera.position.lerp(resetTargetPos, k);
      controls.target.lerp(scratch.set(0, 0, 0), k);
    } else if (eco.slowmoTimer > 0) {
      scratch.set(
        THREE.MathUtils.clamp(eco.slowmoFocus.x, -0.38, 0.38),
        THREE.MathUtils.clamp(eco.slowmoFocus.y, -0.36, 0.36),
        THREE.MathUtils.clamp(eco.slowmoFocus.z, -0.15, 0.15)
      );
      controls.target.lerp(scratch, 1 - Math.exp(-realDelta * 4));
    } else {
      const gustOsc = pull.current.pointerId < 0 && !pinchState.current.active ? Math.sin(t * 0.45) * 0.012 + Math.sin(t * 1.15) * Math.min(1, settings.wind) * 0.003 : 0;
      const vertOsc = pull.current.pointerId < 0 && !pinchState.current.active ? Math.cos(t * 0.36) * 0.009 : 0;
      scratch.set(gustOsc, vertOsc, 0);
      controls.target.lerp(scratch, 1 - Math.exp(-realDelta * 3.0));
    }

    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -0.45, 0.45);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, -0.42, 0.42);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -0.2, 0.2);
    controls.update();
  });

  return null;
}

function StageContent({
  settings,
  defaultCamPos,
  onWebExposure
}: {
  settings: SceneSettings;
  defaultCamPos: [number, number, number];
  onWebExposure: (exp: number) => void;
}) {
  const version = settings.version;
  const look = LOOKS[version];
  const activeSpecies = settings.species === "auto" ? look.spider : settings.species;
  const fine = settings.quality === "low" ? 0.72 : settings.quality === "medium" ? 0.88 : 1;
  const cap = dewCap(settings.quality);

  const spun = useRef(new Map<string, Spun>());
  const spin = (v: Version, seed: number): Spun => {
    const key = `${v} ${seed} ${fine} ${cap}`;
    let made = spun.current.get(key);
    if (!made) {
      const web = new Web(LOOKS[v], seed * 13 + v.length, fine);
      made = { key, web, drops: bead(web, LOOKS[v], cap, seed) };
      spun.current.set(key, made);
    }
    return made;
  };

  const webs = useMemo(() => {
    const all = {} as Record<Version, Spun>;
    for (const v of KINDS) {
      all[v] = spin(v, settings.respinKey);
      all[v].web.settle();
    }
    const keep = new Set(KINDS.map((v) => all[v].key));
    for (const key of spun.current.keys()) if (!keep.has(key)) spun.current.delete(key);
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.respinKey, fine, cap]);

  const web = webs[version].web;

  const first = useRef(true);
  useEffect(() => {
    aim(look, first.current);
    first.current = false;
  }, [look]);
  useSkyEase();

  return (
    <>
      <RigAndInteraction web={web} look={look} settings={settings} defaultCamPos={defaultCamPos} onWebExposure={onWebExposure} />
      <Backdrop />
      <Garden version={version} fine={settings.quality === "low" ? 0.55 : settings.quality === "medium" ? 0.8 : 1} />
      {KINDS.map((v) => (
        <group key={v} visible={v === version}>
          <Bokeh look={LOOKS[v]} tier={settings.quality} />
          <Silk web={webs[v].web} look={LOOKS[v]} active={v === version} />
          <Dew web={webs[v].web} drops={webs[v].drops} look={LOOKS[v]} tier={settings.quality} active={v === version} />
          <PreyManager web={webs[v].web} look={LOOKS[v]} active={v === version} />
          <Spider web={webs[v].web} look={LOOKS[v]} species={activeSpecies} active={v === version} />
          <Air look={LOOKS[v]} tier={settings.quality} active={v === version} wind={settings.wind} />
        </group>
      ))}
      <Mist active />
    </>
  );
}

export function TensionScene({
  settings,
  onReady,
  onBackendInfo
}: {
  settings: SceneSettings;
  onReady: () => void;
  onBackendInfo: (info: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const rendererRef = useRef<THREE.WebGPURenderer | null>(null);
  const making = useRef<Promise<never> | null>(null);

  useEffect(() => {
    eco.manualMode = settings.manualMode;
    eco.slowmoEnabled = settings.slowmo;
    eco.autoRepair = settings.autoRepair;
    eco.preferredPrey = settings.preyKind;
    eco.dewScale = settings.dewScale;
    notifyEco(true);
  }, [settings.manualMode, settings.slowmo, settings.autoRepair, settings.preyKind, settings.dewScale]);

  useEffect(() => {
    sound.setAmbience(settings.version);
    resetEcoForWeb();
  }, [settings.version, settings.respinKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
      if (e.key === "f" || e.key === "F") requestSpawnPrey();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleExposure = useCallback((exp: number) => {
    if (rendererRef.current) {
      rendererRef.current.toneMappingExposure = exp;
    }
  }, []);

  const isPortrait = useMemo(() => typeof window !== "undefined" && window.innerHeight > window.innerWidth, []);
  const defaultCamPos = useMemo<[number, number, number]>(
    () => (isPortrait ? [0.04, 0.04, 4.95] : [0.16, 0.06, 3.05]),
    [isPortrait]
  );
  const forceWebGL = useMemo(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("webgl") === "1", []);

  return (
    <div className="stage-wrap">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: defaultCamPos, fov: isPortrait ? 46 : 36, near: 0.05, far: 120 }}
        gl={(props) =>
          (making.current ??= (async () => {
            let renderer = new THREE.WebGPURenderer({ ...(props as object), antialias: true, alpha: false, ...(forceWebGL ? { forceWebGL: true } : {}) });
            try {
              await renderer.init();
            } catch (err) {
              console.warn("WebGPU 初始化回退到 WebGL 2:", err);
              renderer = new THREE.WebGPURenderer({ ...(props as object), antialias: true, alpha: false, forceWebGL: true });
              try {
                await renderer.init();
              } catch (again) {
                console.error(again);
                setError("当前浏览器无法初始化 WebGPU 或 WebGL 2，请开启硬件加速或使用新版 Chrome / Edge。");
                return new Promise<never>(() => {});
              }
            }
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = LOOKS[settings.version].exposure;
            (renderer as unknown as { onDeviceLost?: (info: { message: string }) => void }).onDeviceLost = (info) => {
              setError(`图形设备已重置（${info.message || "显存不足"}），请刷新页面重试。`);
            };
            rendererRef.current = renderer;
            const isWebGPU = (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
            onBackendInfo(isWebGPU ? "WebGPU 原生高清" : "WebGL 2 兼容高清");
            making.current = null;
            onReady();
            return renderer as never;
          })())
        }
      >
        <SceneErrorBoundary onError={setError}>
          <StageContent settings={settings} defaultCamPos={defaultCamPos} onWebExposure={handleExposure} />
        </SceneErrorBoundary>
      </Canvas>

      {error ? (
        <div className="error-overlay" role="alert">
          <div className="error-card">
            <p>{error}</p>
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              重新加载
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

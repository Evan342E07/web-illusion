import { useState } from "react";
import { TensionScene, type SceneSettings } from "./scene/TensionScene";
import { Hud } from "./ui/Hud";

function defaultQuality() {
  if (typeof window === "undefined") return "high" as const;
  const mobileLike = window.innerWidth <= 768 || window.matchMedia("(pointer: coarse)").matches;
  return mobileLike ? ("medium" as const) : ("high" as const);
}

const INITIAL_SETTINGS: SceneSettings = {
  version: "amazon",
  species: "auto",
  manualMode: false,
  preyKind: "random",
  slowmo: true,
  autoRepair: true,
  dewScale: 1.0,
  wind: 0.6,
  quality: defaultQuality(),
  respinKey: 1
};

export function App() {
  const [settings, setSettings] = useState<SceneSettings>(INITIAL_SETTINGS);
  const [ready, setReady] = useState(false);
  const [backendInfo, setBackendInfo] = useState("WebGPU 初始化中…");

  const updateSettings = (patch: Partial<SceneSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  return (
    <main className="app-root">
      <TensionScene settings={settings} onReady={() => setReady(true)} onBackendInfo={setBackendInfo} />
      <Hud settings={settings} onChange={updateSettings} backendInfo={backendInfo} ready={ready} />
      {!ready ? (
        <div className="loading-veil" aria-live="polite">
          <div className="loading-spinner" />
          <span>正在织就高清蛛网世界…</span>
        </div>
      ) : null}
    </main>
  );
}

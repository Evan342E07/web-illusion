import { useState, useSyncExternalStore } from "react";
import { sound } from "../audio/sound";
import { getEcoSnapshot, requestClearStored, requestResetCamera, requestSpawnPrey, subscribeEco, type PreyKind, type SpiderActivity } from "../scene/eco";
import type { SceneSettings } from "../scene/TensionScene";
import { SPECIES_OPTIONS, VERSIONS, type QualityTier, type SpeciesChoice, type Version } from "../scene/versions";
import { canvasRecorder, formatDuration } from "../utils/recorder";

const ACTIVITY_LABELS: Record<SpiderActivity, { text: string; color: string }> = {
  idle: { text: "网心潜伏待命", color: "#8bd3ff" },
  alert: { text: "感知震动 · 锁定猎物", color: "#ff72c6" },
  chasing: { text: "高速追击猎物", color: "#ff9e5e" },
  wrapping: { text: "缓慢吐丝裹茧中", color: "#ffd86b" },
  returning: { text: "拖往旧茧旁悬挂", color: "#9dff8a" },
  eating: { text: "正在享用旧丝茧", color: "#ffae6b" },
  relocating: { text: "牵引安全丝回网", color: "#93e5ff" },
  repairing: { text: "吐丝修补破网中", color: "#5ef2ff" }
};

export function Hud({
  settings,
  onChange,
  backendInfo,
  ready
}: {
  settings: SceneSettings;
  onChange: (patch: Partial<SceneSettings>) => void;
  backendInfo: string;
  ready: boolean;
}) {
  const snap = useSyncExternalStore(subscribeEco, getEcoSnapshot, getEcoSnapshot);
  const muted = useSyncExternalStore(
    sound.subscribe,
    () => sound.muted,
    () => false
  );
  const rec = useSyncExternalStore(canvasRecorder.subscribe, canvasRecorder.getSnapshot, canvasRecorder.getSnapshot);
  const [panelOpen, setPanelOpen] = useState(() => (typeof window !== "undefined" ? window.innerWidth >= 980 : true));
  const isTouch = typeof window !== "undefined" && (window.matchMedia("(pointer: coarse)").matches || window.innerWidth <= 768);

  const badge = ACTIVITY_LABELS[snap.activity];

  return (
    <div className="hud-layer">
      {/* 顶部左上角一体化状态胶囊 */}
      <aside className={`eco-card ${snap.slowmoActive ? "eco-card-slowmo" : ""}`}>
        <div className="eco-title-row">
          <span className="brand-name">蛛网幻境</span>
          <span className="eco-mode-tag">{snap.manualMode ? "手动" : "自动生态"}</span>
        </div>

        <div className="eco-status-row">
          <span className="eco-dot" style={{ background: badge.color, boxShadow: `0 0 10px ${badge.color}` }} />
          <span className="eco-status-text">{badge.text}</span>
          {snap.slowmoActive ? <span className="slowmo-badge">0.22x</span> : null}
        </div>

        <div className="eco-stats">
          <span>已食 {snap.eatenCount}</span>
          <span>·</span>
          <span>挂茧 {snap.storedCount}</span>
          <span>·</span>
          <span>断丝 {snap.brokenCount}</span>
        </div>

        <div className="eco-evo-row">
          <span className="eco-evo-dot" />
          <span className="eco-evo-name">{snap.evoName}</span>
          <span className="eco-evo-prog">{snap.evoStage >= 5 ? "MAX" : `${snap.evoProgress}/${snap.evoNeed}`}</span>
        </div>

        <div className="eco-actions">
          <button type="button" className="btn-spawn" onClick={() => requestSpawnPrey()}>
            {isTouch ? "放飞猎物" : "放飞猎物 (F)"}
          </button>
          {snap.hasStoredCocoon ? (
            <button type="button" className="btn-ghost" onClick={() => requestClearStored()}>
              清理挂茧
            </button>
          ) : null}
        </div>
      </aside>

      {/* 右上角极简控制入口 */}
      <div className="top-right-bar">
        <button type="button" className="pill-btn" onClick={() => onChange({ respinKey: settings.respinKey + 1 })}>
          重新织网
        </button>
        <button type="button" className="pill-btn" onClick={() => sound.toggle()}>
          {muted ? "静音" : "音效"}
        </button>
        <button type="button" className="pill-btn" onClick={() => setPanelOpen((v) => !v)}>
          {panelOpen ? "收起" : "控制面板"}
        </button>
      </div>

      {/* 手机端抽屉开启时的轻触关闭遮罩 */}
      {panelOpen && isTouch ? <div className="panel-backdrop" onClick={() => setPanelOpen(false)} aria-hidden="true" /> : null}

      {/* 右侧 / 手机底部极简磨砂控制抽屉 */}
      {panelOpen ? (
        <aside className="control-panel">
          <div className="panel-section">
            <span className="panel-label">场景氛围</span>
            <div className="choice-grid">
              {VERSIONS.map((v) => (
                <button
                  key={v.value}
                  type="button"
                  className={`choice-btn ${settings.version === v.value ? "active" : ""}`}
                  onClick={() => onChange({ version: v.value as Version })}
                >
                  <span className="swatch">
                    <i style={{ background: v.swatch[0] }} />
                    <i style={{ background: v.swatch[1] }} />
                  </span>
                  {v.label}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-section">
            <span className="panel-label">蜘蛛品种</span>
            <div className="choice-grid">
              {SPECIES_OPTIONS.map((sp) => (
                <button
                  key={sp.value}
                  type="button"
                  className={`choice-btn ${settings.species === sp.value ? "active" : ""}`}
                  onClick={() => onChange({ species: sp.value as SpeciesChoice })}
                >
                  {sp.label}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-section">
            <span className="panel-label">猎物种类</span>
            <div className="choice-grid four-col">
              {(
                [
                  ["random", "随机"],
                  ["firefly", "萤火虫"],
                  ["moth", "尾凤蛾"],
                  ["beetle", "独角仙"]
                ] as ["random" | PreyKind, string][]
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`choice-btn ${settings.preyKind === val ? "active" : ""}`}
                  onClick={() => onChange({ preyKind: val })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-section toggle-row">
            <span>生态节奏</span>
            <div className="seg-switch">
              <button type="button" className={!settings.manualMode ? "on" : ""} onClick={() => onChange({ manualMode: false })}>
                自动
              </button>
              <button type="button" className={settings.manualMode ? "on" : ""} onClick={() => onChange({ manualMode: true })}>
                手动
              </button>
            </div>
          </div>

          <label className="panel-section slider-row">
            <div className="slider-head">
              <span>露珠密度</span>
              <output>{Math.round(settings.dewScale * 100)}%</output>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={settings.dewScale}
              onChange={(e) => onChange({ dewScale: Number(e.target.value) })}
            />
          </label>

          <label className="panel-section slider-row">
            <div className="slider-head">
              <span>环境风力</span>
              <output>{settings.wind.toFixed(2)}</output>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={settings.wind}
              onChange={(e) => onChange({ wind: Number(e.target.value) })}
            />
          </label>

          <label className="panel-section toggle-row">
            <span>入网慢动作 (0.22x)</span>
            <input
              type="checkbox"
              className="switch-input"
              checked={settings.slowmo}
              onChange={(e) => onChange({ slowmo: e.target.checked })}
            />
          </label>

          <label className="panel-section toggle-row">
            <span>蜘蛛自主修网</span>
            <input
              type="checkbox"
              className="switch-input"
              checked={settings.autoRepair}
              onChange={(e) => onChange({ autoRepair: e.target.checked })}
            />
          </label>

          <div className="panel-section">
            <span className="panel-label">画质精度</span>
            <div className="choice-grid three-col">
              {(
                [
                  ["high", "高清"],
                  ["medium", "均衡"],
                  ["low", "流畅"]
                ] as [QualityTier, string][]
              ).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  className={`choice-btn ${settings.quality === q ? "active" : ""}`}
                  onClick={() => onChange({ quality: q })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-footer-actions">
            <button type="button" className="btn-secondary" onClick={() => onChange({ respinKey: settings.respinKey + 1 })}>
              重新织网
            </button>
            <button type="button" className="btn-secondary" onClick={() => requestClearStored()}>
              清空挂茧
            </button>
          </div>

          <div className="backend-note">{ready ? backendInfo : "正在初始化渲染管线…"}</div>
        </aside>
      ) : null}

      {/* 底部居中微弱操作提示（不遮挡主体） */}
      <div className="bottom-hint">
        {isTouch ? "单指拨动蛛丝 · 空白处旋转 · 双指缩放" : "左键拖拽蛛丝拨动或拉断 · 空白处旋转 / 滚轮缩放 · 双击复位视角 · 按 F 投放猎物"}
      </div>

      {/* 右下角纯净 60fps 录屏与复位视角悬浮胶囊 */}
      <div className="record-dock">
        {rec.notice ? <div className="record-toast">{rec.notice}</div> : null}
        <div className="fab-row">
          <button type="button" className="reset-fab" onClick={() => requestResetCamera()} title="一键回到全网居中全景视角">
            复位视角
          </button>
          <button
            type="button"
            className={`record-fab ${rec.recording ? "recording" : ""}`}
            onClick={() => canvasRecorder.toggle()}
            title="录制纯净 60fps 3D 高清画面与音效（不含界面按钮）"
          >
            <span className="rec-dot" />
            {rec.recording ? `${formatDuration(rec.elapsedSec)} 停止` : "录屏"}
          </button>
        </div>
      </div>
    </div>
  );
}

import { sound } from "../audio/sound";

// 纯净 60fps 3D 画布 + 原声同步录屏控制器（仅捕获主 WebGPU/WebGL 画布与 Web Audio 原声，不含页面悬浮 UI）

export type RecorderSnapshot = {
  recording: boolean;
  elapsedSec: number;
  notice: string | null;
  supported: boolean;
};

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9",
  "video/webm"
];

export function formatDuration(totalSec: number) {
  const sec = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(sec / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function buildFilename(mimeType: string) {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const ext = mimeType.includes("mp4") ? "mp4" : "webm";
  return `蛛网幻境-${stamp}.${ext}`;
}

class CanvasRecorderController {
  private recorder: MediaRecorder | null = null;
  private videoStream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private timerId: number | null = null;
  private noticeTimerId: number | null = null;
  private startedAt = 0;
  private listeners = new Set<() => void>();

  private snapshot: RecorderSnapshot = {
    recording: false,
    elapsedSec: 0,
    notice: null,
    supported: typeof window !== "undefined" && typeof MediaRecorder !== "undefined"
  };

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  getSnapshot = () => this.snapshot;

  private update(patch: Partial<RecorderSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((cb) => cb());
  }

  private showNotice(text: string, durationMs = 3200) {
    if (this.noticeTimerId !== null) {
      window.clearTimeout(this.noticeTimerId);
    }
    this.update({ notice: text });
    this.noticeTimerId = window.setTimeout(() => {
      this.noticeTimerId = null;
      this.update({ notice: null });
    }, durationMs);
  }

  private clearTimer() {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  start() {
    if (this.recorder && this.recorder.state !== "inactive") return;

    const canvas = document.querySelector(".stage-wrap canvas") as (HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }) | null;
    if (!canvas || typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      this.update({ supported: false });
      this.showNotice("当前浏览器暂不支持画布录屏，请使用新版 Chrome / Edge");
      return;
    }

    let videoStream: MediaStream;
    try {
      videoStream = canvas.captureStream(60);
    } catch {
      this.showNotice("无法读取 3D 画布视频流，请刷新重试");
      return;
    }

    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (!sound.muted) {
      const audioStream = sound.getRecordStream();
      if (audioStream) {
        tracks.push(...audioStream.getAudioTracks());
      }
    }
    const combinedStream = new MediaStream(tracks);

    const mimeType = MIME_CANDIDATES.find((t) => {
      try {
        return MediaRecorder.isTypeSupported(t);
      } catch {
        return false;
      }
    });

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 12_000_000
      });
    } catch {
      videoStream.getTracks().forEach((tr) => tr.stop());
      this.showNotice("视频编码器启动失败，请检查浏览器版本");
      return;
    }

    this.chunks = [];
    this.videoStream = videoStream;
    this.recorder = recorder;
    this.startedAt = performance.now();

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      this.clearTimer();
      // 仅停止画布视频轨，保留全局 Web Audio 录制总线以供后续再次录制
      this.videoStream?.getTracks().forEach((tr) => tr.stop());
      this.videoStream = null;
      this.recorder = null;
      this.update({ recording: false, elapsedSec: 0 });
      this.showNotice("录屏过程发生异常，请重试");
    };

    recorder.onstop = () => {
      this.clearTimer();
      const elapsed = Math.max(1, Math.round((performance.now() - this.startedAt) / 1000));
      const actualMime = recorder.mimeType || mimeType || "video/webm";
      const blob = new Blob(this.chunks, { type: actualMime });
      this.chunks = [];

      // 只关闭本次视频轨道，绝不关闭 sound.getRecordStream() 的复用音轨
      this.videoStream?.getTracks().forEach((tr) => tr.stop());
      this.videoStream = null;
      this.recorder = null;
      this.update({ recording: false, elapsedSec: 0 });

      if (blob.size <= 0) {
        this.showNotice("录制内容为空，未能保存视频");
        return;
      }

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = buildFilename(actualMime);
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => window.URL.revokeObjectURL(url), 4000);
      this.showNotice(`已保存高清视频（${formatDuration(elapsed)}）`);
    };

    try {
      recorder.start(250);
    } catch {
      videoStream.getTracks().forEach((tr) => tr.stop());
      this.videoStream = null;
      this.recorder = null;
      this.showNotice("无法启动录屏，请尝试切换画质后重试");
      return;
    }

    this.update({ recording: true, elapsedSec: 0, notice: null });
    this.timerId = window.setInterval(() => {
      const sec = Math.floor((performance.now() - this.startedAt) / 1000);
      if (sec !== this.snapshot.elapsedSec) {
        this.update({ elapsedSec: sec });
      }
    }, 250);
  }

  stop() {
    if (!this.recorder || this.recorder.state === "inactive") return;
    this.clearTimer();
    try {
      this.recorder.stop();
    } catch {
      this.videoStream?.getTracks().forEach((tr) => tr.stop());
      this.videoStream = null;
      this.recorder = null;
      this.update({ recording: false, elapsedSec: 0 });
    }
  }

  toggle() {
    if (this.snapshot.recording) this.stop();
    else this.start();
  }
}

export const canvasRecorder = new CanvasRecorderController();

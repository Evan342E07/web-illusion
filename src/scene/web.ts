import type { Look } from "./versions";

// 圆网蛛网拓扑生成与 PBD（基于位置的动力学）张力、断裂、冲量、储粮节点查找与修补解算

export const enum Kind {
  Frame,
  Spoke,
  Spiral,
  Hub
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ANCHORS: [number, number, number][] = [
  [104, 1.42, 0.02],
  [36, 1.5, -0.04],
  [-38, 1.38, 0.05],
  [-104, 1.3, -0.02],
  [-166, 1.46, 0.03],
  [158, 1.4, -0.05]
];

export const anchorPoint = (i: number): [number, number, number] => {
  const [deg, r, z] = ANCHORS[i];
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r, z];
};

export class Web {
  count = 0;
  position: Float32Array;
  previous: Float32Array;
  restPosition: Float32Array;
  inverseMass: Float32Array;
  load: Float32Array;
  pinned: Uint8Array;
  segments: {
    a: number;
    b: number;
    rest: number;
    kind: Kind;
    alive: boolean;
    fresh: number;
  }[] = [];
  around: number[][] = [];
  hub = 0;
  radius = 1;
  spiral: number[] = [];
  grabbed = -1;
  target = new Float32Array(3);
  wind = 0;
  time = 0;
  snapped: { x: number; y: number; z: number; kind: Kind }[] = [];
  shaken: Float32Array;
  calm: Float32Array;

  constructor(look: Look, seed: number, fine: number) {
    const random = mulberry32(seed);
    const points: number[] = [];
    const pins: number[] = [];
    const add = (x: number, y: number, z: number, pin = false) => {
      points.push(x, y, z);
      pins.push(pin ? 1 : 0);
      return points.length / 3 - 1;
    };
    const link = (a: number, b: number, kind: Kind, slack = 1) => {
      const dx = points[b * 3] - points[a * 3];
      const dy = points[b * 3 + 1] - points[a * 3 + 1];
      const dz = points[b * 3 + 2] - points[a * 3 + 2];
      const taut = kind === Kind.Spiral ? 0.992 : kind === Kind.Hub ? 0.99 : 0.982;
      this.segments.push({
        a,
        b,
        rest: Math.hypot(dx, dy, dz) * taut * slack,
        kind,
        alive: true,
        fresh: 0
      });
    };

    const hubY = look.hubLift * 0.5;
    const hubX = (random() - 0.5) * 0.08;
    this.hub = add(hubX, hubY, 0);

    const corners = ANCHORS.map((_, i) => {
      const [x, y, z] = anchorPoint(i);
      return {
        x,
        y,
        z,
        angle: Math.atan2(y - hubY, x - hubX),
        node: add(x, y, z, true)
      };
    }).sort((p, q) => p.angle - q.angle);

    const reach = (angle: number) => {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      for (let i = 0; i < corners.length; i++) {
        const p = corners[i];
        const q = corners[(i + 1) % corners.length];
        const ex = q.x - p.x;
        const ey = q.y - p.y;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((p.x - hubX) * ey - (p.y - hubY) * ex) / den;
        const u = ((p.x - hubX) * dy - (p.y - hubY) * dx) / den;
        if (t > 0 && u >= 0 && u <= 1) return { t, edge: i, u };
      }
      return { t: 1, edge: 0, u: 0 };
    };

    const spokes = Math.max(12, Math.round(look.spokes * fine));
    const turns = Math.max(10, Math.round(look.turns * fine));
    const angles = Array.from({ length: spokes }, (_, i) => ((i + (random() - 0.5) * 0.35) / spokes) * Math.PI * 2 - Math.PI);
    const ends = angles.map(reach);
    this.radius = ends.reduce((sum, end) => sum + end.t, 0) / spokes;

    const along: { r: number; node: number }[][] = angles.map(() => []);
    const hubRings = [0.028, 0.05, 0.072, 0.094];
    const free = 0.15;
    const outer = this.radius * 0.9;
    const spacing = (outer - free) / turns;
    const rings: number[][] = hubRings.map(() => []);
    const crossings: number[][] = [];
    angles.forEach((angle, i) => {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const at = (r: number) => add(hubX + dx * r, hubY + dy * r, (random() - 0.5) * 0.004);
      hubRings.forEach((r, k) => {
        const node = at(r);
        rings[k][i] = node;
        along[i].push({ r, node });
      });
      const below = Math.max(0, -dy);
      const step = spacing * (1 + (look.lopsided - 1) * below) * (1 / (1 + (look.lopsided - 1) * 0.35));
      for (let j = 0; ; j++) {
        const r = free + (j + i / spokes) * step;
        if (r > ends[i].t * 0.94) break;
        const node = at(r);
        along[i].push({ r, node });
        (crossings[j] ??= [])[i] = node;
      }
    });

    const onEdge: { u: number; node: number }[][] = corners.map(() => []);
    ends.forEach((end, i) => {
      const p = corners[end.edge];
      const q = corners[(end.edge + 1) % corners.length];
      const node = add(p.x + (q.x - p.x) * end.u, p.y + (q.y - p.y) * end.u, p.z + (q.z - p.z) * end.u);
      along[i].push({ r: end.t, node });
      onEdge[end.edge].push({ u: end.u, node });
    });

    this.count = points.length / 3;
    corners.forEach((p, i) => {
      const chain = [p.node, ...onEdge[i].sort((a, b) => a.u - b.u).map((e) => e.node), corners[(i + 1) % corners.length].node];
      for (let k = 1; k < chain.length; k++) link(chain[k - 1], chain[k], Kind.Frame);
    });
    along.forEach((chain) => {
      let last = this.hub;
      for (const { node } of chain) {
        link(last, node, Kind.Spoke);
        last = node;
      }
    });
    rings.forEach((ring) => ring.forEach((node, i) => link(node, ring[(i + 1) % spokes], Kind.Hub, 1.01)));
    crossings.forEach((ring, j) =>
      ring.forEach((node, i) => {
        if (node === undefined) return;
        const next = i + 1 < spokes ? ring[i + 1] : crossings[j + 1]?.[0];
        if (next === undefined) return;
        this.spiral.push(this.segments.length);
        link(node, next, Kind.Spiral, 1 + random() * 0.01);
      })
    );

    // 固定随机抽取 10 条螺旋丝作为初始破损，保持开局整洁且能快速修满
    const spiralOrder = this.spiral.slice();
    const targetBroken = Math.min(10, spiralOrder.length);
    for (let k = 0; k < targetBroken; k++) {
      const j = k + Math.floor(random() * (spiralOrder.length - k));
      const tmp = spiralOrder[k];
      spiralOrder[k] = spiralOrder[j];
      spiralOrder[j] = tmp;
      this.segments[spiralOrder[k]].alive = false;
    }

    this.position = new Float32Array(points);
    this.previous = new Float32Array(points);
    this.restPosition = new Float32Array(points);
    this.inverseMass = new Float32Array(this.count).fill(1);
    this.load = new Float32Array(this.count);
    this.pinned = new Uint8Array(pins);
    this.shaken = new Float32Array(this.count);
    this.calm = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) if (this.pinned[i]) this.inverseMass[i] = 0;
    this.around = Array.from({ length: this.count }, () => []);
    this.segments.forEach((s, i) => {
      this.around[s.a].push(i);
      this.around[s.b].push(i);
    });
  }

  private unsettled = 120;
  settled = false;

  settle(budget = Infinity) {
    if (this.settled) return true;
    const until = performance.now() + budget;
    while (this.unsettled > 0) {
      this.step(1 / 60, 8);
      this.unsettled -= 1;
      if (performance.now() >= until) break;
    }
    if (this.unsettled > 0) return false;
    this.previous.set(this.position);
    this.restPosition.set(this.position);
    this.shaken.fill(0);
    this.calm.fill(0);
    this.time = 0;
    this.settled = true;
    return true;
  }

  weigh() {
    for (let i = 0; i < this.count; i++) this.inverseMass[i] = this.pinned[i] ? 0 : 1 / (1 + this.load[i] * 2.4e5);
  }

  applyImpulse(node: number, ix: number, iy: number, iz: number) {
    if (node < 0 || node >= this.count || this.inverseMass[node] === 0 || node === this.grabbed) return;
    const a = node * 3;
    const scale = this.inverseMass[node];
    this.previous[a] -= ix * scale;
    this.previous[a + 1] -= iy * scale;
    this.previous[a + 2] -= iz * scale;
  }

  private hasAliveSegment(nodeIdx: number) {
    if (nodeIdx < 0 || nodeIdx >= this.count) return false;
    for (const s of this.around[nodeIdx]) {
      if (this.segments[s]?.alive) return true;
    }
    return false;
  }

  // 从所有固定锚点出发做 BFS，返回真正挂接于主框架上的连通节点集合
  getMainConnectedSet() {
    const visited = new Uint8Array(this.count);
    const queue: number[] = [];
    for (let i = 0; i < this.count; i++) {
      if (this.pinned[i]) {
        visited[i] = 1;
        queue.push(i);
      }
    }
    for (let h = 0; h < queue.length; h++) {
      const n = queue[h];
      for (const s of this.around[n]) {
        const seg = this.segments[s];
        if (!seg.alive) continue;
        const m = seg.a === n ? seg.b : seg.a;
        if (visited[m]) continue;
        visited[m] = 1;
        queue.push(m);
      }
    }
    return { visited, queue };
  }

  // 判断某节点是否仍在主网连通域内且至少连接 1 条存活丝线
  isNodeOnWeb(nodeIdx: number, mainSet?: Uint8Array) {
    if (nodeIdx < 0 || nodeIdx >= this.count) return false;
    if (!this.hasAliveSegment(nodeIdx)) return false;
    const visited = mainSet ?? this.getMainConnectedSet().visited;
    return visited[nodeIdx] === 1;
  }

  // 判断节点是否可作为修网起点/驻留点（主网连通活点，或 6 个外框树枝固定锚点）
  isRepairAnchorReady(nodeIdx: number, mainSet?: Uint8Array) {
    if (nodeIdx < 0 || nodeIdx >= this.count) return false;
    const visited = mainSet ?? this.getMainConnectedSet().visited;
    return visited[nodeIdx] === 1;
  }

  // 在主网连通非固定节点中查找离指定坐标最近的安全节点（全网 0 丝时退回最近树枝锚点）
  findNearestWebNode(x: number, y: number, z: number, avoid = -1) {
    const { visited } = this.getMainConnectedSet();
    const p = this.position;
    const search = (exclude: number) => {
      let best = -1;
      let bestD2 = Infinity;
      for (let i = 0; i < this.count; i++) {
        if (i === exclude || this.pinned[i] || !visited[i] || !this.hasAliveSegment(i)) continue;
        const d2 = (p[i * 3] - x) ** 2 + (p[i * 3 + 1] - y) ** 2 + (p[i * 3 + 2] - z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = i;
        }
      }
      return best;
    };
    const res = search(avoid);
    if (res >= 0) return res;
    const nonPinnedAny = search(-1);
    if (nonPinnedAny >= 0) return nonPinnedAny;

    // 兜底：当全网已被彻底撕光无任何非固定活点时，选择离当前位置最近的树枝固定锚点起手重建
    let bestPin = -1;
    let bestPinD2 = Infinity;
    for (let i = 0; i < this.count; i++) {
      if (!this.pinned[i]) continue;
      const d2 = (p[i * 3] - x) ** 2 + (p[i * 3 + 1] - y) ** 2 + (p[i * 3 + 2] - z) ** 2;
      if (d2 < bestPinD2) {
        bestPinD2 = d2;
        bestPin = i;
      }
    }
    return bestPin;
  }

  // 计算主网连通非固定节点的稳定均值中心（用于相机安全回正而不随掉落断丝偏移）
  getStableWebCenter(out: { set: (x: number, y: number, z: number) => void }) {
    const { visited } = this.getMainConnectedSet();
    const p = this.position;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let cnt = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.pinned[i] || !visited[i] || !this.hasAliveSegment(i)) continue;
      sx += p[i * 3];
      sy += p[i * 3 + 1];
      sz += p[i * 3 + 2];
      cnt++;
    }
    if (cnt === 0) {
      out.set(0, 0.1, 0);
    } else {
      out.set(Math.max(-0.5, Math.min(0.5, sx / cnt)), Math.max(-0.4, Math.min(0.5, sy / cnt)), Math.max(-0.2, Math.min(0.2, sz / cnt)));
    }
    return out;
  }

  findReachableSpiralNode(random: () => number = Math.random) {
    const { visited, queue } = this.getMainConnectedSet();
    const p = this.position;
    const hx = p[this.hub * 3];
    const hy = p[this.hub * 3 + 1];
    const minR = this.radius * 0.25;
    const maxR = this.radius * 0.84;
    const candidates: number[] = [];

    for (const segIdx of this.spiral) {
      const seg = this.segments[segIdx];
      if (!seg.alive) continue;
      for (const n of [seg.a, seg.b]) {
        if (!visited[n] || this.pinned[n] || n === this.hub) continue;
        const d = Math.hypot(p[n * 3] - hx, p[n * 3 + 1] - hy);
        if (d >= minR && d <= maxR) candidates.push(n);
      }
    }

    if (candidates.length > 0) {
      return candidates[Math.floor(random() * candidates.length)];
    }

    const fallback = queue.filter((n) => n !== this.hub && !this.pinned[n] && this.hasAliveSegment(n));
    if (fallback.length === 0) return -1;
    return fallback[Math.floor(random() * fallback.length)];
  }

  // 在上一个挂茧旁边（0.08~0.24m 主网螺旋丝节点）寻找新茧放置点
  findAdjacentStorageNode(existingNode: number) {
    const { visited } = this.getMainConnectedSet();
    if (!this.isNodeOnWeb(existingNode, visited)) {
      return this.findCenterStorageNode();
    }
    const p = this.position;
    const ex = p[existingNode * 3];
    const ey = p[existingNode * 3 + 1];
    let best = -1;
    let bestScore = Infinity;

    for (const segIdx of this.spiral) {
      const seg = this.segments[segIdx];
      if (!seg.alive) continue;
      for (const n of [seg.a, seg.b]) {
        if (!visited[n] || this.pinned[n] || n === this.hub || n === existingNode) continue;
        const nx = p[n * 3];
        const ny = p[n * 3 + 1];
        const d = Math.hypot(nx - ex, ny - ey);
        if (d >= 0.08 && d <= 0.24) {
          const score = Math.abs(d - 0.13) * 2.0 + Math.abs(ny - ey) * 0.6;
          if (score < bestScore) {
            bestScore = score;
            best = n;
          }
        }
      }
    }
    if (best >= 0) return best;

    // 若边缘位置无近邻，退一步选主网内距旧茧最近且 >= 0.06 的螺旋节点
    let fallback = -1;
    let fallbackD = Infinity;
    for (const segIdx of this.spiral) {
      const seg = this.segments[segIdx];
      if (!seg.alive) continue;
      for (const n of [seg.a, seg.b]) {
        if (!visited[n] || this.pinned[n] || n === this.hub || n === existingNode) continue;
        const d = Math.hypot(p[n * 3] - ex, p[n * 3 + 1] - ey);
        if (d >= 0.06 && d < fallbackD) {
          fallbackD = d;
          fallback = n;
        }
      }
    }
    return fallback >= 0 ? fallback : this.findCenterStorageNode();
  }

  // 在网心正下方第 1~2 圈螺旋丝挑选初始中心储粮挂载点
  findCenterStorageNode() {
    const { visited } = this.getMainConnectedSet();
    const p = this.position;
    const hx = p[this.hub * 3];
    const hy = p[this.hub * 3 + 1];
    const targetY = hy - this.radius * 0.14;
    let best = -1;
    let bestScore = Infinity;

    for (const segIdx of this.spiral) {
      const seg = this.segments[segIdx];
      if (!seg.alive) continue;
      for (const n of [seg.a, seg.b]) {
        if (!visited[n] || this.pinned[n] || n === this.hub) continue;
        const nx = p[n * 3];
        const ny = p[n * 3 + 1];
        const distHub = Math.hypot(nx - hx, ny - hy);
        if (distHub < this.radius * 0.08 || distHub > this.radius * 0.25) continue;
        const score = Math.abs(nx - hx) * 1.8 + Math.abs(ny - targetY) + (ny > hy ? 0.4 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = n;
        }
      }
    }

    if (best >= 0) return best;
    return this.findStorageNode(new Set<number>());
  }

  // 在网心附近挑选一个尚未被占用的储粮挂载点
  findStorageNode(occupied: Set<number>, random: () => number = Math.random) {
    const { visited } = this.getMainConnectedSet();
    const p = this.position;
    const hx = p[this.hub * 3];
    const hy = p[this.hub * 3 + 1];
    const minR = this.radius * 0.17;
    const maxR = this.radius * 0.48;
    const candidates: number[] = [];

    for (const segIdx of this.spiral) {
      const seg = this.segments[segIdx];
      if (!seg.alive) continue;
      for (const n of [seg.a, seg.b]) {
        if (!visited[n] || this.pinned[n] || n === this.hub || occupied.has(n)) continue;
        const d = Math.hypot(p[n * 3] - hx, p[n * 3 + 1] - hy);
        if (d >= minR && d <= maxR) candidates.push(n);
      }
    }

    if (candidates.length > 0) {
      return candidates[Math.floor(random() * candidates.length)];
    }
    return -1;
  }

  // 采样 (x, y) 处动态变形网面的高度与局部平均法线（对齐 +Z 前侧）
  sampleSurface(
    x: number,
    y: number,
    outPos: { set: (x: number, y: number, z: number) => void },
    outNormal: { set: (x: number, y: number, z: number) => void },
    hintNode = -1
  ) {
    const { visited } = this.getMainConnectedSet();
    const p = this.position;

    let center = -1;
    let bestD2 = Infinity;
    if (hintNode >= 0 && hintNode < this.count && visited[hintNode] && this.hasAliveSegment(hintNode)) {
      center = hintNode;
      bestD2 = (p[hintNode * 3] - x) ** 2 + (p[hintNode * 3 + 1] - y) ** 2;
      for (const s of this.around[hintNode]) {
        const seg = this.segments[s];
        if (!seg.alive) continue;
        const nb = seg.a === hintNode ? seg.b : seg.a;
        if (!visited[nb] || !this.hasAliveSegment(nb)) continue;
        const d2 = (p[nb * 3] - x) ** 2 + (p[nb * 3 + 1] - y) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          center = nb;
        }
      }
    }
    if (center < 0 || bestD2 > 0.09) {
      for (let i = 0; i < this.count; i++) {
        if (!visited[i] || !this.hasAliveSegment(i)) continue;
        const d2 = (p[i * 3] - x) ** 2 + (p[i * 3 + 1] - y) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          center = i;
        }
      }
    }

    if (center < 0) {
      outPos.set(x, y, 0);
      outNormal.set(0, 0, 1);
      return;
    }

    const cx = p[center * 3];
    const cy = p[center * 3 + 1];
    const cz = p[center * 3 + 2];

    // 收集 1-ring（不足时补全 2-ring）存活邻居并按绕中心极角排序计算稳定三角扇法线
    const ring = new Set<number>();
    for (const s of this.around[center]) {
      const seg = this.segments[s];
      if (!seg.alive) continue;
      const nb = seg.a === center ? seg.b : seg.a;
      if (nb !== center) ring.add(nb);
    }
    if (ring.size < 2) {
      for (const first of Array.from(ring)) {
        for (const s of this.around[first]) {
          const seg = this.segments[s];
          if (!seg.alive) continue;
          const nb = seg.a === first ? seg.b : seg.a;
          if (nb !== center) ring.add(nb);
        }
      }
    }

    let nx = 0;
    let ny = 0;
    let nz = 0;

    if (ring.size >= 2) {
      const sorted = Array.from(ring)
        .map((n) => ({
          dx: p[n * 3] - cx,
          dy: p[n * 3 + 1] - cy,
          dz: p[n * 3 + 2] - cz,
          ang: Math.atan2(p[n * 3 + 1] - cy, p[n * 3] - cx)
        }))
        .sort((a, b) => a.ang - b.ang);

      for (let i = 0; i < sorted.length; i++) {
        const u = sorted[i];
        const v = sorted[(i + 1) % sorted.length];
        let sx = u.dy * v.dz - u.dz * v.dy;
        let sy = u.dz * v.dx - u.dx * v.dz;
        let sz = u.dx * v.dy - u.dy * v.dx;
        if (sz < 0) {
          sx = -sx;
          sy = -sy;
          sz = -sz;
        }
        nx += sx;
        ny += sy;
        nz += sz;
      }
    }

    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) {
      nx = 0;
      ny = 0;
      nz = 1;
    } else {
      nx /= len;
      ny /= len;
      nz /= len;
      if (nz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      if (nz < 0.42) {
        const horiz = Math.hypot(nx, ny);
        const keep = Math.sqrt(1 - 0.42 * 0.42) / Math.max(1e-6, horiz);
        nx *= keep;
        ny *= keep;
        nz = 0.42;
      }
    }

    const rawZ = cz - ((x - cx) * nx + (y - cy) * ny) / nz;
    const safeZ = Math.max(cz - 0.35, Math.min(cz + 0.35, rawZ));
    outPos.set(x, y, safeZ);
    outNormal.set(nx, ny, nz);
  }

  // 获取用于织网修补的端点真实位置（若已为待重建孤立节点则取基准网面位置 restPosition）
  getRepairEndpointPos(nodeIdx: number, out: { set: (x: number, y: number, z: number) => void }, mainSet?: Uint8Array) {
    if (nodeIdx < 0 || nodeIdx >= this.count) {
      out.set(0, 0, 0);
      return out;
    }
    const useLive = this.pinned[nodeIdx] === 1 || this.isNodeOnWeb(nodeIdx, mainSet);
    const src = useLive ? this.position : this.restPosition;
    const o = nodeIdx * 3;
    out.set(src[o], src[o + 1], src[o + 2]);
    return out;
  }

  getBrokenSegments() {
    const { visited } = this.getMainConnectedSet();
    const broken: number[] = [];
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (seg.alive) continue;
      // 仅当两端都为外框固定锚点时无需修补；允许修补仅一端为固定锚点的外围放射丝
      if (this.pinned[seg.a] && this.pinned[seg.b]) continue;
      const inA = visited[seg.a] === 1;
      const inB = visited[seg.b] === 1;
      if (inA || inB) {
        broken.push(i);
      }
    }
    return broken;
  }

  countBroken() {
    let n = 0;
    for (const seg of this.segments) {
      if (!seg.alive) n++;
    }
    return n;
  }

  repairSegment(segIndex: number) {
    const seg = this.segments[segIndex];
    if (!seg || seg.alive) return false;
    const { visited } = this.getMainConnectedSet();

    const resetNode = (idx: number) => {
      const o = idx * 3;
      this.position[o] = this.restPosition[o];
      this.position[o + 1] = this.restPosition[o + 1];
      this.position[o + 2] = this.restPosition[o + 2];
      this.previous[o] = this.restPosition[o];
      this.previous[o + 1] = this.restPosition[o + 1];
      this.previous[o + 2] = this.restPosition[o + 2];
      // 若直接连接着其它尚未入网的残片邻居，温和拉近防抖飞
      for (const s of this.around[idx]) {
        const nSeg = this.segments[s];
        if (!nSeg.alive) continue;
        const nb = nSeg.a === idx ? nSeg.b : nSeg.a;
        if (visited[nb] === 0 && !this.pinned[nb]) {
          const no = nb * 3;
          const dist = Math.hypot(
            this.position[no] - this.restPosition[no],
            this.position[no + 1] - this.restPosition[no + 1],
            this.position[no + 2] - this.restPosition[no + 2]
          );
          if (dist > 0.25) {
            this.position[no] += (this.restPosition[no] - this.position[no]) * 0.55;
            this.position[no + 1] += (this.restPosition[no + 1] - this.position[no + 1]) * 0.55;
            this.position[no + 2] += (this.restPosition[no + 2] - this.position[no + 2]) * 0.55;
            this.previous[no] = this.position[no];
            this.previous[no + 1] = this.position[no + 1];
            this.previous[no + 2] = this.position[no + 2];
          }
        }
      }
    };

    // 凡尚未接入主网连通域的非固定端点（含孤立点与游离小残片）统一先复位至基准网面 restPosition
    if (visited[seg.a] === 0 && !this.pinned[seg.a]) resetNode(seg.a);
    if (visited[seg.b] === 0 && !this.pinned[seg.b]) resetNode(seg.b);

    seg.alive = true;
    seg.fresh = 1;
    for (const n of [seg.a, seg.b]) {
      if (this.pinned[n] || n === this.grabbed) continue;
      const o = n * 3;
      this.previous[o] = this.position[o] - (this.position[o] - this.previous[o]) * 0.15;
      this.previous[o + 1] = this.position[o + 1] - (this.position[o + 1] - this.previous[o + 1]) * 0.15;
      this.previous[o + 2] = this.position[o + 2] - (this.position[o + 2] - this.previous[o + 2]) * 0.15;
    }
    return true;
  }

  breakSpiralNear(node: number) {
    if (node < 0 || node >= this.count) return false;
    const p = this.position;
    for (const segIdx of this.around[node]) {
      const seg = this.segments[segIdx];
      if (!seg.alive || seg.kind !== Kind.Spiral) continue;
      if (this.pinned[seg.a] || this.pinned[seg.b]) continue;
      seg.alive = false;
      const a = seg.a * 3;
      const b = seg.b * 3;
      this.snapped.push({
        x: (p[a] + p[b]) / 2,
        y: (p[a + 1] + p[b + 1]) / 2,
        z: (p[a + 2] + p[b + 2]) / 2,
        kind: seg.kind
      });
      return true;
    }
    return false;
  }

  step(delta: number, iterations: number) {
    if (!(delta > 0)) return;
    const substeps = 2;
    const dt = Math.min(delta, 1 / 30) / substeps;
    const p = this.position;
    const q = this.previous;

    for (let s = 0; s < substeps; s++) {
      this.time += dt;
      const t = this.time;
      for (let i = 0; i < this.count; i++) {
        if (this.inverseMass[i] === 0 || i === this.grabbed || !this.hasAliveSegment(i)) continue;
        const a = i * 3;
        const x = p[a];
        const y = p[a + 1];
        const z = p[a + 2];
        const keep = 0.993 - this.load[i] * 900;
        const vx = (x - q[a]) * keep;
        const vy = (y - q[a + 1]) * keep;
        const vz = (z - q[a + 2]) * keep;
        q[a] = x;
        q[a + 1] = y;
        q[a + 2] = z;
        const push = this.wind * (0.6 + 0.4 * Math.sin(t * 1.7 + x * 2.3 + y * 1.1) + 0.25 * Math.sin(t * 5.3 - y * 6 + x * 3));
        p[a] = x + vx + push * 0.15 * dt * dt;
        p[a + 1] = y + vy - 0.5 * dt * dt;
        p[a + 2] = z + vz + push * dt * dt;
      }
      if (this.grabbed >= 0) {
        const g = this.grabbed * 3;
        for (let k = 0; k < 3; k++) {
          q[g + k] = p[g + k];
          p[g + k] += (this.target[k] - p[g + k]) * 0.5;
        }
      }
      for (let n = 0; n < iterations; n++) {
        for (const seg of this.segments) {
          if (!seg.alive) continue;
          const wa = seg.a === this.grabbed ? 0 : this.inverseMass[seg.a];
          const wb = seg.b === this.grabbed ? 0 : this.inverseMass[seg.b];
          const sum = wa + wb;
          if (sum === 0) continue;
          const a = seg.a * 3;
          const b = seg.b * 3;
          const dx = p[b] - p[a];
          const dy = p[b + 1] - p[a + 1];
          const dz = p[b + 2] - p[a + 2];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d <= seg.rest || d === 0) continue;
          const k = ((d - seg.rest) / (d * sum)) * (seg.kind === Kind.Spiral ? 0.8 : 1);
          p[a] += dx * k * wa;
          p[a + 1] += dy * k * wa;
          p[a + 2] += dz * k * wa;
          p[b] -= dx * k * wb;
          p[b + 1] -= dy * k * wb;
          p[b + 2] -= dz * k * wb;
        }
      }
    }

    for (let i = 0; i < this.count; i++) {
      const a = i * 3;
      const speed = Math.hypot(p[a] - q[a], p[a + 1] - q[a + 1], p[a + 2] - q[a + 2]) / dt;
      this.calm[i] += (speed - this.calm[i]) * 0.04;
      this.shaken[i] = Math.max(this.shaken[i] * 0.9, speed - this.calm[i] * 1.5);
    }

    for (const seg of this.segments) {
      if (seg.fresh > 0) seg.fresh = Math.max(0, seg.fresh - delta * 0.45);
    }

    if (this.grabbed >= 0) {
      for (const seg of this.segments) {
        if (!seg.alive) continue;
        const a = seg.a * 3;
        const b = seg.b * 3;
        const d = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]);
        if (d > seg.rest * (seg.kind === Kind.Spiral ? 1.9 : seg.kind === Kind.Hub ? 1.7 : 1.45)) {
          seg.alive = false;
          this.snapped.push({
            x: (p[a] + p[b]) / 2,
            y: (p[a + 1] + p[b + 1]) / 2,
            z: (p[a + 2] + p[b + 2]) / 2,
            kind: seg.kind
          });
        }
      }
    }
  }

  pick(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, within: number) {
    const p = this.position;
    let best = -1;
    let bestScore = within;
    let bestT = 0;
    for (const seg of this.segments) {
      if (!seg.alive) continue;
      const a = seg.a * 3;
      const b = seg.b * 3;
      const ux = p[b] - p[a];
      const uy = p[b + 1] - p[a + 1];
      const uz = p[b + 2] - p[a + 2];
      const wx = p[a] - ox;
      const wy = p[a + 1] - oy;
      const wz = p[a + 2] - oz;
      const uu = ux * ux + uy * uy + uz * uz;
      const ud = ux * dx + uy * dy + uz * dz;
      const uw = ux * wx + uy * wy + uz * wz;
      const dw = dx * wx + dy * wy + dz * wz;
      const den = uu - ud * ud;
      const k = den > 1e-12 ? Math.max(0, Math.min(1, (ud * dw - uw) / den)) : 0;
      const qx = p[a] + ux * k - ox;
      const qy = p[a + 1] + uy * k - oy;
      const qz = p[a + 2] + uz * k - oz;
      const t = qx * dx + qy * dy + qz * dz;
      if (t <= 0) continue;
      const miss = Math.hypot(qx - dx * t, qy - dy * t, qz - dz * t) / t;
      if (miss < bestScore) {
        const end = k < 0.5 ? seg.a : seg.b;
        const other = k < 0.5 ? seg.b : seg.a;
        best = this.pinned[end] ? (this.pinned[other] ? -1 : other) : end;
        if (best < 0) continue;
        bestScore = miss;
        bestT = t;
      }
    }
    return best < 0 ? null : { node: best, distance: bestT };
  }

  path(from: number, to: number) {
    if (from < 0 || from >= this.count || to < 0 || to >= this.count) return [];
    const came = new Int32Array(this.count).fill(-1);
    came[from] = from;
    const queue = [from];
    for (let h = 0; h < queue.length; h++) {
      const n = queue[h];
      if (n === to) break;
      for (const s of this.around[n]) {
        const seg = this.segments[s];
        if (!seg.alive) continue;
        const m = seg.a === n ? seg.b : seg.a;
        // 允许以固定锚点作为起点或终点，但不在途中穿过其他固定锚点
        if (came[m] >= 0 || (this.pinned[m] && m !== to)) continue;
        came[m] = n;
        queue.push(m);
      }
    }
    if (came[to] < 0) return [];
    const route = [to];
    while (route[route.length - 1] !== from) route.push(came[route[route.length - 1]]);
    return route.reverse();
  }
}

// 双主题场景（亚马逊雨林 + 霓虹温室）与三大蜘蛛品种的视觉、物理及光影预设

export type Version = "amazon" | "neon";
export type SpiderSpecies = "jewel" | "tiger" | "peacock";
export type SpeciesChoice = "auto" | SpiderSpecies;
export type QualityTier = "low" | "medium" | "high";

export type Look = {
  label: string;
  swatch: string[];
  // 蛛网结构参数：放射丝数量、粘性螺旋圈数、网心上移比例、下方间距拉宽比例、初始破损比例
  spokes: number;
  turns: number;
  hubLift: number;
  lopsided: number;
  broken: number;
  // 蛛丝光学参数：主色、基准线宽、背光彩虹眩光、斜射光束干涉虹彩强度
  silk: string;
  width: number;
  glint: number;
  iridescence: number;
  // 随镜头移动的斜射局部光束方向与柔和半宽
  beamDir: [number, number];
  beamWidth: number;
  // 神经脉冲与场景点缀光颜色
  pulseColor: string;
  accent: string;
  // 露珠参数：每米基础密度与半径范围
  dew: number;
  dropSize: [number, number];
  // 天空穹顶与环境散景
  zenith: string;
  horizon: string;
  light: string;
  lightPower: number;
  toLight: [number, number, number];
  blots: string[];
  bokeh: string[];
  // 树枝与花叶色调
  bark: string;
  leaf: string;
  // 空气粒子类型、基准风速与阵风强度
  air: "pollen" | "neonrain";
  wind: number;
  gusts: number;
  // 场景默认联动蜘蛛品种
  spider: SpiderSpecies;
  exposure: number;
};

export const LOOKS: Record<Version, Look> = {
  amazon: {
    label: "亚马逊雨林",
    swatch: ["#2e7d32", "#ffe066"],
    spokes: 36,
    turns: 34,
    hubLift: 0.14,
    lopsided: 1.28,
    broken: 0.04,
    silk: "#f9f5ea",
    width: 0.00145,
    glint: 1.35,
    iridescence: 1.55,
    beamDir: [0.68, 0.73],
    beamWidth: 0.46,
    pulseColor: "#ffe066",
    accent: "#ff8c42",
    dew: 14,
    dropSize: [0.0036, 0.0175],
    zenith: "#2d755e",
    horizon: "#a4d486",
    light: "#fff1c2",
    lightPower: 2.35,
    toLight: [-0.28, 0.55, -1],
    blots: ["#1a5c28", "#327a30", "#5ca040", "#103a18"],
    bokeh: ["#fff5b8", "#c2f28a", "#ffe08a", "#e8ffdc"],
    bark: "#5a422d",
    leaf: "#2f7d2f",
    air: "pollen",
    wind: 0.18,
    gusts: 0.25,
    spider: "tiger",
    exposure: 0.96
  },
  neon: {
    label: "霓虹温室",
    swatch: ["#00e5ff", "#ff47c8"],
    spokes: 28,
    turns: 28,
    hubLift: 0.08,
    lopsided: 1.22,
    broken: 0.08,
    silk: "#e9f2ff",
    width: 0.0015,
    glint: 1.4,
    iridescence: 1.7,
    beamDir: [-0.66, 0.75],
    beamWidth: 0.5,
    pulseColor: "#ff52d9",
    accent: "#00e5ff",
    dew: 17,
    dropSize: [0.0038, 0.0188],
    zenith: "#0a0e22",
    horizon: "#2b2548",
    light: "#cde8ff",
    lightPower: 1.95,
    toLight: [0.18, 0.52, -1],
    blots: ["#0c252c", "#1c2c38", "#341c44", "#08131d"],
    bokeh: ["#00eaff", "#ff4dd2", "#ffbe55", "#94f2ff"],
    bark: "#242830",
    leaf: "#1f5a44",
    air: "neonrain",
    wind: 0.6,
    gusts: 0.85,
    spider: "peacock",
    exposure: 1.0
  }
};

export const KINDS = Object.keys(LOOKS) as Version[];

export const VERSIONS = KINDS.map((value) => ({
  value,
  label: LOOKS[value].label,
  swatch: LOOKS[value].swatch
}));

export const SPECIES_OPTIONS: { value: SpeciesChoice; label: string }[] = [
  { value: "auto", label: "跟随场景" },
  { value: "jewel", label: "宝石棘腹蛛" },
  { value: "tiger", label: "金虎斑蛛" },
  { value: "peacock", label: "孔雀彩翼蛛" }
];

/**
 * 设计概念：屏幕是一扇窗。
 * 窗外天空的通透度由 AQI 决定：干净时是清澈的暮蓝，污染加重时逐渐被赭黄的霾吞没。
 * 只有天空和大号 AQI 数字是表现性的，其余信息层保持安静克制。
 */

export const palette = {
  ink: '#0E1B2C',
  mist: '#DCE6EE',
  mistDim: '#A9BACA',
  rule: 'rgba(220, 230, 238, 0.12)',
  pm1: '#8ACFE0',
  pm25: '#F3E9D2',
  pm10: '#7E93AA',
  pressure: '#B7A6E8',
} as const;

/** 提示的语气色：沿用 AQI 色系，让“好 / 留意 / 警示”与空气质量的颜色含义一致。 */
export const TONE_COLOR = {
  good: '#5BC99A',
  info: '#8ACFE0',
  caution: '#E9C75A',
  warn: '#F0904A',
} as const;

export const fonts = {
  numeral: "'Fraunces Variable', Georgia, serif",
  text: "'HarmonyOS Sans SC', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif",
} as const;

type Rgb = readonly [number, number, number];

interface SkyStop {
  readonly aqi: number;
  readonly zenith: Rgb;
  readonly horizon: Rgb;
  /** 地平线附近的霾层颜色与浓度。 */
  readonly haze: Rgb;
  readonly hazeAlpha: number;
  /** 颗粒的颜色：干净空气中是冷白色的微尘，污染时变成暖褐色。 */
  readonly particle: Rgb;
}

const SKY: readonly SkyStop[] = [
  { aqi: 0, zenith: [9, 24, 46], horizon: [38, 88, 122], haze: [120, 180, 205], hazeAlpha: 0.1, particle: [210, 232, 245] },
  { aqi: 50, zenith: [12, 27, 48], horizon: [48, 92, 120], haze: [140, 180, 195], hazeAlpha: 0.14, particle: [215, 228, 236] },
  { aqi: 100, zenith: [22, 30, 44], horizon: [86, 98, 104], haze: [178, 170, 140], hazeAlpha: 0.22, particle: [226, 214, 188] },
  { aqi: 150, zenith: [30, 30, 36], horizon: [112, 96, 74], haze: [190, 150, 98], hazeAlpha: 0.32, particle: [222, 190, 140] },
  { aqi: 200, zenith: [34, 27, 28], horizon: [118, 84, 58], haze: [180, 126, 78], hazeAlpha: 0.42, particle: [210, 164, 114] },
  { aqi: 300, zenith: [32, 20, 24], horizon: [98, 58, 52], haze: [150, 90, 70], hazeAlpha: 0.52, particle: [190, 130, 104] },
  { aqi: 500, zenith: [24, 14, 18], horizon: [72, 36, 38], haze: [120, 62, 56], hazeAlpha: 0.6, particle: [170, 104, 92] },
];

export interface Sky {
  readonly zenith: string;
  readonly horizon: string;
  readonly haze: string;
  readonly particle: Rgb;
}

const mix = (a: Rgb, b: Rgb, k: number): Rgb =>
  [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

const rgb = ([r, g, b]: Rgb, alpha = 1) =>
  `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;

export type SkyPalette = Omit<SkyStop, 'aqi'>;

/** 在相邻两个天空色标之间连续插值，让 AQI 的每一点变化都能反映到天空上。颜色分量为 0–255。 */
export function skyPalette(aqi: number): SkyPalette {
  const clamped = Math.min(500, Math.max(0, aqi));
  const upperIndex = Math.max(1, SKY.findIndex((stop) => stop.aqi >= clamped));
  const a = SKY[upperIndex - 1];
  const b = SKY[upperIndex];
  const k = (clamped - a.aqi) / (b.aqi - a.aqi);

  return {
    zenith: mix(a.zenith, b.zenith, k),
    horizon: mix(a.horizon, b.horizon, k),
    haze: mix(a.haze, b.haze, k),
    hazeAlpha: a.hazeAlpha + (b.hazeAlpha - a.hazeAlpha) * k,
    particle: mix(a.particle, b.particle, k),
  };
}

/** 供 2D 画布使用的 CSS 颜色版本。 */
export function skyFor(aqi: number): Sky {
  const p = skyPalette(aqi);
  return {
    zenith: rgb(p.zenith),
    horizon: rgb(p.horizon),
    haze: rgb(p.haze, p.hazeAlpha),
    particle: p.particle,
  };
}

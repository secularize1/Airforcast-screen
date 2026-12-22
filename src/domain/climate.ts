/**
 * 温湿度的通用解读，室内外都适用：露点、体感温度、闷热程度、起雾结露的可能。
 * 天气预报里的“体感温度”“露点”就是这样由温度和湿度算出来的。
 */

import type { Reading } from './types';

/** 同时带有温度和湿度的读数。 */
export type ClimateReading = Reading & { readonly temperature: number; readonly humidity: number };

export const hasClimate = (r: Reading): r is ClimateReading => r.temperature !== null && r.humidity !== null;

/** 水汽压（hPa），Magnus 公式。 */
export function vaporPressure(temperature: number, humidity: number): number {
  return (humidity / 100) * 6.105 * Math.exp((17.27 * temperature) / (237.7 + temperature));
}

/** 露点（°C），Magnus 公式，-40–50 °C 范围内误差小于 0.4 °C。 */
export function dewPoint(temperature: number, humidity: number): number {
  const a = 17.62;
  const b = 243.12;
  const gamma = Math.log(Math.max(1, humidity) / 100) + (a * temperature) / (b + temperature);
  return (b * gamma) / (a - gamma);
}

/**
 * 体感温度（°C），采用 Steadman 的表观温度公式并取风速为 0：AT = T + 0.33e − 4。
 * 设备不测风，所以户外有风时实际体感会更低。
 */
export function apparentTemperature(temperature: number, humidity: number): number {
  return temperature + 0.33 * vaporPressure(temperature, humidity) - 4;
}

export interface Mugginess {
  readonly label: string;
  /** 0 干燥，1 干爽或舒适，2 略潮湿，3 闷，4 非常闷热。 */
  readonly level: 0 | 1 | 2 | 3 | 4;
}

/**
 * 按露点描述空气给人的干湿感。露点比相对湿度更能反映“闷不闷”：
 * 相对湿度会随气温一天内大幅起落，露点基本只随空气中的水汽量变化。
 */
export function mugginess(temperature: number, humidity: number): Mugginess {
  const td = dewPoint(temperature, humidity);
  if (humidity < 30) return { label: '干燥', level: 0 };
  if (td >= 24) return { label: '非常闷热', level: 4 };
  if (td >= 20) return { label: '闷湿', level: 3 };
  if (td >= 16) return { label: '略潮湿', level: 2 };
  // 天冷时露点不高，但湿度很大时人会觉得阴冷潮湿，不能说“干爽”
  if (humidity >= 80) return { label: temperature < 10 ? '湿冷' : '潮湿', level: 2 };
  if (td < 10) return { label: '干爽', level: 1 };
  return { label: '舒适', level: 1 };
}

/** 温度与露点只差 2.5 °C 以内、湿度在 90% 以上时，空气接近饱和，容易起雾、结露或结霜。 */
export function nearSaturation(temperature: number, humidity: number): boolean {
  return humidity >= 90 && temperature - dewPoint(temperature, humidity) <= 2.5;
}

export interface Range {
  readonly min: number;
  readonly max: number;
}

/** 当天（本地时间 0 点以后）已有记录中的最低、最高温度。 */
export function todayRange(readings: readonly Reading[], now: number): Range | null {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  let min = Infinity;
  let max = -Infinity;
  for (const r of readings) {
    if (r.time < start.getTime() || r.time > now || r.temperature === null) continue;
    min = Math.min(min, r.temperature);
    max = Math.max(max, r.temperature);
  }
  return Number.isFinite(min) ? { min, max } : null;
}

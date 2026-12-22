/**
 * 气压：单位归一、海平面订正、3 小时气压倾向，以及气压计式的天气倾向判断。
 *
 * 天气预报和家用气压计都看两件事：气压的高低（相对标准大气压 1013.25 hPa），
 * 以及最近 3 小时的变化（WMO 规定的“气压倾向”）。持续下降通常意味着低压系统或锋面靠近，
 * 天气转阴、起风或降水；持续上升意味着高压靠近，天气转晴。
 */

import { HOUR, type Reading } from './types';

export const STANDARD_PRESSURE = 1013.25;

/**
 * 把传感器读数统一成 hPa。BMP280、BME280 等常见芯片的库有的输出 Pa，有的输出 hPa，
 * 也有输出 kPa 的，按数值量级判断。无法识别时返回 null。
 */
export function toHectopascal(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  if (value >= 30_000 && value <= 110_000) return value / 100; // Pa
  if (value >= 300 && value <= 1_100) return value; // hPa / mbar
  if (value >= 30 && value <= 110) return value * 10; // kPa
  return null;
}

/**
 * 用测高公式把本站气压订正到海平面。海拔每升高约 8 米，气压下降约 1 hPa，
 * 不订正的话，同样的天气在不同海拔会显示完全不同的数值，也就无法和天气预报对照。
 */
export function seaLevelPressure(station: number, altitude: number, temperature: number | null): number {
  if (altitude === 0) return station;
  const t = temperature ?? 15;
  const lapse = 0.0065 * altitude;
  return station * (1 - lapse / (t + lapse + 273.15)) ** -5.257;
}

export type PressureLevel = 'veryHigh' | 'high' | 'normal' | 'low' | 'veryLow';

export const PRESSURE_LEVEL_LABEL: Record<PressureLevel, string> = {
  veryHigh: '很高',
  high: '偏高',
  normal: '正常',
  low: '偏低',
  veryLow: '很低',
};

/** 海平面气压所处的区间。 */
export function pressureLevel(seaLevel: number): PressureLevel {
  if (seaLevel >= 1030) return 'veryHigh';
  if (seaLevel >= 1020) return 'high';
  if (seaLevel >= 1006) return 'normal';
  if (seaLevel >= 996) return 'low';
  return 'veryLow';
}

export type Trend = 'rising' | 'falling' | 'steady';

export interface Tendency {
  /** 折算到 3 小时的变化量（hPa），正为上升。 */
  readonly per3h: number;
  /** 实际用来计算的时长（小时）。数据不足 3 小时时会小于 3。 */
  readonly hours: number;
  readonly trend: Trend;
  /** 0 稳定，1 缓慢，2 明显，3 快速，4 急剧。 */
  readonly strength: 0 | 1 | 2 | 3 | 4;
  readonly label: string;
}

export interface PressurePoint {
  readonly time: number;
  readonly value: number;
}

const TENDENCY_SPAN = 3 * HOUR;
const MIN_SPAN = HOUR;
/** 端点取前后若干个点平均，削弱传感器 ±0.1 hPa 级别的抖动。 */
const SMOOTH = 3;

/**
 * 3 小时气压倾向。分级参考英国气象局的气压倾向描述：
 * 0.1–1.5 hPa 缓慢，1.6–3.5 明显，3.6–6.0 快速，6.0 以上急剧。
 * 低成本传感器有约 ±0.1–0.2 hPa 的噪声，因此把“稳定”的门槛放宽到 0.5 hPa。
 */
export function pressureTendency(series: readonly PressurePoint[]): Tendency | null {
  if (series.length < 2) return null;
  const last = series[series.length - 1];
  const target = last.time - TENDENCY_SPAN;

  let start = 0;
  while (start < series.length - 1 && series[start + 1].time <= target) start++;
  const span = last.time - series[start].time;
  if (span < MIN_SPAN) return null;

  // 两端各取几个点求平均，时间也取平均，斜率才不会被平滑窗口带偏
  const mean = (from: number, to: number) => {
    const slice = series.slice(Math.max(0, from), Math.min(series.length, to));
    return {
      time: slice.reduce((sum, p) => sum + p.time, 0) / slice.length,
      value: slice.reduce((sum, p) => sum + p.value, 0) / slice.length,
    };
  };
  const head = mean(start, start + SMOOTH);
  const tail = mean(series.length - SMOOTH, series.length);
  const per3h = ((tail.value - head.value) * TENDENCY_SPAN) / (tail.time - head.time);
  return describeTendency(per3h, span / HOUR);
}

export function describeTendency(per3h: number, hours = 3): Tendency {
  const size = Math.abs(per3h);
  const strength = size < 0.5 ? 0 : size < 1.6 ? 1 : size < 3.6 ? 2 : size < 6 ? 3 : 4;
  const trend: Trend = strength === 0 ? 'steady' : per3h > 0 ? 'rising' : 'falling';
  const words = trend === 'rising'
    ? ['', '缓慢上升', '上升', '快速上升', '急剧上升']
    : ['', '缓慢下降', '下降', '快速下降', '急剧下降'];
  return { per3h, hours, trend, strength, label: strength === 0 ? '基本稳定' : words[strength] };
}

export type Tone = 'good' | 'info' | 'caution' | 'warn';

export interface Outlook {
  /** 一句话结论，适合放在标题旁。 */
  readonly headline: string;
  readonly detail: string;
  readonly tone: Tone;
}

/**
 * 气压计式的天气倾向：先看 3 小时变化，再看气压高低。
 * 这是对已测量数据的经验解读，不是数值天气预报，局地天气还受地形、季节影响。
 */
export function barometerOutlook(level: PressureLevel | null, tendency: Tendency | null): Outlook | null {
  const lowish = level === 'low' || level === 'veryLow';
  const highish = level === 'high' || level === 'veryHigh';

  if (tendency && tendency.trend === 'falling') {
    if (tendency.strength >= 3) {
      return { headline: '天气可能迅速转差', detail: '气压快速下降，常预示大风或降水将至', tone: 'warn' };
    }
    if (tendency.strength === 2) {
      return lowish
        ? { headline: '阴雨可能来临', detail: '气压持续走低，降水的可能性在增加', tone: 'caution' }
        : { headline: '天气可能转阴', detail: '气压在下降，云量可能增多', tone: 'caution' };
    }
    return { headline: '或将逐渐转差', detail: '气压缓慢下降，天气变化较慢', tone: 'info' };
  }

  if (tendency && tendency.trend === 'rising') {
    if (tendency.strength >= 3) {
      return { headline: '天气转好，风可能较大', detail: '气压快速回升，云雨减少，但常伴随较强的风', tone: 'info' };
    }
    if (tendency.strength === 2) {
      return { headline: '天气趋于好转', detail: '气压上升，云量减少、转晴的可能性大', tone: 'good' };
    }
    return { headline: '天气趋于稳定', detail: '气压缓慢回升', tone: 'good' };
  }

  if (level === null) {
    return tendency ? { headline: '气压平稳', detail: '近 3 小时气压没有明显变化', tone: 'good' } : null;
  }
  if (highish) return { headline: '晴好稳定', detail: '受高压控制，天气稳定少雨', tone: 'good' };
  if (lowish) return { headline: '阴沉多变', detail: '处于低压区，多云或有降水，天气不太稳定', tone: 'info' };
  return { headline: '维持现状', detail: '气压正常且平稳，天气短时间内变化不大', tone: 'good' };
}

export interface PressureAnalysis {
  /** 本站实测气压（hPa）。 */
  readonly station: number;
  /** 订正到海平面的气压；没有配置海拔时等于本站气压。 */
  readonly seaLevel: number;
  /** 是否做了海拔订正。 */
  readonly corrected: boolean;
  /** 海平面气压的高低；没有配置海拔且本站气压明显不在海平面量级时为 null，避免误判。 */
  readonly level: PressureLevel | null;
  readonly tendency: Tendency | null;
  readonly outlook: Outlook | null;
  /** 用于画图的历史序列（海平面气压）。 */
  readonly history: readonly PressurePoint[];
}

export const PRESSURE_HISTORY_SPAN = 48 * HOUR;

/**
 * 综合分析：recent 是近 6 小时的细粒度数据，week 是逐时数据，
 * 两者拼接成近 48 小时的气压曲线；倾向只用细粒度数据计算。
 */
export function analyzePressure(
  recent: readonly Reading[],
  week: readonly Reading[],
  altitude: number | null,
): PressureAnalysis | null {
  const toPoint = (r: Reading): PressurePoint | null =>
    r.pressure === null
      ? null
      : { time: r.time, value: altitude ? seaLevelPressure(r.pressure, altitude, r.temperature) : r.pressure };

  const fine = recent.map(toPoint).filter((p): p is PressurePoint => p !== null);
  const latest = [...recent].reverse().find((r) => r.pressure !== null);
  if (!latest || fine.length === 0) return null;

  const fineStart = fine[0].time;
  const since = latest.time - PRESSURE_HISTORY_SPAN;
  const coarse = week
    .filter((r) => r.time >= since && r.time < fineStart)
    .map(toPoint)
    .filter((p): p is PressurePoint => p !== null);

  const station = latest.pressure!;
  const seaLevel = fine[fine.length - 1].value;
  const corrected = Boolean(altitude);
  // 未订正时，只有本站气压本身就在海平面量级（低海拔站点）才评价高低
  const level = corrected || (station > 980 && station < 1050) ? pressureLevel(seaLevel) : null;
  const tendency = pressureTendency(fine);

  return {
    station,
    seaLevel,
    corrected,
    level,
    tendency,
    outlook: barometerOutlook(level, tendency),
    history: [...coarse, ...fine],
  };
}

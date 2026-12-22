/**
 * 空气质量指数（AQI），与设备写入 InfluxDB 的 aqi 字段保持同一口径：
 * 美国 EPA AQI，只由 PM2.5 计算，断点采用 2012 年版（12.0 / 35.4 / 55.4 …）。
 *
 * 界面优先直接显示数据库里的 aqi 字段；该字段缺失时才用这里的公式按 PM2.5 补算，
 * 两者用同一套断点，所以结果一致。PM10 分指数只作参考，不参与 AQI。
 */

type Segment = readonly [cLow: number, cHigh: number, iLow: number, iHigh: number];

const PM25_SEGMENTS: readonly Segment[] = [
  [0, 12.0, 0, 50],
  [12.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 150.4, 151, 200],
  [150.5, 250.4, 201, 300],
  [250.5, 350.4, 301, 400],
  [350.5, 500.4, 401, 500],
];

const PM10_SEGMENTS: readonly Segment[] = [
  [0, 54, 0, 50],
  [55, 154, 51, 100],
  [155, 254, 101, 150],
  [255, 354, 151, 200],
  [355, 424, 201, 300],
  [425, 504, 301, 400],
  [505, 604, 401, 500],
];

/** EPA 算法：浓度先截断到规定精度，再在所在区间内线性插值并四舍五入；超出最高限值时封顶为 500。 */
function subIndex(concentration: number, segments: readonly Segment[], decimals: number): number {
  if (!Number.isFinite(concentration) || concentration <= 0) return 0;
  const k = 10 ** decimals;
  // 加一个极小量，避免 35.4 这类值因浮点误差被截成 35.3
  const c = Math.floor(concentration * k + 1e-9) / k;
  for (const [cLow, cHigh, iLow, iHigh] of segments) {
    if (c <= cHigh) return Math.round(iLow + ((iHigh - iLow) * (c - cLow)) / (cHigh - cLow));
  }
  return 500;
}

export const iaqiPM25 = (c: number) => subIndex(c, PM25_SEGMENTS, 1);
export const iaqiPM10 = (c: number) => subIndex(c, PM10_SEGMENTS, 0);

export interface AqiLevel {
  readonly grade: 1 | 2 | 3 | 4 | 5 | 6;
  readonly name: string;
  readonly short: string;
  /** 该等级的 AQI 上限（含）。 */
  readonly upper: number;
  readonly color: string;
  readonly health: string;
  readonly advice: string;
}

/** 美国 EPA AQI 六个等级；颜色在 EPA 标准色基础上降低了饱和度以适配深色背景。 */
export const AQI_LEVELS: readonly AqiLevel[] = [
  {
    grade: 1, name: '良好', short: '良好', upper: 50, color: '#5BC99A',
    health: '空气质量令人满意，空气污染几乎没有风险',
    advice: '各类人群可正常活动，适合开窗通风',
  },
  {
    grade: 2, name: '中等', short: '中等', upper: 100, color: '#E9C75A',
    health: '空气质量可以接受，但对极少数对污染特别敏感的人可能有一定风险',
    advice: '异常敏感人群可考虑减少长时间或高强度的户外活动',
  },
  {
    grade: 3, name: '对敏感人群不健康', short: '敏感', upper: 150, color: '#F0904A',
    health: '敏感人群可能受到健康影响，一般公众受影响的可能性较小',
    advice: '儿童、老年人及心肺疾病患者应减少长时间、高强度的户外活动',
  },
  {
    grade: 4, name: '不健康', short: '不健康', upper: 200, color: '#E65A5F',
    health: '部分公众可能出现健康影响，敏感人群受到的影响更严重',
    advice: '所有人减少长时间户外活动，建议关闭门窗并开启空气净化器',
  },
  {
    grade: 5, name: '非常不健康', short: '很不健康', upper: 300, color: '#B0508A',
    health: '健康警报：所有人受到健康影响的风险都在增加',
    advice: '避免户外活动，必须外出时佩戴 KN95 / N95 口罩',
  },
  {
    grade: 6, name: '危险', short: '危险', upper: 500, color: '#8C2F45',
    health: '紧急健康警告：所有人都更可能受到影响',
    advice: '所有人留在室内，关闭门窗，保持净化器持续运行',
  },
];

export function levelOf(aqi: number): AqiLevel {
  return AQI_LEVELS.find((level) => aqi <= level.upper) ?? AQI_LEVELS[AQI_LEVELS.length - 1];
}

export interface AqiAssessment {
  readonly aqi: number;
  readonly level: AqiLevel;
  /** device：直接取自数据库的 aqi 字段；computed：该字段缺失，按 PM2.5 补算。 */
  readonly source: 'device' | 'computed';
}

export function assessAqi({ pm25, aqi }: { pm25: number; aqi?: number | null }): AqiAssessment {
  const value = aqi !== null && aqi !== undefined && Number.isFinite(aqi)
    ? Math.round(Math.min(500, Math.max(0, aqi)))
    : null;
  const final = value ?? iaqiPM25(pm25);
  return { aqi: final, level: levelOf(final), source: value === null ? 'computed' : 'device' };
}

/**
 * 一次传感器采样。浓度单位 μg/m³，温度 °C，湿度 %RH，气压 hPa（本站气压，未做海拔订正），
 * 时间为毫秒时间戳。温度、湿度、气压都是可选的：数据库里没有对应字段时为 null。
 */
export interface Reading {
  readonly time: number;
  readonly pm1: number;
  readonly pm25: number;
  readonly pm10: number;
  /** 设备写入数据库的 AQI（美国 EPA 口径，按 PM2.5 计算）；没有该字段时为 null，界面会按 PM2.5 补算。 */
  readonly aqi: number | null;
  readonly temperature: number | null;
  readonly humidity: number | null;
  readonly pressure: number | null;
}

export type Metric = Exclude<keyof Reading, 'time'>;

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

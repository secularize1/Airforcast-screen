import type { InfluxConfig } from './InfluxSource';

const env = import.meta.env;

/**
 * 从 .env.local 读取 InfluxDB 配置。缺少任何必填项时返回 null，
 * 大屏会显示配置指引而不是空白面板。
 */
export function readInfluxConfig(): InfluxConfig | null {
  const { VITE_INFLUX_URL, VITE_INFLUX_ORG, VITE_INFLUX_TOKEN, VITE_INFLUX_BUCKET } = env;
  if (!VITE_INFLUX_URL || !VITE_INFLUX_ORG || !VITE_INFLUX_TOKEN || !VITE_INFLUX_BUCKET) return null;

  return {
    // 开发模式走 Vite 代理以避开浏览器跨域限制，构建后直连
    baseUrl: env.DEV ? '/influx' : VITE_INFLUX_URL.replace(/\/$/, ''),
    org: VITE_INFLUX_ORG,
    token: VITE_INFLUX_TOKEN,
    bucket: VITE_INFLUX_BUCKET,
    measurement: env.VITE_INFLUX_MEASUREMENT || 'air',
    fields: {
      pm1: env.VITE_FIELD_PM1 || 'pm1',
      pm25: env.VITE_FIELD_PM25 || 'pm25',
      pm10: env.VITE_FIELD_PM10 || 'pm10',
      aqi: env.VITE_FIELD_AQI || 'aqi',
      temperature: env.VITE_FIELD_TEMPERATURE || 'temperature',
      humidity: env.VITE_FIELD_HUMIDITY || 'humidity',
      pressure: env.VITE_FIELD_PRESSURE || 'pressure',
    },
    // 没有显式填写气压字段名时，从数据库里自动寻找名字像气压的字段
    detectPressure: !env.VITE_FIELD_PRESSURE,
  };
}

export interface SiteConfig {
  readonly name: string;
  /** 监测点海拔（米），用于把本站气压订正到海平面。未填写时为 null。 */
  readonly altitude: number | null;
}

export function readSiteConfig(): SiteConfig {
  const altitude = Number.parseFloat(env.VITE_SITE_ALTITUDE ?? '');
  return {
    name: env.VITE_SITE_NAME || '监测点',
    altitude: Number.isFinite(altitude) ? altitude : null,
  };
}

export const site = readSiteConfig();

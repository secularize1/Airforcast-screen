import { toHectopascal } from '../domain/pressure';
import type { Metric, Reading } from '../domain/types';
import type { DataSource } from './DataSource';

export interface InfluxConfig {
  /** 请求根地址。开发模式下是 Vite 代理路径 /influx，构建后为 InfluxDB Cloud 地址。 */
  readonly baseUrl: string;
  readonly org: string;
  readonly token: string;
  readonly bucket: string;
  readonly measurement: string;
  /** 界面指标到 InfluxDB 字段名的映射。 */
  readonly fields: Readonly<Record<Metric, string>>;
  /** 为 true 时，如果默认的气压字段名不存在，就从 measurement 的字段列表里找一个名字像气压的字段。 */
  readonly detectPressure?: boolean;
}

/** 查找最新数据时的最大回溯天数。 */
export const LOOKBACK_DAYS = 30;

/** 自动识别气压字段时接受的字段名，按优先级排列。 */
const PRESSURE_EXACT = /^(pressure|press|pres|baro|barometer|air_?pressure|atm|hpa|pa|p)$/i;
const PRESSURE_PART = /press|baro|qfe|hpa/i;

/** 通过 InfluxDB v2 HTTP API 执行 Flux 查询，适用于 InfluxDB Cloud（TSM）与 OSS 2.x。 */
export class InfluxSource implements DataSource {
  readonly name = 'InfluxDB Cloud';
  private fieldsPromise: Promise<Readonly<Record<Metric, string>>> | null = null;

  constructor(private readonly config: InfluxConfig) {}

  /** 实际使用的字段映射。自动识别只在第一次查询时做一次；失败时退回配置值，下次再试。 */
  private resolveFields(): Promise<Readonly<Record<Metric, string>>> {
    const { fields, detectPressure } = this.config;
    if (!detectPressure) return Promise.resolve(fields);
    this.fieldsPromise ??= this.fieldKeys().then(
      (keys) => {
        if (keys.includes(fields.pressure)) return fields;
        const used = new Set(Object.values(fields));
        const candidates = keys.filter((k) => !used.has(k) && (PRESSURE_EXACT.test(k) || PRESSURE_PART.test(k)));
        // 完整匹配（如 press、baro）优先于部分匹配（如 bmp280_pressure），同类中短名优先
        const rank = (k: string) => (PRESSURE_EXACT.test(k) ? 0 : 1);
        candidates.sort((a, b) => rank(a) - rank(b) || a.length - b.length);
        return candidates.length > 0 ? { ...fields, pressure: candidates[0] } : fields;
      },
      () => {
        this.fieldsPromise = null;
        return fields;
      },
    );
    return this.fieldsPromise;
  }

  private async fieldKeys(): Promise<string[]> {
    const { bucket, measurement } = this.config;
    const rows = await this.query(`
import "influxdata/influxdb/schema"
schema.measurementFieldKeys(bucket: ${JSON.stringify(bucket)}, measurement: ${JSON.stringify(measurement)}, start: -${LOOKBACK_DAYS}d)`);
    return rows.map((r) => r._value).filter(Boolean);
  }

  async range(from: number, to: number, stepMs: number): Promise<Reading[]> {
    const fields = await this.resolveFields();
    const fieldSet = Object.values(fields).map((f) => JSON.stringify(f)).join(', ');
    const every = `${Math.max(1, Math.round(stepMs / 1000))}s`;
    const aqiField = JSON.stringify(fields.aqi);
    // 设备写入的 aqi：细粒度窗口取每格最后一个值，让主数字与设备最新写入的值完全一致；
    // 逐时数据取小时均值。其余字段一律取均值。
    const aqiFn = stepMs <= 5 * 60_000 ? 'last' : 'mean';
    const rows = await this.query(`
data = ${this.source(`start: ${new Date(from).toISOString()}, stop: ${new Date(to).toISOString()}`)}
  |> filter(fn: (r) => contains(value: r._field, set: [${fieldSet}]))
  |> filter(fn: (r) => ${plausibility(fields)})
  |> map(fn: (r) => ({ r with _value: float(v: r._value) }))

union(tables: [
  data |> filter(fn: (r) => r._field != ${aqiField}) |> aggregateWindow(every: ${every}, fn: mean, createEmpty: false),
  data |> filter(fn: (r) => r._field == ${aqiField}) |> aggregateWindow(every: ${every}, fn: ${aqiFn}, createEmpty: false),
])
  |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
  |> sort(columns: ["_time"])`);
    return toReadings(rows, fields);
  }

  async latestTime(): Promise<number | null> {
    const rows = await this.query(`
${this.source(`start: -${LOOKBACK_DAYS}d`)}
  |> filter(fn: (r) => r._field == ${JSON.stringify(this.config.fields.pm25)})
  |> last()
  |> keep(columns: ["_time"])`);
    const time = Date.parse(rows[0]?._time ?? '');
    return Number.isFinite(time) ? time : null;
  }

  private source(range: string): string {
    const { bucket, measurement } = this.config;
    return `from(bucket: ${JSON.stringify(bucket)})
  |> range(${range})
  |> filter(fn: (r) => r._measurement == ${JSON.stringify(measurement)})`;
  }

  private async query(flux: string): Promise<Record<string, string>[]> {
    const { baseUrl, org, token } = this.config;
    const response = await fetch(`${baseUrl}/api/v2/query?org=${encodeURIComponent(org)}`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${token}`,
        'Content-Type': 'application/vnd.flux',
        Accept: 'application/csv',
      },
      body: flux,
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).trim();
      throw new Error(describeFailure(response.status, detail));
    }
    return parseAnnotatedCsv(await response.text());
  }
}

/**
 * 在聚合之前剔除物理上不可能的单点读数。BME280 这类传感器在上电或 I²C 通信出错时
 * 会上报 182 °C、100 %RH、−124 hPa 这样的值，混进 2 分钟或 1 小时均值后整段数据都会被带偏。
 * 气压同时接受 Pa、hPa、kPa 三种量级。
 */
export function plausibility(fields: Readonly<Record<Metric, string>>): string {
  const v = 'float(v: r._value)';
  const within = (lo: number, hi: number) => `(${v} >= ${lo.toFixed(1)} and ${v} <= ${hi.toFixed(1)})`;
  const rule = (metric: Metric, test: string) => `(r._field != ${JSON.stringify(fields[metric])} or ${test})`;
  return [
    rule('pm1', within(0, 2000)),
    rule('pm25', within(0, 2000)),
    rule('pm10', within(0, 2000)),
    rule('aqi', within(0, 500)),
    rule('temperature', within(-50, 70)),
    rule('humidity', within(0, 100)),
    rule('pressure', `(${within(300, 1100)} or ${within(30_000, 110_000)} or ${within(30, 110)})`),
  ].join(' and ');
}

export function toReadings(rows: readonly Record<string, string>[], fields: Readonly<Record<Metric, string>>): Reading[] {
  // 字段不存在或单元格为空时得到 NaN，而不是被 Number('') 误转成 0
  const value = (row: Record<string, string>, metric: Metric) => {
    const raw = row[fields[metric]];
    return raw === undefined || raw === '' ? Number.NaN : Number(raw);
  };
  const optional = (v: number, digits = 1) => {
    if (!Number.isFinite(v)) return null;
    const k = 10 ** digits;
    return Math.round(v * k) / k;
  };
  const pressure = (v: number) => {
    const hPa = toHectopascal(v);
    return hPa === null ? null : optional(hPa, 2);
  };

  return rows
    .map((row) => ({
      time: Date.parse(row._time),
      pm1: value(row, 'pm1'),
      pm25: value(row, 'pm25'),
      pm10: value(row, 'pm10'),
      aqi: optional(value(row, 'aqi'), 0),
      temperature: optional(value(row, 'temperature')),
      humidity: optional(value(row, 'humidity')),
      pressure: pressure(value(row, 'pressure')),
    }))
    .filter((r) => [r.time, r.pm1, r.pm25, r.pm10].every(Number.isFinite));
}

/** 把 HTTP 状态码翻译成可以直接照着排查的说明。 */
function describeFailure(status: number, detail: string): string {
  const hint: Record<number, string> = {
    400: '查询语句有误，请检查 measurement 和字段名',
    401: 'token 无效，或没有读取该 bucket 的权限',
    403: 'token 没有读取该 bucket 的权限',
    404: '找不到组织或 bucket，请检查名称',
    429: '请求过于频繁，已被 InfluxDB Cloud 限流',
  };
  const reason = hint[status] ?? (status >= 500 ? '无法连接 InfluxDB，请检查网络和地址' : '请求失败');
  const message = detail.match(/"message"\s*:\s*"([^"]+)"/)?.[1] ?? '';
  return `${reason}（HTTP ${status}${message ? `：${message.slice(0, 120)}` : ''}）`;
}

/**
 * 解析 InfluxDB 的 annotated CSV：跳过 # 注释行，空行分隔多张表，每张表有自己的表头。
 * 查询结果只含时间与数值，不会出现带引号的逗号，因此按逗号切分即可。
 */
export function parseAnnotatedCsv(csv: string): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  let header: string[] | null = null;

  for (const rawLine of csv.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '') {
      header = null;
      continue;
    }
    if (line.startsWith('#')) continue;

    const cells = line.split(',');
    if (header === null) {
      header = cells;
      continue;
    }
    rows.push(Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ''])));
  }
  return rows;
}

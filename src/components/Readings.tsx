import { useMemo } from 'react';
import { iaqiPM10, iaqiPM25, levelOf } from '../domain/aqi';
import { apparentTemperature, dewPoint, hasClimate, mugginess, type Range } from '../domain/climate';
import type { Reading } from '../domain/types';
import { useTween } from '../hooks/useTween';

interface ReadingsProps {
  readonly latest: Reading;
  readonly recent: readonly Reading[];
  /** 今天的最低、最高温度。 */
  readonly today: Range | null;
}

type RowMetric = 'pm25' | 'pm10' | 'pm1' | 'temperature' | 'humidity';

interface Note {
  readonly text: string;
  readonly color?: string;
}

interface Row {
  readonly metric: RowMetric;
  readonly name: string;
  readonly detail: (ctx: { today: Range | null }) => string;
  readonly unit: string;
  readonly digits: number;
  readonly minSpan: number;
  readonly note?: (r: Reading) => Note | null;
}

const MUGGY_COLOR = ['#E9C75A', undefined, undefined, '#F0904A', '#E65A5F'] as const;

const ROWS: readonly Row[] = [
  {
    metric: 'pm25', name: 'PM2.5', detail: () => '细颗粒物', unit: 'μg/m³', digits: 0, minSpan: 20,
    note: (r) => subIndexNote(iaqiPM25(r.pm25)),
  },
  {
    metric: 'pm10', name: 'PM10', detail: () => '可吸入颗粒物', unit: 'μg/m³', digits: 0, minSpan: 20,
    // 设备的 AQI 只由 PM2.5 计算，PM10 分指数只作参考
    note: (r) => ({ ...subIndexNote(iaqiPM10(r.pm10)), text: `分指数 ${iaqiPM10(r.pm10)}（参考）` }),
  },
  { metric: 'pm1', name: 'PM1.0', detail: () => '超细颗粒物', unit: 'μg/m³', digits: 0, minSpan: 20 },
  {
    metric: 'temperature', name: '温度', unit: '°C', digits: 1, minSpan: 2,
    detail: ({ today }) => (today ? `今日 ${today.min.toFixed(0)} ~ ${today.max.toFixed(0)}°C` : '气温'),
    note: (r) => (hasClimate(r) ? { text: `体感 ${apparentTemperature(r.temperature, r.humidity).toFixed(0)}°C` } : null),
  },
  {
    metric: 'humidity', name: '湿度', detail: () => '相对湿度', unit: '%', digits: 0, minSpan: 10,
    note: (r) => {
      if (!hasClimate(r)) return null;
      const feel = mugginess(r.temperature, r.humidity);
      return {
        text: `露点 ${dewPoint(r.temperature, r.humidity).toFixed(0)}°C · ${feel.label}`,
        color: MUGGY_COLOR[feel.level],
      };
    },
  },
];

function subIndexNote(iaqi: number): Note {
  return { text: `分指数 ${iaqi}`, color: levelOf(iaqi).color };
}

export function Readings({ latest, recent, today }: ReadingsProps) {
  return (
    <section className="panel readings" aria-label="各项读数">
      {ROWS.map((row) => (
        <ReadingRow key={row.metric} row={row} latest={latest} recent={recent} today={today} />
      ))}
    </section>
  );
}

function ReadingRow({ row, latest, recent, today }: { row: Row } & ReadingsProps) {
  const raw = latest[row.metric];
  const value = useTween(raw ?? 0);
  const note = row.note?.(latest);
  const series = useMemo(
    () => recent.flatMap((r) => (r[row.metric] === null ? [] : [r[row.metric] as number])),
    [recent, row.metric],
  );

  return (
    <div className="readings__row" data-missing={raw === null}>
      <div className="readings__name">
        {row.name}
        <small>{row.detail({ today })}</small>
      </div>
      {raw === null ? (
        <div className="readings__value readings__value--missing">暂无数据</div>
      ) : (
        <div className="readings__value">
          {value.toFixed(row.digits)}
          <small>{row.unit}</small>
        </div>
      )}
      <div className="readings__trend">
        <Sparkline values={series} minSpan={row.minSpan} />
        {note && (
          <span className="readings__note" style={note.color ? { color: note.color } : undefined}>
            {note.text}
          </span>
        )}
      </div>
    </div>
  );
}

interface SparklineProps {
  readonly values: readonly number[];
  /** 纵向最小跨度：波动小于它时按它绘制，避免把噪声放大成剧烈起伏。 */
  readonly minSpan: number;
  readonly width?: number;
  readonly height?: number;
}

/** 极简趋势线：纯 SVG，不需要坐标轴，只表达近 6 小时的走势。 */
function Sparkline({ values, minSpan, width = 150, height = 34 }: SparklineProps) {
  if (values.length < 2) return <svg width={width} height={height} />;

  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(high - low, minSpan);
  // 温度可能为负，只有非负量（浓度、湿度）才把下限截在 0
  const mid = (low + high) / 2 - span / 2;
  const min = low >= 0 ? Math.max(0, mid) : mid;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - 3 - ((v - min) / span) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const [lastX, lastY] = points.slice(points.lastIndexOf(' ') + 1).split(',');

  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polyline points={points} />
      <circle cx={lastX} cy={lastY} r={2.5} />
    </svg>
  );
}

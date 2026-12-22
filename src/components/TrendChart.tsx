import { useMemo, type CSSProperties } from 'react';
import type { Reading } from '../domain/types';
import { useEChart } from '../hooks/useEChart';
import { axisStyle, fadeFill, tooltipStyle, withAlpha, type ChartOption } from '../lib/echarts';
import { fonts, palette } from '../theme/tokens';

interface TrendChartProps {
  readonly recent: readonly Reading[];
  readonly now: number;
}

/** GB 3095-2012 PM2.5 24 小时平均二级浓度限值。 */
const PM25_LIMIT = 75;

/** 纵轴最小上限：与 PM2.5 优良分界 35 留出余量。 */
const Y_FLOOR = 50;

const LEGEND = [
  ['PM2.5', palette.pm25],
  ['PM10', palette.pm10],
  ['PM1.0', palette.pm1],
] as const;

export function TrendChart({ recent, now }: TrendChartProps) {
  const option = useMemo(() => buildOption(recent, now), [recent, now]);
  const chartRef = useEChart(option);

  return (
    <section className="panel trend">
      <header className="panel__header">
        <h2>近 6 小时颗粒物浓度</h2>
        <ul className="legend">
          {LEGEND.map(([name, color]) => (
            <li key={name} style={{ '--swatch': color } as CSSProperties}>{name}</li>
          ))}
        </ul>
      </header>
      <div ref={chartRef} className="trend__chart" />
    </section>
  );
}

function buildOption(recent: readonly Reading[], now: number): ChartOption {
  const at = <K extends keyof Reading>(key: K) => recent.map((r) => [r.time, r[key]]);

  return {
    animation: false,
    grid: { left: 8, right: 16, top: 16, bottom: 4, containLabel: true },
    tooltip: {
      ...tooltipStyle,
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: palette.rule } },
      formatter: (params: { seriesName: string; value: [number, number] }[]) => {
        const time = new Date(params[0].value[0]).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        const rows = params.map((p) => `${p.seriesName}　<b>${Math.round(p.value[1])}</b> μg/m³`);
        return [time, ...rows].join('<br/>');
      },
    },
    xAxis: {
      type: 'time',
      min: now - 6 * 3600_000,
      max: now,
      ...axisStyle,
      splitLine: { show: false },
      axisLabel: { ...axisStyle.axisLabel, formatter: '{HH}:{mm}' },
    },
    yAxis: {
      type: 'value',
      min: 0,
      // 纵轴至少到 Y_FLOOR，避免 1–2 μg/m³ 的微小波动被放大成剧烈抖动
      max: ({ max }: { max: number }) => Math.max(Y_FLOOR, Math.ceil((max * 1.15) / 25) * 25),
      ...axisStyle,
      axisLine: { show: false },
      splitNumber: 4,
    },
    series: [
      {
        name: 'PM10', type: 'line', data: at('pm10'), smooth: 0.3, showSymbol: false,
        lineStyle: { width: 1.2, color: palette.pm10 },
        itemStyle: { color: palette.pm10 },
        areaStyle: { color: fadeFill(palette.pm10, 0.16) },
      },
      {
        name: 'PM2.5', type: 'line', data: at('pm25'), smooth: 0.3, showSymbol: false, z: 3,
        lineStyle: { width: 2.4, color: palette.pm25 },
        itemStyle: { color: palette.pm25 },
        areaStyle: { color: fadeFill(palette.pm25, 0.22) },
        markLine: {
          silent: true, symbol: 'none',
          label: { color: palette.mistDim, fontFamily: fonts.text, fontSize: 14, position: 'insideStartTop' },
          data: [
            {
              yAxis: PM25_LIMIT,
              lineStyle: { color: withAlpha('#F0904A', 0.55), type: [4, 6] },
              label: { formatter: `PM2.5 国标二级日均限值 ${PM25_LIMIT}` },
            },
          ],
        },
      },
      {
        name: 'PM1.0', type: 'line', data: at('pm1'), smooth: 0.3, showSymbol: false,
        lineStyle: { width: 1.2, color: palette.pm1 },
        itemStyle: { color: palette.pm1 },
      },
    ],
  };
}

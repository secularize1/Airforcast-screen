import { useMemo, type CSSProperties } from 'react';
import { AQI_LEVELS, assessAqi, levelOf } from '../domain/aqi';
import { DAY, type Reading } from '../domain/types';
import { useEChart } from '../hooks/useEChart';
import { axisStyle, tooltipStyle, type ChartOption } from '../lib/echarts';

interface WeekHeatmapProps {
  readonly week: readonly Reading[];
  readonly now: number;
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const HOURS = Array.from({ length: 24 }, (_, h) => String(h));
const EMPTY_GRID = Array.from({ length: 7 * 24 }, (_, i) => [i % 24, Math.floor(i / 24), 0]);
const SLOTS = EMPTY_GRID.length;

/** 7 天 × 24 小时的逐时 AQI，用来发现每天固定出现的污染时段。 */
export function WeekHeatmap({ week, now }: WeekHeatmapProps) {
  const option = useMemo(() => buildOption(week, now), [week, now]);
  const chartRef = useEChart(option);
  const covered = Math.min(SLOTS, week.length);

  return (
    <section className="panel heatmap">
      <header className="panel__header">
        <h2>
          近 7 天逐时 AQI
          {covered < SLOTS * 0.8 && <small className="panel__aside">共 {covered} 小时有数据</small>}
        </h2>
        <ul className="legend">
          {AQI_LEVELS.map((level) => (
            <li key={level.grade} className="legend__chip" style={{ '--swatch': level.color } as CSSProperties}>
              {level.short}
            </li>
          ))}
        </ul>
      </header>
      <div ref={chartRef} className="heatmap__chart" />
    </section>
  );
}

function startOfDay(time: number): number {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function buildOption(week: readonly Reading[], now: number): ChartOption {
  const today = startOfDay(now);
  const days = Array.from({ length: 7 }, (_, i) => today - (6 - i) * DAY);
  const realToday = startOfDay(Date.now());
  const dayLabels = days.map((d) => {
    if (d === realToday) return '今天';
    const date = new Date(d);
    return `${date.getMonth() + 1}/${date.getDate()} ${WEEKDAYS[date.getDay()]}`;
  });

  const cells = week.flatMap((r) => {
    const row = Math.round((startOfDay(r.time) - days[0]) / DAY);
    if (row < 0 || row > 6) return [];
    return [[new Date(r.time).getHours(), row, assessAqi(r).aqi]];
  });

  return {
    animation: false,
    grid: { left: 8, right: 8, top: 4, bottom: 4, containLabel: true },
    tooltip: {
      ...tooltipStyle,
      formatter: ({ value }: { value: [number, number, number] }) => {
        const [hour, row, aqi] = value;
        return `${dayLabels[row]} ${hour}:00<br/>AQI <b>${aqi}</b>　${levelOf(aqi).name}`;
      },
    },
    xAxis: {
      type: 'category', data: HOURS, ...axisStyle,
      axisLine: { show: false }, splitLine: { show: false },
      axisLabel: { ...axisStyle.axisLabel, interval: 2, formatter: (h: string) => `${h}时` },
    },
    yAxis: {
      type: 'category', data: dayLabels, ...axisStyle,
      axisLine: { show: false }, splitLine: { show: false },
      axisLabel: { ...axisStyle.axisLabel, interval: 0, fontSize: 13 },
    },
    // ECharts 的热力图必须配 visualMap：底格用一个单色映射，数据格按国标等级上色
    visualMap: [
      {
        show: false,
        type: 'piecewise',
        seriesIndex: 0,
        dimension: 2,
        pieces: [{ value: 0, color: 'rgba(220, 230, 238, 0.08)' }],
      },
      {
        show: false,
        type: 'piecewise',
        seriesIndex: 1,
        dimension: 2,
        pieces: AQI_LEVELS.map((level, i) => ({
          gt: i === 0 ? -1 : AQI_LEVELS[i - 1].upper,
          lte: i === AQI_LEVELS.length - 1 ? Infinity : level.upper,
          color: level.color,
        })),
      },
    ],
    series: [
      // 底格：没有数据的小时显示为浅色空格，让“缺数据”和“出错”一眼可分
      {
        type: 'heatmap',
        silent: true,
        data: EMPTY_GRID,
        itemStyle: { borderColor: 'rgba(14, 27, 44, 0.85)', borderWidth: 2, borderRadius: 3 },
      },
      {
        type: 'heatmap',
        data: cells,
        itemStyle: { borderColor: 'rgba(14, 27, 44, 0.85)', borderWidth: 2, borderRadius: 3, opacity: 0.88 },
        emphasis: { itemStyle: { borderColor: '#fff', borderWidth: 1 } },
      },
    ],
  };
}

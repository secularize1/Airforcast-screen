import { useMemo } from 'react';
import { site } from '../data/config';
import {
  PRESSURE_HISTORY_SPAN,
  PRESSURE_LEVEL_LABEL,
  STANDARD_PRESSURE,
  type PressureAnalysis,
  type Tone,
} from '../domain/pressure';
import { useEChart } from '../hooks/useEChart';
import { useTween } from '../hooks/useTween';
import { axisStyle, fadeFill, tooltipStyle, withAlpha, type ChartOption } from '../lib/echarts';
import { fonts, palette, TONE_COLOR } from '../theme/tokens';

interface PressurePanelProps {
  readonly analysis: PressureAnalysis | null;
  readonly now: number;
}

/** 气压：当前值、3 小时倾向、天气倾向，以及近 48 小时曲线。 */
export function PressurePanel({ analysis, now }: PressurePanelProps) {
  const option = useMemo(() => buildOption(analysis, now), [analysis, now]);
  const chartRef = useEChart(option);
  const shown = useTween(analysis?.seaLevel ?? 0, 1200);

  return (
    <section className="panel pressure">
      <header className="panel__header">
        <h2>
          气压
          {analysis && (
            <small className="panel__aside">
              {analysis.corrected ? `海平面气压 · 按海拔 ${site.altitude} m 订正` : '本站气压'}
            </small>
          )}
        </h2>
        {analysis?.outlook && (
          <span className="pressure__verdict" style={{ color: toneColor(analysis.outlook.tone) }}>
            {analysis.outlook.headline}
          </span>
        )}
      </header>

      <div className="pressure__body">
        {analysis ? (
          <div className="pressure__now">
            <div className="pressure__value">
              {shown.toFixed(1)}
              <small>hPa</small>
            </div>
            <TendencyLine analysis={analysis} />
            <div className="pressure__meta">
              {analysis.level && <span>气压{PRESSURE_LEVEL_LABEL[analysis.level]}</span>}
              {analysis.corrected && <span>本站 {analysis.station.toFixed(1)}</span>}
            </div>
          </div>
        ) : (
          <p className="pressure__empty">
            暂无气压数据
            <small>
              数据库中有气压字段后，这里会显示气压、3 小时变化与天气倾向。字段名不是 pressure 时，
              请在 .env.local 中设置 VITE_FIELD_PRESSURE
            </small>
          </p>
        )}
        <div ref={chartRef} className="pressure__chart" style={analysis ? undefined : { visibility: 'hidden' }} />
      </div>

      {analysis?.outlook && <p className="panel__footnote">{analysis.outlook.detail}（依据气压高低与变化的经验判断）</p>}
    </section>
  );
}

function TendencyLine({ analysis }: { analysis: PressureAnalysis }) {
  const { tendency } = analysis;
  if (!tendency) return <div className="pressure__tendency pressure__tendency--pending">积累满 1 小时后显示变化趋势</div>;

  const arrow = tendency.trend === 'rising' ? '↗' : tendency.trend === 'falling' ? '↘' : '→';
  const sign = tendency.per3h > 0 ? '+' : tendency.per3h < 0 ? '−' : '±';
  const span = tendency.hours >= 2.9 ? '3 小时' : `近 ${tendency.hours.toFixed(1)} 小时折算 3 小时`;
  // 只有下降才用警示色：上升意味着天气转好
  const falling = tendency.trend === 'falling';
  const color = !falling ? undefined : tendency.strength >= 3 ? TONE_COLOR.warn : tendency.strength === 2 ? TONE_COLOR.caution : undefined;

  return (
    <div className="pressure__tendency" style={color ? { color } : undefined}>
      <b aria-hidden="true">{arrow}</b>
      {span} {sign}{Math.abs(tendency.per3h).toFixed(1)} hPa · {tendency.label}
    </div>
  );
}

const toneColor = (tone: Tone) => TONE_COLOR[tone];

const MIN_WINDOW = 6 * 3600_000;

function buildOption(analysis: PressureAnalysis | null, now: number): ChartOption {
  const points = analysis?.history ?? [];
  const values = points.map((p) => p.value);
  const low = values.length ? Math.min(...values) : STANDARD_PRESSURE - 4;
  const high = values.length ? Math.max(...values) : STANDARD_PRESSURE + 4;
  // 纵轴至少跨 8 hPa：气压日变化本身就有 1–2 hPa，跨度太小会把正常波动画成剧烈起伏
  const span = Math.max(8, (high - low) * 1.25);
  const center = (low + high) / 2;
  const yMin = Math.floor(center - span / 2);
  const yMax = Math.ceil(center + span / 2);
  const showStandard = STANDARD_PRESSURE > yMin && STANDARD_PRESSURE < yMax;
  const color = palette.pressure;
  // 记录不满 48 小时时，横轴从第一条数据开始（至少 6 小时），不让曲线挤在最右边
  const first = points[0]?.time ?? now - PRESSURE_HISTORY_SPAN;
  const xMin = Math.max(now - PRESSURE_HISTORY_SPAN, Math.min(first, now - MIN_WINDOW));

  return {
    animation: false,
    grid: { left: 4, right: 10, top: 10, bottom: 2, containLabel: true },
    tooltip: {
      ...tooltipStyle,
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: palette.rule } },
      formatter: (params: { value: [number, number] }[]) => {
        const [time, value] = params[0].value;
        const date = new Date(time);
        const label = `${date.getMonth() + 1}/${date.getDate()} ${date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
        return `${label}<br/><b>${value.toFixed(1)}</b> hPa`;
      },
    },
    xAxis: {
      type: 'time',
      min: xMin,
      max: now,
      ...axisStyle,
      splitNumber: 3,
      splitLine: { show: false },
      axisLabel: {
        ...axisStyle.axisLabel,
        fontSize: 13,
        hideOverlap: true,
        formatter: { day: '{d}日', hour: '{HH}:{mm}', minute: '{HH}:{mm}' },
      },
    },
    yAxis: {
      type: 'value',
      min: yMin,
      max: yMax,
      splitNumber: 3,
      ...axisStyle,
      axisLine: { show: false },
      axisLabel: { ...axisStyle.axisLabel, fontSize: 13, formatter: (v: number) => String(v) },
    },
    series: [
      {
        type: 'line', showSymbol: false, smooth: 0.3,
        data: points.map((p) => [p.time, p.value]),
        lineStyle: { width: 2, color },
        itemStyle: { color },
        areaStyle: { color: fadeFill(color, 0.18), origin: 'start' },
        // 始终给出 markLine，用空数组隐藏，否则 setOption 合并时旧的参考线不会被移除
        markLine: {
          silent: true, symbol: 'none',
          lineStyle: { color: withAlpha(palette.mist, 0.3), type: [4, 6] },
          label: {
            formatter: '标准大气压', position: 'insideStartTop',
            color: palette.mistDim, fontFamily: fonts.text, fontSize: 12,
          },
          data: showStandard ? [{ yAxis: STANDARD_PRESSURE }] : [],
        },
      },
    ],
  };
}

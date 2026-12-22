/** 按需注册 ECharts 模块，只打包实际用到的图表类型与组件。 */
import * as echarts from 'echarts/core';
import { EffectScatterChart, HeatmapChart, LineChart, ScatterChart } from 'echarts/charts';
import {
  GridComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import { fonts, palette } from '../theme/tokens';

echarts.use([
  LineChart,
  ScatterChart,
  EffectScatterChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  MarkAreaComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

export { echarts };
export type ChartOption = EChartsCoreOption;

/** 所有图表共用的坐标轴与提示框样式。 */
export const axisStyle = {
  axisLine: { lineStyle: { color: palette.rule } },
  axisTick: { show: false },
  axisLabel: { color: palette.mistDim, fontFamily: fonts.text, fontSize: 15 },
  splitLine: { lineStyle: { color: 'rgba(220, 230, 238, 0.08)' } },
} as const;

export const tooltipStyle = {
  backgroundColor: 'rgba(14, 27, 44, 0.92)',
  borderColor: palette.rule,
  borderWidth: 1,
  padding: [10, 14],
  textStyle: { color: palette.mist, fontFamily: fonts.text, fontSize: 14 },
  extraCssText: 'backdrop-filter: blur(8px); border-radius: 10px;',
} as const;

/** 线性渐变填充：从指定颜色向下淡出到透明。 */
export const fadeFill = (color: string, opacity: number) =>
  new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: withAlpha(color, opacity) },
    { offset: 1, color: withAlpha(color, 0) },
  ]);

export function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

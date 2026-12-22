import { useEffect, useRef } from 'react';
import { echarts, type ChartOption } from '../lib/echarts';

/** 管理 ECharts 实例的生命周期：挂载时创建，尺寸变化时重绘，卸载时销毁。 */
export function useEChart(option: ChartOption) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const container = containerRef.current!;
    // 大屏会整体缩放，按至少 2 倍像素密度绘制以保证放大后依然清晰
    const chart = echarts.init(container, undefined, {
      renderer: 'canvas',
      devicePixelRatio: Math.max(2, window.devicePixelRatio || 1),
    });
    chartRef.current = chart;

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(container);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, { lazyUpdate: true });
  }, [option]);

  return containerRef;
}

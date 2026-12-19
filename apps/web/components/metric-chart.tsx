'use client';

import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';

export interface MetricSeriesPoint {
  label: string;
  value: number;
}

/**
 * ECharts is initialised in the browser only. The chart is intentionally simple:
 * one series, readable labels, no animation on first paint.
 */
export function MetricChart({ title, points }: { title: string; points: MetricSeriesPoint[] }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const chart = echarts.init(container.current, undefined, { renderer: 'svg' });
    chart.setOption({
      animation: false,
      grid: { left: 8, right: 8, top: 24, bottom: 24, containLabel: true },
      xAxis: {
        type: 'category',
        data: points.map((point) => point.label),
        axisLabel: { fontSize: 11 },
      },
      yAxis: { type: 'value', axisLabel: { fontSize: 11 }, splitLine: { lineStyle: { color: '#e2e8f0' } } },
      series: [
        {
          name: title,
          type: 'line',
          smooth: true,
          data: points.map((point) => point.value),
          areaStyle: { opacity: 0.08 },
          lineStyle: { width: 2 },
        },
      ],
      tooltip: { trigger: 'axis' },
    });
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [points, title]);

  return <div ref={container} className="h-56 w-full" role="img" aria-label={title} />;
}

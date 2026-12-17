import {
  AreaSeries,
  LineStyle,
  LineType,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
} from "lightweight-charts";
import { useEffect, useRef } from "preact/hooks";
import { CHART_COLORS, chartOption } from "./config";
import type { SeriesPoint } from "./history";

interface ChartProps {
  /** One point per time slot; a slot without a value is drawn as a gap. */
  data: SeriesPoint[];
  /** A dashed horizontal line, such as the hashrate the chip should reach. The card legend names it. */
  referenceValue?: number;
  /** Sets the chart height; the chart fills its container. */
  class?: string;
}

export function Chart({ data, referenceValue, class: className = "" }: ChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const referenceLineRef = useRef<IPriceLine | null>(null);
  // The autoscale callback reads the latest value through this ref, so the chart need not be
  // rebuilt when the expected hashrate arrives.
  const referenceRef = useRef(referenceValue);
  referenceRef.current = referenceValue;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, chartOption);
    const series = chart.addSeries(AreaSeries, {
      lineColor: CHART_COLORS.accent,
      topColor: CHART_COLORS.areaTop,
      bottomColor: CHART_COLORS.areaBottom,
      lineWidth: 2,
      lineType: LineType.Curved,
      priceLineVisible: false,
      crosshairMarkerRadius: 4,
      // Keep the reference line in view, even when the measured line sits well below it.
      autoscaleInfoProvider: (base) => {
        const info = base();
        const reference = referenceRef.current;
        if (!info?.priceRange || !reference) return info;
        return {
          ...info,
          priceRange: {
            minValue: Math.min(info.priceRange.minValue, reference),
            maxValue: Math.max(info.priceRange.maxValue, reference),
          },
        };
      },
    });
    chartRef.current = chart;
    seriesRef.current = series;

    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      referenceLineRef.current = null;
    };
  }, []);

  useEffect(() => {
    seriesRef.current?.setData(data);
    chartRef.current?.timeScale().fitContent();
  }, [data]);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    if (referenceLineRef.current) {
      series.removePriceLine(referenceLineRef.current);
      referenceLineRef.current = null;
    }
    if (!referenceValue) return;
    referenceLineRef.current = series.createPriceLine({
      price: referenceValue,
      color: CHART_COLORS.reference,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
    });
  }, [referenceValue]);

  return <div ref={containerRef} class={`relative w-full ${className}`} />;
}

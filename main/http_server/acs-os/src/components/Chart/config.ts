import { ColorType, type DeepPartial, type ChartOptions, type Time } from "lightweight-charts";

/**
 * The chart draws on a canvas, so it cannot read Tailwind classes. These values mirror the
 * --color-acs-* tokens in style.css; change both together.
 */
export const CHART_COLORS = {
  text: "#a3a3a3",
  hairline: "#262626",
  accent: "#60a5fa",
  areaTop: "rgba(96, 165, 250, 0.24)",
  areaBottom: "rgba(96, 165, 250, 0.02)",
  reference: "#a3a3a3",
  crosshair: "rgba(163, 163, 163, 0.6)",
} as const;

const FONT_FAMILY = "Inter, system-ui, Avenir, Helvetica, Arial, sans-serif";

function formatTime(time: Time, options: Intl.DateTimeFormatOptions): string {
  return typeof time === "number"
    ? new Date(time * 1000).toLocaleTimeString("en-US", { hour12: false, ...options })
    : "";
}

export const chartOption: DeepPartial<ChartOptions> = {
  autoSize: true,
  layout: {
    textColor: CHART_COLORS.text,
    background: { type: ColorType.Solid, color: "transparent" },
    fontFamily: FONT_FAMILY,
    fontSize: 11,
  },
  grid: {
    vertLines: { visible: false },
    horzLines: { color: CHART_COLORS.hairline },
  },
  crosshair: {
    vertLine: { width: 1, color: CHART_COLORS.crosshair, style: 2 },
    horzLine: { width: 1, color: CHART_COLORS.crosshair, style: 2 },
  },
  rightPriceScale: {
    borderVisible: false,
    autoScale: true,
    scaleMargins: { top: 0.12, bottom: 0.08 },
  },
  timeScale: {
    borderColor: CHART_COLORS.hairline,
    timeVisible: true,
    secondsVisible: false,
    fixLeftEdge: true,
    fixRightEdge: true,
    lockVisibleTimeRangeOnResize: true,
    tickMarkFormatter: (time: Time) => formatTime(time, { hour: "2-digit", minute: "2-digit" }),
  },
  // The chart sits in a page that scrolls. A wheel or a vertical swipe over it must scroll the
  // page, not zoom or pan the chart, most of all on a phone.
  handleScroll: {
    mouseWheel: false,
    pressedMouseMove: true,
    horzTouchDrag: true,
    vertTouchDrag: false,
  },
  handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true },
  localization: {
    timeFormatter: (time: Time) =>
      formatTime(time, { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    priceFormatter: (price: number) => price.toLocaleString("en-US", { maximumFractionDigits: 1 }),
  },
};

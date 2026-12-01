"use client";

import ReactEChartsCore from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import { LineChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";

echarts.use([LineChart, ScatterChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

type Bin = { pred: number; obs: number; n: number };

/** Reliability diagram: when a forecaster says X%, how often did it happen? The diagonal is perfect. */
export function CalibrationChart({ engine, history }: { engine: Bin[]; history: Bin[] }) {
  const pts = (bins: Bin[]) => bins.filter((b) => b.n >= 20).map((b) => [b.pred, b.obs, b.n]);
  const option = {
    grid: { left: 52, right: 16, top: 30, bottom: 48 },
    legend: { top: 0, left: 0, textStyle: { color: "#b9afc9", fontFamily: "inherit" }, icon: "circle" },
    tooltip: {
      trigger: "item",
      backgroundColor: "#26243d",
      borderColor: "#2e2b47",
      textStyle: { color: "#f0d9b5" },
      formatter: (p: { seriesName: string; value: number[] }) =>
        `${p.seriesName}<br/>said ${(p.value[0] * 100).toFixed(0)}%, happened ${(p.value[1] * 100).toFixed(0)}%<br/>${p.value[2].toLocaleString()} forecasts`,
    },
    xAxis: { type: "value", min: 0, max: 1, name: "forecast probability", nameLocation: "middle", nameGap: 30, nameTextStyle: { color: "#b9afc9" }, axisLabel: { formatter: (v: number) => `${v * 100}%`, color: "#b9afc9" }, splitLine: { lineStyle: { color: "#2e2b47" } }, axisLine: { lineStyle: { color: "#6e6894" } } },
    yAxis: { type: "value", min: 0, max: 1, name: "how often it happened", nameLocation: "middle", nameGap: 40, nameTextStyle: { color: "#b9afc9" }, axisLabel: { formatter: (v: number) => `${v * 100}%`, color: "#b9afc9" }, splitLine: { lineStyle: { color: "#2e2b47" } } },
    series: [
      { name: "Perfect calibration", type: "line", data: [[0, 0], [1, 1]], symbol: "none", lineStyle: { color: "#6e6894", type: [4, 4], width: 1 }, itemStyle: { color: "#6e6894" }, silent: true },
      { name: "Stintcast", type: "line", data: pts(engine), symbol: "circle", symbolSize: 8, lineStyle: { color: "#f4a62a", width: 2 }, itemStyle: { color: "#f4a62a" } },
      { name: "History baseline", type: "line", data: pts(history), symbol: "rect", symbolSize: 7, lineStyle: { color: "#b9afc9", width: 1.5, type: [6, 3] }, itemStyle: { color: "#b9afc9" } },
    ],
  };
  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      style={{ height: 380, width: "100%" }}
      opts={{ renderer: "svg" }}
      aria-label="Calibration: forecast probability against observed frequency, for the engine and the history baseline"
    />
  );
}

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
    legend: { top: 0, left: 0, textStyle: { color: "#b5b2a8", fontFamily: "inherit" }, icon: "circle" },
    tooltip: {
      trigger: "item",
      backgroundColor: "#1e1e1e",
      borderColor: "#2a2a2a",
      textStyle: { color: "#f2efe6" },
      formatter: (p: { seriesName: string; value: number[] }) =>
        `${p.seriesName}<br/>said ${(p.value[0] * 100).toFixed(0)}%, happened ${(p.value[1] * 100).toFixed(0)}%<br/>${p.value[2].toLocaleString()} forecasts`,
    },
    xAxis: { type: "value", min: 0, max: 1, name: "forecast probability", nameLocation: "middle", nameGap: 30, nameTextStyle: { color: "#b5b2a8" }, axisLabel: { formatter: (v: number) => `${v * 100}%`, color: "#b5b2a8" }, splitLine: { lineStyle: { color: "#2a2a2a" } }, axisLine: { lineStyle: { color: "#6e6c66" } } },
    yAxis: { type: "value", min: 0, max: 1, name: "how often it happened", nameLocation: "middle", nameGap: 40, nameTextStyle: { color: "#b5b2a8" }, axisLabel: { formatter: (v: number) => `${v * 100}%`, color: "#b5b2a8" }, splitLine: { lineStyle: { color: "#2a2a2a" } } },
    series: [
      { name: "Perfect calibration", type: "line", data: [[0, 0], [1, 1]], symbol: "none", lineStyle: { color: "#6e6c66", type: [4, 4], width: 1 }, itemStyle: { color: "#6e6c66" }, silent: true },
      { name: "Stintcast", type: "line", data: pts(engine), symbol: "circle", symbolSize: 8, lineStyle: { color: "#e9f056", width: 2 }, itemStyle: { color: "#e9f056" } },
      { name: "History baseline", type: "line", data: pts(history), symbol: "rect", symbolSize: 7, lineStyle: { color: "#b5b2a8", width: 1.5, type: [6, 3] }, itemStyle: { color: "#b5b2a8" } },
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

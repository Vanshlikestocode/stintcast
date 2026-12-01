"use client";

import { useMemo } from "react";
import ReactEChartsCore from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import { LineChart } from "echarts/charts";
import { GridComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import type { Frame, Replay } from "@/lib/replay";

echarts.use([LineChart, GridComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent, SVGRenderer]);

const C = { fg: "#f2efe6", muted: "#b5b2a8", faint: "#8d8a80", line: "#2a2a2a", edge: "#6e6c66", flood: "#e9f056" }; // timing-screen scope (globals.css .panel)

/**
 * The signature view: a lap chart (position by lap, P1 at the top) whose future opens into
 * probability fans for the followed driver. Safety cars are hatched bands, VSCs are dashed.
 */
export function FanChart({ replay, frame, focus, contenders, height = 460, reduced = false }: {
  replay: Replay;
  frame: Frame;
  focus: number;
  contenders: number[];
  height?: number;
  reduced?: boolean;
}) {
  const option = useMemo(() => {
    const T = replay.race.totalLaps;
    const L = frame.lap;
    const D = replay.drivers.length;
    const laps = Array.from({ length: T + 1 }, (_, i) => i);
    const series: object[] = [];

    // the past: every driver's real line up to the cursor (lap 0 = grid)
    replay.drivers.forEach((d, i) => {
      const actual = replay.actual.positions[d.id] ?? [];
      const data = laps.map((lap) => (lap > L ? null : lap === 0 ? d.grid ?? null : actual[lap - 1] ?? null));
      const isFocus = i === focus;
      const isContender = contenders.includes(i);
      series.push({
        name: d.code,
        type: "line",
        data,
        z: isFocus ? 6 : isContender ? 4 : 2,
        symbol: "none",
        lineStyle: { width: isFocus ? 2.8 : isContender ? 1.5 : 0.9, color: isFocus ? C.fg : isContender ? C.muted : C.edge, opacity: isFocus || isContender ? 1 : 0.5 },
        emphasis: { disabled: true },
        silent: !isFocus && !isContender,
        animation: false,
      });
    });

    // the future: the followed driver's fan (10-90 and 25-75), drawn from the cursor onward
    const b = frame.bands;
    if (b.length) {
      const fut = (q: number) => laps.map((lap) => (lap < L ? null : lap === L ? frame.order[focus] : b[lap - L - 1]?.[focus]?.[q] ?? null));
      const band = (lo: number, hi: number, stack: string, opacity: number) => {
        const low = fut(lo);
        const high = fut(hi);
        series.push({ type: "line", data: low, stack, symbol: "none", lineStyle: { opacity: 0 }, silent: true, z: 3, animation: !reduced });
        series.push({
          type: "line",
          data: high.map((h, i) => (h == null || low[i] == null ? null : h - (low[i] as number))),
          stack,
          symbol: "none",
          lineStyle: { opacity: 0 },
          areaStyle: { color: C.flood, opacity },
          silent: true,
          z: 3,
          animation: !reduced,
          animationDuration: 500,
        });
      };
      band(0, 4, "outer", 0.16);
      band(1, 3, "inner", 0.34);
      series.push({
        name: `${replay.drivers[focus].code} median`,
        type: "line",
        data: fut(2),
        symbol: "none",
        lineStyle: { width: 1.8, color: C.flood, type: [4, 4] },
        z: 7,
        silent: true,
        animation: !reduced,
      });
    }

    // events and the cursor, on a carrier series
    // consecutive neutralised laps up to the cursor become one patterned band (lap n spans x n-1..n)
    const areas: object[] = [];
    const track = replay.actual.track;
    for (let lap = 1; lap <= L; lap++) {
      const kind = track[lap - 1];
      if (kind === "green" || (lap > 1 && track[lap - 2] === kind)) continue;
      let end = lap;
      while (end < L && track[end] === kind) end++;
      areas.push([{ xAxis: lap - 1, itemStyle: { color: { image: hatch(kind === "vsc"), repeat: "repeat" } as never, opacity: 0.35 } }, { xAxis: end }]);
    }
    const pitPoints = (replay.actual.pits[replay.drivers[focus].id] ?? []).filter((p) => p <= L);
    series.push({
      type: "line",
      data: [],
      markArea: { silent: true, data: areas },
      markLine: {
        silent: true,
        symbol: "none",
        label: { show: true, formatter: `Lap ${L}`, color: C.flood, fontWeight: 700, position: "insideEndTop" },
        lineStyle: { color: C.flood, width: 1.5, type: "solid" },
        data: [{ xAxis: L }, ...pitPoints.map((p) => ({ xAxis: p, lineStyle: { color: C.faint, type: [2, 3], width: 1 }, label: { show: true, formatter: "pit", color: C.faint, position: "insideStartBottom" } }))],
        animation: false,
      },
    });

    return {
      animationDurationUpdate: reduced ? 0 : 350,
      grid: { left: 36, right: 16, top: 18, bottom: 34 },
      tooltip: { show: false },
      xAxis: {
        type: "category",
        data: laps,
        boundaryGap: false,
        axisLine: { lineStyle: { color: C.edge } },
        axisTick: { show: false },
        axisLabel: { color: C.faint, interval: (i: number) => i % 10 === 0, fontFamily: "inherit" },
        splitLine: { show: true, interval: (i: number) => i % 10 === 0, lineStyle: { color: C.line } },
        name: "lap",
        nameLocation: "end",
        nameTextStyle: { color: C.faint },
      },
      yAxis: {
        type: "value",
        inverse: true,
        min: 1,
        max: D,
        interval: 1,
        axisLine: { show: false },
        axisLabel: { color: C.faint, formatter: (v: number) => (v === 1 || v % 5 === 0 ? `P${v}` : ""), fontFamily: "inherit" },
        splitLine: { lineStyle: { color: C.line, opacity: 0.6 } },
      },
      series,
    };
  }, [replay, frame, focus, contenders, reduced]);

  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      notMerge
      lazyUpdate
      style={{ height, width: "100%" }}
      opts={{ renderer: "svg" }}
      aria-label={`Lap chart: positions by lap, with the forecast for ${replay.drivers[focus].code} from lap ${frame.lap}`}
    />
  );
}

// Pattern tiles for neutralised laps: diagonal hatch for a safety car, dashes for a VSC.
function hatch(vsc: boolean): HTMLCanvasElement | undefined {
  if (typeof document === "undefined") return undefined;
  const c = document.createElement("canvas");
  c.width = c.height = 8;
  const g = c.getContext("2d");
  if (!g) return undefined;
  g.strokeStyle = C.flood;
  g.lineWidth = 1.2;
  g.beginPath();
  if (vsc) {
    g.moveTo(0, 4);
    g.lineTo(4, 4);
  } else {
    g.moveTo(0, 8);
    g.lineTo(8, 0);
  }
  g.stroke();
  return c;
}

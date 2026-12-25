import { themeColors } from "./theme.js";

const ns = "http://www.w3.org/2000/svg";

function node(tag, attrs, text) {
  const el = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (text !== undefined) el.textContent = text;
  return el;
}

export function previewGatePlacement(plot, side, settings) {
  const horizontal = ["North", "South"].includes(side);
  const edge = horizontal ? plot.width : plot.length;
  const width = Math.min(edge - .4, Math.max(.1, Number(settings.width) || .1));
  const margin = Math.min(edge / 2, width / 2 + Math.max(.18, (Number(settings.thickness) || .075) * 2) + .12);
  const fraction = (Number(settings.position) || 0) / 100;
  const along = margin + (edge - 2 * margin) * (["North", "East"].includes(side) ? 1 - fraction : fraction);
  return {
    side, horizontal,
    x: horizontal ? along : side === "East" ? plot.width : 0,
    z: horizontal ? side === "South" ? plot.length : 0 : along,
    start: along - width / 2, end: along + width / 2,
  };
}

export function gateLines(svg, plot, gate, roads = []) {
  const color = themeColors();
  for (const [side, horizontal, line, edge] of [["North", true, 0, plot.width],
    ["South", true, plot.length, plot.width], ["West", false, 0, plot.length], ["East", false, plot.width, plot.length]]) {
    function segment(start, end, props) {
      svg.append(node("line", { x1: horizontal ? start : line, y1: horizontal ? line : start,
        x2: horizontal ? end : line, y2: horizontal ? line : end, ...props }));
    }
    if (roads.includes(side)) segment(0, edge, { stroke: color("drawing-road"), "stroke-width": .48 });
    if (side === gate.side) {
      segment(0, gate.start, { stroke: color("drawing-outline"), "stroke-width": .10 });
      segment(gate.end, edge, { stroke: color("drawing-outline"), "stroke-width": .10 });
      segment(gate.start, gate.end, { stroke: color("accent-ink"), "stroke-width": .24, "stroke-dasharray": ".35 .12" });
    } else segment(0, edge, { stroke: color("drawing-outline"), "stroke-width": .10 });
  }
}

export function gatePlotPreview(plan, settings, side, roads, onPosition) {
  const color = themeColors();
  const { plot, footprint, garage, entrance } = plan;
  const pad = Math.max(1.5, Math.min(plot.width, plot.length) * .105);
  const svg = node("svg", { viewBox: [-pad, -pad, plot.width + 2 * pad, plot.length + 2 * pad].join(" "),
    role: "img", "aria-label": side + " gate plot preview. Click the selected boundary to reposition the gate." });
  const rect = (r, fill) => svg.append(node("rect", { x: r.x, y: r.z, width: r.width, height: r.length, fill }));
  rect({ x: 0, z: 0, width: plot.width, length: plot.length }, color("drawing-plot"));
  rect(footprint, color("accent-soft"));
  garage.forEach(bay => rect(bay, color("viewport")));
  if (plan.garden) rect(plan.garden, "#a7b797");
  const gate = previewGatePlacement(plot, side, settings);
  gateLines(svg, plot, gate, roads);
  const [x, z] = entrance;
  svg.append(node("circle", { cx: x, cy: z, r: pad * .2, fill: "#2e674f" }));
  const marker = node("circle", { cx: gate.x, cy: gate.z, r: pad * .37, fill: color("accent-ink") });
  svg.append(marker);
  const font = pad * .48;
  for (const [label, x, y] of [["↑ N", plot.width / 2, -.4 * pad], ["S", plot.width / 2, plot.length + .68 * pad],
    ["W", -.57 * pad, plot.length / 2], ["E", plot.width + .58 * pad, plot.length / 2]]) {
    svg.append(node("text", { x, y, "font-size": font, "text-anchor": "middle", fill: color("text") }, label));
  }
  function currentPosition(event, projectToEdge = false) {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const isHorizontal = gate.horizontal;
    const along = isHorizontal ? point.x : point.y;
    const normal = isHorizontal ? point.y : point.x;
    const actual = isHorizontal ? gate.z : gate.x;
    if (!projectToEdge && Math.abs(normal - actual) > pad) return null;
    const edge = isHorizontal ? plot.width : plot.length;
    const span = gate.end - gate.start;
    const margin = span / 2 + Math.max(.18, settings.thickness * 2) + .12;
    if (2 * margin >= edge) return null;
    let fraction = (along - margin) / (edge - 2 * margin);
    if (["North", "East"].includes(side)) fraction = 1 - fraction;
    return Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  }
  let pointer = null;
  marker.addEventListener("pointerdown", event => {
    pointer = event.pointerId;
    marker.setPointerCapture(pointer);
    event.preventDefault();
  });
  marker.addEventListener("pointermove", event => {
    if (event.pointerId !== pointer) return;
    const position = currentPosition(event, true);
    if (position !== null) {
      const preview = previewGatePlacement(plot, side, { ...settings, position });
      marker.setAttribute("cx", preview.x);
      marker.setAttribute("cy", preview.z);
    }
  });
  marker.addEventListener("pointerup", event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    const position = currentPosition(event, true);
    if (position !== null) onPosition(position);
  });
  marker.addEventListener("pointercancel", () => { pointer = null; });
  svg.addEventListener("click", event => {
    if (event.target === marker) return;
    const position = currentPosition(event);
    if (position !== null) onPosition(position);
  });
  return svg;
}

const materialPalette = [
  ["Timber", [136, 91, 52]], ["Steel", [55, 60, 63]], ["Marble", [225, 225, 222]],
  ["Stone", [162, 149, 132]], ["Brick", [156, 75, 56]], ["Concrete", [128, 130, 122]],
];

export async function localImageSuggestions(blob, kind, schema) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  const n = 64;
  canvas.width = canvas.height = n;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0, n, n);
  bitmap.close();
  const pixels = context.getImageData(0, 0, n, n).data;
  const histogram = new Map();
  let horizontal = 0, vertical = 0;
  function brightness(i) { return pixels[i] * .2126 + pixels[i + 1] * .7152 + pixels[i + 2] * .0722; }
  for (let y = 7; y < n - 7; y++) for (let x = 7; x < n - 7; x++) {
    const i = 4 * (y * n + x);
    if (pixels[i + 3] < 100) continue;
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const weight = brightness(i) > 234 ? .16 : 1;
    const key = rgb.map(channel => channel >> 5).join(",");
    const bin = histogram.get(key) || [0, 0, 0, 0];
    bin[0] += weight;
    rgb.forEach((channel, index) => { bin[index + 1] += channel * weight; });
    histogram.set(key, bin);
    horizontal += Math.abs(brightness(i) - brightness(i + n * 4));
    vertical += Math.abs(brightness(i) - brightness(i + 4));
  }
  if (!histogram.size) throw new Error("This reference contains no visible pixels.");
  const [weight, ...sum] = [...histogram.values()].sort((a, b) => b[0] - a[0])[0];
  const rgb = sum.map(channel => Math.round(channel / weight));
  const distance = color => color.reduce((total, value, index) => total + (value - rgb[index]) ** 2, 0);
  const material = [...materialPalette].sort((a, b) => distance(a[1]) - distance(b[1]))[0][0];
  const suggestion = { color: "#" + rgb.map(channel => channel.toString(16).padStart(2, "0")).join(""), material };
  if (kind === "gate") {
    const ratio = horizontal / Math.max(1, vertical);
    const bg = brightness(0);
    const firstForeground = x => {
      for (let y = 1; y < n - 1; y++) {
        const i = 4 * (y * n + x);
        if (pixels[i + 3] > 80 && Math.abs(brightness(i) - bg) > 40) return y;
      }
      return n;
    };
    const middle = firstForeground(32), left = firstForeground(15), right = firstForeground(48);
    suggestion.shape = middle + 3 < Math.min(left, right) && Math.abs(left - right) < 8 && Math.max(left, right) < 48 ?
      "Arched" : "Rectangular";
    suggestion.style = suggestion.shape === "Arched" ? "Arched" : ratio > 1.22 ? "Modern horizontal" :
      ratio < .82 ? "Vertical slats" : material === "Timber" ? "Wooden" : "Geometric patterned";
    suggestion.pattern = suggestion.style === "Geometric patterned" ? "Diamond" : "None";
  } else if (material === "Marble" && schema.style.options.includes("Marble veins")) suggestion.style = "Marble veins";
  else if (["door", "window"].includes(kind)) suggestion.style = vertical + horizontal > 40000 ?
    (kind === "door" ? "Panelled" : "Grid") : schema.style.default;
  else suggestion.style = schema.style.default;
  return suggestion;
}

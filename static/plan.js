import { gateLines } from "./component-visuals.js";
import { themeColors } from "./theme.js";

const ns = "http://www.w3.org/2000/svg";
const metric = value => String(Number(value.toFixed(4)));


function svgNode(tag, attributes, text) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function drawPlan(plan, index, onRoom, furniture = []) {
  const color = themeColors();
  const food = color("drawing-food");
  const palette = { Bedroom: "#e8edf9", "Master bedroom": "#e8edf9", Kitchen: food,
    Bathroom: "#dcecf3", Office: "#eae4f4", "Living room": "#deeeda", "TV lounge": "#deeeda",
    "Dining room": food };
  const floor = plan.floors[index], roof = !floor;
  const { plot } = plan;
  const fp = plan.floors[index]?.footprint || plan.roof.footprint;
  const margin = Math.max(1.45, Math.min(plot.width, plot.length) * .085);
  const artboard = [-margin, -margin * 1.75, plot.width + 2 * margin, plot.length + margin * 2.95].join(" ");
  const floorTitle = roof ? "Rooftop plan" : floor.name + " plan";
  const accessibleTitle = floor && !/floor$/i.test(floor.name) ? floor.name + " floor plan" : floorTitle;
  const svg = svgNode("svg", { viewBox: artboard, "data-artboard": artboard, role: "img", "aria-label": accessibleTitle });
  function rect(r, fill, stroke = "none", thickness = .06) {
    const element = svgNode("rect", { x: r.x, y: r.z, width: r.width, height: r.length, fill,
      stroke, "stroke-width": thickness });
    svg.append(element);
    return element;
  }
  function line(x, y, x2, y2, stroke = "#334155", width = .12) {
    const element = svgNode("line", { x1: x, y1: y, x2, y2, stroke, "stroke-width": width });
    svg.append(element);
    return element;
  }
  function label(x, z, text, size = .44, color = "#334155", halo = null) {
    const attributes = { x, y: z, "font-size": size, fill: color, "text-anchor": "middle",
      "font-family": "Inter, Segoe UI, sans-serif", "pointer-events": "none" };
    if (halo) Object.assign(attributes, { stroke: halo, "stroke-width": size * .20, "paint-order": "stroke fill" });
    svg.append(svgNode("text", attributes, text));
  }
  rect({ x: -margin, z: -margin * 1.75, width: plot.width + 2 * margin,
    length: plot.length + margin * 2.95 }, color("drawing-paper"));
  const polygon = rect({ x: 0, z: 0, width: plot.width, length: plot.length }, color("drawing-plot"), color("drawing-outline"));
  polygon.setAttribute("stroke-dasharray", ".22 .14");
  const ground = index === (plan.groundIndex ?? 0);
  if (ground && plan.gateLayout) gateLines(svg, plot, plan.gateLayout);
  if (ground && plan.gateLayout?.connection) {
    svg.append(svgNode("polyline", { points: plan.gateLayout.connection.map(p => p.join(",")).join(" "),
      fill: "none", stroke: "#64748b", "stroke-width": .13, "stroke-dasharray": ".22 .16" }));
  }
  if (ground && plan.garden) rect(plan.garden, plan.components.garden.settings.color, "#667c61");
  const surface = floor?.flooring || "roof";
  const plate = rect(fp, plan.components[surface]?.settings.color || (floor ? color("drawing-paper") : color("viewport")), "#334155", .13);
  if (floor) plate.setAttribute("fill-opacity", ".46");
  if (floor) {
    rect(floor.corridor, "#e0e7f0");
    for (const passage of floor.circulation || []) rect(passage, "#e0e7f0");
  }
  for (const [i, spot] of (ground ? plan.garage : []).entries()) {
    rect(spot, "#e7ebf3", "#879387");
    label(spot.x + spot.width / 2, spot.z + spot.length / 2 + .12, "Parking " + (i + 1), Math.min(.34, spot.width / 6));
  }
  if (plan.ramp && (ground || floor?.belowGrade)) {
    const r = plan.ramp;
    rect({ x: r.x, z: Math.min(r.start, r.end), width: r.width, length: r.length }, "#cbd5e1", "#677d78");
    rect(r.bay, "#e2e8f0", "#677d78");
    label(r.x + r.width / 2, (r.start + r.end) / 2, r.direction > 0 ? "Ramp ↓" : "Ramp ↑");
    label(r.x + r.width / 2, r.bay.z + r.bay.length / 2, "Basement parking · " + r.capacity);
  }
  const roomLabels = [];
  for (const room of floor?.rooms || []) {
    const fill = room.openUse && room.openUse !== "None" ? "#deeeda" : (palette[room.kind] || "#eef1f5");
    const shape = rect(room, fill);
    shape.dataset.roomId = room.uid;
    shape.dataset.width = room.width;
    shape.dataset.length = room.length;
    shape.classList.add("room-shape");
    shape.setAttribute("tabindex", "0");
    shape.setAttribute("role", "button");
    const text = room.width + " × " + room.length + " m";
    shape.setAttribute("aria-label", room.name + ", " + text);
    shape.addEventListener("click", () => onRoom(room, shape));
    shape.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onRoom(room, shape); }
    });
    for (const piece of furniture.filter(piece => piece.component === room.uid + ":furniture" ||
      plan.components[piece.component]?.room === room.uid)) {
      const marker = rect({ x: piece.x0, z: piece.z0, width: piece.x1 - piece.x0, length: piece.z1 - piece.z0 },
        plan.components[piece.component]?.settings.color || "#9e8a6d");
      marker.setAttribute("opacity", ".30");
      marker.setAttribute("pointer-events", "none");
    }
    const light = plan.components[room.uid + ":lighting"];
    if (light?.position) svg.append(svgNode("circle", { cx: light.position[0], cy: light.position[2], r: .115,
      fill: light.settings.color, stroke: "#6d6956", "stroke-width": .045, "pointer-events": "none" }));
    const cx = room.x + room.width / 2, middle = room.z + room.length / 2;
    const words = room.name.split(/\s+/);
    const split = Math.ceil(words.length / 2);
    const names = room.name.length > 17 && words.length > 1 ?
      [words.slice(0, split).join(" "), words.slice(split).join(" ")] : [room.name];
    const size = Math.min(.39, (room.width - .21) / Math.max(...names.map(line => line.length * .55), 4),
      (room.length - .18) / (names.length + 2) * .87);
    const quiet = room.length > size * 6 + 1.3 && room.access !== "South" ? room.z + room.length * .72 : middle;
    const center = quiet - (names.length + .7) * size / 2;
    roomLabels.push(() => {
      names.forEach((name, i) => label(cx, center + i * size * 1.13, name, size, "#17212b", fill));
      const dimensions = metric(room.width) + " × " + metric(room.length) + " m";
      label(cx, center + names.length * size * 1.13, dimensions,
        Math.min(size * .94, (room.width - .18) / (dimensions.length * .51)), "#334155", fill);
      label(cx, center + (names.length + 1) * size * 1.13, (room.width * room.length).toFixed(2) + " m²",
        size * .86, "#526177", fill);
    });
  }
  const balcony = floor?.balconyRect;
  if (balcony) {
    rect(balcony, "#dce6f2", plan.components[floor.railing]?.settings.color || "#718377");
    label(balcony.x + balcony.width / 2, balcony.z + .84, "Balcony");
  }
  if (plan.stairs && (floor || plan.roof.open)) {
    const s = plan.stairs;
    rect(s, "#dbe6f2", "#788d7f");
    const start = s.z + (s.reversed ? s.length : 0);
    const end = s.z + (s.reversed ? 0 : s.length);
    const path = s.path || [[s.x + s.width / 2, start, 0], [s.x + s.width / 2, end, 1]];
    const rise = floor?.height || (plan.floors.at(-1)?.height ?? 3);
    for (let i = 1; i < path.length; i++) {
      const [ax, az, ah] = path[i - 1], [bx, bz, bh] = path[i];
      if (bh <= ah) continue;
      const stepCount = Math.max(1, Math.ceil((bh - ah) * rise / (s.maximumRiser || .195)));
      const run = Math.hypot(bx - ax, bz - az);
      const width = (s.lane || s.width) * .46;
      const dx = (bz - az) / run * width, dz = -(bx - ax) / run * width;
      for (let t = 1; t < stepCount; t++) {
        const x = ax + (bx - ax) * t / stepCount, z = az + (bz - az) * t / stepCount;
        line(x - dx, z - dz, x + dx, z + dz, "#a2aec1", .04);
      }
    }
    svg.append(svgNode("polyline", { points: path.map(([x, z]) => x + "," + z).join(" "),
      fill: "none", stroke: "#1d4ed8", "stroke-width": .09 }));
    const [x, z] = path.at(-1), [priorX, priorZ] = path.at(-2);
    const angle = Math.atan2(z - priorZ, x - priorX);
    for (const spread of [-.50, .50]) {
      line(x, z, x - .34 * Math.cos(angle + spread), z - .34 * Math.sin(angle + spread), "#1d4ed8", .085);
    }
    label(path[0][0], path[0][1] + .22, floor?.flight ? "UP" : "DN", .26, "#1d4ed8");
  }
  if (floor && plan.lift) {
    rect(plan.lift, "#d6e2ef", "#5b7367");
    label(plan.lift.x + plan.lift.width / 2, plan.lift.z + .98, "Lift", .36);
  }
  for (const wall of floor?.walls || plan.roof.walls) {
    const xy = (value, offset = 0) => wall.axis === "x" ? [value, wall.line + offset] : [wall.line + offset, value];
    const segment = (a, b, color = "#1e293b", weight = wall.thickness || .14, offset = 0) => {
      if (b > a) line(...xy(a, offset), ...xy(b, offset), color, weight);
    };
    let end = wall.start;
    for (const cut of [...wall.openings].sort((a, b) => a.start - b.start)) {
      segment(end, cut.start);
      if (cut.kind === "window") {
        segment(cut.start, cut.end, "#2563a2", .04, -.04);
        segment(cut.start, cut.end, "#2563a2", .04, .04);
      }
      if (cut.kind === "lift") segment(cut.start, cut.end, "#607185", .09);
      if (cut.kind === "door") {
        const settings = plan.components[cut.component]?.settings;
        if (settings?.mechanism === "Sliding") segment(cut.start, cut.end, "#475569", .06, .055);
        else {
          const outward = settings?.direction === "Outward" ? -1 : 1;
          const sign = (cut.hingeSign ?? 1) * outward;
          const swing = cut.end - cut.start;
          const [x, z] = xy(cut.start);
          const [a, b] = xy(cut.start, sign * swing);
          const [c, d] = xy(cut.end);
          line(x, z, a, b, "#64748b", .045);
          const clockwise = wall.axis === "x" ? sign < 0 : sign > 0;
          svg.append(svgNode("path", { d: "M " + a + " " + b + " A " + swing + " " + swing +
            " 0 0 " + Number(clockwise) + " " + c + " " + d, fill: "none", stroke: "#64748b", "stroke-width": .035 }));
        }
      }
      end = cut.end;
    }
    segment(end, wall.end);
  }
  roomLabels.forEach(draw => draw());
  if (roof) label(fp.x + fp.width / 2, fp.z + fp.length / 2, plan.roof.open ? "Roof terrace" : "Closed roof", .65);
  if (ground && plan.gateLayout) {
    const gate = plan.gateLayout;
    label(gate.x - gate.inward[0] * .38, gate.z - gate.inward[1] * .38 + .11, "Main gate", .26, "#1d4ed8");
    const [x, z, dx, dz] = plan.entrance;
    const from = [x - dx * .52, z - dz * .52];
    line(...from, x - dx * .13, z - dz * .13, "#1d4ed8", .085);
    label(x - dx * .48 + dz * .72, z - dz * .48 - dx * .72, "Entry", .26, "#1d4ed8", "#fff");
  }
  const titleSize = Math.min(.58, plot.width / Math.max(10, floorTitle.length * .51));
  label(plot.width / 2, -margin * 1.11, floorTitle, titleSize, "#17212b");
  line(0, -.54, plot.width, -.54, "#526177", .035);
  for (const x of [0, plot.width]) line(x - .09, -.43, x + .09, -.65, "#526177", .045);
  label(plot.width / 2, -.66, metric(plot.width) + " m", .32);
  const lengthLabel = svgNode("text", { x: -.83, y: plot.length / 2, "font-size": .32, fill: "#334155",
    "text-anchor": "middle", transform: "rotate(-90 -.83 " + plot.length / 2 + ")", "font-family": "Segoe UI, sans-serif" },
    metric(plot.length) + " m");
  svg.append(lengthLabel);
  line(-.56, 0, -.56, plot.length, "#526177", .035);
  for (const z of [0, plot.length]) line(-.67, z - .09, -.45, z + .09, "#526177", .045);
  label(plot.width / 2, -.15, "N", .29);
  label(plot.width * .91, plot.length + .39, "S", .29);
  label(-.3, plot.length / 2, "W", .29);
  label(plot.width + .36, plot.length / 2, "E", .29);
  const legend = "Blue lines: windows and stair direction  /  Arc: hinged door";
  label(plot.width / 2, plot.length + margin * .64, legend, Math.min(.29, plot.width / 32));
  const categories = [["Living", "#deeeda"], ["Sleep", "#e8edf9"], ["Bath", "#dcecf3"], ["Kitchen", food]];
  const cell = Math.min(2.0, plot.width / 4);
  categories.forEach(([name, color], index) => {
    const x = plot.width / 2 + (index - 1.5) * cell, z = plot.length + margin * .96;
    rect({ x: x - cell * .46, z: z - .18, width: .22, length: .18 }, color, "#a7b7c9", .025);
    label(x + .09, z, name, Math.min(.26, cell / 5));
  });
  return svg;
}

export async function planImage(svg) {
  const copy = svg.cloneNode(true);
  copy.setAttribute("viewBox", copy.dataset.artboard || copy.getAttribute("viewBox"));
  const [, , width, height] = copy.getAttribute("viewBox").split(" ").map(Number);
  const scale = 2800 / Math.max(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  copy.setAttribute("width", canvas.width);
  copy.setAttribute("height", canvas.height);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    canvas.getContext("2d").drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) :
      reject(new Error("The browser could not export this plan.")), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}

export function planViewport(svg) {
  const original = svg.dataset.artboard.split(" ").map(Number);
  let box = [...original], drag;
  const draw = () => svg.setAttribute("viewBox", box.join(" "));
  const zoom = factor => {
    const next = Math.min(1.35, Math.max(.16, box[2] / original[2] * factor));
    const width = original[2] * next, height = original[3] * next;
    box = [box[0] + (box[2] - width) / 2, box[1] + (box[3] - height) / 2, width, height];
    draw();
  };
  svg.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.target.closest(".room-shape")) return;
    svg.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY, origin: [...box] };
  });
  svg.addEventListener("pointermove", event => {
    if (!drag) return;
    const rect = svg.getBoundingClientRect(), factor = Math.max(box[2] / rect.width, box[3] / rect.height);
    box[0] = drag.origin[0] - (event.clientX - drag.x) * factor;
    box[1] = drag.origin[1] - (event.clientY - drag.y) * factor;
    draw();
  });
  svg.addEventListener("lostpointercapture", () => { drag = null; });
  svg.addEventListener("wheel", event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoom(event.deltaY > 0 ? 1.18 : .85);
  }, { passive: false });
  return { zoom, reset() { box = [...original]; draw(); } };
}

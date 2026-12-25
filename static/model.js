import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { frameOrbit } from "./orbit-frame.js";
import { buildGuidedRoute, stairPoints } from "./guided-route.js";
import { GuidedPlayer } from "./guided-player.js";
import { makeGate } from "./gate.js";
import { surfaceChannels } from "./architectural-surface.js";
import { themeColors } from "./theme.js";

const theme = themeColors();

const studioLighting = {
  day: [theme("viewport-day"), 2.18, 1.68, .44, 0, "#fff3e4"],
  evening: [theme("viewport-evening"), 1.30, 1.19, .26, .32, "#ffd8b3"],
  night: [theme("viewport-night"), .38, .80, .12, .65, "#d6e2ff"],
};
const slab = .18;
const radius = .21;
const coarse = matchMedia("(pointer: coarse)").matches;
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
const within = (x, z, r, inset = 0) => x >= r.x + inset && x <= r.x + r.width - inset &&
  z >= r.z + inset && z <= r.z + r.length - inset;

function box(parts, material, x, y, z, w, h, d) {
  if (Math.min(w, h, d) < .006) return;
  const geometry = new T.BoxGeometry(w, h, d).translate(x, y, z);
  if (material.map?.userData.tile) {
    const uv = geometry.attributes.uv;
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    faces.forEach(([u, v], face) => {
      for (let vertex = 4 * face; vertex < 4 * face + 4; vertex++) {
        const repeat = material.map.userData.repeat ?? 2.4;
        uv.setXY(vertex, uv.getX(vertex) * u / repeat, uv.getY(vertex) * v / repeat);
      }
    });
  }
  parts.push({ material, component: parts.component, geometry });
}

function mount(parent, parts, name) {
  const output = new T.Group();
  output.name = name;
  const buckets = new Map();
  for (const part of parts) {
    if (!buckets.has(part.material)) buckets.set(part.material, []);
    buckets.get(part.material).push(part);
  }
  for (const [material, entries] of buckets) {
    const mesh = new T.Mesh(mergeGeometries(entries.map(part => part.geometry)), material);
    mesh.userData.components = entries.map(part => part.component || "");
    if (entries.some(part => part.geometry.index.count !== 36 || part.geometry.attributes.position.count !== 24)) {
      let face = 0, vertex = 0;
      mesh.userData.partRanges = entries.map(({ geometry }) => {
        face += geometry.index.count / 3;
        vertex += geometry.attributes.position.count;
        return [face, vertex];
      });
    }
    entries.forEach(part => part.geometry.dispose());
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
    output.add(mesh);
  }
  parent.add(output);
  return output;
}

function sculpt(parts, material, geometry, x, y, z) {
  parts.push({ material, component: parts.component, geometry: geometry.translate(x, y, z) });
}

function environmentTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [stop, color] of [[0, "#7394ba"], [.35, "#b1c9e3"], [.49, "#eaf2fc"], [.58, "#9faebf"], [1, "#4b586c"]]) gradient.addColorStop(stop, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const sun = ctx.createRadialGradient(69, 42, 1, 69, 42, 18);
  sun.addColorStop(0, "#fff8ec");
  sun.addColorStop(1, "#fff8ec00");
  ctx.fillStyle = sun;
  ctx.fillRect(51, 24, 36, 36);
  const texture = new T.CanvasTexture(canvas);
  texture.mapping = T.EquirectangularReflectionMapping;
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

function studioGroundTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  const pixels = context.createImageData(canvas.width, canvas.height);
  const { r, g, b } = new T.Color(theme("viewport-ground")).getRGB({}, T.SRGBColorSpace);
  for (let index = 0; index < pixels.data.length; index += 4) {
    const variation = ((index * 1103515245 >>> 16) % 13) - 6;
    pixels.data.set([r * 255 + variation, g * 255 + variation, b * 255 + variation, 255], index);
  }
  context.putImageData(pixels, 0, 0);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function makeWall(parts, wall, height, finish, mats, details) {
  parts.component = wall.component;
  function span(a, b, low, high, material = finish, thickness = wall.thickness ?? .14) {
    const mid = (a + b) / 2, y = (low + high) / 2;
    if (wall.axis === "x") box(parts, material, mid, y, wall.line, b - a, high - low, thickness);
    else box(parts, material, wall.line, y, mid, thickness, high - low, b - a);
  }
  let end = wall.start;
  for (const cut of [...wall.openings].sort((a, b) => a.start - b.start)) {
    span(end, cut.start, 0, height);
    span(cut.start, cut.end, 0, cut.bottom);
    span(cut.start, cut.end, cut.top, height);
    if (cut.kind === "gap") {
      end = cut.end;
      continue;
    }
    const window = cut.kind === "window";
    parts.component = cut.component || wall.component;
    const design = details?.items[cut.component]?.settings;
    const frame = window && design ? details.frame(cut.component) : mats.frame;
    const arched = design?.shape === "Arched";
    const rise = arched ? Math.min((cut.top - cut.bottom) * .26, (cut.end - cut.start) * .40,
      window ? .45 : cut.top - 1.79) : 0;
    const topAt = fraction => cut.top - rise * (1 - Math.sqrt(Math.max(0, 1 - (2 * fraction - 1) ** 2)));
    const pieces = arched ? 12 : 1;
    const border = window ? design?.frameWidth ?? .055 : .055;
    const glass = window ? (design ? details.finish(cut.component, mats.glass,
      { transparent: true, opacity: { Clear: .55, Frosted: .88, Tinted: .68 }[design.glazing] ?? .55,
        ...(design.glazing === "Frosted" ? { roughness: .75 } : {}), depthWrite: false }) : mats.glass) : mats.steel;
    for (let i = 0; i < pieces; i++) {
      const a = cut.start + (cut.end - cut.start) * i / pieces;
      const b = cut.start + (cut.end - cut.start) * (i + 1) / pieces;
      const top = topAt((i + .5) / pieces);
      span(a, b, top, cut.top);
      if (window || cut.kind === "lift") span(Math.max(a, cut.start + border), Math.min(b, cut.end - border),
        cut.bottom + .05, top - .04, glass, design?.openingStyle === "Sliding" && i >= pieces / 2 ? .083 : .055);
      span(a, b, top - border, top, frame, .175);
    }
    span(cut.start, cut.start + border, cut.bottom, topAt(0), frame, .175);
    span(cut.end - border, cut.end, cut.bottom, topAt(1), frame, .175);
    if (window) {
      span(cut.start, cut.end, cut.bottom, cut.bottom + .065, frame, .175);
      if (wall.style === "outside") {
        span(cut.start - .08, cut.end + .08, cut.bottom - .055, cut.bottom + .015, mats.white, .27);
      }
      if (design?.style !== "Picture" || design?.openingStyle !== "Fixed") {
        const middle = (cut.start + cut.end) / 2;
        span(middle - .025, middle + .025, cut.bottom, cut.top, frame, .095);
      }
      if (design?.style === "Grid") {
        const middle = (cut.bottom + cut.top) / 2;
        span(cut.start, cut.end, middle - .022, middle + .022, frame, .095);
      }
      if (design?.openingStyle === "Casement") {
        const handle = cut.end - .14, y = (cut.bottom + cut.top) / 2;
        span(handle - .019, handle + .019, y - .08, y + .08, mats.steel, .18);
      }
      if (design?.openingStyle === "Sliding") span(cut.start + .04, cut.end - .04,
        cut.bottom + .07, cut.bottom + .10, frame, .15);
    }
    if (cut.kind === "door") {
      const length = cut.end - cut.start - .12;
      const hinge = cut.start + .06;
      if (design && details?.actors) {
        const t = design.thickness;
        const wood = details.finish(cut.component, mats.wood);
        const count = design.panels === "Double" ? 2 : 1;
        const leaf = length / count;
        const sign = (cut.hingeSign ?? 1) * (design.direction === "Outward" ? -1 : 1);
        for (let panel = 0; panel < count; panel++) {
          const leafParts = [];
          leafParts.component = cut.component;
          const left = panel === 0;
          const h = topAt(.5) - .12;
          for (let i = 0; i < pieces; i++) {
            const fraction = (i + .5) / pieces;
            const top = topAt(left ? fraction / count : 1 - fraction / count) - .12;
            box(leafParts, design.style === "Glazed" ? mats.glass : wood, fraction * leaf, top / 2, 0,
              leaf / pieces + .002, top, t);
          }
          if (design.style === "Panelled" || design.style === "Glazed") for (const y of [h * .25, h * .69]) {
            box(leafParts, design.style === "Glazed" ? wood : mats.frame, leaf / 2, y, t / 2, leaf * .72,
              design.style === "Glazed" ? .06 : h * .27, .009);
          }
          box(leafParts, mats.steel, leaf - .10, .96, t / 2, .09, .032, .062);
          const axis = left ? hinge : hinge + length;
          const pivot = new T.Group();
          pivot.userData.component = cut.component;
          pivot.userData.wallDoor = wall.style === "outside" ? "outside" : "inside";
          pivot.name = details.items[cut.component].name;
          pivot.position.set(wall.axis === "x" ? axis : wall.line, 0, wall.axis === "x" ? wall.line : axis);
          const base = (wall.axis === "x" ? 0 : -Math.PI / 2) + (left ? 0 : Math.PI);
          const delta = (wall.axis === "x" ? -sign : sign) * (left ? 1 : -1) * Math.PI / 2;
          const sliding = design.mechanism === "Sliding";
          const slide = (count === 1 ? cut.slideDirection : left ? -1 : 1) * (leaf + .055);
          pivot.rotation.y = base;
          mount(pivot, leafParts, "Door leaf");
          details.root.add(pivot);
          details.actors.push({ id: cut.component, x: pivot.position.x, z: pivot.position.z,
            aperture: { axis: wall.axis, line: wall.line, start: cut.start, end: cut.end },
            level: details.level, fraction: 0, open: v => {
              if (sliding) pivot.position[wall.axis === "x" ? "x" : "z"] = axis + slide * v;
              else pivot.rotation.y = base + delta * v;
            } });
          const proxy = details.doorSolids;
          if (sliding) {
            const position = axis + slide + (left ? 1 : -1) * leaf / 2;
            if (wall.axis === "x") box(proxy, wood, position, h / 2, wall.line, leaf, h, t);
            else box(proxy, wood, wall.line, h / 2, position, t, h, leaf);
          } else if (wall.axis === "x") box(proxy, wood, axis, h / 2, wall.line + sign * leaf / 2, t, h, leaf);
          else box(proxy, wood, wall.line + sign * leaf / 2, h / 2, axis, leaf, h, t);
        }
      } else if (wall.axis === "x") box(parts, mats.wood, hinge, .99, wall.line + length / 2, .043, 1.98, length);
      else box(parts, mats.wood, wall.line + length / 2, .99, hinge, length, 1.98, .043);
    }
    end = cut.end;
    parts.component = wall.component;
  }
  span(end, wall.end, 0, height);
}

function plate(parts, r, material, y = 0, thickness = slab) {
  box(parts, material, r.x + r.width / 2, y - thickness / 2, r.z + r.length / 2, r.width, thickness, r.length);
}

function splitPlate(parts, r, hole, material, thickness) {
  if (!hole) { plate(parts, r, material, 0, thickness); return; }
  const bottom = hole.z + hole.length;
  const right = hole.x + hole.width;
  plate(parts, { ...r, length: hole.z - r.z }, material, 0, thickness);
  plate(parts, { ...r, z: bottom, length: r.z + r.length - bottom }, material, 0, thickness);
  plate(parts, { x: r.x, z: hole.z, width: hole.x - r.x, length: hole.length }, material, 0, thickness);
  plate(parts, { x: right, z: hole.z, width: r.x + r.width - right, length: hole.length }, material, 0, thickness);
}

function rails(parts, r, material, closed = false, design = { height: .96, thickness: .07, style: "Solid" }) {
  const { height, thickness, style } = design;
  function edge(x, z, length, alongX) {
    const bar = style === "Vertical bars", section = bar ? .055 : height;
    box(parts, material, x, height - section / 2, z, alongX ? length : thickness, section, alongX ? thickness : length);
    if (bar) for (let d = -length / 2 + .05; d < length / 2; d += .105) {
      box(parts, material, x + (alongX ? d : 0), height / 2, z + (alongX ? 0 : d), thickness * .68, height, thickness * .68);
    }
  }
  for (const x of [r.x, r.x + r.width]) edge(x, r.z + r.length / 2, r.length, false);
  for (const z of closed ? [r.z, r.z + r.length] : [r.z + r.length]) {
    edge(r.x + r.width / 2, z, r.width, true);
  }
}

function furnishForAccess(parts, room, materials) {
  if (room.access !== "North" && room.access !== "South") {
    furnish(parts, room, materials);
    return;
  }
  const north = room.access === "North";
  const start = parts.length;
  furnish(parts, { ...room, x: 0, z: 0, width: room.length, length: room.width, side: "East" }, materials);
  for (let i = start; i < parts.length; i++) {
    parts[i].geometry.rotateY(north ? -Math.PI / 2 : Math.PI / 2)
      .translate(room.x + (north ? room.width : 0), 0, room.z + (north ? 0 : room.length));
  }
}

function furnish(parts, room, m) {
  if (!room.furniture || ["Bedroom", "Master bedroom"].includes(room.kind)) return;
  const { x, z, width: w, length: d, kind } = room;
  const center = x + w / 2, side = room.side === "East" ? 1 : -1;
  const far = x + (side === 1 ? w - .49 : .49);
  if (room.openUse && room.openUse !== "None") {
    const counter = room.openUse !== "Lounge and dining";
    const back = z + d - .65;
    if (counter) {
      box(parts, m.wood, far, .42, z + .64, .58, .84, 1.06);
      box(parts, m.white, far, .88, z + .64, .64, .08, 1.12);
      box(parts, m.steel, far, .93, z + .42, .42, .028, .41);
      box(parts, m.dark, far, .93, z + .87, .40, .034, .29);
    }
    box(parts, m.fabric, far, .34, back, .66, .60, .98);
    box(parts, m.fabric, far + side * .24, .72, back, .16, .54, .98);
    if (room.openUse.endsWith("dining") && w >= 2.00) {
      box(parts, m.wood, far - side * .37, .70, back, .38, .075, .61);
      box(parts, m.steel, far - side * .49, .34, back, .05, .68, .05);
    }
  } else if (kind === "Bathroom") {
    box(parts, m.white, center, .24, z + .41, .43, .45, .62);
    box(parts, m.white, far, .82, z + d - .45, .48, .19, .54);
    box(parts, m.steel, far, .95, z + d - .55, .08, .24, .08);
    box(parts, m.mirror, far + side * .24, 1.29, z + d - .45, .028, .45, .46);
  } else if (["Kitchen", "Storage", "Laundry", "Shop"].includes(kind)) {
    box(parts, m.wood, far, .42, z + d / 2, .61, .84, Math.min(d - .32, 2.8));
    box(parts, m.white, far, .88, z + d / 2, .69, .08, Math.min(d - .26, 2.9));
    if (kind === "Kitchen") {
      box(parts, m.steel, far, .93, z + d / 2, .46, .025, .52);
      if (d > 2.65) {
        const end = z + d / 2 + .87;
        box(parts, m.dark, far, .94, end, .47, .035, .56);
        for (const offset of [-.17, .17]) box(parts, m.steel, far, .964, end + offset, .24, .012, .15);
      }
      if (d > 3.45) {
        box(parts, m.steel, far, .9, z + d - .37, .62, 1.8, .55);
        box(parts, m.dark, far - side * .32, 1.07, z + d - .48, .024, .28, .027);
      }
    }
  } else if (["Living room", "TV lounge", "Drawing room", "Home theater"].includes(kind)) {
    box(parts, m.fabric, far, .34, z + d / 2, .71, .6, Math.min(d - .3, 2.5));
    box(parts, m.fabric, far + side * .24, .75, z + d / 2, .19, .58, Math.min(d - .3, 2.5));
    for (const offset of [-.29, .29]) box(parts, m.linen, far + side * .11, .72, z + d / 2 + offset, .24, .35, .32);
    if (w > 2.8) box(parts, m.wood, center, .27, z + d / 2, .62, .54, Math.min(1.1, d - .36));
    if (["TV lounge", "Home theater"].includes(kind) && d > 2.5 && w > 2.8) {
      box(parts, m.wood, center, .29, z + .23, .96, .46, .35);
      box(parts, m.dark, center, .77, z + .22, .9, .48, .046);
    }
  } else if (kind === "Dining room" && w > 2.6 && d > 2.8) {
    const count = (room.diningSeats || 4) / 2;
    const tableLength = .28 + count * .49, diningZ = z + d * .35;
    box(parts, m.wood, center, .71, diningZ, .91, .09, tableLength);
    box(parts, m.wood, center, .34, diningZ, .19, .68, .28);
    for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
      const seat = diningZ + (i - (count - 1) / 2) * .49;
      box(parts, m.fabric, center + side * .64, .42, seat, .4, .49, .43);
      box(parts, m.wood, center + side * .80, .67, seat, .07, .52, .43);
    }
  } else {
    box(parts, m.wood, center, .74, z + .49, Math.min(w - .3, 1.5), .1, .66);
    for (const offset of [-.37, .37]) box(parts, m.steel, center + offset, .36, z + .49, .08, .72, .48);
    if (d > 1.85) box(parts, m.fabric, center, .28, z + 1.27, .48, .55, .48);
    if (kind === "Office") box(parts, m.dark, center, .93, z + .33, .39, .29, .048);
  }
}

function solidFootprints(parts) {
  return parts.flatMap(({ geometry, component }) => {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    return max.y > .055 && min.y < 1.76 ? [{ x0: min.x, x1: max.x, z0: min.z, z1: max.z, component }] : [];
  });
}

function surfaceTexture(design) {
  const defaults = { Marble: "Marble veins", Brick: "Coursed", Timber: "Boards", Ceramic: "Tiles", Stone: "Stone",
    Concrete: "Concrete", Cement: "Concrete", Plaster: "Concrete", Composite: "Boards" };
  const supported = ["Marble veins", "Coursed", "Tiles", "Boards", "Standing seam", "Pavers", "Wallpaper", "Carpet"];
  const style = design.material === "Marble" && design.style === "Tiles" ? "Marble veins" :
    supported.includes(design.style) ? design.style : defaults[design.material];
  if (!style) return null;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  context.fillStyle = design.color;
  context.fillRect(0, 0, 128, 128);
  let seed = 3815;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  if (style === "Marble veins") {
    for (let row = -64; row < 192; row += 26) {
      context.strokeStyle = "#70828455";
      context.lineWidth = 1.35;
      context.beginPath();
      context.moveTo(-10, row);
      context.bezierCurveTo(25, row - 14, 53, row + 28, 83, row + 5);
      context.bezierCurveTo(101, row - 10, 122, row + 16, 140, row + 3);
      context.stroke();
    }
  } else if (style === "Wallpaper") {
    context.fillStyle = "#fff7e74d";
    for (let y = 8; y < 128; y += 16) for (let x = 8; x < 128; x += 16) {
      context.beginPath(); context.ellipse(x + ((y - 8) % 32 ? 7 : 0), y, 2, 4, .6, 0, Math.PI * 2); context.fill();
    }
  } else if (style === "Boards") {
    for (let i = 0; i < 260; i++) {
      const x = random() * 128, y = random() * 128;
      context.strokeStyle = i % 3 ? "#49292327" : "#fff5d13e";
      context.lineWidth = .3 + random();
      context.beginPath();
      context.moveTo(x, y);
      context.bezierCurveTo(x + 11, y - 2, x + 21, y + 3, x + 38 + random() * 55, y + 1);
      context.stroke();
    }
    context.fillStyle = "#432e2845";
    for (let y = 0; y < 128; y += 25) context.fillRect(0, y, 128, 1);
  } else if (style === "Stone") {
    const rows = [0, 22, 49, 79, 104, 128];
    context.fillStyle = "#b5aa95";
    context.fillRect(0, 0, 128, 128);
    for (let i = 0; i < rows.length - 1; i++) {
      const start = i % 2 === 0 ? -20 : 0;
      let x = start;
      while (x < 128) {
        const w = 20 + random() * 32;
        const h = rows[i + 1] - rows[i];
        const brightness = .78 + random() * .27;
        const color = new T.Color(design.color).multiplyScalar(brightness).getStyle();
        context.fillStyle = color;
        context.fillRect(x + 1, rows[i] + 1, w - 1.5, h - 1.5);
        context.fillStyle = "#fff9df38";
        context.fillRect(x + 2, rows[i] + 1, w - 3, 1);
        x += w;
      }
    }
    for (let i = 0; i < 800; i++) {
      context.fillStyle = i % 2 ? "#52443230" : "#fff4dd45";
      context.fillRect(random() * 128, random() * 128, 1 + random() * 2, 1);
    }
  } else if (["Concrete", "Carpet"].includes(style)) {
    for (let i = 0; i < 870; i++) {
      context.fillStyle = i % 2 ? "#332f290e" : "#ffffff17";
      context.fillRect(random() * 128, random() * 128, 1 + random() * 2, 1 + random() * 2);
    }
  } else {
    context.strokeStyle = "#292f3050";
    context.lineWidth = 1.1;
    const row = style === "Coursed" ? 16 : 32;
    for (let y = 0; y < 128; y += row) {
      if (style !== "Standing seam") {
        context.beginPath(); context.moveTo(0, y); context.lineTo(128, y); context.stroke();
      }
      for (let x = (style === "Coursed" && y % 32 ? 16 : 0); x < 128; x += 32) {
        context.beginPath(); context.moveTo(x, y); context.lineTo(x, y + row); context.stroke();
      }
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.userData.tile = true;
  if (design.tileSize && ["Tiles", "Marble veins", "Pavers"].includes(style)) texture.userData.repeat = design.tileSize * 4;
  return texture;
}

function fitFurniture(parts, room, config, material) {
  if (!parts.length) return;
  const shrink = config.style === "Compact" ? .81 : config.style === "Minimal" ? .68 : 1;
  const size = config.scale * shrink / 100;
  const angle = config.rotation * Math.PI / 180;
  const x = room.x + room.width / 2, z = room.z + room.length / 2;
  const combined = new T.Box3();
  for (const part of parts) {
    part.geometry.translate(-x, 0, -z).rotateY(angle).scale(size, size, size).translate(x, 0, z);
    part.geometry.computeBoundingBox();
    combined.union(part.geometry.boundingBox);
  }
  const roomSize = combined.getSize(new T.Vector3());
  const fit = Math.min(1, (room.width - .32) / roomSize.x, (room.length - .32) / roomSize.z);
  const center = combined.getCenter(new T.Vector3());
  const wantedX = clamp(center.x + config.offsetX, room.x + .16 + roomSize.x * fit / 2,
    room.x + room.width - .16 - roomSize.x * fit / 2);
  const wantedZ = clamp(center.z + config.offsetZ, room.z + .16 + roomSize.z * fit / 2,
    room.z + room.length - .16 - roomSize.z * fit / 2);
  for (const part of parts) {
    part.geometry.translate(-center.x, 0, -center.z).scale(fit, fit, fit).translate(wantedX, 0, wantedZ);
    if (material && part.material.name !== "White fixtures") part.material = material;
  }
}

function furnishObject(array, id, item, finish, mats) {
  const s = item.settings;
  const parts = [];
  parts.component = id;
  const wood = finish(id, mats.wood);
  const hardware = s.style === "Metal legs" ? mats.steel : wood;
  const { width: w, length: l, height: h } = s;
  const narrow = s.style === "Rounded edge" ? .92 : 1;
  const add = (material, x, y, z, width, height, depth) => box(parts, material, x, y, z, width, height, depth);
  if (["Cupboard", "Wardrobe", "Kitchen cabinet"].includes(item.asset)) {
    add(wood, 0, h / 2, 0, w * narrow, h, l * .95);
    for (const offset of [-.20, .20]) add(mats.steel, w * offset, h * .55, l * .48, .06, .035, .035);
    if (item.asset === "Kitchen cabinet") add(mats.white, 0, h - .032, 0, w, .064, l);
  } else if (item.asset === "Bed") {
    add(wood, 0, h * .22, 0, w * narrow, h * .4, l);
    add(mats.fabric, 0, h * .52, 0, w * narrow, h * .24, l * .94);
    add(wood, 0, h / 2, -l * .47, w, h, l * .06);
    add(mats.white, 0, h * .68, -l * .31, w * .72, h * .12, l * .22);
  } else if (["Chair", "Sofa", "Outdoor seating"].includes(item.asset)) {
    add(wood, 0, h * .48, 0, w * narrow, h * .15, l);
    add(wood, 0, h * .73, -l * .43, w * narrow, h * .54, l * .14);
    if (item.asset === "Sofa") for (const sign of [-1, 1]) {
      add(wood, sign * w * .43, h * .57, 0, w * .14, h * .33, l * .89);
    }
  } else if (item.asset === "Bathroom sink") {
    add(wood, 0, h * .40, 0, w * .57, h * .80, l * .69);
    add(mats.white, 0, h * .91, 0, w, h * .18, l);
    add(mats.steel, 0, h * .98, -l * .35, .045, .04, .08);
  } else {
    add(wood, 0, h * .95, 0, w * narrow, h * .10, l * narrow);
  }
  if (!["Cupboard", "Wardrobe", "Kitchen cabinet", "Bathroom sink"].includes(item.asset)) {
    for (const x of [-w * .35, w * .35]) for (const z of [-l * .32, l * .32]) {
      const leg = ["Chair", "Sofa", "Outdoor seating", "Bed"].includes(item.asset) ? h * .45 : h * .91;
      add(hardware, x, leg / 2, z, .055, leg, .055);
    }
  }
  for (const part of parts) part.geometry.rotateY(s.rotation * Math.PI / 180).translate(item.position[0], 0, item.position[2]);
  array.push(...parts);
}

function parkedCar(parts, centerX, centerZ, width, length, y, m) {
  box(parts, m.steel, centerX, y + .42, centerZ, width, .46, length);
  box(parts, m.dark, centerX, y + .79, centerZ + .15, width * .83, .4, length * .54);
  box(parts, m.steel, centerX, y + .99, centerZ + .18, width * .85, .07, length * .49);
  for (const edge of [-1, 1]) for (const axle of [-1, 1]) {
    const x = centerX + edge * width * .46, z = centerZ + axle * length * .31;
    sculpt(parts, m.rubber, new T.CylinderGeometry(.25, .25, .21, 12).rotateZ(Math.PI / 2), x, y + .235, z);
    sculpt(parts, m.steel, new T.CylinderGeometry(.145, .145, .025, 10).rotateZ(Math.PI / 2), x + edge * .11, y + .235, z);
    box(parts, axle === -1 ? m.lamp : m.linen, centerX + edge * width * .33, y + .49, centerZ + axle * length * .497, .22, .105, .044);
  }
}

function elevation(parts, wall, floor, palette, front) {
  const { footprint: fp, ceiling } = floor;
  const horizontal = wall.axis === "x";
  const outward = horizontal ? (wall.line === fp.z ? -1 : 1) : (wall.line === fp.x ? -1 : 1);
  const side = horizontal ? (outward < 0 ? "North" : "South") : (outward < 0 ? "West" : "East");
  const width = wall.end - wall.start;
  const mid = (wall.start + wall.end) / 2;
  const edge = wall.thickness / 2;
  const append = (mat, center, y, w, h, depth, setback) => {
    const face = wall.line + outward * (edge + setback);
    if (horizontal) box(parts, mat, center, y, face, w, h, depth);
    else box(parts, mat, face, y, center, depth, h, w);
  };
  const prominent = side === front;
  append(palette.dark, mid, ceiling - .02, width + .04, .14, .13, .05);
  append(palette.concrete, mid, ceiling + .06, width + .15, .12, prominent ? .43 : .25, prominent ? .14 : .08);
  const cuts = [...wall.openings].sort((a, b) => a.start - b.start);
  const clear = [];
  let tail = wall.start;
  for (const cut of cuts) {
    clear.push([tail, cut.start]);
    tail = cut.end;
    if (cut.kind === "window") {
      append(palette.dark, (cut.start + cut.end) / 2, cut.top + .05, cut.end - cut.start + .22, .075, .18, .052);
      append(palette.concrete, (cut.start + cut.end) / 2, cut.bottom - .035, cut.end - cut.start + .21, .065, .20, .06);
    }
    if (prominent && cut.component === "main-door") {
      append(palette.dark, (cut.start + cut.end) / 2, cut.top + .19, cut.end - cut.start + .42, .11, .52, .20);
      append(palette.glow, (cut.start + cut.end) / 2, cut.top + .135, cut.end - cut.start + .16, .024, .048, .27);
    }
  }
  clear.push([tail, wall.end]);
  const pier = clear.reduce((best, gap) => gap[1] - gap[0] > best[1] - best[0] ? gap : best, [0, 0]);
  if (pier[1] - pier[0] < .52) return;
  const panelWidth = Math.min(prominent ? 1.9 : .9, pier[1] - pier[0] - .15);
  const center = (pier[0] + pier[1]) / 2;
  append(palette.stone, center, ceiling / 2, panelWidth, ceiling - .11, .083, .041);
  if (prominent && panelWidth > .78) {
    const inset = panelWidth * .42;
    append(palette.wood, center + panelWidth * .26, ceiling / 2, inset, ceiling - .23, .083, .09);
    for (let offset = .08; offset < inset; offset += .14) {
      append(palette.wood, center + panelWidth * .26 - inset / 2 + offset, ceiling / 2, .046, ceiling - .35, .13, .13);
    }
  }
}

function siteSeating(parts, style, x, z, available, mats) {
  if (style === "None" || available < 1.5) return;
  const w = Math.min(1.5, available - .28);
  box(parts, mats.wood, x, .42, z, w, .09, .37);
  box(parts, mats.wood, x, .67, z - .14, w, .42, .07);
  for (const offset of [-w * .36, w * .36]) {
    box(parts, mats.steel, x + offset, .21, z, .09, .42, .22);
  }
  if (style === "Table set") {
    box(parts, mats.wood, x, .64, z + .52, Math.min(w, .87), .075, .45);
    box(parts, mats.steel, x, .32, z + .52, .09, .64, .17);
  }
}

export function buildModel(spec, plan, onTexture = () => {}) {
  const mat = (color, roughness = .8, extra = {}) => new T.MeshStandardMaterial({ color, roughness, ...extra });
  const rough = { Plaster: .93, Concrete: .85, Brick: .89, Timber: .68, Stone: .74, Marble: .32, Ceramic: .35, Glass: .16, Steel: .39 };
  const m = { exterior: mat(spec.exterior, rough[spec.exteriorMaterial]), frame: mat("#344a40"),
    wood: mat("#91755b"), steel: mat("#65736c", .43, { metalness: .25 }), white: mat("#f1eee5"),
    fabric: mat("#809889"), linen: mat("#e8dcc7", .93), dark: mat("#252c32", .48),
    mirror: mat("#acc5cc", .27, { metalness: .16 }), glass: mat("#aec9d9", .18, { metalness: .23, transparent: true, opacity: .55, depthWrite: false }),
    roof: mat("#69746a"), soil: mat("#a89c7c"), grass: mat("#a4ad82"), path: mat("#b4b3a6"),
    trees: mat("#5f8057"), leaves: mat("#799767"), lamp: mat("#f3edcd", .68, { emissive: "#f5e4b4", emissiveIntensity: .3 }),
    runner: mat("#a58b78", .99), rubber: mat("#242829", .92) };
  const group = new T.Group();
  group.name = "ArchAI 3D";
  const { footprint: fp, plot, stairs, floors, roof } = plan;
  const items = plan.components;
  const actors = [];
  const finishCache = new Map();
  const sharedMaps = new Map();
  const textures = [];
  const accents = {};
  function surface(material, color, style = "Plain") {
    const key = [material, color, style].join("|");
    if (!sharedMaps.has(key)) {
      const map = surfaceTexture({ material, color, style });
      sharedMaps.set(key, map ? { map, ...surfaceChannels(map, material) } : {});
    }
    return sharedMaps.get(key);
  }
  for (const [key, type, color] of [["stone", "Stone", "#a39685"], ["wood", "Timber", "#8f6a4f"],
    ["concrete", "Concrete", "#b1afa8"]]) {
    accents[key] = mat("#ffffff", .97, surface(type, color));
  }
  Object.assign(accents, { dark: mat("#33383d", .48, { metalness: .28 }), glow: m.lamp });
  const contactCanvas = document.createElement("canvas");
  contactCanvas.width = contactCanvas.height = 48;
  const ctx = contactCanvas.getContext("2d");
  const shade = ctx.createRadialGradient(24, 24, 3, 24, 24, 23);
  shade.addColorStop(0, "rgba(34,29,22,.28)");
  shade.addColorStop(1, "rgba(34,29,22,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 48, 48);
  const contact = new T.MeshBasicMaterial({ map: new T.CanvasTexture(contactCanvas), transparent: true, depthWrite: false });
  function finish(id, baseline, extra = {}) {
    if (!items[id]) return baseline;
    if (finishCache.has(id)) return finishCache.get(id);
    const config = items[id].settings;
    const mapStyle = config.tileSize ? config.style + "|" + config.tileSize : config.style;
    const surfaceKey = [config.material, config.color, mapStyle].join("|");
    if (!sharedMaps.has(surfaceKey)) {
      const map = surfaceTexture(config);
      sharedMaps.set(surfaceKey, map ? { map, ...surfaceChannels(map, config.material) } : {});
    }
    let maps = sharedMaps.get(surfaceKey);
    if (config.style === "Reference texture" && config.reference) {
      const texture = new T.Texture();
      maps = { map: texture };
      const ready = new T.TextureLoader().loadAsync("/api/references/" + config.reference).then(loaded => {
        texture.image = loaded.image;
        texture.colorSpace = T.SRGBColorSpace;
        texture.needsUpdate = true;
        loaded.dispose();
        onTexture();
      }, () => { material.map = null; material.color.set(config.color); material.needsUpdate = true; onTexture(); });
      textures.push(ready);
    }
    const sheen = { Matte: .91, Satin: .63, "Semi-gloss": .43, Gloss: .23, Textured: .95, Decorative: .69 };
    const material = mat(maps.map ? "#ffffff" : config.color, maps.roughnessMap ? .96 : sheen[config.sheen] ?? rough[config.material] ?? .59,
      { metalness: ["Steel", "Aluminum"].includes(config.material) ? .42 : 0, ...maps, ...extra });
    finishCache.set(id, material);
    return material;
  }
  function frame(id) {
    const key = id + ":frame";
    if (!finishCache.has(key)) {
      const config = items[id].settings;
      finishCache.set(key, mat(config.frameColor, config.frameMaterial === "Timber" ? .77 : .4,
        { metalness: config.frameMaterial === "Timber" ? 0 : .45 }));
    }
    return finishCache.get(key);
  }
  const storeys = floors.map((floor, index) => {
    const root = new T.Group();
    root.name = floor.name;
    root.position.y = floor.y;
    group.add(root);
    const base = [], shell = [], inside = [], ceilings = [], furniture = [], railings = [], doorSolids = [];
    const wallFinish = mat(floor.color, rough[floor.material]);
    const slabFinish = mat(({ Timber: "#c7aa83", Stone: "#baa996", Concrete: "#aeb3aa",
      Plaster: "#e5ded0", Brick: "#bd9680" })[floor.floorMaterial], rough[floor.floorMaterial]);
    base.component = floor.flooring;
    splitPlate(base, floor.footprint, index > 0 ? stairs : null, finish(floor.flooring, slabFinish), items[floor.flooring].settings.thickness);
    for (const wall of floor.walls) {
      const outer = wall.style === "outside";
      const configured = finish(wall.component, outer ? m.exterior : wallFinish);
      makeWall(outer ? shell : inside, wall, floor.ceiling, configured, m, { finish, frame, items, root, actors, level: index, doorSolids });
      if (outer && !floor.belowGrade) {
        shell.component = wall.component;
        elevation(shell, wall, floor, accents, plan.front);
      }
    }
    for (const room of floor.rooms) {
      const furnitureId = room.uid + ":furniture";
      const set = [];
      set.component = furnitureId;
      furnishForAccess(set, room, m);
      if (items[furnitureId]) fitFurniture(set, room, items[furnitureId].settings,
        spec.customizations?.[furnitureId] ? finish(furnitureId, m.wood) : null);
      furniture.push(...set);
      if (set.length) {
        const bounds = new T.Box3();
        for (const part of set) {
          part.geometry.computeBoundingBox();
          bounds.union(part.geometry.boundingBox);
        }
        const center = bounds.getCenter(new T.Vector3());
        const size = bounds.getSize(new T.Vector3());
        base.component = "";
        sculpt(base, contact, new T.PlaneGeometry(size.x + .32, size.z + .35).rotateX(-Math.PI / 2),
          center.x, .018, center.z);
      }
      if (floor.visualStyle !== "Custom" && room.furniture &&
          ["Living room", "TV lounge", "Drawing room", "Dining room"].includes(room.kind)) {
        base.component = furnitureId;
        box(base, m.runner, room.x + room.width / 2, .008, room.z + room.length / 2,
          Math.min(2.4, room.width - .32), .012, Math.min(2.8, room.length - .28));
      }
      for (const object of room.items) {
        const id = object.uid + ":furnishing";
        furnishObject(furniture, id, items[id], finish, m);
      }
      ceilings.component = floor.flooring;
      if (floor.ceiling - room.height > .05) box(ceilings, m.white, room.x + room.width / 2,
        room.height + .035, room.z + room.length / 2, room.width - .11, .07, room.length - .11);
      const ceilingId = room.uid + ":ceiling";
      const ceiling = items[ceilingId].settings;
      const cx = room.x + room.width / 2, cz = room.z + room.length / 2;
      if (ceiling.style !== "Simple" || spec.customizations?.[ceilingId]) {
        ceilings.component = ceilingId;
        const y = room.height - (ceiling.style === "Simple" ? 0 : ceiling.drop);
        const ceilingFinish = finish(ceilingId, m.white);
        if (["Recessed", "Decorative", "LED strip"].includes(ceiling.style)) {
          const border = .22;
          for (const side of [-1, 1]) {
            box(ceilings, ceilingFinish, cx + side * (room.width / 2 - .17), y, cz, border, .08, room.length - .10);
            box(ceilings, ceilingFinish, cx, y, cz + side * (room.length / 2 - .17), room.width - .1, .08, border);
          }
          if (ceiling.style === "LED strip") box(ceilings, m.lamp, cx, y - .05, cz, room.width - .52, .027, .035);
        } else box(ceilings, ceilingFinish, cx, y + .025, cz, room.width - .10, .05, room.length - .10);
      }
      const accentId = room.uid + ":accent";
      if (items[accentId].settings.style !== "Disabled") {
        inside.component = accentId;
        box(inside, finish(accentId, m.white), cx, room.height / 2, room.access === "North" ? room.z + room.length - .085 : room.z + .085,
          room.width - .16, room.height - .08, .025);
      }
      if (floor.visualStyle !== "Custom" && room.width > 2.3 && room.length > 2.2 && room.height > 2.2) {
        const x = room.x + room.width / 2, z = room.z + room.length / 2;
        for (const edge of [-1, 1]) {
          box(ceilings, m.linen, x, room.height - .062, z + edge * (room.length / 2 - .11), room.width - .13, .09, .12);
          box(ceilings, m.linen, x + edge * (room.width / 2 - .11), room.height - .062, z, .12, .09, room.length - .13);
        }
        if (room.window && ["Bedroom", "Living room", "TV lounge", "Drawing room"].includes(room.kind)) {
          const offset = room.side === "East" ? room.width - .08 : .08;
          for (const end of [-1, 1]) box(ceilings, m.linen, room.x + offset, 1.43, z + end * .65, .045, 1.36, .18);
        }
      }
      const lightId = room.uid + ":lighting";
      const light = items[lightId].settings;
      ceilings.component = lightId;
      const pendant = ["Pendant", "Decorative"].includes(light.style);
      const emission = spec.customizations?.[lightId]?.color || (floor.lighting === "Warm" ? "#f9d297" : "#eff5f9");
      const fixture = finish(lightId, m.lamp, { emissive: emission, emissiveIntensity: light.intensity / 100 });
      box(ceilings, fixture, room.x + room.width / 2 + light.offsetX,
        light.style === "Wall sconce" ? 1.84 : room.height - (pendant ? .20 : .06),
        room.z + room.length / 2 + light.offsetZ, Math.min(light.width, room.width - .20), pendant ? .23 : .075,
        light.style === "Panel" ? Math.min(light.width, room.length - .20) : .23);
    }
    if (floor.balconyRect) {
      base.component = floor.balcony;
      plate(base, floor.balconyRect, finish(floor.balcony, m.path));
      railings.component = floor.railing;
      const rail = items[floor.railing].settings;
      rails(railings, floor.balconyRect, finish(floor.railing, m.frame, rail.style === "Glass infill" ?
        { transparent: true, opacity: .59 } : {}), false, rail);
    }
    if (floor.flight) {
      base.component = "stairs";
      const stairFinish = finish("stairs", m.wood);
      const tread = items.stairs.settings.thickness;
      const start = stairs.z + (stairs.reversed ? stairs.length : 0);
      const end = stairs.z + (stairs.reversed ? 0 : stairs.length);
      const path = stairs.path || [[stairs.x + stairs.width / 2, start, 0],
        [stairs.x + stairs.width / 2, end, 1]];
      const lane = stairs.lane ?? (stairs.path ? stairs.width / 2 : stairs.width);
      function step(x, y, z, width, height, length, angle) {
        box(base, stairFinish, 0, 0, 0, width, height, length);
        base.at(-1).geometry.rotateY(angle).translate(x, y, z);
      }
      if (stairs.landing) {
        const { x, z, width, length } = stairs.landing;
        box(base, stairFinish, x + width / 2, floor.height / 2 - tread / 2, z + length / 2,
          width, tread, length);
      }
      for (let j = 1; j < path.length; j++) {
        const [ax, az, ah] = path[j - 1], [bx, bz, bh] = path[j];
        const rise = (bh - ah) * floor.height;
        const run = Math.hypot(bx - ax, bz - az);
        const angle = Math.atan2(bx - ax, bz - az);
        if (rise === 0) {
          if (stairs.landing) continue;
          if (stairs.portals) step((ax + bx) / 2, ah * floor.height - tread / 2, (az + bz) / 2,
            lane - .1, tread, run + .45, angle);
          else box(base, stairFinish, (ax + bx) / 2, ah * floor.height - tread / 2, az + .28, stairs.width - .12, tread, .95);
          continue;
        }
        const steps = stairs.spiral ? 1 : Math.ceil(rise / items.stairs.settings.riser), stride = run / steps;
        for (let k = 0; k < steps; k++) {
          const t = (k + .5) / steps;
          const height = ah * floor.height + (k + 1) * rise / steps;
          step(ax + (bx - ax) * t, height - (rise / steps + tread) / 2, az + (bz - az) * t,
            stairs.spiral ? lane - .12 : lane, rise / steps + tread, stride + (stairs.spiral ? .11 : .025), angle);
        }
      }
    }
    const furnitureSolids = solidFootprints(furniture);
    const solids = [...solidFootprints([...shell, ...inside, ...railings, ...ceilings, ...doorSolids]), ...furnitureSolids];
    doorSolids.forEach(part => part.geometry.dispose());
    const above = floors[index + 1]?.footprint;
    if (above && (above.width < floor.footprint.width || above.length < floor.footprint.length)) {
      const ledges = [];
      ledges.component = "roof";
      splitPlate(ledges, floor.footprint, above, finish("roof", m.roof), items.roof.settings.thickness);
      for (const piece of ledges) piece.geometry.translate(0, floor.height, 0);
      ceilings.push(...ledges);
    }
    mount(root, [...base, ...furniture, ...railings], "Floor, furniture and stair treads");
    const partitions = mount(root, inside, "Partitions");
    return { root, solids, furnitureSolids, partitions, outside: mount(root, shell, "Facade"), ceilings: mount(root, ceilings, "Ceilings") };
  });
  const terrace = new T.Group(), roofParts = [];
  terrace.name = "Rooftop";
  terrace.position.y = roof.y;
  group.add(terrace);
  roofParts.component = "roof";
  const roofFinish = finish("roof", m.roof);
  const deck = roof.footprint;
  splitPlate(roofParts, deck, roof.open ? stairs : null, roofFinish, items.roof.settings.thickness);
  const roofDesign = items.roof.settings;
  if (roofDesign.profile !== "Flat") {
    const outline = new T.Shape();
    outline.moveTo(0, -.03);
    outline.lineTo(deck.width, -.03);
    const count = roofDesign.profile === "Gabled" ? 2 : 24;
    for (let i = count; i >= 0; i--) {
      const fraction = i / count;
      const contour = roofDesign.profile === "Gabled" ? 1 - Math.abs(fraction * 2 - 1) : Math.sin(Math.PI * fraction);
      outline.lineTo(deck.width * fraction, .08 + roofDesign.rise * contour);
    }
    outline.closePath();
    const cover = new T.Mesh(new T.ExtrudeGeometry(outline, { depth: deck.length, bevelEnabled: false }), roofFinish);
    cover.name = roofDesign.profile + " roof";
    cover.userData.component = "roof";
    cover.position.set(deck.x, 0, deck.z);
    cover.castShadow = cover.receiveShadow = true;
    terrace.add(cover);
  }
  if (roof.open) {
    rails(roofParts, deck, roofFinish, true);
    siteSeating(roofParts, roofDesign.seating, deck.x + deck.width * .76, deck.z + deck.length - 1.9, deck.width, m);
    roof.walls.forEach(w => makeWall(roofParts, w, 2.25, m.exterior, m));
    box(roofParts, roofFinish, stairs.x + stairs.width / 2, 2.33, stairs.z + stairs.length / 2,
      stairs.width + .22, .16, stairs.length + .22);
    if (spec.rooftop === "Garden") {
      box(roofParts, m.wood, deck.x + deck.width - 1, .26, deck.z + 2, .9, .52, 2.4);
      box(roofParts, m.trees, deck.x + deck.width - 1, .61, deck.z + 2, .8, .3, 2.3);
    }
  } else if (roofDesign.profile === "Flat") {
    const h = .40, thickness = .16;
    for (const side of [0, 1]) {
      const x = deck.x + side * deck.width, z = deck.z + side * deck.length;
      box(roofParts, accents.concrete, deck.x + deck.width / 2, h / 2, z, deck.width + thickness, h, thickness);
      box(roofParts, accents.concrete, x, h / 2, deck.z + deck.length / 2, thickness, h, deck.length - thickness);
      box(roofParts, accents.dark, deck.x + deck.width / 2, h + .016, z, deck.width + .22, .037, .22);
      box(roofParts, accents.dark, x, h + .016, deck.z + deck.length / 2, .22, .037, deck.length - .22);
    }
  }
  const roofSolids = solidFootprints(roofParts);
  mount(terrace, roofParts, "Roof slab and terrace");
  const site = [];
  const ground = plan.groundIndex ?? 0;
  const ramp = plan.ramp;
  const garden = plan.garden;
  const yardSurface = new T.Group();
  const soil = [];
  const holes = [];
  if (ground) holes.push(floors[0].footprint);
  if (ramp) holes.push({ x: ramp.x, z: Math.min(ramp.start, ramp.bayEnd), width: ramp.width, length: Math.abs(ramp.start - ramp.bayEnd) });
  const limits = ["x", "z"].map((axis, i) => [...new Set([0, plot[i ? "length" : "width"],
    ...holes.flatMap(hole => [hole[axis], hole[axis] + hole[i ? "length" : "width"]])])].sort((a, b) => a - b));
  for (let i = 1; i < limits[0].length; i++) for (let j = 1; j < limits[1].length; j++) {
    const x = (limits[0][i - 1] + limits[0][i]) / 2, z = (limits[1][j - 1] + limits[1][j]) / 2;
    if (!holes.some(hole => within(x, z, hole))) box(soil, m.soil, x, -.225, z,
      limits[0][i] - limits[0][i - 1], .42, limits[1][j] - limits[1][j - 1]);
  }
  mount(yardSurface, soil, "Terrain");
  if (ramp) {
    const parts = [];
    const x = ramp.x + ramp.width / 2;
    const rampZ = (ramp.start + ramp.end) / 2;
    const angle = Math.atan2(ramp.depth, ramp.length) * ramp.direction;
    box(parts, m.path, 0, 0, 0, ramp.width, .23, Math.hypot(ramp.depth, ramp.length));
    parts[0].geometry.rotateX(angle).translate(x, -ramp.depth / 2 - .12, rampZ);
    box(parts, m.path, x, -ramp.depth - .12, ramp.bay.z + ramp.bay.length / 2, ramp.width, .24, ramp.bay.length);
    for (let i = 0; i < ramp.capacity; i++) {
      const line = ramp.bay.z + i * 6.15;
      box(parts, m.white, x, -ramp.depth + .013, line + .25, ramp.width - .44, .024, .09);
      if (spec.showCars) parkedCar(parts, x, line + 3.08, 1.72, 4.25, -ramp.depth, m);
    }
    const trench = Math.abs(ramp.bayEnd - ramp.start), middle = (ramp.bayEnd + ramp.start) / 2;
    for (const edge of [-1, 1]) box(parts, m.path, x + edge * (ramp.width / 2 + .042), -.32 * ramp.depth,
      middle, .085, ramp.depth * 1.36, trench);
    for (const edge of [-1, 1]) box(site, m.frame, x + edge * ramp.width / 2, .44, middle, .10, .88, trench);
    const rampRoot = mount(yardSurface, parts, "Basement vehicle ramp and parking bay");
    rampRoot.userData.basementRamp = true;
  }
  if (garden) {
    site.component = "garden";
    const design = items.garden.settings;
    const z = garden.z + garden.length / 2;
    box(site, finish("garden", m.grass), garden.x + garden.width / 2, -.012, z, garden.width, .035, garden.length);
    for (let x = garden.x + .5; x < garden.x + garden.width - .25 && design.style !== "Lawn"; x += 1.6) {
      if (design.seating !== "None" && Math.abs(x - (garden.x + garden.width / 2)) < 1.0) continue;
      if (design.style === "Planters") box(site, m.wood, x, .15, z, .62, .30, .55);
      else sculpt(site, m.wood, new T.CylinderGeometry(.04, .085, design.height * .66, 7), x, design.height * .33, z);
      const radius = Math.min(.58, .30 + design.height * .16);
      sculpt(site, m.trees, new T.SphereGeometry(radius, 8, 5).scale(.92, 1.09, .9), x, design.height * .76, z);
      sculpt(site, m.leaves, new T.SphereGeometry(radius * .71, 7, 5), x + radius * .41, design.height * .92, z + radius * .22);
    }
    siteSeating(site, design.seating, garden.x + garden.width / 2, z - .18, garden.width, m);
  }
  for (const spot of plan.garage) {
    site.component = "parking";
    box(site, finish("parking", m.path), spot.x + spot.width / 2, -.01, spot.z + spot.length / 2, spot.width, .035, spot.length);
    if (items.parking.settings.style !== "Plain") box(site, m.white, spot.x + spot.width / 2, .012, spot.z + .08, spot.width - .3, .025, .055);
    if (spec.parkingCover) {
      const height = items.parking.settings.height;
      box(site, m.roof, spot.x + spot.width / 2, height + .095, spot.z + spot.length / 2, spot.width, .19, spot.length);
      for (const x of [spot.x + .08, spot.x + spot.width - .08]) for (const z of [spot.z + .08, spot.z + spot.length - .08]) {
        box(site, m.frame, x, height / 2, z, .13, height, .13);
      }
    }
    if (spec.showCars) {
      const x = spot.x + spot.width / 2, z = spot.z + spot.length / 2;
      const width = Math.min(1.72, spot.length * .77), length = Math.min(4.25, spot.width * .85);
      const car = [];
      car.component = "parking";
      parkedCar(car, 0, 0, width, length, 0, m);
      for (const part of car) part.geometry.rotateY(Math.PI / 2).translate(x, 0, z);
      site.push(...car);
    }
  }
  site.component = "";
  const gateWalk = plan.gateLayout.connection;
  site.component = "pathway";
  const pathDesign = items.pathway?.settings;
  const pathWidth = pathDesign?.width || .58;
  const gate = plan.gateLayout;
  const [gateX, gateZ] = gate.inward;
  const gateSpan = gate.end - gate.start;
  box(site, finish("pathway", m.path), gate.x - gateX * .48, -.012, gate.z - gateZ * .48,
    gate.horizontal ? gateSpan : 1.12, .035, gate.horizontal ? 1.12 : gateSpan);
  for (let i = 1; i < gateWalk.length; i++) {
    const [x0, z0] = gateWalk[i - 1], [x1, z1] = gateWalk[i];
    box(site, finish("pathway", m.path), (x0 + x1) / 2, .008, (z0 + z1) / 2,
      Math.abs(x1 - x0) + pathWidth, .025, Math.abs(z1 - z0) + pathWidth);
  }
  site.component = "";
  const [ex, ez, dx, dz] = plan.entrance;
  const len = dx > 0 ? ex : dx < 0 ? plot.width - ex : dz > 0 ? ez : plot.length - ez;
  box(site, m.path, ex - dx * len / 2, -.006, ez - dz * len / 2, dx ? len : 1.4, .032, dz ? len : 1.4);
  let outdoorLight = null;
  if (items["outdoor-light"]) {
    const lamp = items["outdoor-light"].settings;
    site.component = "outdoor-light";
    const pedestal = lamp.style === "Wall sconce" ? 1.72 : .71;
    const entrySetback = dx > 0 ? ex : dx < 0 ? plot.width - ex : dz > 0 ? ez : plot.length - ez;
    const lightOffset = entrySetback < 1.5 ? .11 : .45;
    for (const side of [-1, 1]) {
      const x = ex - dx * lightOffset + side * dz * 1.02 + lamp.offsetX;
      const z = ez - dz * lightOffset - side * dx * 1.02 + lamp.offsetZ;
      box(site, m.frame, x, pedestal / 2, z, .09, pedestal, .09);
      box(site, finish("outdoor-light", m.lamp, { emissive: lamp.color, emissiveIntensity: lamp.intensity / 100 }),
        x, pedestal + .075, z, dx ? .15 : lamp.width, .15, dz ? .15 : lamp.width);
    }
    outdoorLight = new T.PointLight(lamp.color, 0, 7, 2);
    outdoorLight.position.set(ex - dx * .85, pedestal + .18, ez - dz * .85);
    outdoorLight.userData.power = lamp.intensity;
    site.component = "";
  }
  for (const [side, axis, line, edge] of [["North", "x", 0, plot.width], ["South", "x", plot.length, plot.width],
    ["West", "z", 0, plot.length], ["East", "z", plot.width, plot.length]]) {
    const boundary = items.boundary.settings;
    const intervals = [];
    if (side === gate.side) intervals.push([gate.start, gate.end]);
    if (side === ramp?.side) intervals.push([ramp.x, ramp.x + ramp.width]);
    const cuts = intervals.map(([start, end]) => ({ start, end, bottom: 0, top: boundary.height, kind: "gap" }));
    makeWall(site, { axis, line, start: 0, end: edge, openings: cuts, component: "boundary", thickness: boundary.thickness },
      boundary.height, finish("boundary", m.exterior), m);
  }
  const navigation = { levels: storeys.map(item => item.solids), roof: roofSolids, site: solidFootprints(site), garden,
    parkingHeight: spec.parkingCover ? items.parking?.settings.height : undefined };
  if (ramp) navigation.site.push({ x0: ramp.x, x1: ramp.x + ramp.width, z0: Math.min(ramp.start, ramp.bayEnd), z1: Math.max(ramp.start, ramp.bayEnd) });
  const yard = mount(group, site, "Plot and outdoor space");
  yard.add(yardSurface);
  const placement = plan.gateLayout;
  const gateModel = makeGate(items.gate.settings, placement.direction);
  gateModel.root.position.set(placement.x, 0, placement.z);
  gateModel.root.rotation.y = Math.atan2(...placement.inward);
  yard.add(gateModel.root);
  if (outdoorLight) yard.add(outdoorLight);
  actors.push({ id: "gate", x: placement.x, z: placement.z, level: ground, fraction: 0, open: gateModel.open,
    aperture: { axis: placement.horizontal ? "x" : "z", line: placement.horizontal ? placement.z : placement.x,
      start: placement.start, end: placement.end } });
  return { group, storeys, terrace, navigation, actors, yard, textures };
}

export function disposeModel(model) {
  const materials = new Set(), textures = new Set();
  model.group.traverse(object => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    materials.add(object.material);
  });
  for (const material of materials) {
    for (const key of ["map", "normalMap", "roughnessMap"]) if (material[key]) textures.add(material[key]);
    material.dispose();
  }
  textures.forEach(texture => texture.dispose());
}

export function collides(walls, x, z, canUseDoor = () => true) {
  return walls.some(w => {
    const normal = w.axis === "x" ? z : x;
    const along = w.axis === "x" ? x : z;
    return Math.abs(normal - w.line) < radius + (w.thickness ?? .14) / 2 &&
      along > w.start - radius && along < w.end + radius &&
      !w.openings.some(o => o.bottom === 0 && (o.kind === "gap" || o.kind === "door" && canUseDoor(o.component)) &&
        along > o.start + radius && along < o.end - radius);
  });
}

export class BuildingView {
  constructor(host, onLevel, onLift, onOrbitStart = () => {}, onGuidedUpdate = () => {}, onComponent = () => {}) {
    this.mode = "exterior";
    this.selected = 0;
    this.speed = 2.5;
    this.keys = new Set();
    this.joy = [0, 0];
    this.onLevel = onLevel;
    this.onLift = onLift;
    this.onGuidedUpdate = onGuidedUpdate;
    this.onComponent = onComponent;
    this.guided = new GuidedPlayer();
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.25 : 1.65));
    this.renderer.shadowMap.enabled = !coarse;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    const canvas = this.renderer.domElement;
    canvas.setAttribute("aria-label", "Interactive 3D building");
    canvas.tabIndex = 0;
    host.append(canvas);
    this.scene = new T.Scene();
    this.scene.background = new T.Color(studioLighting.day[0]);
    this.scene.fog = new T.Fog(studioLighting.day[0], 50, 130);
    const groundMaterial = new T.MeshStandardMaterial({ map: studioGroundTexture(), roughness: .96 });
    this.surroundings = Array.from({ length: 4 }, () => {
      const mesh = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), groundMaterial);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    });
    this.camera = new T.PerspectiveCamera(49, 1, .06, 450);
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enableDamping = true;
    this.orbit.minPolarAngle = .001;
    this.orbit.maxPolarAngle = Math.PI / 2;
    this.orbit.minDistance = 2;
    this.orbit.autoRotateSpeed = 1.4;
    this.orbit.touches.ONE = T.TOUCH.ROTATE;
    this.orbit.touches.TWO = T.TOUCH.DOLLY_PAN;
    this.orbit.addEventListener("start", onOrbitStart);
    this.orbit.addEventListener("change", () => {
      this.keepExteriorInFrame();
      this.dirty = true;
    });
    this.sky = new T.HemisphereLight("#f1f6ff", "#99a8ba", studioLighting.day[2]);
    this.scene.add(this.sky);
    this.sun = new T.DirectionalLight(studioLighting.day[5], studioLighting.day[1]);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(coarse ? 512 : 1024, coarse ? 512 : 1024);
    this.sun.shadow.normalBias = .035;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    this.fill = new T.PointLight("#fff7e9", 11, 12, 2);
    this.fill.visible = false;
    this.scene.add(this.fill);
    this.roomLamp = new T.PointLight("#fff2da", 0, 5.2, 2);
    this.roomLamp.visible = false;
    this.scene.add(this.roomLamp);
    this.highlight = new T.Mesh(new T.BoxGeometry(1, 1, 1),
      new T.MeshBasicMaterial({ color: "#44886d", transparent: true, opacity: .40, depthWrite: false }));
    this.highlight.visible = false;
    this.scene.add(this.highlight);
    this.componentBounds = new T.Box3();
    this.componentOutline = new T.Box3Helper(this.componentBounds, "#d38a32");
    this.componentOutline.visible = false;
    this.scene.add(this.componentOutline);
    new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = host;
      if (!w || !h) return;
      const firstResize = !this.measuredViewport;
      this.measuredViewport = true;
      this.camera.aspect = w / h;
      this.updateCameraRange();
      this.renderer.setSize(w, h, false);
      if (firstResize && this.mode === "exterior" && this.plan) this.preset("perspective");
      else this.keepExteriorInFrame();
      this.dirty = true;
    }).observe(host);
    this.installInput(canvas);
    let previous = performance.now();
    let previousLift = false;
    this.renderer.setAnimationLoop(now => {
      const elapsed = (now - previous) / 1000;
      const dt = Math.min(elapsed, .04);
      previous = now;
      if (!this.plan) return;
      if (this.mode === "walk") {
        this.updateHardware(dt, this.position.x, this.position.z, this.level);
        this.tick(dt);
        const nearby = this.liftNearby();
        if (nearby !== previousLift) this.onLift(nearby);
        previousLift = nearby;
        this.dirty = true;
      } else if (this.mode === "tour") {
        if (this.guided.status === "running") {
          // Keep playback close to wall-clock speed even when rendering is slow.
          // Check each small movement separately so door clearance still applies.
          const duration = Math.min(elapsed, .20);
          const steps = Math.max(1, Math.ceil(duration / .04));
          const step = duration / steps;
          for (let i = 0; i < steps && this.guided.status === "running"; i++) {
            const pose = this.guided.pose;
            this.updateHardware(step, pose.x, pose.z, pose.floor);
            if (!this.waitForDoor(pose)) this.guided.tick(step);
          }
          this.showGuidedFrame();
        }
      } else this.orbit.update(dt);
      if (this.dirty) {
        this.updateRoomLamp();
        this.renderer.render(this.scene, this.camera);
        this.dirty = false;
      }
    });
  }

  setDesign(project, plan) {
    if (this.mode === "walk" || this.mode === "tour") this.setMode("exterior");
    this.previewColor();
    if (this.model) {
      this.scene.remove(this.model.group);
      disposeModel(this.model);
    }
    this.plan = plan;
    this.guided = new GuidedPlayer();
    this.guidedRoute = null;
    this.manualStair = null;
    this.gateRequested = false;
    this.navigationFloors = new Map();
    this.exteriorPose = null;
    this.model = buildModel(project, plan, () => { this.dirty = true; });
    this.scene.add(this.model.group);
    this.setLightingPreview(this.lightingMode || "day");
    const { width, length } = plan.plot;
    const sceneScale = Math.max(width, length, plan.roof.y);
    const outer = Math.max(75, sceneScale * 5);
    this.scene.fog.near = Math.max(50, sceneScale * 4);
    this.scene.fog.far = outer;
    for (const [i, [x, z, w, d]] of [
      [-outer / 2, length / 2, outer, length + outer * 2],
      [width + outer / 2, length / 2, outer, length + outer * 2],
      [width / 2, -outer / 2, width, outer],
      [width / 2, length + outer / 2, width, outer],
    ].entries()) {
      const mesh = this.surroundings[i];
      mesh.position.set(x, -.405, z);
      mesh.scale.set(w, 1, d);
      const { position, uv } = mesh.geometry.attributes;
      for (let vertex = 0; vertex < uv.count; vertex++) {
        uv.setXY(vertex, (position.getX(vertex) * w + x) / 2, (position.getZ(vertex) * d + z) / 2);
      }
      uv.needsUpdate = true;
    }
    const fp = width * length > 1800 ? plan.footprint : { x: 0, z: 0, width, length };
    const scale = Math.max(fp.width, fp.length, plan.roof.y * 1.3);
    const x = fp.x + fp.width / 2, z = fp.z + fp.length / 2;
    const [sunX, sunZ] = { South: [.65, .85], North: [-.65, -.85], East: [.85, -.65], West: [-.85, .65] }[plan.front] || [.65, .85];
    this.sun.position.set(x + scale * sunX, scale * 1.6, z + scale * sunZ);
    this.sun.target.position.set(x, 0, z);
    Object.assign(this.sun.shadow.camera, { left: -scale, right: scale, top: scale, bottom: -scale, far: scale * 4 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.highlight.visible = false;
    this.updateVisibility();
    this.preset("perspective");
  }

  setShadows(enabled) {
    this.renderer.shadowMap.enabled = enabled;
    this.renderer.shadowMap.needsUpdate = true;
    this.dirty = true;
  }

  setGraphicsQuality(quality, shadows) {
    const profile = { low: [.80, 512], medium: [1.35, 1024], high: [1.85, 2048], ultra: [2, 3072] }[quality] || [1.35, 1024];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, profile[0]));
    const reflections = quality !== "low";
    if (reflections && !this.environment) this.environment = environmentTexture();
    this.scene.environment = reflections ? this.environment : null;
    const shadowSize = Math.min(profile[1], this.renderer.capabilities.maxTextureSize);
    if (this.sun.shadow.mapSize.x !== shadowSize) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    }
    this.setShadows(shadows && quality !== "low");
  }

  setLightingPreview(mode) {
    this.lightingMode = mode;
    this.night = mode !== "day";
    const [sky, sunlight, ambient, environment, fixture, color] = studioLighting[mode] || studioLighting.day;
    this.scene.environmentIntensity = environment;
    this.scene.background.set(sky);
    this.scene.fog.color.set(sky);
    this.sun.intensity = sunlight;
    this.sun.color.set(color);
    this.sky.intensity = ambient;
    this.model?.yard.traverse(object => { if (object.isPointLight) object.intensity = object.userData.power * fixture; });
    this.dirty = true;
  }

  updateRoomLamp() {
    this.roomLamp.visible = false;
    if (!this.night || !["tour", "walk"].includes(this.mode)) return;
    const { x, z } = this.camera.position;
    const level = this.mode === "tour" ? this.guided.pose?.floor : this.level;
    const floor = this.plan.floors[level];
    const room = floor?.rooms.find(item => within(x, z, item));
    if (!room) return;
    const light = this.plan.components[room.uid + ":lighting"];
    if (!light?.settings.intensity) return;
    this.roomLamp.color.set(light.settings.color);
    this.roomLamp.position.set(light.position[0], floor.y + room.height - .23, light.position[2]);
    this.roomLamp.distance = Math.min(6, Math.hypot(room.width, room.length));
    this.roomLamp.intensity = light.settings.intensity * .25;
    this.roomLamp.visible = true;
  }

  zoom(factor) {
    if (!this.plan || !this.orbit.enabled) return;
    this.camera.position.sub(this.orbit.target).multiplyScalar(factor).add(this.orbit.target);
    this.keepExteriorInFrame();
    this.orbit.update();
    this.dirty = true;
  }

  updateVisibility() {
    if (!this.model) return;
    const { storeys, terrace, yard } = this.model;
    const { cutaway, exploded, hideRoof, hidePartitions } = this.options || {};
    const floorMode = this.mode === "floor", walk = this.mode === "walk" || this.mode === "tour";
    storeys.forEach((item, index) => {
      item.root.position.y = this.plan.floors[index].y + (exploded && !walk ? index * 1.6 : 0);
      item.root.visible = floorMode ? index === this.selected : !this.plan.floors[index].belowGrade || walk || cutaway || exploded;
      item.outside.visible = walk || (!cutaway && !floorMode);
      item.partitions.visible = walk || !hidePartitions;
      item.ceilings.visible = !floorMode && (!cutaway || walk);
      item.root.traverse(object => {
        if (object.userData.wallDoor === "outside") object.visible = item.outside.visible;
        if (object.userData.wallDoor === "inside") object.visible = item.partitions.visible;
      });
    });
    terrace.position.y = this.plan.roof.y + (exploded && !walk ? storeys.length * 1.6 : 0);
    terrace.visible = walk || (!hideRoof && !cutaway && (!floorMode || this.selected === storeys.length));
    yard.visible = !floorMode || this.selected === (this.plan.groundIndex ?? 0);
    this.surroundings.forEach(mesh => { mesh.visible = !floorMode && !exploded && !cutaway; });
    if (this.mode === "exterior") {
      const envelope = storeys.filter(({ root }) => root.visible).map(({ root }) => new T.Box3().setFromObject(root));
      if (terrace.visible) envelope.push(new T.Box3().setFromObject(terrace));
      if (yard.visible && this.plan.plot.width * this.plan.plot.length <= 1800) {
        const grounds = new T.Box3().setFromObject(yard);
        if (this.plan.groundIndex && !cutaway && !exploded) grounds.min.y = Math.max(grounds.min.y, -.45);
        envelope.push(grounds);
      }
      this.exteriorSections = envelope.filter(bounds => !bounds.isEmpty());
      this.exteriorBounds = new T.Box3();
      for (const bounds of this.exteriorSections) this.exteriorBounds.union(bounds);
      this.updateCameraRange();
      this.keepExteriorInFrame();
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.selectComponent(this.componentSelection);
    this.dirty = true;
  }

  configure(selected, options) {
    this.selected = selected;
    this.options = options;
    this.highlight.visible = false;
    this.updateVisibility();
  }

  setMode(mode) {
    if (!this.plan || this.mode === mode) return;
    this.setAutoRotate(false);
    if (this.mode === "exterior") {
      this.exteriorPose = this.orbitPose();
    }
    if (this.mode === "tour") this.guided = new GuidedPlayer();
    this.mode = mode;
    this.keys.clear();
    this.level = this.plan.groundIndex ?? 0;
    this.flight = null;
    this.manualStair = null;
    if (mode === "exterior" || mode === "floor") this.resetHardware();
    this.orbit.enabled = mode !== "walk" && mode !== "tour";
    this.fill.visible = mode === "walk";
    this.updateVisibility();
    if (mode === "walk") {
      const gate = this.plan.gateLayout;
      const [dx, dz] = gate.inward;
      this.position = { x: gate.x - dx * .65, z: gate.z - dz * .65 };
      this.yaw = Math.atan2(dx, -dz);
      this.pitch = 0;
      this.renderer.domElement.focus({ preventScroll: true });
      this.onLevel(this.level);
    } else if (mode === "tour") {
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      this.showGuidedFrame();
    } else {
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      if (mode === "exterior" && this.exteriorPose) {
        this.clearOrbitMomentum();
        this.restoreOrbitPose(this.exteriorPose);
      } else this.preset("perspective");
    }
    this.highlight.visible = false;
  }

  updateCameraRange() {
    if (this.exteriorBounds) {
      const size = this.exteriorBounds.getSize(new T.Vector3()).length();
      this.camera.far = Math.max(450, size * 10 / Math.min(1, this.camera.aspect));
    }
    this.camera.updateProjectionMatrix();
  }

  keepExteriorInFrame(distanceMultiplier) {
    if (this.mode !== "exterior" || !this.exteriorBounds ||
        this.camera.position.distanceToSquared(this.orbit.target) < 1e-10) return;
    frameOrbit(this.exteriorBounds, this.camera, this.orbit.target, distanceMultiplier, this.exteriorSections);
  }

  setAutoRotate(enabled) {
    if (!enabled && this.orbit.autoRotate) {
      const pose = this.orbitPose();
      this.orbit.autoRotate = false;
      this.clearOrbitMomentum();
      this.restoreOrbitPose(pose);
    }
    this.orbit.autoRotate = enabled && this.orbit.enabled;
  }

  orbitPose() {
    return { position: this.camera.position.clone(), target: this.orbit.target.clone() };
  }

  restoreOrbitPose({ position, target }) {
    this.camera.position.copy(position);
    this.orbit.target.copy(target);
    this.keepExteriorInFrame();
    this.orbit.update();
  }

  clearOrbitMomentum() {
    this.orbit.enableDamping = false;
    this.orbit.update();
    this.orbit.enableDamping = true;
  }

  preset(name) {
    if (!this.plan || !this.orbit.enabled) return;
    this.setAutoRotate(false);
    this.clearOrbitMomentum();
    const plot = this.plan.plot;
    const { x, z: z0, width, length } = plot.width * plot.length > 1800 ? this.plan.footprint : { x: 0, z: 0, ...plot };
    const scale = Math.max(width, length, this.plan.roof.y * 1.4);
    const offset = this.options?.exploded ? this.selected * 1.6 : 0;
    const y = this.mode === "floor" ? (this.plan.floors[this.selected]?.y ?? this.plan.roof.y) + offset : this.plan.roof.y * .34;
    const zoom = Math.max(.84, 1 / this.camera.aspect);
    const [, , inwardX, inwardZ] = this.plan.entrance;
    const [frontX, frontZ] = { North: [0, -1], East: [1, 0], South: [0, 1], West: [-1, 0] }[this.plan.front] ??
      [-inwardX, -inwardZ];
    const offsets = { front: [frontX, .06, frontZ], back: [-frontX, .06, -frontZ],
      left: [-frontZ, .06, frontX], right: [frontZ, .06, -frontX],
      top: [0, 1, .0011], perspective: [frontX + frontZ, .57, frontZ - frontX] };
    const [offsetX, up, z] = offsets[name] || offsets.perspective;
    this.orbit.target.set(x + width / 2, y, z0 + length / 2);
    if (this.mode === "exterior") this.exteriorBounds.getCenter(this.orbit.target);
    this.camera.position.set(offsetX, up, z).multiplyScalar(scale * zoom).add(this.orbit.target);
    this.keepExteriorInFrame(1.10);
    this.orbit.update();
    this.dirty = true;
  }

  selectRoom(room) {
    this.highlight.visible = Boolean(room) && this.mode === "floor";
    if (this.highlight.visible) {
      this.highlight.scale.set(room.width - .16, .04, room.length - .16);
      this.highlight.position.set(room.x + room.width / 2, this.model.storeys[this.selected].root.position.y + .035,
        room.z + room.length / 2);
    }
    this.dirty = true;
  }

  startGuided(selection, speed) {
    if (this.mode !== "tour") return;
    if (this.guidedRoute?.selection !== selection) {
      const route = buildGuidedRoute(this.plan, this.model.navigation, selection, this.navigationFloors);
      this.guidedRoute = { selection, route };
    }
    this.guided.setSpeed(speed);
    this.guided.start(this.guidedRoute.route);
    this.showGuidedFrame();
  }

  showGuidedFrame() {
    const report = this.guided.snapshot();
    const pose = report.pose;
    if (pose && report.status !== "blocked") {
      this.camera.position.set(pose.x, pose.y, pose.z);
      this.camera.rotation.set(pose.pitch, -pose.yaw, 0, "YXZ");
      this.fill.visible = true;
      this.fill.position.copy(this.camera.position);
      this.dirty = true;
    }
    this.onGuidedUpdate(report);
  }

  resetHardware() {
    this.gateRequested = false;
    for (const actor of this.model?.actors || []) {
      actor.fraction = 0;
      actor.open(0);
    }
  }

  updateHardware(dt, x, z, level) {
    let nearGate = false;
    const gate = this.plan.components.gate.settings;
    for (const actor of this.model.actors) {
      const span = actor.id === "gate" ? Math.max(2, gate.width * .6) : 1.55;
      const aperture = actor.aperture;
      const along = aperture?.axis === "x" ? x : z;
      const normal = aperture?.axis === "x" ? z : x;
      const distance = aperture ? Math.hypot(normal - aperture.line,
        along - clamp(along, aperture.start, aperture.end)) : Math.hypot(x - actor.x, z - actor.z);
      const close = actor.level === level && distance < span;
      if (actor.id === "gate") nearGate = close;
      const shouldOpen = close && (actor.id !== "gate" || gate.operation === "Automatic" || this.gateRequested || this.mode === "tour");
      const fraction = clamp(actor.fraction + dt * (shouldOpen ? 6 : -2.6), 0, 1);
      if (fraction !== actor.fraction) {
        actor.fraction = fraction;
        actor.open(fraction);
      }
    }
    const control = document.querySelector("#walk-gate");
    control.hidden = !nearGate || this.mode !== "walk" || gate.operation !== "Manual";
    if (!nearGate) this.gateRequested = false;
  }

  toggleGate() { this.gateRequested = !this.gateRequested; }

  waitForDoor(pose) {
    return this.model.actors.some(({ level, aperture, fraction }) => {
      if (level !== pose.floor || !aperture || fraction >= .90) return false;
      const along = aperture.axis === "x" ? pose.x : pose.z;
      const normal = aperture.axis === "x" ? pose.z : pose.x;
      return along >= aperture.start - .06 && along <= aperture.end + .06 && Math.abs(normal - aperture.line) < .40;
    });
  }

  installInput(canvas) {
    let pick = null;
    canvas.addEventListener("pointerdown", event => {
      if (this.orbit.enabled && event.button === 0 && event.isPrimary) pick = [event.clientX, event.clientY];
    });
    canvas.addEventListener("pointercancel", () => { pick = null; });
    canvas.addEventListener("pointerup", event => {
      const click = pick && Math.hypot(pick[0] - event.clientX, pick[1] - event.clientY) < 6;
      pick = null;
      if (click && this.orbit.enabled) this.pickComponent(event, canvas);
    });
    window.addEventListener("keydown", e => {
      if (this.mode === "walk" && !["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) &&
          ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code)) {
        this.keys.add(e.code);
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", e => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
    let drag = null;
    canvas.addEventListener("pointerdown", e => {
      if (this.mode !== "walk") return;
      canvas.focus({ preventScroll: true });
      if (e.pointerType === "mouse" && canvas.requestPointerLock && document.pointerLockElement !== canvas) {
        try { canvas.requestPointerLock()?.catch(() => {}); } catch { /* Drag remains available. */ }
      }
      drag = [e.clientX, e.clientY, e.pointerId];
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", e => {
      if (!drag || drag[2] !== e.pointerId || document.pointerLockElement === canvas) return;
      this.look(e.clientX - drag[0], e.clientY - drag[1]);
      drag = [e.clientX, e.clientY, e.pointerId];
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      canvas.addEventListener(event, () => { drag = null; });
    }
    document.addEventListener("mousemove", e => {
      if (this.mode === "walk" && document.pointerLockElement === canvas) this.look(e.movementX, e.movementY);
    });
    const joystick = document.querySelector("#joystick");
    const update = e => {
      const b = joystick.getBoundingClientRect();
      const x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2;
      const scale = Math.max(32, Math.hypot(x, y));
      this.joy = [x / scale, y / scale];
      joystick.firstElementChild.style.transform = "translate(" + this.joy[0] * 27 + "px," + this.joy[1] * 27 + "px)";
    };
    joystick.addEventListener("pointerdown", e => { joystick.setPointerCapture(e.pointerId); update(e); });
    joystick.addEventListener("pointermove", e => { if (joystick.hasPointerCapture(e.pointerId)) update(e); });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) joystick.addEventListener(event, () => {
      this.joy = [0, 0];
      joystick.firstElementChild.style.transform = "";
    });
  }

  look(dx, dy) {
    this.yaw = (this.yaw + dx * .0037) % (Math.PI * 2);
    this.pitch = clamp(this.pitch - dy * .0037, -1.48, 1.48);
  }

  pickComponent(event, canvas) {
    if (!this.model) return;
    const area = canvas.getBoundingClientRect();
    const cursor = new T.Vector2((event.clientX - area.x) / area.width * 2 - 1,
      1 - (event.clientY - area.y) / area.height * 2);
    const ray = new T.Raycaster();
    ray.setFromCamera(cursor, this.camera);
    for (const hit of ray.intersectObject(this.model.group, true)) {
      let object = hit.object;
      const ranges = object.userData.partRanges;
      const part = ranges ? ranges.findIndex(([end]) => hit.faceIndex < end) : Math.floor(hit.faceIndex / 12);
      const id = object.userData.components?.[part] || (() => {
        for (let item = object; item; item = item.parent) if (item.userData.component) return item.userData.component;
        return null;
      })();
      while (object?.visible) object = object.parent;
      if (!object && id && this.plan.components[id]) {
        this.onComponent(id);
        return;
      }
    }
  }

  selectComponent(id) {
    this.componentSelection = id;
    this.componentOutline.visible = false;
    this.dirty = true;
    if (!id || !this.model || this.mode === "tour" || this.mode === "walk") return;
    this.componentBounds.makeEmpty();
    this.model.group.updateMatrixWorld(true);
    const point = new T.Vector3();
    this.model.group.traverse(node => {
      if (!node.isMesh) return;
      let whole = false;
      for (let object = node; object; object = object.parent) {
        if (!object.visible) return;
        if (object.userData.component === id) whole = true;
      }
      if (whole) { this.componentBounds.expandByObject(node); return; }
      const ids = node.userData.components || [];
      const ranges = node.userData.partRanges;
      const positions = node.geometry.getAttribute("position");
      for (let part = 0; part < ids.length; part++) {
        if (ids[part] !== id) continue;
        const start = ranges ? ranges[part - 1]?.[1] ?? 0 : part * 24;
        const end = ranges ? ranges[part][1] : (part + 1) * 24;
        for (let vertex = start; vertex < Math.min(end, positions.count); vertex++) {
          point.fromBufferAttribute(positions, vertex).applyMatrix4(node.matrixWorld);
          this.componentBounds.expandByPoint(point);
        }
      }
    });
    if (!this.componentBounds.isEmpty()) {
      this.componentBounds.expandByScalar(.045);
      this.componentOutline.visible = true;
    }
  }

  previewColor(id, color) {
    if (this.paintPreview?.length) {
      for (const [material, original] of this.paintPreview) material.color.copy(original);
      this.dirty = true;
    }
    this.paintPreview = [];
    if (!id || !this.model) return;
    const selected = new Set(), shared = new Set();
    this.model.group.traverse(mesh => {
      if (!mesh.isMesh || !mesh.material?.color) return;
      const group = mesh.userData.components;
      let belongs = group?.length && group.every(value => value === id);
      if (!belongs) for (let parent = mesh; parent && parent !== this.model.group; parent = parent.parent) {
        if (parent.userData.component === id) { belongs = true; break; }
      }
      (belongs ? selected : shared).add(mesh.material);
    });
    for (const material of selected) if (!shared.has(material)) {
      this.paintPreview.push([material, material.color.clone()]);
      material.color.set(color);
    }
    this.dirty = true;
  }

  move(x, z) {
    const { plot, floors, roof, stairs } = this.plan;
    if (this.manualStair) return;
    if (x < .13 || x > plot.width - .13 || z < .13 || z > plot.length - .13) {
      const gate = this.plan.gateLayout;
      const angle = gate && (x - gate.x) * gate.inward[0] + (z - gate.z) * gate.inward[1];
      const along = gate?.horizontal ? x : z;
      const open = this.model?.actors.find(actor => actor.id === "gate")?.fraction > .9;
      if (this.level !== (this.plan.groundIndex ?? 0) || !gate || !open || angle < -1 || along < gate.start + radius || along > gate.end - radius) return;
    }
    const current = floors[this.level];
    if (this.level === (this.plan.groundIndex ?? 0)) {
      const gate = this.plan.gateLayout;
      const normal = gate.horizontal ? z - gate.z : x - gate.x;
      const along = gate.horizontal ? x : z;
      const gateOpen = this.model?.actors.find(actor => actor.id === "gate")?.fraction > .88;
      if (Math.abs(normal) < .21 && along > gate.start - radius && along < gate.end + radius && !gateOpen) return;
      if (this.model?.navigation.site.some(r => x > r.x0 - radius && x < r.x1 + radius &&
        z > r.z0 - radius && z < r.z1 + radius)) return;
    }
    const footprint = current?.footprint || roof.footprint || this.plan.footprint;
    if (this.flight === null && this.level !== (this.plan.groundIndex ?? 0) && !within(x, z, footprint, -.02)) {
      const balcony = current?.balconyRect;
      if (!balcony || x < balcony.x + radius || x > balcony.x + balcony.width - radius ||
          z > balcony.z + balcony.length - radius || z < balcony.z - .02) return;
    }
    const ramp = this.plan.ramp;
    if (ramp && this.level === (this.plan.groundIndex ?? 0) && x >= ramp.x - radius && x <= ramp.x + ramp.width + radius &&
        z >= Math.min(ramp.start, ramp.bayEnd) - radius && z <= Math.max(ramp.start, ramp.bayEnd) + radius) return;
    let collisionFloor = this.level;
    if (this.flight !== null) {
      const fraction = (z - stairs.z) / stairs.length;
      const rise = clamp(stairs.reversed ? 1 - fraction : fraction, 0, 1);
      collisionFloor = rise > .42 ? this.flight + 1 : this.flight;
    }
    if (collides(floors[collisionFloor]?.walls ?? roof.walls, x, z, id =>
      !id || !this.model || this.model.actors.some(actor => actor.id === id && actor.fraction > .88))) return;
    if (this.model?.storeys[collisionFloor]?.furnitureSolids.some(r =>
      x > r.x0 - radius && x < r.x1 + radius && z > r.z0 - radius && z < r.z1 + radius)) return;
    if (stairs) {
      const end = stairs.z + stairs.length;
      const inRun = z >= stairs.z && z <= end;
      const inCore = x > stairs.x && x < stairs.x + stairs.width;
      const inLane = x > stairs.x + radius && x < stairs.x + stairs.width - radius;
      const belowStart = stairs.reversed ? this.position.z > end : this.position.z < stairs.z;
      const beyondEnd = stairs.reversed ? this.position.z < stairs.z : this.position.z > end;
      if (stairs.path && inRun && inCore) {
        const low = stairs.path[0][0], high = stairs.path.at(-1)[0];
        const lowPoint = stairs.path[0], highPoint = stairs.path.at(-1);
        const atLow = stairs.portals ? Math.hypot(x - lowPoint[0], z - lowPoint[1]) < stairs.lane / 2 - radius :
          belowStart && Math.abs(x - low) < stairs.lane / 2 - radius;
        const atHigh = stairs.portals ? Math.hypot(x - highPoint[0], z - highPoint[1]) < stairs.lane / 2 - radius :
          belowStart && Math.abs(x - high) < stairs.lane / 2 - radius;
        const rising = atLow && current?.flight;
        const descending = atHigh && this.level > 0 && floors[this.level - 1].flight;
        if (rising || descending) {
          const destination = this.level + (rising ? 1 : -1);
          const points = stairPoints(this.plan, this.level, destination);
          const origin = { ...points[0], ...this.position };
          this.manualStair = new GuidedPlayer();
          this.manualStair.start({ origin, accessibleRooms: 0, steps: [{ type: "stairs",
            points: [origin, ...points.slice(1)], location: "Staircase" }] });
        }
        return;
      } else if (this.flight !== null) {
        if (inRun && !inLane) return;
        if (!inRun) {
          this.level = this.flight + Number(stairs.reversed ? z < stairs.z : z > end);
          this.flight = null;
          this.onLevel(this.level);
        }
      } else if (inRun && inCore) {
        if (!inLane) return;
        if (belowStart && current?.flight) this.flight = this.level;
        else if (beyondEnd && this.level > 0 && floors[this.level - 1].flight) this.flight = this.level - 1;
        else return;
      }
    }
    this.position = { x, z };
  }

  tick(dt) {
    if (this.manualStair) {
      this.manualStair.tick(dt);
      const pose = this.manualStair.pose;
      this.position = { x: pose.x, z: pose.z };
      this.camera.position.set(pose.x, pose.y, pose.z);
      this.camera.rotation.set(pose.pitch, -pose.yaw, 0, "YXZ");
      this.fill.position.copy(this.camera.position);
      if (this.manualStair.status === "finished") {
        this.level = pose.floor;
        this.yaw = pose.yaw;
        this.onLevel(this.level);
        this.manualStair = null;
      }
      return;
    }
    const forward = Number(this.keys.has("KeyW") || this.keys.has("ArrowUp")) -
      Number(this.keys.has("KeyS") || this.keys.has("ArrowDown")) - this.joy[1];
    const strafe = Number(this.keys.has("KeyD")) - Number(this.keys.has("KeyA")) + this.joy[0];
    this.yaw += dt * 1.65 * (Number(this.keys.has("ArrowRight")) - Number(this.keys.has("ArrowLeft")));
    if (forward || strafe) {
      const scale = this.speed * dt / Math.max(1, Math.hypot(forward, strafe));
      this.move(this.position.x + (Math.sin(this.yaw) * forward + Math.cos(this.yaw) * strafe) * scale, this.position.z);
      this.move(this.position.x, this.position.z + (-Math.cos(this.yaw) * forward + Math.sin(this.yaw) * strafe) * scale);
    }
    let y = this.plan.floors[this.level]?.y ?? this.plan.roof.y;
    if (this.flight !== null) {
      const floor = this.plan.floors[this.flight];
      const { z, length, reversed } = this.plan.stairs;
      const fraction = (this.position.z - z) / length;
      y = floor.y + floor.height * clamp(reversed ? 1 - fraction : fraction, 0, 1);
    }
    this.camera.position.set(this.position.x, y + 1.62, this.position.z);
    this.camera.rotation.set(this.pitch, -this.yaw, 0, "YXZ");
    this.fill.position.copy(this.camera.position);
  }

  liftNearby() {
    const r = this.plan.lift;
    return Boolean(r && this.level < this.plan.floors.length && this.plan.floors.length > 1 &&
      Math.hypot(this.position.x - r.x - r.width / 2, this.position.z - r.z - r.length / 2) < 1.95);
  }

  useLift(level) {
    if (!this.liftNearby() || level < 0 || level >= this.plan.floors.length) return;
    this.level = level;
    this.flight = null;
    this.onLevel(level);
  }

  async exportModel(binary = true) {
    if (!this.model) throw new Error("Generate a design first.");
    this.previewColor();
    await Promise.all(this.model.textures);
    const copy = this.model.group.clone(true);
    copy.traverse(child => { child.visible = true; });
    this.plan.floors.forEach((floor, i) => {
      const storey = copy.children[i];
      storey.position.y = floor.y;
      storey.userData.rooms = floor.rooms.map(({ uid, name, x, z, width, length, height, placement }) =>
        ({ uid, name, x, z, width, length, height, placement }));
    });
    copy.children[this.plan.floors.length].position.y = this.plan.roof.y;
    const result = await new GLTFExporter().parseAsync(copy, { binary, onlyVisible: false });
    return binary ? new Blob([result], { type: "model/gltf-binary" }) :
      new Blob([JSON.stringify(result, null, 2)], { type: "model/gltf+json" });
  }
}

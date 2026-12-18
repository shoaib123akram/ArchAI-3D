import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const iron = "#34423b";
const rough = { Matte: .91, Satin: .56, Gloss: .26 };
const bounds = (value, min, max) => Math.min(max, Math.max(min, value));

function box(parts, x, y, z, w, h, d, turn = 0) {
  if (w <= .003 || h <= .003 || d <= .003) return;
  parts.push(new T.BoxGeometry(w, h, d).rotateZ(turn).translate(x, y, z));
}

function beam(parts, x0, y0, x1, y1, width, depth) {
  box(parts, (x0 + x1) / 2, (y0 + y1) / 2, 0, Math.hypot(x1 - x0, y1 - y0), width, depth,
    Math.atan2(y1 - y0, x1 - x0));
}

function addParts(group, parts, material) {
  if (!parts.length) return;
  const mesh = new T.Mesh(mergeGeometries(parts), material);
  parts.forEach(shape => shape.dispose());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

export function makeGate(s, direction = s.direction) {
  const root = new T.Group();
  root.name = "Main gate";
  root.userData.component = "gate";
  const panels = s.panels === "Double" ? 2 : 1;
  const right = panels === 1 ? s.width : s.width * (1 - (s.panelShare ?? 50) / 100);
  const t = s.thickness;
  const arch = s.shape !== "Rectangular";
  const glazed = s.material === "Glass" || s.style === "Glass and metal";
  const topAt = x => s.height - (arch ? s.height * (s.shape === "Curved" ? .13 : .23) * (2 * x / s.width) ** 2 : 0);
  const metal = ["Steel", "Iron", "Aluminum"].includes(s.material) || s.style === "Steel";
  const finish = new T.MeshStandardMaterial({ color: s.color, metalness: metal ? .55 : .06,
    roughness: s.material === "Timber" ? .76 : rough[s.surface] ?? .56 });
  const accents = new T.MeshStandardMaterial({ color: new T.Color(s.color).lerp(new T.Color("#c3a37a"), .46), roughness: .62 });
  const glazing = glazed ? new T.MeshStandardMaterial({ color: new T.Color(s.color).lerp(new T.Color("#abd3d8"), .55),
    roughness: .25, transparent: true, opacity: .53, depthWrite: false }) : null;
  const posts = new T.MeshStandardMaterial({ color: iron, roughness: .7 });
  const actors = [];
  for (let i = 0; i < panels; i++) {
    const panel = i === 0 ? right : s.width - right;
    const frameWidth = bounds(panel * .047, .035, .085);
    const origin = -s.width / 2 + (i === 0 ? 0 : right);
    const hingeRight = panels === 2 && i === 1;
    const hinge = hingeRight ? origin + panel : origin;
    const group = new T.Group();
    group.name = "Gate panel " + (i + 1);
    group.position.x = hinge;
    root.add(group);
    const parts = [], details = [], panes = [];
    const localX = x => x - hinge;
    const x0 = origin + .022, x1 = origin + panel - .022;
    const style = s.style;
    const horizontal = ["Modern horizontal", "Wooden", "Steel"].includes(style);
    const solid = style === "Rectangular" || style === "Custom";
    for (const x of [x0, x1]) {
      const h = topAt(x);
      box(parts, localX(x), h / 2, 0, frameWidth, h - .05, t);
    }
    beam(parts, localX(x0), .11, localX(x1), .11, frameWidth, t);
    for (let k = 0; k < (arch ? 10 : 1); k++) {
      const n = arch ? 10 : 1;
      const a = x0 + (x1 - x0) * k / n, b = x0 + (x1 - x0) * (k + 1) / n;
      beam(parts, localX(a), topAt(a) - frameWidth / 2, localX(b), topAt(b) - frameWidth / 2, frameWidth, t);
    }
    if (glazed) {
      const pieces = arch ? 14 : 1;
      for (let k = 0; k < pieces; k++) {
        const x = x0 + (x1 - x0) * (k + .5) / pieces;
        const high = topAt(x) - .06;
        box(panes, localX(x), (high + .13) / 2, 0, (x1 - x0) / pieces, high - .13, t * .40);
      }
    } else if (horizontal && !arch) {
      const step = style === "Wooden" ? .16 : .13;
      for (let y = .21; y < s.height - .11; y += step) {
        box(parts, localX((x0 + x1) / 2), y, 0, x1 - x0, step * .72, t * .76);
      }
    } else {
      const count = Math.max(2, Math.ceil(panel / (style === "Traditional decorative" ? .16 : .18)));
      const step = (x1 - x0) / count;
      for (let j = 0; j < count; j++) {
        const x = x0 + step * (j + .5), high = topAt(x) - .065;
        box(parts, localX(x), (high + .13) / 2, 0, step * (solid ? .99 : .39), high - .13, t * .72);
        if (style === "Traditional decorative" || style === "Decorative metal") {
          beam(details, localX(x) - .035, high * .66, localX(x) + .035, high * .72, .022, t * 1.18);
          beam(details, localX(x) - .035, high * .72, localX(x) + .035, high * .66, .022, t * 1.18);
        }
      }
    }
    let pattern = s.pattern;
    if (pattern === "None" && style === "Geometric patterned") pattern = "Diamond";
    if (pattern === "None" && ["Traditional decorative", "Decorative metal"].includes(style)) pattern = "Sunburst";
    if (pattern !== "None") {
      const x = localX((x0 + x1) / 2), y = s.height * .49;
      const width = Math.min(panel * .34, .59), h = s.height * .22;
      if (pattern === "Diamond") {
        for (const [a, b] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
          beam(details, x + a * width, y, x, y + b * h, .027, t * 1.29);
        }
      } else if (pattern === "Cross") {
        beam(details, x - width, y - h, x + width, y + h, .028, t * 1.29);
        beam(details, x - width, y + h, x + width, y - h, .028, t * 1.29);
      } else {
        for (let k = 0; k < 10; k++) {
          const a = k * Math.PI / 5;
          beam(details, x, y, x + Math.cos(a) * width, y + Math.sin(a) * h, .021, t * 1.29);
        }
      }
    }
    box(details, localX(hingeRight ? x0 + .10 : x1 - .10), s.height * .52, t * .56, .095, .065, .055);
    addParts(group, parts, finish);
    addParts(group, details, accents);
    if (glazing) addParts(group, panes, glazing);
    actors.push({ group, hinge, hingeRight, panel });
  }
  const site = [];
  const post = Math.max(.18, t * 2);
  for (const sign of [-1, 1]) {
    const x = (s.width / 2 + post / 2) * sign;
    box(site, x, s.height / 2, 0, post, s.height + .1, post);
    box(site, x, s.height + .075, 0, post * 1.15, .055, post * 1.15);
    if (s.operation === "Automatic") box(site, x + sign * .06, .18, .09, .17, .34, .16);
  }
  addParts(root, site, posts);
  return {
    root,
    open(fraction) {
      for (const { group, hinge, hingeRight, panel } of actors) {
        if (s.mechanism === "Sliding") {
          const sign = panels === 2 ? (hingeRight ? 1 : -1) : direction === "Left" ? 1 : -1;
          group.position.set(hinge + sign * panel * fraction, 0, t * 1.65 * fraction);
        } else {
          const sign = (hingeRight ? 1 : -1) * (direction === "Outward" ? -1 : 1);
          group.rotation.y = sign * Math.PI / 2 * fraction;
        }
      }
    },
  };
}

export function gateDirection(settings, inferred = "Inward") {
  if (settings.mechanism === "Sliding") return ["Left", "Right"].includes(settings.direction) ? settings.direction : "Left";
  return ["Inward", "Outward"].includes(settings.direction) ? settings.direction : inferred;
}

export class GatePreview {
  constructor(host) {
    this.scene = new T.Scene();
    this.scene.background = new T.Color("#cbd5e1");
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.4));
    host.append(this.renderer.domElement);
    this.renderer.domElement.setAttribute("aria-label", "Interactive gate preview");
    this.camera = new T.PerspectiveCamera(39, 1, .05, 80);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.addEventListener("change", () => this.render());
    this.scene.add(new T.HemisphereLight("#fff9ed", "#8a917e", 2.5));
    const key = new T.DirectionalLight("#fff7de", 2.2);
    key.position.set(-3, 7, -5);
    this.scene.add(key);
    new ResizeObserver(() => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
      this.render();
    }).observe(host);
  }

  render() { this.renderer.render(this.scene, this.camera); }

  update(settings, open) {
    if (this.gate) {
      this.scene.remove(this.gate.root);
      const materials = new Set();
      this.gate.root.traverse(node => {
        if (node.isMesh) { node.geometry.dispose(); materials.add(node.material); }
      });
      materials.forEach(material => material.dispose());
    }
    this.gate = makeGate(settings, gateDirection(settings));
    this.scene.add(this.gate.root);
    this.gate.open(open);
    const size = Math.max(settings.width, settings.height, 1);
    const distance = size * Math.max(1, 1 / this.camera.aspect);
    this.orbit.target.set(0, settings.height / 2, 0);
    this.camera.position.set(-distance * .52, settings.height * .95, -distance * 1.65);
    this.orbit.minDistance = size * .35;
    this.orbit.maxDistance = size * 5;
    this.orbit.update();
    this.render();
  }

  opening(value) { this.gate?.open(value); this.render(); }
}

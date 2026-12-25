import * as T from "three";

const cube = new T.BoxGeometry(1, 1, 1);
const sphere = new T.IcosahedronGeometry(1, 1);
const cylinder = new T.CylinderGeometry(1, 1, 1, 16);
let finishes;

function texture(kind, repeat) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  let seed = 314159;
  const random = () => (seed = Math.imul(1664525, seed) + 1013904223 | 0, (seed >>> 0) / 2 ** 32);
  ctx.fillStyle = { stone: "#a8957c", plaster: "#dfd5c1", timber: "#a47147", ceramic: "#c2bbab", oak: "#bb9569" }[kind];
  ctx.fillRect(0, 0, 256, 256);
  if (kind === "stone" || kind === "ceramic") {
    const size = kind === "stone" ? 32 : 64;
    for (let y = 0; y < 256; y += size) {
      const stagger = kind === "stone" && y % 64 ? 40 : 0;
      for (let x = -stagger; x < 256; x += kind === "stone" ? 80 : 64) {
        ctx.fillStyle = random() > .45 ? "rgba(255,246,222,.13)" : "rgba(53,42,31,.15)";
        ctx.fillRect(x + 1, y + 1, (kind === "stone" ? 80 : 64) - 2, size - 2);
      }
      ctx.fillStyle = "#675f54";
      ctx.fillRect(0, y, 256, 1);
    }
  }
  if (kind === "timber" || kind === "oak") {
    for (let x = 0; x < 256; x += 32) {
      ctx.fillStyle = random() > .5 ? "#69462845" : "#e8bb8050";
      ctx.fillRect(x, 0, 31, 256);
      ctx.fillStyle = "#3d251456";
      ctx.fillRect(x, kind === "oak" ? 0 : 5, 1, 256);
    }
    for (let i = 0; i < 235; i++) {
      const x = random() * 256, y = random() * 256;
      ctx.fillStyle = random() > .5 ? "#f5c78d37" : "#4c2c233d";
      ctx.fillRect(x, y, .4 + random(), 12 + random() * 56);
    }
  }
  const image = ctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < image.data.length; i += 4) {
    const shading = (random() - .5) * (kind === "plaster" ? 14 : 22);
    for (let c = 0; c < 3; c++) image.data[i + c] += shading;
  }
  ctx.putImageData(image, 0, 0);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  map.anisotropy = 4;
  return map;
}

function materials() {
  if (finishes) return finishes;
  const solid = (color, roughness = .68, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
  const mapped = (kind, repeat, roughness) => new T.MeshStandardMaterial({ map: texture(kind, repeat), roughness });
  finishes = {
    concrete: mapped("plaster", 2, .78), stone: mapped("stone", 2, .88),
    timber: mapped("timber", 1, .58), oak: mapped("oak", 3, .54), tile: mapped("ceramic", 2, .54),
    steel: solid("#333735", .29, .62), frame: solid("#292c29", .38, .52), roof: solid("#4c4840", .9),
    glass: new T.MeshPhysicalMaterial({ color: "#8caaad", transparent: true, opacity: .43, metalness: .39,
      roughness: .17, clearcoat: .8, side: T.DoubleSide, depthWrite: false }),
    curtain: solid("#9a8a73"), ground: solid("#58534a"), path: solid("#857e70"), soil: solid("#494a35"),
    moss: solid("#5e6950"), leaf: solid("#687450"), leafLight: solid("#81906a"), leafDark: solid("#454d36"),
    white: solid("#e6ddd0", .44), dark: solid("#242825", .38), fabric: solid("#a88e77", .98),
    linen: solid("#bdb4a1", .96), bedrock: solid("#5c544a"), bronze: solid("#9f744d", .32, .59),
    glow: new T.MeshBasicMaterial({ color: "#ffd09a" }), screen: solid("#1f2930", .27, .5),
    paint: solid("#8f9a94", .25, .61), rubber: solid("#282824", .9),
  };
  return finishes;
}

function mesh(root, geo, material, x, y, z, w, h, d) {
  const part = new T.Mesh(geo, material);
  part.position.set(x, y, z);
  part.scale.set(w, h, d);
  part.castShadow = !material.transparent;
  part.receiveShadow = !material.transparent;
  root.add(part);
  return part;
}

function box(root, material, x, y, z, w, h, d) {
  return mesh(root, cube, material, x, y, z, w, h, d);
}

function group(root, x = 0, y = 0, z = 0, angle = 0) {
  const result = new T.Group();
  result.position.set(x, y, z);
  result.rotation.y = angle;
  root?.add(result);
  return result;
}

function windowBay(root, x, y, z, w, h, angle = 0, panes = 3, glowing = false) {
  const m = materials(), bay = group(root, x, y, z, angle);
  if (glowing) {
    box(bay, m.curtain, 0, 0, -.24, w, h, .08);
    box(bay, m.glow, 0, h / 2 - .17, -.14, w - .22, .04, .06);
  }
  box(bay, m.glass, 0, 0, 0, w, h, .026);
  for (let i = 0; i <= panes; i++) box(bay, m.frame, w * (i / panes - .5), 0, .026, .057, h + .07, .11);
  for (const v of [-1, 1]) box(bay, m.frame, 0, v * h / 2, .026, w + .07, .058, .11);
  return bay;
}

function railing(root, x, y, z, w, angle = 0) {
  const m = materials(), run = group(root, x, y, z, angle);
  const sections = Math.ceil(w / 1.6);
  box(run, m.glass, 0, .53, 0, w, .91, .025);
  for (let i = 0; i <= sections; i++) box(run, m.steel, w * (i / sections - .5), .52, 0, .043, 1.04, .055);
  box(run, m.steel, 0, 1.02, 0, w + .08, .045, .063);
}

function foliage(root, x, y, z, scale = 1, variation = 0) {
  const m = materials();
  const shrub = group(root, x, y, z, variation);
  const colors = [m.leaf, m.leafDark, m.leafLight];
  for (let i = 0; i < 5; i++) {
    const angle = i * 2.4;
    const crown = mesh(shrub, sphere, colors[i % 3], Math.cos(angle) * scale * .36,
      scale * (.42 + i % 3 * .17), Math.sin(angle) * scale * .36, scale * .49, scale * .64, scale * .52);
    crown.rotation.y = angle;
  }
}

function tree(root, x, z, scale = 1) {
  const m = materials(), branch = group(root, x, 0, z);
  mesh(branch, cylinder, m.timber, 0, 1.1 * scale, 0, .11 * scale, 2.2 * scale, .11 * scale);
  foliage(branch, 0, 1.8 * scale, 0, scale * 1.5, x);
  foliage(branch, -.45 * scale, 1.37 * scale, .24 * scale, scale, z);
}

function planter(root, x, z, w = 1.8) {
  const m = materials();
  box(root, m.stone, x, .16, z, w, .32, .52);
  box(root, m.soil, x, .326, z, w - .09, .025, .44);
  const count = Math.ceil(w / .48);
  for (let i = 0; i < count; i++) foliage(root, x + w * ((i + .5) / count - .5), .33, z, .32, i);
}

function timbers(root, x, y, z, width, height, spacing = .18) {
  const m = materials();
  const count = Math.floor(width / spacing);
  for (let i = 0; i < count; i++) box(root, m.timber, x + (i - (count - 1) / 2) * spacing, y, z, spacing * .52, height, .12);
}

function gate(root, w = 5.1) {
  const m = materials();
  for (const side of [-1, 1]) {
    box(root, m.stone, side * (w / 2 + .18), .9, 0, .36, 1.8, .48);
    box(root, m.glow, side * (w / 2 + .18), 1.47, .25, .09, .22, .035);
  }
  timbers(root, 0, .81, .015, w - .16, 1.46, .13);
  for (const x of [-w / 2, 0, w / 2]) box(root, m.frame, x, .82, .035, .075, 1.57, .12);
  for (const y of [.08, 1.56]) box(root, m.frame, 0, y, .035, w, .065, .13);
  box(root, m.bronze, -.1, .84, .13, .055, .23, .05);
}

function car(root, x, z, angle = 0) {
  const m = materials(), g = group(root, x, 0, z, angle);
  const body = mesh(g, sphere, m.paint, 0, .56, 0, .93, .39, 2.33);
  body.rotation.y = .02;
  mesh(g, sphere, m.screen, 0, .88, -.27, .78, .44, 1.31);
  mesh(g, sphere, m.paint, 0, 1.085, -.30, .66, .18, .98);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const wheel = mesh(g, cylinder, m.rubber, side * .82, .31, end * 1.39, .33, .24, .33);
      wheel.rotation.z = Math.PI / 2;
      const hub = mesh(g, cylinder, m.steel, side * .951, .31, end * 1.39, .19, .018, .19);
      hub.rotation.z = Math.PI / 2;
    }
    box(g, m.glow, side * .51, .61, 1.97, .24, .07, .06);
  }
}

function sofa(root, x, z, width = 2.4, angle = 0, material = materials().fabric) {
  const m = materials(), g = group(root, x, 0, z, angle);
  box(g, m.frame, 0, .15, 0, width - .17, .22, .8);
  box(g, material, 0, .36, .04, width, .31, .86);
  box(g, material, 0, .65, -.34, width, .57, .18);
  for (const side of [-1, 1]) box(g, material, side * (width / 2 - .075), .52, .015, .15, .33, .85);
  const seats = Math.max(1, Math.round(width / .77));
  for (let i = 0; i < seats; i++) box(g, m.linen, (i - (seats - 1) / 2) * (width - .35) / seats, .52, .069, (width - .38) / seats, .12, .62);
}

function table(root, x, z, w, d, h = .76) {
  const m = materials();
  box(root, m.timber, x, h, z, w, .08, d);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    box(root, m.frame, x + a * (w / 2 - .1), h / 2, z + b * (d / 2 - .1), .065, h, .065);
  }
}

function staircase(root, width = 1.3, run = 4.5, height = 3, steps = 16) {
  const m = materials();
  const tread = run / steps, rise = height / steps;
  for (let i = 0; i < steps; i++) {
    const y = (i + 1) * rise;
    const z = run / 2 - (i + .5) * tread;
    box(root, m.timber, 0, y, z, width, .11, tread + .035);
    if (i % 3 === 0 || i === steps - 1) {
      for (const side of [-1, 1]) box(root, m.steel, side * width * .46, y + .47, z, .04, .94, .04);
    }
  }
  const diagonal = Math.hypot(height - rise, run - tread);
  for (const side of [-1, 1]) {
    for (const offset of [-.15, .94]) {
      const rail = box(root, m.frame, width * side * .46, (height + rise) / 2 + offset, 0, .09, .07, diagonal);
      rail.rotation.x = Math.atan2(height - rise, run - tread);
    }
  }
}

function pergola(root, w, d, h) {
  const m = materials();
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
    box(root, m.steel, x, h / 2, z, .13, h, .13);
  }
  for (const z of [-d / 2, d / 2]) box(root, m.steel, 0, h, z, w + .2, .17, .15);
  for (let x = -w / 2; x <= w / 2 + .01; x += .29) box(root, m.timber, x, h + .1, 0, .10, .13, d + .28);
}

function entryDoor(root, x, y, z, w = 1.48) {
  const m = materials();
  box(root, m.frame, x, y, z, w + .16, 2.55, .14);
  box(root, m.timber, x, y, z + .08, w, 2.43, .10);
  box(root, m.bronze, x + w * .32, y, z + .15, .042, .48, .06);
}

export function makeResidence() {
  const m = materials(), root = group();
  const floors = [], fronts = [], roofs = [];
  const base = group(root);
  box(base, m.ground, 0, -.29, 0, 19, .52, 20.5);
  box(base, m.soil, 0, -.005, 0, 18.72, .07, 20.24);
  box(base, m.path, -3.78, .024, 6.95, 4.9, .07, 6.1);
  for (let i = 0; i <= 6; i++) box(base, m.tile, -.25, .044, 6.05 + i * .56, 1.6, .075, .48);
  box(base, m.path, 2.7, .018, -7.4, 7.4, .06, 2.9);
  for (const x of [-8.8, 8.8]) box(base, m.stone, x, .47, -.15, .24, .95, 19.5);
  box(base, m.stone, 0, .47, -9.86, 17.6, .95, .24);
  for (const [x, w] of [[-8.13, 1.38], [4.12, 9.35]]) box(base, m.stone, x, .57, 9.7, w, 1.17, .31);
  for (const [x, z, scale] of [[7.35, 5.4, 1.12], [-7.55, 2.6, .85], [7.24, -6.6, 1.05], [-6.9, -7.8, .8]]) tree(base, x, z, scale);
  for (let i = 0; i < 10; i++) foliage(base, 8.1, .02, -7.9 + i * 1.7, .55, i);
  for (let i = 0; i < 4; i++) planter(base, 2.45 + i * 1.54, 8.9, 1.3);
  gate(group(base, -3.78, .04, 9.68), 4.88);
  for (const x of [1.23, 6.4]) box(base, m.glow, x, .95, 9.87, .15, .12, .04);

  for (const [i, y, x, w, z, d] of [[0,.04,0,12.4,-.55,11.8],[1,3.34,.13,12.6,-.76,10.85],[2,6.58,-.64,10.2,-1.08,9.68]]) {
    const floor = group(root, x, y, z), front = group(floor), roof = group(floor);
    floors.push(floor); fronts.push(front); roofs.push(roof);
    const facade = d / 2, edge = w / 2, h = i === 2 ? 3.0 : 3.12;
    box(floor, m.concrete, 0, .04, 0, w + .13, .27, d + .13);
    box(floor, i === 0 ? m.tile : m.oak, 0, .193, 0, w - .13, .044, d - .15);
    box(roof, m.concrete, 0, h + .04, 0, w + .46, .26, d + .5);
    box(roof, m.roof, 0, h + .18, 0, w + .22, .045, d + .23);
    for (const side of [-1, 1]) {
      const wing = group(floor, side * edge, 0, -.36, side * Math.PI / 2);
      box(wing, i === 1 && side === 1 ? m.stone : m.concrete, 0, 1.67, 0, d * .48, 2.91, .21);
      box(wing, m.concrete, 0, 2.85, .01, d - .52, .51, .22);
      windowBay(wing, -d * .34, 1.45, .032, d * .27, 2.28, 0, 2, true);
      windowBay(wing, d * .34, 1.45, .032, d * .20, 2.28, 0, 2, true);
    }
    const rear = group(floor, 0, 0, -facade, Math.PI);
    box(rear, m.stone, -edge + 1.05, 1.62, 0, 2.12, 2.9, .24);
    box(rear, m.concrete, .4, 2.86, 0, w - .4, .49, .24);
    windowBay(rear, 1, 1.48, 0, w - 2.9, 2.3, 0, 4, true);
    box(floor, m.concrete, -1.76, 1.49, -.95, .17, 2.6, d * .61);
    box(floor, m.concrete, 2.6, 1.49, -3.26, w * .32, 2.6, .17);
    if (i === 0) {
      box(front, m.stone, -edge + .36, 1.55, facade, .74, 2.9, .36);
      box(front, m.concrete, -3.65, 2.61, facade + .28, 4.55, .44, 1.09);
      box(front, m.timber, -3.66, 1.27, facade - 1.66, 3.94, 2.15, .09);
      for (let r = 0; r < 7; r++) box(front, m.frame, -3.66, .39 + r * .28, facade - 1.60, 3.88, .021, .035);
      car(floor, -3.62, facade - .14);
      box(front, m.stone, -.56, 1.54, facade + .08, 2.06, 2.89, .32);
      entryDoor(front, -.56, 1.4, facade + .31, 1.43);
      box(front, m.glow, .25, 1.85, facade + .28, .043, .49, .04);
      windowBay(front, 2.99, 1.48, facade + .03, 4.65, 2.43, 0, 4, true);
      box(front, m.stone, edge - .33, 1.57, facade, .66, 2.94, .38);
      box(front, m.concrete, 2.22, 2.81, facade + .43, 7.67, .24, 1.07);
      sofa(floor, 3.08, 2.46, 2.55, Math.PI);
      table(floor, 3.07, 1.05, 1.46, .69, .42);
      box(floor, m.timber, 4.32, .52, -1.85, 2.48, .45, .42);
      box(floor, m.screen, 4.32, 1.18, -1.85, 1.57, .83, .06);
    } else {
      const terraceWidth = i === 1 ? 8.3 : 5.8, terraceX = i === 1 ? 1.65 : -.8;
      box(front, m.concrete, terraceX, .13, facade + .79, terraceWidth, .24, 1.75);
      box(front, m.tile, terraceX, .272, facade + .79, terraceWidth - .12, .045, 1.64);
      railing(front, terraceX, .30, facade + 1.6, terraceWidth);
      railing(front, terraceX + terraceWidth / 2, .30, facade + .79, 1.62, Math.PI / 2);
      planter(group(front, terraceX + terraceWidth / 2 - .98, .28, facade + 1.08), 0, 0, 1.55);
      windowBay(front, 1.53, 1.51, facade + .01, w * .61, 2.40, 0, 4, true);
      box(front, m.stone, -edge + 1.45, 1.58, facade + .16, 2.9, 2.77, .30);
      timbers(front, -edge + 1.44, 1.56, facade + .37, 2.55, 2.62);
      box(front, m.concrete, 1.23, h + .01, facade + .62, w * .75, .31, 1.56);
      box(floor, m.concrete, -.26, 1.51, -1.25, w * .37, 2.57, .18);
      if (i === 2) pergola(group(roof, 2.64, h + .22, -.1), 3.36, 3.1, 2.35);
    }
    if (i < 2) staircase(group(floor, -.45, .21, -2.75), 1.24, 4.5, 3.04);
  }
  root.userData.architecture = { floors, fronts, roofs, base };
  return root;
}

function openRoom(root, w, d, h, tiled = false, glazing = true) {
  const m = materials();
  box(root, m.concrete, 0, -.18, 0, w + .26, .35, d + .25);
  box(root, tiled ? m.tile : m.oak, 0, .015, 0, w, .05, d);
  box(root, m.concrete, -w / 2, h / 2, 0, .16, h, d + .16);
  if (!glazing) box(root, m.concrete, 0, h / 2, -d / 2, w, h, .16);
  else {
    const span = w * .68;
    box(root, m.concrete, 0, .43, -d / 2, w, .86, .16);
    box(root, m.concrete, 0, h - .20, -d / 2, w, .4, .16);
    for (const side of [-1,1]) box(root, m.concrete, side * (w + span) / 4, h / 2, -d / 2, (w - span) / 2, h, .16);
    windowBay(root, 0, (.86 + h - .4) / 2, -d / 2, span, h - 1.26, 0, 3);
  }
  box(root, m.white, -w / 2 + .1, .09, 0, .05, .15, d);
  box(root, m.white, 0, .09, -d / 2 + .1, w, .15, .05);
}

function kitchen(root, w, d) {
  const m = materials(), rear = -d / 2 + .45;
  box(root, m.timber, 0, .45, rear, w - .65, .87, .71);
  box(root, m.stone, 0, .92, rear, w - .57, .09, .78);
  for (let x = -w / 2 + .82; x < w / 2 - .30; x += .42) {
    box(root, m.frame, x, .68, rear + .37, .19, .022, .019);
  }
  box(root, m.steel, -.95, .953, rear, .70, .045, .46);
  box(root, m.dark, -.95, .984, rear, .56, .013, .35);
  box(root, m.steel, -.95, 1.06, rear - .2, .035, .22, .035);
  box(root, m.dark, 1.02, .98, rear, .68, .035, .52);
  for (const x of [.83,1.20]) for (const z of [rear - .11,rear + .11]) mesh(root, cylinder, m.steel, x, 1.003, z, .095, .021, .095);
  box(root, m.timber, .35, .46, .35, 2.16, .9, .92);
  box(root, m.stone, .35, .95, .35, 2.30, .12, 1.01);
}

function bathroom(root, w, d) {
  const m = materials();
  box(root, m.stone, -w / 2 + .16, 1.11, -.88, .18, 2.22, 1.9);
  box(root, m.glass, -.25, .99, -1.02, .04, 1.98, 1.38);
  box(root, m.steel, -1.35, 1.52, -1.4, .04, .64, .04);
  box(root, m.steel, -1.15, 1.84, -1.4, .42, .033, .07);
  box(root, m.timber, .82, .56, -d / 2 + .4, 1.25, .47, .51);
  box(root, m.white, .82, .84, -d / 2 + .4, 1.27, .11, .59);
  box(root, m.glass, .82, 1.52, -d / 2 + .19, 1, .92, .035);
  mesh(root, sphere, m.white, 1.03, .34, .51, .32, .28, .45);
  box(root, m.white, 1.03, .48, .12, .55, .63, .29);
}

function dining(root) {
  const m = materials();
  table(root, .06, .02, 2.39, 1.01);
  for (const z of [-.83, .86]) for (const x of [-.8, .05, .91]) {
    sofa(root, x, z, .55, z < 0 ? 0 : Math.PI, m.timber);
    mesh(root, cylinder, m.white, x, .815, z * .35, .14, .018, .14);
  }
  const pendant = mesh(root, cylinder, m.bronze, .05, 1.97, 0, .30, .13, .30);
  pendant.castShadow = false;
  mesh(root, cylinder, m.glow, .05, 1.89, 0, .24, .026, .24);
  box(root, m.steel, .05, 2.43, 0, .017, .78, .017);
}

function vehicleBay(root, w, d, h, basement) {
  const m = materials();
  openRoom(root, w, d, h, true, false);
  if (!basement) {
    const z = -d / 2 + .117;
    box(root, m.timber, 0, 1.23, z, w - .64, 2.24, .11);
    for (let i = 0; i < 10; i++) box(root, m.steel, 0, .24 + i * .225, z + .063, w - .66, .017, .025);
    car(root, 0, .15);
    return;
  }
  for (const x of [-3.42,-.58]) box(root, m.glow, x, .055, -.75, .032, .012, 5.6);
  car(root, -2.25, -.57);
  car(root, .65, -.57);
  const ramp = box(root, m.roof, 2.85, .52, 1.13, 1.88, .18, 5.65);
  ramp.rotation.x = -.20;
  for (const x of [1.89,3.79]) box(root, m.stone, x, .5, 1.1, .1, .88, 5.6);
  for (const x of [-3.65,.08]) box(root, m.concrete, x, 1.5, -3.55, .33, 3, .38);
  box(root, m.concrete, -1.91, h, -2.96, 3.85, .24, 2.89);
  box(root, m.glow, -1.66, h - .16, -2.75, 2.32, .038, .075);
}

export function makeSpace(spec) {
  if (spec.key === "residence") return makeResidence();
  const { key, width:w, length:d, height:h } = spec;
  const root = group(), m = materials();
  if (key === "gate") {
    box(root, m.stone, 0, -.115, 0, w + 2.6, .23, 1.44);
    gate(root, w);
    for (const x of [-1, 1]) box(root, m.stone, x * (w / 2 + .87), .55, 0, 1.16, 1.10, .3);
    return root;
  }
  if (["balcony","rooftop"].includes(key)) {
    box(root, m.concrete, 0, -.13, 0, w, .26, d);
    box(root, m.tile, 0, .019, 0, w - .05, .05, d - .05);
    railing(root, 0, .04, d / 2 - .07, w - .14);
    for (const x of [-1,1]) railing(root, x * (w / 2 - .07), .04, .05, d - .22, Math.PI / 2);
    planter(root, -w * .28, -d * .30, 1.75);
    planter(root, w * .28, -d * .30, 1.75);
    if (key === "rooftop") {
      pergola(group(root, .55, .07, -.70), w * .58, d * .55, h - .18);
      sofa(root, .72, -1.30, 2.64);
      table(root, .72, .02, 1.53, .70, .44);
      box(root, m.stone, 0, .45, -d / 2 + .05, w, .9, .17);
    } else {
      box(root, m.stone, 0, .53, -d / 2, w, 1.08, .18);
      timbers(root, 0, .55, -d / 2 + .141, w - .2, 1.04, .150);
    }
    return root;
  }
  if (["garage","basement"].includes(key)) {
    vehicleBay(root, w, d, h, key === "basement");
    return root;
  }

  openRoom(root, w, d, h, ["kitchen","bathroom"].includes(key), !["bathroom","staircase"].includes(key));
  if (key === "bedroom") entryDoor(group(root, -w / 2 + .099, 0, d * .24, Math.PI / 2), 0, 1.28, 0, .89);
  if (key === "kitchen") kitchen(root, w, d);
  if (key === "bathroom") bathroom(root, w, d);
  if (key === "lounge" || key === "drawing") {
    box(root, m.linen, 0, .056, .34, 2.95, .033, 2.62);
    sofa(root, 0, 1.34, 2.69, Math.PI);
    table(root, .08, .24, 1.49, .80, .41);
    if (key === "drawing") {
      sofa(root, -1.74, -.12, 1.29, Math.PI / 2);
      sofa(root, 1.72, -.12, 1.29, -Math.PI / 2);
      planter(root, -1.75, -1.72, .73);
    } else {
      box(root, m.timber, .09, .65, -1.78, 2.65, .39, .47);
      box(root, m.screen, .09, 1.31, -1.80, 1.97, .99, .09);
    }
  }
  if (key === "dining") dining(root);
  if (key === "staircase") {
    staircase(group(root, .28, .05, .44), 1.47, 4.48, 2.93);
    box(root, m.oak, .27, 2.99, -2.49, 1.56, .19, 1.52);
  }
  if (key === "office") {
    for (const x of [-1.47, 1.46]) {
      table(root, x, -.51, 1.59, .76);
      box(root, m.screen, x, 1.11, -.79, .66, .39, .055);
      box(root, m.steel, x, .84, -.79, .047, .16, .10);
      sofa(root, x, .44, .49, Math.PI, m.frame);
    }
    planter(root, 2.42, -1.93, .73);
  }
  return root;
}

export function disposeSpace(root) {
  // Gallery models share their meshes' geometries and finishes.
  root.removeFromParent();
}

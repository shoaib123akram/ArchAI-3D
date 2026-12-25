import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildModel, disposeModel } from "./model.js";

const motion = matchMedia("(prefers-reduced-motion: reduce)");
const frontVectors = { South: [0,0,1], North: [0,0,-1], East: [1,0,0], West: [-1,0,0] };

function bounds(rect, elevation, height, margin = 0) {
  return new T.Box3(new T.Vector3(rect.x - margin, elevation, rect.z - margin),
    new T.Vector3(rect.x + rect.width + margin, elevation + height, rect.z + rect.length + margin));
}

function clip(box) {
  return [
    new T.Plane(vec([1,0,0]), -box.min.x), new T.Plane(vec([-1,0,0]), box.max.x),
    new T.Plane(vec([0,1,0]), -box.min.y), new T.Plane(vec([0,-1,0]), box.max.y),
    new T.Plane(vec([0,0,1]), -box.min.z), new T.Plane(vec([0,0,-1]), box.max.z),
  ];
}

const rangePadding = .82;
let reflection;
function environment() {
  if (reflection) return reflection;
  const w = 128, h = 64;
  const buffer = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const sky = Math.max(0, 1 - y / (h * .5));
    const glow = Math.exp(-((x - 34) ** 2 / 275 + (y - 26) ** 2 / 67)) * 1.7;
    buffer.set([.13 + .33 * sky + glow, .12 + .41 * sky + glow * .71, .10 + .58 * sky + glow * .43, 1], i);
  }
  reflection = new T.DataTexture(buffer, w, h, T.RGBAFormat, T.FloatType);
  reflection.mapping = T.EquirectangularReflectionMapping;
  reflection.needsUpdate = true;
  return reflection;
}

function light(scene) {
  scene.environment = environment();
  scene.environmentIntensity = .48;
  scene.add(new T.HemisphereLight("#d7e4ee", "#6b5444", 1.73));
  const sun = new T.DirectionalLight("#ffe2bd", 3.12);
  sun.castShadow = true;
  const shadowSize = matchMedia("(max-width: 730px)").matches ? 768 : 1536;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.normalBias = .032;
  sun.shadow.bias = -.00014;
  sun.shadow.radius = 3;
  const rim = new T.DirectionalLight("#8aaebf", 1.22);
  const ground = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: .46 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(sun, sun.target, rim, ground);
  return { sun, rim, ground };
}

const vec = xyz => new T.Vector3(...xyz);

export class ShowcaseView {
  constructor(host, house) {
    this.host = host;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(36, 1, .06, 170);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
    if (!context) throw new Error("WebGL2 unavailable");
    this.renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia("(max-width: 730px)").matches ? 1.25 : 1.5));
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.10;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.lighting = light(this.scene);
    this.ground = this.lighting.ground;
    this.setDesign(house);
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Interactive 3D view. Drag or use the arrow keys to rotate.");
    host.append(canvas);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !motion.matches;
    this.controls.dampingFactor = .13;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.minPolarAngle = .018;
    this.controls.maxPolarAngle = Math.PI * .5;
    this.controls.rotateSpeed = .67;
    this.controls.addEventListener("change", () => this.draw());
    this.controls.addEventListener("start", () => {
      this.transition = null;
      this.revolving = null;
    });
    canvas.addEventListener("keydown", event => this.rotate(event));
    canvas.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      this.ready = false;
      delete host.dataset.ready;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.ready = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.draw();
    });
    new ResizeObserver(() => this.resize()).observe(host);
    new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      if (this.visible) this.draw();
    }, { rootMargin: "45px" }).observe(host);
    this.visible = true;
    this.ready = true;
    this.resize();
  }

  setDesign({ project, plan }) {
    if (this.plan === plan) return;
    const model = buildModel(project, plan, () => this.draw());
    if (this.model) {
      this.scene.remove(this.model.group);
      disposeModel(this.model);
    }
    this.model = model;
    this.plan = plan;
    this.front = vec(frontVectors[plan.front]);
    this.right = new T.Vector3(this.front.z, 0, -this.front.x);
    this.scene.add(model.group);
    const { sun, rim, ground } = this.lighting;
    const center = vec([plan.plot.width / 2, plan.roof.y / 2, plan.plot.length / 2]);
    const extent = Math.max(plan.plot.width, plan.plot.length, plan.roof.y);
    const distance = extent * .75;
    this.camera.far = Math.max(170, extent * 7);
    this.camera.updateProjectionMatrix();
    sun.target.position.copy(center);
    sun.position.copy(center).add(vec([-14,24,16]).setLength(distance + 24));
    rim.position.copy(center).add(vec([8,12,-14]));
    Object.assign(sun.shadow.camera, {
      left: -distance, right: distance, top: distance, bottom: -distance, near: 1, far: distance * 2 + 35,
    });
    sun.shadow.camera.updateProjectionMatrix();
    ground.position.set(center.x, -.57, center.z);
    ground.scale.setScalar(Math.max(160, extent * 2));
    this.presentation = null;
    this.renderer.shadowMap.needsUpdate = true;
  }

  resize() {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    const previousAspect = this.camera.aspect;
    this.camera.aspect = width / height;
    if (this.presentation && Math.abs(this.camera.aspect - previousAspect) > .06) {
      const { selection, gallery, context } = this.presentation;
      if (gallery) this.space(selection, context, false);
      else this.setHouseScene(selection, false);
    }
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  visibleParts({ floor = null, yard = false, roof = false, cut = false, below = false, bounds: limit = null }) {
    this.model.storeys.forEach((level, index) => {
      level.root.visible = floor === null ? (below || !this.plan.floors[index].belowGrade) : index === floor;
      level.outside.visible = !cut;
      level.ceilings.visible = !cut;
      for (const node of level.root.children) {
        if (node.userData.wallDoor === "outside") node.visible = !cut;
      }
    });
    this.model.terrace.visible = roof;
    this.model.yard.visible = yard;
    this.ground.visible = !limit;
    this.renderer.clippingPlanes = limit ? clip(limit) : [];
    this.renderer.shadowMap.needsUpdate = true;
  }

  fit(box, direction, fov, animate, options = {}) {
    const volumes = Array.isArray(box) ? box : [box];
    const envelope = volumes.reduce((combined, shape) => combined.union(shape), new T.Box3());
    const origin = envelope.getCenter(new T.Vector3()), axis = direction.normalize();
    const side = new T.Vector3(0,1,0).cross(axis).normalize();
    const up = axis.clone().cross(side);
    const tangent = Math.tan(T.MathUtils.degToRad(fov / 2));
    const projections = [];
    for (const shape of volumes) for (const x of [shape.min.x, shape.max.x]) {
      for (const y of [shape.min.y, shape.max.y]) for (const z of [shape.min.z, shape.max.z]) {
        const delta = vec([x,y,z]).sub(origin);
        projections.push([delta.dot(side), delta.dot(up), delta.dot(axis)]);
      }
    }
    const midpoint = i => (Math.min(...projections.map(point => point[i])) + Math.max(...projections.map(point => point[i]))) / 2;
    const xOffset = midpoint(0), yOffset = midpoint(1);
    origin.addScaledVector(side, xOffset).addScaledVector(up, yOffset);
    let distance = .15;
    for (const [x,y,z] of projections) {
      const projected = Math.max(Math.abs(x - xOffset) / this.camera.aspect, Math.abs(y - yOffset));
      distance = Math.max(distance, z + projected / (tangent * (options.padding ?? rangePadding)));
    }
    if (options.raise) origin.addScaledVector(up, -options.raise * tangent * distance);
    this.pose(origin.clone().addScaledVector(axis, distance), origin, fov, animate, options);
  }

  setHouseScene(view, animate = true) {
    this.presentation = { selection: view, gallery: false };
    this.revolving = null;
    const { plot, footprint, roof, floors, groundIndex } = this.plan;
    const site = bounds({ x: 0, z: 0, width: plot.width, length: plot.length }, 0, roof.y + 2.3);
    const building = bounds(footprint, 0, roof.y + 2.3, 1.5);
    const direction = (x, y, z) => this.right.clone().multiplyScalar(x).addScaledVector(this.front, z).setY(y);
    const namedLevel = { ground: 0, first: 1, second: 2 }[view];
    const index = view.startsWith("floor:") ? Number(view.slice(6)) : groundIndex + (namedLevel ?? -100);
    const level = floors[index];

    if (view === "rooftop") {
      this.space({ key: "rooftop" }, false, animate);
    } else if (level) {
      this.visibleParts({ floor: index, cut: true });
      this.fit(bounds(level.footprint, level.y, level.height, .6), direction(.68,1.22,1), 38, animate);
    } else if (view === "interior") {
      const ground = floors[groundIndex];
      const room = ground.rooms.find(item => item.kind === "TV lounge") || ground.rooms[0] || ground.corridor;
      const eye = ground.y + Math.min(1.58, (room.height ?? ground.height) * .67);
      this.visibleParts({ floor: groundIndex });
      this.pose(vec([room.x + room.width * .77, eye, room.z + room.length * .80]),
        vec([room.x + room.width * .38, eye - .17, room.z + room.length * .2]),
        65, animate, { interior: true });
    } else if (view === "entrance") {
      this.space({ key: "entrance" }, false, animate);
      this.presentation = { selection: view, gallery: false };
    } else {
      const section = view === "cutaway";
      this.visibleParts({ yard: !section, roof: !section, cut: section, below: section });
      const perspective = [.68,.42,1];
      const angles = {
        full: perspective, front: [0,.001,1], left: [-1,.001,0], right: [1,.001,0],
        rear: [0,.001,-1], orbit: [.8,.62,1], aerial: [.01,1,.02], cutaway: [.64,1.16,1],
      };
      const ground = bounds({ x: 0, z: 0, width: plot.width, length: plot.length }, -.45, 1.5, .55);
      const frame = section ? bounds(footprint, floors[0].y, roof.y - floors[0].y, 1.25)
        : view === "orbit" ? site : [building, ground];
      this.fit(frame, direction(...(angles[view] ?? perspective)), 37, animate,
        { orbit: view === "orbit", padding: view === "hero" ? .94 : rangePadding, raise: view === "hero" ? .17 : 0 });
    }
    this.host.dataset.view = view;
  }

  space(selection, context = false, animate = true) {
    this.presentation = { selection, gallery: true, context };
    this.revolving = null;
    const { key, rect, elevation, height, floor } = selection;
    const { footprint, floors, roof, stairs, garage, ramp, entrance, groundIndex } = this.plan;
    this.host.dataset.view = key;
    if (key === "residence") {
      this.setHouseScene("hero", animate);
      this.presentation = { selection, gallery: true, context };
      this.host.dataset.view = key;
      return;
    }
    if (key === "entrance") {
      const [x, z, dx, dz] = entrance;
      const origin = vec([x, floors[groundIndex].y + 1.3, z]);
      const position = origin.clone().add(vec([-dx * 7 + dz * 2.4, 2, -dz * 7 - dx * 2.4]));
      this.visibleParts({ yard: true, roof: true });
      this.pose(position, origin, 43, animate);
      return;
    }
    if (key === "garage" || key === "basement") {
      const bay = rect ?? (key === "garage" ? garage[0] : ramp.bay);
      const base = elevation ?? (key === "garage" ? 0 : -ramp.depth);
      const frame = bounds(bay, base - .25, (height ?? 2.4) + .5, .06);
      this.visibleParts({ floor: -1, yard: true, bounds: frame.clone().expandByScalar(.08) });
      this.fit(frame, vec([1,key === "garage" ? .67 : 1.94,.82]), 39, animate);
      return;
    }
    if (key === "rooftop") {
      this.visibleParts({ floor: -1, roof: true });
      this.fit(bounds(roof.footprint, roof.y - .2, 2.5), vec([.72,1.42,1]), 38, animate);
      return;
    }
    const shape = rect ?? stairs;
    const level = floors[floor];
    const isolation = bounds(shape, elevation - .24, height + .40, .11);
    if (rect?.uid) {
      // Remove the two near wall faces to reveal the actual room from above.
      isolation.max.x = shape.x + shape.width - .145;
      isolation.max.z = shape.z + shape.length - .145;
    }
    this.visibleParts({ floor, cut: context, bounds: !context ? isolation : null });
    if (!context) {
      this.model.storeys[floor].ceilings.visible = false;
    }
    const frame = context ? bounds(level.footprint, level.y, level.height, .55) : isolation;
    this.fit(frame, key === "balcony" ? vec([.82,.69,1]) : vec([.65,1.58,1]), 39, animate);
  }

  pose(position, center, fov, animate, { interior = false, orbit = false } = {}) {
    this.clearDamping();
    const distance = position.distanceTo(center);
    const minDistance = distance * (interior ? .42 : .52);
    this.controls.minDistance = minDistance;
    this.controls.maxDistance = distance * 2.2;
    this.home = { position, center, fov };
    if (animate && !motion.matches && this.host.dataset.ready) {
      const from = new T.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
      const to = new T.Spherical().setFromVector3(position.clone().sub(center));
      this.transition = { start: performance.now(), from, to, startCenter: this.controls.target.clone(),
        center, fov: this.camera.fov, targetFov: fov, orbit };
    } else {
      this.transition = null;
      this.camera.position.copy(position);
      this.controls.target.copy(center);
      this.updateProjection(fov);
      this.controls.update();
      if (orbit && !motion.matches) this.beginRevolution();
    }
    this.draw();
  }

  clearDamping() {
    // OrbitControls retains an angular delta after dragging.
    const damping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = damping;
  }

  beginRevolution() {
    this.revolving = { start: performance.now(),
      path: new T.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target)) };
  }

  updateProjection(fov) {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  zoom(factor) {
    if (!this.home) return;
    this.transition = null;
    this.revolving = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const distance = T.MathUtils.clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(offset.setLength(distance));
    this.controls.update();
    this.draw();
  }

  reset() {
    if (!this.home) return;
    this.clearDamping();
    this.transition = null;
    this.revolving = null;
    this.camera.position.copy(this.home.position);
    this.controls.target.copy(this.home.center);
    this.updateProjection(this.home.fov);
    this.controls.update();
    this.draw();
  }

  rotate(event) {
    const axis = { ArrowLeft: [-.12,0], ArrowRight: [.12,0], ArrowUp: [0,-.10], ArrowDown: [0,.10] }[event.key];
    if (!axis) return;
    event.preventDefault();
    this.transition = null;
    this.revolving = null;
    const orbit = new T.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    orbit.theta += axis[0];
    orbit.phi = T.MathUtils.clamp(orbit.phi + axis[1], this.controls.minPolarAngle, this.controls.maxPolarAngle);
    this.camera.position.copy(this.controls.target).add(new T.Vector3().setFromSpherical(orbit));
    this.controls.update();
    this.draw();
  }

  draw() {
    if (this.frame || !this.ready || !this.visible) return;
    this.frame = requestAnimationFrame(now => {
      this.frame = 0;
      if (!this.visible || !this.model || !this.ready) return;
      if (this.transition) {
        const { start, from, to, startCenter, center, fov, targetFov, orbit } = this.transition;
        const linear = Math.min(1, (now - start) / 920);
        const t = linear * linear * (3 - 2 * linear);
        const delta = Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta));
        const spherical = new T.Spherical(T.MathUtils.lerp(from.radius,to.radius,t),
          T.MathUtils.lerp(from.phi,to.phi,t), from.theta + delta * t);
        this.controls.target.lerpVectors(startCenter, center, t);
        this.camera.position.copy(this.controls.target).add(new T.Vector3().setFromSpherical(spherical));
        this.updateProjection(T.MathUtils.lerp(fov,targetFov,t));
        this.camera.lookAt(this.controls.target);
        if (linear === 1) {
          this.transition = null;
          this.controls.update();
          if (orbit) { this.beginRevolution(); this.draw(); }
        } else this.draw();
      } else if (this.revolving) {
        const { start, path } = this.revolving;
        const t = Math.min(1, (now - start) / 8200);
        const orbit = new T.Spherical(path.radius, path.phi, path.theta + 2 * Math.PI * t);
        this.camera.position.copy(this.controls.target).add(new T.Vector3().setFromSpherical(orbit));
        this.camera.lookAt(this.controls.target);
        if (t === 1) this.revolving = null;
        else this.draw();
      } else this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.host.dataset.ready = "";
    });
  }
}

export function createResidenceView(host, view, house) {
  const display = new ShowcaseView(host, house);
  display.setHouseScene(view, false);
  return display;
}

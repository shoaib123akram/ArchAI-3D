import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { makeResidence, makeSpace, disposeSpace } from "./showcase-models.js";

const motion = matchMedia("(prefers-reduced-motion: reduce)");
const scenes = {
  hero: [[24.0,16.1,26.5],[0,3.15,.7],35],
  front: [[13,9.8,28],[0,3.75,1.8],37],
  side: [[27,9.4,7],[0,4.0,0],37],
  rear: [[13,11,-27],[0,3.4,-1],37],
  aerial: [[18,30,17],[0,1.5,0],37],
  entrance: [[1.9,3.2,15.4],[-1.35,1.38,6.1],39],
  interior: [[3.95,1.66,3.9],[2.85,1.28,-2.2],60],
  storey: [[16,14.4,18],[-.14,3.3,0],33],
  cutaway: [[18,18,22],[0,4.1,0],36],
};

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
  sun.position.set(-12, 20, 13);
  sun.castShadow = true;
  const shadowSize = matchMedia("(max-width: 730px)").matches ? 768 : 1536;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 16, bottom: -15, near: 1, far: 54 });
  sun.shadow.normalBias = .032;
  sun.shadow.bias = -.00014;
  sun.shadow.radius = 3;
  const rim = new T.DirectionalLight("#8aaebf", 1.22);
  rim.position.set(8, 9, -14);
  scene.add(sun, rim);
  const ground = new T.Mesh(new T.PlaneGeometry(160, 160), new T.ShadowMaterial({ opacity: .46 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -.57;
  ground.receiveShadow = true;
  scene.add(ground);
  // Interior fill is subtle and keeps the glazing readable in close views.
  const inside = new T.PointLight("#ffe0b8", 9, 10, 2);
  inside.position.set(3.6, 2.5, -1.8);
  scene.add(inside);
}

const vec = xyz => new T.Vector3(...xyz);

export class ShowcaseView {
  constructor(host) {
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
    light(this.scene);
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Interactive 3D view. Drag or use the arrow keys to rotate.");
    host.append(canvas);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !motion.matches;
    this.controls.dampingFactor = .13;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.minPolarAngle = .13;
    this.controls.maxPolarAngle = Math.PI * .5;
    this.controls.rotateSpeed = .67;
    this.controls.addEventListener("change", () => this.draw());
    this.controls.addEventListener("start", () => { this.transition = null; });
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

  resize() {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  setModel(root) {
    if (this.model) disposeSpace(this.model);
    this.model = root;
    this.scene.add(root);
    this.renderer.shadowMap.needsUpdate = true;
  }

  setHouseScene(view, animate = true) {
    const { floors, fronts, roofs, base } = this.model.userData.architecture;
    const cut = view === "cutaway", isolate = view === "storey", indoors = view === "interior";
    base.visible = !isolate;
    floors.forEach((floor, index) => {
      floor.visible = !isolate || index === 1;
      const level = [.04,3.34,6.58][index];
      floor.position.y = cut ? level + index * .43 : level;
      fronts[index].visible = !cut && !indoors;
      roofs[index].visible = !cut && !isolate;
    });
    this.renderer.shadowMap.needsUpdate = true;
    this.pose(scenes[view], animate, indoors);
  }

  space(spec) {
    this.setModel(makeSpace(spec));
    if (spec.key === "residence") {
      this.setHouseScene("hero", false);
      return;
    }
    const span = Math.max(spec.width, spec.length || 2, spec.height);
    this.pose([[span * 1.08, span * .81, span * 1.28], [0, Math.min(spec.height * .37, 1.18), 0], 36], false);
  }

  pose([position, target, fov], animate, indoor = false) {
    const center = vec(target), end = vec(position);
    if (!indoor && this.camera.aspect < 1.3) end.sub(center).multiplyScalar(1.3 / this.camera.aspect).add(center);
    const distance = end.distanceTo(center);
    this.controls.minDistance = distance * (indoor ? .42 : .58);
    this.controls.maxDistance = distance * 1.9;
    this.home = { position: end, center, fov };
    if (animate && !motion.matches && this.host.dataset.ready) {
      this.transition = { start: performance.now(), position: this.camera.position.clone(), center: this.controls.target.clone(),
        fov: this.camera.fov, end, target: center, finalFov: fov };
    } else {
      this.transition = null;
      this.camera.position.copy(end);
      this.controls.target.copy(center);
      this.updateProjection(fov);
      this.controls.update();
    }
    this.draw();
  }

  updateProjection(fov) {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  zoom(factor) {
    if (!this.home) return;
    this.transition = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const distance = T.MathUtils.clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(offset.setLength(distance));
    this.controls.update();
    this.draw();
  }

  reset() {
    if (!this.home) return;
    this.transition = null;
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
        const { start, position, center, fov, end, target, finalFov } = this.transition;
        const amount = Math.min(1, (now - start) / 850);
        const easing = amount * amount * (3 - 2 * amount);
        this.camera.position.lerpVectors(position, end, easing);
        this.controls.target.lerpVectors(center, target, easing);
        this.updateProjection(T.MathUtils.lerp(fov, finalFov, easing));
        this.camera.lookAt(this.controls.target);
        if (amount >= 1) {
          this.transition = null;
          this.controls.update();
        } else this.draw();
      } else this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.host.dataset.ready = "";
    });
  }
}

export function createResidenceView(host, view) {
  const display = new ShowcaseView(host);
  display.setModel(makeResidence());
  display.setHouseScene(view, false);
  return display;
}

import * as T from "three";
import { buildModel, disposeModel } from "./model.js";
import { buildGuidedRoute } from "./guided-route.js";

let renderer;

export function verifyWalkableModel(project, plan) {
  const model = buildModel(project, plan);
  try {
    const route = buildGuidedRoute(plan, model.navigation, "full");
    const expected = plan.floors.reduce((sum, floor) => sum + floor.rooms.length, 0);
    const flights = route.steps.filter(step => step.type === "stairs").length;
    const expectedFlights = 2 * (plan.floors.length - 1 + Number(plan.roof.open && plan.floors.at(-1).flight));
    if (!route.steps.length || route.accessibleRooms !== expected || flights !== expectedFlights) {
      const blocked = route.inaccessible.find(item => item.room);
      throw new Error(blocked ? blocked.floor + " / " + blocked.name + " has no clear walking route."
        : "A storey, landing or entrance has no clear walking route.");
    }
  } finally {
    disposeModel(model);
  }
}

export async function previewImage(spec, plan) {
  renderer ??= new T.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
  const width = 480, height = 288;
  renderer.setSize(width, height, false);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  const scene = new T.Scene();
  scene.background = new T.Color("#cbd5e1");
  scene.add(new T.HemisphereLight("#f4f9ff", "#a19683", 2.1));
  const sun = new T.DirectionalLight("#ffecd4", 2.45);
  sun.position.set(-20, 30, 28);
  scene.add(sun);
  const model = buildModel(spec, plan);
  scene.add(model.group);
  model.storeys.forEach((floor, i) => { if (plan.floors[i].belowGrade) floor.root.visible = false; });
  const fp = plan.footprint;
  const a = width / height, span = Math.max(fp.width, fp.length, plan.roof.y * 1.4);
  const camera = new T.OrthographicCamera(-span * a * .66, span * a * .66, span * .66, -span * .66, .05, span * 8);
  const center = new T.Vector3(fp.x + fp.width / 2, plan.roof.y * .33, fp.z + fp.length / 2);
  const [x, z] = { North: [0, -1], East: [1, 0], South: [0, 1], West: [-1, 0] }[plan.front] || [0, 1];
  camera.position.set(x + z * .77, .67, z - x * .77).multiplyScalar(span * 1.8).add(center);
  camera.lookAt(center);
  try {
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/webp", .86);
  } finally {
    disposeModel(model);
  }
}

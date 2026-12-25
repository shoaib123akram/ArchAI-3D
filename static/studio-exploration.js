import { ShowcaseView } from "./showcase-view.js";

const get = id => document.getElementById(id);
const number = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const measurement = (value, unit) => Number.isFinite(value) ? number.format(value) + " " + unit : "—";

function buildingSpaces(project, plan) {
  const { floors, groundIndex, components, garage, ramp, stairs, roof } = plan;
  const spaces = [];
  const add = (id, key, name, floor, rect, height, extra = {}) => {
    spaces.push({ id, key, name, floor, rect, height, elevation: floors[floor]?.y ?? roof.y, ...extra });
  };

  floors.forEach((level, i) => {
    for (const room of level.rooms) add(room.uid, "room", room.name, i, room, room.height);
    if (level.flight && stairs) {
      add("stairs:" + level.uid, "staircase", "Staircase", i, stairs, level.height, { heightLabel: "Floor-to-floor height" });
    }
    if (level.balconyRect) {
      add("balcony:" + level.uid, "balcony", "Balcony", i, level.balconyRect,
        components[level.railing]?.settings.height, { heightLabel: "Railing height" });
    }
    if (i === groundIndex) {
      garage.forEach((bay, index) => {
        const name = project.parkingCover ? "Garage" : "Outdoor parking";
        add("parking:" + index, "garage", name + (garage.length > 1 ? " " + (index + 1) : ""), i,
          bay, project.parkingCover ? components.parking?.settings.height : undefined,
          { elevation: 0, heightText: "Open air" });
      });
      const door = components["main-door"]?.settings;
      add("entrance", "entrance", "Main Entrance", i, null, door?.height, {
        width: door?.width, note: "Width and height describe the entrance opening.",
      });
    }
    if (level.belowGrade && ramp?.bay) {
      add("basement-parking", "basement", "Basement Parking", i, ramp.bay, undefined,
        { elevation: -ramp.depth, heightText: "Open air" });
    }
  });
  if (roof.open) add("rooftop", "rooftop", "Rooftop", floors.length, roof.footprint, undefined, { heightText: "Open air" });
  return spaces;
}

export class StudioExploration {
  constructor(onFloor) {
    this.onFloor = onFloor;
    this.stage = get("inspection-stage");
    this.views = [...document.querySelectorAll("[data-inspection]")];
    this.floorSelect = get("inspection-floor");
    this.roomSelect = get("inspection-room");
    this.context = get("inspection-context");
    this.scene = "front";
    this.status = get("inspection-status");
    for (const button of this.views) {
      button.addEventListener("click", () => this.selectScene(button.dataset.inspection));
    }
    this.floorSelect.addEventListener("change", () => this.selectScene(this.floorSelect.value));
    this.roomSelect.addEventListener("change", () => this.selectRoom(this.roomSelect.value));
    this.context.addEventListener("change", () => this.showRoom());
    get("inspection-prev").addEventListener("click", () => this.browse(-1));
    get("inspection-next").addEventListener("click", () => this.browse(1));
    const actions = { in: () => this.viewer?.zoom(.82), out: () => this.viewer?.zoom(1.22), reset: () => this.viewer?.reset() };
    for (const button of document.querySelectorAll("[data-inspection-camera]")) {
      button.addEventListener("click", actions[button.dataset.inspectionCamera]);
    }
  }

  show(section, project, plan) {
    const changed = this.plan !== plan;
    const switched = this.section !== section;
    if (!changed && !switched) {
      this.viewer?.draw();
      return;
    }
    if (changed) {
      this.plan = plan;
      this.spaces = buildingSpaces(project, plan);
      this.fillChoices();
      this.syncViewer(project, plan);
    }
    this.section = section;
    if (section === "views") this.selectScene(this.scene, !changed && !switched);
    else this.selectRoom(this.room?.id, !changed && !switched);
  }

  syncViewer(project, plan) {
    try {
      if (this.viewer) this.viewer.setDesign({ project, plan });
      else {
        this.viewer = new ShowcaseView(this.stage, { project, plan });
        this.stage.querySelector("canvas").addEventListener("webglcontextlost", () => this.graphics(false));
        this.stage.querySelector("canvas").addEventListener("webglcontextrestored", () => this.graphics(true));
      }
      this.graphics(this.viewer.ready);
    } catch (error) {
      console.warn("Could not load the inspection view.", error);
      this.graphics(false);
    }
  }

  graphics(available) {
    this.status.textContent = "The 3D preview is unavailable. The measured floor plan is still available below.";
    this.status.hidden = available;
    get("inspection-camera").hidden = !available;
    get("inspection-hint").hidden = !available;
  }

  floorName(index) { return this.plan.floors[index]?.name ?? "Rooftop"; }

  fillChoices() {
    const { floors, roof } = this.plan;
    this.floorSelect.replaceChildren(new Option("Choose a floor", ""),
      ...floors.map((floor, index) => new Option(floor.name, "floor:" + index)),
      ...(roof.open ? [new Option("Rooftop", "rooftop")] : []));
    const groups = new Map();
    for (const space of this.spaces) {
      if (!groups.has(space.floor)) {
        const group = document.createElement("optgroup");
        group.label = this.floorName(space.floor);
        groups.set(space.floor, group);
      }
      groups.get(space.floor).append(new Option(space.name, space.id));
    }
    this.roomSelect.replaceChildren(...groups.values());
  }

  selectScene(scene, animate = true) {
    if (!scene || (!this.views.some(button => button.dataset.inspection === scene) &&
        !Array.from(this.floorSelect.options).some(option => option.value === scene))) scene = "front";
    this.scene = scene;
    const button = this.views.find(item => item.dataset.inspection === scene);
    for (const item of this.views) item.setAttribute("aria-pressed", item === button);
    this.floorSelect.value = button ? "" : scene;
    get("inspection-title").textContent = button?.textContent ?? this.floorSelect.selectedOptions[0]?.text ?? "Building Views";
    if (this.viewer?.plan === this.plan) this.viewer.setHouseScene(scene, animate);
    const floor = scene === "rooftop" ? this.plan.floors.length : scene.startsWith("floor:") ?
      Number(scene.slice(6)) : this.plan.groundIndex;
    this.onFloor(floor);
  }

  selectRoom(id, animate = true) {
    this.room = this.spaces.find(item => item.id === id) ?? this.spaces.find(item => item.key === "room") ?? this.spaces[0];
    this.roomSelect.value = this.room.id;
    const index = this.spaces.indexOf(this.room);
    get("inspection-count").textContent = (index + 1) + " / " + this.spaces.length;
    get("inspection-prev").disabled = index === 0;
    get("inspection-next").disabled = index === this.spaces.length - 1;
    get("inspection-context-field").hidden = !["room", "staircase", "balcony"].includes(this.room.key);
    this.renderMeasurements();
    this.showRoom(animate);
  }

  renderMeasurements() {
    const { rect, floor, width, height, heightLabel, heightText, note } = this.room;
    const values = [
      ["Floor", this.floorName(floor)],
      ["Length", measurement(rect?.length, "m")],
      ["Width", measurement(rect?.width ?? width, "m")],
      [heightLabel ?? "Height", height === undefined && heightText ? heightText : measurement(height, "m")],
      ["Area", measurement(rect && rect.length * rect.width, "m²")],
    ];
    get("inspection-measures").replaceChildren(...values.map(([label, value]) => {
      const pair = document.createElement("div");
      const term = document.createElement("dt"), description = document.createElement("dd");
      term.textContent = label;
      description.textContent = value;
      pair.append(term, description);
      return pair;
    }));
    const help = get("inspection-note");
    help.textContent = note ?? "";
    help.hidden = !note;
  }

  showRoom(animate = true) {
    get("inspection-title").textContent = this.room.name + " · " + this.floorName(this.room.floor);
    const context = !get("inspection-context-field").hidden && this.context.checked;
    if (this.viewer?.plan === this.plan) this.viewer.space(this.room, context, animate);
    this.onFloor(this.room.floor);
  }

  browse(direction) {
    this.selectRoom(this.spaces[this.spaces.indexOf(this.room) + direction]?.id);
  }
}

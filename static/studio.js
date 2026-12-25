import { PlotEditor } from "./plot-ui.js";
import { drawPlan, planImage, planViewport } from "./plan.js";
import { ComponentEditor } from "./component-editor.js";
import { dimensionReport, plansPdf } from "./exports.js";
import { materialPalette } from "./architectural-surface.js";
import { browserStorage, projectLibrary, projectReferenceAnalyses } from "./browser-storage.js";

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const initialMessage = "Tell me what you’d like to build in English or Roman Urdu. Try “Add a bedroom to the second floor” or “Main gate janub mein rakho”.";
const homeDraftKey = "archai-home-draft-v1";
const state = { mode: "exterior", floor: 0, editorFloor: 0, id: null, messages: [], pending: "",
  revision: 0, draftDirty: false, unsaved: false, requests: new Set(),
  camera: { exterior: "perspective", floor: "perspective" }, rotating: false };
let view, plotEditor, catalog, noticeTimer, componentEditor, assistantUndo, currentPlanViewport;
let editorSection = "plot", exploration, explorationModule;
const inspecting = () => editorSection === "views" || editorSection === "rooms";

async function syncExploration() {
  if (!inspecting() || !state.plan) return;
  try {
    explorationModule ??= import("./studio-exploration.js");
    const { StudioExploration } = await explorationModule;
    if (!inspecting()) return;
    exploration ??= new StudioExploration(index => setFloor(index, false));
    exploration.show(editorSection, state.valid, state.plan);
  } catch (error) {
    $("inspection-status").textContent = "Could not open the building preview. The floor plan is still available below.";
    console.warn("Building inspection unavailable.", error);
  }
}

let tourReport = { status: "ready" }, planningTour = false, inaccessibleSignature = "";
const firstPerson = mode => mode === "walk" || mode === "tour";

function button(label, className, handler) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  element.className = className;
  if (handler) element.addEventListener("click", handler);
  return element;
}

async function api(path, method = "GET", data) {
  if (browserStorage && path.startsWith("/api/projects")) return projectLibrary(path, method, data);
  const settings = { method };
  if (data !== undefined) Object.assign(settings, {
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const response = await fetch(path, settings);
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || "The request failed."), { status: response.status });
  return body;
}

function announce(message, error = false) {
  const notice = $("notice");
  notice.textContent = message;
  notice.hidden = false;
  notice.classList.toggle("error", error);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, error ? 8500 : 4200);
}

async function busy(element, action) {
  if (state.requests.has(element)) return;
  state.requests.add(element);
  element.disabled = true;
  try { await action(); }
  catch (error) { announce(error.message, true); }
  finally { state.requests.delete(element); element.disabled = false; }
}

function options(select, values, selected) {
  select.replaceChildren(...values.map(value => {
    const option = document.createElement("option");
    option.value = typeof value === "string" ? value : value[0];
    option.textContent = typeof value === "string" ? value : value[1];
    return option;
  }));
  select.value = selected;
}

function formField(target, key, title, settings = {}) {
  const label = document.createElement("label");
  if (settings.full) label.classList.add("full");
  const input = document.createElement(settings.options ? "select" : settings.multiline ? "textarea" : "input");
  label.textContent = title;
  input.dataset.field = key;
  input.setAttribute("aria-label", title);
  if (settings.options) options(input, settings.options, target[key]);
  else if (settings.type === "checkbox") {
    label.classList.add("toggle");
    input.type = "checkbox";
    input.checked = target[key];
  } else {
    if (!settings.multiline) input.type = settings.type || "text";
    else input.rows = 2;
    if (input.type === "number") {
      input.step = settings.step ?? ".01";
      if (settings.min !== undefined) input.min = settings.min;
      if (settings.max !== undefined) input.max = settings.max;
    }
    if (settings.maxlength) input.maxLength = settings.maxlength;
    input.value = target[key] ?? "";
  }
  input.addEventListener(settings.options || input.type === "checkbox" || input.type === "color" ? "change" : "input", () => {
    target[key] = input.type === "checkbox" ? input.checked :
      input.type === "number" ? (input.value === "" ? null : Number(input.value)) : input.value;
    if (settings.changed) settings.changed();
    markDraft();
  });
  if (input.type === "checkbox") label.prepend(input);
  else label.append(input);
  return label;
}

function formGrid(target, entries, className = "fields") {
  const grid = document.createElement("div");
  grid.className = className;
  for (const [key, title, settings] of entries) grid.append(formField(target, key, title, settings));
  return grid;
}

const metric = (min, max, changed) => ({ type: "number", min, max, changed });
const toggle = { type: "checkbox" };
const swatch = { type: "color" };

function status() {
  $("generate").textContent = state.draftDirty ? "Generate Design" : "Regenerate Design";
  const plot = state.project.plot;
  const storeys = state.project.floors.filter(floor => !floor.belowGrade).length;
  const basement = storeys < state.project.floors.length ? " + basement" : "";
  $("project-meta").textContent = state.project.kind + " · " + storeys + " storey" +
    (storeys === 1 ? "" : "s") + basement + " · " +
    (plot.width && plot.length ? (plot.width * plot.length).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " m² plot" :
      "Plot measurements needed") +
    (state.draftDirty ? " · Generate to update previews" : state.unsaved ? " · Unsaved" : state.id ? " · Saved locally" : "");
}

function markDraft() {
  state.draftDirty = true;
  $("layout-recovery").hidden = true;
  state.unsaved = true;
  state.revision++;
  status();
  plotEditor?.renderSummary();
}

function renderBrief() {
  const choices = catalog.choices;
  const palettes = ["Custom", ...Object.keys(choices.styles)];
  const preview = document.createElement("div");
  preview.className = "style-preview row";
  const updatePalette = () => {
    preview.replaceChildren(...["exteriorStyle", "interiorStyle"].map(key => {
      const palette = choices.styles[state.project[key]];
      const label = document.createElement("span");
      label.textContent = state.project[key] + (key === "exteriorStyle" ? " exterior" : " interior");
      if (palette) label.style.borderColor = palette[key === "exteriorStyle" ? 0 : 2];
      return label;
    }));
  };
  $("brief").replaceChildren(formGrid(state.project, [
    ["kind", "Building type", { options: choices.kinds, full: true }],
    ["front", "Front-facing boundary", { options: choices.sides }],
    ["gate", "Main gate", { options: choices.sides }],
    ["entrance", "Main entrance", { options: choices.sides }],
    ["serviceEntrance", "Service entrance", { options: ["None", ...choices.sides] }],
    ["rearEntrance", "Rear entrance", { options: ["None", ...choices.sides] }],
    ["exit", "Emergency exit side", { options: choices.sides }],
    ["stairs", "Stair core side", { options: ["West", "East"] }],
    ["corridor", "Corridor width (m)", metric(1.25, 5)],
    ["parking", "Parking spaces", { ...metric(0, 8), step: "1" }],
    ["rooftop", "Rooftop", { options: ["Closed", "Terrace", "Garden"] }],
    ["exteriorStyle", "Exterior style", { options: palettes, changed: updatePalette }],
    ["interiorStyle", "Interior style", { options: palettes, changed: updatePalette }],
    ["showCars", "Show parked cars", toggle],
    ["parkingCover", "Covered parking", toggle],
    ["exteriorMaterial", "Facade material", { options: choices.materials, changed: () => {
      state.project.exteriorStyle = "Custom";
      state.project.exterior = materialPalette[state.project.exteriorMaterial] || state.project.exterior;
      renderBrief();
    } }],
    ["exterior", "Facade color (optional)", swatch], ["garden", "Garden", toggle],
    ["emergency", "Emergency exit", toggle], ["elevator", "Elevator", toggle],
    ["notes", "Design preferences", { multiline: true, full: true, maxlength: 1200 }],
  ]), preview);
  if (state.project.floors[0].belowGrade) $("brief").append(formGrid(state.project.basementAccess, [
    ["enabled", "Separate vehicle ramp to basement parking", toggle],
    ["side", "Ramp entry boundary", { options: ["North", "South"] }],
    ["width", "Ramp clear width (m)", metric(2.8, 4.6)], ["gradient", "Ramp slope (%)", metric(8, 25)],
    ["capacity", "Basement tandem parking bays", { ...metric(1, 3), step: "1" }],
  ]));
  const stairOptions = document.createElement("details");
  stairOptions.className = "stair-options";
  const heading = document.createElement("summary");
  heading.textContent = "Staircase dimensions and style";
  const schema = catalog.componentSchemas.stairs;
  const settings = state.project.customizations.stairs || {};
  const fields = ["style", "width", "riser", "going", "headroom"];
  const draft = Object.fromEntries(fields.map(key => [key, settings[key] ?? schema[key].default]));
  stairOptions.append(heading, formGrid(draft, fields.map(key => {
    const field = schema[key];
    const changed = () => {
      state.project.customizations.stairs = { ...state.project.customizations.stairs, [key]: draft[key] };
    };
    return [key, field.label + (field.type === "length" ? " (m)" : ""),
      field.options ? { options: field.options, changed } :
        { ...metric(field.min, field.max, changed), step: ".001" }];
  })));
  $("brief").append(stairOptions);
  updatePalette();
}

async function validateWalkableEdit(result, revision) {
  if (result.plan) {
    const { verifyWalkableModel } = await import("./model-preview.js");
    verifyWalkableModel(result.project, result.plan);
  }
  if (revision !== state.revision) throw new Error("The project changed during validation. Try again with the current design.");
}

function focusRoom(uid) {
  const element = document.querySelector("[data-room-editor='" + CSS.escape(uid) + "']");
  if (element) {
    element.open = true;
    element.scrollIntoView({ block: "nearest" });
  }
}

function placementEditor(room, floor, index) {
  const wrapper = document.createElement("details");
  wrapper.className = "placement-editor";
  const title = document.createElement("summary");
  title.textContent = "Room placement / " + (room.placement || "Auto");
  const help = document.createElement("p");
  help.className = "small muted";
  help.textContent = "North-up plan. Across the top and bottom, left is west. Along the sides, left is north.";
  const board = document.createElement("div");
  board.className = "placement-board";
  board.setAttribute("role", "group");
  board.setAttribute("aria-label", "North-up room placement");
  const map = document.createElement("div");
  map.className = "placement-map";
  const actual = state.plan.floors[index];
  const placed = actual?.rooms.find(item => item.uid === room.uid);
  if (placed) {
    const chip = document.createElement("span");
    const fp = actual.footprint;
    chip.style.left = (placed.x - fp.x) / fp.width * 100 + "%";
    chip.style.top = (placed.z - fp.z) / fp.length * 100 + "%";
    chip.style.width = placed.width / fp.width * 100 + "%";
    chip.style.height = placed.length / fp.length * 100 + "%";
    map.append(chip);
  }
  board.append(map);
  let position = room.placement || "Auto";
  const info = document.createElement("p");
  info.className = "small muted";
  const actions = document.createElement("div");
  actions.className = "row wrap";
  const alternativeHost = document.createElement("div");
  const options = [];
  function choose(value) {
    position = value;
    for (const option of options) option.setAttribute("aria-pressed", option.dataset.zone === value);
    info.textContent = "Requested position: " + value;
    alternativeHost.replaceChildren();
  }
  for (const [offset, zone] of catalog.choices.placements.entries()) {
    const [side, part] = zone.split(" ");
    const n = offset % 3 + 2;
    const item = button(side[0] + " " + part[0], "chip", () => choose(zone));
    item.dataset.zone = zone;
    item.setAttribute("aria-label", zone);
    item.title = zone;
    item.style.gridArea = ({ North: [1, n], South: [5, n], West: [n, 1], East: [n, 5] })[side].join(" / ");
    options.push(item);
    board.append(item);
  }
  const auto = button("Auto", "outline", () => choose("Auto"));
  auto.dataset.zone = "Auto";
  options.push(auto);
  async function apply(result, revision) {
    await validateWalkableEdit(result, revision);
    state.unsaved = true;
    accept(result);
    state.editorFloor = index;
    setFloor(index);
    renderFloorEditor();
    focusRoom(room.uid);
    announce("Room position updated in the plan and model.");
  }
  const move = button("Validate and move", "primary", () => busy(move, async () => {
    plotEditor.requireConfirmed();
    if (!room.uid) throw new Error("Generate the room before moving it.");
    const revision = state.revision;
    const result = await api("/api/room-placement", "POST", { project: state.project, room: room.uid, placement: position });
    if (revision !== state.revision) return;
    if (result.changed) return apply(result, revision);
    info.textContent = result.reply;
    info.classList.add("error");
    if (result.alternative) alternativeHost.replaceChildren(button("Use " + result.alternative.label,
      "outline", () => busy(move, () => apply(result.alternative, revision))));
  }));
  actions.append(auto, move);
  choose(position);
  wrapper.append(title, help, board, info, actions, alternativeHost);
  return wrapper;
}

const measureRoom = room => {
  const format = n => Number(n.toFixed(4));
  return room.name + " / " + [room.width, room.length, room.height].map(format).join(" × ") +
    " m / " + format(room.width * room.length) + " m²";
};

function renderMeasuredRooms() {
  const floor = state.plan?.floors[state.editorFloor];
  const rows = (floor?.rooms || []).map(room => {
    const row = document.createElement("p");
    row.dataset.measurementRoom = room.uid;
    row.textContent = measureRoom(room);
    return row;
  });
  $("details-rooms").replaceChildren(...rows);
}

function renderFloorEditor() {
  const stair = state.plan?.stairs;
  const stairSummary = $("stair-layout-summary");
  stairSummary.hidden = !stair;
  if (stair) {
    const requested = [];
    if (stair.style !== stair.requestedStyle) requested.push(stair.requestedStyle.toLowerCase() + " stair");
    if (stair.side !== stair.requestedSide) requested.push(stair.requestedSide.toLowerCase() + " side");
    const reason = requested.length ? " The requested " + requested.join(" on the ") +
      " could not fit with the aligned landings and rooms." : "";
    const shifted = stair.corridorShift ? " The corridor moved " + Math.abs(stair.corridorShift).toFixed(2) +
      " m " + (stair.corridorShift > 0 ? "east" : "west") + " to make space." : "";
    const direction = stair.reversed ? "south to north" : "north to south";
    stairSummary.textContent = "Generated stair: " + stair.style + ", " + stair.side.toLowerCase() +
      " side, " + direction + ". " + stair.lane.toFixed(2) + " m clear flight width." + reason + shifted;
  }
  const floors = state.project.floors;
  const index = state.editorFloor = Math.max(0, Math.min(state.editorFloor, floors.length - 1));
  const floor = floors[index], choices = catalog.choices;
  const group = document.createElement("div");
  group.className = "editor-group";
  const tabs = document.createElement("div");
  tabs.className = "floor-buttons";
  floors.forEach((item, i) => {
    const ground = Number(!!floors[0].belowGrade);
    const tab = button(item.belowGrade ? "B" : i === ground ? "G" : String(i - ground), "chip", () => {
      state.editorFloor = i;
      renderFloorEditor();
      if (i < state.plan.floors.length && !firstPerson(state.mode)) {
        setFloor(i);
        setMode("floor");
      }
    });
    tab.setAttribute("aria-label", item.name);
    tab.setAttribute("aria-pressed", index === i);
    tabs.append(tab);
  });
  const heading = document.createElement("div");
  heading.className = "row between";
  const title = document.createElement("h3");
  title.textContent = floor.name;
  heading.append(title);
  const layout = state.plan?.floors.find(item => item.uid === floor.uid)?.layoutMode;
  if (layout && !state.draftDirty) title.title = layout;
  if (floors.length > 1 && (!floors[0].belowGrade || index !== 1 || floors.length > 2)) heading.append(button("Remove floor", "chip danger", () => {
    if (!confirm("Remove " + floor.name + " and its room requirements?")) return;
    if (floor.belowGrade) state.project.basementAccess.enabled = false;
    if (floor.uid) {
      const ids = [floor.uid, ...floor.rooms.flatMap(room => [room.uid, ...(room.items || []).map(item => item.uid)])];
      for (const key of Object.keys(state.project.customizations)) if (ids.includes(key.split(":")[0])) delete state.project.customizations[key];
    }
    floors.splice(index, 1);
    markDraft();
    renderFloorEditor();
  }));
  group.append(tabs, heading, formGrid(floor, [
    ["name", "Floor name", { maxlength: 80 }], ["height", "Storey height (m)", metric(2.5, 5)],
    ["footprintWidth", "Storey width (m, optional)", metric(4, 150)],
    ["footprintLength", "Storey length (m, optional)", metric(4, 150)],
    ["material", "Wall material", { options: choices.materials }],
    ["interiorStyle", "Storey style", { options: ["Project style", "Custom", ...Object.keys(choices.styles)] }],
    ["floorMaterial", "Floor finish", { options: choices.materials }],
    ["lighting", "Lighting", { options: choices.lighting }], ["color", "Wall color", swatch],
    ["balcony", "Balcony / terrace", toggle],
    ["notes", "Floor preferences", { maxlength: 600, multiline: true, full: true }],
  ]));
  const rooms = document.createElement("div");
  rooms.className = "room-list";
  for (const [i, room] of floor.rooms.entries()) {
    const card = document.createElement("details");
    if (room.uid) card.dataset.roomEditor = room.uid;
    card.className = "room-card";
    const sum = document.createElement("summary");
    sum.textContent = room.name || room.kind;
    card.append(sum, formGrid(room, [
      ["name", "Room name", { maxlength: 80, changed: () => { sum.textContent = room.name || room.kind; } }],
      ["kind", "Room type", { options: choices.rooms }],
      ["width", "Width (m)", { ...metric(1.5, 40), step: "any" }],
      ["length", "Length (m)", { ...metric(1.5, 50), step: "any" }],
      ["height", "Clear height (m)", metric(2, 4.82)], ["window", "Window", toggle],
      ["door", "Door", toggle],
      ...(["Bedroom", "Master bedroom"].includes(room.kind) ? [] : [["furniture", "Furniture", toggle]]),
    ]));
    if (room.kind === "Dining room") card.append(formGrid(room, [["diningSeats", "Dining seats", { ...metric(2, 8), step: "2" }]]));
    const remove = button("Remove room", "chip danger", () => {
      floor.rooms.splice(i, 1);
      markDraft();
      renderFloorEditor();
    });
    const itemKind = document.createElement("select");
    itemKind.setAttribute("aria-label", "Furniture to add to " + room.name);
    options(itemKind, catalog.choices.furnishings, "Chair");
    const addFurniture = button("Add furniture", "chip", () => {
      room.items ??= [];
      if (room.items.length >= 12) { announce("This room has twelve additional furniture items.", true); return; }
      room.items.push({ asset: itemKind.value });
      markDraft();
      count.textContent = room.items.length + " added item(s) · generate to place them";
    });
    const furnitureTools = document.createElement("div");
    furnitureTools.className = "row wrap";
    furnitureTools.append(itemKind, addFurniture);
    const count = document.createElement("p");
    count.className = "small muted";
    count.textContent = (room.items?.length || 0) + " additional furniture item(s)";
    card.append(placementEditor(room, floor, index));
    if (!["Bedroom", "Master bedroom"].includes(room.kind)) card.append(furnitureTools, count);
    card.append(remove);
    rooms.append(card);
  }
  const add = document.createElement("div");
  add.className = "row";
  const kind = document.createElement("select");
  kind.setAttribute("aria-label", "New room type");
  options(kind, choices.rooms, choices.rooms[0]);
  add.append(kind, button("Add room", "chip", () => {
    if (floor.rooms.length >= 24) { announce("A floor supports up to 24 rooms.", true); return; }
    const template = structuredClone(catalog.templates[kind.value]);
    const matches = floor.rooms.filter(room => room.kind === template.kind).length;
    if (matches) template.name += " " + (matches + 1);
    template.height = Math.min(template.height, floor.height - .18);
    floor.rooms.push(template);
    markDraft();
    renderFloorEditor();
    const last = $("floor-editor").querySelector(".room-card:last-child");
    if (last) last.open = true;
  }));
  group.append(rooms, add);
  $("floor-editor").replaceChildren(group);
  renderMeasuredRooms();
}

function renderMessages() {
  if (state.project) {
    const { plot, kind, floors } = state.project;
    const active = floors[state.editorFloor];
    $("assistant-context").textContent = kind + " / " + floors.length + " levels / " + plot.width.toFixed(2) +
      " × " + plot.length.toFixed(2) + " m / Editing " + (active?.name || "the building");
    $("assistant-undo").disabled = !assistantUndo || assistantUndo.after !== state.valid || state.draftDirty;
  }

  const nodes = [{ role: "assistant", text: initialMessage }, ...state.messages].map(item => {
    const p = document.createElement("p");
    p.className = "bubble " + item.role;
    p.textContent = item.text;
    return p;
  });
  $("messages").replaceChildren(...nodes);
  $("messages").scrollTop = $("messages").scrollHeight;
}

function renderEditor() {
  $("name").value = state.project.name;
  renderBrief();
  renderFloorEditor();
  plotEditor?.reset();
  renderMessages();
  status();
}

function renderPlan() {
  const { plan, floor } = state;
  const level = plan.floors[floor]?.name || "Rooftop";
  $("plan-title").textContent = level + " plan";
  $("room-info").textContent = floor === plan.floors.length ?
    (plan.roof.open ? state.valid.rooftop + " · stair access" : "Closed roof") :
    "Select a room to inspect its measurements.";
  const furniture = view?.plan === plan ? view.model?.storeys[floor]?.furnitureSolids : undefined;
  const svg = drawPlan(plan, floor, (room, shape) => {
    if (editorSection === "rooms" && exploration) {
      exploration.selectRoom(room.uid);
      return;
    }
    for (const selected of svg.querySelectorAll(".room-shape[aria-pressed='true']")) {
      selected.removeAttribute("aria-pressed");
      selected.setAttribute("stroke", "none");
    }
    shape.setAttribute("aria-pressed", "true");
    shape.setAttribute("stroke", "#815023");
    $("room-info").textContent = room.name + " · " + room.width + " × " + room.length + " × " + room.height +
      " m (width × length × clear height) · " + (room.window ? "Window" : "No window");
    $("room-info").append(" ", button("Edit room", "chip", () => {
      state.editorFloor = floor;
      setEditor("design");
      renderFloorEditor();
      const editor = document.querySelector("[data-room-editor='" + room.uid + "']");
      if (editor) { editor.open = true; editor.scrollIntoView({ block: "nearest" }); }
    }));
    if (!firstPerson(state.mode)) {
      if (state.mode !== "floor") setMode("floor");
      view?.selectRoom(room);
    }
  }, furniture);
  if (editorSection === "rooms" && exploration?.plan === plan && exploration.room?.floor === floor) {
    const room = exploration.room;
    const selected = [...svg.querySelectorAll("[data-room-id]")].find(shape => shape.dataset.roomId === room.id);
    selected?.setAttribute("aria-pressed", "true");
    selected?.setAttribute("stroke", "#815023");
    $("room-info").textContent = room.name;
  }
  $("plan-frame").replaceChildren(svg);
  currentPlanViewport = planViewport(svg);
}

function updateFloorShortcuts() {
  const selected = state.mode === "floor" ? String(state.floor) : state.mode;
  for (const shortcut of all("[data-level-shortcut]")) {
    shortcut.setAttribute("aria-pressed", shortcut.dataset.levelShortcut === selected);
  }
}

function setFloor(value, recamera = true) {
  state.floor = Math.min(state.plan.floors.length, Math.max(0, value));
  $("view-floor").value = state.floor;
  updateFloorShortcuts();
  view?.configure(state.floor, { hideRoof: $("hide-roof").checked,
    cutaway: $("cutaway").checked, exploded: $("explode").checked, hidePartitions: $("hide-partitions").checked });
  if (recamera && state.mode === "floor") selectCamera(state.camera.floor || "perspective");
  renderPlan();
}

function renderCameraControls() {
  const name = state.camera[state.mode];
  for (const control of all("[data-camera]")) control.setAttribute("aria-pressed", control.dataset.camera === name);
  for (const control of all("[data-cube-view]")) control.setAttribute("aria-pressed", control.dataset.cubeView === name && !state.rotating);
  $("auto-rotate").setAttribute("aria-pressed", state.rotating);
  $("pause-rotation").disabled = !state.rotating;
  const active = document.querySelector("[data-camera][aria-pressed='true']");
  $("scene-label").textContent = state.mode === "tour" ? "Guided tour" : state.mode === "walk" ? "First person" :
    state.rotating ? "Auto Rotate" : active?.textContent || "Orbit view";
}

function setRotation(enabled) {
  state.rotating = enabled && !firstPerson(state.mode);
  if (state.rotating) state.camera[state.mode] = null;
  view?.setAutoRotate(state.rotating);
  renderCameraControls();
}

function selectCamera(name) {
  if (firstPerson(state.mode)) return;
  state.camera[state.mode] = name;
  setRotation(false);
  view?.preset(name);
}

function setMode(mode) {
  if (!state.plan) return;
  if (state.mode !== mode) {
    if (state.mode === "tour") closeTourFullscreen();
    if (mode === "tour") tourReport = { status: "ready" };
    setRotation(false);
    if (mode === "floor") state.camera.floor = "perspective";
  }
  state.mode = mode;
  const walk = mode === "walk";
  const tour = mode === "tour";
  const labels = { exterior: "Building exterior", floor: "Storey inspection", walk: "Interior walkthrough", tour: "Automatic walkthrough" };
  $("view-title").textContent = labels[mode];
  $("orbit-controls").hidden = walk || tour;
  $("orientation-cube").hidden = walk || tour;
  $("guided-panel").hidden = !tour;
  $("view-hint").hidden = tour;
  $("walk-hud").hidden = !walk;
  $("walk-gate").hidden = true;
  $("walk-controls").hidden = !walk;
  $("floor-shortcuts").hidden = walk || tour;
  $("joystick").hidden = !walk;
  $("view-floor").disabled = walk || tour;
  if (!walk) $("use-lift").hidden = true;
  $("view-hint").textContent = walk ?
    (matchMedia("(pointer: coarse)").matches ? "Joystick to move · drag the viewport to look" :
      "WASD to move · click the viewport to look · arrow keys also work") :
    "Drag to orbit · scroll or pinch to zoom · right-drag or two-finger drag to pan";
  for (const tab of all("[data-view]")) tab.setAttribute("aria-pressed", tab.dataset.view === mode);
  view?.setMode(mode);
  if (tour) renderTour(tourReport);
  else $("tour-inspection").hidden = true;
  updateFloorShortcuts();
  renderCameraControls();
}

function tourChoices() {
  const levels = state.plan.floors.map((floor, index) => [index,
    floor.name.replace(/^(Ground|First|Second) floor$/, "$1 Floor") + " Tour"]);
  if (state.plan.roof.open && state.plan.floors.at(-1).flight) levels.push([state.plan.floors.length, "Rooftop Tour"]);
  const full = state.project.kind === "Residential" ? "Full House Tour" : "Full Building Tour";
  const select = $("tour-selection");
  const previous = select.value;
  const choices = [["full", full], ...levels];
  options(select, choices, choices.some(([key]) => String(key) === previous) ? previous : "full");
}

function guidedLocation(report) {
  const { pose, kind, location, status } = report;
  if (!pose || status === "blocked") return "—";
  if (status === "finished") return pose.floor === (state.plan.groundIndex ?? 0) ? "Main entrance" : "Staircase landing";
  if (kind === "inspect" || kind === "stairs") return location;
  const floor = state.plan.floors[pose.floor];
  if (!floor) return "Rooftop terrace";
  const inside = r => pose.x >= r.x && pose.x <= r.x + r.width && pose.z >= r.z && pose.z <= r.z + r.length;
  const room = floor.rooms.find(inside);
  if (room) return room.name;
  if (floor.balconyRect && inside(floor.balconyRect)) return "Balcony";
  if (location === "Main entrance") return location;
  return inside(state.plan.footprint) ? "Corridor and circulation" : "Outside";
}

function setText(id, text) {
  const element = $(id);
  if (element.textContent !== String(text)) element.textContent = text;
}

function renderTour(report) {
  tourReport = report;
  const { status, pose, progress = 0, visited = 0, total = "—", inaccessible = [] } = report;
  const running = status === "running", paused = status === "paused";
  $("tour-start").disabled = planningTour || running || paused;
  $("tour-selection").disabled = planningTour || running || paused;
  $("tour-pause").disabled = !running;
  $("tour-resume").disabled = !paused;
  $("tour-stop").disabled = !running && !paused;
  $("tour-restart").disabled = planningTour || status === "ready" || status === "blocked";
  setText("tour-floor", pose && status !== "blocked" ? state.plan.floors[pose.floor]?.name || "Rooftop" : "—");
  setText("tour-room", guidedLocation(report));
  const showInspection = state.mode === "tour" && (running || paused) && report.kind === "inspect";
  $("tour-inspection").hidden = !showInspection;
  if (showInspection) {
    const { width, length, height } = report.dimensions;
    const meters = value => value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + " m";
    const values = [width, length, height].filter(Number.isFinite).map(meters);
    setText("tour-inspection-name", report.location);
    setText("tour-inspection-size", values.join(" × ") + "  ·  " + (height ? "W × L × H" : "W × L"));
  }
  setText("tour-visited", visited);
  setText("tour-total", total);
  if ($("tour-progress").value !== progress) $("tour-progress").value = progress;
  setText("tour-percent", progress + "%");
  const statusText = { ready: "Choose a tour to begin.", running: "Tour in progress.", paused: "Tour paused.",
    stopped: "Tour stopped.", finished: "Tour complete. Returned to the starting point.",
    blocked: "The tour cannot start because the entrance or landing is blocked." };
  setText("tour-status", planningTour ? "Finding clear routes through the generated model…" : statusText[status]);
  const signature = JSON.stringify(inaccessible);
  if (signature !== inaccessibleSignature) {
    inaccessibleSignature = signature;
    $("tour-inaccessible").hidden = inaccessible.length === 0;
    setText("tour-inaccessible-summary", inaccessible.length + " inaccessible room or area" + (inaccessible.length === 1 ? "" : "s"));
    $("tour-inaccessible-list").replaceChildren(...inaccessible.map(item => {
      const line = document.createElement("li");
      line.textContent = item.floor + " · " + item.name + " · " + item.reason;
      return line;
    }));
  }
  if (state.mode === "tour" && pose && status !== "blocked" && pose.floor !== state.floor) setFloor(pose.floor, false);
}

async function startAutomatic() {
  if (planningTour || state.mode !== "tour") return;
  if (!view) { announce("The 3D viewport is unavailable.", true); return; }
  const plan = state.plan;
  planningTour = true;
  renderTour(tourReport);
  try {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (state.mode !== "tour" || state.plan !== plan) return;
    view.startGuided($("tour-selection").value, $("tour-speed").value);
  } catch (error) { announce(error.message, true); }
  finally {
    planningTour = false;
    if (state.mode === "tour") renderTour(tourReport);
  }
}

function fullscreenLabel() {
  const panel = $("viewport-panel");
  const label = document.fullscreenElement === panel || panel.classList.contains("tour-fullscreen") ? "Exit Full Screen" : "Full Screen";
  setText("tour-fullscreen", label);
  const button = $("model-fullscreen");
  button.setAttribute("aria-label", label);
  button.title = label;
}

function closeTourFullscreen() {
  const panel = $("viewport-panel");
  if (document.fullscreenElement === panel) document.exitFullscreen().catch(() => {});
  panel.classList.remove("tour-fullscreen");
  fullscreenLabel();
}

async function toggleTourFullscreen() {
  const panel = $("viewport-panel");
  if (document.fullscreenElement === panel || panel.classList.contains("tour-fullscreen")) {
    closeTourFullscreen();
    return;
  }
  try {
    if (document.fullscreenEnabled && panel.requestFullscreen) await panel.requestFullscreen();
    else panel.classList.add("tour-fullscreen");
  } catch { panel.classList.add("tour-fullscreen"); }
  fullscreenLabel();
}

function accept(response, reset = false) {
  assistantUndo = null;
  $("assistant-result").hidden = true;
  state.valid = response.project;
  state.project = structuredClone(response.project);
  state.plan = response.plan;
  $("layout-recovery").hidden = true;
  tourChoices();
  state.camera = { exterior: "perspective", floor: "perspective" };
  setRotation(false);
  state.draftDirty = false;
  state.revision++;
  if (reset) {
    state.session = Symbol("project session");
    state.floor = response.plan.groundIndex ?? 0;
    state.editorFloor = state.floor;
    $("model-details").open = false;
    state.pending = response.project.chatPending || "";
    state.messages = response.messages || [];
    state.id = response.id ?? null;
    state.unsaved = false;
    for (const option of ["cutaway", "explode", "hide-roof", "hide-partitions"]) $(option).checked = false;
  }
  const levels = state.plan.floors.map((floor, i) => [i, floor.name]);
  levels.push([state.plan.floors.length, "Rooftop"]);
  options($("view-floor"), levels, state.floor);
  const fullBuilding = button("Full Building", "chip", () => $("reassemble").click());
  fullBuilding.dataset.levelShortcut = "exterior";
  $("floor-shortcuts").replaceChildren(fullBuilding, ...levels.map(([index, name]) => {
    const shortcut = button(name, "chip", () => {
      $("view-floor").value = index;
      $("view-floor").dispatchEvent(new Event("change"));
    });
    shortcut.dataset.levelShortcut = index;
    return shortcut;
  }));
  view?.setDesign(state.valid, state.plan);
  if (reset || firstPerson(state.mode)) setMode("exterior");
  renderEditor(reset);
  setFloor(state.floor);
  componentEditor?.synchronize(state.project, reset);
  syncExploration();
}

function setEditor(name) {
  const studio = name === "studio" || name === "design";
  const section = studio ? "studio" : name;
  const wasInspecting = inspecting();
  editorSection = section;
  if (inspecting() && firstPerson(state.mode)) setMode("exterior");
  $("viewport-panel").hidden = inspecting();
  $("inspection-panel").hidden = !inspecting();
  if (inspecting()) syncExploration();
  else if (wasInspecting && state.plan) renderPlan();
  if (name === "studio") name = "design";
  for (const tab of all("[data-editor]")) {
    tab.setAttribute("aria-pressed", tab.dataset.editor === section);
  }
  for (const panel of all(".editor > .editor-content")) panel.hidden = panel.id !== "editor-" + name;
  $("design-generate").hidden = !studio;
  if (name === "suggested" && !$("recommend-results").childNodes.length) {
    $("recommend-results").textContent = "Confirm a plot and choose its storeys to see available models.";
  }
  if (name === "chat") renderMessages();
  if (name === "design") { renderBrief(); renderFloorEditor(); }
  if (studio && $("model-details").open) componentEditor?.enabled();
  else { view?.previewColor(); view?.selectComponent(null); }
}

function confirmDiscard() {
  return !state.unsaved || confirm("Leave this project and discard its unsaved changes?");
}

function leaveForHome(event) {
  try {
    sessionStorage.setItem(homeDraftKey, JSON.stringify({
      project: state.project, accepted: state.valid, plan: state.plan, messages: state.messages,
      id: state.id, floor: state.floor, editorFloor: state.editorFloor, pending: state.pending,
      dirty: state.draftDirty, unsaved: state.unsaved, confirmed: plotEditor.confirmed,
      plot: plotEditor.spec(), unit: $("plot-unit").value, solve: $("plot-solve").value,
      preset: $("plot-preset").value, storeys: $("recommend-floors").value,
    }));
  } catch {
    if ((state.unsaved || !plotEditor.confirmed) &&
        !confirm("This browser could not retain the current draft. Leave the studio anyway?")) event.preventDefault();
  }
}

function restoreHomeDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem(homeDraftKey));
    if (!draft?.project || !draft.accepted || !draft.plan?.floors || !draft.plot) return;
    accept({ project: draft.accepted, plan: draft.plan, messages: draft.messages, id: draft.id }, true);
    Object.assign(state, {
      project: draft.project, pending: draft.pending, draftDirty: draft.dirty, unsaved: draft.unsaved,
      editorFloor: Math.min(draft.editorFloor, draft.project.floors.length - 1),
    });
    renderEditor();
    componentEditor.synchronize(state.project, true);
    $("plot-unit").value = draft.unit;
    plotEditor.stage(draft.plot, draft.confirmed);
    $("plot-preset").value = draft.preset;
    $("plot-solve").value = draft.solve;
    $("recommend-floors").value = draft.storeys;
    plotEditor.calculate();
    setFloor(draft.floor);
    sessionStorage.removeItem(homeDraftKey);
  } catch {
    accept(catalog, true);
  }
}

function download(blob, suffix) {
  const name = state.valid.name.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-|-$/g, "") || "archai";
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.download = name + suffix;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function settings() {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem("archai-viewport") || "{}"); } catch { /* Use defaults. */ }
  $("shadows").checked = stored.shadows ?? !matchMedia("(pointer: coarse)").matches;
  $("speed").value = stored.speed ?? 2.5;
  $("graphics-quality").value = stored.quality ?? "medium";
  $("lighting-preview").value = stored.lighting ?? "day";
  const apply = () => {
    const quality = $("graphics-quality").value;
    const lighting = $("lighting-preview").value;
    $("shadows").disabled = quality === "low";
    if (view) {
      view.setGraphicsQuality(quality, $("shadows").checked);
      view.setLightingPreview(lighting);
      view.speed = Number($("speed").value);
    }
    try { localStorage.setItem("archai-viewport", JSON.stringify({
      shadows: $("shadows").checked, speed: Number($("speed").value), quality, lighting,
    })); } catch { /* Settings remain active for this session. */ }
  };
  $("shadows").onchange = apply;
  $("speed").oninput = apply;
  $("graphics-quality").onchange = apply;
  $("lighting-preview").onchange = apply;
  apply();
}

async function savedProjects(trigger) {
  await busy(trigger, async () => {
    const { projects } = await api("/api/projects");
    const items = projects.map(project => {
      const item = button(project.name, "saved-item", () => busy(item, async () => {
        if (!confirmDiscard()) return;
        const result = await api("/api/projects/" + project.id);
        accept(result, true);
        $("projects-dialog").close();
        announce("Opened " + result.project.name + ".");
      }));
      const time = document.createElement("small");
      time.textContent = new Date(project.updated_at.replace(" ", "T") + "Z").toLocaleString();
      item.append(time);
      const row = document.createElement("div");
      row.className = "saved-project-row";
      const actions = document.createElement("div");
      actions.className = "row wrap";
      actions.append(button("Rename", "outline", () => savedProjectAction(project, "rename")),
        button("Duplicate", "outline", () => savedProjectAction(project, "duplicate")));
      const history = button("History", "outline", () => busy(history, async () => {
        const endpoint = "/api/projects/" + project.id + "/history";
        const { revisions } = await api(endpoint);
        const menu = $("history-list");
        menu.replaceChildren(...revisions.map(revision => {
          const label = revision.name + " · " + new Date(revision.updated_at.replace(" ", "T") + "Z").toLocaleString();
          const restore = button("Restore " + label, "outline", () => busy(restore, async () => {
            if (!confirmDiscard()) return;
            const result = await api(endpoint + "/" + revision.id + "/restore", "POST");
            accept(result, true);
            $("history-dialog").close();
            $("projects-dialog").close();
            announce("Restored saved version. The previous version is in project history.");
          }));
          return restore;
        }));
        if (!revisions.length) menu.textContent = "Earlier versions appear after you save or rename a changed project.";
        $("history-dialog").showModal();
      }));
      actions.append(history);
      const remove = button("Delete", "outline", () => busy(remove, async () => {
        if (!confirm("Delete the saved project “" + project.name + "”?")) return;
        await api("/api/projects/" + project.id, "DELETE");
        if (state.id === project.id) {
          state.id = null;
          state.session = Symbol("unsaved project");
          state.unsaved = true;
          status();
        }
        await savedProjects($("projects-open"));
        announce("Saved project deleted.");
      }));
      actions.append(remove);
      row.append(item, actions);
      return row;
    });
    const list = $("project-list");
    list.replaceChildren(...(items.length ? items : ["Saved projects will appear here."]));
    if (browserStorage) {
      const note = document.createElement("p");
      note.className = "small muted";
      note.textContent = "Saved in this browser. Export a copy to keep your work if you clear site data.";
      list.prepend(note);
    }
    if (!$("projects-dialog").open) $("projects-dialog").showModal();
  });
}

function savedProjectAction(project, action) {
  const duplicate = action === "duplicate";
  const dialog = $("project-action-dialog");
  $("project-action-title").textContent = duplicate ? "Duplicate project" : "Rename project";
  $("project-action-name").value = duplicate ? project.name.slice(0, 72) + " (copy)" : project.name;
  $("project-action-submit").textContent = duplicate ? "Create copy" : "Save name";
  $("project-action-form").onsubmit = event => {
    event.preventDefault();
    busy(event.submitter, async () => {
      const name = $("project-action-name").value;
      const result = await api("/api/projects/" + project.id + (duplicate ? "/duplicate" : ""),
        duplicate ? "POST" : "PATCH", { name });
      if (!duplicate && state.id === project.id) {
        state.project.name = state.valid.name = result.name;
        state.revision++;
        $("name").value = result.name;
        status();
      }
      dialog.close();
      await savedProjects($("projects-open"));
      announce(duplicate ? "Project duplicated." : "Project renamed.");
    });
  };
  dialog.showModal();
}

function showAssistantChange(result) {
  const element = $("assistant-result");
  const title = document.createElement("strong");
  title.textContent = view ? "Validated / 2D and 3D updated" : "Validated / 2D updated / WebGL unavailable";
  const rows = (result.changes || []).map(change => {
    const row = document.createElement("div");
    const value = n => typeof n === "number" && change.unit ? n + " m (" + (n / .3048).toFixed(2) + " ft)" : n;
    row.textContent = change.floor + " / " + change.room + " / " + change.field + " " +
      value(change.before) + " → " + value(change.after);
    return row;
  });
  element.replaceChildren(title, ...rows);
  element.hidden = false;
}

async function applyAssistantEdit(result, revision) {
  const previous = state.valid;
  if (result.changes?.length) await validateWalkableEdit(result, revision);
  if (revision !== state.revision) throw new Error("The draft changed during validation. Send the instruction again.");
  accept(result);
  assistantUndo = { previous, after: state.valid };
  state.unsaved = true;
  showAssistantChange(result);
  renderMessages();
}

function bind() {
  $("name").oninput = () => { state.project.name = $("name").value; markDraft(); };
  for (const tab of all("[data-editor]")) {
    tab.onclick = () => {
      setEditor(tab.dataset.editor);
      if (matchMedia("(max-width: 700px)").matches) document.querySelector(".editor").scrollIntoView({ block: "start" });
    };
  }
  $("model-details").addEventListener("toggle", () => {
    if (componentEditor.visible()) componentEditor.enabled();
    else { view?.previewColor(); view?.selectComponent(null); }
  });
  for (const tab of all("[data-view]")) tab.onclick = () => setMode(tab.dataset.view);
  $("home-open").onclick = leaveForHome;
  $("new-open").onclick = () => $("new-dialog").showModal();
  $("projects-open").onclick = () => savedProjects($("projects-open"));
  $("settings-open").onclick = () => $("settings-dialog").showModal();
  for (const closer of all("[data-close]")) closer.onclick = () => $(closer.dataset.close).close();
  options($("new-kind"), catalog.choices.kinds, "Residential");
  $("new-form").onsubmit = event => {
    event.preventDefault();
    busy(event.submitter, async () => {
      if (!confirmDiscard()) return;
      const kind = $("new-kind").value;
      const project = structuredClone(catalog.project);
      project.name = $("new-name").value.trim();
      project.kind = kind;
      project.floors = structuredClone(catalog.samples[kind].slice(0, Number($("new-count").value)));
      if ($("new-basement").checked) project.floors.unshift(structuredClone(catalog.basementSample));
      const result = await api("/api/generate", "POST", { project });
      accept(result, true);
      state.unsaved = true;
      status();
      $("new-dialog").close();
      setEditor("plot");
      announce("Created " + project.name + ".");
    });
  };
  $("add-floor").onclick = () => {
    const floors = state.project.floors;
    const count = floors.length - Number(!!floors[0].belowGrade);
    if (count >= 12) { announce("A project supports up to 12 above-ground storeys.", true); return; }
    floors.push(structuredClone(catalog.samples[state.project.kind][count]));
    state.editorFloor = floors.length - 1;
    markDraft();
    renderFloorEditor();
  };
  $("generate").onclick = () => busy($("generate"), async () => {
    plotEditor.requireConfirmed();
    const revision = state.revision;
    $("layout-recovery").hidden = true;
    let result;
    try {
      result = await api("/api/generate", "POST", { project: state.project });
    } catch (error) {
      if (error.status === 422 && revision === state.revision) {
        $("layout-recovery").hidden = false;
        setText("layout-recovery-error", error.message);
      }
      throw error;
    }
    if (revision !== state.revision) throw new Error("The draft changed while generating. Generate again to apply the latest edits.");
    accept(result);
    announce("Updated the 2D plans and 3D model.");
  });
  $("layout-alternatives").onclick = () => busy($("layout-alternatives"), async () => {
    plotEditor.requireConfirmed();
    const count = state.project.floors.filter(floor => !floor.belowGrade).length;
    $("recommend-floors").value = count;
    setEditor("suggested");
    await plotEditor.recommend(count, true);
  });
  $("save").onclick = () => busy($("save"), async () => {
    plotEditor.requireConfirmed();
    const revision = state.revision, id = state.id, session = state.session;
    const result = await api(id ? "/api/projects/" + id : "/api/projects", id ? "PUT" : "POST", {
      project: { ...state.project, chatPending: state.pending }, messages: state.messages.slice(-150),
    });
    if (session !== state.session) return;
    state.id = result.id;
    if (revision === state.revision) { state.unsaved = false; status(); }
    announce(browserStorage ? "Project saved in this browser." : "Project saved locally.");
  });
  for (const prompt of all("[data-prompt]")) prompt.onclick = () => {
    $("chat-input").value = prompt.dataset.prompt;
    $("chat-input").focus();
  };
  $("assistant-undo").onclick = () => busy($("assistant-undo"), async () => {
    const entry = assistantUndo;
    if (!entry || entry.after !== state.valid || state.draftDirty) return;
    const revision = state.revision;
    const result = await api("/api/generate", "POST", { project: entry.previous });
    if (revision !== state.revision) throw new Error("The draft changed during undo.");
    accept(result);
    state.unsaved = true;
    state.messages.push({ role: "assistant", text: "Undid the last AI design change and regenerated the plan and model." });
    renderMessages();
  });
  $("chat-form").onsubmit = event => {
    event.preventDefault();
    busy($("send-chat"), async () => {
      const message = $("chat-input").value.trim();
      if (!message) return;
      const revision = state.revision;
      state.messages.push({ role: "user", text: message });
      const conversation = state.messages;
      state.unsaved = true;
      status();
      $("chat-input").value = "";
      renderMessages();
      $("assistant-working").hidden = false;
      $("assistant-result").hidden = true;
      try {
        const request = {
          message, project: state.project, active: state.editorFloor, pending: state.pending, component: componentEditor?.selected,
        };
        if (browserStorage && /\b(reference|uploaded|sketch|tasveer)\b/i.test(message + " " + state.pending)) {
          request.referenceAnalyses = await projectReferenceAnalyses(request.project);
        }
        const result = await api("/api/chat", "POST", request);
        if (state.messages !== conversation) return;
        if (revision !== state.revision) {
          state.messages.push({ role: "assistant", text: "The brief changed while I was solving. Send the request again to apply it to the latest draft." });
        } else if (result.changed && !plotEditor.confirmed) {
          state.messages.push({ role: "assistant", text: "Confirm the staged dimensions in Plot Configuration, then resend the design change." });
        } else {
          state.pending = result.pending || "";
          if (result.changed) await applyAssistantEdit(result, revision);
          state.messages.push({ role: "assistant", text: result.reply });
          if (result.alternative) {
            const option = result.alternative;
            const apply = button("Apply alternative / " + option.label, "outline", () => busy(apply, async () => {
              if (state.revision !== revision + 1) throw new Error("The project changed. Ask for a new alternative.");
              await applyAssistantEdit(option, state.revision);
              state.messages.push({ role: "assistant", text: "Applied the selected alternative." });
              renderMessages();
            }));
            $("assistant-result").replaceChildren(apply);
            $("assistant-result").hidden = false;
          }
          if (result.action?.type === "plot") {
            setEditor("plot");
            plotEditor.stage(result.action.plot);
          }
          if (result.action?.type === "recommend") {
            setEditor("suggested");
            await plotEditor.showRecommendations(result.action);
          }
          if (result.action?.type === "tour") {
            setMode("tour");
            $("tour-selection").value = result.action.selection;
            await startAutomatic();
          }
        }
      } catch (error) {
        if (state.messages === conversation) state.messages.push({ role: "assistant", text: error.message });
      } finally {
        $("assistant-working").hidden = true;
      }
      if (state.messages === conversation) {
        state.revision++;
        state.unsaved = true;
        status();
      }
      renderMessages();
    });
  };
  $("view-floor").onchange = () => {
    const selected = Number($("view-floor").value);
    if ($("hide-roof").checked && selected === state.plan.floors.length) $("hide-roof").checked = false;
    if (selected === state.plan.floors.length) $("cutaway").checked = false;
    setFloor(selected);
    if (state.mode !== "floor") setMode("floor");
  };
  for (const control of all("[data-camera]")) control.onclick = () => selectCamera(control.dataset.camera);
  for (const control of all("[data-cube-view]")) control.onclick = () => selectCamera(control.dataset.cubeView);
  $("auto-rotate").onclick = () => setRotation(true);
  $("pause-rotation").onclick = () => setRotation(false);
  $("reset-camera").onclick = () => selectCamera("perspective");
  $("zoom-in").onclick = () => view?.zoom(.84);
  $("zoom-out").onclick = () => view?.zoom(1.19);
  $("model-fullscreen").onclick = toggleTourFullscreen;
  $("reassemble").onclick = () => {
    for (const id of ["hide-roof", "cutaway", "explode", "hide-partitions"]) $(id).checked = false;
    setMode("exterior");
    setFloor(0);
    selectCamera("perspective");
  };
  for (const id of ["hide-roof", "cutaway", "explode", "hide-partitions"]) $(id).onchange = () => {
    if (state.mode === "floor" && (id === "explode" || (state.floor === state.plan.floors.length && $(id).checked))) {
      setMode("exterior");
    }
    setFloor(state.floor);
  };
  $("return-outside").onclick = () => setMode("exterior");
  $("walk-gate").onclick = () => view?.toggleGate();
  for (const movement of all("[data-walk-key]")) {
    movement.onpointerdown = event => {
      if (!view || state.mode !== "walk") return;
      movement.setPointerCapture(event.pointerId);
      view.keys.add(movement.dataset.walkKey);
    };
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      movement.addEventListener(event, () => view?.keys.delete(movement.dataset.walkKey));
    }
  }
  $("tour-start").onclick = startAutomatic;
  $("tour-restart").onclick = startAutomatic;
  for (const action of ["pause", "resume", "stop"]) $("tour-" + action).onclick = () => {
    if (!view) return;
    view.guided[action]();
    view.showGuidedFrame();
  };
  $("tour-selection").onchange = () => renderTour({ status: "ready" });
  $("tour-speed").onchange = () => view?.guided.setSpeed($("tour-speed").value);
  $("tour-fullscreen").onclick = toggleTourFullscreen;
  $("tour-manual").onclick = () => setMode("walk");
  $("tour-exterior").onclick = () => setMode("exterior");
  document.addEventListener("fullscreenchange", fullscreenLabel);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && $("viewport-panel").classList.contains("tour-fullscreen")) closeTourFullscreen();
  });
  $("use-lift").onclick = () => {
    const dialog = document.createElement("dialog");
    const title = document.createElement("h2");
    title.textContent = "Elevator destination";
    dialog.append(title);
    state.plan.floors.forEach((floor, i) => dialog.append(button(floor.name, "outline wide", () => {
      view?.useLift(i); dialog.close();
    })));
    dialog.append(button("Cancel", "wide", () => dialog.close()));
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  };
  $("plan-zoom-in").onclick = () => currentPlanViewport?.zoom(.8);
  $("plan-zoom-out").onclick = () => currentPlanViewport?.zoom(1.25);
  $("plan-reset").onclick = () => currentPlanViewport?.reset();
  const planPanel = $("floor-plan-panel"), expand = $("plan-fullscreen");
  function expandPlan(open) {
    planPanel.classList.toggle("plan-expanded", open);
    expand.setAttribute("aria-pressed", String(open));
    expand.textContent = open ? "Exit full screen" : "Full screen plan";
  }
  expand.onclick = () => expandPlan(!planPanel.classList.contains("plan-expanded"));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && planPanel.classList.contains("plan-expanded")) expandPlan(false);
  });
  $("export-plan").onclick = () => busy($("export-plan"), async () => {
    download(await planImage($("plan-frame").querySelector("svg")), "-storey-" + (state.floor + 1) + ".png");
  });
  $("export-model").onclick = () => busy($("export-model"), async () => {
    if (!view) throw new Error("3D export requires WebGL.");
    download(await view.exportModel(), ".glb");
  });
  $("export-open").onclick = () => $("export-dialog").showModal();
  $("export-pdf").onclick = () => busy($("export-pdf"), async () => {
    const furniture = view?.model.storeys.map(floor => floor.furnitureSolids);
    download(await plansPdf(state.valid, state.plan, furniture), "-floor-plans.pdf");
    announce("Floor-plan PDF prepared.");
  });
  $("export-gltf").onclick = () => busy($("export-gltf"), async () => {
    if (!view) throw new Error("3D export requires WebGL.");
    download(await view.exportModel(false), ".gltf");
  });
  $("export-json").onclick = () => download(new Blob([JSON.stringify({
    project: state.valid, plan: state.plan, messages: state.messages,
  }, null, 2)], { type: "application/json" }), "-requirements.json");
  $("export-dimensions").onclick = () => download(dimensionReport(state.valid, state.plan), "-dimensions.txt");
}

async function start() {
  const entry = new URLSearchParams(location.search);
  const openExample = entry.get("example") === "courtyard";
  const example = openExample ? api("/static/showcase/house.json").catch(() => null) : null;
  const modelModule = import("./model.js").catch(error => ({ error }));
  catalog = await api("/api/bootstrap");
  plotEditor = new PlotEditor({
    state, catalog, api, busy, announce, markDraft, open: setEditor,
    apply: async project => {
      const revision = state.revision;
      const result = await api("/api/generate", "POST", { project });
      if (revision !== state.revision) throw new Error("The draft changed. Try applying the recommendation again.");
      state.unsaved = true;
      accept(result);
      announce("Recommendation applied.");
      setEditor("design");
    },
  });
  componentEditor = new ComponentEditor(() => state, async project => {
    plotEditor.requireConfirmed();
    const revision = state.revision;
    const result = await api("/api/generate", "POST", { project });
    if (revision !== state.revision) throw new Error("The project changed while applying this edit. Try again.");
    state.unsaved = true;
    accept(result);
  }, catalog.componentSchemas, () => {
    setEditor("design");
    const details = $("model-details");
    details.open = true;
    details.scrollIntoView({ block: "nearest" });
  }, catalog.localVisionConfigured, id => view?.selectComponent(id),
  (id, color) => view?.previewColor(id, color));
  const exampleDesign = await example;
  accept(exampleDesign || catalog, true);
  if (!exampleDesign) restoreHomeDraft();
  bind();
  if (openExample && !exampleDesign) announce("The example could not be loaded. The studio is available with its standard project.", true);
  if (entry.get("open") === "new") $("new-dialog").showModal();
  if (entry.get("open") === "projects") savedProjects($("projects-open"));
  $("provider-label").textContent = "Plot configuration runs locally.";
  try {
    const { BuildingView, error } = await modelModule;
    if (error) throw error;
    view = new BuildingView($("viewport"), level => {
      $("walk-level").textContent = state.plan.floors[level]?.name || "Rooftop";
      setFloor(level, false);
    }, nearby => { $("use-lift").hidden = !nearby; }, () => {
      state.camera[state.mode] = null;
      renderCameraControls();
    }, renderTour, id => componentEditor.choose(id, true));
    view.setDesign(state.valid, state.plan);
    view.setMode(state.mode);
    setFloor(state.floor);
    if (!firstPerson(state.mode)) {
      view.preset(state.camera[state.mode] || "perspective");
      view.setAutoRotate(state.rotating);
    }
  } catch (error) {
    $("viewport-message").hidden = false;
    $("viewport-message").textContent = "The 3D viewport is unavailable. Check WebGL and run Setup.ps1 if Three.js is missing.";
    console.error(error);
  }
  settings();
}

start().catch(error => announce("Could not open the studio. " + error.message, true));

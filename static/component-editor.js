import { GatePreview } from "./gate.js";
import { gatePlotPreview, localImageSuggestions, previewGatePlacement } from "./component-visuals.js";
import { materialPalette } from "./architectural-surface.js";
import { browserStorage, loadReference, saveReferenceAnalysis, storeReference } from "./browser-storage.js";

const $ = id => document.getElementById(id);
const sides = ["North", "East", "South", "West"];
const units = { m: 1, ft: .3048, in: .0254 };
const groups = { gate: "Main Gate", facade: "Exterior Walls", door: "Doors", window: "Windows" };
const category = item => groups[item.id] || (["door", "window"].includes(item.kind) ? groups[item.kind] : null);
const distinct = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
const copy = value => structuredClone(value);
const snapshot = spec => ({ gate: spec.gate, roads: copy(spec.roads), stairs: spec.stairs,
  customizations: copy(spec.customizations), furnishings: Object.fromEntries(spec.floors.flatMap(floor =>
    floor.rooms.filter(room => room.uid).map(room => [room.uid, copy(room.items || [])]))) });

function control(labelText, input) {
  const label = document.createElement("label");
  label.textContent = labelText;
  label.append(input);
  return label;
}

function select(values, current) {
  const select = document.createElement("select");
  for (const value of values) select.add(new Option(value, value));
  select.value = current;
  return select;
}

function button(label, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chip";
  button.textContent = label;
  button.onclick = action;
  return button;
}

export class ComponentEditor {
  constructor(read, commit, schemas, reveal, localVisionConfigured, highlight, previewColor) {
    this.read = read;
    this.commit = commit;
    this.schemas = schemas;
    this.reveal = reveal;
    this.highlight = highlight;
    this.previewColor = previewColor;
    this.selected = "gate";
    this.undo = [];
    this.redo = [];
    this.open = 0;
    $("component-selection").onchange = () => this.choose($("component-selection").value);
    $("component-unit").onchange = () => this.renderFields();
    $("component-apply").onclick = () => this.applyDraft();
    $("component-cancel").onclick = () => this.choose(this.selected);
    $("component-duplicate").onclick = () => this.editFurniture(true);
    $("component-delete").onclick = () => this.editFurniture(false);
    $("component-reset").onclick = () => this.action(async () => {
      const project = copy(this.read().project);
      delete project.customizations[this.selected];
      await this.commit(project);
      this.status("Restored the default component.");
    });
    $("component-undo").onclick = () => this.restore(this.undo, this.redo, "Undo");
    $("component-redo").onclick = () => this.restore(this.redo, this.undo, "Redo");
    $("gate-preview-toggle").onclick = () => {
      this.open = this.open ? 0 : 1;
      this.preview?.opening(this.open);
      $("gate-preview-toggle").textContent = this.open ? "Close preview gate" : "Open preview gate";
    };
    $("component-reference").onchange = event => this.upload(event.target.files[0]);
    $("reference-analyze").onclick = () => this.analyze();
    $("reference-model").hidden = browserStorage || !localVisionConfigured;
    $("reference-model").onclick = () => this.analyze(true);
    $("reference-remove").onclick = () => {
      delete this.draft.reference;
      this.renderReference();
      $("reference-status").textContent = "Reference removed from the draft. Apply changes to save.";
    };
  }

  synchronize(project, reset) {
    const next = snapshot(project);
    if (reset) {
      this.undo.length = this.redo.length = 0;
      this.selected = "gate";
    } else if (this.last && distinct(this.last, next) && !this.restoring) {
      this.undo.push(this.last);
      this.redo.length = 0;
    }
    this.last = next;
    this.historyButtons();
    const components = Object.values(this.read().plan.components).filter(category);
    const selected = components.find(item => item.id === this.selected) || components[0];
    if (!selected) return;
    const menu = $("component-selection");
    menu.replaceChildren();
    const categories = new Map();
    for (const item of components) {
      const name = category(item);
      if (!categories.has(name)) {
        const list = document.createElement("optgroup");
        list.label = name;
        categories.set(name, list);
        menu.append(list);
      }
      categories.get(name).append(new Option(item.name, item.id));
    }
    this.choose(selected.id);
  }

  current() { return this.read().plan.components[this.selected]; }

  choose(id, reveal = false) {
    if (!this.read().plan.components[id] || !category(this.read().plan.components[id])) return;
    this.previewColor();
    this.selected = id;
    $("component-selection").value = id;
    const { settings } = this.current();
    this.draft = copy(settings);
    const { project } = this.read();
    this.side = project.gate;
    this.roads = [...project.roads];
    this.stairSide = project.stairs;
    this.open = 0;
    $("gate-preview-toggle").textContent = "Open preview gate";
    this.status("");
    $("reference-status").textContent = "JPG, PNG or WEBP · up to 5 MB";
    $("component-reference").value = "";
    if (reveal) this.reveal();
    this.renderFields();
    this.renderReference();
    if (this.visible()) this.highlight(this.selected);
  }

  status(message, error = false) {
    $("component-status").textContent = message;
    $("component-status").classList.toggle("error", error);
  }

  visible() {
    return !$("editor-design").hidden && $("model-details").open;
  }

  enabled() {
    this.renderVisuals();
    this.highlight(this.selected);
  }

  historyButtons() {
    $("component-undo").disabled = this.processing || this.undo.length === 0;
    $("component-redo").disabled = this.processing || this.redo.length === 0;
  }

  async action(work) {
    if (this.processing) return;
    this.processing = true;
    for (const id of ["component-apply", "component-reset", "component-selection", "reference-analyze", "reference-model", "reference-remove"]) $(id).disabled = true;
    this.historyButtons();
    try { await work(); }
    catch (error) { this.status(error.message, true); }
    finally {
      this.processing = false;
      for (const id of ["component-apply", "component-reset", "component-selection"]) $(id).disabled = false;
      this.historyButtons();
      this.renderReference();
    }
  }

  applyDraft() {
    this.action(async () => {
      const { project } = this.read();
      const candidate = copy(project);
      const old = this.current().settings;
      const overrides = { ...candidate.customizations[this.selected] };
      for (const [key, value] of Object.entries(this.draft)) {
        if (old[key] !== value) overrides[key] = value;
      }
      if (!this.draft.reference) delete overrides.reference;
      if (Object.keys(overrides).length) candidate.customizations[this.selected] = overrides;
      else delete candidate.customizations[this.selected];
      if (this.selected === "gate") {
        candidate.gate = this.side;
        candidate.roads = [...this.roads];
      }
      if (this.selected === "stairs") candidate.stairs = this.stairSide;
      await this.commit(candidate);
      this.status("Component updated in the plan and model.");
    });
  }

  restore(source, destination, action) {
    this.action(async () => {
      if (!source.length) return;
      const previous = source.at(-1);
      const current = this.last;
      this.restoring = true;
      try {
        const { furnishings, ...fields } = copy(previous);
        const target = { ...copy(this.read().project), ...fields };
        for (const room of target.floors.flatMap(floor => floor.rooms)) {
          if (room.uid in furnishings) room.items = furnishings[room.uid];
        }
        await this.commit(target);
        source.pop();
        destination.push(current);
        this.status(action + " applied.");
      } finally { this.restoring = false; }
    });
  }

  editFurniture(duplicate) {
    this.action(async () => {
      const selected = this.current();
      if (selected.kind !== "furnishing") return;
      const project = copy(this.read().project);
      const room = project.floors.flatMap(floor => floor.rooms).find(room => room.uid === selected.room);
      const index = room.items.findIndex(item => selected.id === item.uid + ":furnishing");
      if (duplicate) {
        if (room.items.length >= 12) throw new Error("This room already has twelve additional furniture items.");
        const uid = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
        room.items.push({ ...room.items[index], uid });
        const current = project.customizations[selected.id] || {};
        const extent = Math.max(0, (room.width - selected.settings.width) / 2 - .24);
        const shift = selected.settings.offsetX > 0 ? -extent : extent;
        project.customizations[uid + ":furnishing"] = { ...current, offsetX: shift, rotation: 0 };
        await this.commit(project);
        this.choose(uid + ":furnishing");
        this.status("Furniture item duplicated.");
      } else {
        room.items.splice(index, 1);
        delete project.customizations[selected.id];
        await this.commit(project);
        this.status("Furniture item removed.");
      }
    });
  }

  field(key, schema) {
    const unit = $("component-unit").value;
    const factor = schema.type === "length" ? units[unit] : 1;
    const label = schema.label + (schema.type === "length" ? " (" + unit + ")" : "");
    let input;
    if (schema.options) {
      let values = schema.options;
      if (key === "direction" && this.current()?.kind === "gate") {
        values = this.draft.mechanism === "Swing" ? ["Inward", "Outward"] : ["Left", "Right"];
      }
      const effective = key === "direction" && !values.includes(this.draft[key]) ? values[0] : this.draft[key];
      input = select(values, effective);
    } else {
      input = document.createElement("input");
      input.type = key === "position" ? "range" : schema.type === "color" ? "color" : "number";
      input.value = schema.type === "color" ? this.draft[key] : Number((this.draft[key] / factor).toFixed(3));
      if (input.type !== "color") {
        input.min = schema.min / factor;
        input.max = schema.max / factor;
        input.step = key === "position" || schema.integer ? 1 : "any";
      }
    }
    input.dataset.componentField = key;
    input.addEventListener(input.type === "color" || input.tagName === "SELECT" ? "change" : "input", () => {
      this.draft[key] = schema.options || schema.type === "color" ? input.value :
        input.value === "" ? null : Number((Number(input.value) * factor).toFixed(3));
      if (key === "color") this.previewColor(this.selected, input.value);
      if (key === "material" && materialPalette[input.value]) {
        this.draft.color = materialPalette[input.value];
        this.previewColor(this.selected, this.draft.color);
        this.renderFields();
        return;
      }
      if (key === "mechanism" || key === "panels") {
        if (key === "mechanism" && this.current()?.kind === "gate") this.draft.direction = input.value === "Swing" ? "Inward" : "Left";
        this.renderFields();
      } else this.renderVisuals();
    });
    return control(schema.type === "color" ? label + " (optional)" : label, input);
  }

  gateFields() {
    const section = document.createElement("div");
    section.className = "editor-group";
    const side = select(sides, this.side);
    side.id = "gate-boundary";
    side.onchange = () => { this.side = side.value; this.renderVisuals(); };
    const preset = select(["Choose a preset", "Modern horizontal slat gate", "Vertical slat gate", "Traditional decorative gate",
      "Arched gate", "Rectangular gate", "Geometric patterned gate", "Sliding gate", "Double swing gate",
      "Wooden gate", "Steel gate", "Curved gate", "Decorative metal gate", "Custom gate"], "Choose a preset");
    preset.id = "gate-preset";
    preset.onchange = () => {
      const style = { "Modern horizontal slat gate": "Modern horizontal", "Vertical slat gate": "Vertical slats",
        "Traditional decorative gate": "Traditional decorative", "Arched gate": "Arched", "Rectangular gate": "Rectangular",
        "Geometric patterned gate": "Geometric patterned", "Wooden gate": "Wooden", "Steel gate": "Steel",
        "Curved gate": "Arched", "Decorative metal gate": "Decorative metal", "Custom gate": "Custom" }[preset.value];
      if (style) {
        this.draft.style = style;
        this.draft.shape = preset.value === "Curved gate" ? "Curved" : style === "Arched" ? "Arched" : "Rectangular";
        if (style === "Wooden") Object.assign(this.draft, { material: "Timber", color: "#8a654b" });
        if (style === "Steel") Object.assign(this.draft, { material: "Steel", color: "#434a4c" });
      }
      if (preset.value === "Sliding gate") Object.assign(this.draft, { mechanism: "Sliding", panels: "Single", direction: "Left" });
      if (preset.value === "Double swing gate") Object.assign(this.draft, { mechanism: "Swing", panels: "Double", direction: "Inward" });
      this.renderFields();
    };
    const position = document.createElement("div");
    position.className = "row wrap";
    for (const [name, value] of [["Left", 20], ["Center", 50], ["Right", 80]]) {
      position.append(button(name, () => this.placeGate(value)));
    }
    const cornerDistance = document.createElement("input");
    cornerDistance.type = "number";
    cornerDistance.min = "0";
    cornerDistance.step = "any";
    cornerDistance.id = "gate-corner-distance";
    cornerDistance.onchange = () => {
      const plot = this.read().plan.plot;
      const edge = ["North", "South"].includes(this.side) ? plot.width : plot.length;
      const margin = this.draft.width / 2 + Math.max(.18, this.draft.thickness * 2) + .12;
      if (edge <= 2 * margin || !cornerDistance.value) return;
      const distance = Number(cornerDistance.value) * units[$("component-unit").value];
      this.placeGate(Math.round(1000 * Math.min(1, Math.max(0, (distance - margin) / (edge - 2 * margin)))) / 10);
    };
    const roads = document.createElement("div");
    roads.className = "component-roads";
    roads.setAttribute("role", "group");
    roads.setAttribute("aria-label", "Road-facing boundaries");
    for (const name of sides) {
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = this.roads.includes(name);
      check.onchange = () => {
        this.roads = sides.filter(s => s === name ? check.checked : this.roads.includes(s));
        this.renderVisuals();
      };
      const label = control(name + " road", check);
      label.className = "toggle";
      label.prepend(check);
      roads.append(label);
    }
    section.append(control("Gate boundary", side), control("Gate preset", preset), position,
      control("Gate center from left corner (" + $("component-unit").value + ")", cornerDistance), roads);
    return section;
  }

  placeGate(value) {
    this.draft.position = value;
    document.querySelector("[data-component-field='position']").value = value;
    this.renderVisuals();
  }

  renderFields() {
    const item = this.current();
    if (!item || !this.draft) return;
    const panel = $("component-fields");
    const fields = document.createElement("div");
    fields.className = "fields";
    const unit = $("component-unit").value;
    const position = item.position?.map(value => Number((value / units[unit]).toFixed(2))).join(", ");
    $("component-position").textContent = position ? "Model anchor X, Y, Z · " + position + " " + unit :
      "Placement follows the generated layout.";
    for (const [key, schema] of Object.entries(this.schemas[item.kind])) {
      if (["primer", "baseCoats", "finishCoats"].includes(key)) continue;
      if (key === "direction" && this.draft.mechanism === "Sliding" && this.draft.panels === "Double") continue;
      if (key === "panelShare" && this.draft.panels !== "Double") continue;
      if (item.kind === "roof" && key === "seating" && !this.read().plan.roof.open) continue;
      fields.append(this.field(key, schema));
    }
    if (item.kind === "gate") {
      const currentColor = value => {
        this.draft.color = value;
        fields.querySelector("[data-component-field='color']").value = value;
        this.renderVisuals();
      };
      const palette = document.createElement("div");
      palette.className = "row wrap";
      for (const [name, color] of Object.entries({ Black: "#191c1a", White: "#ffffff", Brown: "#835a42", Gray: "#808689", Gold: "#c49d52", Silver: "#bcc6cb" })) {
        palette.append(button(name, () => currentColor(color)));
      }
      fields.append(palette);
    }
    panel.className = "editor-group";
    panel.replaceChildren();
    if (item.kind === "gate") panel.append(this.gateFields());
    if (item.kind === "stairs") {
      const side = select(["West", "East"], this.stairSide);
      side.onchange = () => { this.stairSide = side.value; };
      panel.append(control("Stair core side", side));
    }
    panel.append(fields);
    $("gate-tools").hidden = item.kind !== "gate";
    $("component-duplicate").hidden = $("component-delete").hidden = item.kind !== "furnishing";
    this.renderVisuals();
  }

  renderVisuals() {
    if (this.selected !== "gate" || !this.visible() || !this.draft) return;
    const plot = this.read().plan;
    const safe = { ...this.draft, width: Math.max(.85, Number(this.draft.width)), height: Math.max(.8, Number(this.draft.height)),
      thickness: Math.max(.035, Number(this.draft.thickness)) };
    $("gate-plot-preview").replaceChildren(gatePlotPreview(plot, safe, this.side, this.roads, value => this.placeGate(value)));
    const pin = previewGatePlacement(plot.plot, this.side, safe);
    const distance = pin.horizontal ? pin.x : pin.z;
    const edge = pin.horizontal ? plot.plot.width : plot.plot.length;
    $("gate-corner-distance").value = Number(((sides.indexOf(this.side) < 2 ? edge - distance : distance) /
      units[$("component-unit").value]).toFixed(3));
    const warnings = [...(plot.gateLayout.warnings || [])];
    if (this.roads.length && !this.roads.includes(this.side)) warnings.unshift("The selected boundary has no road access marked.");
    $("gate-warnings").textContent = warnings.join(" ");
    if (this.previewFrame) cancelAnimationFrame(this.previewFrame);
    this.previewFrame = requestAnimationFrame(() => {
      try {
        if (!this.preview) this.preview = new GatePreview($("gate-preview"));
        this.preview.update(safe, this.open);
      } catch {
        $("gate-preview").textContent = "Gate preview requires WebGL.";
      }
    });
  }

  renderReference() {
    const ref = this.draft?.reference;
    const preview = $("reference-preview");
    preview.hidden = !ref;
    if (browserStorage) {
      if (this.referencePreviewUrl) URL.revokeObjectURL(this.referencePreviewUrl);
      this.referencePreviewUrl = null;
      preview.removeAttribute("src");
      const render = Symbol();
      this.referenceRender = render;
      if (ref) loadReference(ref).then(file => {
        if (this.referenceRender !== render) return;
        this.referencePreviewUrl = URL.createObjectURL(file);
        preview.src = this.referencePreviewUrl;
      }).catch(error => {
        if (this.referenceRender !== render) return;
        preview.hidden = true;
        $("reference-status").textContent = error.message;
      });
    } else if (ref) preview.src = "/api/references/" + ref;
    else preview.removeAttribute("src");
    $("reference-analyze").disabled = !ref || this.processing;
    $("reference-model").disabled = !ref || this.processing;
    $("reference-remove").disabled = !ref || this.processing;
  }

  upload(file) {
    if (!file) return;
    this.action(async () => {
      const draft = this.draft;
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
        throw new Error("Choose a JPG, PNG, or WEBP file no larger than 5 MB.");
      }
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      let id;
      if (browserStorage) id = await storeReference(file);
      else {
        const body = new FormData();
        body.set("image", file);
        const response = await fetch("/api/references", { method: "POST", body });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        id = result.id;
      }
      if (this.draft !== draft) return;
      this.draft.reference = id;
      $("reference-status").textContent = "Reference saved locally. Analyze it or adjust the controls manually, then apply changes.";
    });
  }

  analyze(model = false) {
    this.action(async () => {
      const draft = this.draft;
      const id = this.draft.reference;
      const kind = this.current().kind;
      $("reference-status").textContent = model ? "Analyzing with the installed local vision model…" :
        "Estimating colors and visual features in this browser…";
      let payload = { kind, mode: "local-model" };
      let settings;
      if (browserStorage) {
        const file = await loadReference(id);
        settings = await localImageSuggestions(file, kind, this.schemas[kind]);
        await saveReferenceAnalysis(id, kind, settings);
      } else if (!model) {
        const image = await fetch("/api/references/" + id);
        if (!image.ok) throw new Error("The reference image is unavailable.");
        payload = { kind, settings: await localImageSuggestions(await image.blob(), kind, this.schemas[kind]) };
      }
      if (!browserStorage) {
        const saved = await fetch("/api/references/" + id + "/analysis", { method: "PUT",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const result = await saved.json();
        if (!saved.ok) throw new Error(result.error);
        settings = result.settings;
      }
      if (this.draft !== draft) return;
      Object.assign(this.draft, settings);
      this.renderFields();
      $("reference-status").textContent = "Approximate suggestions. Check the shape, color and material, then apply changes.";
    });
  }
}

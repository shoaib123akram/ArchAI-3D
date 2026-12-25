import { themeColors } from "./theme.js";
import { drawPlan } from "./plan.js";

const el = id => document.getElementById(id);
const SQFT = .09290304;
const sides = ["North", "East", "South", "West"];
const lengths = { m: 1, ft: .3048, in: .0254 };
const units = { marla: "Marla", kanal: "Kanal", killa: "Killa", acre: "Acres", ft2: "Square feet", m2: "Square meters", yd2: "Square yards" };
const display = { ...units, ft2: "ft²", m2: "m²", yd2: "yd²" };
const format = (value, precision = 2) => value.toLocaleString(undefined, { maximumFractionDigits: precision });
const fixed = value => Number(value.toFixed(9));
const squareMeters = value => format(value) + " m²";

function plotBounds(plot) {
  const margin = plot.width < 9 ? .7 : 1;
  const setbacks = { West: margin, East: margin, North: plot.length < 14 ? .8 : 2,
    South: plot.length < 14 ? .85 : 2.1, ...plot.setbacks };
  const width = plot.width - setbacks.West - setbacks.East;
  const length = plot.length - setbacks.North - setbacks.South;
  const available = Math.max(0, width) * Math.max(0, length);
  const permitted = Math.min(available, plot.width * plot.length * (1 - plot.openSpace / 100));
  return { width, length, available, permitted, setbacks };
}

function node(tag, label, className) {
  const item = document.createElement(tag);
  item.textContent = label;
  if (className) item.className = className;
  return item;
}

function button(label, callback, className = "outline") {
  const item = node("button", label, className);
  item.type = "button";
  item.onclick = callback;
  return item;
}

export class PlotEditor {
  constructor({ state, catalog, api, busy, announce, markDraft, apply, open }) {
    Object.assign(this, { state, catalog, api, busy, announce, markDraft, apply, open, revision: 0, confirmed: false });
    el("plot-preset").append(new Option("Custom area", ""), ...catalog.plotPresets.map(([n, unit]) =>
      new Option(n + " " + units[unit], n + " " + unit)));
    el("plot-area-unit").append(...Object.entries(units).map(([id, title]) => new Option(title, id)));
    const names = ["Single-storey", "Double-storey", "Triple-storey", "Four-storey"];
    for (let i = 1; i <= 12; i++) el("recommend-floors").append(new Option(names[i - 1] || i + " storeys", i));
    el("recommend-kind").append(...catalog.choices.kinds.map(kind => new Option(kind, kind)));
    for (const id of ["recommend-kind", "recommend-basement"]) el(id).onchange = () => {
      const project = this.state.project;
      project.kind = el("recommend-kind").value;
      if (el("recommend-basement").checked && !project.floors[0].belowGrade) {
        project.floors.unshift(structuredClone(catalog.basementSample));
      } else if (!el("recommend-basement").checked && project.floors[0].belowGrade) {
        project.floors.shift();
        project.basementAccess.enabled = false;
      }
      this.markDraft();
      this.revision++;
      el("recommend-results").replaceChildren();
    };
    el("plot-preset").onchange = () => {
      const [value, unit] = el("plot-preset").value.split(" ");
      if (!unit) return;
      el("plot-size").value = value;
      el("plot-area-unit").value = unit;
      this.areaUnit = unit;
      this.resizeForTarget();
      this.changed();
      this.suggestAutomatically();
    };
    for (const id of ["plot-size", "plot-area-unit", "plot-standard", "plot-marla", "plot-kanal", "plot-solve"]) {
      el(id).onchange = () => {
        if (id === "plot-area-unit") {
          const previousArea = this.target(this.areaUnit);
          this.areaUnit = el("plot-area-unit").value;
          if (previousArea > 0) el("plot-size").value = fixed(previousArea / this.factor());
        }
        if (id !== "plot-solve") el("plot-preset").value = "";
        el("plot-marla-custom").hidden = el("plot-standard").value !== "custom";
        el("plot-options").replaceChildren();
        if (id !== "plot-solve" && id !== "plot-area-unit") this.resizeForTarget();
        this.changed();
        if (id !== "plot-solve" && this.target() > 0) this.suggestAutomatically();
      };
    }
    for (const id of ["plot-size", "plot-marla", "plot-kanal"]) el(id).oninput = () => {
      el("plot-preset").value = "";
      this.resizeForTarget();
      this.changed();
    };
    for (const id of ["plot-width", "plot-length", "plot-orientation", "plot-open"]) el(id).oninput = () => this.changed();
    for (const axis of ["width", "length"]) el("plot-" + axis).onchange = () => {
      const missing = axis === "width" ? "length" : "width";
      if (!el("plot-" + missing).value && +el("plot-" + axis).value > 0 && this.target() > 0) {
        el("plot-solve").value = missing;
        this.changed();
      }
    };
    for (const side of sides) el("setback-" + side).oninput = () => this.changed();
    el("plot-front").onchange = () => {
      this.state.project.front = el("plot-front").value;
      this.markDraft();
      this.revision++;
      el("recommend-results").replaceChildren();
    };
    el("plot-unit").onchange = () => {
      const from = lengths[this.lengthUnit], to = lengths[el("plot-unit").value];
      for (const id of ["plot-width", "plot-length"]) if (el(id).value) el(id).value = fixed(+el(id).value * from / to);
      this.lengthUnit = el("plot-unit").value;
      el("plot-options").replaceChildren();
      this.calculate();
    };
    el("plot-preview").onclick = event => {
      const bounds = event.target.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - .5;
      const y = (event.clientY - bounds.top) / bounds.height - .5;
      if (Math.hypot(x, y) < .06) return;
      el("plot-orientation").value = Math.round((Math.atan2(x, -y) * 180 / Math.PI + 360) % 360);
      this.changed();
    };
    el("suggest-dimensions").onclick = event => busy(event.currentTarget, () => this.suggest());
    el("custom-dimensions").onclick = () => {
      el("plot-solve").value = "manual";
      this.changed();
      el("plot-width").focus();
      el("plot-width").select();
    };
    el("confirm-dimensions").onclick = event => busy(event.currentTarget, async () => {
      if (!await this.confirm()) return;
      this.open("suggested");
      await this.recommend();
    });
    el("scratch-design").onclick = event => busy(event.currentTarget, async () => {
      if (!await this.confirm()) return;
      const project = this.state.project;
      const offset = Number(Boolean(project.floors[0].belowGrade));
      const count = +el("recommend-floors").value || project.floors.length - offset;
      const basement = offset ? [structuredClone(catalog.basementSample)] : [];
      const floors = structuredClone(catalog.samples[project.kind].slice(0, count));
      if (project.plot.area < 180) {
        project.parking = 0;
        project.rooftop = "Closed";
        project.garden = false;
        project.corridor = 1.25;
        for (const floor of [...basement, ...floors]) {
          floor.height = 2.85;
          floor.balcony = false;
          floor.rooms = floor.rooms.slice(0, 1).map(room => ({ ...room, width: 1.65, length: 1.9, height: 2.4 }));
        }
      }
      project.floors = [...basement, ...floors];
      project.customizations = {};
      this.state.editorFloor = offset;
      this.markDraft();
      this.open("design");
    });
    el("recommend-design").onclick = event => busy(event.currentTarget, () => this.recommend());
    el("recommend-floors").onchange = () => {
      this.revision++;
      el("recommend-results").replaceChildren();
      this.renderSummary();
    };
  }

  spec() {
    return {
      areaUnit: el("plot-area-unit").value,
      areaValue: +el("plot-size").value,
      marlaSqft: +(el("plot-standard").value === "custom" ? el("plot-marla").value : el("plot-standard").value),
      marlaPerKanal: +el("plot-kanal").value,
      orientation: +el("plot-orientation").value,
      openSpace: +el("plot-open").value,
      width: +el("plot-width").value * lengths[this.lengthUnit],
      length: +el("plot-length").value * lengths[this.lengthUnit],
      setbacks: Object.fromEntries(sides.filter(side => el("setback-" + side).value !== "")
        .map(side => [side, +el("setback-" + side).value])),
    };
  }

  factor(unit = el("plot-area-unit").value) {
    const marla = +(el("plot-standard").value === "custom" ? el("plot-marla").value : el("plot-standard").value) * SQFT;
    return { marla, kanal: marla * +el("plot-kanal").value, killa: 43560 * SQFT, acre: 43560 * SQFT, ft2: SQFT, m2: 1, yd2: SQFT * 9 }[unit];
  }

  target(unit) {
    return +el("plot-size").value * this.factor(unit);
  }

  stage(plot, confirmed = false) {
    this.lengthUnit = el("plot-unit").value;
    this.areaUnit = plot.areaUnit;
    el("plot-preset").value = "";
    el("plot-area-unit").value = plot.areaUnit;
    el("plot-size").value = plot.areaValue;
    el("plot-standard").value = [225, 250, 272.25].includes(plot.marlaSqft) ? plot.marlaSqft : "custom";
    el("plot-marla").value = plot.marlaSqft;
    el("plot-marla-custom").hidden = el("plot-standard").value !== "custom";
    el("plot-kanal").value = plot.marlaPerKanal;
    el("plot-orientation").value = plot.orientation;
    el("plot-open").value = plot.openSpace;
    for (const side of sides) el("setback-" + side).value = plot.setbacks?.[side] ?? "";
    el("plot-options").replaceChildren();
    el("plot-solve").value = "manual";
    this.setDimensions(plot);
    this.changed(confirmed);
  }

  reset() {
    if (+el("recommend-floors").value) {
      el("recommend-floors").value = this.state.project.floors.filter(floor => !floor.belowGrade).length;
    }
    el("recommend-kind").value = this.state.project.kind;
    el("recommend-basement").checked = Boolean(this.state.project.floors[0].belowGrade);
    el("plot-front").value = this.state.project.front;
    el("plot-roads").replaceChildren(...sides.map(side => {
      const label = node("label", side + " road-facing", "toggle");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = this.state.project.roads.includes(side);
      box.onchange = () => {
        if (box.checked) this.state.project.roads.push(side);
        else this.state.project.roads = this.state.project.roads.filter(value => value !== side);
        this.markDraft();
        this.revision++;
        el("recommend-results").replaceChildren();
        this.calculate();
      };
      label.prepend(box);
      return label;
    }));
    this.stage(this.state.project.plot, true);
  }

  resizeForTarget() {
    if (el("plot-solve").value !== "manual") return;
    const { width, length } = this.spec();
    const target = this.target();
    if (target > 0 && width > 0 && length > 0) {
      const scale = Math.sqrt(target / (width * length));
      this.setDimensions({ width: width * scale, length: length * scale });
    }
  }

  setDimensions(shape) {
    for (const axis of ["width", "length"]) el("plot-" + axis).value = fixed(shape[axis] / lengths[this.lengthUnit]);
  }

  changed(confirmed = false) {
    this.revision++;
    this.confirmed = confirmed;
    if (!confirmed) this.state.revision++;
    el("recommend-results").replaceChildren();
    this.calculate();
  }

  calculate() {
    const target = this.target();
    const mode = el("plot-solve").value;
    el("plot-width").readOnly = mode === "width";
    el("plot-length").readOnly = mode === "length";
    if (mode !== "manual") {
      const other = mode === "width" ? "length" : "width";
      const known = +el("plot-" + other).value;
      const ratio = lengths[this.lengthUnit];
      el("plot-" + mode).value = known > 0 && target > 0 ? fixed(target / known / ratio ** 2) : "";
    }
    const { width, length, orientation } = this.spec();
    this.renderSummary();
    this.diagram(width, length, orientation);
  }

  renderSummary() {
    if (!this.lengthUnit || !this.state.project) return;
    const project = this.state.project;
    const plot = this.spec();
    const target = this.target();
    const dimensions = plot.width * plot.length;
    const bounds = plotBounds(plot);
    const count = project.floors.filter(floor => !floor.belowGrade).length;
    const requested = +el("recommend-floors").value;
    const stale = !this.confirmed || this.state.draftDirty || (requested && requested !== count);
    const model = stale ? null : this.state.plan?.areas;
    const utilization = model && bounds.available > 0 ? model.actual / bounds.available * 100 : null;
    this.conflict = target > 0 && dimensions > 0 && Math.abs(target - dimensions) > .0005 * target;
    let error = "";
    if (plot.width < .1 || plot.length < .1 || plot.width > 2500 || plot.length > 2500 || dimensions > 2500000) {
      error = "Enter valid plot dimensions between 0.1 and 2,500 m, with an area no greater than 2,500,000 m².";
    } else if (plot.marlaSqft < 50 || plot.marlaSqft > 1000 || plot.marlaPerKanal < 1 || plot.marlaPerKanal > 200 ||
      plot.openSpace < 0 || plot.openSpace > 95 || plot.orientation < 0 || plot.orientation >= 360 ||
      Object.values(plot.setbacks).some(value => value < 0 || value > 200)) {
      error = "Check the measurement standard, rotation, open space and setback values.";
    } else if (bounds.width <= 0 || bounds.length <= 0) {
      error = "Opposing setbacks leave no usable width or length. Reduce the setbacks or enlarge the plot.";
    } else if (model && model.actual > bounds.permitted + .000001) {
      error = "The model exceeds the permitted footprint. Reduce the building or balconies and regenerate.";
    }
    this.validation = error;
    const status = el("plot-summary-status");
    status.textContent = error ? "Invalid" : !this.confirmed ? "Unconfirmed" : "Confirmed";
    status.dataset.tone = error ? "error" : this.confirmed ? "success" : "warning";
    const rows = [
      ["Plot size", plot.areaValue > 0 ? format(plot.areaValue, 4) + " " + display[plot.areaUnit] : "—"],
      ["Marla standard", format(plot.marlaSqft) + " ft² / Marla"],
      ["Total plot area", target > 0 ? format(target / SQFT) + " ft² · " + squareMeters(target) : "—", "major full"],
      ["Dimensions (W × L)", dimensions > 0 ? format(+el("plot-width").value) + " × " + format(+el("plot-length").value) + " " + this.lengthUnit : "—"],
      ["Dimensions area", dimensions > 0 ? squareMeters(dimensions) : "—"],
      ["Front boundary", project.front],
      ["Road-facing sides", project.roads.join(", ") || "None"],
      ["Setbacks", sides.map(side => side[0] + " " + format(bounds.setbacks[side]) + " m").join(" · "), "full"],
      ["Available footprint", bounds.available > 0 ? squareMeters(bounds.available) : "—", "major"],
      ["Open-space limit", squareMeters(bounds.permitted), "major full", bounds.permitted < bounds.available - .000001],
      ["Generated footprint", model ? squareMeters(model.actual) : stale && this.state.plan ? "Outdated" : "Not generated"],
      ["Covered floor area", model ? squareMeters(model.covered) : "—"],
      ["Remaining open area", model && !error ? squareMeters(model.open) : "—"],
      ["Building type", project.kind],
      ["Above-ground storeys", requested && requested !== count ? count + " current · " + requested + " proposed" : String(count)],
      ["Basement", project.floors.some(floor => floor.belowGrade) ? "Included" : "None", "full"],
    ];
    el("plot-metrics").replaceChildren(...rows.filter(([, , , show]) => show !== false).map(([label, value, styling]) => {
      const row = node("div", "", styling);
      row.append(node("dt", label), node("dd", value));
      return row;
    }));
    el("plot-utilization").hidden = utilization === null;
    if (utilization !== null) {
      // The native bar saturates; its visible label keeps the full measured percentage.
      el("plot-meter").value = utilization;
      el("plot-percent").textContent = format(utilization) + "%";
      el("plot-utilization").classList.toggle("invalid", Boolean(error));
    }
    const message = el("plot-summary-message");
    message.textContent = error || (this.conflict ? "The dimensions differ from the selected area. Adjust them or confirm using the dimensions." :
      stale && this.state.plan ? "The previous model is outdated for this brief. Confirm the plot and generate a matching design." : "");
    message.hidden = !message.textContent;
    message.className = "small " + (error ? "plot-error" : "plot-warning");
    el("recommend-design").disabled = !this.confirmed || Boolean(error);
    for (const id of ["confirm-dimensions", "scratch-design"]) {
      const button = el(id);
      button.disabled = Boolean(error) || this.state.requests.has(button);
    }
  }

  requireConfirmed() {
    if (this.validation) throw new Error(this.validation);
    if (!this.confirmed) throw new Error("Confirm the new dimensions in Plot Configuration before generating or saving this design.");
  }

  diagram(width, length, orientation) {
    const color = themeColors();
    const ctx = el("plot-preview").getContext("2d");
    ctx.clearRect(0, 0, 460, 250);
    ctx.fillStyle = color("text");
    ctx.font = "14px system-ui";
    ctx.textAlign = "center";
    if (width <= 0 || length <= 0) return ctx.fillText("Set the plot dimensions to see the outline.", 230, 125);
    const scale = Math.min(232 / width, 153 / length);
    const w = width * scale, h = length * scale, x = 222 - w / 2, y = 117 - h / 2;
    ctx.fillStyle = color("accent-soft");
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = color("accent-ink");
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = color("drawing-road");
    ctx.lineWidth = 5;
    const sides = { North: [x, y, x + w, y], East: [x + w, y, x + w, y + h], South: [x, y + h, x + w, y + h], West: [x, y, x, y + h] };
    for (const side of this.state.project.roads) {
      const [a, b, c, d] = sides[side];
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(c, d);
      ctx.stroke();
    }
    ctx.fillStyle = color("text");
    const unit = this.lengthUnit, ratio = lengths[unit];
    ctx.fillText(format(width / ratio) + " " + unit, 222, y + h + 23);
    ctx.fillText(format(length / ratio) + " " + unit, x - 44, 122);
    ctx.save();
    ctx.translate(401, 77);
    ctx.rotate(orientation * Math.PI / 180);
    ctx.fillStyle = color("accent-ink");
    ctx.beginPath();
    ctx.moveTo(0, -27);
    ctx.lineTo(7, 12);
    ctx.lineTo(0, 7);
    ctx.lineTo(-7, 12);
    ctx.fill();
    ctx.fillText("N", 0, -32);
    ctx.restore();
    ctx.fillText(orientation + "°", 401, 122);
  }

  suggestAutomatically() {
    clearTimeout(this.suggestionTimer);
    const revision = this.revision;
    this.suggestionTimer = setTimeout(() => {
      if (revision !== this.revision) return;
      this.suggest().catch(error => {
        if (revision === this.revision) this.announce(error.message, true);
      });
    }, 120);
  }

  async suggest() {
    const version = this.revision;
    const response = await this.api("/api/plot/suggestions", "POST", this.spec());
    if (version !== this.revision) return;
    el("plot-options").replaceChildren(...response.options.map(shape => {
      const item = button(shape.name + " · " + format(shape.width / lengths[this.lengthUnit]) + " × " +
        format(shape.length / lengths[this.lengthUnit]) + " " + this.lengthUnit, () => {
        el("plot-solve").value = "manual";
        this.setDimensions(shape);
        this.changed();
        for (const choice of el("plot-options").children) choice.setAttribute("aria-pressed", choice === item);
      });
      const diagram = node("span", "", "plot-ratio");
      diagram.style.width = (1.1 * shape.width / shape.length) + "rem";
      diagram.setAttribute("aria-hidden", "true");
      item.setAttribute("aria-pressed", "false");
      item.prepend(diagram);
      return item;
    }));
  }

  async confirm() {
    if (this.validation) throw new Error(this.validation);
    if (this.conflict && !window.confirm("Use the area calculated from the entered width and length? Cancel to keep editing.")) return false;
    const version = this.revision;
    const result = await this.api("/api/plot/confirm", "POST", { plot: this.spec() });
    if (version !== this.revision) return false;
    if (JSON.stringify(result.plot) !== JSON.stringify(this.state.project.plot)) {
      this.state.project.plot = result.plot;
      this.markDraft();
    }
    this.stage(result.plot, true);
    return true;
  }

  async recommend(count = +el("recommend-floors").value, closest = false) {
    this.requireConfirmed();
    const version = this.revision, revision = this.state.revision;
    el("recommend-results").textContent = "Checking layouts with the constraint solver…";
    try {
      const response = await this.api("/api/recommend", "POST", {
        project: this.state.project, floors: count, limit: 5, closest,
      });
      if (version === this.revision && revision === this.state.revision) await this.showRecommendations(response);
      else if (version === this.revision) el("recommend-results").textContent = "The building brief changed. Generate recommendations again.";
    } catch (error) {
      if (version === this.revision) el("recommend-results").replaceChildren();
      throw error;
    }
  }

  async showRecommendations({ options, unavailable, closest = false }) {
    const revision = this.state.revision, plotRevision = this.revision;
    const failures = [...unavailable];
    const show = value => value == null ? "—" : format(value);
    const priorities = ["Office-focused", "Commercial layout", "Open-plan modern", "Spacious family", "Budget-friendly"];
    const ordered = closest ? options : [...options].sort((a, b) => (priorities.indexOf(a.name) < 0 ? 10 : priorities.indexOf(a.name)) -
      (priorities.indexOf(b.name) < 0 ? 10 : priorities.indexOf(b.name)));
    const shortlist = [];
    if (ordered.length) {
      const { verifyWalkableModel } = await import("./model-preview.js");
      for (const option of ordered) {
        if (revision !== this.state.revision || plotRevision !== this.revision) return;
        try {
          verifyWalkableModel(option.project, option.plan);
          shortlist.push(option);
          if (shortlist.length === 3) break;
        } catch (error) {
          failures.push({ name: option.name, reason: error.message });
        }
      }
    }
    if (revision !== this.state.revision || plotRevision !== this.revision) return;
    const cards = shortlist.map(option => {
      const card = node("article", "", "recommend-card model-card");
      const image = node("div", "", "model-image");
      const fallback = drawPlan(option.plan, option.plan.groundIndex ?? 0, () => {});
      fallback.querySelectorAll("[tabindex]").forEach(element => element.removeAttribute("tabindex"));
      image.append(fallback);
      const title = node("h3", option.name);
      const rooms = option.plan.floors.reduce((sum, floor) => sum + floor.rooms.length, 0);
      const covered = option.plan.areas.covered;
      const parking = option.parking + (option.plan.ramp?.capacity || 0);
      const applyDesign = button("Select Model", event => this.busy(event.currentTarget, () =>
        this.apply({ ...option.project, name: this.state.project.name })), "primary");
      const details = node("details", "", "model-details");
      const modes = [...new Set(option.plan.floors.map(floor => floor.layoutMode))];
      if (option.plan.floors.some(floor => floor.rooms.some(room => room.openUse && room.openUse !== "None"))) {
        modes.push("Open-plan living");
      }
      details.append(node("summary", "View Details"));
      card.append(image, title,
        node("p", option.floors + " levels · " + rooms + " rooms · " + option.bathrooms + " baths · " + parking + " parking bays", "small muted"),
        node("p", format(covered) + " m² covered · " + format(option.openArea) + " m² open", "small muted"),
        node("p", option.project.exteriorStyle + " exterior · " + option.project.interiorStyle + " interior", "small muted"),
        node("p", modes.filter(Boolean).join(" / "), "small muted"), applyDesign, details);
      import("./model-preview.js").then(({ previewImage }) => previewImage(option.project, option.plan)).then(url => {
        if (!url || !image.isConnected) return;
        const preview = new Image();
        preview.alt = option.name + " rendered 3D preview";
        preview.src = url;
        image.replaceChildren(preview);
      }).catch(() => {});
      const view = node("div", "", "recommend-preview");
      const levels = document.createElement("select");
      levels.setAttribute("aria-label", "Recommended floor plan");
      const levelNames = [...option.plan.floors.map(item => item.name), "Rooftop"];
      levels.append(new Option("All floor plans", "all"), ...levelNames.map((name, i) => new Option(name, i)));
      function renderPlans() {
        const indices = levels.value === "all" ? levelNames.map((_, i) => i) : [Number(levels.value)];
        view.replaceChildren(...indices.map(index => {
          const figure = node("div", "");
          const status = node("span", "", "small muted");
          figure.append(node("strong", levelNames[index] + " plan"), drawPlan(option.plan, index, (room, shape) => {
            status.textContent = room.name + " · " + room.width + " × " + room.length + " × " + room.height + " m";
            for (const selected of figure.querySelectorAll(".room-shape[aria-pressed='true']")) selected.removeAttribute("aria-pressed");
            shape.setAttribute("aria-pressed", "true");
          }), status);
          return figure;
        }));
      }
      levels.onchange = renderPlans;
      details.addEventListener("toggle", () => { if (details.open && !view.childNodes.length) renderPlans(); });
      details.append(levels, view);
      const tableFrame = node("div", "", "recommend-table-frame");
      const table = document.createElement("table");
      const heading = table.createTHead().insertRow();
      for (const title of ["Component", "Placement", "Width × Length × Height", "Area", "Furniture", "Apply"]) {
        heading.append(node("th", title));
      }
      const body = table.createTBody();
      tableFrame.append(table);
      details.append(tableFrame);
      for (const row of option.rows) {
        const record = body.insertRow();
        record.className = "recommend-row";
        for (const value of [row.name, row.placement, [show(row.width), show(row.length), show(row.height)].join(" × ") + " m",
          row.area == null ? "—" : show(row.area) + " m²", row.furniture || "—"]) record.insertCell().textContent = value;
        const entry = record.insertCell();
        if (row.room) entry.append(button("Apply room to " + option.project.floors[row.floor].name, event =>
          this.busy(event.currentTarget, async () => {
            const project = structuredClone(this.state.project);
            const target = project.floors[row.floor];
            if (!target) throw new Error("Add the corresponding storey first, or apply the complete design.");
            const source = { ...option.project.floors[row.floor].rooms.find(room => room.uid === row.room), placement: row.side };
            const existing = target.rooms.find(room => room.name === source.name && room.kind === source.kind);
            if (existing) Object.assign(existing, { ...source, uid: existing.uid, items: existing.items });
            else {
              const { uid, ...fields } = source;
              target.rooms.push(fields);
            }
            await this.apply(project);
            this.showRecommendations({ options, unavailable });
          }), "chip"));
        if (row.apply) entry.append(button("Apply " + row.name, event => this.busy(event.currentTarget, async () => {
          const project = structuredClone(this.state.project);
          const source = option.project;
          if (row.apply === "balcony") {
            if (!project.floors[row.floor]) throw new Error("Add the corresponding storey first.");
            project.floors[row.floor].balcony = true;
            const tag = project.floors[row.floor].uid + ":balcony";
            project.customizations[tag] = { ...project.customizations[tag], width: row.width, length: row.length };
          } else {
            project[row.apply] = source[row.apply];
            if (row.apply === "gate") {
              project.customizations.gate = { ...project.customizations.gate, width: row.width, height: row.height };
            }
            if (row.apply === "stairs" && source.customizations.stairs) {
              project.customizations.stairs = { ...project.customizations.stairs, width: source.customizations.stairs.width };
            }
            if (row.apply === "garden" || row.apply === "parking") {
              project.customizations[row.apply] = { ...project.customizations[row.apply], width: row.width, length: row.length };
            }
          }
          await this.apply(project);
          this.showRecommendations({ options, unavailable });
        }), "chip"));
        if (row.opening) entry.append(button("Apply opening dimensions", event => this.busy(event.currentTarget, async () => {
          const project = structuredClone(this.state.project);
          const target = row.opening;
          let id = target.id;
          if (!id) {
            const floor = project.floors[target.floor];
            if (!floor) throw new Error("Add the corresponding storey first.");
            if (target.name) {
              const room = floor.rooms.find(item => item.name === target.name && item.kind === target.kind);
              if (!room?.uid) throw new Error("Apply the matching room and generate the layout first.");
              room[target.suffix] = true;
              id = room.uid + ":" + target.suffix;
            } else {
              if (!floor.balcony) throw new Error("Apply the balcony before copying its door dimensions.");
              id = floor.uid + ":" + target.suffix;
            }
          }
          project.customizations[id] = { ...project.customizations[id], width: row.width, height: row.height };
          await this.apply(project);
          this.showRecommendations({ options, unavailable });
        }), "chip"));
      }
      return card;
    });
    const notices = failures.map(item => node("p", item.name + " · " + item.reason, "small muted"));
    if (closest && cards.length) {
      cards.unshift(node("p", "These alternatives keep the confirmed plot and storey count. Select a model to replace the current room brief.", "small muted"));
    }
    el("recommend-results").replaceChildren(...(cards.length ? cards :
      [node("p", "No checked layout fits the current brief. Adjust the room arrangement, staircase or reserved space, then try again."), ...notices]));
  }
}

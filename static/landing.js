const get = id => document.getElementById(id);
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const sceneButtons = [...document.querySelectorAll("[data-scene]")];
const categories = JSON.parse(get("space-data").textContent);
const spaceButtons = [...document.querySelectorAll("[data-space]")];
const media = "/static/showcase/";
const residence = fetch(media + "house.json").then(response => {
  if (!response.ok) throw new Error("The showcase layout is unavailable.");
  return response.json();
}).catch(() => null);
const format = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const padded = number => String(number).padStart(2, "0");
let house, spaces = categories, galleryView, storyView, galleryIndex = 0, scene = "front";
let context = false, drawPlan, planFloor, selectedRoom;

const showcase = () => import("./showcase-view.js");
const atStage = (host, setup, margin = "130px") => {
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    setup();
  }, { rootMargin: margin });
  observer.observe(host);
};

function enableHint(host) {
  const hint = host.parentElement.querySelector(".interactive-hint");
  if (!hint) return;
  hint.hidden = false;
  host.querySelector("canvas").addEventListener("webglcontextlost", () => { hint.hidden = true; });
  host.querySelector("canvas").addEventListener("webglcontextrestored", () => { hint.hidden = false; });
}

const hero = get("hero-stage");
atStage(hero, async () => {
  try {
    const [data, { createResidenceView }] = await Promise.all([residence, showcase()]);
    if (!data) return;
    createResidenceView(hero, "hero", data);
    enableHint(hero);
  } catch {
    // The photograph is a render of the same generated project.
  }
}, "0px");

const story = get("story-stage");
function selectScene(key, animate = true) {
  if (key === scene) {
    if (key === "orbit" && animate) storyView?.setHouseScene(key);
    return;
  }
  scene = key;
  const selected = sceneButtons.find(button => button.dataset.scene === key);
  const title = selected.querySelector("strong").textContent;
  for (const button of sceneButtons) button.setAttribute("aria-pressed", String(button === selected));
  get("story-view").textContent = title;
  const poster = story.querySelector("img");
  poster.src = media + (key === "orbit" ? "residence.webp" : "view-" + key + ".webp");
  poster.alt = title + " of Courtyard Residence";
  storyView?.setHouseScene(key, animate);
}
atStage(story, async () => {
  try {
    const [data, { createResidenceView }] = await Promise.all([residence, showcase()]);
    if (!data) return;
    storyView = createResidenceView(story, scene, data);
    enableHint(story);
  } catch {
    // The viewpoints remain available as still views without WebGL.
  }
});

let scheduled = false, lockedAt = null;
for (const button of sceneButtons) button.addEventListener("click", () => {
  lockedAt = scrollY;
  selectScene(button.dataset.scene);
});
window.addEventListener("scroll", () => {
  if (scheduled || motion.matches) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    if (lockedAt !== null && Math.abs(scrollY - lockedAt) < 20) return;
    lockedAt = null;
    const section = get("perspectives").getBoundingClientRect();
    const display = story.getBoundingClientRect();
    if (section.top > innerHeight || section.bottom < 0 || display.bottom < 0) return;
    const readingLine = Math.min(innerHeight * .56, display.bottom + 66);
    let nearest = sceneButtons[0], distance = Infinity;
    for (const button of sceneButtons) {
      const rect = button.getBoundingClientRect();
      const separation = Math.abs(rect.top + rect.height / 2 - readingLine);
      if (separation < distance) {
        distance = separation;
        nearest = button;
      }
    }
    if (nearest.dataset.scene !== scene) selectScene(nearest.dataset.scene);
  });
}, { passive: true });

function measuredSpaces(plan) {
  const { floors, groundIndex, footprint, garage, ramp, stairs, roof, components } = plan;
  const balconyFloor = floors.findIndex(floor => floor.balconyRect);
  const common = {
    residence: { rect: footprint, height: roof.y, floor: groundIndex, heightLabel: "Roof elevation" },
    garage: { rect: garage[0], height: components.parking.settings.height, floor: groundIndex, heightLabel: "Clear height" },
    basement: { rect: ramp.bay, height: ramp.depth, floor: 0, heightLabel: "Ramp drop" },
    staircase: { rect: stairs, height: floors[groundIndex].height, floor: groundIndex, heightLabel: "Rise", isolate: true },
    balcony: { rect: floors[balconyFloor].balconyRect, height: components[floors[balconyFloor].railing].settings.height,
      floor: balconyFloor, heightLabel: "Railing height", isolate: true },
    entrance: { rect: { width: components["main-door"].settings.width },
      height: components["main-door"].settings.height, floor: groundIndex, heightLabel: "Door height" },
    rooftop: { rect: roof.footprint, height: roof.y, floor: floors.length, heightLabel: "Elevation" },
  };
  return categories.map(category => {
    let data = common[category.key];
    if (category.kind) {
      const floor = floors.findIndex(item => item.rooms.some(room => room.kind === category.kind));
      const room = floors[floor].rooms.find(item => item.kind === category.kind);
      data = { rect: room, height: room.height, floor, isolate: true, heightLabel: "Clear height" };
    }
    return { ...category, ...data, elevation: floors[data.floor]?.y ?? roof.y };
  });
}

const gallery = get("gallery-stage");
const toggle = get("space-context");
const planSelect = get("example-floor");
const planTarget = get("example-plan");

function showPlan() {
  if (!house || !drawPlan || !get("example-plans").open) return;
  const canvas = drawPlan(house.plan, planFloor, (room, shape) => {
    const index = spaces.findIndex(spec => spec.rect?.uid === room.uid);
    if (index !== -1) selectSpace(index);
    else {
      selectedRoom = room.uid;
      for (const item of canvas.querySelectorAll("[aria-pressed=true]")) item.removeAttribute("aria-pressed");
      shape.setAttribute("aria-pressed", "true");
      get("example-room").textContent = room.name + " · " + format.format(room.width) + " × " +
        format.format(room.length) + " m · " + format.format(room.width * room.length) + " m²";
    }
  });
  if (selectedRoom) canvas.querySelector('[data-room-id="' + selectedRoom + '"]')?.setAttribute("aria-pressed", "true");
  planSelect.value = String(planFloor);
  planTarget.replaceChildren(canvas);
  get("example-room").textContent = "";
}

function selectSpace(index, animate = true) {
  galleryIndex = (index + spaces.length) % spaces.length;
  const spec = spaces[galleryIndex];
  context = false;
  toggle.textContent = "Show storey";
  toggle.setAttribute("aria-pressed", "false");
  toggle.hidden = !spec.isolate;
  get("space-title").textContent = spec.name;
  get("space-description").textContent = spec.description;
  get("space-count").textContent = padded(galleryIndex + 1) + " / " + padded(spaces.length);
  for (const control of spaceButtons) control.setAttribute("aria-pressed", String(control.dataset.space === spec.key));
  const level = get("space-level");
  level.hidden = spec.floor == null || spec.key === "residence";
  level.textContent = house?.plan.floors[spec.floor]?.name || "Rooftop";
  const measures = get("space-measures");
  measures.replaceChildren();
  measures.hidden = !spec.rect;
  if (spec.rect) {
    const { width, length } = spec.rect;
    const dimensions = [
      ["Width", width, "m"], ["Length", length, "m"], [spec.heightLabel, spec.height, "m"],
      ["Area", length ? width * length : null, "m²"],
    ];
    for (const [name, value, unit] of dimensions) {
      if (!Number.isFinite(value)) continue;
      const entry = document.createElement("div");
      const label = document.createElement("dt"), amount = document.createElement("dd");
      label.textContent = name;
      amount.textContent = format.format(value) + " " + unit;
      entry.append(label, amount);
      measures.append(entry);
    }
    planFloor = spec.floor;
    selectedRoom = spec.rect.uid;
    showPlan();
  }
  const poster = gallery.querySelector("img");
  poster.src = media + (spec.key === "residence" ? "residence.webp" : "space-" + spec.key + ".webp");
  poster.alt = spec.name + " from Courtyard Residence";
  if (spec.rect) galleryView?.space(spec, false, animate);
}

get("space-prev").addEventListener("click", () => selectSpace(galleryIndex - 1));
get("space-next").addEventListener("click", () => selectSpace(galleryIndex + 1));
for (const button of spaceButtons) button.addEventListener("click", () => {
  selectSpace(spaces.findIndex(spec => spec.key === button.dataset.space));
});

residence.then(data => {
  if (!data) return;
  house = data;
  spaces = measuredSpaces(house.plan);
  const names = [...house.plan.floors.map(floor => floor.name), "Rooftop"];
  planSelect.replaceChildren(...names.map((name, index) => new Option(name, index)));
  selectSpace(galleryIndex, false);
});

get("example-plans").addEventListener("toggle", async event => {
  if (!event.target.open) return;
  const [data, planModule] = await Promise.all([residence, import("./plan.js")]);
  if (!data) return;
  drawPlan = planModule.drawPlan;
  showPlan();
});
planSelect.addEventListener("change", () => {
  planFloor = Number(planSelect.value);
  selectedRoom = null;
  showPlan();
});

atStage(gallery, async () => {
  try {
    const [data, { ShowcaseView }] = await Promise.all([residence, showcase()]);
    if (!data) return;
    galleryView = new ShowcaseView(gallery, data);
    galleryView.space(spaces[galleryIndex], false, false);
    const zoom = document.querySelector(".zoom-controls");
    zoom.hidden = false;
    gallery.querySelector("canvas").addEventListener("webglcontextlost", () => { zoom.hidden = true; });
    gallery.querySelector("canvas").addEventListener("webglcontextrestored", () => { zoom.hidden = false; });
    get("space-in").onclick = () => galleryView.zoom(.84);
    get("space-out").onclick = () => galleryView.zoom(1.19);
    get("space-reset").onclick = () => galleryView.reset();
    toggle.onclick = () => {
      context = !context;
      toggle.setAttribute("aria-pressed", String(context));
      toggle.textContent = context ? "Isolate space" : "Show storey";
      galleryView.space(spaces[galleryIndex], context);
    };
  } catch {
    // Category selection, measured plans, and still views do not require WebGL.
  }
});

const get = id => document.getElementById(id);
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const sceneButtons = [...document.querySelectorAll("[data-scene]")];
const spaces = JSON.parse(get("space-data").textContent);
const spaceButtons = [...document.querySelectorAll("[data-space]")];
const media = "/static/showcase/";
let galleryView, storyView, galleryIndex = 0, scene = "front";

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
  if (hint) hint.hidden = false;
  host.querySelector("canvas").addEventListener("webglcontextlost", () => { if (hint) hint.hidden = true; });
  host.querySelector("canvas").addEventListener("webglcontextrestored", () => { if (hint) hint.hidden = false; });
}

const hero = get("hero-stage");
atStage(hero, async () => {
  try {
    const { createResidenceView } = await showcase();
    createResidenceView(hero, "hero");
    enableHint(hero);
  } catch {
    // The rendered poster remains visible if WebGL or the module is unavailable.
  }
}, "0px");

const story = get("story-stage");
function selectScene(key, animate = true) {
  if (key === scene) return;
  scene = key;
  const selected = sceneButtons.find(button => button.dataset.scene === key);
  const title = selected.querySelector("strong").textContent;
  for (const button of sceneButtons) button.setAttribute("aria-pressed", String(button === selected));
  get("story-view").textContent = title;
  const poster = story.querySelector("img");
  poster.src = media + "view-" + key + ".webp";
  poster.alt = title + " of the three-storey residence";
  storyView?.setHouseScene(key, animate);
}
atStage(story, async () => {
  try {
    const { createResidenceView } = await showcase();
    storyView = createResidenceView(story, scene);
    enableHint(story);
  } catch {
    // Viewpoint controls still switch between the rendered images.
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
    const bounds = get("perspectives").getBoundingClientRect();
    const display = story.getBoundingClientRect();
    if (bounds.top > innerHeight || bounds.bottom < 0 || display.bottom < 0) return;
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
    selectScene(nearest.dataset.scene);
  });
}, { passive: true });

const gallery = get("gallery-stage");
const format = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const padded = number => String(number).padStart(2, "0");

function selectSpace(index) {
  galleryIndex = (index + spaces.length) % spaces.length;
  const spec = spaces[galleryIndex];
  get("space-title").textContent = spec.name;
  get("space-description").textContent = spec.description;
  get("space-count").textContent = padded(galleryIndex + 1) + " / " + padded(spaces.length);
  for (const control of spaceButtons) control.setAttribute("aria-pressed", String(control.dataset.space === spec.key));
  const dimensions = [
    ["Width", spec.width, "m"], ["Length", spec.length, "m"], ["Height", spec.height, "m"],
    ["Area", spec.length ? spec.width * spec.length : null, "m²"],
  ];
  const measures = get("space-measures");
  measures.replaceChildren();
  for (const [name, value, unit] of dimensions) {
    if (value === null) continue;
    const entry = document.createElement("div");
    const label = document.createElement("dt"), amount = document.createElement("dd");
    label.textContent = name;
    amount.textContent = format.format(value) + " " + unit;
    entry.append(label, amount);
    measures.append(entry);
  }
  const poster = gallery.querySelector("img");
  poster.src = media + (spec.key === "residence" ? "residence.webp" : "space-" + spec.key + ".webp");
  poster.alt = spec.name + " architectural preview";
  galleryView?.space(spec);
}

get("space-prev").addEventListener("click", () => selectSpace(galleryIndex - 1));
get("space-next").addEventListener("click", () => selectSpace(galleryIndex + 1));
for (const button of spaceButtons) button.addEventListener("click", () => {
  selectSpace(spaces.findIndex(spec => spec.key === button.dataset.space));
});
selectSpace(0);
atStage(gallery, async () => {
  try {
    const { ShowcaseView } = await showcase();
    galleryView = new ShowcaseView(gallery);
    galleryView.space(spaces[galleryIndex]);
    const zoom = document.querySelector(".zoom-controls");
    zoom.hidden = false;
    gallery.querySelector("canvas").addEventListener("webglcontextlost", () => { zoom.hidden = true; });
    gallery.querySelector("canvas").addEventListener("webglcontextrestored", () => { zoom.hidden = false; });
    get("space-in").onclick = () => galleryView.zoom(.84);
    get("space-out").onclick = () => galleryView.zoom(1.19);
    get("space-reset").onclick = () => galleryView.reset();
  } catch {
    // The gallery keeps its category controls, measurements, and posters without WebGL.
  }
});

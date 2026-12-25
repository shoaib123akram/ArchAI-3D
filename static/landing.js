const host = document.getElementById("hero-stage");
const toolbar = document.getElementById("hero-camera");
const hint = document.querySelector(".interactive-hint");

const observer = new IntersectionObserver(async ([entry]) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  try {
    const [response, { createResidenceView }] = await Promise.all([
      fetch("/api/bootstrap"), import("./showcase-view.js"),
    ]);
    if (!response.ok) return;
    const house = await response.json();
    const view = createResidenceView(host, "hero", house);
    const actions = { in: () => view.zoom(.82), out: () => view.zoom(1.22), reset: () => view.reset() };
    for (const button of toolbar.querySelectorAll("button")) {
      button.addEventListener("click", actions[button.dataset.heroCamera]);
    }
    toolbar.hidden = hint.hidden = false;
    const canvas = host.querySelector("canvas");
    canvas.addEventListener("webglcontextlost", () => { toolbar.hidden = hint.hidden = true; });
    canvas.addEventListener("webglcontextrestored", () => { toolbar.hidden = hint.hidden = false; });
  } catch (error) {
    console.warn("The interactive Courtyard House preview is unavailable.", error);
  }
});
observer.observe(host);

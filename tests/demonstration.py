"""Render the five submission projects and verify their generated walkthroughs."""
import json
import logging
from pathlib import Path
import re
import sys
from urllib.request import Request, urlopen

from tests.browser import RESULTS, expect, go, server, sync_playwright
from design import make_plan, new_floor, sample, validate
from plot_config import area_m2, suggestions
from recommendations import recommend

OUTPUT = RESULTS / "submission"


def buildings():
    cases = [
        ("01", "3 Marla furnished house", "Residential", 1, 3, "marla", "Wide", "Open-plan modern"),
        ("02", "5 Marla double-storey house", "Residential", 2, 5, "marla", "Balanced", "Spacious family"),
        ("03", "Triple-storey courtyard house", "Residential", 3, 1, "kanal", "Standard", "Luxury"),
        ("05", "Three-storey office", "Office", 3, 1, "kanal", "Standard", "Office-focused"),
    ]
    projects = []
    for key, name, kind, count, area, unit, shape, profile in cases:
        seed = sample(kind, count)
        dims = next(item for item in suggestions(area_m2(area, unit)) if item["name"] == shape)
        seed["plot"].update(width=dims["width"], length=dims["length"], areaUnit=unit)
        idea = recommend(validate(seed), count, profile)
        if not idea["options"]:
            raise AssertionError((name, idea["unavailable"]))
        project = idea["options"][0]["project"]
        project["name"] = "Demo " + key + " · " + name
        project["showCars"] = key in ("03", "05")
        projects.append((key, project))
    basement = sample()
    basement.update(name="Demo 04 · Basement and tandem parking", exteriorStyle="Modern", interiorStyle="Contemporary",
                    parking=0, showCars=True, garden=True, basementAccess={
                        "enabled": True, "side": "South", "width": 3.35, "gradient": 18, "capacity": 2,
                    })
    basement["plot"].update(width=30, length=38)
    basement["floors"].insert(0, new_floor(-1, "Residential"))
    projects.append(("04", basement))
    return sorted(projects)


def request(base, path, method="GET", data=None):
    content = json.dumps(data, ensure_ascii=False).encode("utf-8") if data is not None else None
    req = Request(base + path, data=content, method=method, headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=40) as response:
        return json.load(response)


def verify_route(page, data):
    return page.evaluate("""async ({project, plan}) => {
      const {buildModel, disposeModel} = await import('/static/model.js');
      const {buildGuidedRoute} = await import('/static/guided-route.js');
      const {GuidedPlayer} = await import('/static/guided-player.js');
      const model = buildModel(project, plan);
      try {
        const full = buildGuidedRoute(plan, model.navigation, 'full');
        const finish = route => {
          const player = new GuidedPlayer();
          player.setSpeed('fast');
          player.start(route);
          const initial = { ...player.pose };
          for (let i = 0; i < 40000 && player.status === 'running'; i++) player.tick(.04);
          return player.status === 'finished' &&
            Math.hypot(player.pose.x - initial.x, player.pose.y - initial.y, player.pose.z - initial.z) < .001;
        };
        const routes = plan.floors.map((floor, i) => buildGuidedRoute(plan, model.navigation, String(i)));
        const material = { textures: 0, normals: 0, roughness: 0 };
        model.group.traverse(mesh => {
          if (!mesh.isMesh) return;
          if (mesh.material.map) material.textures++;
          if (mesh.material.normalMap) material.normals++;
          if (mesh.material.roughnessMap) material.roughness++;
        });
        return { rooms: full.accessibleRooms, expected: plan.floors.reduce((n, f) => n + f.rooms.length, 0),
          returned: finish(full), levels: routes.map((route,i) => ({
            visited: route.accessibleRooms, expected: plan.floors[i].rooms.length, returned: finish(route)
          })), material, blocked: full.inaccessible.filter(item => item.room), entrance: full.steps[0]?.location,
          rooftop: plan.roof.open ? finish(buildGuidedRoute(plan, model.navigation, String(plan.floors.length))) : null };
      } finally { disposeModel(model); }
    }""", data)


def rendered_frame(page):
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")


def furnished_view(page, key, project):
    project, plan = make_plan(project)
    room = page.evaluate("""async ({project, plan}) => {
      const {BuildingView} = await import('/static/model.js');
      const {buildGuidedRoute, makeNavigationFloor} = await import('/static/guided-route.js');
      const host = document.querySelector('#render-host');
      const view = window.captureView ??= new BuildingView(host, () => {}, () => {});
      view.setDesign(project, plan);
      view.setGraphicsQuality('high', true);
      view.setMode('tour');
      const ground = plan.groundIndex || 0;
      const route = buildGuidedRoute(plan, view.model.navigation, String(ground));
      const views = route.steps.filter(step => step.type === 'inspect' && step.room);
      const priorities = ['TV lounge', 'Living room', 'Bedroom', 'Office', 'Kitchen', 'Reception'];
      const shot = priorities.map(name => views.find(step => step.location === name)).find(Boolean) || views[0];
      if (!shot) throw new Error('No reachable room view');
      const room = plan.floors[ground].rooms.find(item => item.name === shot.location);
      const solids = view.model.storeys[ground].furnitureSolids.filter(item => item.component === room.uid + ':furniture');
      const center = solids.length ? { x: (Math.min(...solids.map(s => s.x0)) + Math.max(...solids.map(s => s.x1))) / 2,
        z: (Math.min(...solids.map(s => s.z0)) + Math.max(...solids.map(s => s.z1))) / 2 } : shot.target;
      const {grid} = makeNavigationFloor(plan, view.model.navigation, ground);
      const candidates = [.37, room.width / 2, room.width - .37].flatMap(x =>
        [.37, room.length / 2, room.length - .37].map(z => ({ x: room.x + x, z: room.z + z })));
      const distance = p => Math.hypot(p.x - center.x, p.z - center.z);
      const camera = candidates.filter(p => grid.clearSegment(p, shot.point)).sort((a,b) => distance(b) - distance(a))[0] || shot.point;
      const look = distance(camera) > .65 ? center : { x: camera.x + (room.side === 'East' ? 1 : -1), z: camera.z };
      view.camera.fov = 64;
      view.camera.updateProjectionMatrix();
      view.camera.position.set(camera.x, shot.point.y + 1.62, camera.z);
      view.camera.lookAt(look.x, shot.point.y + 1.34, look.z);
      view.fill.visible = true;
      view.fill.position.copy(view.camera.position);
      view.dirty = true;
      return shot.location;
    }""", {"project": project, "plan": plan})
    rendered_frame(page)
    page.locator("#render-host").screenshot(path=OUTPUT / f"{key}-walkthrough.png")
    print("CAPTURE", key, room, flush=True)


def capture(browser, base, key, project):
    clean, plan = make_plan(project)
    if any(sum(wall["style"] == "outside" for wall in floor["walls"]) != 4 for floor in plan["floors"]):
        raise AssertionError("A floor is missing an exterior elevation.")
    if key == "01" and not all(room["furniture"] for room in plan["floors"][0]["rooms"]):
        raise AssertionError("The 3 Marla design left an occupied room unfurnished.")
    request(base, "/api/projects", "POST", {"project": clean})
    page = browser.new_page(viewport={"width": 1350, "height": 920})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        go(page, base)
        page.locator("#projects-open").click()
        page.get_by_role("button", name=clean["name"]).click()
        expect(page.locator("#name")).to_have_value(clean["name"], timeout=35000)
        page.locator("#settings-open").click()
        page.locator("#graphics-quality").select_option("high")
        page.locator("#settings-dialog form button").click()
        viewport = page.locator("#viewport canvas")
        for direction in ("Front", "Back", "Left", "Right", "Perspective"):
            page.get_by_role("button", name=direction, exact=True).click()
            expect(page.locator("#scene-label")).to_have_text(direction)
            rendered_frame(page)
            viewport.screenshot(path=OUTPUT / f"{key}-{direction.lower()}.png")
        if key == "03":
            for lighting in ("evening", "night", "day"):
                page.locator("#settings-open").click()
                page.locator("#lighting-preview").select_option(lighting)
                page.locator("#settings-dialog form button").click()
                rendered_frame(page)
                if lighting != "day":
                    viewport.screenshot(path=OUTPUT / f"{key}-{lighting}.png")
        for index, floor in enumerate(plan["floors"]):
            page.locator("#view-floor").select_option(str(index))
            expect(page.locator("#plan-title")).to_have_text(floor["name"] + " plan")
            page.locator("#hide-partitions").check()
            page.get_by_role("button", name="Perspective", exact=True).click()
            rendered_frame(page)
            viewport.screenshot(path=OUTPUT / f"{key}-interior-{index}.png")
        check = verify_route(page, {"project": clean, "plan": plan})
        assert check["returned"] and check["rooms"] == check["expected"], check
        assert all(item["returned"] and item["expected"] == item["visited"] for item in check["levels"]), check
        assert check["entrance"] == "Main entrance" and check["rooftop"] is not False and not check["blocked"], check
        assert check["material"]["normals"] > 0 and check["material"]["roughness"] > 0 and not errors, (check, errors)
        return {"project": clean["name"], **check}
    finally:
        page.close()


if __name__ == "__main__":
    logging.getLogger("werkzeug").setLevel(logging.WARNING)
    OUTPUT.mkdir(exist_ok=True)
    fixtures = buildings()
    if "--only" in sys.argv:
        chosen = sys.argv[sys.argv.index("--only") + 1]
        fixtures = [item for item in fixtures if item[0] == chosen]
        if not fixtures:
            raise SystemExit("Choose demo 01, 02, 03, 04, or 05.")
    if "--save" in sys.argv:
        base = "http://127.0.0.1:5050"
        names = {item["name"] for item in request(base, "/api/projects")["projects"]}
        for _, project in fixtures:
            if project["name"] not in names:
                result = request(base, "/api/projects", "POST", {"project": project})
                print("Saved", result["id"], project["name"], flush=True)
    else:
        results = []
        with server() as base, sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="msedge", headless=True,
                args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            if "--verify-only" in sys.argv or "--interiors" in sys.argv:
                source = (Path(__file__).resolve().parents[1] / "templates" / "index.html").read_text(encoding="utf-8")
                import_map = re.search(r'<script type="importmap">.*?</script>', source, flags=re.S)[0]
                page = browser.new_page(viewport={"width": 940, "height": 550})
                host = ('<div id="render-host" style="position:fixed;inset:0;overflow:hidden"></div>'
                        '<div id="joystick" hidden><span></span></div>')
                page.route("**/verification", lambda route: route.fulfill(content_type="text/html", body=import_map + host))
                page.goto(base + "/verification")
            for key, fixture in fixtures:
                if "--interiors" in sys.argv:
                    furnished_view(page, key, fixture)
                    continue
                if "--verify-only" in sys.argv:
                    project, plan = make_plan(fixture)
                    check = verify_route(page, {"project": project, "plan": plan})
                    assert check["returned"] and check["rooms"] == check["expected"] and not check["blocked"], check
                    assert all(item["returned"] and item["visited"] == item["expected"] for item in check["levels"]), check
                    result = {"project": project["name"], **check}
                else:
                    result = capture(browser, base, key, fixture)
                print("PASS", result["project"], result["rooms"], "rooms", flush=True)
                results.append(result)
            browser.close()
        if "--interiors" in sys.argv:
            raise SystemExit(0)
        report = OUTPUT / "verification.json"
        previous = json.loads(report.read_text(encoding="utf-8")) if report.exists() else []
        records = {result["project"]: result for result in previous + results}
        report.write_text(json.dumps(list(records.values()), ensure_ascii=False, indent=2), encoding="utf-8")

"""Run browser integration checks with local software WebGL and an isolated SQLite database."""
from base64 import b64decode
from contextlib import contextmanager
import json
import re
import logging
import os
from pathlib import Path
import struct
import sys
from threading import Thread
import time

from playwright.sync_api import expect, sync_playwright
from werkzeug.serving import make_server

from app import app

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / "test-results"
RESULTS.mkdir(exist_ok=True)
RUNTIME_TEMP = ROOT / ".runtime" / "temp"
RUNTIME_TEMP.mkdir(parents=True, exist_ok=True)
os.environ["TEMP"] = os.environ["TMP"] = str(RUNTIME_TEMP)
os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(ROOT / ".runtime" / "browsers")

@contextmanager
def server():
    app.config["DATABASE"] = RESULTS / f"browser-{time.time_ns()}.sqlite3"
    server = make_server("127.0.0.1", 0, app, threaded=True)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        thread.join()

def go(page, base):
    console_errors = []
    page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
    page.goto(base.rstrip("/") + "/studio")
    try:
        expect(page.locator("#name")).to_have_value("Courtyard House", timeout=15000)
    except AssertionError as error:
        raise AssertionError("Studio bootstrap errors: " + " | ".join(console_errors)) from error
    expect(page.locator("#viewport canvas")).to_be_visible(timeout=18000)
    try:
        expect(page.locator("#viewport-message")).to_be_hidden()
    except AssertionError as error:
        raise AssertionError("Viewport errors: " + " | ".join(console_errors)) from error


def studio_tool(page, name="Design"):
    if not page.locator("#editor-design").is_visible():
        page.get_by_role("button", name="Design Studio", exact=True).click()
    if name == "Components" and not page.locator("#model-details").evaluate("(panel) => panel.open"):
        page.locator("#model-details > summary").click()


def master_workflow(browser, base):
    context = browser.new_context(viewport={"width": 1380, "height": 960}, accept_downloads=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    go(page, base)
    page.locator("#new-open").click()
    page.locator("#new-name").fill("Master acceptance")
    page.locator("#new-count").fill("1")
    page.locator("#new-form button[type=submit]").click()
    expect(page.locator("#new-dialog")).to_be_hidden()
    page.get_by_role("button", name="AI Assistant", exact=True).click()
    page.locator("#chat-input").fill("Make me a three-storey house; ground floor par kitchen aur TV lounge bana do; first floor par three bedrooms chahiye")
    page.locator("#send-chat").click()
    expect(page.locator("#messages")).to_contain_text("3 storeys")
    expect(page.locator("#view-floor option")).to_have_count(4)
    page.locator("#settings-open").click()
    page.locator("#graphics-quality").select_option("low")
    expect(page.locator("#shadows")).to_be_disabled()
    page.locator("#lighting-preview").select_option("night")
    page.locator("#settings-dialog form button").click()
    page.locator("#zoom-in").click()
    page.locator("#zoom-out").click()
    page.locator("#hide-partitions").check()
    page.locator("#explode").check()
    page.locator("#reassemble").click()
    expect(page.locator("#explode")).not_to_be_checked()
    expect(page.locator("#hide-partitions")).not_to_be_checked()
    page.locator("#chat-input").fill("Full house ka walkthrough show karo")
    page.locator("#send-chat").click()
    expect(page.locator("#tour-status")).to_have_text("Tour in progress.")
    page.locator("#tour-exterior").click()
    page.locator("#save").click()
    expect(page.locator("#notice")).to_contain_text("Project saved locally")
    page.locator("#projects-open").click()
    row = page.locator(".saved-project-row").filter(has_text="Master acceptance")
    row.get_by_role("button", name="Rename", exact=True).click()
    page.locator("#project-action-name").fill("Master verified")
    page.locator("#project-action-submit").click()
    expect(page.locator("#name")).to_have_value("Master verified")
    row = page.locator(".saved-project-row").filter(has_text="Master verified")
    row.get_by_role("button", name="Duplicate", exact=True).click()
    page.locator("#project-action-name").fill("Disposable duplicate")
    page.locator("#project-action-submit").click()
    duplicate = page.locator(".saved-project-row").filter(has_text="Disposable duplicate")
    expect(duplicate).to_be_visible()
    page.once("dialog", lambda dialog: dialog.accept())
    duplicate.get_by_role("button", name="Delete", exact=True).click()
    expect(duplicate).to_have_count(0)
    page.locator("#projects-dialog form button").click()

    page.locator("#export-open").click()
    with page.expect_download(timeout=30000) as pdf:
        page.locator("#export-pdf").click()
    pdf.value.save_as(RESULTS / "verified-floor-plans.pdf")
    binary = (RESULTS / "verified-floor-plans.pdf").read_bytes()
    assert binary.startswith(b"%PDF-1.4") and b"/Count 4" in binary and binary.rstrip().endswith(b"%%EOF")
    offset = int(binary.rsplit(b"startxref\n", 1)[1].splitlines()[0])
    assert binary[offset:].startswith(b"xref\n")
    with page.expect_download(timeout=30000) as gltf:
        page.locator("#export-gltf").click()
    gltf.value.save_as(RESULTS / "verified-model.gltf")
    model = json.loads((RESULTS / "verified-model.gltf").read_bytes())
    assert model["asset"]["version"] == "2.0" and model["meshes"] and model["buffers"][0]["uri"].startswith("data:")
    with page.expect_download() as exported:
        page.locator("#export-json").click()
    exported.value.save_as(RESULTS / "verified-requirements.json")
    brief = json.loads((RESULTS / "verified-requirements.json").read_bytes())
    assert len(brief["project"]["floors"]) == 3 and brief["project"]["name"] == "Master verified"
    with page.expect_download() as report:
        page.locator("#export-dimensions").click()
    report.value.save_as(RESULTS / "verified-dimensions.txt")
    assert "SECOND FLOOR" in (RESULTS / "verified-dimensions.txt").read_text(encoding="utf-8")
    assert not errors, errors
    print("PASS: new project, bilingual multi-step brief and guided command, graphics controls, library lifecycle, PDF/glTF/JSON/report")
    context.close()

def master_geometry(browser, base):
    page = browser.new_page()
    go(page, base)
    checks = page.evaluate("""async () => {
      const { buildModel } = await import('/static/model.js');
      const { buildGuidedRoute } = await import('/static/guided-route.js');
      const original = (await (await fetch('/api/bootstrap')).json()).project;
      const checks = [];
      for (const style of ['L-shaped', 'Spiral']) {
        const project = structuredClone(original);
        project.rooftop = 'Closed';
        project.floors[1].footprintWidth = 15;
        project.floors[1].footprintLength = 21;
        project.floors[2].footprintLength = 19;
        const room = project.floors[0].rooms[0];
        room.items = [{uid:'deedfa000001',asset:'Chair'}];
        project.customizations = { stairs: {style}, roof: {profile:style === 'Spiral' ? 'Curved' : 'Gabled'},
          gate: {style:'Glass and metal', panelShare:57},
          'deedfa000001:furnishing': {offsetX:1,rotation:25}, 'main-door': {shape:'Arched',panels:'Double'} };
        const response = await fetch('/api/generate', {method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({project})});
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        const { plan } = data, scene = buildModel(data.project, plan);
        let glass = false;
        scene.group.getObjectByName('Main gate').traverse(object => {
          if (object.isMesh && object.material.transparent) glass = true;
        });
        const route = buildGuidedRoute(plan, scene.navigation, 'full');
        const flights = route.steps.filter(step => step.type === 'stairs');
        if (flights.length !== 4 ||
            !flights.every(flight => Math.abs(flight.points.at(-1).y - flight.points[0].y) >= 2.5) ||
            !scene.terrace.children.some(object => /(?:Curved|Gabled) roof/.test(object.name)) ||
            !scene.storeys[0].furnitureSolids.some(piece => piece.component === 'deedfa000001:furnishing') ||
            scene.actors.filter(actor => actor.id === 'main-door').length !== 2 || !glass) {
          throw Error('Generated geometry is missing: ' + style + ' with ' + flights.length + ' stair links');
        }
        checks.push(style);
      }
      return checks;
    }""")
    assert checks == ["L-shaped", "Spiral"]
    print("PASS: real L-shaped and spiral stair geometry and route links, closed roof profiles, arched double doors and individual furniture")
    page.close()

def desktop(browser, base):
    context = browser.new_context(viewport={"width": 1380, "height": 960}, accept_downloads=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(error))
    page.goto(base + "/home")
    expect(page.get_by_role("heading", name="Design Your Space. Experience It in 3D.")).to_be_visible()
    go(page, base)
    canvas = page.locator("#viewport canvas")
    before = canvas.screenshot()
    r = canvas.bounding_box()
    page.mouse.move(r["x"] + r["width"] * .53, r["y"] + r["height"] * .5)
    page.mouse.down()
    page.mouse.move(r["x"] + r["width"] * .76, r["y"] + r["height"] * .57, steps=12)
    page.mouse.up()
    page.wait_for_timeout(300)
    assert before != canvas.screenshot(), "Orbit drag did not change the rendered model."
    for _ in range(2):
        begin = r["x"] + r["width"] * .23
        page.mouse.move(begin, r["y"] + r["height"] * .52)
        page.mouse.down()
        page.mouse.move(begin + r["height"] * .56, r["y"] + r["height"] * .52, steps=7)
        page.mouse.up()
    for camera in ("Front", "Back", "Left", "Right", "Top", "Perspective"):
        control = page.get_by_role("button", name=camera, exact=True)
        control.click()
        expect(control).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#scene-label")).to_have_text(camera)
    page.mouse.move(r["x"] + r["width"] * .53, r["y"] + r["height"] * .5)
    before = canvas.screenshot()
    page.mouse.wheel(0, -280)
    page.wait_for_timeout(350)
    assert before != canvas.screenshot(), "Wheel zoom did not change the rendered camera."
    page.locator("#reset-camera").click()
    before = canvas.screenshot()
    page.mouse.move(r["x"] + r["width"] * .51, r["y"] + r["height"] * .5)
    page.mouse.down(button="right")
    page.mouse.move(r["x"] + r["width"] * .60, r["y"] + r["height"] * .49, steps=8)
    page.mouse.up(button="right")
    page.wait_for_timeout(450)
    assert before != canvas.screenshot(), "Mouse panning did not change the rendered camera."
    page.locator("#reset-camera").click()
    expect(page.locator("#scene-label")).to_have_text("Perspective")
    before = canvas.screenshot()
    page.locator("#auto-rotate").click()
    expect(page.locator("#pause-rotation")).to_be_enabled()
    page.wait_for_timeout(1200)
    assert before != canvas.screenshot(), "Auto Rotate did not move the camera."
    page.locator("#pause-rotation").click()
    expect(page.locator("#pause-rotation")).to_be_disabled()
    paused = canvas.screenshot()
    page.wait_for_timeout(500)
    assert paused == canvas.screenshot(), "The camera moved after Pause Rotation."
    page.locator("#reset-camera").click()
    page.locator("#explode").check()
    exploded = canvas.screenshot()
    page.locator("#explode").uncheck()
    page.wait_for_timeout(300)
    assert exploded != canvas.screenshot()
    page.locator("#hide-roof").check()
    page.locator("#cutaway").check()
    page.locator("#view-floor").select_option("1")
    expect(page.locator("#plan-title")).to_have_text("First floor plan")
    page.locator(".room-shape").first.click()
    expect(page.locator("#room-info")).to_contain_text("clear height")
    page.locator("#view-floor").select_option("3")
    expect(page.locator("#plan-title")).to_have_text("Rooftop plan")

    page.get_by_role("button", name="Exterior", exact=True).click()
    page.get_by_role("button", name="Back", exact=True).click()
    page.locator("[data-view=tour]").click()
    page.locator("#tour-manual").click()
    expect(page.locator("#walk-hud")).to_be_visible()
    expect(page.locator("#orbit-controls")).to_be_hidden()
    page.keyboard.down("w")
    page.wait_for_timeout(950)
    page.keyboard.up("w")
    expect(page.locator("#walk-level")).to_have_text("Ground floor")
    page.locator("#return-outside").click()
    expect(page.locator("#walk-hud")).to_be_hidden()
    expect(page.locator("#scene-label")).to_have_text("Back")

    page.get_by_role("button", name="Plot Configuration").click()
    page.locator("#plot-width").fill("24")
    expect(page.locator("#plot-area")).to_contain_text("624")
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#confirm-dimensions").click()
    expect(page.locator(".recommend-card").first).to_be_visible(timeout=20000)
    studio_tool(page)
    page.locator("#generate").click()
    expect(page.locator("#notice")).to_contain_text("Updated the 2D plans")

    page.get_by_role("button", name="AI Assistant").click()
    page.locator("#chat-input").fill("Main gate mashriq mein rakho; add another floor")
    page.locator("#send-chat").click()
    expect(page.locator("#messages")).to_contain_text("4 storeys", timeout=12000)
    expect(page.locator("#view-floor option")).to_have_count(5)
    page.locator("#name").fill("Browser Test Project")
    page.locator("#save").click()
    expect(page.locator("#notice")).to_contain_text("Project saved locally")
    page.locator("#projects-open").click()
    page.get_by_role("button", name="Browser Test Project").click()
    expect(page.locator("#projects-dialog")).to_be_hidden()
    expect(page.locator("#messages")).to_contain_text("Main gate mashriq")

    with page.expect_download() as png:
        page.locator("#export-plan").click()
    png.value.save_as(RESULTS / "verified-plan.png")
    assert (RESULTS / "verified-plan.png").read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
    with page.expect_download(timeout=25000) as glb:
        page.locator("#export-model").click()
    glb.value.save_as(RESULTS / "verified-model.glb")
    binary = (RESULTS / "verified-model.glb").read_bytes()
    magic, version, length, chunk_length, chunk_type = struct.unpack_from("<4sIIII", binary)
    assert magic == b"glTF" and version == 2 and length == len(binary) and chunk_type == 0x4E4F534A
    model = json.loads(binary[20:20 + chunk_length])
    assert len(model["meshes"]) > 20
    assert any(n.get("name") == "Rooftop" for n in model["nodes"])
    page.screenshot(path=RESULTS / "desktop.png", full_page=True)
    assert not errors, errors
    print("PASS: desktop orbit, presets, wheel zoom, right-drag pan, auto rotate, pause, reset, and mode switching")
    print("PASS: desktop floor, roof, explode, chat, plot configuration, save/load, PNG, GLB")
    context.close()

def orbit_limits(browser, base):
    page = browser.new_page()
    go(page, base)
    checked = page.evaluate("""async () => {
      const T = await import('/static/vendor/three/build/three.module.js');
      const { frameOrbit } = await import('/static/orbit-frame.js');
      let checked = 0;
      for (const dimensions of [[22, 12, 26], [150, 60, 90]]) {
        const bounds = new T.Box3(new T.Vector3(0, -.3, 0), new T.Vector3(...dimensions));
        for (const aspect of [1.9, .71]) {
          const camera = new T.PerspectiveCamera(49, aspect, .06, 4000);
          for (const polar of [.0011, .64, 1.19, Math.PI / 2]) {
            for (let i = 0; i < 36; i++) {
              const azimuth = i * Math.PI / 18;
              for (const offset of [[0, 0, 0], [95, -68, 182]]) {
                const target = bounds.getCenter(new T.Vector3()).add(new T.Vector3(...offset));
                camera.position.setFromSphericalCoords(.2, polar, azimuth).add(target);
                frameOrbit(bounds, camera, target);
                camera.updateMatrixWorld();
                if (bounds.containsPoint(camera.position) || camera.position.y < .14) {
                  throw Error('Camera entered the model envelope or went below the plot.');
                }
                for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) {
                  for (const z of [bounds.min.z, bounds.max.z]) {
                    const corner = new T.Vector3(x, y, z).project(camera);
                    if (Math.abs(corner.x) > .901 || Math.abs(corner.y) > .901 || Math.abs(corner.z) > 1) {
                      throw Error('Model corner left the viewport at azimuth ' + azimuth + ', aspect ' + aspect);
                    }
                  }
                }
                checked++;
              }
            }
          }
        }
      }
      return checked;
    }""")
    assert checked == 1152
    print(f"PASS: exterior framing and clearance at {checked} portrait and landscape camera poses")
    page.close()

def design_edits(browser, base, phone):
    page = browser.new_page(viewport={"width": 1450, "height": 960}, accept_downloads=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    go(page, base)
    fixture = page.evaluate("""async () => {
      const { buildModel, disposeModel } = await import('/static/model.js');
      const { verifyWalkableModel } = await import('/static/model-preview.js');
      const bootstrap = await (await fetch('/api/bootstrap')).json();
      const request = async (path, data) => {
        const response = await fetch(path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
        const reply = await response.json();
        if (!response.ok) throw Error(reply.error);
        return reply;
      };
      const check = (ok,message) => { if (!ok) throw Error(message); };
      const p = structuredClone(bootstrap.project);
      const { options } = await request('/api/plot/suggestions', {areaValue:3, areaUnit:'marla'});
      const plot = options.find(shape => shape.name === 'Standard');
      Object.assign(p.plot, {width:plot.width,length:plot.length,areaUnit:'marla'});
      Object.assign(p,{parking:0,garden:false,rooftop:'Closed',corridor:1.25});
      p.floors = p.floors.slice(0,2);
      Object.assign(p.floors[0],{height:2.80,rooms:[{...bootstrap.templates.Bedroom,width:1.96,length:3.048,height:2.48,
        furniture:true,items:[{asset:'Chair'}]}]});
      Object.assign(p.floors[1],{height:2.80,balcony:false,rooms:[{...bootstrap.templates.Bathroom,width:1.53,length:1.66,height:2.48}]});
      const baseline = await request('/api/generate',{project:p});
      const uid = baseline.project.floors[0].rooms[0].uid;
      check(!baseline.plan.components[uid+':furniture'] && !baseline.project.floors[0].rooms[0].items.length,
            'Bedroom furniture survived validation');
      const changed = await request('/api/chat',{message:'Increase the ground floor bedroom length by 2 feet',project:baseline.project});
      check(changed.changed && changed.plan.floors[0].rooms[0].length === 3.6576, JSON.stringify(changed.changes || changed.reply));
      check(JSON.stringify(changed.project.plot) === JSON.stringify(baseline.project.plot), 'Plot dimensions changed');
      const model = buildModel(changed.project,changed.plan);
      const room = changed.plan.floors[0].rooms[0];
      const expected = room.z + room.length;
      check(model.navigation.levels[0].some(solid => Math.abs((solid.z0+solid.z1)/2-expected) < .008 &&
            solid.x0 <= room.x+.01 && solid.x1 >= room.x+room.width-.01), 'Three.js room end wall did not move');
      disposeModel(model);
      verifyWalkableModel(changed.project,changed.plan);
      const rejected = await request('/api/chat',{message:'Set ground floor bedroom length to 70 feet',project:changed.project});
      check(!rejected.changed && !rejected.project, 'Infeasible enlargement changed the project');

      const other = await request('/api/generate',{project:structuredClone(bootstrap.project)});
      const source = other.project.floors[0].rooms[0].uid;
      const moves = [];
      for (const placement of ['North Left','North Right']) {
        const result = await request('/api/room-placement',{project:other.project,room:source,placement});
        check(result.changed, placement + ': ' + result.reply);
        const floor = result.plan.floors[0], fp = floor.footprint;
        const r = floor.rooms.find(item => item.uid === source);
        const x = (r.x+r.width/2-fp.x)/fp.width, z = (r.z+r.length/2-fp.z)/fp.length;
        check(z <= .431 && (placement.endsWith('Left') ? x <= .334 : x >= .666), 'Room left its requested placement zone');
        for (const a of floor.rooms) for (const b of floor.rooms) {
          if (a.uid >= b.uid) continue;
          check(Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x) <= 1e-5 ||
                Math.min(a.z+a.length,b.z+b.length)-Math.max(a.z,b.z) <= 1e-5, 'Rooms overlap');
        }
        verifyWalkableModel(result.project,result.plan);
        moves.push(result);
      }
      const duplicate = structuredClone(other.project);
      duplicate.floors[0].rooms.push({...bootstrap.templates['Living room'],name:'Family living room'});
      const clarification = await request('/api/chat',{message:'Increase the ground floor living room length',project:duplicate});
      check(!clarification.changed && clarification.reply.includes('Which living room'), clarification.reply);
      return { data:{...bootstrap,...baseline}, uid };
    }""")
    page.route("**/api/bootstrap", lambda route: route.fulfill(json=fixture["data"]))
    go(page, base)
    page.locator("[data-editor=chat]").click()

    def ask(message):
        page.locator("#chat-input").fill(message)
        page.locator("#send-chat").click()
        expect(page.locator("#assistant-working")).to_be_hidden(timeout=40000)

    ask("Ground floor ke bedroom ki length 12 feet kar do")
    expect(page.locator("#assistant-result")).to_contain_text("12.00 ft")
    expect(page.locator("#assistant-result")).to_contain_text("Validated")
    page.screenshot(path=RESULTS / "assistant-validated-3-marla.png")
    page.locator("[data-editor=studio]").click()
    page.locator(f"[data-room-editor='{fixture['uid']}'] > summary").click()
    expect(page.locator(f"[data-room-editor='{fixture['uid']}'] [data-field=length]")).to_have_value("3.6576")
    page.locator("#model-details > summary").click()
    page.locator(".measured-rooms > summary").click()
    expect(page.locator("#details-rooms")).to_contain_text("3.6576")
    assert set(page.locator("#component-selection optgroup").evaluate_all("(groups) => groups.map(g=>g.label)")) == {
        "Doors", "Exterior Walls", "Main Gate", "Windows"
    }
    expect(page.locator("#plan-frame [data-room-id]")).to_have_attribute("data-length","3.6576")
    before = page.locator("#plan-frame svg").get_attribute("viewBox")
    page.locator("#plan-zoom-in").click()
    assert page.locator("#plan-frame svg").get_attribute("viewBox") != before
    page.locator("#plan-fullscreen").click()
    expect(page.locator("#floor-plan-panel")).to_have_class(re.compile("plan-expanded"))
    page.locator("#plan-reset").click()
    page.locator("#floor-plan-panel").screenshot(path=RESULTS / "measured-plan-3-marla.png")
    page.locator("#plan-fullscreen").click()
    with page.expect_download(timeout=35000) as png:
        page.locator("#export-plan").click()
    image = png.value.path().read_bytes()
    assert image.startswith(b"\x89PNG") and max(struct.unpack_from(">II", image, 16)) == 2800
    page.locator("#export-open").click()
    with page.expect_download(timeout=45000) as pdf:
        page.locator("#export-pdf").click()
    assert pdf.value.path().read_bytes().startswith(b"%PDF")
    page.get_by_role("button", name="Close export options").click()
    with page.expect_download(timeout=45000) as model:
        page.locator("#export-model").click()
    binary = model.value.path().read_bytes()
    size = struct.unpack_from("<I", binary, 12)[0]
    gltf = json.loads(binary[20:20 + size])
    assert any(room["uid"] == fixture["uid"] and room["length"] == 3.6576
               for node in gltf["nodes"] for room in node.get("extras", {}).get("rooms", []))
    page.locator("#save").click()
    expect(page.locator("#notice")).to_contain_text("Project saved locally", timeout=25000)
    page.locator("[data-editor=chat]").click()
    ask("Set ground floor bedroom length to 70 feet")
    expect(page.locator("#messages")).to_contain_text("cannot fit")
    expect(page.locator("#plan-frame [data-room-id]")).to_have_attribute("data-length","3.6576")
    page.locator("#assistant-undo").click()
    expect(page.locator("#messages")).to_contain_text("Undid the last AI design change", timeout=25000)
    expect(page.locator("#plan-frame [data-room-id]")).to_have_attribute("data-length","3.048")
    page.locator("#projects-open").click()
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="Courtyard House").click()
    expect(page.locator("#projects-dialog")).to_be_hidden(timeout=25000)
    expect(page.locator("#plan-frame [data-room-id]")).to_have_attribute("data-length","3.6576")
    page.locator("[data-editor=studio]").click()
    page.locator(f"[data-room-editor='{fixture['uid']}'] > summary").click()
    page.locator(".placement-editor > summary").click()
    expect(page.locator(".placement-board button")).to_have_count(12)
    page.get_by_role("button", name="North Right", exact=True).click()
    expect(page.locator(".placement-editor")).to_contain_text("Requested position: North Right")
    page.locator("[data-view=tour]").click()
    page.locator("#tour-start").click()
    expect(page.locator("#tour-status")).to_have_text("Tour in progress.", timeout=25000)
    assert not errors, errors
    page.close()

    page = browser.new_page(**phone)
    go(page, base)
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    expect(page.locator("[data-view=walk]")).to_have_count(0)
    page.locator("[data-view=tour]").tap()
    page.locator("#tour-manual").tap()
    expect(page.locator("#walk-controls")).to_be_visible()
    page.locator("#return-outside").tap()
    expect(page.locator("#walk-controls")).to_be_hidden()
    page.locator("#plan-fullscreen").tap()
    page.locator("#floor-plan-panel").screenshot(path=RESULTS / "measured-plan-mobile.png", scale="css")
    page.close()
    print("PASS: bilingual 3 Marla resize, dimensions, actual wall geometry, 12-zone placement, guarded invalid edits, regenerated routes, undo, GLB and mobile controls")


def compact_homes(browser, base):
    page = browser.new_page(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    go(page, base)
    fixture = page.evaluate("""async () => {
      const { verifyWalkableModel } = await import('/static/model-preview.js');
      const bootstrap = await (await fetch('/api/bootstrap')).json();
      const request = async (path, body, status = 200) => {
        const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body) });
        const data = await response.json();
        if (response.status !== status) throw Error(response.status + ' ' + JSON.stringify(data).slice(0, 420));
        return data;
      };
      const assert = (valid, message) => { if (!valid) throw Error(message); };
      let example;
      for (const [count, shape, marla] of [[3, 'Narrow', 272.25], [3, 'Standard', 272.25],
                                          [3, 'Square', 272.25], [3, 'Standard', 225],
                                          [4, 'Standard', 272.25], [5, 'Standard', 272.25], [10, 'Standard', 272.25]]) {
        const project = structuredClone(bootstrap.project);
        const sizes = await request('/api/plot/suggestions', { areaValue:count, areaUnit:'marla', marlaSqft:marla });
        const selected = sizes.options.find(option => option.name === shape);
        const setbacks = marla === 225 ? {North:.35, South:.35, West:.35, East:.35} : project.plot.setbacks;
        const { plot } = await request('/api/plot/confirm', { plot:{...project.plot, ...selected, setbacks, marlaSqft:marla, areaUnit:'marla'} });
        project.plot = plot;
        project.floors = project.floors.slice(0, 2);
        const suggestions = await request('/api/recommend', { project, floors:2, limit:5 });
        let verified = 0;
        const failures = [];
        for (const option of suggestions.options) {
          const fitted = await request('/api/generate', { project:option.project });
          assert(JSON.stringify(fitted.project.plot) === JSON.stringify(plot), 'The confirmed plot changed.');
          assert(fitted.plan.floors.length === 2 && !fitted.plan.floors[0].belowGrade, 'Unexpected storey count.');
          assert(fitted.plan.areas.actual <= fitted.plan.areas.permitted + 1e-6, 'The footprint exceeds its budget.');
          const rooms = fitted.plan.floors.flatMap(floor => floor.rooms);
          assert(rooms.some(room => room.kind === 'Bedroom') && rooms.some(room => room.kind === 'Bathroom'), 'Missing essential spaces.');
          assert(rooms.some(room => room.kind === 'Kitchen' || room.openUse.startsWith('Kitchen')), 'Kitchen was dropped.');
          assert(rooms.some(room => ['Living room','TV lounge'].includes(room.kind)), 'Living area was dropped.');
          try { verifyWalkableModel(fitted.project, fitted.plan); }
          catch (error) { failures.push(option.name + ': ' + error.message); continue; }
          verified++;
          if (count === 3 && shape === 'Square' && !example) example = { ...bootstrap, ...fitted };
          if (verified === 3) break;
        }
        assert(verified >= 2, count + ' Marla ' + shape + ' at ' + marla + ' ft2 per Marla only has ' + verified + ' accessible designs: ' + failures.join(' / '));
      }

      const brief = structuredClone(bootstrap.project);
      Object.assign(brief, { parking:0, rooftop:'Closed', garden:false, corridor:1.45 });
      Object.assign(brief.plot, { width:12, length:8.85 });
      brief.floors = brief.floors.slice(0,1);
      brief.floors[0].rooms = Array.from({length:3}, (_, index) => ({
        ...bootstrap.templates.Storage, name:'Store ' + (index + 1), placement:'East', width:2.02,
        length:2.15, furniture:false,
      }));
      const cross = await request('/api/generate', { project:brief });
      assert(cross.plan.floors[0].layoutMode === 'L-shaped hallway', 'Cross-hall alternative was not selected.');
      verifyWalkableModel(cross.project, cross.plan);

      const impossible = structuredClone(example.project);
      impossible.floors[0].rooms[0].width = 17;
      await request('/api/generate', {project:impossible}, 422);
      return example;
    }""")
    page.route("**/api/bootstrap", lambda route: route.fulfill(json=fixture))
    go(page, base)
    studio_tool(page)
    page.locator("#generate").click()
    expect(page.locator("#notice")).to_contain_text("Updated the 2D plans", timeout=20000)
    page.locator("#view-floor").select_option("0")
    expect(page.locator("#view-title")).to_have_text("Storey inspection")
    page.locator("#hide-partitions").check()
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    page.screenshot(path=RESULTS / "compact-3-marla-ground-floor.png")
    room = page.locator("#floor-editor [data-field=width]").first
    room.locator("xpath=ancestor::details[1]/summary").click()
    room.fill("17")
    page.locator("#generate").click()
    expect(page.locator("#layout-alternatives")).to_be_visible(timeout=25000)
    expect(room).to_have_value("17")
    page.locator("#layout-alternatives").click()
    expect(page.locator(".recommend-card")).to_have_count(3, timeout=50000)
    expect(page.locator("#recommend-results")).to_contain_text("keep the confirmed plot and storey count")
    page.locator(".recommend-card").first.get_by_role("button", name="Select Model").click()
    expect(page.locator("#notice")).to_contain_text("Recommendation applied", timeout=25000)
    page.locator("#save").click()
    expect(page.locator("#notice")).to_contain_text("Project saved locally", timeout=25000)
    page.locator("#projects-open").click()
    page.get_by_role("button", name="Courtyard House").click()
    expect(page.locator("#projects-dialog")).to_be_hidden(timeout=25000)
    with page.expect_download(timeout=30000) as image:
        page.locator("#export-plan").click()
    assert image.value.path().read_bytes().startswith(b"\x89PNG")
    with page.expect_download(timeout=30000) as model:
        page.locator("#export-model").click()
    assert model.value.path().read_bytes().startswith(b"glTF")
    print("PASS: accessible same-plot duplex proposals, L-shaped hallway, locked room dimensions, regeneration, replacement approval, save/load, PNG and GLB")
    page.close()


def adaptive_stairs(browser, base):
    page = browser.new_page(viewport={"width": 1250, "height": 820})
    go(page, base)
    demo = page.evaluate("""async () => {
      const { BuildingView, buildModel } = await import('/static/model.js');
      const { buildGuidedRoute, stairPoints } = await import('/static/guided-route.js');
      const { GuidedPlayer } = await import('/static/guided-player.js');
      const { Raycaster, Vector3 } = await import('three');
      const catalog = await (await fetch('/api/bootstrap')).json();
      const request = async (path, body) => {
        const response = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
        const data = await response.json();
        if (!response.ok) throw Error(path + ': ' + data.error);
        return data;
      };
      const assert = (ok, detail) => { if (!ok) throw Error(detail); };
      let demo;
      for (const [count, unit, shape, requested, style] of [
        [3, 'marla', 'Square', 'Straight', 'U-shaped'],
        [3, 'marla', 'Narrow', 'Straight', 'Straight'],
        [4, 'marla', 'Standard', 'U-shaped', 'U-shaped'],
        [5, 'marla', 'Standard', 'U-shaped', 'U-shaped'],
        [10, 'marla', 'Standard', 'L-shaped', 'L-shaped'],
        [1, 'kanal', 'Standard', 'Straight', 'Straight'],
      ]) {
        const project = structuredClone(catalog.project);
        const dimensions = await request('/api/plot/suggestions', {areaValue:count, areaUnit:unit});
        const plot = dimensions.options.find(option => option.name === shape);
        Object.assign(project.plot, {width:plot.width, length:plot.length});
        Object.assign(project, {parking:0, garden:false, rooftop:'Closed', corridor:1.55,
          customizations:{stairs:{style:requested, width:1.42, riser:.195, going:.24}}});
        project.floors = project.floors.slice(0, 2);
        for (const floor of project.floors) {
          floor.balcony = false;
          floor.rooms = [{...floor.rooms[0], width:1.8, length:2.1, furniture:false}];
        }
        const data = await request('/api/generate', {project});
        const { plan } = data, { stairs } = plan;
        const label = count + ' ' + unit + ' ' + shape;
        assert(stairs.style === style && stairs.lane === 1.42, label + ': changed the required stair width or unexpected style');
        if (count === 3) assert(stairs.reversed && stairs.corridorShift, label + ': expected a reflected and shifted core');
        const scene = buildModel(data.project, plan);
        scene.group.updateMatrixWorld(true);
        const upper = scene.storeys[1].root;
        const down = new Vector3(0, -1, 0);
        const ray = (x, z) => new Raycaster(new Vector3(x, plan.floors[1].y + .04, z), down, 0, .22)
          .intersectObject(upper, true);
        assert(ray(stairs.x + stairs.width / 2, stairs.z + stairs.length / 2).length === 0,
          label + ': the upper slab covers the stair shaft');
        const corridor = plan.floors[1].corridor;
        assert(ray(corridor.x + corridor.width / 2, stairs.z + stairs.length / 2).length > 0,
          label + ': the opening removed the corridor slab');

        const route = buildGuidedRoute(plan, scene.navigation, 'full');
        assert(route.steps.filter(step => step.type === 'stairs').length === 2 &&
          route.accessibleRooms === 2, label + ': guided tour could not reach every floor or room ' + JSON.stringify(route.inaccessible));
        const guide = new GuidedPlayer();
        guide.setSpeed('fast');
        guide.start(route);
        for (let i = 0; i < 30000 && guide.status === 'running'; i++) guide.tick(.04);
        assert(guide.status === 'finished' && Math.hypot(guide.pose.x - route.origin.x, guide.pose.z - route.origin.z) < 1e-5,
          label + ': tour failed to return to its origin');

        for (const [from, to] of [[0, 1], [1, 0]]) {
          const path = stairPoints(plan, from, to);
          const [landing, edge] = path;
          const dx = edge.x - landing.x, dz = edge.z - landing.z;
          const length = Math.hypot(dx, dz);
          const manual = Object.create(BuildingView.prototype);
          Object.assign(manual, { plan, model:scene, level:from, flight:null, keys:new Set(), joy:[0,0], pitch:0,
            camera:{position:{set(){}}, rotation:{set(){}}}, fill:{position:{copy(){}}}, onLevel(){} });
          if (stairs.path) {
            manual.position = {x:edge.x-dx/length*.06, z:edge.z-dz/length*.06};
            manual.move(edge.x+dx/length*.04, edge.z+dz/length*.04);
            for (let i=0; i<1200 && manual.manualStair; i++) manual.tick(.04);
          } else {
            manual.position = {x:landing.x, z:landing.z};
            for (let i=0; i<200 && manual.level===from; i++) manual.move(landing.x, manual.position.z + Math.sign(dz)*.045);
          }
          assert(manual.level === to, label + ': manual stair failed ' + from + ' to ' + to);
        }
        if (shape === 'Square') demo = {...catalog, ...data};
      }
      return demo;
    }""")
    page.route("**/api/bootstrap", lambda route: route.fulfill(json=demo))
    go(page, base)
    studio_tool(page)
    expect(page.locator("#stair-layout-summary")).to_contain_text("Generated stair: U-shaped")
    expect(page.locator("#stair-layout-summary")).to_contain_text("1.42 m clear flight width")
    page.locator("#view-floor").select_option("1")
    expect(page.locator("#view-title")).to_have_text("Storey inspection")
    page.locator("#view-floor").select_option("0")
    page.locator("#hide-partitions").check()
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    page.screenshot(path=RESULTS / "adaptive-staircase-3-marla.png")
    print("PASS: 3, 4, 5, 10 Marla and 1 Kanal stair openings, reflected flights, manual ascent/descent and full tours")
    page.close()


def guided_routes(browser, base):
    page = browser.new_page()
    go(page, base)
    result = page.evaluate("""async () => {
      const { buildModel } = await import('/static/model.js');
      const { buildGuidedRoute, makeNavigationFloor } = await import('/static/guided-route.js');
      const { GuidedPlayer } = await import('/static/guided-player.js');
      const catalog = await (await fetch('/api/bootstrap')).json();
      const results = [];
      const assert = (condition, message) => { if (!condition) throw Error(message); };
      const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < .0001;
      async function solve(kind, n, changes) {
        const project = structuredClone(catalog.project);
        project.kind = kind;
        project.floors = structuredClone(catalog.samples[kind].slice(0, n));
        changes(project);
        const response = await fetch('/api/generate', {method:'POST',
          headers:{'Content-Type':'application/json'}, body:JSON.stringify({ project })});
        const data = await response.json();
        assert(response.ok, data.error);
        const model = buildModel(data.project, data.plan);
        return { plan: data.plan, navigation: model.navigation };
      }
      function verify(plan, navigation, selection, expected, stairs, expectInaccessible = false) {
        const cache = new Map();
        const route = buildGuidedRoute(plan, navigation, selection, cache);
        assert(route.accessibleRooms === expected,
          selection + ': expected ' + expected + ' rooms, found ' + route.accessibleRooms + ' ' + JSON.stringify(route.inaccessible));
        assert(!route.inaccessible.some(item => item.room) || expectInaccessible, 'Unexpected inaccessible room');
        assert(route.steps.filter(step => step.type === 'stairs').length === stairs, 'Incorrect number of stair flights');
        let previous = route.origin;
        for (const step of route.steps) {
          const points = step.points || [step.point];
          assert(close(points[0], previous), 'Discontinuous route before ' + step.location);
          previous = points.at(-1);
          if (step.type === 'walk') {
            const { grid } = cache.get(points[0].floor);
            for (let i = 1; i < points.length; i++) {
              assert(points[i-1].y === points[i].y && grid.clearSegment(points[i-1], points[i]),
                'Floor segment intersects a physical obstacle near ' + step.location);
            }
          }
          if (step.type === 'inspect') {
            const { grid } = cache.get(step.point.floor);
            assert(grid.clearSegment(step.point, step.point), 'Inspection viewpoint is obstructed');
            assert(step.dimensions.width > 0 && step.dimensions.length > 0, 'Inspection has no measured dimensions');
            if (step.room) {
              const room = plan.floors[step.point.floor].rooms.find(room => room.name === step.location);
              assert(room && room.width === step.dimensions.width && room.length === step.dimensions.length &&
                room.height === step.dimensions.height, 'Overlay differs from the measured room');
            }
          }
          if (step.type === 'stairs') {
            const [a, b, c, d] = points;
            assert(Math.abs(a.floor - d.floor) === 1 && b.y === a.y && c.y === d.y &&
              b.x === c.x && Math.abs(Math.abs(c.z - b.z) - plan.stairs.length) < .0001,
              'Stair segment did not follow the actual flight');
          }
        }
        assert(close(previous, route.origin), 'Route did not end at its origin');
        const player = new GuidedPlayer();
        assert(route.steps.length > 0, 'No playable steps for ' + selection + ': ' + JSON.stringify(route.inaccessible));
        player.setSpeed('fast');
        player.start(route);
        const initial = player.snapshot();
        player.pause();
        player.tick(.04);
        assert(close(player.snapshot().pose, initial.pose) && player.snapshot().progress === 0, 'Pause moved the tour');
        player.resume();
        for (let tick = 0; tick < 90; tick++) player.tick(.04);
        const mid = player.snapshot();
        assert(mid.progress > 0 || mid.index > 0 || !close(initial.pose, mid.pose) || initial.pose.yaw !== mid.pose.yaw,
          'Resume did not advance ' + selection + ' with ' + route.steps.length + ' steps: ' + JSON.stringify(mid));
        player.stop();
        player.tick(.04);
        assert(close(player.snapshot().pose, mid.pose), 'Stop moved the tour');
        player.start(route);
        assert(close(player.snapshot().pose, initial.pose), 'Restart missed the origin');
        let lastProgress = 0;
        let inspection;
        const inspected = new Set();
        for (let i = 0; i < 60000 && player.status === 'running'; i++) {
          const index = player.index;
          const step = route.steps[index];
          const before = player.pose;
          player.tick(.04);
          if (step.type === 'inspect') {
            inspection ??= { sectors: new Set(), up: 0, down: 0, pause: 0, left: Infinity, right: -Infinity };
            const after = player.pose;
            assert(close(after, before), 'Camera moved during inspection of ' + step.location);
            assert(Math.abs(after.yaw - before.yaw) < .22 && Math.abs(after.pitch - before.pitch) < .20,
              'Inspection snapped between frames in ' + step.location);
            assert(Math.abs(after.y - step.point.y - 1.62) < 1e-6, 'Inspection left eye level');
            if (after.yaw === before.yaw && after.pitch === before.pitch) inspection.pause++;
            inspection.up = Math.max(inspection.up, after.pitch);
            inspection.down = Math.min(inspection.down, after.pitch);
            const circle = ((after.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
            inspection.sectors.add(Math.floor(circle / (Math.PI / 4)));
            inspection.left = Math.min(inspection.left, after.yaw);
            inspection.right = Math.max(inspection.right, after.yaw);
            if (player.index !== index) {
              assert(inspection.sectors.size === 8 && inspection.right - inspection.left >= 2 * Math.PI &&
                inspection.up > .4 && inspection.down < -.5 && inspection.pause > 2,
                'Incomplete panoramic, ceiling, floor or pause coverage in ' + step.location);
              const departure = route.steps[player.index]?.points?.find(point =>
                Math.hypot(point.x - step.point.x, point.z - step.point.z) > .01);
              if (departure) {
                const heading = Math.atan2(departure.x - step.point.x, step.point.z - departure.z);
                assert(Math.cos(after.yaw - heading) > .999, 'Inspection did not align with the departure path');
              }
              inspected.add(index);
              inspection = null;
            }
          }
          if (i % 10 === 0) {
            const snapshot = player.snapshot();
            assert(snapshot.progress >= lastProgress, 'Progress moved backwards');
            lastProgress = snapshot.progress;
          }
        }
        assert(inspected.size === route.steps.filter(step => step.type === 'inspect').length, 'A viewpoint was skipped');
        const finish = player.snapshot();
        assert(finish.status === 'finished' && finish.visited === expected && finish.progress === 100 &&
          close(finish.pose, initial.pose), 'Full playback failed to finish at the original eye position');
        return route;
      }
      for (const [kind, n, changes] of [
        ['Residential', 1, project => { project.rooftop = 'Closed'; }],
        ['Residential', 2, project => { project.stairs = 'East'; project.floors[1].balcony = true; }],
        ['Residential', 3, project => { project.rooftop = 'Garden'; project.floors[2].balcony = true; }],
        ['Commercial', 4, project => {
          project.entrance = 'East'; project.elevator = true; project.rooftop = 'Closed';
          project.floors[1].rooms[0].length = 4.3;
        }],
        ['Apartment', 3, project => {
          project.entrance = 'North'; project.floors[0].rooms[0].width = 4.7; project.parking = 0;
        }],
      ]) {
        const { plan, navigation } = await solve(kind, n, changes);
        const rooms = plan.floors.reduce((total, floor) => total + floor.rooms.length, 0);
        const full = verify(plan, navigation, 'full', rooms, 2 * (n - 1 + Number(plan.roof.open)));
        for (let floor = 0; floor < n; floor++) {
          const route = verify(plan, navigation, String(floor), plan.floors[floor].rooms.length, 0);
          assert(route.origin.floor === floor, 'Individual tour started on the wrong floor');
        }
        if (plan.roof.open) verify(plan, navigation, String(n), 0, 0);
        if (plan.floors.some(floor => floor.balconyRect)) {
          assert(full.steps.some(step => step.type === 'inspect' && step.location === 'Balcony'), 'A balcony was missed');
        }
        results.push(kind + ' ' + n);
      }
      const baseline = await solve('Residential', 1, project => { project.rooftop = 'Closed'; });
      const changed = await solve('Residential', 1, project => {
        project.rooftop = 'Closed'; project.entrance = 'West'; project.floors[0].rooms[0].length = 5.6;
      });
      const a = buildGuidedRoute(baseline.plan, baseline.navigation, 'full');
      const b = buildGuidedRoute(changed.plan, changed.navigation, 'full');
      const entryStep = route => route.steps.find(step => step.location === 'Main entrance');
      assert(!close(entryStep(a).points[0], entryStep(b).points[0]), 'Updated layout still uses the old doorway');
      const room = changed.plan.floors[0].rooms[0];
      const doorX = room.side === 'East' ? room.x : room.x + room.width;
      const doorZ = room.z + room.length / 2;
      changed.navigation.levels[0].push({x0:doorX-.12,x1:doorX+.12,z0:doorZ-.70,z1:doorZ+.70});
      const blocked = verify(changed.plan, changed.navigation, '0', changed.plan.floors[0].rooms.length - 1, 0, true);
      assert(blocked.inaccessible.some(item => item.name === room.name && item.room), 'Blocked room was not reported');
      const ground = makeNavigationFloor(baseline.plan, baseline.navigation, 0);
      const furniture = baseline.navigation.levels[0].find(r =>
        r.x1 - r.x0 > .4 && r.z1 - r.z0 > .3 && r.x1 - r.x0 < 2);
      assert(furniture && !ground.grid.clearSegment({x:furniture.x0-.3,z:(furniture.z0+furniture.z1)/2},
        {x:furniture.x1+.3,z:(furniture.z0+furniture.z1)/2}), 'Furniture did not block a direct segment');
      return results;
    }""")
    print("PASS: full and individual tours, all reachable rooms, obstacles, stair ascent/descent, playback and return for " + ", ".join(result))
    page.close()

def guided_controls(browser, base, phone=None):
    context = browser.new_context(**(phone or {"viewport": {"width": 1380, "height": 960}}))
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    go(page, base)
    # Use the built-in lightweight preset for the headless software GPU.
    page.locator("#settings-open").click()
    page.locator("#graphics-quality").select_option("low")
    page.get_by_role("button", name="Close settings").click()
    page.get_by_role("button", name="Guided Tour", exact=True).click()
    expect(page.locator("#tour-selection option")).to_have_count(5)
    expect(page.locator("#tour-selection option").last).to_have_text("Rooftop Tour")
    page.locator("#tour-selection").select_option("1")
    page.locator("#tour-speed").select_option("fast")
    page.locator("#tour-start").click()
    expect(page.locator("#tour-status")).to_have_text("Tour in progress.")
    expect(page.locator("#tour-floor")).to_have_text("First floor")
    expect(page.locator("#tour-total")).to_have_text("3")
    canvas = page.locator("#viewport canvas")
    first_frame = canvas.screenshot()
    page.wait_for_timeout(600)
    assert first_frame != canvas.screenshot(), "The guided first-person camera did not change the live render."
    expect(page.locator("#tour-inspection")).to_be_visible(timeout=60000)
    expect(page.locator("#tour-inspection-size")).to_contain_text("W \u00d7 L \u00d7 H")
    page.locator("#tour-pause").click()
    expect(page.locator("#tour-status")).to_have_text("Tour paused.")
    page.locator("#viewport").screenshot(path=RESULTS / ("guided-inspection-mobile.png" if phone else "guided-inspection-desktop.png"))
    progress = page.locator("#tour-percent").inner_text()
    page.wait_for_timeout(450)
    assert progress == page.locator("#tour-percent").inner_text()
    page.locator("#tour-fullscreen").click()
    expect(page.locator("#tour-fullscreen")).to_have_text("Exit Full Screen")
    page.locator("#tour-fullscreen").click()
    expect(page.locator("#tour-fullscreen")).to_have_text("Full Screen")
    page.locator("#tour-resume").click()
    expect(page.locator("#tour-status")).to_have_text("Tour in progress.")
    page.locator("#tour-stop").click()
    expect(page.locator("#tour-status")).to_have_text("Tour stopped.")
    page.locator("#tour-restart").click()
    expect(page.locator("#tour-status")).to_have_text("Tour in progress.")
    page.locator("#tour-manual").click()
    expect(page.locator("#tour-inspection")).to_be_hidden()
    expect(page.locator("#walk-hud")).to_be_visible()
    page.locator("#return-outside").click()
    expect(page.locator("#walk-hud")).to_be_hidden()
    page.get_by_role("button", name="Guided Tour", exact=True).click()
    page.locator("#tour-exterior").click()
    expect(page.locator("#guided-panel")).to_be_hidden()
    if not phone:
        studio_tool(page)
        expect(page.locator("#studio-tools, #editor-wizard, #editor-components")).to_have_count(0)
        expect(page.locator("[data-editor]")).to_have_count(6)
        expect(page.locator("#model-details")).to_be_visible()
        page.locator("#add-floor").click()
        page.locator("#generate").click()
        expect(page.locator("#notice")).to_contain_text("Updated the 2D plans")
        page.get_by_role("button", name="Guided Tour", exact=True).click()
        expect(page.locator("#tour-selection option")).to_have_count(6)
        new_floor = page.locator("#tour-selection option[value='3']").inner_text().removesuffix(" Tour")
        page.locator("#tour-selection").select_option("3")
        page.locator("#tour-start").click()
        expect(page.locator("#tour-status")).to_have_text("Tour in progress.")
        expect(page.locator("#tour-floor")).to_have_text(new_floor)
    assert not errors, errors
    print("PASS: " + ("mobile-emulated" if phone else "desktop") + " guided tour selection, playback controls, fullscreen and mode switching")
    context.close()

def customization(browser, base, phone=None):
    context = browser.new_context(accept_downloads=True,
                                  **(phone or {"viewport": {"width": 1380, "height": 960}}))
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    go(page, base)
    studio_tool(page, "Components")
    expect(page.locator("#gate-preview canvas")).to_be_visible()
    expect(page.locator("#gate-plot-preview svg")).to_be_visible()
    page.locator("#component-unit").select_option("ft")
    width = page.locator("[data-component-field='width']")
    width.fill("14")
    page.locator("#gate-preset").select_option("Geometric patterned gate")
    expect(page.locator("[data-component-field='style']")).to_have_value("Geometric patterned")
    page.locator("#gate-tools").scroll_into_view_if_needed()
    canvas = page.locator("#gate-preview canvas")
    initial = canvas.screenshot()
    page.locator("#gate-preview-toggle").click()
    assert initial != canvas.screenshot(), "Preview gate did not open"
    if not phone:
        box = canvas.bounding_box()
        page.mouse.move(box["x"] + box["width"] * .4, box["y"] + box["height"] * .5)
        page.mouse.down()
        page.mouse.move(box["x"] + box["width"] * .62, box["y"] + box["height"] * .57, steps=6)
        page.mouse.up()
        assert initial != canvas.screenshot()
    page.locator("#component-fields").get_by_role("button", name="Right", exact=True).click()
    page.get_by_label("South road", exact=True).check()
    page.locator("#component-apply").click()
    expect(page.locator("#component-status")).to_contain_text("Component updated")
    page.locator("#component-unit").select_option("m")
    expect(width).to_have_value("4.267")
    page.locator("#component-undo").click()
    expect(width).to_have_value("3.2")
    page.locator("#component-redo").click()
    expect(width).to_have_value("4.267")
    if not phone:
        # A roof hit must not open an editor for a hidden component category.
        page.locator("[data-camera='top']").click()
        viewport = page.locator("#viewport canvas")
        viewport.scroll_into_view_if_needed()
        viewport.click(position={"x": viewport.bounding_box()["width"] * .5,
                                 "y": viewport.bounding_box()["height"] * .5})
        expect(page.locator("#component-selection")).to_have_value("gate")
        page.locator("#component-selection").select_option("gate")
        encoded = page.evaluate("""() => {
          const c = document.createElement('canvas'); c.width = c.height = 64;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#417279'; ctx.fillRect(0, 0, 64, 64);
          return c.toDataURL('image/png').split(',')[1];
        }""")
        page.locator("#component-reference").set_input_files({
            "name": "architectural-reference.png", "mimeType": "image/png", "buffer": b64decode(encoded),
        })
        expect(page.locator("#reference-preview")).to_be_visible()
        page.locator("#reference-analyze").click()
        expect(page.locator("#reference-status")).to_contain_text("Approximate suggestions")
        page.locator("#component-apply").click()
        expect(page.locator("#component-status")).to_contain_text("Component updated")
        expect(page.locator("[data-component-field='color']")).to_have_value("#417279")
        with page.expect_download(timeout=25000) as output:
            page.locator("#export-model").click()
        output.value.save_as(RESULTS / "customized-building.glb")
        binary = (RESULTS / "customized-building.glb").read_bytes()
        size = struct.unpack_from("<I", binary, 12)[0]
        gltf = json.loads(binary[20:20 + size])
        assert any(node.get("name") == "Main gate" for node in gltf["nodes"])
        assert any(node.get("name") == "Gate panel 1" for node in gltf["nodes"])
        page.locator("#component-reset").click()
        expect(width).to_have_value("3.2")
    assert not errors, errors
    print("PASS: " + ("mobile-emulated" if phone else "desktop") + " component controls, gate preview, validation and history")
    context.close()

def customized_walkthrough(browser, base):
    page = browser.new_page()
    go(page, base)
    result = page.evaluate("""async () => {
      const { BuildingView, buildModel, collides } = await import('/static/model.js');
      const { buildGuidedRoute } = await import('/static/guided-route.js');
      const { project } = await (await fetch('/api/bootstrap')).json();
      project.customizations = { stairs: { style: 'U-shaped' }, 'main-door': { width: 1.45, style: 'Panelled' },
        gate: { height: 2.15, style: 'Arched', shape: 'Arched', position: 75 },
        facade: { material: 'Marble', style: 'Marble veins', color: '#f7f7f5' },
        boundary: { style: 'Coursed', thickness: .25, height: 1.5 },
        parking: { style: 'Pavers', length: 2.6 }, garden: { style: 'Planters', length: 1.3 },
        roof: { style: 'Standing seam', thickness: .17 } };
      const floor = project.floors[1], room = floor.rooms[0];
      Object.assign(project.customizations, {
        [floor.uid + ':wall']: { thickness: .18, style: 'Coursed' },
        [floor.uid + ':flooring']: { style: 'Tiles', thickness: .16 },
        [floor.uid + ':railing']: { height: 1.18, style: 'Vertical bars' },
        [room.uid + ':window']: { style: 'Grid', count: 2, width: 1.3 },
        [room.uid + ':door']: { style: 'Glazed', height: 2.1 },
        [room.uid + ':furniture']: { style: 'Compact', rotation: 20, color: '#b78066' },
        [room.uid + ':lighting']: { style: 'Pendant', width: .49 },
      });
      const response = await fetch('/api/generate', {method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({project})});
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      const { plan } = data, scene = buildModel(data.project, plan);
      const route = buildGuidedRoute(plan, scene.navigation, 'full');
      const stairs = route.steps.filter(step => step.type === 'stairs');
      const [x, z] = plan.entrance;
      const walls = plan.floors[0].walls;
      const actor = scene.actors.find(item => item.id === 'main-door');
      actor.open(1);
      const manual = Object.create(BuildingView.prototype);
      const [stairX, stairZ] = plan.stairs.path[0];
      Object.assign(manual, { plan, model: scene, position: { x: stairX, z: stairZ - .06 }, level: 0, flight: null,
        onLevel: () => {}, camera: { position: { set() {} }, rotation: { set() {} } }, fill: { position: { copy() {} } } });
      manual.move(stairX, stairZ + .03);
      for (let i = 0; i < 1500 && manual.manualStair; i++) manual.tick(.04);
      const manualStairs = manual.level === 1 && !manual.manualStair;
      const gateLayout = plan.gateLayout;
      const [gx, gz] = gateLayout.inward;
      const gateActor = scene.actors.find(item => item.id === 'gate');
      manual.level = 0;
      manual.position = { x: gateLayout.x + gx * .21, z: gateLayout.z + gz * .21 };
      const outside = [gateLayout.x - gx * .24, gateLayout.z - gz * .24];
      manual.move(...outside);
      const gateBlocked = manual.position.x !== outside[0] || manual.position.z !== outside[1];
      gateActor.fraction = 1;
      gateActor.open(1);
      manual.move(...outside);
      const gateClear = manual.position.x === outside[0] && manual.position.z === outside[1];
      const components = new Set();
      scene.group.traverse(node => {
        if (node.userData.component) components.add(node.userData.component);
        for (const id of node.userData.components || []) components.add(id);
      });
      return { stairs: stairs.length, turning: stairs.every(step => step.points.length === 6),
        allRooms: route.accessibleRooms === plan.floors.reduce((n,f) => n + f.rooms.length, 0),
        blockedClosed: collides(walls, x, z, () => false), openClear: !collides(walls, x, z),
        represented: !components.has(room.uid + ':furniture') &&
          Object.keys(project.customizations).filter(id => id !== room.uid + ':furniture').every(id => components.has(id)),
        manualStairs, gateBlocked, gateClear };
    }""")
    assert result == {"stairs": 6, "turning": True, "allRooms": True, "blockedClosed": True, "openClear": True,
                      "represented": True, "manualStairs": True, "gateBlocked": True, "gateClear": True}, result
    print("PASS: customized component geometry, physical doors and U-shaped guided stairs")
    page.close()

def navigation(browser, base):
    page = browser.new_page()
    go(page, base)
    result = page.evaluate("""async () => {
      const { BuildingView, collides } = await import('/static/model.js');
      const { plan } = await (await fetch('/api/bootstrap')).json();
      const [ex, ez, dx, dz] = plan.entrance;
      const ground = plan.floors[0], steps = plan.stairs;
      const doorClear = !collides(ground.walls, ex, ez);
      const solidBlocked = collides(ground.walls, ex + 2, ez);
      const shell = Object.create(BuildingView.prototype);
      Object.assign(shell, { plan, level: 0, flight: null, onLevel: () => {},
        position: { x: ex - dx * .60, z: ez - dz * .60 } });
      for (let i = 0; i < 70; i++) shell.move(shell.position.x + dx * .035, shell.position.z + dz * .035);
      const entered = shell.position.z < ez;
      const room = ground.rooms[0], across = room.side === "West" ? -1 : 1;
      shell.position = { x: plan.corridor.x + plan.corridor.width / 2, z: room.z + room.length / 2 };
      for (let i = 0; i < 65; i++) shell.move(shell.position.x + across * .035, shell.position.z);
      const roomEntered = shell.position.x > room.x && shell.position.x < room.x + room.width;
      const center = steps.x + steps.width / 2;
      const end = steps.z + steps.length;
      function traverse(level, ascending) {
        shell.level = level;
        shell.flight = null;
        shell.position = { x: center, z: ascending ? steps.z - .59 : end + .59 };
        const n = Math.ceil((steps.length + 1.17) / .038);
        for (let i = 0; i < n; i++) shell.move(center, shell.position.z + (ascending ? .038 : -.038));
        return shell.level;
      }
      return { doorClear, solidBlocked, entered, roomEntered, first: traverse(0, true),
        second: traverse(1, true), roof: traverse(2, true), descending: traverse(3, false) };
    }""")
    assert result == {"doorClear": True, "solidBlocked": True, "entered": True, "roomEntered": True,
                      "first": 1, "second": 2, "roof": 3, "descending": 2}, result
    print("PASS: walkthrough doorway, room entry, wall collision, stair ascent and descent")
    page.close()

def mobile(browser, base, phone):
    context = browser.new_context(**phone, permissions=[])
    page = context.new_page()
    go(page, base)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    cdp = context.new_cdp_session(page)
    canvas = page.locator("#viewport canvas")
    start = canvas.screenshot()
    area = canvas.bounding_box()
    x, y = area["x"] + area["width"] * .52, area["y"] + area["height"] * .47

    def gesture(initial, final):
        def points(offsets):
            return [{"x": x + dx, "y": y + dy, "id": i} for i, (dx, dy) in enumerate(offsets)]
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": points(initial)})
        for i in range(1, 5):
            between = [(a + (b - a) * i / 4, c + (d - c) * i / 4)
                       for (a, c), (b, d) in zip(initial, final)]
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": points(between)})
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        page.wait_for_timeout(350)

    gesture([(0, 0)], [(70, 34)])
    assert start != canvas.screenshot(), "One-finger exterior rotation did not move the camera."
    start = canvas.screenshot()
    gesture([(-48, 0), (48, 0)], [(-27, 0), (27, 0)])
    assert start != canvas.screenshot(), "Pinch zoom did not move the camera."
    start = canvas.screenshot()
    gesture([(-44, 0), (44, 0)], [(-13, 25), (75, 25)])
    assert start != canvas.screenshot(), "Two-finger pan did not move the camera."
    page.get_by_role("button", name="Top", exact=True).tap()
    expect(page.locator("#scene-label")).to_have_text("Top")
    page.locator("#auto-rotate").tap()
    expect(page.locator("#pause-rotation")).to_be_enabled()
    page.locator("#pause-rotation").tap()
    page.locator("#reset-camera").tap()
    expect(page.locator("#scene-label")).to_have_text("Perspective")
    page.locator("[data-view=tour]").tap()
    page.locator("#tour-manual").tap()
    expect(page.locator("#joystick")).to_be_visible()
    start = canvas.screenshot()
    joystick = page.locator("#joystick").bounding_box()
    x, y = joystick["x"] + 50, joystick["y"] + 50
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y - 30}]})
    page.wait_for_timeout(650)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    assert start != canvas.screenshot(), "Touch joystick did not move the viewpoint."
    start = canvas.screenshot()
    r = canvas.bounding_box()
    x, y = r["x"] + r["width"] * .61, r["y"] + r["height"] * .54
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x + 65, "y": y + 18}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    assert start != canvas.screenshot(), "Touch rotation did not change the viewpoint."
    page.locator("#return-outside").tap()
    page.get_by_role("button", name="Plot Configuration").tap()
    expect(page.locator("#plot-preview")).to_be_visible()
    page.locator("#plot-preset").select_option("3 marla")
    expect(page.locator("#plot-options button")).to_have_count(6)
    page.locator("#plot-options button").filter(has_text="Standard").tap()
    expect(page.locator("#plot-area")).to_contain_text("3 Marla")
    page.screenshot(path=RESULTS / "mobile.png", full_page=True)
    print("PASS: mobile viewport, touch orbit, pinch, pan, camera buttons, walkthrough and plot presets")
    context.close()


def plot_summary(browser, base, phone):
    desktop = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    desktop.on("pageerror", lambda error: errors.append(str(error)))
    go(desktop, base)

    def value(title):
        return desktop.locator("#plot-metrics > div").filter(
            has=desktop.get_by_text(title, exact=True)).locator("dd")

    def number(title):
        return float(value(title).inner_text().split()[0].replace(",", ""))

    expect(value("Generated footprint")).to_have_text("347.19 m\u00b2")
    expect(value("Covered floor area")).to_have_text("1,028.21 m\u00b2")
    desktop.locator("#plot-area").screenshot(path=RESULTS / "plot-summary-desktop.png")
    for choice, marlas in [("3 marla", 3), ("5 marla", 5), ("10 marla", 10), ("1 kanal", 20)]:
        desktop.locator("#plot-preset").select_option(choice)
        expect(value("Generated footprint")).to_have_text("Outdated")
        expect(desktop.locator("#plot-utilization")).to_be_hidden()
        assert abs(number("Total plot area") - marlas * 272.25) < .01
        expect(desktop.locator("#plot-options button")).to_have_count(6)

    desktop.locator("#plot-preset").select_option("3 marla")
    desktop.locator("#plot-standard").select_option("225")
    assert number("Total plot area") == 675
    desktop.locator("#plot-standard").select_option("custom")
    desktop.locator("#plot-marla").fill("250")
    assert number("Total plot area") == 750
    desktop.locator("#plot-standard").select_option("272.25")
    desktop.locator("#plot-options button").filter(has_text="Standard").click(timeout=15000)
    expect(value("Total plot area")).to_have_text("816.75 ft\u00b2 \u00b7 75.88 m\u00b2")
    desktop.locator("#editor-plot details > summary").click()
    for side in ("North", "East", "South", "West"):
        desktop.locator("#setback-" + side).fill("0")
    expect(value("Available footprint")).to_have_text("75.88 m\u00b2")
    desktop.locator("#setback-West").fill("150")
    expect(desktop.locator("#plot-summary-status")).to_have_text("Invalid")
    expect(desktop.locator("#confirm-dimensions")).to_be_disabled()
    desktop.locator("#setback-West").fill(".6")
    assert number("Available footprint") < 75.88

    desktop.locator("#recommend-floors").select_option("1")
    desktop.locator("#confirm-dimensions").click()
    desktop.locator(".recommend-card").first.get_by_role("button", name="Select Model").click(timeout=25000)
    expect(desktop.locator("#notice")).to_contain_text("Recommendation applied", timeout=15000)
    desktop.locator("[data-editor=plot]").click()
    assert 0 < number("Generated footprint") <= number("Available footprint")
    expect(desktop.locator("#plot-utilization")).to_be_visible()
    expect(value("Above-ground storeys")).to_have_text("1")
    desktop.locator("#plot-area").screenshot(path=RESULTS / "plot-summary-three-marla.png")
    assert not errors, errors
    desktop.close()

    mobile = browser.new_page(**phone)
    go(mobile, base)
    card = mobile.locator("#plot-area")
    card.screenshot(path=RESULTS / "plot-summary-mobile.png", scale="css")
    assert card.evaluate("(card) => card.scrollWidth === card.clientWidth")
    mobile.close()
    print("PASS: plot sizes, Marla conversion, setbacks, stale footprint, regeneration, and responsive summary")


def plot_workflow(browser, base):
    page = browser.new_page(viewport={"width": 1460, "height": 980})
    errors = []
    page.on("pageerror", lambda error: errors.append(error))
    go(page, base)
    page.get_by_role("button", name="Plot Configuration").click()
    page.locator("#plot-preset").select_option("3 marla")
    expect(page.locator("#plot-options button")).to_have_count(6)
    page.locator("#plot-options button").filter(has_text="Standard").click()
    expect(page.locator("#plot-area")).to_contain_text("3 Marla")
    page.locator("#plot-unit").select_option("ft")
    page.locator("#plot-solve").select_option("width")
    page.locator("#plot-length").fill("36")
    assert abs(float(page.locator("#plot-width").input_value()) - 3 * 272.25 / 36) < .00001
    page.locator("#plot-solve").select_option("length")
    page.locator("#plot-width").fill("23")
    assert abs(float(page.locator("#plot-length").input_value()) - 3 * 272.25 / 23) < .00001
    page.locator("#recommend-floors").select_option("1")
    page.locator("#confirm-dimensions").click()
    card = page.locator(".recommend-card").filter(has_text="Open-plan modern")
    expect(card).to_be_visible(timeout=20000)
    card.get_by_text("View Details", exact=True).click()
    expect(card.locator(".recommend-row").filter(has_text="Main gate")).to_be_visible()
    card.get_by_role("button", name="Select Model").click()
    expect(page.locator("#notice")).to_contain_text("Recommendation applied")
    studio_tool(page)
    page.locator(".studio-settings > summary").click()
    expect(page.get_by_label("Interior style", exact=True)).to_have_value("Modern")
    expect(page.get_by_label("Storey style", exact=True)).to_have_value("Project style")
    canvas = page.locator("#viewport canvas")
    day = canvas.screenshot()
    page.locator("#settings-open").click()
    page.locator("#graphics-quality").select_option("ultra")
    page.locator("#lighting-preview").select_option("night")
    page.get_by_role("button", name="Close settings").click()
    assert day != canvas.screenshot(), "Night preview did not change the viewport"
    page.get_by_role("button", name="Guided Tour", exact=True).click()
    page.locator("#tour-start").click()
    expect(page.locator("#tour-status")).to_have_text("Tour in progress.")
    page.locator("#tour-stop").click()
    routes = page.evaluate("""async () => {
      const { buildModel } = await import('/static/model.js');
      const { buildGuidedRoute } = await import('/static/guided-route.js');
      const { GuidedPlayer } = await import('/static/guided-player.js');
      const catalog = await (await fetch('/api/bootstrap')).json();
      const post = async (path, data) => {
        const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        return result;
      };
      const results = [];
      for (const [areaValue, areaUnit, kind, floors] of [[3,'marla','Residential',1],
        [10,'marla','Residential',2], [1,'kanal','Commercial',3]]) {
        const { options: shapes } = await post('/api/plot/suggestions', { areaValue, areaUnit });
        const project = structuredClone(catalog.project);
        const { width, length } = shapes[1];
        Object.assign(project.plot, { width, length, areaUnit });
        project.kind = kind;
        const { options } = await post('/api/recommend', { project, floors });
        const selected = options.find(item => item.name === 'Open-plan modern');
        const generated = await post('/api/generate', { project: selected.project });
        const model = buildModel(generated.project, generated.plan);
        const route = buildGuidedRoute(generated.plan, model.navigation, 'full');
        const player = new GuidedPlayer();
        player.setSpeed('fast');
        player.start(route);
        const initial = player.snapshot();
        for (let cycle = 0; cycle < 22000 && player.snapshot().status === 'running'; cycle++) player.tick(.04);
        const end = player.snapshot();
        const total = generated.plan.floors.reduce((sum, floor) => sum + floor.rooms.length, 0);
        results.push({ kind, floors, routeRooms: route.accessibleRooms, total, stairs: route.steps.filter(step =>
          step.type === 'stairs').length, blocked: route.inaccessible, status: end.status,
          distance: Math.hypot(end.pose.x - route.origin.x, end.pose.y - initial.pose.y, end.pose.z - route.origin.z) });
      }
      return results;
    }""")
    for route in routes:
        assert route["routeRooms"] == route["total"], route
        assert route["stairs"] == 2 * (route["floors"] - 1), route
        assert route["status"] == "finished" and route["distance"] < .001, route
    assert not errors, errors
    print("PASS: plot presets, both calculated dimensions, recommendations, styled geometry, Ultra/night and complete recommended-layout tours")
    page.close()

def basement_workflow(browser, base):
    page = browser.new_page(viewport={"width": 1460, "height": 980})
    errors = []
    page.on("pageerror", lambda error: errors.append(error))
    go(page, base)
    page.locator("#new-open").click()
    page.locator("#new-name").fill("Basement tour test")
    page.locator("#new-basement").check()
    page.locator("#new-count").fill("3")
    page.locator("#new-form button[type=submit]").click()
    expect(page.locator("#new-dialog")).to_be_hidden()
    expect(page.locator('#view-floor option').first).to_have_text("Basement")
    page.locator("#recommend-floors").select_option("3")
    page.locator("#confirm-dimensions").click()
    card = page.locator(".model-card").first
    expect(card).to_be_visible(timeout=45000)
    card.get_by_text("View Details", exact=True).click()
    expect(card.get_by_role("img", name="Basement floor plan")).to_be_visible()
    card.get_by_role("button", name="Select Model").click()
    studio_tool(page)
    expect(page.locator("#editor-design")).to_be_visible()
    expect(page.locator("#studio-tools, #editor-wizard, #editor-components")).to_have_count(0)
    page.locator("#view-floor").select_option("0")
    expect(page.locator("#plan-title")).to_have_text("Basement plan")
    page.get_by_role("button", name="Guided Tour", exact=True).click()
    page.locator("#tour-selection").select_option("0")
    page.locator("#tour-start").click()
    expect(page.locator("#tour-status")).to_have_text("Tour in progress.")
    route = page.evaluate("""async () => {
      const catalog = await (await fetch('/api/bootstrap')).json();
      const project = structuredClone(catalog.project);
      project.plot.width = 30;
      project.plot.length = 38;
      project.floors.unshift(catalog.basementSample);
      project.parking = 0;
      project.basementAccess = { enabled: true, side: 'South', width: 3.2, gradient: 18 };
      const res = await fetch('/api/generate', {method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({project})});
      const value = await res.json();
      if (!res.ok) throw new Error(value.error);
      const {buildModel} = await import('/static/model.js');
      const {buildGuidedRoute} = await import('/static/guided-route.js');
      const {GuidedPlayer} = await import('/static/guided-player.js');
      const model = buildModel(value.project, value.plan, () => {});
      const tour = buildGuidedRoute(value.plan, model.navigation, 'full');
      const player = new GuidedPlayer();
      player.setSpeed('fast');
      player.start(tour);
      const {pose: origin} = player.snapshot();
      let min = origin.floor;
      for (let i = 0; i < 25000 && player.status === 'running'; i++) {
        player.tick(.04);
        min = Math.min(min, player.pose.floor);
      }
      return { min, gate: tour.steps[0]?.location, status: player.status, rooms: tour.accessibleRooms,
        expected: value.plan.floors.reduce((sum,floor) => sum + floor.rooms.length,0), blocked: tour.inaccessible,
        returnDistance: Math.hypot(player.pose.x-origin.x,player.pose.y-origin.y,player.pose.z-origin.z) };
    }""")
    assert route["status"] == "finished" and route["gate"] == "Main entrance", route
    assert route["min"] == 0 and route["rooms"] == route["expected"] and route["returnDistance"] < .001, route
    assert not errors, errors
    print("PASS: basement level, recommended plans, Design Studio, basement tour and return to the main entrance")
    page.close()


if __name__ == "__main__":
    logging.getLogger("werkzeug").setLevel(logging.WARNING)
    with server() as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", headless=True,
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        if "--plot-summary" in sys.argv:
            plot_summary(browser, base, playwright.devices["Pixel 7"])
            browser.close()
            sys.exit(0)
        if "--design-edits" in sys.argv:
            design_edits(browser, base, playwright.devices["Pixel 7"])
            browser.close()
            sys.exit(0)
        if "--compact-homes" in sys.argv:
            compact_homes(browser, base)
            browser.close()
            sys.exit(0)
        if "--adaptive-stairs" in sys.argv:
            adaptive_stairs(browser, base)
            guided_routes(browser, base)
            customized_walkthrough(browser, base)
            navigation(browser, base)
            browser.close()
            sys.exit(0)
        if "--basement" in sys.argv:
            basement_workflow(browser, base)
            guided_routes(browser, base)
            browser.close()
            sys.exit(0)
        if "--plot" in sys.argv:
            plot_workflow(browser, base)
            basement_workflow(browser, base)
            mobile(browser, base, playwright.devices["Pixel 7"])
            browser.close()
            sys.exit(0)
        if "--master" in sys.argv:
            master_workflow(browser, base)
            master_geometry(browser, base)
            plot_workflow(browser, base)
            browser.close()
            sys.exit(0)
        if "--guided" not in sys.argv:
            customization(browser, base)
            customization(browser, base, playwright.devices["Pixel 7"])
            customized_walkthrough(browser, base)
        if "--customization" not in sys.argv:
            guided_routes(browser, base)
            guided_controls(browser, base)
            guided_controls(browser, base, playwright.devices["Pixel 7"])
        if "--guided" not in sys.argv and "--customization" not in sys.argv:
            master_workflow(browser, base)
            master_geometry(browser, base)
            desktop(browser, base)
            orbit_limits(browser, base)
            navigation(browser, base)
            mobile(browser, base, playwright.devices["Pixel 7"])
            plot_workflow(browser, base)
            basement_workflow(browser, base)
        browser.close()

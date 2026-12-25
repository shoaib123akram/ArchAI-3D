"""Exercise the public homepage, all showcases, and the compact-home studio workflow."""
from contextlib import nullcontext
import logging
import re
import sys

from tests.browser import RESULTS, expect, server, sync_playwright

HERO = re.compile(r"Design Your Space\.\s*Experience It in 3D\.")
ARGS = ["--enable-gpu", "--use-angle=d3d11", "--enable-unsafe-swiftshader"]


def settle(page):
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")


def ready(page, stage):
    canvas = page.locator(stage + "[data-ready] canvas")
    expect(canvas).to_be_visible(timeout=25000)
    settle(page)
    return canvas


def watch(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    return errors


def computed(locator, property):
    return locator.evaluate("(element, property) => getComputedStyle(element)[property]", property)


def premium_studio(page):
    assert computed(page.locator("html"), "backgroundColor") == "rgb(21, 21, 19)"
    assert computed(page.locator(".topbar"), "backgroundColor") == "rgb(25, 24, 21)"
    assert computed(page.locator(".workflow-rail"), "backgroundColor") == "rgb(25, 24, 21)"
    assert computed(page.locator(".editor"), "backgroundColor") == "rgb(29, 28, 25)"
    assert computed(page.locator("#plan-frame"), "backgroundColor") == "rgb(245, 239, 228)"
    assert computed(page.locator("#viewport"), "backgroundColor") == "rgb(55, 51, 45)"
    for tab in page.locator("[data-editor]").all():
        tab.click()
        panel = page.locator("#" + tab.get_attribute("aria-controls"))
        expect(panel).to_be_visible()
        expect(tab).to_have_css("background-color", "rgb(51, 39, 28)")
        expect(tab).to_have_css("color", "rgb(214, 168, 119)")
        assert computed(panel, "color") == "rgb(242, 238, 230)"
    for trigger, dialog, close in [
        ("#settings-open", "#settings-dialog", "Close settings"),
        ("#projects-open", "#projects-dialog", "Close saved projects"),
        ("#new-open", "#new-dialog", "Close new project"),
        ("#export-open", "#export-dialog", "Close export options"),
    ]:
        page.locator(trigger).click()
        panel = page.locator(dialog)
        expect(panel).to_be_visible()
        assert computed(panel, "backgroundColor") == "rgb(29, 28, 25)"
        assert computed(panel, "color") == "rgb(242, 238, 230)"
        panel.get_by_role("button", name=close).click()
    page.locator("[data-editor=plot]").click()


def layout(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Horizontal overflow"
    assert page.locator(".header-action").bounding_box()["width"] > 70


def showcase(browser, base):
    page = browser.new_page(viewport={"width": 1470, "height": 900})
    errors = watch(page)
    page.goto(base)
    expect(page.get_by_role("heading", name=HERO)).to_be_visible()
    expect(page.locator("figcaption")).to_contain_text("Courtyard House")
    assert computed(page.locator("html"), "backgroundColor") == "rgb(21, 21, 19)"
    assert computed(page.locator(".site-header"), "backgroundColor") == "rgb(25, 24, 21)"
    assert computed(page.locator(".hero .action"), "backgroundColor") == "rgb(214, 168, 119)"
    assert computed(page.locator("#hero-stage"), "backgroundColor") == "rgb(55, 51, 45)"
    assert computed(page.locator(".process li").first, "backgroundColor") == "rgb(32, 30, 25)"
    expect(page.locator("#explore, #perspectives, a[href='#explore'], a[href='#perspectives']")).to_have_count(0)
    hero = ready(page, "#hero-stage")
    layout(page)
    before = hero.screenshot()
    rect = hero.bounding_box()
    page.mouse.move(rect["x"] + 340, rect["y"] + 230)
    page.mouse.down()
    page.mouse.move(rect["x"] + 515, rect["y"] + 254, steps=15)
    page.mouse.up()
    page.wait_for_timeout(300)
    rotated = hero.screenshot()
    assert before != rotated, "Hero rotation did not change its render"
    page.get_by_role("button", name="Reset camera").click()
    settle(page)
    reset = hero.screenshot()
    assert reset != rotated, "Reset did not change the rotated view"
    page.get_by_role("button", name="Zoom in").click()
    settle(page)
    assert reset != hero.screenshot(), "Zoom did not change the hero render"
    page.get_by_role("button", name="Zoom out").click()
    page.get_by_role("button", name="Reset camera").click()
    hero.press("ArrowRight")
    settle(page)
    assert before != hero.screenshot(), "Keyboard orbit did not change the hero render"
    for label, target in [("How It Works", "how-it-works"), ("Features", "features"), ("Home", "home")]:
        page.get_by_role("navigation").get_by_role("link", name=label, exact=True).click()
        expect(page).to_have_url(re.compile("#" + target + "$"))
    assert not errors, errors
    page.close()
    print("PASS: simplified homepage, Courtyard House, navigation, mouse and keyboard orbit, zoom and reset", flush=True)


def inspect_project(browser, base):
    page = browser.new_page(viewport={"width": 1440, "height": 930}, reduced_motion="reduce")
    errors = watch(page)
    page.goto(base + "/studio?example=courtyard")
    expect(page.locator("#name")).to_have_value("Courtyard Residence", timeout=25000)
    nav = page.locator("[aria-label=Workflow]")
    assert nav.locator("button").all_inner_texts() == [
        "Plot Configuration", "Suggested Models", "Design Studio", "Building Views", "Explore Rooms", "AI Assistant",
    ]
    plan = page.request.get(base + "/static/showcase/house.json").json()["plan"]
    nav.get_by_role("button", name="Building Views").click()
    canvas = ready(page, "#inspection-stage")
    expect(page.get_by_role("button", name="Full building view", exact=True)).to_be_visible()
    images = set()
    for preset in page.locator("[data-inspection]").all():
        preset.click()
        expect(preset).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#inspection-title")).to_have_text(preset.inner_text())
        expect(page.locator("#inspection-stage")).to_have_attribute("data-view", preset.get_attribute("data-inspection"))
        settle(page)
        images.add(canvas.screenshot())
    assert len(images) == 9, "Every building viewpoint should have a distinct 3D composition"
    for i, floor in enumerate(plan["floors"]):
        page.locator("#inspection-floor").select_option("floor:" + str(i))
        expect(page.locator("#inspection-title")).to_have_text(floor["name"])
        expect(page.locator("#plan-title")).to_have_text(floor["name"] + " plan")
    page.locator("#inspection-floor").select_option("rooftop")
    expect(page.locator("#plan-title")).to_have_text("Rooftop plan")
    nav.get_by_role("button", name="Explore Rooms").click()
    expect(page.locator("#inspection-room optgroup")).to_have_count(5)
    options = page.locator("#inspection-room option")
    for label in ("Basement Parking", "TV lounge", "Kitchen", "Bathroom", "Dining room", "Drawing room",
                  "Garage", "Main Entrance", "Staircase", "Balcony", "Rooftop", "Office"):
        assert label in options.all_inner_texts()
    expect(options.filter(has_text=re.compile("^Bedroom$"))).to_have_count(2)

    def dimensions(room, level):
        page.locator("#inspection-room").select_option(room["uid"])
        expect(page.locator("#plan-title")).to_have_text(level + " plan")
        expect(page.locator("#inspection-title")).to_contain_text(room["name"])
        measured = page.locator("#inspection-measures dd").all_inner_texts()
        assert measured[0] == level, measured
        actual = [float(item.split()[0]) for item in measured[1:]]
        target = [round(value, 2) for value in (room["length"], room["width"], room["height"], room["length"] * room["width"])]
        assert actual == target, (actual, target)
        expect(page.locator("#plan-frame [data-room-id='" + room["uid"] + "']")).to_have_attribute("aria-pressed", "true")

    for level in plan["floors"]:
        for room in level["rooms"]:
            dimensions(room, level["name"])
    ground = plan["floors"][plan["groundIndex"]]
    kitchen = next(room for room in ground["rooms"] if room["kind"] == "Kitchen")
    dimensions(kitchen, ground["name"])
    without_context = canvas.screenshot()
    page.locator("#inspection-context").check()
    settle(page)
    assert without_context != canvas.screenshot()
    page.locator("#inspection-context").uncheck()
    page.locator("#inspection-next").click()
    assert page.locator("#inspection-room").input_value() != kitchen["uid"]
    page.locator("#inspection-prev").click()
    expect(page.locator("#inspection-room")).to_have_value(kitchen["uid"])
    page.screenshot(path=RESULTS / "courtyard-room-inspection.png")
    nav.get_by_role("button", name="AI Assistant").click()
    page.locator("#chat-input").fill("Increase the ground floor kitchen length by 1 foot")
    with page.expect_response(lambda res: res.url.endswith("/api/chat"), timeout=40000) as sent:
        page.locator("#send-chat").click()
    result = sent.value.json()
    assert result["changed"], result.get("reply")
    expect(page.locator("#assistant-result")).to_contain_text("Validated")
    ground = result["plan"]["floors"][result["plan"]["groundIndex"]]
    updated = next(room for room in ground["rooms"] if room["uid"] == kitchen["uid"])
    assert updated["length"] > kitchen["length"]
    nav.get_by_role("button", name="Explore Rooms").click()
    expect(page.locator("#inspection-room")).to_have_value(updated["uid"])
    dimensions(updated, ground["name"])
    assert without_context != canvas.screenshot(), "AI resize must replace the inspection geometry"
    draft_plot = result["project"]["plot"]
    new_side = "east" if updated["side"] != "East" else "west"
    nav.get_by_role("button", name="AI Assistant").click()
    page.locator("#chat-input").fill("Move the ground floor kitchen to the " + new_side)
    with page.expect_response(lambda res: res.url.endswith("/api/chat"), timeout=40000) as sent:
        page.locator("#send-chat").click()
    relocation = sent.value.json()
    assert relocation["changed"] and relocation["project"]["plot"] == draft_plot, relocation.get("reply")
    expect(page.locator("#assistant-result")).to_contain_text("Validated")
    ground = relocation["plan"]["floors"][relocation["plan"]["groundIndex"]]
    relocated = next(room for room in ground["rooms"] if room["uid"] == kitchen["uid"])
    assert relocated["side"].lower() == new_side
    assert (updated["x"], updated["z"]) != (relocated["x"], relocated["z"])
    nav.get_by_role("button", name="Explore Rooms").click()
    dimensions(relocated, ground["name"])
    shape = page.locator("#plan-frame [data-room-id='" + relocated["uid"] + "']")
    assert float(shape.get_attribute("x")) == relocated["x"]
    assert float(shape.get_attribute("y")) == relocated["z"]

    nav.get_by_role("button", name="AI Assistant").click()
    page.locator("#chat-input").fill("Set the ground floor kitchen length to 70 feet")
    with page.expect_response(lambda res: res.url.endswith("/api/chat"), timeout=40000) as sent:
        page.locator("#send-chat").click()
    rejected = sent.value.json()
    assert not rejected["changed"] and "cannot fit" in rejected["reply"], rejected
    assert rejected["alternative"]["project"]["plot"] == draft_plot
    expect(page.locator("#assistant-result")).to_contain_text("Apply alternative")
    nav.get_by_role("button", name="Explore Rooms").click()
    dimensions(relocated, ground["name"])

    nav.get_by_role("button", name="Design Studio").click()
    expect(page.locator("#viewport canvas")).to_be_visible()
    expect(page.locator("#inspection-panel")).to_be_hidden()
    assert not errors, errors
    page.close()
    print("PASS: nine building views, room measurements, AI resize and relocation, and a same-plot alternative for an invalid edit", flush=True)


def studio_workflow(browser, base):
    context = browser.new_context(viewport={"width": 1450, "height": 960}, accept_downloads=True)
    page = context.new_page()
    errors = watch(page)
    page.goto(base)
    page.locator(".hero a").filter(has_text="Start Building").click()
    expect(page).to_have_url(re.compile("/studio$"))
    expect(page.locator("#name")).to_have_value("Courtyard House", timeout=25000)
    expect(page.locator("[data-editor=plot]")).to_have_attribute("aria-pressed", "true")
    premium_studio(page)
    expect(page.locator("#viewport canvas")).to_be_visible(timeout=25000)
    expect(page.locator("#viewport-message")).to_be_hidden()
    assert page.locator("#plot-preset").evaluate("(el) => getComputedStyle(el).backgroundColor") == "rgb(23, 22, 20)"
    page.screenshot(path=RESULTS / "themed-plot.png")
    page.locator("#settings-open").click()
    assert page.locator("#settings-dialog").evaluate("(el) => getComputedStyle(el).backgroundColor") == "rgb(29, 28, 25)"
    page.get_by_role("button", name="Close settings").click()
    page.locator("#plot-preset").select_option("3 marla")
    page.locator("#plot-options button").filter(has_text="Square").click()
    page.locator("#recommend-floors").select_option("2")
    page.locator("#confirm-dimensions").click()
    card = page.locator(".recommend-card").first
    expect(card).to_be_visible(timeout=85000)
    assert card.evaluate("(el) => getComputedStyle(el).color") == "rgb(242, 238, 230)"
    card.get_by_text("View Details", exact=True).click()
    expect(card.locator(".recommend-row").first).to_be_visible()
    card.get_by_role("button", name="Select Model").click()
    expect(page.locator("#notice")).to_contain_text("Recommendation applied", timeout=40000)
    expect(page.locator("[data-editor=studio]")).to_have_attribute("aria-pressed", "true")
    page.locator("#model-details > summary").click()
    expect(page.locator("#component-selection")).to_be_visible()
    assert computed(page.locator("#model-details"), "backgroundColor") == "rgb(21, 21, 19)"
    expect(page.locator("#view-floor option")).to_have_count(3)
    page.locator("[data-view=floor]").click()
    page.locator("#view-floor").select_option("1")
    expect(page.locator("#plan-title")).to_have_text("First floor plan")
    expect(page.locator("#plan-frame svg")).to_be_visible()
    page.locator("[data-view=exterior]").click()
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    before = page.locator("#viewport canvas").screenshot()
    page.locator("[data-editor=chat]").click()
    assert page.locator("#chat-input").evaluate("(el) => getComputedStyle(el).backgroundColor") == "rgb(23, 22, 20)"
    page.locator("#chat-input").fill("Change the exterior walls to navy blue")
    with page.expect_response(lambda res: res.url.endswith("/api/chat"), timeout=40000) as sent:
        page.locator("#send-chat").click()
    result = sent.value.json()
    assert result["changed"] and len(result["plan"]["floors"]) == 2, result.get("reply")
    assert result["project"]["customizations"]["facade"]["color"] == "#243d58"
    expect(page.locator("#assistant-result")).to_contain_text("Validated")
    page.screenshot(path=RESULTS / "themed-assistant.png")
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    assert page.locator("#viewport canvas").screenshot() != before
    page.locator("[data-view=floor]").click()
    page.locator("#view-floor").select_option("1")
    expect(page.locator("#plan-title")).to_have_text("First floor plan")
    for selector, signature in [("#export-plan", b"\x89PNG"),("#export-model", b"glTF")]:
        with page.expect_download(timeout=40000) as downloaded:
            page.locator(selector).click()
        assert downloaded.value.path().read_bytes().startswith(signature)
    page.locator("#name").fill("Compact courtyard saved")
    page.locator("#save").click()
    expect(page.locator("#notice")).to_contain_text("Project saved", timeout=25000)
    page.reload()
    expect(page.locator("#viewport canvas")).to_be_visible(timeout=25000)
    page.locator("#projects-open").click()
    page.locator("#projects-dialog .saved-item").filter(has_text="Compact courtyard saved").click()
    expect(page.locator("#notice")).to_contain_text("Opened Compact courtyard saved", timeout=25000)
    expect(page.locator("#view-floor option")).to_have_count(3)
    page.locator("#name").fill("Compact courtyard draft")
    page.locator("[data-editor=plot]").click()
    page.locator("#plot-preset").select_option("4 marla")
    page.locator("#home-open").click()
    expect(page.get_by_role("heading", name=HERO)).to_be_visible()
    page.locator(".hero a").filter(has_text="Start Building").click()
    expect(page.locator("#name")).to_have_value("Compact courtyard draft", timeout=25000)
    expect(page.locator("#plot-preset")).to_have_value("4 marla")
    expect(page.locator("#view-floor option")).to_have_count(3)
    assert not errors, errors
    context.close()
    print("PASS: Start Building, 3-Marla duplex, AI update, synchronized views, exports, saved project reload and draft restoration", flush=True)


def responsive(browser, p, base):
    for device in ("Pixel 7", "iPad Mini"):
        context = browser.new_context(**p.devices[device], reduced_motion="reduce")
        page = context.new_page()
        errors = watch(page)
        page.goto(base)
        expect(page.get_by_role("heading", name=HERO)).to_be_visible()
        hero = ready(page, "#hero-stage")
        layout(page)
        assert page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")
        if device == "Pixel 7":
            box = hero.bounding_box()
            initial = hero.screenshot()
            cdp = context.new_cdp_session(page)
            y = box["y"] + box["height"] * .4
            start = box["x"] + box["width"] * .25
            cdp.send("Input.dispatchTouchEvent", {"type":"touchStart", "touchPoints":[{"x":start, "y":y}]})
            for i in range(1, 13):
                cdp.send("Input.dispatchTouchEvent", {"type":"touchMove", "touchPoints":[{"x":start + i * 9, "y":y}]})
            cdp.send("Input.dispatchTouchEvent", {"type":"touchEnd", "touchPoints":[]})
            rotated = hero.screenshot()
            assert initial != rotated, "Touch orbit did not change the mobile hero"
            page.get_by_role("button", name="Zoom in").tap()
            settle(page)
            assert rotated != hero.screenshot(), "Touch zoom did not change the mobile hero"
        page.screenshot(path=RESULTS / (device.replace(" ", "-") + "-courtyard-home.png"))
        page.locator(".hero a").filter(has_text="Start Building").click()
        expect(page.locator("#name")).to_have_value("Courtyard House", timeout=25000)
        premium_studio(page)
        page.get_by_role("button", name="Explore Rooms", exact=True).click()
        ready(page, "#inspection-stage")
        page.locator("#inspection-room").select_option(label="Bedroom 2")
        expect(page.locator("#inspection-title")).to_contain_text("Bedroom 2")
        expect(page.locator("#plan-title")).to_have_text("First floor plan")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Studio horizontal overflow"
        assert not errors, errors
        context.close()
    print("PASS: phone and tablet layouts, touch orbit and reduced motion", flush=True)


def fallback(p, base):
    browser = p.chromium.launch(channel="msedge", headless=True, args=["--disable-webgl", "--disable-gpu"])
    page = browser.new_page()
    errors = watch(page)
    page.goto(base)
    page.wait_for_function("document.querySelector('#hero-stage img').naturalWidth > 0")
    expect(page.locator("#hero-stage canvas")).to_have_count(0)
    expect(page.locator("#hero-stage img")).to_have_attribute("src", re.compile("courtyard-house.webp$"))
    expect(page.locator("#hero-camera")).to_be_hidden()
    assert not errors, errors
    browser.close()
    print("PASS: WebGL-off fallback shows the same Courtyard House", flush=True)


if __name__ == "__main__":
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    with (nullcontext(sys.argv[1].rstrip("/")) if len(sys.argv) > 1 else server()) as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", headless=True, args=ARGS)
        showcase(browser, base)
        inspect_project(browser, base)
        responsive(browser, playwright, base)
        studio_workflow(browser, base)
        browser.close()
        fallback(playwright, base)

"""Exercise the public homepage, all showcases, and the compact-home studio workflow."""
from contextlib import nullcontext
import logging
import re
import sys

from tests.browser import RESULTS, expect, server, sync_playwright

HERO = re.compile(r"Design Your Space\.\s*Experience It in 3D\.")
ARGS = ["--enable-gpu", "--use-angle=d3d11", "--enable-unsafe-swiftshader"]


def ready(page, stage):
    canvas = page.locator(stage + "[data-ready] canvas")
    expect(canvas).to_be_visible(timeout=25000)
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    return canvas


def watch(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    return errors


def layout(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Horizontal overflow"
    assert page.locator(".header-action").bounding_box()["width"] > 70


def showcase(browser, base):
    page = browser.new_page(viewport={"width": 1470, "height": 900}, reduced_motion="no-preference")
    errors = watch(page)
    page.goto(base)
    expect(page.get_by_role("heading", name=HERO)).to_be_visible()
    hero = ready(page, "#hero-stage")
    layout(page)
    before = hero.screenshot()
    rect = hero.bounding_box()
    page.mouse.move(rect["x"] + 340, rect["y"] + 230)
    page.mouse.down()
    page.mouse.move(rect["x"] + 515, rect["y"] + 254, steps=15)
    page.mouse.up()
    page.wait_for_timeout(380)
    assert before != hero.screenshot(), "Hero rotation did not change its render"
    page.mouse.wheel(0, 520)
    page.wait_for_function("scrollY > 350")
    page.locator("#story-stage").scroll_into_view_if_needed()
    story = ready(page, "#story-stage")
    page.locator("[data-scene='front']").click()
    page.wait_for_timeout(980)
    front = story.screenshot()
    page.evaluate("""() => {
      const chapter = document.querySelector("[data-scene=aerial]").getBoundingClientRect();
      window.scrollTo({top: scrollY+chapter.top+chapter.height/2-innerHeight*.56,behavior:'instant'});
    }""")
    expect(page.locator("#story-view")).to_have_text("Top view")
    for button in page.locator("[data-scene]").all():
        button.click()
        expect(button).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#story-view")).to_have_text(button.locator("strong").inner_text())
    page.wait_for_timeout(980)
    assert front != story.screenshot(), "Cutaway did not update the rendered residence"

    nav = page.get_by_role("navigation")
    for label, target in [("How It Works", "how-it-works"), ("Features", "features"),
                          ("Home", "home"), ("Explore Designs", "explore")]:
        nav.get_by_role("link", name=label, exact=True).click()
        expect(page).to_have_url(re.compile("#" + target + "$"))
    gallery = ready(page, "#gallery-stage")
    buttons = page.locator("[data-space]")
    expect(buttons).to_have_count(13)
    plan = page.request.get(base + "/static/showcase/house.json").json()["plan"]
    by_kind = {kind: next(room for floor in plan["floors"] for room in floor["rooms"] if room["kind"] == kind)
               for kind in ("Bedroom", "Kitchen", "Bathroom", "TV lounge", "Drawing room", "Dining room")}
    bounds = dict(zip(("bedroom", "kitchen", "bathroom", "lounge", "drawing", "dining"), by_kind.values()))
    bounds.update(residence=plan["footprint"], garage=plan["garage"][0], basement=plan["ramp"]["bay"],
                  staircase=plan["stairs"], balcony=plan["floors"][2]["balconyRect"], rooftop=plan["roof"]["footprint"])
    images = set()
    for button in buttons.all():
        button.click()
        key = button.get_attribute("data-space")
        expect(page.locator("#space-title")).to_have_text(button.inner_text())
        expect(button).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#gallery-stage")).to_have_attribute("data-view", key)
        for field, label in [("width", "Width"), ("length", "Length")]:
            if key in bounds:
                value = page.locator("#space-measures div").filter(has_text=label).locator("dd").inner_text()
                assert float(value.split()[0].replace(",", "")) == bounds[key][field], (key, label, value)
        page.wait_for_timeout(960)
        images.add(gallery.screenshot())
    assert len(images) == 13, "Every category must render its own view"
    page.get_by_role("button", name="Next space").click()
    expect(page.locator("#space-title")).to_have_text("Complete House")
    page.get_by_role("button", name="Previous space").click()
    expect(page.locator("#space-title")).to_have_text("Rooftop")
    before = gallery.screenshot()
    page.get_by_role("button", name="Zoom in", exact=True).click()
    page.wait_for_timeout(200)
    assert before != gallery.screenshot(), "Zoom did not change the gallery view"
    page.get_by_role("button", name="Zoom out", exact=True).click()
    page.get_by_role("button", name="Reset camera", exact=True).click()
    gallery.press("ArrowRight")
    assert before != gallery.screenshot(), "Keyboard orbit did not change the view"
    page.locator("[data-space=bedroom]").click()
    page.locator("#example-plans summary").click()
    expect(page.locator("#example-floor")).to_have_value("2")
    bedroom = page.locator("#example-plan [data-room-id='" + by_kind["Bedroom"]["uid"] + "']")
    expect(bedroom).to_have_attribute("aria-pressed", "true")
    page.locator("#space-context").click()
    expect(page.locator("#space-context")).to_have_text("Isolate space")
    page.locator("#example-floor").select_option("0")
    expect(page.locator("#example-plan svg")).to_have_attribute("aria-label", "Basement floor plan")
    expect(page.locator("#example-plan")).to_contain_text("Basement parking")
    with page.expect_popup() as example:
        page.get_by_role("link", name="Edit this house in Design Studio").click()
    expect(example.value.locator("#name")).to_have_value("Courtyard Residence", timeout=25000)
    expect(example.value.locator("#view-floor option")).to_have_count(5)
    expect(example.value.locator("#project-meta")).to_contain_text("3 storeys + basement")
    expect(example.value.locator("#viewport canvas")).to_be_visible(timeout=25000)
    example.value.close()
    assert not errors, errors
    page.close()
    print("PASS: navigation, scroll views, 13 synchronized previews, measurements, plans and example editor", flush=True)


def studio_workflow(browser, base):
    context = browser.new_context(viewport={"width": 1450, "height": 960}, accept_downloads=True)
    page = context.new_page()
    errors = watch(page)
    page.goto(base)
    page.locator(".hero a").filter(has_text="Start Building").click()
    expect(page).to_have_url(re.compile("/studio$"))
    expect(page.locator("#name")).to_have_value("Courtyard House", timeout=25000)
    expect(page.locator("[data-editor=plot]")).to_have_attribute("aria-pressed", "true")
    assert page.locator("[data-editor=plot]").evaluate("(el) => getComputedStyle(el).color") == "rgb(214, 168, 119)"
    expect(page.locator("#viewport canvas")).to_be_visible(timeout=25000)
    expect(page.locator("#viewport-message")).to_be_hidden()
    assert page.locator(".topbar").evaluate("(el) => getComputedStyle(el).backgroundColor") == "rgb(25, 24, 21)"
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
    print("PASS: Start Building, 3-Marla duplex, AI update, synchronized views, exports and draft restoration", flush=True)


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
            assert initial != hero.screenshot(), "Touch orbit did not change the mobile hero"
        page.get_by_role("navigation").get_by_role("link",name="Explore Designs").click()
        ready(page,"#gallery-stage")
        page.get_by_role("button", name="Bedroom", exact=True).click()
        expect(page.locator("#space-description")).to_contain_text("unfurnished")
        layout(page)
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
    page.get_by_role("navigation").get_by_role("link",name="Explore Designs").click()
    page.get_by_role("button", name="Kitchen", exact=True).click()
    page.wait_for_function("document.querySelector('#gallery-stage img').naturalWidth > 0")
    expect(page.locator("#gallery-stage img")).to_have_attribute("src", re.compile("space-kitchen.webp$"))
    expect(page.locator("#gallery-stage canvas")).to_have_count(0)
    expect(page.locator("#space-measures")).to_contain_text("Area")
    assert not errors, errors
    browser.close()
    print("PASS: WebGL-off fallback retains the gallery and measurements", flush=True)


if __name__ == "__main__":
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    with (nullcontext(sys.argv[1].rstrip("/")) if len(sys.argv) > 1 else server()) as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", headless=True, args=ARGS)
        showcase(browser, base)
        responsive(browser, playwright, base)
        studio_workflow(browser, base)
        browser.close()
        fallback(playwright, base)

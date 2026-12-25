from base64 import b64decode
from io import BytesIO
from math import ceil, hypot
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from app import app, startup
from design import KINDS, make_plan, new_room, sample
from plot_config import area_m2, suggestions

ROOT = Path(__file__).resolve().parents[1]

class ApiTests(unittest.TestCase):
    def setUp(self):
        temporary = ROOT / "test-results"
        temporary.mkdir(exist_ok=True)
        self.directory = tempfile.TemporaryDirectory(dir=temporary)
        self.addCleanup(self.directory.cleanup)
        self.old_db = app.config["DATABASE"]
        app.config["DATABASE"] = Path(self.directory.name) / "test.sqlite3"
        self.addCleanup(lambda: app.config.update(DATABASE=self.old_db))
        self.client = app.test_client()

    def test_supported_types_and_floor_counts(self):
        for kind in KINDS:
            for count in (1, 2, 3):
                with self.subTest(kind=kind, count=count):
                    response = self.client.post("/api/generate", json={"project": sample(kind, count)})
                    self.assertEqual(response.status_code, 200, response.get_json())
                    plan = response.get_json()["plan"]
                    self.assertEqual(len(plan["floors"]), count)
                    self.assertGreater(plan["roof"]["y"], plan["floors"][-1]["y"])
                    self.assertTrue(plan["stairs"])
                    for floor in plan["floors"]:
                        self.assert_rooms_fit(plan, floor)
                        shell = [w for w in floor["walls"] if w["style"] == "outside"]
                        self.assertEqual([w["axis"] for w in shell], ["x", "x", "z", "z"])
                        for face in shell[:2]:
                            self.assertTrue(any(o["kind"] == "window" for o in face["openings"]))
                        for face in shell:
                            cuts = sorted(face["openings"], key=lambda item: item["start"])
                            self.assertTrue(all(a["end"] <= b["start"] for a, b in zip(cuts, cuts[1:])))

    def assert_rooms_fit(self, plan, floor):
        fp, corridor = plan["footprint"], plan["corridor"]
        for i, room in enumerate(floor["rooms"]):
            self.assertGreaterEqual(room["x"], fp["x"])
            self.assertGreaterEqual(room["z"], fp["z"])
            self.assertLessEqual(room["x"] + room["width"], fp["x"] + fp["width"])
            self.assertLessEqual(room["z"] + room["length"], fp["z"] + fp["length"])
            facing = room["x"] if room["side"] == "East" else room["x"] + room["width"]
            expected = corridor["x"] + corridor["width"] if room["side"] == "East" else corridor["x"]
            self.assertAlmostEqual(facing, expected, places=2)
            for other in floor["rooms"][i + 1:]:
                dx = min(room["x"] + room["width"], other["x"] + other["width"]) - max(room["x"], other["x"])
                dz = min(room["z"] + room["length"], other["z"] + other["length"]) - max(room["z"], other["z"])
                self.assertTrue(dx <= 1e-8 or dz <= 1e-8)

    def test_aligned_lift_stairs_and_dimensions(self):
        project = sample()
        project.update(elevator=True, stairs="East", emergency=True, exit="North")
        project["floors"][1]["rooms"][0].update(width=5.1, length=4.5, height=2.9)
        _, plan = make_plan(project)
        self.assertTrue(plan["lift"])
        self.assertTrue(plan["stairs"])
        self.assertEqual(plan["floors"][1]["rooms"][0]["width"], 5.1)
        for floor in plan["floors"]:
            self.assert_rooms_fit(plan, floor)
            self.assertTrue(any(w["style"] == "stair" and w["start"] == plan["stairs"]["z"] for w in floor["walls"]))
            self.assertTrue(any(o["kind"] == "lift" for w in floor["walls"] for o in w["openings"]))

    def test_invalid_inputs_and_infeasible_dimensions(self):
        for mutations in ({"plot": {"length": -3}}, {"emergency": True, "exit": "South"}, {"parking": 1.25}):
            project = sample()
            project.update(mutations)
            self.assertEqual(self.client.post("/api/generate", json={"project": project}).status_code, 422)
        project = sample()
        project["floors"][0]["rooms"][0]["width"] = 35
        result = self.client.post("/api/generate", json={"project": project})
        self.assertEqual(result.status_code, 422)
        self.assertIn("cannot fit", result.get_json()["error"])
        project["floors"][0]["rooms"][0]["kind"] = []
        self.assertEqual(self.client.post("/api/generate", json={"project": project}).status_code, 422)

    def test_english_and_roman_urdu_chat(self):
        project = sample()
        def ask(message, **kwargs):
            return self.client.post("/api/chat", json={"message": message, "project": project, **kwargs}).get_json()
        result = ask("Add another floor; move the main gate to the north side; interior sage green")
        self.assertTrue(result["changed"], result)
        self.assertEqual(result["project"]["gate"], "North")
        self.assertEqual(len(result["plan"]["floors"]), 4)
        self.assertEqual(result["project"]["floors"][0]["color"], "#a0af92")
        result = ask("Main gate janub mein rakho")
        self.assertTrue(result["changed"], result)
        self.assertIn("Theek hai", result["reply"])
        result = ask("Add a balcony to the second floor")
        self.assertTrue(result["changed"], result)
        self.assertTrue(result["plan"]["floors"][2]["balconyRect"])
        result = ask("Increase the kitchen size")
        self.assertFalse(result["changed"])
        result = ask("5 x 4 x 2.8", pending=result["pending"])
        self.assertTrue(result["changed"], result)
        self.assertEqual(next(r for r in result["plan"]["floors"][0]["rooms"] if r["kind"] == "Kitchen")["width"], 5)
        result = ask("Increase bedroom size", active=1)
        result = ask("5 x 4", pending=result["pending"], active=1)
        self.assertFalse(result["changed"])
        result = ask("bedroom 1", pending=result["pending"], active=1)
        self.assertTrue(result["changed"], result)
        result = ask("Kitchen size 35 x 40")
        self.assertFalse(result["changed"])
        self.assertIn("cannot fit", result["reply"])
        result = self.client.post("/api/chat", json={"project": [], "message": "add a garden"}).get_json()
        self.assertFalse(result["changed"])

    def test_sqlite_roundtrip(self):
        project = sample()
        project["plot"].update(lat=31.52, lng=74.35, orientation=20)
        messages = [{"role": "user", "text": "Salam"}]
        created = self.client.post("/api/projects", json={"project": project, "messages": messages})
        self.assertEqual(created.status_code, 201, created.get_json())
        id_ = created.get_json()["id"]
        loaded = self.client.get(f"/api/projects/{id_}").get_json()
        self.assertEqual(loaded["messages"], messages)
        self.assertNotIn("lat", loaded["project"]["plot"])
        self.assertNotIn("lng", loaded["project"]["plot"])
        self.assertEqual(loaded["project"]["plot"]["orientation"], 20)
        project["name"] = "Edited project"
        self.assertEqual(self.client.put(f"/api/projects/{id_}",
                                        json={"project": project, "messages": messages}).status_code, 200)
        self.assertEqual(self.client.get("/api/projects").get_json()["projects"][0]["name"], "Edited project")
        self.assertEqual(self.client.get("/api/projects/100").status_code, 404)

    def test_architectural_components(self):
        project = sample()
        project["roads"] = ["South"]
        project["customizations"] = {"gate": {"width": 4.25, "height": 2.1, "position": 20, "style": "Vertical slats"},
                                     "stairs": {"style": "U-shaped"}, "facade": {"material": "Marble", "style": "Marble veins"},
                                     "main-door": {"width": 1.45, "color": "#544733"}}
        generated = self.client.post("/api/generate", json={"project": project})
        self.assertEqual(generated.status_code, 200, generated.get_json())
        model = generated.get_json()
        plan, project = model["plan"], model["project"]
        self.assertLess(plan["gateLayout"]["x"], plan["plot"]["width"] / 2)
        self.assertAlmostEqual(plan["gateLayout"]["end"] - plan["gateLayout"]["start"], 4.25, places=3)
        self.assertEqual(len(plan["stairs"]["path"]), 4)
        self.assertEqual(plan["components"]["facade"]["settings"]["material"], "Marble")
        self.assertTrue(any(o.get("component") == "main-door" and abs(o["end"] - o["start"] - 1.45) < .001
                            for w in plan["floors"][0]["walls"] for o in w["openings"]))
        invalid = dict(project, gate="East")
        self.assertEqual(self.client.post("/api/generate", json={"project": invalid}).status_code, 422)
        invalid = dict(project, roads=["South"], customizations={"gate": {"width": 9, "direction": "Inward"}})
        self.assertEqual(self.client.post("/api/generate", json={"project": invalid}).status_code, 422)

    def test_component_chat_normalizes_units_and_updates_geometry(self):
        project = sample()
        msg = ("Place the main gate on the south boundary in the center; Make the gate 14 feet wide and 8 feet high; "
               "Change the gate color to matte black; use a modern horizontal steel gate; "
               "add two large windows to bedroom 1 on the first-floor; change the staircase to a U-shaped design; "
               "change the exterior walls to white marble texture")
        response = self.client.post("/api/chat", json={"project": project, "message": msg}).get_json()
        self.assertTrue(response["changed"], response)
        model = response["plan"]
        gate = model["components"]["gate"]["settings"]
        self.assertAlmostEqual(gate["width"], 4.267, places=3)
        self.assertAlmostEqual(gate["height"], 2.438, places=3)
        self.assertEqual((gate["color"], gate["surface"], gate["material"]), ("#191c1a", "Matte", "Steel"))
        window_id = response["project"]["floors"][1]["rooms"][0]["uid"] + ":window"
        self.assertEqual(model["components"][window_id]["settings"]["count"], 2)
        self.assertEqual(model["components"]["facade"]["settings"]["style"], "Marble veins")
        self.assertIn("path", model["stairs"])
        updated = self.client.post("/api/chat", json={"project": response["project"],
            "message": "Main gate baen taraf rakho; gate 96 inches high"}).get_json()
        self.assertTrue(updated["changed"], updated)
        self.assertEqual(updated["plan"]["components"]["gate"]["settings"]["position"], 20)
        self.assertAlmostEqual(updated["plan"]["components"]["gate"]["settings"]["height"], 2.438, places=3)

    def test_reference_roundtrip_and_local_model_contract(self):
        png = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==")
        uploaded = self.client.post("/api/references", data={"image": (BytesIO(png), "gate.png")})
        self.assertEqual(uploaded.status_code, 200, uploaded.get_json())
        digest = uploaded.get_json()["id"]
        self.assertEqual(self.client.get("/api/references/" + digest).data, png)
        self.assertEqual(self.client.post("/api/references", data={"image": (BytesIO(b"fake"), "f.png")}).status_code, 422)
        endpoint = "/api/references/" + digest + "/analysis"
        with patch.dict(os.environ, {"ARCHAI_LOCAL_VISION_MODEL": "example:latest"}):
            with patch("local_vision.local_api", side_effect=[
                {"models": [{"name": "example:latest", "size": 6000}]}, {"capabilities": ["vision"]},
                {"message": {"content": '{"color":"#284755","style":"Arched","material":"Steel","shape":"Arched","pattern":"None"}'}},
            ]) as mocked:
                analysis = self.client.put(endpoint, json={"kind": "gate", "mode": "local-model"})
                self.assertEqual(analysis.status_code, 200, analysis.get_json())
                self.assertEqual(mocked.call_args.args[0], "/api/chat")
        project = sample()
        project["customizations"] = {"gate": {"reference": digest}}
        edited = self.client.post("/api/chat", json={"project": project, "component": "gate",
                                                   "message": "Use the design in my uploaded reference image"}).get_json()
        self.assertTrue(edited["changed"], edited)
        self.assertEqual(edited["plan"]["components"]["gate"]["settings"]["color"], "#284755")
        saved = self.client.post("/api/projects", json={"project": edited["project"]})
        restored = self.client.get("/api/projects/" + str(saved.get_json()["id"])).get_json()
        self.assertEqual(restored["project"]["customizations"]["gate"]["reference"], digest)

    def test_plot_presets_dimension_suggestions_and_recommendations(self):
        cases = ((3, "marla", 1), (4, "marla", 1), (5, "marla", 1), (10, "marla", 2),
                 (1, "kanal", 3), (20, "kanal", 3), (1, "killa", 3), (160, "m2", 1))
        for count, unit, floors in cases:
            with self.subTest(count=count, unit=unit):
                response = self.client.post("/api/plot/suggestions", json={"areaValue": count, "areaUnit": unit})
                self.assertEqual(response.status_code, 200, response.get_json())
                proposal = response.get_json()
                self.assertEqual(len(proposal["options"]), 6)
                for shape in proposal["options"]:
                    self.assertAlmostEqual(shape["width"] * shape["length"], proposal["area"])
                project = sample("Commercial" if unit == "kanal" and count == 20 else "Residential", floors)
                shape = proposal["options"][1]
                project["plot"].update(width=shape["width"], length=shape["length"], areaUnit=unit, openSpace=10)
                confirmed = self.client.post("/api/plot/confirm", json={"plot": project["plot"]}).get_json()["plot"]
                self.assertAlmostEqual(confirmed["area"], proposal["area"], places=3)
                result = self.client.post("/api/recommend", json={"project": project, "floors": floors})
                self.assertEqual(result.status_code, 200, result.get_json())
                options = result.get_json()["options"]
                self.assertGreaterEqual(len(options), 2, result.get_json())
                for option in options:
                    self.assertEqual(option["floors"], floors)
                    self.assertTrue(any(row["room"] and row["width"] and row["height"] for row in option["rows"]))
                    self.assertGreaterEqual(option["openArea"], confirmed["area"] * .1 - .02)
                if confirmed["area"] > 1800:
                    footprint = options[0]["footprint"]
                    self.assertLess(footprint["width"] * footprint["length"], proposal["area"] * .25)
        for standard in (225, 250, 272.25):
            area = self.client.post("/api/plot/suggestions", json={"areaValue": 5, "areaUnit": "marla", "marlaSqft": standard})
            self.assertAlmostEqual(area.get_json()["area"], 5 * standard * .09290304)
        self.assertEqual(self.client.post("/api/plot/suggestions", json={"areaValue": -1, "areaUnit": "m2"}).status_code, 422)
        invalid = sample()
        invalid["plot"].update(width=8, length=10, openSpace=95)
        self.assertFalse(self.client.post("/api/recommend", json={"project": invalid}).get_json()["options"])

    def test_footprint_projection_and_setbacks(self):
        project = sample()
        _, plan = make_plan(project)
        areas = plan["areas"]
        slab = plan["footprint"]
        balcony = plan["floors"][1]["balconyRect"]
        self.assertAlmostEqual(areas["actual"], slab["width"] * slab["length"] + balcony["width"] * balcony["length"])
        self.assertAlmostEqual(areas["covered"], 3 * slab["width"] * slab["length"])
        self.assertAlmostEqual(areas["available"], (22 - 2) * (26 - 4.1))
        self.assertAlmostEqual(areas["open"], 22 * 26 - areas["actual"])

        project["floors"][2]["balcony"] = True
        self.assertAlmostEqual(make_plan(project)[1]["areas"]["actual"], areas["actual"])

        single = sample(count=1)
        single.update(parking=0, rooftop="Closed", garden=False)
        single["plot"].update(setbacks={side: 0 for side in ("North", "East", "South", "West")})
        _, plan = make_plan(single)
        self.assertAlmostEqual(plan["areas"]["available"], 572)
        self.assertAlmostEqual(plan["areas"]["actual"], 572)
        self.assertAlmostEqual(plan["areas"]["covered"], 572)
        self.assertAlmostEqual(plan["areas"]["open"], 0)

        single["plot"]["setbacks"].update(East=12, West=10)
        response = self.client.post("/api/plot/confirm", json={"plot": single["plot"]})
        self.assertEqual(response.status_code, 422)
        self.assertIn("no usable", response.json["error"])

        project.update(parking=0)
        project["floors"][0].update(footprintWidth=20, footprintLength=21.9)
        response = self.client.post("/api/generate", json={"project": project})
        self.assertEqual(response.status_code, 422)
        self.assertIn("building projects over", response.json["error"])

    def test_adaptive_stair_core_across_plot_sizes(self):
        cases = [(3, "marla", "Square", "Straight", "U-shaped"),
                 (3, "marla", "Narrow", "Straight", "Straight"),
                 (4, "marla", "Standard", "U-shaped", "U-shaped"),
                 (5, "marla", "Standard", "U-shaped", "U-shaped"),
                 (10, "marla", "Standard", "L-shaped", "L-shaped"),
                 (1, "kanal", "Standard", "Straight", "Straight")]
        for count, unit, shape, requested, expected in cases:
            with self.subTest(size=count, unit=unit, shape=shape):
                dimensions = next(rect for rect in suggestions(area_m2(count, unit)) if rect["name"] == shape)
                project = sample(count=2)
                project["plot"].update(width=dimensions["width"], length=dimensions["length"])
                project.update(parking=0, garden=False, corridor=1.55, rooftop="Closed",
                               customizations={"stairs": {"style": requested, "width": 1.42, "riser": .195, "going": .24}})
                for item in project["floors"]:
                    item["balcony"] = False
                    item["rooms"] = item["rooms"][:1]
                    item["rooms"][0].update(width=1.8, length=2.1)
                spec, plan = make_plan(project)
                stair = plan["stairs"]
                self.assertEqual(stair["style"], expected)
                self.assertEqual(stair["requestedStyle"], requested)
                self.assertEqual(plan["components"]["stairs"]["settings"]["style"], requested)
                self.assertEqual((stair["lane"], stair["maximumRiser"], stair["minimumGoing"]), (1.42, .195, .24))
                self.assertAlmostEqual(spec["plot"]["area"], area_m2(count, unit), places=3)
                self.assertGreaterEqual(stair["landingDepth"], stair["lane"])
                if count == 3:
                    self.assertNotEqual(stair["corridorShift"], 0)
                    self.assertTrue(stair["reversed"])
                for item in plan["floors"]:
                    fp = item["footprint"]
                    self.assertGreaterEqual(stair["x"], fp["x"])
                    self.assertLessEqual(stair["x"] + stair["width"], fp["x"] + fp["width"] + 1e-6)
                    self.assertLessEqual(stair["z"] + stair["length"], fp["z"] + fp["length"] + 1e-6)
                    for room in item["rooms"]:
                        overlap = min(stair["x"] + stair["width"], room["x"] + room["width"]) - max(stair["x"], room["x"])
                        self.assertTrue(overlap <= 1e-6 or room["z"] >= stair["z"] + stair["length"] - 1e-6
                                        or room["z"] + room["length"] <= stair["z"] + 1e-6)
                path = stair.get("path") or [(0, 0, 0), (0, stair["length"], 1)]
                rise = project["floors"][0]["height"]
                for a, b in zip(path, path[1:]):
                    if b[2] == a[2]:
                        continue
                    steps = ceil((b[2] - a[2]) * rise / stair["maximumRiser"])
                    self.assertGreaterEqual(hypot(b[0] - a[0], b[1] - a[1]) / steps + 1e-6, stair["minimumGoing"])

        project["floors"][1].update(footprintWidth=4, footprintLength=4)
        data = self.client.post("/api/generate", json={"project": project})
        self.assertEqual(data.status_code, 422)
        self.assertIn("No aligned stair layout", data.json["error"])
        self.assertIn("landing", data.json["error"])

    def test_bilingual_plot_advice_and_style_preserve_structure(self):
        project = sample()
        def send(message, spec=project):
            return self.client.post("/api/chat", json={"message": message, "project": spec}).get_json()
        staged = send("Mera plot 5 Marla ka hai aur length 50 feet hai")["action"]["plot"]
        self.assertAlmostEqual(staged["length"], 15.24)
        self.assertAlmostEqual(staged["width"], 5 * 272.25 / 50 * .3048, places=5)
        self.assertIn("standard rectangle", send("Is plot ki suitable width batao")["reply"])
        self.assertEqual(send("Mujhe two-storey house suggest karo")["action"]["floors"], 2)
        self.assertIn("solved TV lounge", send("TV lounge ka suitable size batao")["reply"])
        self.assertEqual(send("Garage mein ek car ki space honi chahiye")["project"]["parking"], 1)
        old, baseline = make_plan(project)
        style = send("Modern luxury interior design use karo", old)
        self.assertTrue(style["changed"], style)
        self.assertEqual(style["project"]["interiorStyle"], "Luxury")
        self.assertEqual(style["project"]["floors"], old["floors"])
        self.assertEqual(style["plan"]["footprint"], baseline["footprint"])

    def test_master_chat_floor_units_placement_and_tour(self):
        project = sample(count=1)
        def send(message, spec):
            return self.client.post("/api/chat", json={"project": spec, "message": message}).get_json()
        result = send("Make me a three-storey house and ground floor par kitchen aur TV lounge bana do; first floor par three bedrooms chahiye", project)
        self.assertTrue(result["changed"], result)
        project = result["project"]
        self.assertEqual(len(project["floors"]), 3)
        self.assertIn("TV lounge", [room["kind"] for room in project["floors"][0]["rooms"]])
        result = send("Ground floor kitchen size 12 by 13 feet", project)
        self.assertTrue(result["changed"], result)
        kitchen = next(room for room in result["project"]["floors"][0]["rooms"] if room["kind"] == "Kitchen")
        self.assertAlmostEqual(kitchen["width"], 3.66, places=2)
        self.assertAlmostEqual(kitchen["length"], 3.96, places=2)
        result = send("Move the ground floor kitchen to the east", result["project"])
        self.assertTrue(result["changed"], result)
        kitchen = next(room for room in result["plan"]["floors"][0]["rooms"] if room["kind"] == "Kitchen")
        self.assertEqual(kitchen["side"], "East")
        tour = send("Show first floor walkthrough", result["project"])
        self.assertEqual(tour["action"], {"type": "tour", "selection": "1"})
        invalid = send("Plot 3 by 4 feet", result["project"])
        self.assertFalse(invalid["changed"])
        self.assertEqual(invalid["action"]["type"], "plot")

    def test_transactional_room_edit_preserves_bedroom_shell_and_plot(self):
        project = sample(count=2)
        dims = next(item for item in suggestions(area_m2(3, "marla")) if item["name"] == "Standard")
        project["plot"].update(width=dims["width"], length=dims["length"], areaUnit="marla")
        project.update(parking=0, garden=False, rooftop="Closed", corridor=1.25)
        bedroom = dict(new_room("Bedroom"), width=1.96, length=3.048, height=2.48, items=[{"asset": "Chair"}])
        bath = dict(new_room("Bathroom"), width=1.53, length=1.66, height=2.48)
        project["floors"][0].update(height=2.8, rooms=[bedroom])
        project["floors"][1].update(height=2.8, balcony=False, rooms=[bath])
        accepted, baseline = make_plan(project)
        uid = baseline["floors"][0]["rooms"][0]["uid"]
        self.assertNotIn(uid + ":furniture", baseline["components"])
        self.assertIn(uid + ":ceiling", baseline["components"])
        self.assertIn(uid + ":door", baseline["components"])
        reply = self.client.post("/api/chat", json={"project": accepted, "message":
                                 "Ground floor ke bedroom ki length 12 feet kar do"}).json
        self.assertTrue(reply["changed"], reply)
        self.assertEqual(reply["project"]["plot"], accepted["plot"])
        self.assertEqual(reply["plan"]["floors"][0]["rooms"][0]["length"], 3.6576)
        self.assertEqual(reply["changes"][0]["before"], 3.048)
        readback = self.client.post("/api/chat", json={"project": reply["project"], "message":
                                    "Show the actual dimensions of the ground floor bedroom"}).json
        self.assertFalse(readback["changed"])
        self.assertIn("3.6576 m", readback["reply"])
        invalid = self.client.post("/api/chat", json={"project": reply["project"], "message":
                                   "Set the ground floor bedroom length to 70 feet"}).json
        self.assertFalse(invalid["changed"])
        self.assertNotIn("project", invalid)

    def test_storey_envelope_and_stair_variants(self):
        for style in ("L-shaped", "Spiral"):
            with self.subTest(style=style):
                project = sample()
                project["floors"][1].update(footprintWidth=15, footprintLength=21)
                project["floors"][2]["footprintLength"] = 19
                project["customizations"] = {"stairs": {"style": style}, "roof": {"profile": "Curved"}}
                project["rooftop"] = "Closed"
                result = self.client.post("/api/generate", json={"project": project})
                self.assertEqual(result.status_code, 200, result.get_json())
                plan = result.get_json()["plan"]
                self.assertIn("portals", plan["stairs"])
                self.assertEqual(plan["floors"][1]["footprint"]["width"], 15)
                self.assertEqual(plan["roof"]["footprint"]["length"], 19)
                self.assertFalse(plan["roof"]["open"])
                project["floors"][2]["footprintWidth"] = 35
                self.assertEqual(self.client.post("/api/generate", json={"project": project}).status_code, 422)

    def test_project_library_lifecycle(self):
        project = sample()
        project["chatPending"] = "Set bedroom dimensions"
        created = self.client.post("/api/projects", json={"project": project}).get_json()["id"]
        renamed = self.client.patch(f"/api/projects/{created}", json={"name": "Reviewed brief"})
        self.assertEqual(renamed.status_code, 200)
        original = self.client.get(f"/api/projects/{created}").get_json()["project"]
        self.assertEqual(original["name"], "Reviewed brief")
        self.assertEqual(original["chatPending"], "Set bedroom dimensions")
        copy = self.client.post(f"/api/projects/{created}/duplicate", json={})
        self.assertEqual(copy.status_code, 201)
        duplicated = copy.get_json()
        self.assertNotEqual(created, duplicated["id"])
        self.assertEqual(self.client.delete(f"/api/projects/{duplicated['id']}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/projects/{duplicated['id']}").status_code, 404)

    def test_local_chat_fallback_uses_validated_commands(self):
        with patch.dict(os.environ, {"ARCHAI_LOCAL_CHAT_MODEL": "test-local:latest"}):
            with patch("local_vision.local_api", side_effect=[
                {"models": [{"name": "test-local:latest", "size": 1500}]},
                {"capabilities": ["completion"]},
                {"message": {"content": '{"commands":["move the gate to the west"]}'}},
            ]) as service:
                result = self.client.post("/api/chat", json={"project": sample(), "message": "xylophonify this"}).get_json()
                self.assertTrue(result["changed"], result)
                self.assertEqual(result["project"]["gate"], "West")
                self.assertEqual(service.call_args.args[0], "/api/chat")

    def test_startup_defaults_to_loopback_and_rejects_public_bind(self):
        with patch.dict(os.environ, {"ARCHAI_LAN_HOST": "", "ARCHAI_PORT": "5050"}):
            self.assertEqual(startup()["host"], "127.0.0.1")
        with patch.dict(os.environ, {"ARCHAI_LAN_HOST": "0.0.0.0"}):
            with self.assertRaises(ValueError):
                startup()

    def test_studio_bootstrap_is_local(self):
        catalog = self.client.get("/api/bootstrap").get_json()
        self.assertIn([20, "kanal"], catalog["plotPresets"])
        self.assertIn([2, "killa"], catalog["plotPresets"])
        self.assertEqual(self.client.get("/").status_code, 200)
        self.assertEqual(self.client.get("/home").status_code, 200)

    def test_showcase_is_reproducible_in_the_studio(self):
        from showcase import build_showcase

        with self.client.get("/static/showcase/house.json") as response:
            self.assertEqual(response.status_code, 200)
            published = response.get_json()
        self.assertEqual(published, build_showcase())
        regenerated = self.client.post("/api/generate", json={"project": published["project"]})
        self.assertEqual(regenerated.status_code, 200)
        self.assertEqual(regenerated.get_json(), published)
        plan = published["plan"]
        self.assertEqual([floor["name"] for floor in plan["floors"]],
                         ["Basement", "Ground floor", "First floor", "Second floor"])
        self.assertTrue(plan["garage"] and plan["ramp"] and plan["roof"]["open"])
        self.assertTrue(published["project"]["parkingCover"])
        for floor in plan["floors"]:
            for room in floor["rooms"]:
                if room["kind"] == "Bedroom":
                    self.assertFalse(room["furniture"])

    def test_basement_ramp_component_and_history(self):
        from design import new_floor
        project = sample()
        project["plot"].update(width=30, length=38, setbacks={"North": 2.55, "West": 1.35})
        project["floors"].insert(0, new_floor(-1, "Residential"))
        project["parking"] = 0
        project["basementAccess"] = {"enabled": True, "side": "South", "width": 3.25, "gradient": 18}
        project["rearEntrance"] = "North"
        result = self.client.post("/api/generate", json={"project": project})
        self.assertEqual(result.status_code, 200, result.get_json())
        data = result.get_json()
        plan = data["plan"]
        self.assertEqual(plan["groundIndex"], 1)
        self.assertEqual((plan["footprint"]["x"], plan["footprint"]["z"]), (1.35, 2.55))
        self.assertEqual([floor["y"] for floor in plan["floors"]], [-3.15, 0, 3.15, 6.3])
        self.assertIn("rear-door", plan["components"])
        self.assertAlmostEqual(plan["ramp"]["length"], 3.15 / .18, places=3)
        self.assertEqual(plan["ramp"]["capacity"], 1)
        self.assertFalse(any(c["kind"] == "window" for w in plan["floors"][0]["walls"] for c in w["openings"]))
        draft = data["project"]
        room = draft["floors"][0]["rooms"][0]
        ceiling = room["uid"] + ":ceiling"
        draft["customizations"][ceiling] = {"style": "LED strip", "color": "#dadada"}
        revised = self.client.post("/api/generate", json={"project": draft}).get_json()
        self.assertEqual(revised["plan"]["components"][ceiling]["settings"]["style"], "LED strip")
        created = self.client.post("/api/projects", json={"project": draft})
        key = created.get_json()["id"]
        url = f"/api/projects/{key}"
        draft["name"] = "Later building"
        self.assertEqual(self.client.put(url, json={"project": draft}).status_code, 200)
        revision = self.client.get(url + "/history").get_json()["revisions"][0]["id"]
        restored = self.client.post(url + f"/history/{revision}/restore").get_json()
        self.assertEqual(restored["project"]["name"], "Courtyard House")
        self.assertEqual(restored["project"]["customizations"][ceiling]["color"], "#dadada")
        draft["plot"]["length"] = 16
        response = self.client.post("/api/generate", json={"project": draft})
        self.assertEqual(response.status_code, 422)
        self.assertIn("ramp", response.get_json()["error"])

if __name__ == "__main__":
    unittest.main(verbosity=2)

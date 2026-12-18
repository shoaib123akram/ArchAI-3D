"""Run a read-only public catalogue with an isolated database."""
from contextlib import closing
import json
import os
from pathlib import Path
import sys
from threading import BoundedSemaphore

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / ".runtime" / "public-demo"
sys.path.insert(0, str(RUNTIME / "deps"))
os.environ["ARCHAI_PUBLIC_DEMO"] = "1"
for variable in ("ARCHAI_LOCAL_CHAT_MODEL", "ARCHAI_LOCAL_VISION_MODEL"):
    os.environ.pop(variable, None)

from waitress import serve
from flask import jsonify, request
from app import app, database
from design import new_floor, sample, validate
from plot_config import area_m2, suggestions
from recommendations import recommend

app.config.update(DATABASE=RUNTIME / "demo.sqlite3", PUBLIC_DEMO=True, MAX_CONTENT_LENGTH=512 * 1024)
layout_slots = BoundedSemaphore(2)
public_posts = {"generate", "suggest_plot", "confirm_plot", "recommend_design", "chat"}
public_reads = {"index", "home", "static", "bootstrap", "projects", "load_project"}


@app.before_request
def restrict_public_routes():
    if request.method in ("GET", "HEAD") and request.endpoint in public_reads:
        return None
    if request.method == "POST" and request.endpoint in public_posts:
        if layout_slots.acquire(blocking=False):
            request.environ["archai.layout_slot"] = True
            return None
        return jsonify(error="The demo is busy. Please try again shortly."), 503
    return jsonify(error="This action is unavailable in the public demo."), 403


@app.teardown_request
def release_layout_slot(_error):
    if request.environ.pop("archai.layout_slot", False):
        layout_slots.release()


def seed():
    with closing(database()) as db, db:
        if db.execute("SELECT 1 FROM projects LIMIT 1").fetchone():
            return
        examples = []
        for amount, count, shape, profile in (
            (3, 1, "Wide", "Open-plan modern"), (5, 2, "Balanced", "Spacious family")
        ):
            brief = sample(count=count)
            dims = next(item for item in suggestions(area_m2(amount, "marla")) if item["name"] == shape)
            brief["plot"].update(width=dims["width"], length=dims["length"], areaUnit="marla")
            idea = recommend(validate(brief), count, profile)["options"][0]["project"]
            idea["name"] = f"Demo · {amount} Marla house"
            examples.append(idea)
        office = sample("Office", 3)
        office.update(name="Demo · Three-storey office", exteriorStyle="Modern commercial", elevator=True)
        examples.append(office)
        basement = sample()
        basement.update(name="Demo · Basement and tandem parking", parking=0, showCars=True,
                        basementAccess={"enabled": True, "side": "South", "width": 3.35, "gradient": 18, "capacity": 2})
        basement["plot"].update(width=30, length=38)
        basement["floors"].insert(0, new_floor(-1, "Residential"))
        examples.append(basement)
        db.executemany("INSERT INTO projects (name, specification, messages) VALUES (?, ?, '[]')",
                       [(entry["name"], json.dumps(entry)) for entry in examples])


if __name__ == "__main__":
    seed()
    serve(app, host="127.0.0.1", port=5051, threads=6, connection_limit=40,
          channel_timeout=30, max_request_body_size=512 * 1024, expose_tracebacks=False)

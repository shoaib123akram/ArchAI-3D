from copy import deepcopy
"""Local Flask API and SQLite project storage."""
from contextlib import closing
from hashlib import sha256
from ipaddress import ip_address, ip_network
import json
import os
from pathlib import Path
import sqlite3

from dotenv import load_dotenv
from flask import Flask, Response, jsonify, redirect, render_template, request, url_for
from werkzeug.exceptions import HTTPException

from assistant_nlp import HELP, interpret, roman_urdu, with_context
from customization import ComponentError, FURNISHINGS, REFERENCE_ID, SCHEMAS, component_values
from design import DesignError, KINDS, PLACEMENTS, LIGHTING, MATERIALS, ROOMS, SIDES, STYLES, confirmed_plot_settings, make_plan, new_floor, new_room, plot_settings, sample, string, validate
from plot_config import PRESETS, PlotError, area_m2, quantity, suggestions
from recommendations import recommend
from design_edits import alternative, changes as edit_changes, describe_project, rooms as indexed_rooms
from local_vision import local_model_suggestions, model_name, translate_requirements
from showcase import SPACES, STEPS

ROOT = Path(__file__).resolve().parent
if os.getenv("ARCHAI_PUBLIC_DEMO") != "1":
    load_dotenv(ROOT / ".env")
app = Flask(__name__)
MAX_IMAGE = 5 * 1024 * 1024
app.config.update(MAX_CONTENT_LENGTH=MAX_IMAGE + 65536, DATABASE=ROOT / "data" / "archai.sqlite3")
app.config["BROWSER_STORAGE"] = os.getenv("VERCEL") == "1" or not os.access(ROOT, os.W_OK)

def database():
    path = Path(app.config["DATABASE"])
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("""CREATE TABLE IF NOT EXISTS projects (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, specification TEXT NOT NULL, messages TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS design_references (
        id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, analyses TEXT NOT NULL DEFAULT '{}'
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS project_revisions (
        id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL, specification TEXT NOT NULL, messages TEXT NOT NULL, updated_at TEXT NOT NULL
    )""")
    db.execute("CREATE INDEX IF NOT EXISTS project_revisions_by_project ON project_revisions(project_id, id DESC)")
    return db

def payload():
    data = request.get_json()
    if not isinstance(data, dict):
        raise DesignError("Send a JSON object.")
    return data

def saved_messages(messages):
    if not isinstance(messages, list) or len(messages) > 150:
        raise DesignError("A project can store up to 150 recent conversation messages.")
    for item in messages:
        if (not isinstance(item, dict) or item.get("role") not in ("user", "assistant")
                or not isinstance(item.get("text"), str) or len(item["text"]) > 1600):
            raise DesignError("The conversation contains an invalid message.")
    return [{"role": item["role"], "text": item["text"]} for item in messages]

@app.after_request
def secure_response(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response

@app.errorhandler(DesignError)
@app.errorhandler(ComponentError)
@app.errorhandler(PlotError)
def bad_design(error):
    return jsonify(error=str(error)), 422

@app.errorhandler(HTTPException)
def http_error(error):
    if request.path.startswith("/api/"):
        return jsonify(error=error.description), error.code
    return error

@app.errorhandler(sqlite3.Error)
def database_error(error):
    app.logger.error("SQLite operation failed: %s", error)
    return jsonify(error="The project database is unavailable. Check write access and try again."), 503

@app.get("/studio")
def index():
    return render_template("index.html")

@app.before_request
def browser_storage_routes():
    resource = request.path.split("/")[:3]
    if app.config["BROWSER_STORAGE"] and resource in (["", "api", "projects"], ["", "api", "references"]):
        return jsonify(error="The hosted studio stores projects and references in your browser."), 409

@app.get("/home")
@app.get("/")
def home():
    entry = request.args.get("open")
    if entry in ("new", "projects"):
        return redirect(url_for("index", open=entry))
    return render_template("home.html", spaces=SPACES, steps=STEPS)

@app.get("/api/bootstrap")
def bootstrap():
    project, plan = make_plan(sample())
    return jsonify(project=project, plan=plan, plotPresets=PRESETS, componentSchemas=SCHEMAS,
                   localVisionConfigured=bool(model_name()), localChatConfigured=bool(model_name("ARCHAI_LOCAL_CHAT_MODEL")),
                   choices=dict(kinds=KINDS, rooms=list(ROOMS), materials=MATERIALS, furnishings=list(FURNISHINGS),
                                sides=SIDES, placements=PLACEMENTS, lighting=LIGHTING, styles=STYLES),
                   samples={kind: [new_floor(i, kind) for i in range(12)] for kind in KINDS}, basementSample=new_floor(-1, "Residential"),
                   templates={kind: new_room(kind) for kind in ROOMS})

@app.post("/api/generate")
def generate():
    project, plan = make_plan(payload().get("project"))
    return jsonify(project=project, plan=plan)

@app.post("/api/room-placement")
def relocate_room():
    data = payload()
    spec = validate(data.get("project"))
    uid = data.get("room")
    placement = data.get("placement")
    if not isinstance(uid, str) or uid not in indexed_rooms(spec) or placement not in ("Auto", *SIDES, *PLACEMENTS):
        raise DesignError("Choose an existing room and a supported placement.")
    candidate = deepcopy(spec)
    indexed_rooms(candidate)[uid][1]["placement"] = placement
    try:
        project, plan = make_plan(candidate)
    except (DesignError, ComponentError) as error:
        return jsonify(changed=False, reply=str(error), alternative=alternative(spec, candidate))
    return jsonify(changed=True, project=project, plan=plan, changes=edit_changes(spec, project))


@app.post("/api/plot/suggestions")
def suggest_plot():
    data = payload()
    marla = quantity(data.get("marlaSqft", 272.25), "Square feet per marla", 50, 1000)
    kanal = quantity(data.get("marlaPerKanal", 20), "Marla per kanal", 1, 200)
    area = area_m2(data.get("areaValue"), data.get("areaUnit"), marla, kanal)
    return jsonify(area=area, options=suggestions(area))

@app.post("/api/plot/confirm")
def confirm_plot():
    return jsonify(plot=confirmed_plot_settings(payload().get("plot")))

@app.post("/api/recommend")
def recommend_design():
    data = payload()
    return jsonify(recommend(validate(data.get("project")), data.get("floors", 0),
                             limit=data.get("limit"), closest=data.get("closest") is True))

def image_type(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR" and len(data) > 32:
        return "image/png"
    if data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9"):
        return "image/jpeg"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP" and len(data) > 20:
        return "image/webp"
    raise ComponentError("Upload a JPG, PNG, or WEBP image.")

def get_reference(db, digest):
    if not REFERENCE_ID.fullmatch(digest):
        raise ComponentError("Choose a valid reference image.")
    row = db.execute("SELECT * FROM design_references WHERE id = ?", (digest,)).fetchone()
    if row is None:
        raise ComponentError("This reference image is unavailable.")
    return row

@app.post("/api/references")
def add_reference():
    upload = request.files.get("image")
    if upload is None:
        raise ComponentError("Choose a reference image.")
    content = upload.stream.read(MAX_IMAGE + 1)
    if len(content) > MAX_IMAGE:
        raise ComponentError("Reference images can be up to 5 MB.")
    mime, digest = image_type(content), sha256(content).hexdigest()
    with closing(database()) as db, db:
        db.execute("INSERT OR IGNORE INTO design_references(id, mime, data) VALUES (?, ?, ?)", (digest, mime, content))
    return jsonify(id=digest)

@app.get("/api/references/<digest>")
def reference_image(digest):
    with closing(database()) as db:
        row = get_reference(db, digest)
    return Response(row["data"], mimetype=row["mime"])

@app.put("/api/references/<digest>/analysis")
def reference_analysis(digest):
    data = payload()
    kind = data.get("kind")
    if not isinstance(kind, str) or kind not in SCHEMAS:
        raise ComponentError("Choose a valid component.")
    if data.get("mode") == "local-model":
        with closing(database()) as db:
            image = get_reference(db, digest)["data"]
        proposed = local_model_suggestions(kind, image)
    else:
        proposed = component_values(kind, data.get("settings"))
    suggestions = {key: value for key, value in proposed.items() if key in ("color", "material", "style", "shape", "pattern")}
    with closing(database()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        stored = json.loads(get_reference(db, digest)["analyses"])
        stored[kind] = suggestions
        db.execute("UPDATE design_references SET analyses = ? WHERE id = ?", (json.dumps(stored), digest))
    return jsonify(settings=suggestions)

@app.post("/api/chat")
def chat():
    data = payload()
    message = data.get("message")
    pending = data.get("pending", "")
    active = data.get("active", 0)
    if (not isinstance(message, str) or not message.strip() or len(message) > 500
            or not isinstance(pending, str) or len(pending) > 500 or type(active) is not int):
        raise DesignError("Enter a message with up to 500 characters.")
    current = data.get("project")
    contextual_message = with_context(message.strip(), pending)
    try:
        def resolve_reference(digest, kind):
            if app.config["BROWSER_STORAGE"]:
                analyses = data.get("referenceAnalyses")
                by_kind = analyses.get(digest) if isinstance(analyses, dict) else None
                settings = by_kind.get(kind) if isinstance(by_kind, dict) else None
                if not settings:
                    raise ComponentError("Analyze the browser-saved reference in the component editor first.")
                return {
                    key: value for key, value in component_values(kind, settings).items()
                    if key in ("color", "material", "style", "shape", "pattern")
                }
            with closing(database()) as db:
                row = get_reference(db, digest)
            analysis = json.loads(row["analyses"]).get(kind)
            if not analysis:
                raise ComponentError("Analyze the locally saved reference in the component editor first.")
            return analysis

        spec = validate(current)
        inspection = describe_project(contextual_message, spec, active)
        if inspection is not None:
            return jsonify(reply=inspection, changed=False, pending="")
        try:
            candidate, reply, action, edited = interpret(contextual_message, spec, active, resolve_reference, data.get("component"))
        except DesignError as error:
            translated = translate_requirements(contextual_message) if str(error) == HELP else None
            if translated is None:
                raise
            candidate, reply, action, edited = interpret(translated, spec, active, resolve_reference, data.get("component"))
        if action and action["type"] == "recommend":
            proposals = recommend(validate(candidate), action.get("floors", 0), action.get("profile"))
            counts = [option["bedrooms"] for option in proposals["options"]]
            if not counts:
                reply += " The layout solver found no feasible option for these dimensions and storey requirements."
            elif candidate["kind"] in ("Residential", "Apartment", "Mixed-use"):
                low, high = min(counts), max(counts)
                beds = str(high) if low == high else f"{low} to {high}"
                reply += f" The generated options contain {beds} bedrooms. Open a recommendation for dimensions and placement."
            if action.get("profile") == "Open-plan modern":
                rooms = [row for option in proposals["options"] for row in option["rows"] if row["name"] == "TV lounge"]
                if rooms:
                    row = rooms[0]
                    reply += f" The solved TV lounge is {row['width']:g} × {row['length']:g} m."
            return jsonify(reply=reply, changed=False, pending="", action={**action, **proposals})
        if edited:
            if candidate["plot"] != spec["plot"]:
                return jsonify(reply="Confirm the new plot dimensions before rebuilding the model.",
                               changed=False, pending="", action=dict(type="plot", plot=plot_settings(candidate["plot"])))
            try:
                project, plan = make_plan(candidate)
            except (DesignError, ComponentError) as error:
                return jsonify(reply=str(error), changed=False, pending="", alternative=alternative(spec, candidate))
        else:
            return jsonify(reply=reply, changed=False, pending="", action=action)
    except (DesignError, ComponentError, PlotError) as exc:
        prefix = "Zara tafseel batayein. " if roman_urdu(message) else ""
        return jsonify(reply=prefix + str(exc), changed=False, pending=contextual_message)
    prefix = "Theek hai. " if roman_urdu(message) else ""
    return jsonify(reply=prefix + reply, changed=True, project=project, plan=plan, pending="", action=action,
                   changes=edit_changes(spec, project))

@app.get("/api/projects")
def projects():
    with closing(database()) as db:
        rows = db.execute("SELECT id, name, updated_at FROM projects ORDER BY updated_at DESC, id DESC")
        return jsonify(projects=[dict(row) for row in rows])

@app.get("/api/projects/<int:project_id>")
def load_project(project_id):
    with closing(database()) as db:
        row = db.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    if row is None:
        return jsonify(error="Project not found."), 404
    project, plan = make_plan(json.loads(row["specification"]))
    return jsonify(id=project_id, project=project, plan=plan, messages=json.loads(row["messages"]))

def archive_project(db, project_id):
    db.execute("""INSERT INTO project_revisions(project_id, name, specification, messages, updated_at)
                  SELECT id, name, specification, messages, updated_at FROM projects WHERE id=?""", (project_id,))

@app.get("/api/projects/<int:project_id>/history")
def project_history(project_id):
    with closing(database()) as db:
        rows = db.execute("""SELECT id, name, updated_at FROM project_revisions
                             WHERE project_id=? ORDER BY id DESC""", (project_id,))
        return jsonify(revisions=[dict(row) for row in rows])

@app.post("/api/projects/<int:project_id>/history/<int:revision>/restore")
def restore_project(project_id, revision):
    with closing(database()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM project_revisions WHERE project_id=? AND id=?", (project_id, revision)).fetchone()
        if row is None:
            return jsonify(error="Saved version not found."), 404
        project, plan = make_plan(json.loads(row["specification"]))
        messages = json.loads(row["messages"])
        archive_project(db, project_id)
        db.execute("""UPDATE projects SET name=?, specification=?, messages=?, updated_at=CURRENT_TIMESTAMP
                      WHERE id=?""", (project["name"], json.dumps(project, ensure_ascii=False), row["messages"], project_id))
    return jsonify(id=project_id, project=project, plan=plan, messages=messages)

@app.post("/api/projects")
@app.put("/api/projects/<int:project_id>")
def save_project(project_id=None):
    data = payload()
    project, _ = make_plan(data.get("project"))
    messages = saved_messages(data.get("messages", []))
    values = (project["name"], json.dumps(project, ensure_ascii=False), json.dumps(messages, ensure_ascii=False))
    with closing(database()) as db, db:
        if project_id is None:
            cursor = db.execute("INSERT INTO projects (name, specification, messages) VALUES (?, ?, ?)", values)
            return jsonify(id=cursor.lastrowid), 201
        db.execute("BEGIN IMMEDIATE")
        current = db.execute("SELECT name, specification, messages FROM projects WHERE id=?", (project_id,)).fetchone()
        if current is not None and tuple(current) != values:
            archive_project(db, project_id)
        cursor = db.execute("""UPDATE projects SET name = ?, specification = ?, messages = ?,
                             updated_at = CURRENT_TIMESTAMP WHERE id = ?""", (*values, project_id))
        if cursor.rowcount == 0:
            return jsonify(error="Project not found."), 404
    return jsonify(id=project_id)

@app.patch("/api/projects/<int:project_id>")
def rename_project(project_id):
    name = string(payload().get("name"), "project name")
    with closing(database()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT specification FROM projects WHERE id = ?", (project_id,)).fetchone()
        if row is None:
            return jsonify(error="Project not found."), 404
        project = json.loads(row["specification"])
        if project["name"] != name:
            archive_project(db, project_id)
        project["name"] = name
        db.execute("UPDATE projects SET name = ?, specification = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                   (name, json.dumps(project, ensure_ascii=False), project_id))
    return jsonify(id=project_id, name=name)

@app.post("/api/projects/<int:project_id>/duplicate")
def duplicate_project(project_id):
    data = payload()
    with closing(database()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT name, specification, messages FROM projects WHERE id = ?", (project_id,)).fetchone()
        if row is None:
            return jsonify(error="Project not found."), 404
        project = json.loads(row["specification"])
        name = string(data.get("name", row["name"][:72] + " (copy)"), "project name")
        project["name"] = name
        cursor = db.execute("INSERT INTO projects (name, specification, messages) VALUES (?, ?, ?)",
                            (name, json.dumps(project, ensure_ascii=False), row["messages"]))
    return jsonify(id=cursor.lastrowid, name=name), 201

@app.delete("/api/projects/<int:project_id>")
def delete_project(project_id):
    with closing(database()) as db, db:
        deleted = db.execute("DELETE FROM projects WHERE id = ?", (project_id,)).rowcount
    if not deleted:
        return jsonify(error="Project not found."), 404
    return jsonify(id=project_id)

def startup():
    port = int(os.getenv("ARCHAI_PORT", "5050"))
    lan = os.getenv("ARCHAI_LAN_HOST", "").strip()
    if not lan:
        return dict(host="127.0.0.1", port=port, debug=False)
    parsed = ip_address(lan)
    private_ranges = ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
    if not any(parsed in ip_network(network) for network in private_ranges):
        raise ValueError("ARCHAI_LAN_HOST must be a specific private IPv4 address on this PC.")
    files = []
    for key in ("ARCHAI_TLS_CERT", "ARCHAI_TLS_KEY"):
        path = (ROOT / os.getenv(key, "")).resolve()
        if not path.is_relative_to(ROOT) or not path.is_file():
            raise ValueError(f"Set {key} to a TLS file inside the project for private HTTPS access.")
        files.append(str(path))
    return dict(host=lan, port=port, debug=False, ssl_context=tuple(files))

if __name__ == "__main__":
    app.run(**startup())

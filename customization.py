"""Shared definitions for component settings and measured gate placement."""
from math import isfinite
import re
from uuid import uuid4

SIDES = ("North", "East", "South", "West")
MATERIALS = ("Steel", "Iron", "Aluminum", "Timber", "Stone", "Marble", "Concrete", "Cement", "Brick", "Plaster", "Glass", "Ceramic", "Fabric", "Composite")
GATE_STYLES = ("Modern horizontal", "Vertical slats", "Traditional decorative", "Arched",
               "Rectangular", "Geometric patterned", "Wooden", "Steel", "Decorative metal", "Glass and metal", "Custom")
FURNISHINGS = {
    "Chair": (.55, .55, .86), "Bed": (1.45, 2.0, .81), "Sofa": (1.85, .79, .82),
    "Table": (1.15, .70, .74), "Dining table": (1.50, .85, .74), "Office desk": (1.30, .61, .75),
    "Cupboard": (.85, .42, 1.4), "Wardrobe": (1.15, .60, 1.91), "Kitchen cabinet": (1.0, .61, .91),
    "Bathroom sink": (.58, .51, .86), "Outdoor seating": (1.10, .52, .84),
}
REFERENCE_ID = re.compile(r"[a-f0-9]{64}")
UID = re.compile(r"[a-f0-9]{12}")

class ComponentError(ValueError):
    pass

def metric(label, default, low, high):
    return dict(label=label, default=default, min=low, max=high, type="length")

def dropdown(label, default, *values):
    return dict(label=label, default=default, options=values, type="select")

def amount(label, default, low, high, *, integer=False):
    return dict(label=label, default=default, min=low, max=high, type="number", integer=integer)

def finishes(color, material, style, *styles):
    return dict(color=dict(label="Color", default=color, type="color"),
                material=dropdown("Material", material, *MATERIALS),
                style=dropdown("Design template", style, *styles))

SCHEMAS = {
    "gate": {**finishes("#344a40", "Steel", "Modern horizontal", *GATE_STYLES),
             "width": metric("Gate width", 3.2, .85, 9), "height": metric("Gate height", 1.72, .8, 4.5),
             "thickness": metric("Panel thickness", .075, .035, .25),
             "position": amount("Position along usable boundary (%)", 50, 0, 100),
             "shape": dropdown("Panel outline", "Rectangular", "Rectangular", "Arched", "Curved"),
             "surface": dropdown("Surface sheen", "Satin", "Matte", "Satin", "Gloss"),
             "mechanism": dropdown("Opening mechanism", "Swing", "Swing", "Sliding"),
             "panels": dropdown("Panels", "Double", "Single", "Double"),
             "panelShare": amount("Left panel width (%)", 50, 35, 65),
             "direction": dropdown("Opening direction", "Inward", "Inward", "Outward", "Left", "Right"),
             "pattern": dropdown("Decorative pattern", "None", "None", "Diamond", "Cross", "Sunburst"),
             "operation": dropdown("Opening style", "Automatic", "Automatic", "Manual")},
    "door": {**finishes("#91755b", "Timber", "Flush", "Flush", "Panelled", "Glazed"),
             "width": metric("Clear opening width", 1.02, .85, 2.5), "height": metric("Clear opening height", 2.1, 1.95, 3.5),
             "thickness": metric("Leaf thickness", .043, .025, .13),
             "shape": dropdown("Opening shape", "Rectangular", "Rectangular", "Arched"),
             "panels": dropdown("Door panels", "Single", "Single", "Double"),
             "mechanism": dropdown("Door mechanism", "Swing", "Swing", "Sliding"),
             "direction": dropdown("Swing direction", "Inward", "Inward", "Outward"),
             "offset": metric("Offset along the wall", 0, -10, 10)},
    "window": {**finishes("#9fc4c6", "Glass", "Mullion", "Mullion", "Picture", "Grid"),
               "width": metric("Window width", 1.22, .42, 4), "height": metric("Window height", 1.08, .38, 2.9),
               "sill": metric("Sill height", .94, .35, 2.4), "offset": metric("Offset along the wall", 0, -10, 10),
               "count": amount("Number of windows", 1, 1, 5, integer=True),
               "shape": dropdown("Window shape", "Rectangular", "Rectangular", "Arched"),
               "openingStyle": dropdown("Window sashes", "Fixed", "Fixed", "Casement", "Sliding"),
               "glazing": dropdown("Glass finish", "Clear", "Clear", "Frosted", "Tinted"),
               "frameWidth": metric("Frame face width", .055, .03, .12),
               "frameColor": dict(label="Frame color", default="#344a40", type="color"),
               "frameMaterial": dropdown("Frame material", "Steel", "Steel", "Iron", "Aluminum", "Timber")},
    "wall": {**finishes("#e9d8bc", "Stone", "Plain", "Plain", "Coursed", "Marble veins", "Tiles", "Wallpaper", "Reference texture"),
             "thickness": metric("Wall thickness", .14, .08, .36),
             "sheen": dropdown("Paint sheen", "Matte", "Matte", "Satin", "Semi-gloss", "Gloss", "Textured", "Decorative"),
             "primer": dropdown("Primer specification", "None", "None", "Water-based", "Bonding", "Masonry"),
             "baseCoats": amount("Base coats", 1, 0, 5, integer=True), "finishCoats": amount("Finish coats", 2, 0, 6, integer=True)},
    "flooring": {**finishes("#c7aa83", "Timber", "Boards", "Plain", "Boards", "Tiles", "Carpet"),
                 "thickness": metric("Slab thickness", .18, .11, .32), "tileSize": metric("Material repeat", .60, .20, 2)},
    "ceiling": {**finishes("#f0ebe2", "Plaster", "Simple", "Simple", "False ceiling", "Gypsum", "Recessed", "Decorative", "LED strip"),
                "drop": metric("Decorative drop", .14, .04, .35)},
    "accent": {**finishes("#a99a85", "Plaster", "Disabled", "Disabled", "Painted", "Wallpaper", "Coursed", "Marble veins"),
               "sheen": dropdown("Paint sheen", "Matte", "Matte", "Satin", "Semi-gloss", "Gloss", "Textured", "Decorative")},
    "roof": {**finishes("#62666a", "Concrete", "Plain", "Plain", "Standing seam", "Tiles"),
             "profile": dropdown("Roof shape", "Flat", "Flat", "Gabled", "Curved"),
             "rise": metric("Roof rise", 1.3, .3, 3.5),
             "seating": dropdown("Terrace seating", "None", "None", "Bench", "Table set"),
             "thickness": metric("Roof slab thickness", .18, .11, .35)},
    "stairs": {**finishes("#91755b", "Timber", "Straight", "Straight", "L-shaped", "U-shaped", "Spiral"),
               "width": metric("Clear width per flight", 1.42, 1.10, 2.0),
               "riser": metric("Maximum riser height", .195, .150, .215),
               "going": metric("Minimum tread depth", .24, .22, .36),
               "headroom": metric("Minimum landing headroom", 2.0, 1.95, 2.6),
               "thickness": metric("Tread thickness", .075, .045, .15)},
    "railing": {**finishes("#344a40", "Steel", "Solid", "Solid", "Vertical bars", "Glass infill"),
                "height": metric("Rail height", .96, .75, 1.4), "thickness": metric("Rail thickness", .07, .04, .20)},
    "balcony": {**finishes("#b4b3a6", "Concrete", "Plain", "Plain", "Tiles", "Boards"),
                "width": metric("Deck width", 3.3, 1.4, 8), "length": metric("Deck depth", 1.35, .8, 1.9),
                "offset": metric("Shift east along façade", 0, -15, 15)},
    "furniture": {**finishes("#91755b", "Timber", "Room set", "Room set", "Compact", "Minimal"),
                  "scale": amount("Size (%)", 100, 55, 110), "rotation": amount("Rotation (degrees)", 0, -90, 90),
                  "offsetX": metric("East/west shift", 0, -3, 3), "offsetZ": metric("North/south shift", 0, -3, 3)},
    "furnishing": {**finishes("#987760", "Timber", "Plain", "Plain", "Rounded edge", "Metal legs"),
                   "width": metric("Furniture width", .55, .25, 4), "length": metric("Furniture depth", .55, .25, 4),
                   "height": metric("Furniture height", .86, .25, 2.4),
                   "rotation": amount("Rotation (degrees)", 0, -180, 180),
                   "offsetX": metric("East/west shift", 0, -20, 20), "offsetZ": metric("North/south shift", 0, -25, 25)},
    "lighting": {**finishes("#f3edcd", "Steel", "Bar", "Bar", "Pendant", "Panel", "Wall sconce", "Decorative"),
                 "width": metric("Fixture width", .62, .16, 1.3),
                 "intensity": amount("Light intensity (%)", 65, 0, 150),
                 "offsetX": metric("East/west shift", 0, -3, 3), "offsetZ": metric("North/south shift", 0, -3, 3)},
    "garden": {**finishes("#a4ad82", "Stone", "Trees", "Trees", "Planters", "Lawn"),
               "width": metric("Garden width", 4.2, .65, 40), "length": metric("Garden depth", 1.7, .65, 1.85),
               "height": metric("Plant height", 1.2, .25, 3.5), "offset": metric("Shift east", 0, -1, 100),
               "seating": dropdown("Garden seating", "None", "None", "Bench", "Table set")},
    "parking": {**finishes("#b4b3a6", "Concrete", "Marked bays", "Marked bays", "Pavers", "Plain"),
                "width": metric("Bay length across the lane", 4.95, 2.4, 4.95),
                "length": metric("Bay width along the lane", 2.35, 1.7, 4),
                "offset": metric("Shift along lane", 0, -.5, 80), "height": metric("Covered garage clearance", 2.60, 2.1, 4.5)},
    "boundary": {**finishes("#e9d8bc", "Stone", "Plain", "Plain", "Coursed", "Marble veins"),
                 "height": metric("Wall height", .82, .45, 3.3), "thickness": metric("Wall thickness", .14, .08, .35)},
    "pathway": {**finishes("#b4b3a6", "Concrete", "Plain", "Plain", "Pavers", "Tiles"),
                "width": metric("Pedestrian path width", .58, .42, .85)},
}

def component_values(kind, raw):
    if not isinstance(raw, dict):
        raise ComponentError("Component settings must be an object.")
    schema = SCHEMAS[kind]
    result = {}
    for key, value in raw.items():
        if key == "reference":
            if not isinstance(value, str) or not REFERENCE_ID.fullmatch(value):
                raise ComponentError("Choose a valid reference image.")
        elif key not in schema:
            raise ComponentError(f"Unknown {kind} setting.")
        else:
            field = schema[key]
            if field["type"] in ("length", "number"):
                if (type(value) not in (int, float) or not field["min"] <= value <= field["max"]
                        or not isfinite(value) or field.get("integer") and int(value) != value):
                    raise ComponentError(f"{field['label']} must be between {field['min']} and {field['max']}.")
                value = int(value) if field.get("integer") else round(value, 3)
            elif field["type"] == "color":
                if not isinstance(value, str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", value):
                    raise ComponentError("Use a six-digit hex color.")
            elif not isinstance(value, str) or value not in field["options"]:
                raise ComponentError(f"Choose a valid {field['label'].lower()}.")
        result[key] = value
    return result

def new_uid(value, seen):
    if value is None:
        value = uuid4().hex[:12]
    if not isinstance(value, str) or not UID.fullmatch(value) or value in seen:
        raise ComponentError("The project has a duplicated or invalid component identifier.")
    seen.add(value)
    return value

def component_id(uid, kind):
    return f"{uid}:{kind}"

STATIC_KINDS = {"gate": "gate", "facade": "wall", "main-door": "door", "exit-door": "door", "rear-door": "door", "service-door": "door",
                "roof": "roof", "stairs": "stairs", "boundary": "boundary", "parking": "parking", "garden": "garden",
                "outdoor-light": "lighting", "pathway": "pathway"}

def read_customizations(raw, spec):
    custom = raw.get("customizations", {})
    if not isinstance(custom, dict) or len(custom) > 1400:
        raise ComponentError("Component customizations must be an object.")
    keys = dict(STATIC_KINDS)
    for floor in spec["floors"]:
        for suffix, kind in (("wall", "wall"), ("flooring", "flooring"), ("railing", "railing"), ("balcony", "balcony"), ("balcony-door", "door")):
            keys[component_id(floor["uid"], suffix)] = kind
        for room in floor["rooms"]:
            for kind in ("door", "window", "furniture", "lighting", "ceiling", "accent"):
                keys[component_id(room["uid"], kind)] = kind
            for item in room["items"]:
                keys[component_id(item["uid"], "furnishing")] = "furnishing"
    # Deleted floors and rooms cannot transfer their edits to later additions.
    return {key: component_values(keys[key], value) for key, value in custom.items() if key in keys}

class Components:
    def __init__(self, spec):
        self.spec = spec
        self.items = {}

    def add(self, id_, kind, name, position=None, **defaults):
        settings = {key: field["default"] for key, field in SCHEMAS[kind].items()}
        settings.update(defaults)
        overrides = self.spec["customizations"].get(id_, {})
        settings.update(overrides)
        if kind == "gate" and settings["style"] == "Arched" and "shape" not in overrides:
            settings["shape"] = "Arched"
        self.items[id_] = dict(id=id_, kind=kind, name=name, position=position, settings=settings)
        return settings

def measured_gate(spec, config, footprint, parking):
    plot = spec["plot"]
    side = spec["gate"]
    roads = spec["roads"]
    if roads and side not in roads:
        raise ComponentError(f"The {side.lower()} boundary is not marked as road-facing.")
    horizontal = side in ("North", "South")
    edge = plot["width"] if horizontal else plot["length"]
    width = config["width"]
    post = max(.18, config["thickness"] * 2)
    margin = width / 2 + post + .12
    if 2 * margin > edge:
        raise ComponentError("The gate and its support posts do not fit along this boundary.")
    fraction = config["position"] / 100
    if side in ("North", "East"):
        fraction = 1 - fraction
    center = margin + (edge - 2 * margin) * fraction
    start, end = center - width / 2, center + width / 2
    inside = {"North": [0, 1], "South": [0, -1], "West": [1, 0], "East": [-1, 0]}[side]
    x = center if horizontal else plot["width"] if side == "East" else 0
    z = center if not horizontal else plot["length"] if side == "South" else 0
    clear_left = start - post
    clear_right = edge - end - post
    local_left, local_right = ((clear_right, clear_left) if side in ("North", "East") else (clear_left, clear_right))
    mechanism = config["mechanism"]
    direction = config["direction"]
    left_panel = width * config["panelShare"] / 100
    right_panel = width - left_panel
    if mechanism == "Sliding":
        if direction not in ("Left", "Right"):
            direction = "Left" if local_left >= local_right else "Right"
        if config["panels"] == "Double":
            if local_left < left_panel or local_right < right_panel:
                raise ComponentError("This double sliding gate needs room for a panel on each side.")
        elif (local_left if direction == "Left" else local_right) < width:
            raise ComponentError("The sliding panel needs more clearance in its opening direction.")
    else:
        if direction not in ("Inward", "Outward"):
            direction = "Inward"
        reach = max(left_panel, right_panel) if config["panels"] == "Double" else width
        depth = {"North": footprint["z"], "South": plot["length"] - footprint["z"] - footprint["length"],
                 "West": footprint["x"], "East": plot["width"] - footprint["x"] - footprint["width"]}[side]
        face_start = footprint["x"] if horizontal else footprint["z"]
        face_end = face_start + (footprint["width"] if horizontal else footprint["length"])
        if direction == "Inward" and reach + .08 > depth and start < face_end and end > face_start:
            if "direction" in spec["customizations"].get("gate", {}):
                raise ComponentError("The inward swing intersects the building setback. Choose narrower panels, slide, or swing outward.")
            direction = "Outward"
    warnings = []
    if not roads:
        warnings.append("Road access is unverified. Mark the road-facing boundaries in the gate editor.")
    if direction == "Outward":
        warnings.append("Verify clearance outside the plot before using the outward swing.")
    if parking:
        left_edge = parking[0]["x"]
        connected = side == "East" or side in ("North", "South") and end >= left_edge + 2.4
        if width < 2.4 or not connected:
            warnings.append("The gate provides pedestrian access. A direct vehicle route to the parking lane needs verification.")
        if side == "East" and direction == "Inward" and any(start < p["z"] + p["length"] and end > p["z"] for p in parking):
            warnings.append("The inward swing overlaps a parking bay. Keep that bay clear while opening.")
    return dict(side=side, x=round(x, 4), z=round(z, 4), start=round(start, 4), end=round(end, 4),
                inward=inside, horizontal=horizontal, direction=direction, post=post, warnings=warnings)

def entrance_connection(gate, entrance, entrance_side, plot):
    """Route a conceptual pedestrian connection around the building setbacks."""
    inset = .49
    w, d = plot["width"], plot["length"]
    width, depth = w - 2 * inset, d - 2 * inset
    perimeter = 2 * (width + depth)
    corners = [(0, [inset, inset]), (width, [w - inset, inset]),
               (width + depth, [w - inset, d - inset]), (2 * width + depth, [inset, d - inset])]

    def project(side, x, z):
        x, z = min(w - inset, max(inset, x)), min(d - inset, max(inset, z))
        return {"North": (x - inset, [x, inset]), "East": (width + z - inset, [w - inset, z]),
                "South": (width + depth + w - inset - x, [x, d - inset]),
                "West": (2 * width + depth + d - inset - z, [inset, z])}[side]

    start, a = project(gate["side"], gate["x"], gate["z"])
    end, b = project(entrance_side, *entrance[:2])
    clockwise = (end - start) % perimeter
    if clockwise <= perimeter / 2:
        path = [point for distance, point in sorted(((s - start) % perimeter, p) for s, p in corners)
                if 0 < distance < clockwise]
    else:
        path = [point for distance, point in sorted(((start - s) % perimeter, p) for s, p in corners)
                if 0 < distance < perimeter - clockwise]
    return [[gate["x"], gate["z"]], a, *path, b, entrance[:2]]

"""Architectural component slots for the existing bilingual design assistant."""
import re

from customization import ComponentError, SCHEMAS, STATIC_KINDS, component_id

UNIT = r"feet|foot|ft|inches|inch|in|meters?|metres?|m|\"|'"
NUM = r"-?\d+(?:\.\d+)?"
DIMENSIONS = {"width": "width|wide", "height": "height|high|tall", "thickness": "thickness|thick",
              "length": "length|long|depth|deep", "offset": "offset|shift", "sill": "sill(?: height)?"}

def contains(text, pattern):
    return re.search(r"\b(?:" + pattern + r")\b", text)

def dimensions(text, schema):
    result = {}
    for key, words in DIMENSIONS.items():
        if key not in schema:
            continue
        match = re.search(rf"(?<![\w.])({NUM})\s*({UNIT})?\s+(?:{words})\b", text)
        if not match:
            match = re.search(rf"\b(?:{words})\b\s*(?:to|of|is|ki|=|:)?\s*({NUM})\s*({UNIT})?", text)
        if match:
            value, unit = match.groups()
            factor = .3048 if unit in ("feet", "foot", "ft", "'") else .0254 if unit in ("inch", "inches", "in", '"') else 1
            result[key] = round(float(value) * factor, 3)
    return result

def kind_for(id_):
    if not isinstance(id_, str):
        return None
    suffix = id_.partition(":")[2]
    return STATIC_KINDS.get(id_) or ("door" if suffix == "balcony-door" else suffix if suffix in SCHEMAS else None)

def apply_component(source, spec, floor, room, side, colors, resolve=None, selected=None):
    state = spec["customizations"]
    image = contains(source, "reference image|reference photo|uploaded image|uploaded reference|sketch|tasveer")
    target = None
    for pattern, id_ in (
        ("gate", "gate"), ("boundary walls?|fence", "boundary"), ("main door|entrance door|exterior door", "main-door"),
        ("exterior walls?|facade|façade", "facade"), ("roof|rooftop", "roof"), ("stairs", "stairs"),
        ("garden", "garden"), ("parking", "parking"), ("balcony railings?|railings?", component_id(floor["uid"], "railing")),
        ("interior walls?", component_id(floor["uid"], "wall")), ("flooring|floor finish", component_id(floor["uid"], "flooring"))):
        if contains(source, pattern):
            target = id_
            break
    if target is None and room:
        for pattern, suffix in (("windows?", "window"), ("doors?", "door"), ("furniture", "furniture"), ("lighting|fixture", "lighting")):
            if contains(source, pattern):
                target = component_id(room["uid"], suffix)
                break
    if target is None and image:
        target = selected if kind_for(selected) and state.get(selected, {}).get("reference") else next(
            (id_ for id_, data in reversed(list(state.items())) if data.get("reference")), None)
        if target is None:
            raise ComponentError("Upload and attach a reference image to a component first.")
    if target is None:
        return None
    kind = kind_for(target)
    schema = SCHEMAS[kind]
    changes = dimensions(source, schema)
    shade = re.search(r"#[a-f0-9]{6}\b", source)
    palette = {"matte black": "#191c1a", **colors}
    if shade:
        changes["color"] = shade[0]
    else:
        for name in sorted(palette, key=len, reverse=True):
            if contains(source, re.escape(name)):
                changes["color"] = palette[name]
                break
    for prop in ("material", "style", "shape", "profile", "pattern", "mechanism", "panels", "operation", "surface"):
        if prop not in schema:
            continue
        match = next((v for v in sorted(schema[prop]["options"], key=len, reverse=True)
                      if contains(source, re.escape(v.lower()))), None)
        if match:
            changes[prop] = match
    if kind == "gate":
        if contains(source, "horizontal"):
            changes["style"] = "Modern horizontal"
        if contains(source, "vertical"):
            changes["style"] = "Vertical slats"
        motion = re.search(r"\b(?:slides?|sliding|opens?|opening|swing)\s+(?:to the\s+)?(left|right|inward|outward)\b", source)
        if motion:
            changes["direction"] = motion[1].title()
        position = re.search(r"\b(?:at|position|to)\s+(?:the\s+)?(\d+(?:\.\d+)?)\s*(?:%|percent)", source)
        if position:
            changes["position"] = float(position[1])
        elif not motion:
            placement = next((value for name, value in (("left|baen|bayein", 20), ("center|centre|darmiyan", 50),
                              ("right|daen|dayein", 80)) if contains(source, name)), None)
            if placement is not None:
                changes["position"] = placement
        if side:
            spec["gate"] = side
    if kind == "window" and room:
        count = re.search(r"\b(\d+)\s+(?:large\s+|small\s+)?windows?\b", source)
        if count:
            changes["count"] = int(count[1])
            if not 1 <= changes["count"] <= 5:
                raise ComponentError("Choose between 1 and 5 windows per room.")
        if contains(source, "large"):
            n = changes.get("count", 1)
            changes["width"] = min(1.6, round((room["length"] - .22 * (n - 1) - .24) / n, 3))
            changes["height"] = 1.25
        if changes:
            room["window"] = True
    if kind in ("wall", "boundary") and changes.get("material") == "Marble":
        changes["style"] = "Marble veins"
    if kind == "stairs" and changes and side in ("West", "East"):
        spec["stairs"] = side
    if kind == "roof" and changes.get("profile") in ("Gabled", "Curved") and contains(source, "closed|close"):
        spec["rooftop"] = "Closed"
    if kind == "furniture" and room:
        rotate = re.search(r"\b(?:rotate|rotation)\s*(?:to|by)?\s*(-?\d+(?:\.\d+)?)", source)
        if rotate:
            changes["rotation"] = float(rotate[1])
        if changes:
            room["furniture"] = True
    if image:
        reference = state.get(target, {}).get("reference")
        if not reference or resolve is None:
            raise ComponentError("Upload and attach the image to this component first.")
        changes.update(resolve(reference, kind))
    if not changes and not (kind == "gate" and side):
        return None
    if changes:
        state.setdefault(target, {}).update(changes)
    return "Updated the " + {"gate": "main gate", "wall": "wall finish", "stairs": "staircase",
                             "boundary": "boundary walls"}.get(kind, kind) + " settings."

"""Offline bilingual intent classification and grounded architectural slot extraction."""
from collections import Counter, defaultdict
from copy import deepcopy
from math import log
import re

from customization import SCHEMAS, component_id, new_uid
from design import DesignError, KINDS, LIGHTING, MATERIALS, ROOMS, SIDES, STYLES, new_floor, new_room
from plot_config import area_m2, suggestions

EXAMPLES = {
    "floors": ("add another floor", "make a three storey building", "set the number of floors",
               "remove the top floor", "ek aur manzil banao", "teen manzilein chahiye"),
    "rooms": ("add bedrooms and a kitchen", "remove a bathroom", "need two offices on ground floor",
              "add three meeting rooms", "do kamray chahiye", "pehli manzil par do bedroom bana do"),
    "dimensions": ("increase the bedroom size", "resize bedroom to 5 by 4 meters", "set the office height to 3 m",
                   "kamray ka size bara karo", "bathroom ki lambai 4 meter aur chorai 3 meter"),
    "access": ("move the gate south", "put the entrance on the east side", "change the staircase position",
               "add elevator", "add emergency exit", "darwaza janub mein rakho", "seedhian maghrib ki taraf"),
    "finish": ("change the exterior design", "make interior walls sage green", "add warm lighting",
               "use timber floors", "bahar ka rang safed karo", "andar ki deewar neeli karo"),
    "outdoors": ("add a balcony to the second floor", "add two parking spaces", "add a garden",
                 "set rooftop to terrace", "chhat par bagh banao", "do gari ki parking chahiye"),
    "plot": ("plot is 20 by 30 meters", "plot width is 20 meters", "zameen bees by tees meter"),
    "kind": ("make this an apartment building", "residential type", "commercial kar do", "make it mixed use"),
    "help": ("hello", "what can you do", "help with a design", "salam", "kaise ho", "madad chahiye"),
}
ALIASES = {
    "manzilon": "floors", "manzilein": "floors", "manzil": "floor", "storeys": "floors", "storey": "floor",
    "zameen": "plot", "sehan": "garden", "bagh": "garden", "chhat": "rooftop", "lift": "elevator",
    "seedhiyan": "stairs", "seedhian": "stairs", "seeri": "stairs", "staircase": "stairs",
    "darwaza": "gate", "darwazay": "doors", "khirki": "window", "khirkiyan": "windows",
    "kamra": "bedroom", "kamray": "bedrooms", "daftar": "office", "rasoi": "kitchen",
    "ghusal khana": "bathroom", "bawarchi khana": "kitchen", "rehayshi": "residential",
    "shumal": "north", "janub": "south", "mashriq": "east", "maghrib": "west",
    "neeche": "ground", "pehli": "first", "pehlii": "first", "doosri": "second", "dusri": "second",
    "lambai": "length", "chorai": "width", "chaurai": "width", "unchai": "height",
    "deewar": "wall", "rang": "color", "andar": "interior", "bahar": "exterior",
    "safed": "white", "neela": "blue", "neeli": "blue", "hara": "green", "haray": "green",
    "bhura": "brown", "gari": "car", "barha": "increase", "bara": "increase", "chota": "decrease",
    "hata do": "remove", "nikaal do": "remove", "badal do": "change", "aur": "and",
    "bana do": "add", "banao": "add", "lagao": "add", "rakho": "set", "chahiye": "need",
    "dikhao": "show", "makaan": "house", "ghar": "house", "rasoee": "kitchen", "drawingroom": "drawing room",
    "dining area": "dining room", "shift karo": "move", "le jao": "move", "milao": "combine",
    "garage": "parking", "chalayein": "start", "single": "1", "double": "2", "triple": "3",
    "ek": "1", "aik": "1", "do": "2", "teen": "3", "char": "4", "chaar": "4",
    "paanch": "5", "che": "6", "das": "10", "bees": "20", "tees": "30",
    "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6",
}
COLORS = {
    "sage green": "#a0af92", "navy blue": "#243d58", "warm white": "#f6efe2",
    "white": "#f9f8f2", "cream": "#f1e7d8", "black": "#282a29", "green": "#659472",
    "blue": "#7c9fc5", "gray": "#a5a6a7", "grey": "#a5a6a7", "pink": "#edc5ce",
    "red": "#b95043", "brown": "#8f6950", "beige": "#dfc8a8", "terracotta": "#ba755d",
}
STYLE_COLORS = {"modern": ("Concrete", "#deded7"), "minimalist": ("Plaster", "#f9f8f2"),
                "traditional": ("Brick", "#b28168"), "rustic": ("Timber", "#bc9776")}
NUM = r"\d+(?:\.\d+)?"
UNIT = r"millimeters?|millimetres?|centimeters?|centimetres?|meters?|metres?|feet|foot|ft|inches|inch|mm|cm|in|m|['\"]"
AREA_UNITS = {"marla": "marla", "kanal": "kanal", "killa": "killa", "acre": "acre",
              "square feet": "ft2", "ft²": "ft2", "square meters": "m2", "m²": "m2", "square yards": "yd2"}
HELP = ("Tell me the building type, plot dimensions, or what to change. Try “Add a bedroom to the first floor”, "
        "“Ground floor kitchen size 4 x 5”, or “Main gate janub mein rakho”. "
        "You can combine requests with semicolons.")

def normalize(text):
    text = text.lower().replace("×", " x ").replace("–", "-")
    for word in sorted(ALIASES, key=len, reverse=True):
        text = re.sub(r"\b" + re.escape(word) + r"\b", ALIASES[word], text)
    return re.sub(r"\s+", " ", text).strip()

def grams(text):
    words = re.findall(r"[a-z]+|\d+", normalize(text))
    return [gram for word in words for gram in (word, *(word[i:i + 3] for i in range(len(word) - 2)))]

def train():
    counts, vocabulary = defaultdict(Counter), set()
    for label, examples in EXAMPLES.items():
        for example in examples:
            features = grams(example)
            counts[label].update(features)
            vocabulary.update(features)
    return counts, vocabulary

COUNTS, VOCABULARY = train()

def classify(text):
    features = [g for g in grams(text) if g in VOCABULARY]
    if not features:
        return "help"
    return max(COUNTS, key=lambda label: sum(log((COUNTS[label][g] + 1) /
               (sum(COUNTS[label].values()) + len(VOCABULARY))) for g in features))

def contains(text, pattern):
    return re.search(r"\b(?:" + pattern + r")\b", text)

def find_floor(text, active, floors):
    names = ("ground", "first", "second", "third", "fourth", "fifth")
    offset = int(bool(floors[0].get("belowGrade")))
    if contains(text, "basement"):
        return (0 if offset else len(floors)), True
    for index, tag in enumerate(names):
        if contains(text, tag + r"\s+floor|floor\s+" + tag):
            return min(len(floors), index + offset), True
    numbered = re.search(r"\bfloor\s+#?(\d+)(?![\d.])", text)
    if numbered:
        return min(len(floors), max(0, int(numbered[1]) - 1) + offset), True
    return max(0, min(active, len(floors) - 1)), False

def dimensions(text):
    def metric(value, unit):
        factor = .3048 if unit in ("feet", "foot", "ft", "'") else .0254 if unit in ("inches", "inch", "in", '"') else 1
        if unit and (unit == "mm" or unit.startswith("milli")):
            factor = .001
        elif unit and (unit == "cm" or unit.startswith("centi")):
            factor = .01
        return round(float(value) * factor, 4)
    triple = re.search(rf"\b({NUM})\s*({UNIT})?\s*(?:x|by)\s*({NUM})\s*({UNIT})?(?:\s*(?:x|by)\s*({NUM})\s*({UNIT})?)?", text)
    if triple:
        a, u, b, v, c, w = triple.groups()
        shared = w or v or u or "m"
        return {axis: metric(value, unit or shared) for axis, value, unit in
                (("width", a, u), ("length", b, v), ("height", c, w)) if value is not None}
    result = {}
    for axis in ("width", "length", "height"):
        match = re.search(rf"\b{axis}\b\s*(?:to|by|of|is|ki|=|:)?\s*({NUM})\s*({UNIT})?|({NUM})\s*({UNIT})?\s*\b{axis}\b", text)
        if match:
            result[axis] = metric(match[1] or match[3], match[2] or match[4])
    return result

def room_types(text):
    matches = []
    for kind in sorted(ROOMS, key=len, reverse=True):
        regex = r"\b(?:(\d+)\s+)?(" + re.escape(kind.lower()) + r"s?)\b"
        for match in re.finditer(regex, text):
            if not any(start <= match.start(2) < end for start, end, _, _ in matches):
                matches.append((match.start(2), match.end(2), kind, match.group(1)))
    return sorted(matches)

def find_room(text, rooms, kind):
    candidates = [room for room in rooms if room["kind"] == kind]
    specific = re.search(re.escape(kind.lower()) + r"\s+(\d+)\b(?!\s*(?:x|by))", text)
    if specific and 0 < int(specific[1]) <= len(candidates):
        return candidates[int(specific[1]) - 1]
    custom = next((r for r in candidates if r["name"].lower() != kind.lower()
                   and contains(text, re.escape(r["name"].lower()))), None)
    if custom:
        return custom
    if not candidates:
        raise DesignError(f"There is no {kind.lower()} on the selected floor. Which floor or room should I use?")
    if len(candidates) > 1:
        choices = ", ".join(f"{index + 1}. {room['name']}" for index, room in enumerate(candidates))
        raise DesignError(f"Which {kind.lower()} on this floor? {choices}. Reply with a name or room number.")
    return candidates[0]

def sized_values(source, room, supplied):
    shrinking = bool(contains(source, "reduce|decrease|smaller|shorten|narrow|kam"))
    growing = bool(contains(source, "increase|extend|larger|bigger|widen|longer|raise"))
    axis = next((key for key in ("width", "length", "height") if key in room and contains(source, key)), None)
    if not supplied and axis and (shrinking or growing):
        return {axis: round(room[axis] * (.9 if shrinking else 1.1), 4)}
    if len(supplied) > 1:
        return supplied
    if supplied and (shrinking or growing) and not re.search(r"\b(?:to|tak)\s+\d", source):
        return {key: round(room[key] + (-value if shrinking else value), 4) for key, value in supplied.items()}
    return supplied


def apply(text, spec, active, resolve_reference=None, selected=None):
    from component_nlp import apply_component
    source = normalize(text).replace("-floor", " floor")
    for original, replacement in (("chaura", "wide"), ("chora", "wide"), ("ooncha", "high"), ("uncha", "high"),
                                  ("khirkiyan", "windows"), ("steel ka", "steel")):
        source = re.sub(r"\b" + original + r"\b", replacement, source)
    intent = classify(source)
    floors = spec["floors"]
    floor_index, explicit_floor = find_floor(source, active, floors)
    side = next((s for s in SIDES if contains(source, s.lower())), None)
    remove = bool(contains(source, "remove|disable|no|without|delete|off"))
    add = bool(contains(source, "add|another|new|enable|need|want|make|create"))
    size = dimensions(source)
    types = room_types(source)
    if not types and floor_index < len(floors):
        custom = [room for room in floors[floor_index]["rooms"] if contains(source, re.escape(room["name"].lower()))]
        if len(custom) == 1:
            types = [(0, len(custom[0]["name"]), custom[0]["kind"], None)]
    targeted_room = None
    current_floor = floors[min(floor_index, len(floors) - 1)]
    if contains(source, "exterior|facade|façade") and contains(source, "stone|pathar") and contains(source, "wood|timber|lakri"):
        spec["exteriorStyle"] = "Modern"
        spec["customizations"].setdefault("facade", {}).update(material="Stone", color="#b5a58f", style="Plain")
        return "Applied a coordinated stone facade with timber accents and dark metal detailing."
    if types and floor_index < len(floors) and contains(source, "windows?|doors?|furniture|lighting|fixture"):
        targeted_room = find_room(source, current_floor["rooms"], types[0][2])
    if contains(source, "parking") and contains(source, "width|length|height") and contains(source, "increase|reduce|decrease|larger|smaller"):
        if not spec["parking"]:
            raise DesignError("Add a parking bay before changing its dimensions.")
        actual = {key: SCHEMAS["parking"][key]["default"] for key in ("width", "length", "height")}
        actual.update(spec["customizations"].get("parking", {}))
        changes = sized_values(source, actual, size)
        spec["customizations"].setdefault("parking", {}).update(changes)
        return "Updated the measured parking bay."
    if contains(source, "exterior") and contains(source, "stone|pathar"):
        spec["exteriorMaterial"] = "Stone"
        spec["customizations"].setdefault("facade", {})["material"] = "Stone"
        return "Applied stone to the exterior walls."
    if targeted_room and targeted_room["kind"] in ("Bedroom", "Master bedroom") and contains(source, "furniture"):
        raise DesignError("Bedrooms are kept unfurnished. You can still edit the bedroom dimensions, openings and finishes.")
    reply = apply_component(source, spec, current_floor, targeted_room, side, COLORS, resolve_reference, selected)
    if reply:
        return reply
    if contains(source, "basement") and not types and not contains(source, "parking|ramp"):
        exists = floors[0].get("belowGrade")
        if remove and exists:
            floors.pop(0)
            spec["basementAccess"]["enabled"] = False
            return "Removed the basement and its vehicle access."
        if add and not exists:
            floors.insert(0, new_floor(-1, spec["kind"]))
            return "Added a basement with storage and a utility room. The solver checks its aligned stair access."
    if contains(source, "basement") and contains(source, "parking|ramp"):
        if not floors[0].get("belowGrade"):
            raise DesignError("Add a basement first.")
        access = spec["basementAccess"]
        access["enabled"] = not remove
        if side in ("North", "South"):
            access["side"] = side
        if "width" in size:
            access["width"] = size["width"]
        count = re.search(r"\b(\d+)\s*[- ]?\s*cars?\b", source)
        if count:
            access["capacity"] = int(count[1])
        return "Updated the conceptual basement vehicle ramp."
    if contains(source, "plot"):
        plot_size = {key: value for key, value in size.items() if key in ("width", "length")}
        unit_pattern = "|".join(AREA_UNITS)
        area = re.search(rf"\b({NUM})\s*({unit_pattern})(?:s)?\b", source)
        if area:
            plot = spec["plot"]
            unit = AREA_UNITS[area[2]]
            total = area_m2(float(area[1]), unit, plot["marlaSqft"], plot["marlaPerKanal"])
            if not plot_size:
                standard = suggestions(total)[1]
                plot_size.update(width=standard["width"], length=standard["length"])
            elif len(plot_size) == 1:
                known, value = next(iter(plot_size.items()))
                if value <= 0:
                    raise DesignError("Enter a positive plot dimension.")
                plot_size["length" if known == "width" else "width"] = total / value
            elif abs(plot_size["width"] * plot_size["length"] - total) > total * .0005:
                raise DesignError("The stated area differs from width × length. Which value should I use?")
            plot_size["areaUnit"] = unit
        orientation = re.search(rf"\b(?:orientation|bearing)\s*(?:to|is|:)?\s*({NUM})", source)
        if orientation:
            plot_size["orientation"] = float(orientation[1])
        if not plot_size:
            raise DesignError("What are the plot width and length in metres? Try “plot 22 x 26 m”.")
        spec["plot"].update(plot_size)
        plot = spec["plot"]
        return f"Plot dimensions are {plot['width']:.2f} m wide by {plot['length']:.2f} m long."
    floor_count = re.search(r"\b(\d+)\s+(?:new\s+|more\s+)?floors?\b", source)
    buildings = {"mixed use": "Mixed-use", "house": "Residential", **{kind.lower(): kind for kind in KINDS}}
    for token, kind in buildings.items():
        if contains(source, token) and (intent == "kind" or contains(source, "building|type|project")
                                        or source == token or floor_count and contains(source, "make|build|want|need|house")):
            spec["kind"] = kind
            if not floor_count or explicit_floor:
                return f"Set the building type to {kind.lower()}. The current rooms are still editable."
            break
    if contains(source, "floors?") and not explicit_floor and (not types or floor_count) and (
            floor_count or contains(source, "another floor|add floor|new floor|remove.*floor|delete.*floor|ek floor")):
        count = int(floor_count[1]) if floor_count else 1
        offset = int(bool(floors[0].get("belowGrade")))
        above = len(floors) - offset
        target = above - count if remove else above + count if (
            contains(source, "add|another|more|new")) else count
        if not 1 <= target <= 12:
            raise DesignError("Choose between 1 and 12 storeys.")
        del floors[target + offset:]
        for index in range(len(floors) - offset, target):
            floors.append(new_floor(index, spec["kind"]))
        return f"The project now has {target} storey{'s' if target != 1 else ''}."
    if floor_index >= len(floors) and not contains(source, "gate|entrance|stairs|exit|rooftop"):
        raise DesignError("That storey does not exist yet. Add it first.")
    floor = floors[min(floor_index, len(floors) - 1)]
    label = floor["name"]
    if contains(source, "dining table|dining seats") and (count := re.search(r"\b(\d+)\s+(?:people|seats?|chairs?)\b", source)):
        room = find_room(source, floor["rooms"], "Dining room")
        room["diningSeats"] = int(count[1])
        return f"Set the dining table on {label} to {count[1]} seats."
    if types and contains(source, "false ceiling|strip ceiling|recessed ceiling|gypsum ceiling"):
        room = find_room(source, floor["rooms"], types[0][2])
        if not room.get("uid"):
            room["uid"] = new_uid(None, {r["uid"] for f in floors for r in f["rooms"] if r.get("uid")})
        style = next(value for value in ("False ceiling", "Recessed", "Gypsum", "LED strip")
                     if value.split()[0].lower() in source or value == "LED strip")
        spec["customizations"].setdefault(component_id(room["uid"], "ceiling"), {})["style"] = style
        return f"Updated the ceiling in {room['name']}."
    if contains(source, "combine|merge") and contains(source, "kitchen") and contains(source, "dining room"):
        kitchen = find_room(source, floor["rooms"], "Kitchen")
        dining = find_room(source, floor["rooms"], "Dining room")
        kitchen.update(name="Open kitchen and dining", openUse="Kitchen and dining")
        floor["rooms"].remove(dining)
        return f"Combined the kitchen and dining room on {label} using the kitchen footprint."
    if types and contains(source, "move|position|placement|relocate|shift") and not contains(source, "gate|door|window|stairs"):
        if not side and not contains(source, "auto|automatic"):
            raise DesignError("Where should the room go? Choose north, south, east, west, or automatic placement.")
        room = find_room(source, floor["rooms"], types[0][2])
        part = re.search(r"\b(left|center|centre|right)\b", source)
        room["placement"] = (side + " " + part[1].replace("centre", "center").title()
                             if side and part else side or "Auto")
        return f"Updated {room['name']} placement on {label}."
    if contains(source, "gate|entrance|stairs|emergency exit|exit"):
        key = "stairs" if contains(source, "stairs") else "exit" if contains(source, "exit") else (
            "entrance" if contains(source, "entrance") else "gate")
        if key == "entrance" and contains(source, "service|rear"):
            if not side and not remove:
                raise DesignError("Which boundary should the separate entrance use?")
            key = "serviceEntrance" if contains(source, "service") else "rearEntrance"
            spec[key] = "None" if remove else side
            return "Updated the separate entrance."
        if key == "entrance" and side is None and contains(source, "right|left|daen|baen"):
            right = {"North": "West", "East": "North", "South": "East", "West": "South"}
            forward = spec["front"]
            side = right[forward] if contains(source, "right|daen") else next(k for k, v in right.items() if v == forward)
        if side is None and not (key == "exit" and remove):
            options = "east or west" if key == "stairs" else "north, east, south, or west"
            raise DesignError(f"Which side should the {key} use? Choose {options}.")
        if key == "stairs" and side not in ("West", "East"):
            raise DesignError("The aligned stair core can move to the west or east side of the corridor.")
        if key == "exit":
            spec["emergency"] = not remove
        if side:
            spec[key] = side
        return f"Updated the {key} settings."
    if contains(source, "corridor|hallway"):
        match = re.search(NUM, re.sub(r"\bfloor\s+\d+", "", source))
        if not match:
            raise DesignError("How wide should the corridor be in metres?")
        spec["corridor"] = size.get("width", float(match[0]))
        return "Updated the shared corridor width."
    if contains(source, "elevator"):
        spec["elevator"] = not remove
        return "Updated the aligned elevator."
    if contains(source, "parking"):
        count = re.search(r"\b(\d+)\s*(?:car|parking|spaces?)|\bparking\s*(?:for)?\s*(\d+)", source)
        spec["parking"] = 0 if remove else int(count[1] or count[2]) if count else 1
        return f"Set parking to {spec['parking']} space(s)."
    if contains(source, "rooftop|roof"):
        spec["rooftop"] = "Closed" if remove or contains(source, "closed") else (
            "Garden" if contains(source, "garden") else "Terrace")
        return f"Set the rooftop to {spec['rooftop'].lower()}."
    if contains(source, "balcony|balconies|terrace"):
        floor["balcony"] = not remove
        return f"Updated the balcony on {label}."
    if contains(source, "garden"):
        spec["garden"] = not remove
        return "Updated the outdoor garden."
    if contains(source, "windows?|doors?|furniture"):
        key = "window" if contains(source, "windows?") else "door" if contains(source, "doors?") else "furniture"
        if types:
            targets = [find_room(source, floor["rooms"], types[0][2])]
        else:
            targets = floor["rooms"]
        for room in targets:
            if key != "furniture" or room["kind"] not in ("Bedroom", "Master bedroom"):
                room[key] = not remove
        return f"Updated {key} settings on {label}."
    if types and (size or contains(source, "resize|increase|decrease|reduce|larger|smaller|size|dimensions")):
        room = find_room(source, floor["rooms"], types[0][2])
        size = sized_values(source, room, size)
        if not size and roman_urdu(text) and contains(source, "increase|decrease|larger|smaller"):
            direction = .9 if contains(source, "decrease|smaller") else 1.1
            size = {"length": round(room["length"] * direction, 4)}
        if not size:
            raise DesignError("What measurements should I use? Try “bedroom width 5 m” or “bedroom size 5 x 4 x 2.8 m”.")
        room.update(size)
        return f"Updated the {types[0][2].lower()} dimensions on {label}."
    if types and remove and not any(count for _, _, _, count in types):
        room = find_room(source, floor["rooms"], types[0][2])
        floor["rooms"].remove(room)
        return f"Removed {room['name']} on {label}."
    if types and (add or remove or any(count for _, _, _, count in types) or intent == "rooms"):
        explicit_add = contains(source, "add")
        additive = bool(contains(source, "another|more|additional|1 and") or explicit_add and explicit_add.start() < types[0][0])
        for _, _, kind, count in types:
            amount = int(count or 1)
            if not 1 <= amount <= 24:
                raise DesignError("Choose between 1 and 24 rooms of a given type.")
            current = [room for room in floor["rooms"] if room["kind"] == kind]
            target = max(0, len(current) - amount) if remove else (len(current) + amount if additive else amount)
            while len(current) > target:
                floor["rooms"].remove(current.pop())
            for index in range(len(current), target):
                floor["rooms"].append(new_room(kind, f"{kind} {index + 1}" if index else kind))
        return f"Updated the room list on {label}."
    exterior = bool(contains(source, "exterior|facade|façade"))
    preset = next((value for value in ("Luxury", *STYLES) if contains(source, value.lower())), None)
    if preset:
        if exterior or not contains(source, "interior"):
            spec["exteriorStyle"] = preset
        if not exterior or contains(source, "interior"):
            spec["interiorStyle"] = preset
        return f"Applied the {preset} style without changing room dimensions."
    shade = re.search(r"#[a-f0-9]{6}\b", source)
    shade = shade[0] if shade else next((hex_value for color, hex_value in COLORS.items()
                                        if contains(source, color)), None)
    material = next((m for m in MATERIALS if contains(source, m.lower())), None)
    style = next((s for s in STYLE_COLORS if contains(source, s)), None)
    lighting = next((value for value in LIGHTING if contains(source, value.lower())), None)
    if lighting and contains(source, "lighting|lights?"):
        floor["lighting"] = lighting
        return f"Updated the lighting on {label}."
    if shade or material or style:
        if style:
            material, shade = material or STYLE_COLORS[style][0], shade or STYLE_COLORS[style][1]
        if shade:
            (spec if exterior else floor)["exterior" if exterior else "color"] = shade
        if material:
            key = "exteriorMaterial" if exterior else ("floorMaterial" if contains(source, "flooring|floor material|floors") else "material")
            (spec if exterior else floor)[key] = material
        return "Updated the exterior finish." if exterior else f"Updated the finishes on {label}."
    if intent == "finish":
        raise DesignError("Which finish should I use? Try “modern exterior”, “interior sage green”, or “warm lighting”.")
    if intent == "dimensions":
        raise DesignError("Which room should I resize, and what are its dimensions in metres?")
    if intent == "floors":
        raise DesignError("How many storeys would you like? Try “set 3 floors” or “add another floor”.")
    raise DesignError(HELP)

def with_context(message, pending):
    # Follow a clarification by combining the original request with the supplied details.
    normalized = normalize(message)
    if pending and len(message) < 100 and (re.match(
            r"^(?:#?\d|(?:north|south|east|west|width|length|height|modern|warm|cool|sage|white)\b)", normalized)
            or re.fullmatch(r"(?:" + "|".join(re.escape(k.lower()) for k in ROOMS) + r")\s+\d+", normalized)):
        return (pending + " " + message)[:500]
    return message

def clauses(message):
    # Keep room lists and named dimensions together. Start a new clause at a
    # new floor or a new edit verb, as well as at explicit separators.
    separates = (r"[;\n]+|(?<=[.!?])\s+|(?:,\s*|\s+(?:and|aur)\s+)(?="
                 r"(?:then\s+)?(?:(?:ground|first|second|third|pehli|doosri|dusri)\s+(?:floor|manzil)|"
                 r"(?:move|change|resize|place|set|use|add|show|start|make)\b))")
    return [part.strip() for part in re.split(separates, message, flags=re.IGNORECASE) if part.strip()]

def interpret(message, project, active, resolve_reference=None, selected=None):
    candidate = deepcopy(project)
    responses, action, edited = [], None, False
    for command in clauses(message):
        source = normalize(command).replace("-floor", " floor")
        if contains(source, "walkthrough|tour") and contains(source, "show|start|play|begin|run|chalao|dekhao"):
            floor, explicit = find_floor(source, active, candidate["floors"])
            if contains(source, "rooftop"):
                if candidate["rooftop"] == "Closed":
                    raise DesignError("Choose an accessible rooftop or another tour.")
                selection = str(len(candidate["floors"]))
            elif explicit:
                if floor >= len(candidate["floors"]):
                    raise DesignError("The requested floor is not in this building.")
                selection = str(floor)
            else:
                selection = "full"
            action = {"type": "tour", "selection": selection}
            responses.append("Starting the requested guided tour.")
        elif contains(source, "plot") and contains(source, "dimensions|size") and contains(source, "suggest|suitable|batao|recommend") and not dimensions(source):
            plot = candidate["plot"]
            examples = [f"{item['name']} {item['width']:.2f} × {item['length']:.2f} m"
                        for item in suggestions(plot["area"])[1:4]]
            responses.append("These dimensions preserve the current plot area. " + ", ".join(examples) + ".")
        elif contains(source, "width|chorai") and contains(source, "suitable|kitni|recommended|should|best") and not dimensions(source):
            plot = candidate["plot"]
            responses.append(f"The confirmed width is {plot['width']:.2f} m ({plot['width'] / .3048:.2f} ft). For the same area, a standard rectangle would be {suggestions(plot['area'])[1]['width'] / .3048:.2f} ft wide. A wider shape leaves more space beside the corridor.")
        elif contains(source, "suggest|recommend|suitable|kitne|kitni|how many") and contains(source, "house|building|bedrooms?|floors?|tv lounge|layout|design"):
            count = re.search(r"\b(\d+)\s+floors?\b", source)
            action = {"type": "recommend", "floors": int(count[1]) if count else 0}
            if contains(source, "tv lounge"):
                action["profile"] = "Open-plan modern"
                responses.append("A TV lounge works well near the main corridor. Keep an unobstructed path past the seating. Check the room dimensions in the open-plan recommendation.")
            else:
                responses.append("I checked layout options for the configured plot.")
        else:
            floor, explicit = find_floor(source, active, candidate["floors"])
            responses.append(apply(command, candidate, active, resolve_reference, selected))
            entities = [entity for storey in candidate["floors"] for entity in (storey, *storey["rooms"])]
            used = {entity["uid"] for entity in entities if "uid" in entity}
            used.update(item["uid"] for storey in candidate["floors"] for room in storey["rooms"]
                        for item in room.get("items", []) if "uid" in item)
            for entity in entities:
                if "uid" not in entity:
                    entity["uid"] = new_uid(None, used)
            if explicit and floor < len(candidate["floors"]):
                active = floor
            edited = True
    return candidate, " ".join(responses), action, edited

def roman_urdu(message):
    return bool(contains(message.lower(), "salam|mera|mujhe|chahiye|manzil|banao|rakho|janub|shumal|karo|kamra|kamray|seedhian|maghrib|mashriq|chhat"))

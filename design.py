"""Validate specifications and generate metric plans for the editor and renderer."""
from collections import defaultdict
from math import ceil, cos, floor as round_down, isfinite, pi, sin
import re

from ortools.sat.python import cp_model

from customization import Components, ComponentError, FURNISHINGS, SCHEMAS, component_id, entrance_connection, measured_gate, new_uid, read_customizations
from plot_config import MAX_AREA, MAX_SIDE, SQFT, UNITS, factor

STYLES = {
    "Modern": ("#e0ded4", "Concrete", "#f1eee6", "Timber", "Warm", "Tiles"),
    "Contemporary": ("#bba99b", "Plaster", "#f3e8dc", "Timber", "Daylight", "Boards"),
    "Traditional": ("#a9654c", "Brick", "#efe0c6", "Timber", "Warm", "Boards"),
    "Minimalist": ("#f1f0e8", "Plaster", "#f8f7f0", "Concrete", "Daylight", "Plain"),
    "Luxury": ("#d5c5af", "Marble", "#f5ebdb", "Marble", "Warm", "Tiles"),
    "Classic": ("#d7c3a3", "Stone", "#f0dfc1", "Timber", "Warm", "Tiles"),
    "Industrial": ("#777a76", "Concrete", "#b9b9ad", "Concrete", "Cool", "Plain"),
    "Pakistani residential": ("#d5ac7c", "Brick", "#f2e5cd", "Ceramic", "Warm", "Tiles"),
    "Modern commercial": ("#b6bfc2", "Concrete", "#e9edef", "Ceramic", "Cool", "Tiles"),
}

KINDS = ("Residential", "Commercial", "Office", "Apartment", "Mixed-use", "Villa", "Shopping", "Custom")
ROOMS = {
    "Bedroom": (4.0, 4.2), "Bathroom": (2.4, 2.8), "Kitchen": (3.8, 4.0),
    "Living room": (5.4, 5.0), "TV lounge": (4.8, 4.3), "Drawing room": (4.5, 4.1),
    "Dining room": (4.0, 4.0), "Office": (4.6, 4.5),
    "Meeting room": (5.0, 4.8), "Shop": (5.6, 5.1), "Storage": (2.6, 3.0),
    "Laundry": (2.7, 3.0), "Other": (3.5, 3.5), "Gym": (3.4, 3.6),
    "Home theater": (3.8, 4.2), "Utility": (2.4, 2.6), "Reception": (3.2, 3.4),
    "Master bedroom": (4.6, 4.7), "Study": (2.9, 3.2), "Custom room": (3.5, 3.5),
}
SIDES = ("North", "East", "South", "West")
PLACEMENTS = tuple(f"{side} {position}" for side in SIDES for position in ("Left", "Center", "Right"))
BEDROOMS = {"Bedroom", "Master bedroom"}


def placement_zone(placement):
    side, part = placement.split()
    index = ("Left", "Center", "Right").index(part)
    subdivisions = (index / 3, (index + 1) / 3)
    limits = {"North": (0, .43), "South": (.57, 1), "West": (0, .43), "East": (.57, 1)}[side]
    return (*subdivisions, *limits) if side in ("North", "South") else (*limits, *subdivisions)

MATERIALS = ("Plaster", "Concrete", "Cement", "Brick", "Timber", "Stone", "Marble", "Ceramic", "Glass", "Steel", "Aluminum", "Composite")
LIGHTING = ("Daylight", "Warm", "Cool")
FLOOR_LEVELS = ("Ground floor", "First floor", "Second floor")

class DesignError(ValueError):
    pass

def floor_name(index):
    return FLOOR_LEVELS[index] if index < 3 else f"Floor {index + 1}"

def new_room(kind, name=None):
    width, length = ROOMS[kind]
    return dict(kind=kind, name=name or kind, width=width, length=length, height=2.8,
                door=True, window=True, furniture=True)

def new_floor(index, kind):
    family = {"Villa": "Residential", "Shopping": "Commercial", "Custom": "Residential"}.get(kind, kind)
    pattern = {
        "Residential": [("Living room", "Kitchen", "Dining room", "Bathroom"),
                        ("Bedroom", "Bedroom", "Bathroom"), ("Bedroom", "Office", "Bathroom")],
        "Commercial": [("Shop", "Shop", "Office", "Bathroom")],
        "Office": [("Office", "Office", "Meeting room", "Bathroom")],
        "Apartment": [("Living room", "Kitchen", "Bedroom", "Bathroom")],
        "Mixed-use": [("Shop", "Office", "Bathroom"), ("Living room", "Bedroom", "Bathroom")],
    }[family]
    if index == -1:
        rooms = [dict(new_room("Storage"), window=False), dict(new_room("Utility"), window=False)]
        return dict(name="Basement", belowGrade=True, height=3.15, color="#e4dfd4", material="Concrete",
                    floorMaterial="Concrete", lighting="Warm", balcony=False, notes="", rooms=rooms)
    rooms = []
    for room in pattern[min(index, len(pattern) - 1)]:
        same = sum(r["kind"] == room for r in rooms)
        rooms.append(new_room(room, f"{room} {same + 1}" if same else room))
    return dict(name=floor_name(index), height=3.15, color="#f1e7d8", material="Plaster",
                floorMaterial="Timber", lighting="Daylight", balcony=index == 1, notes="", rooms=rooms)

def sample(kind="Residential", count=3):
    return dict(name="Courtyard House", kind=kind,
                plot=dict(width=22, length=26, orientation=0),
                gate="South", entrance="South", emergency=False, exit="North", stairs="West",
                elevator=False, corridor=1.8, parking=1, garden=True, rooftop="Terrace",
                exterior="#e9d8bc", exteriorMaterial="Stone", notes="",
                floors=[new_floor(i, kind) for i in range(count)])

def object_value(value, label):
    if not isinstance(value, dict):
        raise DesignError(f"{label} must be an object.")
    return value

def number(value, label, lower, upper, precision=2):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not lower <= value <= upper or not isfinite(value):
        raise DesignError(f"{label} must be between {lower} and {upper}.")
    return round(value, precision)

def choose(value, choices, label):
    if not isinstance(value, str) or value not in choices:
        raise DesignError(f"Choose a valid {label}.")
    return value

def string(value, label, limit=80, optional=False):
    if not isinstance(value, str) or len(value) > limit or (not optional and not value.strip()):
        raise DesignError(f"Enter {label} with up to {limit} characters.")
    return value.strip()

def color(value):
    if not isinstance(value, str) or not re.fullmatch(r"#[\da-fA-F]{6}", value):
        raise DesignError("Use a six-digit hex color, such as #e9d8bc.")
    return value

def flag(value, label):
    if type(value) is not bool:
        raise DesignError(f"{label} must be enabled or disabled.")
    return value

def plot_settings(p):
    p = object_value(p, "Plot")
    width = number(p.get("width"), "Plot width (m)", .1, MAX_SIDE, 9)
    length = number(p.get("length"), "Plot length (m)", .1, MAX_SIDE, 9)
    number(width * length, "Plot area (m²)", .01, MAX_AREA)
    legacy = p.get("marlaM2", 272.25 * SQFT)
    marla = number(p.get("marlaSqft", legacy / SQFT if type(legacy) in (int, float) else 272.25),
                   "Square feet per marla", 50, 1000)
    kanal = number(p.get("marlaPerKanal", 20), "Marla per kanal", 1, 200)
    unit = choose(p.get("areaUnit", "m2"), UNITS, "plot area unit")
    setbacks = object_value(p.get("setbacks", {}), "Plot setbacks")
    limits = {side: number(setbacks[side], side + " setback (m)", 0, 200)
              for side in SIDES if setbacks.get(side) is not None}
    plot = dict(width=width, length=length, area=round(width * length, 4), areaUnit=unit,
                areaValue=round(width * length / factor(unit, marla, kanal), 6),
                orientation=number(p.get("orientation", 0), "Orientation", 0, 359.99),
                marlaSqft=marla, marlaPerKanal=kanal,
                openSpace=number(p.get("openSpace", 0), "Minimum open plot area (%)", 0, 95), setbacks=limits)
    return plot


def confirmed_plot_settings(raw):
    plot = plot_settings(raw)
    limits = footprint_limits(plot)
    if min(limits["width"], limits["length"]) <= 0:
        raise DesignError("The setbacks leave no usable building width or length. Reduce opposing setbacks or enlarge the plot.")
    return plot

def validate(raw):
    raw = object_value(raw, "Project")
    plot = confirmed_plot_settings(raw.get("plot"))
    floors = raw.get("floors")
    if not isinstance(floors, list) or not 1 <= len(floors) <= 13:
        raise DesignError("Choose 1 to 12 above-ground storeys and an optional basement.")
    project = dict(name=string(raw.get("name"), "a project name"), plot=plot,
                   kind=choose(raw.get("kind"), KINDS, "building type"),
                   gate=choose(raw.get("gate"), SIDES, "gate side"),
                   entrance=choose(raw.get("entrance"), SIDES, "entrance side"),
                   exit=choose(raw.get("exit"), SIDES, "exit side"),
                   emergency=flag(raw.get("emergency"), "Emergency exit"),
                   stairs=choose(raw.get("stairs"), ("West", "East"), "stair side"),
                   elevator=flag(raw.get("elevator"), "Elevator"),
                   corridor=number(raw.get("corridor"), "Corridor width (m)", 1.25, 5),
                   parking=number(raw.get("parking"), "Parking spaces", 0, 8),
                   garden=flag(raw.get("garden"), "Garden"),
                   rooftop=choose(raw.get("rooftop"), ("Closed", "Terrace", "Garden"), "rooftop use"),
                   exterior=color(raw.get("exterior")),
                   exteriorMaterial=choose(raw.get("exteriorMaterial"), MATERIALS, "exterior material"),
                   notes=string(raw.get("notes", ""), "project notes", 1200, True),
                   exteriorStyle=choose(raw.get("exteriorStyle", "Custom"), ("Custom", *STYLES), "exterior style"),
                   interiorStyle=choose(raw.get("interiorStyle", "Custom"), ("Custom", *STYLES), "interior style"),
                   showCars=flag(raw.get("showCars", False), "Show parked cars"),
                   chatPending=string(raw.get("chatPending", ""), "chat follow-up", 500, True), floors=[])
    roads = raw.get("roads", [])
    if not isinstance(roads, list) or len(roads) > 4 or any(side not in SIDES for side in roads):
        raise DesignError("Choose valid road-facing boundaries.")
    project["roads"] = [side for side in SIDES if side in roads]
    identities = set()
    if project["emergency"] and project["exit"] == project["entrance"]:
        raise DesignError("Choose a different side for the emergency exit and main entrance.")
    if int(project["parking"]) != project["parking"]:
        raise DesignError("Parking spaces must be a whole number.")
    project["parking"] = int(project["parking"])
    project["front"] = choose(raw.get("front", raw.get("entrance")), SIDES, "front boundary")
    exits = [project["entrance"], *([project["exit"]] if project["emergency"] else [])]
    for key, label in (("serviceEntrance", "service entrance"), ("rearEntrance", "rear entrance")):
        direction = choose(raw.get(key, "None"), ("None", *SIDES), label)
        if direction != "None" and direction in exits:
            raise DesignError(f"Choose a separate boundary for the {label} so it does not overlap another entrance.")
        project[key] = direction
        exits.append(direction)
    project["parkingCover"] = flag(raw.get("parkingCover", False), "Covered parking")
    basement_access = object_value(raw.get("basementAccess", {}), "Basement vehicle access")
    project["basementAccess"] = dict(enabled=flag(basement_access.get("enabled", False), "Basement parking"),
        side=choose(basement_access.get("side", "South"), ("North", "South"), "ramp approach"),
        width=number(basement_access.get("width", 3.25), "Ramp width", 2.8, 4.6),
        gradient=number(basement_access.get("gradient", 16), "Ramp gradient (%)", 8, 25),
        capacity=number(basement_access.get("capacity", 1), "Basement parking capacity", 1, 3))
    if project["basementAccess"]["capacity"] % 1:
        raise DesignError("Basement parking capacity must be a whole number.")
    project["basementAccess"]["capacity"] = int(project["basementAccess"]["capacity"])
    for index, floor in enumerate(floors):
        floor = object_value(floor, "Floor")
        below = flag(floor.get("belowGrade", False), "Basement floor")
        if below and (index != 0 or len(floors) < 2):
            raise DesignError("One basement can sit below the ground floor.")
        height = number(floor.get("height"), "Storey height (m)", 2.5, 5)
        rooms = floor.get("rooms")
        if not isinstance(rooms, list) or len(rooms) > 24:
            raise DesignError("Each floor supports up to 24 rooms.")
        clean = dict(uid=new_uid(floor.get("uid"), identities), name=string(floor.get("name"), "a floor name"), height=height, color=color(floor.get("color")),
                     material=choose(floor.get("material"), MATERIALS, "wall material"),
                     floorMaterial=choose(floor.get("floorMaterial"), MATERIALS, "floor material"),
                     lighting=choose(floor.get("lighting"), LIGHTING, "lighting"),
                     interiorStyle=choose(floor.get("interiorStyle", "Project style"), ("Project style", "Custom", *STYLES), "storey interior style"),
                     balcony=flag(floor.get("balcony"), "Balcony"), belowGrade=below,
                     notes=string(floor.get("notes", ""), "floor notes", 600, True), rooms=[])
        for key, label in (("footprintWidth", "Storey width"), ("footprintLength", "Storey length")):
            value = floor.get(key)
            clean[key] = None if value is None else number(value, label, 4, 150)
        for room in rooms:
            room = object_value(room, "Room")
            label = string(room.get("name"), "a room name")
            room_height = number(room.get("height"), "Room height (m)", 2.0, 4.82)
            if room_height > height - .11 + 1e-8:
                raise DesignError(f"{floor_name(index)} · {label}: room height exceeds the available ceiling height.")
            if not flag(room.get("door"), "Room door"):
                raise DesignError(f"{floor_name(index)} · {label} needs a door for corridor access.")
            items = room.get("items", [])
            if not isinstance(items, list) or len(items) > 12:
                raise DesignError("Each room can contain up to twelve individually placed furniture objects.")
            furniture_items = []
            for entry in items:
                entry = object_value(entry, "Furniture object")
                furniture_items.append(dict(uid=new_uid(entry.get("uid"), identities),
                                            asset=choose(entry.get("asset"), FURNISHINGS, "furniture object")))
            room_kind = choose(room.get("kind"), ROOMS, "room type")
            room_width = number(room.get("width"), "Room width (m)", 1.5, 40, 4)
            room_length = number(room.get("length"), "Room length (m)", 1.5, 50, 4)
            if room_kind == "Dining room":
                dining_seats = room.get("diningSeats", 4)
                if type(dining_seats) is not int or dining_seats not in (2, 4, 6, 8):
                    raise DesignError("Choose 2, 4, 6, or 8 dining seats.")
                if dining_seats >= 6 and (room_width < 2.9 or room_length < 2.6 + dining_seats * .2):
                    raise DesignError(f"{label}: allow room for the requested chairs and a clear walking route, or choose fewer seats.")
            else:
                dining_seats = 4
            open_use = choose(room.get("openUse", "None"), ("None", "Kitchen and lounge", "Kitchen and dining",
                              "Lounge and dining"), "shared room use")
            if open_use != "None" and room_kind not in ("Living room", "TV lounge", "Dining room", "Kitchen"):
                raise DesignError(f"{label}: shared-use rooms must be a living, dining, or kitchen space.")
            clean["rooms"].append(dict(openUse=open_use, uid=new_uid(room.get("uid"), identities), name=label, kind=room_kind, diningSeats=dining_seats,
                                       width=room_width, length=room_length,
                                       height=room_height, door=True,
                                       placement=choose(room.get("placement", "Auto"), ("Auto", *SIDES, *PLACEMENTS), "room placement"),
                                       window=flag(room.get("window"), "Window"),
                                       furniture=flag(room.get("furniture"), "Furniture") and room_kind not in BEDROOMS,
                                       items=[] if room_kind in BEDROOMS else furniture_items))
        project["floors"].append(clean)
    if len(floors) == 13 and not project["floors"][0]["belowGrade"]:
        raise DesignError("Use at most 12 above-ground storeys.")
    if project["basementAccess"]["enabled"] and not project["floors"][0]["belowGrade"]:
        raise DesignError("Add a basement before enabling its vehicle ramp.")
    if project["floors"][0]["belowGrade"] and project["floors"][0]["balcony"]:
        raise DesignError("Choose an above-ground floor for the balcony.")
    project["customizations"] = read_customizations(raw, project)
    for floor in project["floors"]:
        for room in floor["rooms"]:
            if room["kind"] in BEDROOMS:
                project["customizations"].pop(component_id(room["uid"], "furniture"), None)
    return project

def rect(x, z, width, length):
    return dict(x=round(x, 4), z=round(z, 4), width=round(width, 4), length=round(length, 4))

def wall(axis, line, start, end, openings=(), style="inside"):
    return dict(axis=axis, line=round(line, 4), start=round(start, 4), end=round(end, 4),
                openings=list(openings), style=style)

def opening(center, width=1.02, bottom=0, top=2.1, kind="door"):
    return dict(start=round(center - width / 2, 4), end=round(center + width / 2, 4),
                bottom=bottom, top=top, kind=kind)

def shell(x0, z0, x1, z1, openings):
    return [wall("x", z0, x0, x1, openings["North"], "outside"),
            wall("x", z1, x0, x1, openings["South"], "outside"),
            wall("z", x0, z0, z1, openings["West"], "outside"),
            wall("z", x1, z0, z1, openings["East"], "outside")]

def shared_partitions(across):
    for line, intervals in across.items():
        ordered = iter(sorted(intervals))
        start, end = next(ordered)
        for next_start, next_end in ordered:
            if next_start <= end + .001:
                end = max(end, next_end)
            else:
                yield wall("x", line, start, end)
                start, end = next_start, next_end
        yield wall("x", line, start, end)

def allocate(rooms, bounds, name, reservation=None, *, rotate=False, cross=None, customized=(), site=None):
    """Solve the room rectangles and their door frontage against reserved circulation."""
    if not rooms:
        return []
    left, right, north, south, corridor_left, corridor_right = bounds
    if right <= left or south <= north:
        raise DesignError(f"{name}: the proposed hallway leaves no room depth.")
    model = cp_model.CpModel()
    layouts, horizontal, vertical = [], [], []
    precision = 10000 if any(
        abs(room[axis] * 100 - round(room[axis] * 100)) > 1e-6
        for room in rooms for axis in ("width", "length")) else 100
    cm = lambda value: round(value * precision)
    costs = []
    for index, room in enumerate(rooms):
        width, depth = cm(room["width"]), cm(room["length"])
        protected = bool(room["items"]) or any(key.startswith(room["uid"] + ":") for key in customized)
        rotated = model.new_bool_var(f"rotated{index}")
        if not rotate or protected or width == depth or room["openUse"] != "None":
            model.add(rotated == 0)
        w = model.new_int_var(min(width, depth), max(width, depth), f"w{index}")
        length = model.new_int_var(min(width, depth), max(width, depth), f"l{index}")
        model.add(w == width + (depth - width) * rotated)
        model.add(length == depth + (width - depth) * rotated)
        start = model.new_int_var(cm(north), cm(south), f"z{index}")
        end = model.new_int_var(cm(north), cm(south), f"endZ{index}")
        x = model.new_int_var(cm(left), cm(right), f"x{index}")
        east_end = model.new_int_var(cm(left), cm(right), f"endX{index}")
        east = model.new_bool_var(f"east{index}")
        spur = model.new_bool_var(f"spur{index}")
        back = model.new_bool_var(f"back{index}")
        placement = room.get("placement", "Auto")
        if placement in PLACEMENTS:
            x0, x1, z0, z1 = placement_zone(placement)
            x0, x1 = (cm(site["x"] + fraction * site["width"]) for fraction in (x0, x1))
            z0, z1 = (cm(site["z"] + fraction * site["length"]) for fraction in (z0, z1))
            model.add(x + east_end >= 2 * x0)
            model.add(x + east_end <= 2 * x1)
            model.add(start + end >= 2 * z0)
            model.add(start + end <= 2 * z1)
        elif placement in ("East", "West"):
            model.add(east == int(placement == "East"))
        elif placement == "North":
            model.add(end <= cm((north + south) / 2))
        elif placement == "South":
            model.add(start >= cm((north + south) / 2))
        model.add(x >= cm(corridor_right)).only_enforce_if(east)
        model.add(east_end <= cm(corridor_left)).only_enforce_if(east.Not())
        model.add(x == cm(corridor_right)).only_enforce_if(east, spur.Not())
        model.add(east_end == cm(corridor_left)).only_enforce_if(east.Not(), spur.Not())
        if cross:
            same_side = east if cross["side"] == "East" else east.Not()
            model.add_implication(spur, same_side)
            low, high = cm(cross["z"]), cm(cross["z"] + cross["length"])
            model.add(start >= high).only_enforce_if(same_side, back)
            model.add(end <= low).only_enforce_if(same_side, back.Not())
            model.add(start == high).only_enforce_if(spur, back)
            model.add(end == low).only_enforce_if(spur, back.Not())
            if protected or room["openUse"] != "None":
                model.add(spur == 0)
        else:
            model.add(spur == 0)
        if reservation:
            core_side, core_start, core_end = reservation
            same_side = east if core_side == "East" else east.Not()
            after = model.new_bool_var(f"after_stair{index}")
            model.add(start >= cm(core_end)).only_enforce_if(same_side, after)
            model.add(end <= cm(core_start)).only_enforce_if(same_side, after.Not())
        horizontal.append(model.new_interval_var(x, w, east_end, f"roomX{index}"))
        vertical.append(model.new_interval_var(start, length, end, f"roomZ{index}"))
        layouts.append((room, x, start, w, length, east, spur, back, rotated))
        costs.append(start + cm(.10) * east + cm(.20) * rotated + cm(.25) * spur)
    model.add_no_overlap_2d(horizontal, vertical)
    if cross:
        model.add(sum(entry[6] for entry in layouts) >= 1)
    model.minimize(sum(costs))
    solver = cp_model.CpSolver()
    solver.parameters.max_deterministic_time = .18
    solver.parameters.max_time_in_seconds = 6
    solver.parameters.num_search_workers = 1
    status = solver.solve(model)
    if status == cp_model.INFEASIBLE:
        raise DesignError(f"{name}: the requested rooms and their door approaches cannot fit this arrangement.")
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        raise DesignError(f"{name}: the solver could not confirm this arrangement within its time limit.")
    output = []
    for room, x, z, width, length, east, spur, back, rotated in layouts:
        side = "East" if solver.value(east) else "West"
        access = ("North" if solver.value(back) else "South") if solver.value(spur) else ("West" if side == "East" else "East")
        output.append({**room, **rect(solver.value(x) / precision, solver.value(z) / precision,
                                     solver.value(width) / precision, solver.value(length) / precision),
                       "side": side, "access": access, "rotated": bool(solver.value(rotated))})
    return output


def layout_rooms(item, site, north, passage, left, right, reservation, customized, adaptive, side_entry=False):
    end = site["z"] + site["length"] - passage
    limits = (site["x"] + .14, site["x"] + site["width"] - .14)
    bounds = (*limits, north, end, left, right)
    classification = "Side corridor" if min(left - limits[0], limits[1] - right) < 1.5 else "Central corridor"
    try:
        return allocate(item["rooms"], bounds, item["name"], reservation, customized=customized, site=site), [], classification
    except DesignError as original:
        if not adaptive:
            raise
        error = original
    # The entrance and exit passages stay open even when an end room uses more of a wing.
    compact_north = min(north, site["z"] + .8) if not side_entry and north <= site["z"] + passage + 1e-8 else north
    compact_end = site["z"] + site["length"] - .8
    compact_bounds = (*limits, compact_north, compact_end, left, right)
    for candidate in (bounds, compact_bounds):
        try:
            rooms = allocate(item["rooms"], candidate, item["name"], reservation, rotate=True, customized=customized, site=site)
            mode = classification if candidate == bounds else "Compact hallway"
            return rooms, [], mode
        except DesignError as failure:
            error = failure
    hall_width = min(1.25, right - left)
    for side in ("East", "West"):
        x, edge = (right, limits[1]) if side == "East" else (limits[0], left)
        if edge - x < 1.65:
            continue
        for part in (.50, .32, .68):
            z = round(north + max(0, end - north - hall_width) * part, 2)
            if reservation and side == reservation[0] and z < reservation[2] and z + hall_width > reservation[1]:
                continue
            cross = dict(rect(x, z, edge - x, hall_width), side=side)
            try:
                rooms = allocate(item["rooms"], compact_bounds, item["name"], reservation,
                                 rotate=True, cross=cross, customized=customized, site=site)
                return rooms, [cross], "L-shaped hallway"
            except DesignError as failure:
                error = failure
    raise error


def footprint_limits(plot):
    width, length = plot["width"], plot["length"]
    side_margin = .7 if width < 9 else 1.0
    north, south = (.8, .85) if length < 14 else (2.0, 2.1)
    setbacks = {"West": side_margin, "East": side_margin, "North": north, "South": south}
    setbacks.update(plot.get("setbacks", {}))
    usable_width = width - setbacks["West"] - setbacks["East"]
    usable_length = length - setbacks["North"] - setbacks["South"]
    available = max(0, usable_width) * max(0, usable_length)
    return dict(width=usable_width, length=usable_length, setbacks=setbacks, available=available,
                permitted=min(available, width * length * (1 - plot["openSpace"] / 100)))


def union_area(rectangles):
    """Measure horizontal projection without counting overlapping slabs twice."""
    edges = sorted({edge for r in rectangles for edge in (r["x"], r["x"] + r["width"])})
    area = 0
    for x0, x1 in zip(edges, edges[1:]):
        spans = sorted((r["z"], r["z"] + r["length"]) for r in rectangles
                       if r["x"] < x1 and r["x"] + r["width"] > x0)
        covered = 0
        end = float("-inf")
        for low, high in spans:
            covered += max(0, high - max(low, end))
            end = max(end, high)
        area += (x1 - x0) * covered
    return area


def envelope(p, parking):
    e = footprint_limits(p)["setbacks"]
    east = max(e["East"], 5.35 if parking else 0)
    return e["West"], e["North"], round_down((p["width"] - east + 1e-9) * 100) / 100, round_down(
        (p["length"] - e["South"] + 1e-9) * 100) / 100


def storey_sites(spec, footprint, center):
    sites = []
    for item in spec["floors"]:
        width = item["footprintWidth"] or footprint["width"]
        length = item["footprintLength"] or footprint["length"]
        if width > footprint["width"] or length > footprint["length"]:
            raise DesignError(f"{item['name']}: storeys must fit within the ground-level building envelope.")
        x = footprint["x"] if width == footprint["width"] else round(center - width / 2, 2)
        sites.append(rect(x, footprint["z"], width, length))
    return sites


def stair_size(style, settings, rise):
    lane = settings["width"]
    going = settings["going"]
    if style == "Straight":
        return lane + .14, ceil(rise / settings["riser"]) * going
    if style in ("U-shaped", "L-shaped"):
        flight = ceil(rise / (2 * settings["riser"])) * going
        depth = flight + lane + .07
        return (2 * lane + .14 if style == "U-shaped" else depth + .07), depth
    steps = max(15, ceil(rise / settings["riser"]))
    minimum_radius = going / (2 * sin(.75 * pi / steps))
    diameter = ceil(max(lane * 2.25, 2.7, lane + 2 * (minimum_radius + .09)) * 100) / 100
    return diameter, diameter


def stair_geometry(style, settings, rise, x, z, side, reverse):
    width, length = stair_size(style, settings, rise)
    stair = rect(x, z, width, length)
    lane = settings["width"]
    end = z + stair["length"]
    stair.update(style=style, lane=lane, side=side, reversed=reverse)
    if style == "U-shaped":
        low = x + .07 + lane / 2
        high = low + lane
        bend = end - lane - .07
        stair["path"] = [[low, z, 0], [low, bend, .5], [high, bend, .5], [high, z, 1]]
        stair["landing"] = rect(x + .07, bend, 2 * lane, lane)
    elif style in ("L-shaped", "Spiral"):
        direction = 1 if side == "West" else -1
        near = x + width if direction > 0 else x
        if style == "L-shaped":
            flight = ceil(rise / (2 * settings["riser"])) * settings["going"]
            start = near - direction * (width - lane / 2 - .07)
            bend = z + flight + lane / 2
            elbow = start + direction * lane / 2
            stair["path"] = [[start, z, 0], [start, z + flight, .5],
                             [start, bend, .5], [elbow, bend, .5], [near, bend, 1]]
            stair["landing"] = rect(start - lane / 2, z + flight, lane, lane)
        else:
            center = x + width / 2
            bend = z + length / 2
            radius = (width - lane) / 2 - .09
            steps = max(15, ceil(rise / settings["riser"]))
            curve = [[center + direction * radius * sin(-1.5 * pi * i / steps),
                      bend - radius * cos(-1.5 * pi * i / steps), i / steps] for i in range(steps + 1)]
            stair["path"] = [[center, z, 0], *curve, [near, bend, 1]]
            stair["spiral"] = True
        stair["portals"] = {"low": [stair["path"][0][0], z - .64], "high": [near + direction * .64, bend]}
    if reverse:
        mirror = lambda value: round(z + end - value, 4)
        for point in stair.get("path", []):
            point[1] = mirror(point[1])
        for portal in stair.get("portals", {}).values():
            portal[1] = mirror(portal[1])
        if "landing" in stair:
            landing = stair["landing"]
            landing["z"] = mirror(landing["z"] + landing["length"])
    return stair


def reserve_access_core(spec, sites, cl, cr, passage, settings, open_roof):
    """Solve the room rectangles against a common stair and landing reservation."""
    common_left = max(site["x"] for site in sites)
    common_right = min(site["x"] + site["width"] for site in sites)
    front = sites[0]["z"]
    back = min(site["z"] + site["length"] for site in sites)
    north = front + passage
    if cl <= common_left + .4 or cr >= common_right - .4 or back - passage <= north:
        raise DesignError("The corridor and setbacks need more usable storey width or length.")

    preferred_side = spec["stairs"]
    sides = (preferred_side, "East" if preferred_side == "West" else "West")
    preferred_style = settings["style"]
    connected = spec["floors"] if open_roof else spec["floors"][:-1]
    lane = settings["width"]
    near_wall = .15
    # Room sides can extend up to a landing, but cannot occupy its approach.
    along = max(1.22, lane)

    compact = common_right - common_left < 8.5 or back - front < 12
    solves = {}
    advanced = any(room["placement"] in PLACEMENTS for floor in spec["floors"] for room in floor["rooms"])
    for floor, site in zip(spec["floors"], sites):
        for room in floor["rooms"]:
            w, d = room["width"], room["length"]
            available = (site["width"] - .28, site["length"] - .28)
            if not any(a <= available[0] and b <= available[1] for a, b in ((w, d), (d, w))):
                raise DesignError(f"{floor['name']}: {room['name']} ({w:g} x {d:g} m) cannot fit within "
                                  f"the {site['width']:g} x {site['length']:g} m storey and its walls.")
    side_entries = [spec["entrance"], spec["serviceEntrance"], spec["rearEntrance"]]
    if spec["emergency"]:
        side_entries.append(spec["exit"])
    side_entry = any(side in ("West", "East") for side in side_entries)
    ground = int(spec["floors"][0]["belowGrade"])

    def layouts(side, left, right, reservation=None, adaptive=False):
        lift = rect(right if side == "West" else left - 1.58, north + .15, 1.58, 1.65) if spec["elevator"] else None
        room_start = round(lift["z"] + lift["length"] + .15, 2) if lift else north
        if lift and (lift["x"] < common_left + near_wall or lift["x"] + lift["width"] > common_right - near_wall
                     or room_start >= back - passage):
            raise DesignError("The aligned elevator needs more room beside the main corridor.")
        result = []
        for index, (item, site) in enumerate(zip(spec["floors"], sites)):
            key = (index, left, right, room_start, reservation, adaptive)
            if key not in solves:
                try:
                    solves[key] = layout_rooms(item, site, room_start, passage, left, right, reservation,
                                               spec["customizations"], adaptive, side_entry and index == ground)
                except DesignError as error:
                    solves[key] = error
            if isinstance(solves[key], DesignError):
                raise solves[key]
            result.append(solves[key])
        return lift, result

    if not connected:
        lift, room_layouts = layouts(preferred_side, cl, cr, adaptive=True)
        return None, lift, room_layouts, cl, cr

    headroom = settings["headroom"]
    for index, item in enumerate(spec["floors"]):
        if index + 1 < len(spec["floors"]):
            slab = spec["customizations"].get(component_id(spec["floors"][index + 1]["uid"], "flooring"), {}).get("thickness", .18)
        else:
            slab = spec["customizations"].get("roof", {}).get("thickness", .18)
        if item["height"] - slab < headroom - 1e-6 or open_roof and headroom > 2.25:
            raise DesignError(f"{item['name']}: the landing cannot provide {headroom:g} m clear headroom. "
                              "Increase the storey height, adjust the slab, or close the rooftop access.")
    rise = max(item["height"] for item in connected)
    def reserve_size(style):
        width, length = stair_size(style, settings, rise)
        return width * (length + along * (2 if style == "Straight" else 1))

    alternatives = sorted({"Straight", "L-shaped", "U-shaped"} - {preferred_style},
                          key=lambda style: (reserve_size(style), style))
    room_failure = None
    for style in (preferred_style, *alternatives):
        width, length = stair_size(style, settings, rise)
        if style == "L-shaped" and spec["corridor"] < lane:
            continue
        offsets = (0, .18, -.18, .36, -.36, .54, -.54, .78, -.78)
        if compact:
            offsets += (None,)
        for offset in offsets:
            for side in sides:
                if offset is None:
                    shift = common_right - cr - .22 if side == "West" else common_left - cl + .22
                else:
                    shift = offset if side == "West" else -offset
                left, right = round(cl + shift, 2), round(cr + shift, 2)
                if left <= common_left + .15 or right >= common_right - .15:
                    continue
                x = round(left - width, 4) if side == "West" else right
                if x < common_left + near_wall - 1e-7 or x + width > common_right - near_wall + 1e-7:
                    continue
                visited = set()
                directions = (True, False) if shift and spec["entrance"] == "South" else (False, True)
                for reverse in directions:
                    lower = front + near_wall + (along if not reverse or style == "Straight" else 0)
                    upper = back - near_wall - length - (along if reverse or style == "Straight" else 0)
                    if lower > upper + 1e-7:
                        continue
                    if reverse:
                        positions = [upper, lower, (lower + upper) / 2]
                    else:
                        positions = [north + 1.22, lower, upper, (lower + upper) / 2]
                    for position in positions:
                        z = round(position, 4)
                        if z < lower - 1e-4 or z > upper + 1e-4 or (z, reverse) in visited:
                            continue
                        visited.add((z, reverse))
                        low = z - (along if not reverse or style == "Straight" else 0)
                        high = z + length + (along if reverse or style == "Straight" else 0)
                        try:
                            lift, room_layouts = layouts(side, left, right, (side, low, high),
                                                         adaptive=advanced or compact and (offset is None or abs(shift) >= .54))
                        except DesignError as error:
                            room_failure = error
                            continue
                        stair = stair_geometry(style, settings, rise, x, z, side, reverse)
                        stair.update(landingDepth=along, minimumGoing=settings["going"], maximumRiser=settings["riser"],
                                     requestedStyle=preferred_style, requestedSide=preferred_side, corridorShift=shift,
                                     minimumHeadroom=headroom)
                        return stair, lift, room_layouts, left, right
    width, length = stair_size(preferred_style, settings, rise)
    message = (f"No aligned stair layout fits the connected storeys. The requested {preferred_style.lower()} "
               f"core needs {width:.2f} x {length:.2f} m plus landing space, with {lane:.2f} m clear flight width. ")
    if room_failure:
        message += (f"{room_failure} Move rooms to the opposite corridor side, reduce room sizes or counts, "
                    "or enlarge the smallest storey.")
    else:
        message += ("Try a plot shape with a wider side or more depth, make the smallest storey larger, "
                    "or reconsider parking, setbacks, or the requested stair dimensions.")
    raise DesignError(message)


def make_plan(raw):
    spec = validate(raw)
    components = Components(spec)
    p = spec["plot"]
    w, d = p["width"], p["length"]
    ground_index = int(spec["floors"][0]["belowGrade"])
    ramp_brief = spec["basementAccess"]
    x0, z0, max_x, max_z = envelope(p, spec["parking"] or ramp_brief["enabled"])
    if ramp_brief["enabled"] and spec["parking"]:
        max_x -= ramp_brief["width"] + .38
    ground = spec["floors"][ground_index]
    limits = footprint_limits(p)
    default_w = min(max_x - x0, 30) if w * d > 1000 else max_x - x0
    default_l = min(max_z - z0, 38) if w * d > 1000 else max_z - z0
    x1 = round(x0 + (ground["footprintWidth"] or default_w), 2)
    if not ground["footprintLength"] and x1 > x0:
        # Keep room for projected balcony slabs if a full-depth plate would exhaust the budget.
        decks = []
        for floor in spec["floors"]:
            if floor["balcony"]:
                overrides = spec["customizations"].get(component_id(floor["uid"], "balcony"), {})
                size = {key: overrides.get(key, SCHEMAS["balcony"][key]["default"]) for key in ("width", "length", "offset")}
                decks.append(rect(100 + size["offset"] - size["width"] / 2, 0, size["width"], size["length"]))
        if decks:
            default_l = min(default_l, d - z0 - .10 - max(deck["length"] for deck in decks),
                            (limits["permitted"] - union_area(decks)) / (x1 - x0))
        default_l = round_down((z0 + default_l + 1e-9) * 100) / 100 - z0
    z1 = round(z0 + (ground["footprintLength"] or default_l), 2)
    if x1 > max_x + 1e-8 or z1 > max_z + 1e-8 or x1 <= x0 or z1 <= z0:
        raise DesignError("The ground storey does not fit the usable plot. Reduce its dimensions or setbacks, or choose a larger plot.")
    c = round((x0 + x1) / 2, 2)
    cl, cr = round(c - spec["corridor"] / 2, 2), round(c + spec["corridor"] / 2, 2)
    if (x1 - x0) * (z1 - z0) > limits["permitted"] + 1e-6:
        raise DesignError("Reduce the ground-storey footprint to keep the requested open plot area.")
    passage = 1.1 if d < 14 and spec["entrance"] in ("North", "South") else 1.55
    north = z0 + passage
    footprint = rect(x0, z0, x1 - x0, z1 - z0)
    sites = storey_sites(spec, footprint, c)
    open_roof = spec["rooftop"] != "Closed"
    if spec["parking"] * 2.5 > d - 2:
        raise DesignError("The requested parking spaces exceed the length of the parking lane.")
    exterior = STYLES.get(spec["exteriorStyle"])
    inside = STYLES.get(spec["interiorStyle"])
    components.add("facade", "wall", "Exterior walls", [c, 0, z0], color=exterior[0] if exterior else spec["exterior"],
                   material=exterior[1] if exterior else spec["exteriorMaterial"],
                   style="Coursed" if exterior and exterior[1] in ("Brick", "Stone") else "Plain")
    components.add("boundary", "boundary", "Boundary walls", [w / 2, 0, 0], color=spec["exterior"], material=spec["exteriorMaterial"])
    depth = spec["floors"][0]["height"] if ground_index else 0
    roof_style = components.add("roof", "roof", "Roof", [c, sum(f["height"] for f in spec["floors"]) - depth, (z0 + z1) / 2])
    if roof_style["profile"] != "Flat" and open_roof:
        raise ComponentError("Choose a closed rooftop before applying a gabled or curved roof.")
    garage = []
    if spec["parking"]:
        bay = components.add("parking", "parking", "Parking bays", [x1 + 2.5, 0, 1])
        garage = [rect(x1 + .2, 1 + bay["offset"] + (bay["length"] + .15) * i, bay["width"], bay["length"])
                  for i in range(spec["parking"])]
        if garage[-1]["z"] + bay["length"] > d - .25:
            raise ComponentError("The parking bays extend past the plot boundary.")
    garden = None
    if spec["garden"]:
        settings = components.add("garden", "garden", "Garden", [x0, 0, .15], width=max(.65, round(footprint["width"] * .31, 2)))
        garden = rect(x0 + settings["offset"], .15, settings["width"], settings["length"])
        if garden["x"] < .15 or garden["x"] + garden["width"] > w - .15:
            raise ComponentError("The garden extends past the plot boundary.")
    gate_style = components.add("gate", "gate", "Main gate", width=min(3.2, max(.85, round(min(w, d) - .9, 2))))
    gate_layout = measured_gate(spec, gate_style, footprint, garage)
    ramp = None
    if ramp_brief["enabled"]:
        width = ramp_brief["width"]
        length = round(depth * 100 / ramp_brief["gradient"], 3)
        start = .45 if ramp_brief["side"] == "North" else d - .45
        direction = 1 if start == .45 else -1
        end = start + direction * length
        capacity = ramp_brief["capacity"]
        bay_length = 6.15 * capacity
        bay_end = end + direction * bay_length
        left = x1 + .32
        if garage:
            left = max(left, garage[0]["x"] + garage[0]["width"] + .26)
        if not .22 <= bay_end <= d - .22 or left + width > w - .24:
            raise DesignError(f"The vehicle ramp needs {length:g} m of slope, another {bay_length:g} m for tandem parking, and {width:g} m of clear width. Use a larger plot or fewer parking bays.")
        if spec["roads"] and ramp_brief["side"] not in spec["roads"]:
            raise DesignError("Mark the basement vehicle entrance boundary as road-facing.")
        if gate_layout["side"] == ramp_brief["side"] and gate_layout["end"] + .30 > left and gate_layout["start"] - .30 < left + width:
            raise DesignError("The plot gate overlaps the separate basement vehicle entrance. Move the gate or change the ramp approach.")
        ramp = dict(x=left, width=width, start=start, end=end, bayEnd=bay_end, length=length,
                    direction=direction, depth=depth, side=ramp_brief["side"], gradient=ramp_brief["gradient"],
                    bay=rect(left, min(end, bay_end), width, abs(end - bay_end)), capacity=capacity)
    components.items["gate"]["position"] = [gate_layout["x"], 0, gate_layout["z"]]

    stair_style = components.add("stairs", "stairs", "Staircase")
    stair, lift, room_layouts, cl, cr = reserve_access_core(spec, sites, cl, cr, passage, stair_style, open_roof)
    has_stairs = stair is not None
    if has_stairs:
        stair_x, stair_z, stair_width, run = (stair[key] for key in ("x", "z", "width", "length"))
        stair_end = stair_z + run
        turning = stair["style"] == "U-shaped"
        sideways = stair["style"] in ("L-shaped", "Spiral")
        sign = -1 if stair["side"] == "West" else 1
        lane = stair["lane"]
        start_edge, far_edge = (stair_end, stair_z) if stair["reversed"] else (stair_z, stair_end)
        components.items["stairs"]["position"] = [stair_x + stair_width / 2, 0, stair_z + run / 2]
    else:
        components.items.pop("stairs")
    corridor_center = (cl + cr) / 2
    entry_centers = {"North": corridor_center, "South": corridor_center, "West": z0 + .78, "East": z0 + .78}
    entry_points = {"North": [corridor_center, z0, 0, 1], "South": [corridor_center, z1, 0, -1],
                    "West": [x0, z0 + .78, 1, 0], "East": [x1, z0 + .78, -1, 0]}

    def doorway(id_, label, center, wall_start, wall_end, ceiling, pos, default_width):
        settings = components.add(id_, "door", label, pos, width=default_width)
        center += settings["offset"]
        cut = opening(center, settings["width"], 0, settings["height"])
        if cut["start"] < wall_start + .08 or cut["end"] > wall_end - .08 or cut["top"] > ceiling - .05:
            raise ComponentError(f"{label} does not fit this wall. Adjust the width, height, or offset.")
        if settings["mechanism"] == "Sliding":
            left = cut["start"] - wall_start
            right = wall_end - cut["end"]
            double = settings["panels"] == "Double"
            clear = min(left, right) if double else max(left, right)
            needed = settings["width"] / (2 if double else 1)
            if clear < needed + .05:
                raise ComponentError(f"{label} needs {needed + .05:.2f} m of free wall for the sliding panel.")
            cut["slideDirection"] = -1 if left >= right else 1
        return dict(cut, component=id_), center

    floors, level = [], -depth
    for i, floor in enumerate(spec["floors"]):
        name = floor["name"]
        theme = inside if floor["interiorStyle"] == "Project style" else STYLES.get(floor["interiorStyle"])
        floor_site = sites[i]
        floor_x0 = floor_site["x"]
        floor_x1 = floor_x0 + floor_site["width"]
        floor_length = floor_site["length"]
        floor_z1 = z0 + floor_length
        rooms, access_paths, layout_mode = room_layouts[i]
        wall_id, floor_id = (component_id(floor["uid"], key) for key in ("wall", "flooring"))
        interior = components.add(wall_id, "wall", f"{name} interior walls", [c, level, z0],
                                  color=theme[2] if theme else floor["color"], material="Plaster" if theme else floor["material"])
        floor_colors = {"Timber": "#c7aa83", "Stone": "#baa996", "Concrete": "#aeb3aa", "Plaster": "#e5ded0",
                        "Brick": "#bd9680", "Marble": "#ece3d6", "Ceramic": "#ddc5a8", "Cement": "#b4b5af",
                        "Glass": "#a5bdc2", "Steel": "#7d8282", "Aluminum": "#b1b5b6", "Composite": "#948d80"}
        floor_finish = theme[3] if theme else floor["floorMaterial"]
        components.add(floor_id, "flooring", f"{name} flooring", [c, level, (z0 + z1) / 2],
                       color=floor_colors[floor_finish], material=floor_finish, **({"style": theme[5]} if theme else {}))
        ceiling_slab = roof_style["thickness"] if i + 1 == len(spec["floors"]) else (
            spec["customizations"].get(component_id(spec["floors"][i + 1]["uid"], "flooring"), {}).get("thickness", .18))
        ceiling = floor["height"] - ceiling_slab
        holes = {side: [] for side in SIDES}
        if i == ground_index:
            portals = [(spec["entrance"], "main-door", "Main entrance door", 1.25)]
            if spec["emergency"]:
                portals.append((spec["exit"], "exit-door", "Emergency exit door", 1.15))
            for key, id_, label in (("serviceEntrance", "service-door", "Service entrance door"),
                                     ("rearEntrance", "rear-door", "Rear entrance door")):
                if spec[key] != "None":
                    portals.append((spec[key], id_, label, 1.10))
            for side, id_, label, width in portals:
                horizontal = side in ("North", "South")
                x, z, dx, dz = entry_points[side]
                start, end = (cl - .2, cr + .2) if horizontal else (z0, north + .06)
                cut, center = doorway(id_, label, entry_centers[side], start, end, ceiling, [x, level, z], width)
                holes[side].append(cut)
                entry_points[side] = [center if horizontal else x, z if horizontal else center, dx, dz]
                components.items[id_]["position"] = [entry_points[side][0], level, entry_points[side][1]]
        balcony = None
        balcony_id = component_id(floor["uid"], "balcony")
        if floor["balcony"]:
            deck = components.add(balcony_id, "balcony", f"{name} balcony deck", [c, level, floor_z1])
            left = c + deck["offset"] - deck["width"] / 2
            if left < floor_x0 or left + deck["width"] > floor_x1 or floor_z1 + deck["length"] > d - .10:
                raise ComponentError(f"{name}: the balcony projects beyond the permitted façade or plot.")
            balcony = rect(left, floor_z1, deck["width"], deck["length"])
            components.items[balcony_id]["position"] = [c + deck["offset"], level, floor_z1 + deck["length"] / 2]
        rail_id = component_id(floor["uid"], "railing")
        if balcony:
            components.add(rail_id, "railing", f"{name} balcony railing", [c, level, floor_z1 + balcony["length"]])
        if balcony and not holes["South"]:
            cut, _ = doorway(component_id(floor["uid"], "balcony-door"), f"{name} balcony door", corridor_center,
                             max(cl - .1, balcony["x"]), min(cr + .1, balcony["x"] + balcony["width"]), ceiling,
                             [corridor_center, level, floor_z1], 1.18)
            holes["South"].append(cut)
        # Light the end passages on both façades without crossing a door opening.
        for side in (() if floor["belowGrade"] else ("North", "South")):
            for start, end in ((floor_x0 + .36, c - .94), (c + .94, floor_x1 - .36)):
                if end - start >= .65:
                    cut = opening((start + end) / 2, min(1.42, end - start), .96, 2.04, "window")
                    if all(cut["end"] + .04 <= door["start"] or cut["start"] - .04 >= door["end"] for door in holes[side]):
                        holes[side].append(cut)
        walls = []
        across = defaultdict(list)
        for room in rooms:
            rx, rz, rw, rl = (room[key] for key in ("x", "z", "width", "length"))
            door_line, far_line = (rx, rx + rw) if room["side"] == "East" else (rx + rw, rx)
            mid = rz + rl / 2
            if room["height"] > ceiling + 1e-8:
                raise ComponentError(f"{room['name']}: the slab thickness leaves insufficient clear height.")
            if interior["thickness"] >= min(rw, rl) / 2:
                raise ComponentError(f"{room['name']}: the wall thickness exceeds the room clearance.")
            cross = room["access"] in ("North", "South")
            door_at = rz if room["access"] == "North" else rz + rl
            for edge in (rz, rz + rl):
                if not cross or edge != door_at:
                    across[round(edge, 4)].append((rx, rx + rw))
            axis = "x" if cross else "z"
            door_line = door_at if cross else door_line
            start, length = (rx, rw) if cross else (rz, rl)
            center = start + length / 2
            position = [center, level, door_line] if cross else [door_line, level, center]
            if room["openUse"] != "None":
                aperture = opening(center, min(1.48, length - .30), kind="gap")
            else:
                aperture, _ = doorway(component_id(room["uid"], "door"), f"{name} / {room['name']} door", center,
                                      start, start + length, ceiling, position, 1.02)
                aperture["hingeSign"] = 1 if room["access"] in ("West", "South") else -1
                door_design = components.items[aperture["component"]]["settings"]
                room_depth = rl if cross else rw
                if door_design["mechanism"] == "Swing" and aperture["end"] - aperture["start"] > room_depth + .05:
                    raise ComponentError(f"{room['name']}: the door leaf is too wide to open inside this room.")
                leaf = door_design["width"] / (2 if door_design["panels"] == "Double" else 1)
                hall = access_paths[0]["length"] if cross else spec["corridor"]
                if door_design["mechanism"] == "Swing" and door_design["direction"] == "Outward" and hall - leaf < .45:
                    raise ComponentError(f"{room['name']}: the outward door leaf would block the hallway.")
            walls.append(wall(axis, door_line, start, start + length, [aperture]))
            if cross:
                walls.append(wall("z", rx if room["side"] == "East" else rx + rw, rz, rz + rl))
            # Reserve one opening on the nearby facade and a light opening on the outer room wall.
            glass = []
            if room["window"] and not floor["belowGrade"]:
                id_ = component_id(room["uid"], "window")
                win = components.add(id_, "window", f"{name} · {room['name']} windows",
                                     [far_line, level + .94, mid], width=min(1.22, rl - .3))
                span = win["count"] * win["width"] + .22 * (win["count"] - 1)
                top = win["sill"] + win["height"]
                left = mid + win["offset"] - span / 2
                if left < rz + .10 or left + span > rz + rl - .10 or top > ceiling - .08:
                    raise ComponentError(f"{room['name']}: the windows exceed the available wall. Adjust their size, count, or placement.")
                for number in range(win["count"]):
                    center = left + win["width"] / 2 + number * (win["width"] + .22)
                    glass.append(dict(opening(center, win["width"], win["sill"], top, "window"), component=id_))
            ceiling_id = component_id(room["uid"], "ceiling")
            room_ceiling = components.add(ceiling_id, "ceiling", f"{name} · {room['name']} ceiling",
                                          [rx + rw / 2, level + room["height"], mid])
            if room_ceiling["style"] != "Simple" and room["height"] - room_ceiling["drop"] < 1.94:
                raise ComponentError(f"{room['name']}: reduce the decorative ceiling drop to keep it clear of the walkthrough.")
            components.add(component_id(room["uid"], "accent"), "accent", f"{name} · {room['name']} accent wall",
                           [rx + rw / 2, level + room["height"] / 2, rz])
            for kind in ("furniture", "lighting"):
                if kind == "furniture" and not room["furniture"]:
                    continue
                item = components.add(component_id(room["uid"], kind), kind, f"{name} · {room['name']} {kind}",
                                      [rx + rw / 2, level, mid])
                if abs(item["offsetX"]) > rw / 2 - .25 or abs(item["offsetZ"]) > rl / 2 - .25:
                    raise ComponentError(f"{room['name']}: {kind} placement is outside its room.")
                components.items[component_id(room["uid"], kind)]["position"] = [rx + rw / 2 + item["offsetX"],
                    level + (room["height"] if kind == "lighting" else 0), mid + item["offsetZ"]]
            for piece in room["items"]:
                id_ = component_id(piece["uid"], "furnishing")
                fw, fl, fh = FURNISHINGS[piece["asset"]]
                item = components.add(id_, "furnishing", f"{name} · {room['name']} · {piece['asset']}",
                                      [rx + rw / 2, level, mid], width=fw, length=fl, height=fh)
                theta = item["rotation"] * pi / 180
                dx = (item["width"] * abs(cos(theta)) + item["length"] * abs(sin(theta))) / 2
                dz = (item["length"] * abs(cos(theta)) + item["width"] * abs(sin(theta))) / 2
                if abs(item["offsetX"]) + dx > rw / 2 - .12 or abs(item["offsetZ"]) + dz > rl / 2 - .12 or item["height"] > room["height"]:
                    raise ComponentError(f"{piece['asset']} does not fit inside {room['name']}. Resize, rotate, or reposition it.")
                info = components.items[id_]
                info["position"] = [rx + rw / 2 + item["offsetX"], level, mid + item["offsetZ"]]
                info["room"] = room["uid"]
                info["asset"] = piece["asset"]
            holes[room["side"]].extend(glass)
            walls.append(wall("z", far_line, rz, rz + rl, glass))
        walls.extend(shared_partitions(across))
        if has_stairs:
            near = stair_x + (stair_width if sign < 0 else 0)
            far = stair_x + (0 if sign < 0 else stair_width)
            high_door = [opening(stair["portals"]["high"][1], lane if not stair.get("spiral") else min(1.18, lane - .08))] if sideways else []
            walls.extend((wall("z", near, stair["z"], stair_end, high_door, style="stair"),
                          wall("z", far, stair["z"], stair_end, style="stair")))
            # A top-level dead-end is closed where there is no upward flight.
            if turning or sideways or i == 0:
                walls.append(wall("x", far_edge, stair_x, stair_x + stair_width, style="stair"))
            if i == len(spec["floors"]) - 1 and not open_roof:
                walls.append(wall("x", start_edge, stair_x, stair_x + (stair_width / 2 if turning else stair_width), style="stair"))
        if lift:
            lx, lz, lw, ll = (lift[k] for k in ("x", "z", "width", "length"))
            near = lx if sign < 0 else lx + lw
            walls.extend((wall("x", lz, lx, lx + lw), wall("x", lz + ll, lx, lx + lw),
                          wall("z", lx + lw if sign < 0 else lx, lz, lz + ll),
                          wall("z", near, lz, lz + ll, [opening(lz + ll / 2, 1.05, kind="lift")])))
        walls.extend(shell(floor_x0, z0, floor_x1, floor_z1, holes))
        for segment in walls:
            id_ = "facade" if segment["style"] == "outside" else "stairs" if segment["style"] == "stair" else wall_id
            segment["component"] = id_
            segment["thickness"] = components.items[id_]["settings"].get("thickness", .14) if id_ != "stairs" else .14
        floors.append(dict({**floor, "rooms": rooms}, y=round(level, 3), walls=walls, balconyRect=balcony,
                           circulation=access_paths, layoutMode=layout_mode,
                           visualStyle=spec["interiorStyle"] if floor["interiorStyle"] == "Project style" else floor["interiorStyle"],
                           flooring=floor_id, railing=rail_id, balcony=balcony_id, ceiling=ceiling, footprint=floor_site,
                           corridor=rect(cl, z0, cr - cl, floor_length),
                           flight=has_stairs and (i < len(spec["floors"]) - 1 or open_roof)))
        level += floor["height"]
    roof_walls = []
    if open_roof:
        lx, lz = stair["x"], stair["z"]
        rx, rz = lx + stair["width"], stair_end
        roof_walls = [wall("z", lx, lz, rz, style="outside"), wall("z", rx, lz, rz, style="outside"),
                      wall("x", lz, lx, rx, style="outside"), wall("x", rz, lx, rx, style="outside")]
        if sideways:
            roof_walls[0 if sign > 0 else 1]["openings"] = [opening(stair["portals"]["high"][1],
                                                                    min(1.18, lane - .08) if stair.get("spiral") else lane)]
        else:
            exit_edge = start_edge if turning else far_edge
            exit_x = stair["path"][-1][0] if turning else (lx + rx) / 2
            roof_walls[2 if exit_edge == lz else 3]["openings"] = [opening(exit_x, lane)]
        for segment in roof_walls:
            segment["component"] = "roof"
    entrance = entry_points[spec["entrance"]]
    ex, ez, dx, dz = entrance
    components.add("outdoor-light", "lighting", "Outdoor entrance lights", [ex - dx * .42, 0, ez - dz * .42],
                   style="Decorative", width=.25, color="#f5d69c")
    gate_layout["connection"] = entrance_connection(gate_layout, entrance, spec["entrance"], p)
    components.add("pathway", "pathway", "Entrance pathway", [gate_layout["x"], 0, gate_layout["z"]])
    if garden and gate_layout["side"] == "North" and garden["x"] < gate_layout["x"] < garden["x"] + garden["width"]:
        gate_layout["warnings"].append("Keep planting clear of the marked pedestrian approach.")
    plates = [floor["footprint"] for floor in floors]
    projection = [floor["footprint"] for floor in floors if not floor["belowGrade"]]
    projection.extend(floor["balconyRect"] for floor in floors if floor["balconyRect"])
    actual = union_area(projection)
    if actual > limits["permitted"] + 1e-6:
        raise DesignError(f"The building projects over {actual:.2f} m² of a {limits['permitted']:.2f} m² limit. "
                          "Reduce the building or balcony dimensions, or choose a larger plot.")
    areas = dict(**limits, actual=actual, covered=sum(r["width"] * r["length"] for r in plates),
                 open=w * d - actual)
    return spec, dict(plot=p, footprint=footprint, areas=areas,
                      corridor=rect(cl, z0, cr - cl, z1 - z0),
                      stairs=stair if has_stairs else None, lift=lift, floors=floors,
                      roof=dict(y=round(level, 3), open=open_roof, walls=roof_walls, footprint=floors[-1]["footprint"]),
                      entrance=entrance, gate=spec["gate"], groundIndex=ground_index, ramp=ramp, front=spec["front"],
                      gateLayout=gate_layout, garage=garage, garden=garden, components=components.items)


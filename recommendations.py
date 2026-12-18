"""Generate, validate and compare dimensioned architectural concepts."""
from collections import Counter
from copy import deepcopy
from math import floor as round_down, sqrt

from customization import ComponentError, SCHEMAS
from design import DesignError, ROOMS, envelope, footprint_limits, make_plan, new_floor, new_room, sample

PROFILES = (
    ("Maximum bedrooms", "Bedroom", 1.0, 0, "Custom"),
    ("Spacious family", "Drawing room", 1.13, 0, "Contemporary"),
    ("Open-plan modern", "TV lounge", 1.16, 0, "Modern"),
    ("Parking-focused", "Storage", .94, 2, "Modern"),
    ("Luxury", "Dining room", 1.25, 1, "Luxury"),
    ("Budget-friendly", "Storage", .83, 0, "Minimalist"),
)
WORKPLACE_PROFILES = (("Office-focused", "Reception", 1.05, 1, "Contemporary"),
                      ("Commercial layout", "Shop", 1.02, 2, "Modern"))
MIN_DEPTH = {"Bedroom": 2.05, "Bathroom": 1.55, "Kitchen": 1.75, "Living room": 2.0,
             "TV lounge": 2.0, "Drawing room": 2.0, "Dining room": 1.8, "Storage": 1.50}
FURNITURE = {
    "Bedroom": "Unfurnished", "Bathroom": "Toilet and basin", "Kitchen": "Cabinets, counter and appliances",
    "TV lounge": "Sofa, cushions and TV unit", "Drawing room": "Sofa and coffee table",
    "Living room": "Sofa and coffee table", "Dining room": "Table and chairs", "Storage": "Shelving",
    "Office": "Desk and chair", "Shop": "Counter and display shelves",
}

def room_design(kind, index, bay, length, scale):
    room = new_room(kind, kind if index == 1 else f"{kind} {index}")
    room["width"] = round(max(1.5, min(ROOMS[kind][0] * scale, bay - .08)), 2)
    room["length"] = round(max(MIN_DEPTH.get(kind, 1.75), min(ROOMS[kind][1] * scale, length * .54)), 2)
    room["height"] = 2.60 if scale >= .9 else 2.45
    minimum_width, minimum_length = {"Bathroom": (1.5, 1.55), "Kitchen": (1.65, 1.75)}.get(kind, (2.1, 2.05))
    room["furniture"] = room["width"] >= minimum_width and room["length"] >= minimum_length
    return room

def candidate(project, count, profile):
    label, extra, space, parking, style = profile
    plot, kind = project["plot"], project["kind"]
    family = {"Villa": "Residential", "Shopping": "Commercial", "Custom": "Residential"}.get(kind, kind)
    proposal = sample(kind, count)
    proposal.update(name=project["name"], plot=deepcopy(plot), roads=[], parking=parking,
                    rooftop="Closed", garden=False, corridor=1.25 if plot["width"] < 10 else 1.55,
                    exteriorStyle=style, interiorStyle=style)
    proposal.update(entrance=project["entrance"], stairs=project["stairs"], parkingCover=project["parkingCover"],
                    elevator=project["elevator"] or label == "Office-focused" and count >= 3 and plot["area"] >= 400)
    proposal["front"] = project["front"]
    proposal["basementAccess"] = deepcopy(project["basementAccess"])
    if project.get("roads"):
        proposal["roads"] = list(project["roads"])
        proposal["gate"] = project["gate"] if project["gate"] in proposal["roads"] else proposal["roads"][0]
    x0, z0, x1, z1 = envelope(plot, parking or proposal["basementAccess"]["enabled"])
    if parking and proposal["basementAccess"]["enabled"]:
        x1 -= proposal["basementAccess"]["width"] + .38
    width, length = x1 - x0, z1 - z0
    limits = footprint_limits(plot)
    available = limits["permitted"]
    if width < 4.2 or length < 5.35:
        raise DesignError("The plot leaves too little width or depth for usable rooms and circulation.")
    if plot["area"] > 450:
        width, length = min(width, 16 if label == "Budget-friendly" else 21), min(length, 23 if label == "Budget-friendly" else 29)
    reduction = min(1, sqrt(available / (width * length)) * .998) if width * length > available else 1
    width, length = [round_down((side * reduction + 1e-9) * 100) / 100 for side in (width, length)]
    if width < 4.2 or length < 5.35:
        raise DesignError("The open-space requirement leaves too little usable building footprint.")
    compact = width < 8.2 or length < 12
    # Preserve room layouts on tight plots. Optional balconies are suggested
    # only when there is room for their standard deck outside the floor plate.
    deck_width = SCHEMAS["balcony"]["width"]["default"]
    deck_depth = SCHEMAS["balcony"]["length"]["default"]
    balcony_allowed = (available - width * length >= deck_width * deck_depth
                       and plot["length"] - z0 - length >= deck_depth + .10)
    proposal["garden"] = not compact and plot["area"] >= 125
    if not compact and count > 1 and label in ("Luxury", "Spacious family"):
        proposal["rooftop"] = "Terrace"
    scale = min(1.15, max(.58, min(width / 12.5, length / 16) * space))
    bay = (width - proposal["corridor"]) / 2 - .15
    if bay < 1.58:
        raise DesignError("Allow more plot width for rooms beside the corridor.")
    if "stairs" in project["customizations"]:
        proposal["customizations"] = {"stairs": deepcopy(project["customizations"]["stairs"])}
    for i in range(count):
        floor = new_floor(i, kind)
        floor.update(height=2.85 if compact else 3.15, balcony=i > 0 and not compact and balcony_allowed,
                     footprintWidth=width if i == 0 else None, footprintLength=length if i == 0 else None)
        if family in ("Residential", "Apartment", "Mixed-use"):
            lounge = "TV lounge" if label == "Open-plan modern" else "Living room"
            core = ["Bathroom", "Kitchen", lounge] if i == 0 else ["Bedroom", "Bathroom"]
            if i == 0 and (count == 1 or not compact):
                core.insert(0, "Bedroom")
            optional = ([extra, "Bedroom"] if label != "Maximum bedrooms" else ["Bedroom"] * 3)
            if i == 0 and extra == lounge:
                optional.remove(extra)
            if i == 0 and label == "Spacious family":
                optional.append("Dining room")
            if label == "Luxury":
                optional += ["Bedroom", "Storage"]
        else:
            primary = "Shop" if family == "Commercial" and i == 0 else "Office"
            core, optional = [primary, "Bathroom"], ["Reception", primary, "Storage", "Meeting room"]
            if label == "Office-focused":
                core = [primary, "Reception", "Meeting room", "Bathroom"]
        if compact and i == 0:
            optional = optional[:1]
        room_counts = {}
        floor["rooms"] = []
        for room_kind in core + optional:
            room_counts[room_kind] = room_counts.get(room_kind, 0) + 1
            floor["rooms"].append(room_design(room_kind, room_counts[room_kind], bay, length - 2.4, scale))
        floor["_required"] = len(core)
        proposal["floors"][i] = floor
    if project["floors"][0]["belowGrade"]:
        base = deepcopy(project["floors"][0])
        base["_required"] = len(base["rooms"])
        proposal["floors"].insert(0, base)
    return proposal, compact

def compact_residential(project, count, profile):
    """Propose measured, furnished two-storey homes without changing the plot."""
    label, _, _, requested_parking, style = profile
    plot = project["plot"]
    proposal = sample(project["kind"], count)
    proposal.update(name=project["name"], plot=deepcopy(plot), rooftop="Closed", garden=False,
                    corridor=1.25, parking=0, front=project["front"], roads=list(project["roads"]),
                    gate=project["gate"], entrance=project["entrance"], stairs=project["stairs"],
                    exteriorStyle=style, interiorStyle=style, parkingCover=project["parkingCover"],
                    elevator=project["elevator"], emergency=project["emergency"], exit=project["exit"])
    if "stairs" in project["customizations"]:
        proposal["customizations"] = {"stairs": deepcopy(project["customizations"]["stairs"])}
    for item in proposal["floors"]:
        item.update(height=2.80, balcony=False)

    # These are proposals. The measured dimensions become ordinary fixed requirements on selection.
    # Keep a bedroom and bathroom upstairs and a usable cooking and living space on the ground floor.
    use = "Kitchen and dining" if label == "Spacious family" else "Kitchen and lounge"
    preferred = {"Open-plan modern": (2.45, 3.12), "Spacious family": (2.32, 3.40),
                 "Budget-friendly": (2.05, 2.64), "Luxury": (2.55, 3.10)}.get(label, (2.25, 2.90))
    plot_area = plot["width"] * plot["length"]
    wc_possible = plot_area >= 85
    attempts = [(preferred, wc_possible, requested_parking if plot_area >= 115 else 0),
                (preferred, False, 0), ((2.10, 2.70), False, 0), ((2.02, 2.55), False, 0)]
    last_error = None
    for (width, length), guest_wc, parking in dict.fromkeys(attempts):
        proposal["parking"] = parking
        room = new_room("TV lounge", "Open kitchen, dining and TV lounge" if use.endswith("dining") else "Open kitchen and TV lounge")
        room.update(width=width, length=length, height=2.48, openUse=use)
        bedroom = new_room("Bedroom")
        bedroom.update(width=2.08 if width < 2.30 else 2.28, length=2.50, height=2.48)
        bath = new_room("Bathroom")
        bath.update(width=1.53, length=1.66, height=2.45)
        proposal["floors"][0]["rooms"] = [room]
        if guest_wc:
            proposal["floors"][0]["rooms"].append(dict(bath, name="Guest bathroom"))
        proposal["floors"][1]["rooms"] = [bedroom, bath]
        try:
            return make_plan(proposal)
        except (DesignError, ComponentError) as error:
            last_error = error
    raise last_error


def solved_profile(project, count, profile):
    plot = project["plot"]
    if (count == 2 and not project["floors"][0]["belowGrade"] and project["kind"] in ("Residential", "Villa")
            and (plot["area"] <= 135 or min(plot["width"], plot["length"]) < 7.6)):
        return compact_residential(project, count, profile)
    proposal, compact = candidate(project, count, profile)
    room_sets = [deepcopy(floor["rooms"]) for floor in proposal["floors"]]
    minimum = [floor.pop("_required") for floor in proposal["floors"]]
    error = None
    for attempt in range(6):
        try:
            spec, plan = make_plan(proposal)
        except (DesignError, ComponentError) as failure:
            error = failure
            if attempt == 0 and proposal["rooftop"] != "Closed":
                proposal["rooftop"] = "Closed"
            elif attempt <= 1:
                for floor, required in zip(proposal["floors"], minimum):
                    floor["rooms"] = floor["rooms"][:required]
            elif attempt == 2:
                for floor in proposal["floors"]:
                    for room in floor["rooms"]:
                        room["length"] = round(max(MIN_DEPTH.get(room["kind"], 1.6), room["length"] * .88), 2)
            else:
                break
        else:
            if profile[0] == "Maximum bedrooms" and attempt and project["kind"] in ("Residential", "Apartment", "Mixed-use"):
                for i, rooms in enumerate(room_sets):
                    for room in rooms[minimum[i]:]:
                        if room["kind"] != "Bedroom":
                            continue
                        trial = deepcopy(spec)
                        room = {**room, "length": MIN_DEPTH["Bedroom"]}
                        trial["floors"][i]["rooms"].append(room)
                        try:
                            spec, plan = make_plan(trial)
                        except (DesignError, ComponentError):
                            break
            return spec, plan
    raise error

def summarize(spec, plan, name):
    rows = []
    def add(label, width, length, height, placement, furniture="", floor=None, room=None, apply=None, side=None, opening=None):
        rows.append(dict(name=label, width=width, length=length, height=height,
                         area=round(width * length, 2) if width is not None and length is not None else None,
                         placement=placement, furniture=furniture, floor=floor, room=room, apply=apply, side=side, opening=opening))
    for index, floor in enumerate(plan["floors"]):
        for room in floor["rooms"]:
            furnishings = FURNITURE.get(room["kind"], "")
            if room["kind"] == "Dining room":
                seats = room["diningSeats"]
                furnishings = f"Table about .91 × {.28 + seats * .245:.2f} m, {seats} chairs"
            add(room["name"], room["width"], room["length"], room["height"], f"{floor['name']} · {room['side']} side",
                furnishings if room["furniture"] else "Keep the passage clear in this compact room",
                index, room["uid"], side=room["side"])
        corridor = floor["corridor"]
        add("Corridor", corridor["width"], corridor["length"], floor["ceiling"], floor["name"], apply="corridor")
        wall = plan["components"][floor["uid"] + ":wall"]["settings"]
        add("Interior wall thickness", wall["thickness"], None, floor["ceiling"], floor["name"])
        if floor.get("balconyRect"):
            bay = floor["balconyRect"]
            add("Balcony", bay["width"], bay["length"], None, f"{floor['name']} · South", floor=index, apply="balcony")
    gate = plan["components"]["gate"]["settings"]
    add("Main gate", gate["width"], gate["thickness"], gate["height"], spec["gate"], apply="gate")
    if plan["stairs"]:
        q = plan["stairs"]
        direction = "south to north" if q["reversed"] else "north to south"
        add("Stair core", q["width"], q["length"], spec["floors"][0]["height"],
            f"{q['style']} / {q['side']} / {direction}", apply="stairs")
    if plan["lift"]:
        lift = plan["lift"]
        add("Elevator shaft", lift["width"], lift["length"], round(plan["roof"]["y"] - plan["floors"][0]["y"], 2),
            "Aligned access core", apply="elevator")
    if plan["garage"]:
        bay = plan["garage"][0]
        add(f"Parking · {len(plan['garage'])} bay(s)", bay["width"], bay["length"], None, "East side", "Passenger vehicle", apply="parking")
    if plan["garden"]:
        q = plan["garden"]
        add("Garden", q["width"], q["length"], None, "North of the building", apply="garden")
    if plan["roof"]["open"]:
        q = plan["roof"]["footprint"]
        add("Roof terrace", q["width"], q["length"], None, "Rooftop", apply="rooftop")
    locations = {room["uid"]: (i, room["name"], room["kind"])
                 for i, floor in enumerate(spec["floors"]) for room in floor["rooms"]}
    floor_ids = {floor["uid"]: i for i, floor in enumerate(spec["floors"])}
    for key, item in plan["components"].items():
        if item["kind"] in ("door", "window"):
            q = item["settings"]
            prefix, separator, suffix = key.partition(":")
            if prefix in locations:
                level, room, kind = locations[prefix]
                target = dict(floor=level, name=room, kind=kind, suffix=suffix)
            elif suffix == "balcony-door" and prefix in floor_ids:
                target = dict(floor=floor_ids[prefix], suffix=suffix)
            elif not separator:
                target = dict(id=key)
            else:
                target = None
            add(item["name"], q["width"], None, q["height"], "Wall opening", opening=target)
    bedrooms = sum(room["kind"] == "Bedroom" for floor in plan["floors"] for room in floor["rooms"])
    baths = sum(room["kind"] == "Bathroom" for floor in plan["floors"] for room in floor["rooms"])
    footprint = plan["footprint"]
    ramp = plan.get("ramp")
    if ramp:
        add("Basement vehicle ramp", ramp["width"], ramp["length"], ramp["depth"], ramp["side"] + " vehicle entrance")
        add("Basement parking", ramp["bay"]["width"], ramp["bay"]["length"], ramp["depth"], "Basement",
            f"{ramp['capacity']} passenger vehicle(s), tandem arrangement")
    return dict(name=name, project=spec, plan=plan, rows=rows, floors=len(spec["floors"]), bedrooms=bedrooms, bathrooms=baths,
                parking=spec["parking"], footprint=footprint,
                openArea=round(plan["areas"]["open"], 2))

def recommend(project, requested=0, only=None, limit=None, closest=False):
    if type(requested) is not int or not 0 <= requested <= 12:
        raise DesignError("Select automatic storeys or a count between 1 and 12.")
    count = requested or (1 if project["plot"]["area"] < 110 else 2 if project["plot"]["area"] < 420 else 3)
    options, failures = [], []
    profiles = PROFILES + WORKPLACE_PROFILES if project["kind"] in ("Commercial", "Office", "Mixed-use", "Shopping") else PROFILES
    if limit is not None:
        if type(limit) is not int or not 1 <= limit <= 8:
            raise DesignError("Choose between one and eight suggested models.")
        order = {name: i for i, name in enumerate(("Office-focused", "Commercial layout", "Open-plan modern", "Spacious family", "Budget-friendly"))}
        profiles = sorted(profiles, key=lambda profile: order.get(profile[0], len(order)))
    for profile in profiles:
        if only and profile[0] != only:
            continue
        try:
            try:
                spec, plan = solved_profile(project, count, profile)
            except (DesignError, ComponentError):
                if requested or count == 1:
                    raise
                spec, plan = solved_profile(project, 1, profile)
            options.append(summarize(spec, plan, profile[0]))
            if limit and len(options) == limit:
                break
        except (DesignError, ComponentError) as error:
            failures.append(dict(name=profile[0], reason=str(error)))
    if closest:
        def distance(option):
            source = project["floors"]
            target = option["project"]["floors"]
            score = 0
            for original, proposed in zip(source, target):
                a = Counter(room["kind"] for room in original["rooms"])
                b = Counter(room["kind"] for room in proposed["rooms"])
                score += sum((a - b).values()) + sum((b - a).values())
                score += .15 * abs(sum(room["width"] * room["length"] for room in original["rooms"])
                                   - sum(room["width"] * room["length"] for room in proposed["rooms"]))
            return score
        options.sort(key=distance)
    return dict(options=options, unavailable=failures, closest=closest)

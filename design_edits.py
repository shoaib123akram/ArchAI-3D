"""Compare validated versions and propose bounded, explicit room alternatives."""
from copy import deepcopy

from customization import ComponentError
from design import DesignError, PLACEMENTS, make_plan, placement_zone

FIELDS = ("width", "length", "height", "placement")


def rooms(project):
    return {room["uid"]: (floor["name"], room) for floor in project["floors"] for room in floor["rooms"]}


def changes(before, after):
    old, new = rooms(before), rooms(after)
    result = []
    for uid in dict.fromkeys((*old, *new)):
        floor, room = new.get(uid) or old[uid]
        if uid not in old or uid not in new:
            result.append(dict(floor=floor, room=room["name"], field="Room", before="Present" if uid in old else "Absent",
                               after="Present" if uid in new else "Absent"))
            continue
        for field in FIELDS:
            first, last = old[uid][1][field], room[field]
            if first != last:
                result.append(dict(floor=floor, room=room["name"], field=field.title(), before=first, after=last,
                                   unit="m" if field != "placement" else ""))
    return result


def alternative(before, candidate):
    original, target = rooms(before), rooms(candidate)
    modified = [(uid, field) for uid in target.keys() & original.keys() for field in FIELDS
                if original[uid][1][field] != target[uid][1][field]]
    if len(modified) != 1:
        return None
    uid, field = modified[0]
    previous, goal = original[uid][1][field], target[uid][1][field]
    if field == "placement" and goal in PLACEMENTS:
        x0, x1, z0, z1 = placement_zone(goal)
        def distance(place):
            a, b, c, d = placement_zone(place)
            return (a + b - x0 - x1) ** 2 + (c + d - z0 - z1) ** 2
        options = sorted((place for place in PLACEMENTS if place != goal), key=distance)[:5]
    elif field != "placement":
        options = [round(previous + (goal - previous) * factor, 4) for factor in (.75, .5, .25, .125, .0625)]
    else:
        return None
    for value in options:
        if value == previous:
            continue
        trial = deepcopy(candidate)
        name, room = rooms(trial)[uid]
        room[field] = value
        try:
            project, plan = make_plan(trial)
        except (DesignError, ComponentError):
            continue
        label = f"{room['name']} / {name}: {value}" + (" m" if field != "placement" else "")
        return dict(project=project, plan=plan, label=label, changes=changes(before, project))
    return None


def describe_project(message, spec, active):
    """Ground inspection requests in the currently solved plan."""
    from assistant_nlp import contains, find_floor, find_room, normalize, room_types

    source = normalize(message)
    if not contains(source, "inspect|where is|actual dimensions|current footprint|available footprint|how much"):
        return None
    if contains(source, "tour|walkthrough"):
        return None
    if contains(source, "footprint|covered area|open area"):
        _, plan = make_plan(spec)
        areas = plan["areas"]
        return (f"Available after setbacks: {areas['available']:.2f} m². "
                f"Projected building: {areas['actual']:.2f} m². "
                f"Covered floor area: {areas['covered']:.2f} m².")
    if contains(source, "stairs") and not room_types(source):
        _, plan = make_plan(spec)
        stair = plan["stairs"]
        return (f"The aligned {stair['style'].lower()} staircase is on the {stair['side'].lower()} side. "
                f"It has {stair['lane']:.2f} m clear flight width and {stair['landingDepth']:.2f} m reserved landings."
                if stair else "The current design has no connecting stair.")
    types = room_types(source)
    if not types:
        return None
    _, plan = make_plan(spec)
    index, _ = find_floor(source, active, spec["floors"])
    if index >= len(spec["floors"]):
        raise DesignError("That floor is not in this building.")
    floor = plan["floors"][index]
    room = find_room(source, floor["rooms"], types[0][2])
    return (f"{room['name']} on {floor['name']} measures {room['width']:g} m wide by {room['length']:g} m long "
            f"with {room['height']:g} m clear height. Its plan origin is {room['x']:g} m east and "
            f"{room['z']:g} m south of the plot's north-west corner.")

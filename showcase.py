"""One public architectural example made with the same solver as Design Studio."""

import json
from pathlib import Path

from design import make_plan, new_floor, new_room, sample

SPACES = [
    dict(key=key, name=name, description=description, kind=kind)
    for key, name, description, kind in [
        ("residence", "Complete House", "The three above-ground storeys, roof terrace and site of Courtyard Residence.", None),
        ("bedroom", "Bedroom", "An unfurnished bedroom with clear floor space and a measured window opening.", "Bedroom"),
        ("kitchen", "Kitchen", "The fitted kitchen from the ground-floor layout.", "Kitchen"),
        ("bathroom", "Bathroom", "The ground-floor bathroom with its generated fixtures.", "Bathroom"),
        ("lounge", "TV Lounge", "The ground-floor family room with seating and a media wall.", "TV lounge"),
        ("drawing", "Drawing Room", "The front reception room in the house plan.", "Drawing room"),
        ("dining", "Dining Area", "The dedicated dining room from the ground-floor brief.", "Dining room"),
        ("garage", "Garage", "The open-sided covered parking bay beside the house.", None),
        ("basement", "Basement Parking", "The separate vehicle ramp and below-grade parking bay.", None),
        ("staircase", "Staircase", "The actual stair flight from the ground floor to the first floor.", None),
        ("balcony", "Balcony", "The generated first-floor deck and glazed railing.", None),
        ("entrance", "Main Entrance", "The main door and the route from the site gate.", None),
        ("rooftop", "Rooftop", "The roof terrace above the second floor, reached by the house staircase.", None),
    ]
]

STEPS = [
    dict(name="Configure Your Plot", image="step-plot", alt="The plot boundary and ground-floor plan of Courtyard Residence",
         description="Set the plot dimensions and choose the building type, number of storeys, and basement."),
    dict(name="Explore Suggested Models", image="step-models", alt="Courtyard Residence and its measured plan",
         description="Compare architectural layouts and room dimensions for your plot."),
    dict(name="Customize Your Design", image="step-customize", alt="The main entrance and materials of the example house",
         description="Adjust room sizes, gate, stairs and materials in Design Studio or make validated changes with the AI Assistant."),
    dict(name="Experience Your Building", image="step-experience", alt="Cutaway of Courtyard Residence showing its interior floors",
         description="Orbit the exterior or inspect individual storeys, interiors and plans."),
]

def build_showcase():
    project = sample()
    project.update(name="Courtyard Residence", exteriorStyle="Modern", interiorStyle="Contemporary",
                   exterior="#c4bfaf", exteriorMaterial="Stone", parkingCover=True, showCars=True,
                   rooftop="Terrace", front="South", roads=["South"], corridor=1.9,
                   basementAccess=dict(enabled=True, side="South", width=3.35, gradient=18, capacity=1))
    project["plot"].update(width=29, length=32)
    ground, first, second = project["floors"]
    ground.update(footprintWidth=17.2, footprintLength=19.4, height=3.35,
                  rooms=[new_room(kind) for kind in ("TV lounge", "Kitchen", "Dining room", "Drawing room", "Bathroom")])
    first.update(footprintWidth=16.1, footprintLength=18.1, balcony=True)
    second.update(footprintWidth=14.3, footprintLength=16.5, balcony=True)
    project["floors"].insert(0, new_floor(-1, "Residential"))
    customizations = {
        "facade": dict(material="Stone", color="#d6d2c8", style="Coursed"),
        "boundary": dict(color="#b8b3a5", style="Coursed", height=1.05),
        "gate": dict(style="Modern horizontal", color="#394840", width=3.5),
        "parking": dict(offset=19, height=2.7),
        "roof": dict(style="Tiles", seating="Bench"),
    }
    project["customizations"] = customizations
    for level, floor in enumerate(project["floors"], 1):
        floor["uid"] = f"{level:04x}00000000"
        for index, room in enumerate(floor["rooms"], 1):
            room["uid"] = f"{level:04x}{index:08x}"
        if floor["balcony"]:
            customizations[floor["uid"] + ":balcony"] = dict(width=5.2, length=1.65)
            customizations[floor["uid"] + ":railing"] = dict(style="Glass infill")
    spec, plan = make_plan(project)
    return dict(project=spec, plan=plan)

if __name__ == "__main__":
    target = Path(__file__).parent / "static" / "showcase" / "house.json"
    target.write_text(json.dumps(build_showcase(), ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")

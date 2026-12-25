"""Measured showcase examples for the public product homepage."""

SPACES = [
    ("residence", "Complete House", "A modern three-storey home with covered parking, layered balconies and a planted terrace.", 12.4, 11.8, 9.8),
    ("bedroom", "Bedroom", "An unfurnished bedroom with a wide window, oak flooring and a clear circulation zone.", 4.2, 4.5, 2.8),
    ("kitchen", "Kitchen", "Stone worktops and timber cabinetry surround a central preparation island.", 4.8, 4.2, 2.9),
    ("bathroom", "Bathroom", "A tiled wet area, glass shower screen and floating vanity.", 3.3, 3.6, 2.7),
    ("lounge", "TV Lounge", "A low sofa and timber media wall anchor an open family room.", 5.4, 4.8, 2.9),
    ("dining", "Dining Area", "A solid oak table and pendant lighting define a six-seat dining area.", 4.6, 4.5, 2.9),
    ("drawing", "Drawing Room", "A conversation area with balanced seating, stone accents and deep glazing.", 5.4, 5.0, 3.0),
    ("garage", "Garage", "A sheltered single-car bay with a clear drive-in path and a timber sectional door.", 4.3, 6.5, 3.0),
    ("basement", "Basement Parking", "Two parking bays meet a sloped entry ramp beneath a concrete slab.", 8.0, 8.8, 3.0),
    ("staircase", "Staircase", "A straight timber stair with open steel railings and a landing.", 3.6, 6.3, 3.0),
    ("balcony", "Balcony", "A planted terrace with a glazed guardrail and a timber privacy screen.", 5.6, 2.7, 1.1),
    ("rooftop", "Rooftop", "A pergola, raised planters and low parapets shape an outdoor terrace.", 8.2, 7.1, 3.0),
    ("office", "Office Space", "Two workstations are arranged around a clear aisle with daylight from the rear glazing.", 6.2, 5.2, 3.0),
    ("gate", "Main Gate", "A slatted timber-and-steel gate framed by warm stone boundary piers.", 5.1, None, 1.8),
]
SPACES = [
    dict(key=key, name=name, description=description, width=width, length=length, height=height)
    for key, name, description, width, length, height in SPACES
]

STEPS = [
    dict(name="Configure Your Plot", image="step-plot", alt="Plot dimensions and boundary diagram",
         description="Select a plot size, dimensions, building type and number of storeys."),
    dict(name="Explore Suggested Models", image="step-models", alt="Suggested house models and measured floor plans",
         description="Review automatically suggested layouts and room dimensions."),
    dict(name="Customize Your Design", image="step-customize", alt="Interactive gate and placement controls",
         description="Set room placement, entrances, gates, parking, stairs and materials."),
    dict(name="Experience Your Building", image="step-experience", alt="Three-dimensional cutaway revealing rooms and terraces",
         description="Explore the complete model, individual floors and measured plans."),
]

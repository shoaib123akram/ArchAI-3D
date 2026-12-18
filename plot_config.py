"""Unit conversion and area-preserving rectangle suggestions."""
from math import isfinite, sqrt

SQFT = .09290304
ACRE = 43560 * SQFT
UNITS = ("marla", "kanal", "killa", "acre", "ft2", "m2", "yd2")
PRESETS = [(n, "marla") for n in (1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15)] + [(n, "kanal") for n in (1, 2, 5, 10, 20)] + [(n, "killa") for n in (1, 2, 5)]
MAX_SIDE = 2500
MAX_AREA = 2500000

class PlotError(ValueError):
    pass

def quantity(value, label, lower, upper):
    if type(value) not in (float, int) or not lower <= value <= upper or not isfinite(value):
        raise PlotError(f"{label} must be between {lower:g} and {upper:g}.")
    return value

def factor(unit, marla=272.25, per_kanal=20):
    if not isinstance(unit, str) or unit not in UNITS:
        raise PlotError("Choose a supported area unit.")
    return {"marla": marla * SQFT, "kanal": marla * per_kanal * SQFT, "acre": ACRE, "killa": ACRE,
            "ft2": SQFT, "m2": 1, "yd2": SQFT * 9}[unit]

def area_m2(value, unit, marla=272.25, per_kanal=20):
    return quantity(quantity(value, "Plot area", .000001, 30000000) * factor(unit, marla, per_kanal),
                    "Converted area in square meters", .01, MAX_AREA)

def suggestions(area):
    quantity(area, "Converted area in square meters", .01, MAX_AREA)
    return [dict(name=name, width=sqrt(area / ratio), length=sqrt(area * ratio))
            for name, ratio in (("Narrow", 2.45), ("Standard", 1.6), ("Wide", 1.23), ("Square", 1),
                                ("Deep", 2.0), ("Balanced", 1.4))]

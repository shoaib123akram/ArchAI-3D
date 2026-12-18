# ArchAI 3D project proposal

## Abstract

ArchAI 3D is a fifth-semester AI project that helps a user explore a proposed building before an architect makes professional drawings. A user confirms plot dimensions, gives requirements in English or Roman Urdu, and generates room layouts. The application turns those layouts into a navigable 3D model and saves the building brief for later revision.

## Problem statement

Early building discussions often happen through rough sketches or text messages. A small change to room dimensions can affect a corridor, nearby rooms and upper storeys. People also find it difficult to imagine a finished space from a sketch. This project asks whether a solver and a web-based walkthrough can make those trade-offs easier to see.

## Objectives

1. Gather plot area, regional unit settings, dimensions and building requirements in a single browser workspace.
2. Use bilingual natural-language processing to turn supported requests into structured edits.
3. Find feasible layouts with explicit room, corridor and vertical alignment constraints.
4. Show a 2D plan and a walkthrough from the same measurements.
5. Reopen and share local work through project saving and standard image and 3D exports.

## Scope

The prototype designs residential, commercial, office, apartment and mixed-use projects. It supports up to twelve storeys plus a roof and uses a corridor-based room layout. Users can enter dimensions or choose from multiple rectangular suggestions. The solver checks feasibility and offers several layout profiles for comparison. Structural design and construction documents require a qualified professional.

## Deliverables

- A local Windows launcher and browser dashboard.
- Bilingual design assistance, constrained layouts and interactive rendering.
- SQLite project storage, PNG floor plans and GLB models.
- User instructions, automated checks and a presentation-ready report.

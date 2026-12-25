# ArchAI 3D

**AI-assisted architectural design and interactive 3D visualization**

[**Launch the Live Demo →**](https://arch-ai-3d.vercel.app/)

ArchAI 3D is a browser-based design studio that turns plot dimensions and a room brief into coordinated 2D floor plans, a multi-storey 3D building, and an interactive walkthrough. It combines constraint-based layout generation with an assistant that understands architectural commands in English and Roman Urdu. Begin with a suggested model or design a layout from scratch.

The [homepage](https://arch-ai-3d.vercel.app/) opens with an interactive three-storey residence, scroll-driven architectural viewpoints, and 14 selectable space previews. Choose **Start Building** to open [Design Studio](https://arch-ai-3d.vercel.app/studio) at **Plot Configuration**. The studio's **Home** link keeps your current draft available in the same browser tab while you explore the homepage.

| Project information | Details |
| --- | --- |
| Developer Name | Shoaib Akram |
| SAP ID | 70177223 |
| Semester | 5th Semester |
| GitHub Repository | [shoaib123akram/ArchAI-3D](https://github.com/shoaib123akram/ArchAI-3D) |
| Live Deployment | [arch-ai-3d.vercel.app](https://arch-ai-3d.vercel.app/) |

ArchAI 3D produces conceptual architectural visualizations. A professional survey should establish legal plot boundaries, and qualified architecture and engineering professionals should review designs before construction.

## Features

- **Plot configuration.** Enter measured dimensions and choose Marla, Kanal or Killa presets or custom units. Review area conversions and footprint proportions.
- **Suggested models.** Compare constraint-checked building layouts and their room dimensions, circulation, and plans before opening a design in the studio.
- **2D floor plans.** Inspect floors individually, select rooms to see their dimensions, and export the selected plan as a PNG.
- **Interactive 3D studio.** Orbit the building, choose a floor, compare finishes and lighting, switch to manual first-person navigation, and export the assembled model as GLB.
- **AI Assistant.** Use English or Roman Urdu commands to adjust layout and design details.
- **Guided tours.** Start a floor tour or a full-building tour. The camera follows the layout through doors and stairs and pauses for room inspections.
- **Project editing.** Configure materials, gates, openings, basement ramps and other components. The live edition saves projects, revision history and reference images in the current browser. Export important work before clearing site data or changing devices. The local edition uses SQLite.

## Demonstration Guide

1. Open the [**Live Demo**](https://arch-ai-3d.vercel.app/), explore the showcase, and choose **Start Building**.
2. In **Plot Configuration**, choose a plot preset, a dimension pair, and a storey count. Continue to **Suggested Models**.
3. Choose **View Details** to inspect a floor plan, then use **Select Model** to open the design in the studio.
4. Try an assistant command such as `Add a balcony to the second floor` or `Main gate mashriq mein rakho`. Use **Floor** to inspect a storey and click a room to see its dimensions.
5. Switch to **Exterior** and orbit the model. Open **Guided Tour**, choose a floor or the full building, and start the tour.
6. Use the export controls to download a PNG of the selected plan or a GLB of the building model.

## Technologies Used

| Technology | Role |
| --- | --- |
| Python and Flask | Validation, application routes and APIs |
| Google OR-Tools CP-SAT | Constraint-based layout generation |
| English and Roman Urdu NLP | Architectural command classification and parsing |
| Three.js and WebGL | Procedural geometry, rendering and walkthroughs |
| HTML, CSS, JavaScript and SVG | Responsive studio and interactive 2D plans |
| SQLite | Project and revision storage for local installation |
| Vercel | Hosted access through the Live Demo |

## Local Installation

1. Clone the repository. On Windows x64, run **setup.bat** once to install the project-local runtime and dependencies. First-time setup requires internet access.
2. Double-click **start.bat** or **Start ArchAI 3D.cmd** and open [http://127.0.0.1:5050](http://127.0.0.1:5050) in a WebGL-capable browser.
3. Leave the command window open while using the studio. Press **Ctrl+C** in that window to stop the server.

You can also run first-time setup from PowerShell.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Setup.ps1
```

See the [installation guide](docs/installation.md) for setup and troubleshooting.

## Project Structure

| Path | Purpose |
| --- | --- |
| `app.py` | Flask routes and local project persistence |
| `design.py` | Validation, constraint solver, walls and openings |
| `assistant_nlp.py` and `component_nlp.py` | Bilingual command interpretation |
| `plot_config.py` and `recommendations.py` | Plot dimensions and model suggestions |
| `templates/` and `static/` | Studio interface, plan rendering, 3D viewer and tours |
| `tests/` | API and browser checks |
| `docs/` | Installation, documentation and university materials |
| `data/` and `.runtime/` | Local storage and project runtime, created by setup or first use |

## Documentation

- [User manual](docs/user-manual.md)
- [Project proposal](docs/proposal.md)
- [Final university report](docs/report.md)
- [Testing and verification](docs/testing.md)
- [Procedural assets and attribution](docs/assets.md)
- [Supervisor demonstration](docs/submission.md)
- [Viva questions and answers](docs/viva.md)

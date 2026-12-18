# ArchAI 3D

**AI-Powered Architectural Design and Interactive 3D Building Visualization System**

ArchAI 3D is a local university design studio. It turns a measured plot and a room brief into separate 2D plans, an interactive multi-storey model, and a first-person walkthrough. The offline design assistant accepts English and Roman Urdu. OR-Tools positions rectangular rooms and checks for conflicts.

The generated designs are conceptual architectural visualizations. Use a professional land survey to establish legal boundaries, and consult qualified architecture and engineering professionals before construction.

## Open the studio on Windows

1. Run **setup.bat** for first-time dependency installation, then double-click **start.bat**. The existing **Start ArchAI 3D.cmd** launcher also works. Windows x64 and internet access are needed for the first-time download.
2. Open **http://127.0.0.1:5050** in Edge or Chrome. The initial design is a three-storey house.
3. Keep the command window open during use. Press **Ctrl+C** in that window to stop the studio.

If setup needs to be run independently, open PowerShell in this folder and run the following.

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Setup.ps1

## A two-minute demo

1. Choose **Plot Configuration**. Select a preset, a dimension pair and storeys. Continue to **Suggested Models**. Use **View Details** to inspect the plans and **Select Model** to open the populated Design Studio.
2. Open **AI assistant**. Enter “Add a balcony to the second floor” or “Main gate mashriq mein rakho”.
3. Select **Floor** and choose a storey. Click an outlined room on the 2D plan to see its dimensions and highlight its floor.
4. Switch to **Exterior** and try the angle buttons. Open **Guided Tour**, choose a storey or the full building, and start the automatic walkthrough. The **Walkthrough** tab is available for manual movement with WASD or the touch joystick.
5. Save the project. Export the selected plan to PNG and the assembled model to GLB.

Open **Components** to edit the gate, openings, materials, stairs, and other details. Select from the panel or click a component in the 3D viewport. The gate editor includes a compass plot preview and an independent rotatable 3D preview. Measurements can be entered in meters, feet, or inches.

## Configure a plot

Choose a Marla, Kanal or Killa preset, or enter a custom area in Marla, Kanal, Killa, acres, square feet, square meters or square yards. Select 225, 250 or 272.25 square feet per Marla, or enter a local conversion. The design diagram labels the plot in meters, feet or inches. Choose a narrow, standard, wide or square footprint, or calculate the missing dimension from an entered area and the dimension you know.

Select **Continue to Suggested Models**. OR-Tools checks which layouts fit. Inspect up to three options, their room dimensions, circulation, furniture and separate floor plans. **Select Model** transfers the complete brief to Design Studio. **Design From Scratch** opens an editable brief without choosing a recommended model.

In **Design**, preview an exterior and interior style and select **Generate** to render the new finishes. Open **Settings** to switch between day, evening and night and choose Low, Medium, High or Ultra graphics quality.

Choose **Include a basement** when creating a project or requesting layouts. The optional basement has its own measured plan, a stair connection and negative elevation in the model. In **Design**, enable the separate vehicle ramp and set its direction, width, modeled slope and tandem parking capacity. If the ramp does not fit, the solver explains which dimensions need changing. Excavation, drainage, ventilation, waterproofing, structural design, accessibility and ramp safety require professional verification.

Open a recommendation card to inspect each level before accepting it. The **Model details** section in **Design Studio** contains item settings. Full tours start and finish at the main building entrance. The project library keeps earlier saved versions under **History**.

## Project files

| Path | Purpose |
| --- | --- |
| app.py | Flask routes, project persistence and local server |
| design.py | Input validation, CP-SAT layout, walls and openings |
| assistant_nlp.py | Bilingual intent classifier and architectural command parser |
| templates/index.html | Dashboard and dialogs |
| static/studio.js | Editor state, API integration, settings and downloads |
| static/plot-ui.js and plot_config.py | Plot presets, area conversions, design compass and dimension calculations |
| recommendations.py | Constraint-checked layout profiles and dimension summaries |
| static/plan.js | Interactive SVG floor plans and PNG export |
| static/model.js | WebGL scene, navigation, collision and GLB export |
| static/guided-route.js and static/guided-player.js | Guided navigation graph, doorway clearance, stairs and room panoramas |
| customization.py and component_nlp.py | Validated component parameters and bilingual customization slots |
| static/component-editor.js and static/gate.js | Component selection, undo and redo, and procedural gate previews |
| local_vision.py | Optional vision inference through an existing loopback-only Ollama service |
| tests/ | Automated API and browser checks |
| docs/ | Installation help, proposal, report, manual and viva |
| data/ | SQLite project storage, created when first used |
| .runtime/ | Project-local Python, libraries and downloads |

## Documentation

- [Installation and troubleshooting](docs/installation.md)
- [Project proposal](docs/proposal.md)
- [Procedural assets and attribution](docs/assets.md)
- [Supervisor demonstration and viva preparation](docs/submission.md)
- [Final university report](docs/report.md)
- [User manual](docs/user-manual.md)
- [Testing and verification](docs/testing.md)
- [Viva questions and answers](docs/viva.md)

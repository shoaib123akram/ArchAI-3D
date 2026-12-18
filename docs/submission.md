# Supervisor demonstration

Start **ArchAI 3D** with `start.bat` and open [http://127.0.0.1:5050](http://127.0.0.1:5050). The app works offline with its local classifier, unit converter, optimizer and browser renderer.

1. Open **Plot Configuration**. For the furnished single-storey example, choose 3 Marla at 272.25 square feet per Marla, the **Wide** rectangle and **Single-storey**. For the two-storey example, use 5 Marla, **Balanced** and **Double-storey**.
2. Choose **Continue to Suggested Models**. The cards render previews from the solved 3D geometry. **View Details** shows the exact room schedule and plans. **Select Model** transfers the complete design to **Design Studio**.
3. Use the exterior controls to view Front, Back, Left, Right and Top. Open **Floor** to see the actual interior structure and furniture. **Components** offers gate designs, openings, optional colors, ceilings, flooring, furniture and undo/redo. Use **Settings** for day, evening, night and quality presets.
4. In **Guided Tour**, choose a floor or the full building. The automatic camera uses real doorways and stair links. It returns to the building entrance for a full tour and to the starting entrance or landing for a single-floor tour. The separate manual walkthrough starts at the plot gate.
5. Show the saved **Demo 04** project to demonstrate the basement plan, separate vehicle ramp and basement-only tour. Show **Demo 05** for the office and lift core.
6. Switch to **AI Assistant**. Try “Is plot ke liye suitable dimensions batao”, “Exterior par stone aur wood use karo”, or “Full house walkthrough dikhao”.
7. Save the design using the local project library and export a PNG plan or GLB model.

The first three stages operate on the same project brief. **Design From Scratch** prepares an editable brief and leaves generation to Design Studio.

## Explain the technology

- **AI Assistant** uses a trained local language classifier and a semantic parser. An optional installed Ollama model can extend language and image analysis.
- **Recommendations** run candidate layouts through Google OR-Tools CP-SAT. The SVG floor plans and WebGL model read the same validated dimensions.
- **Rendering** uses Three.js, procedural geometry, color textures, generated normal and roughness maps, contact shadows, environment reflections and filmic tone mapping. The contact shadows approximate local ambient occlusion.
- **Walkthroughs** use a geometry-aware graph and A* search. Layout changes regenerate the solids and route. The player pauses for doors, follows stair height and turns toward each room.

## Evidence and scope

Rendered viewport captures and the per-project verification record are in `test-results/submission`. The five demonstrations cover compact houses, a multi-storey basement project and an office. The architectures are conceptual. Excavation, structural loads, ventilation, waterproofing, drainage and vehicle safety require professional verification.

Real-time low-poly textures and illumination approximate architectural photography. The app supports one basement with a straight open-cut ramp and tandem bays. Independent external stairs to upper units and automatic conversion of a reference sketch into a complete floor plan remain outside the verified workflow.

# User manual

## Create and locate a project

1. Launch the app and choose **New project**. Give it a name, choose a building type and set the number of storeys.
2. Open **Plot Configuration**. Choose a Marla, Kanal or Killa preset or enter a custom area and unit. Set the local square feet per Marla and Marla per Kanal.
3. Choose a suggested rectangle or enter width and length. Use **Dimension calculation** to solve one dimension from the other. The diagram updates as you edit. Its compass uses design-relative directions and can be changed with the rotation input.
4. Choose a building type and above-ground storey count. Select **Continue to Suggested Models**. If the entered area disagrees with width × length, confirm which dimensions to use. Open **View Details** to review the room list and plans, then **Select Model** to populate Design Studio. Use **Design From Scratch** to build your own brief.

## Define the building

The **Design** tab has building-wide controls for gate, main entrance, emergency exit, stair core, elevator, corridor, parking, landscape and roof. The storey controls let you add or remove a floor. Edit each storey's height, colors, floor finish, lighting and preferences. Open a room row to set its clear width, length and ceiling height. Choose furniture, a door and a window as applicable. Each room needs a door for a generated corridor connection.

Select **Generate design** to apply manual edits. If the layout cannot fit, reduce room sizes or counts, increase the plot dimensions, or adjust shared circulation settings. The earlier valid design stays visible while edits are pending.

## Ask the design assistant

Select the storey you want to edit, then open **AI assistant**. Use an explicit floor name to target a different storey.

| Example | Expected change |
| --- | --- |
| Add another floor | Add one storey using the building type's room template |
| First floor bedroom 1 size 4.5 x 4 x 2.8 | Set one room's width, length and clear height |
| Move the main gate to the south side | Place the site gate on the south side |
| First floor wall color sage green | Set the selected interior finish |
| Modern exterior | Apply a concrete finish and light neutral color |
| Add an elevator | Reserve an aligned lift shaft next to the corridor |
| Main gate mashriq mein rakho | Set the gate to the east |
| Doosri manzil par balcony bana do | Add a balcony to the second floor |

Use semicolons to send multiple commands together. If the assistant asks for dimensions or a side, reply with the requested value. For a long or ambiguous instruction, enter one change at a time or use the Design controls.

## Inspect and move

- **Exterior** opens the assembled building. Drag horizontally to orbit all 360 degrees and vertically to tilt. On desktop, scroll to zoom and right-drag to pan. On touchscreens, drag with one finger to orbit, pinch to zoom, and drag with two fingers to pan.
- Use **Front**, **Back**, **Left**, **Right**, **Top**, or **Perspective** to place the camera. **Front** faces the selected front boundary. **Auto Rotate** starts a continuous orbit, **Pause Rotation** holds the current angle, and **Reset Camera** restores the centered perspective. Exterior zoom and pan keep the building in view.
- **Floor** isolates the selected storey and shows its plan. Click a room in the plan for clear dimensions. Choose **Rooftop** to inspect the roof.
- **Cutaway** removes visible exterior walls and overhead roof geometry in the assembled model. **Explode** separates floors vertically. Uncheck the corresponding controls to reassemble.
- **Manual Walkthrough Mode**, inside **Guided Tour**, starts outside the plot gate. Open it if the gate is manual, follow the path, then enter the building. Use WASD, up or down arrow movement, left or right arrow turning, and mouse look on a desktop. On a touch device, drag the viewport to look and use the joystick to move.
- Walk to the low end of a stair flight, face along its length and move through it. At each storey, use the corridor beside the stair to reach the low end for the next ascent. For descent, start from the high landing.
- If an elevator was added, approach its door and choose **Use elevator**. **Exit walkthrough** restores the last exterior orbit angle, zoom, and pan.

## Edit a room with text or the placement grid

Open AI Assistant and name the floor and room. Examples include "Ground floor ke bedroom ki length 12 feet kar do" and "Increase the ground floor bedroom length by 2 feet". A validated edit updates the plan and model together. Use **Undo last AI change** before making another design edit to restore the previous generated version. If a request fails, review the reason and apply a proposed alternative only if it suits the brief.

In Design Studio, open a room and expand **Room placement**. The grid divides the north-up storey into directional zones. On the north and south sides, left is west. On the east and west sides, left is north. Choose a zone and select **Validate and move**. A room keeps its size and can rotate when the layout permits. Bedrooms are unfurnished. **Model details** shows measured rooms and the editable gate, exterior walls, doors and windows.

## Take an automatic tour

1. Open **Guided Tour** and select a storey, **Rooftop Tour** when the roof has stair access, or the full house or building tour.
2. Set **Walking speed** to Slow, Normal, or Fast, then choose **Start Automatic Tour**. A ground or full tour starts outside the main door. Upper-storey and rooftop tours start at their staircase landing.
3. The camera enters reachable rooms through their doors and pauses at a clear viewpoint. It looks toward both sides, the ceiling and the floor, then makes one full horizontal turn. The viewport shows the measured room dimensions during the inspection. The full tour uses the stairs to reach other levels and returns to the building entrance. Individual tours return to their own starting point.
4. Follow the floor, room, visited-room count and progress below the viewport. Expand the inaccessible-room list to see any room or area the route could not reach. Narrow or obstructed paths can prevent a visit.
5. Use **Pause Tour**, **Resume Tour**, **Stop Tour**, **Restart Tour**, or **Full Screen** as needed. Switch to **Manual Walkthrough Mode** to explore independently, or choose **Return to Exterior View**.

The next tour uses the latest generated layout after you apply an edit. The automatic route uses stairs between floors. The elevator remains available in manual walkthrough mode.

## Save and export

Choose **Save project** to store the editable brief, plot and conversation in the local database. Open **Projects** to reopen it. **Export plan PNG** downloads the selected storey's 2D plan. **Export model GLB** downloads the completely assembled model, including any hidden storeys. Set your browser download location to a folder inside **D:\Ai project** if you want exported files kept alongside the project.

## Customize architectural components

1. Expand **Model details** in **Design Studio**, or click a visible component in the exterior or storey viewport. Use the component list when a ceiling, slab, or wall is hidden by the current view.
2. Pick the measurement unit, then edit the settings. The project stores dimensions in meters. Floor layout fixes the anchors of structural components. Use the building brief for room dimensions and stair-core side, and use the component editor for opening offsets, furniture placement, finishes, and other supported controls.
3. For the gate, select the road-facing boundaries and the gate boundary. **Left** and **Right** are relative to a person outside the plot facing in. Use the slider or click the selected edge on the plot preview for a custom position. The dashed line on the ground plan marks a conceptual pedestrian connection to the entrance. Review the parking and road-access messages for site-specific limitations.
4. Choose a gate visual template, then independently select sliding or swing, panel count, direction, and automatic or manual operation. Drag the small 3D preview to rotate it and scroll or pinch to zoom. **Open preview gate** demonstrates its movement.
5. Select **Apply changes** to validate and rebuild the plans, geometry, and navigation. Use **Undo**, **Redo**, or **Reset to default**. Save the project to retain applied changes and reference attachments.

The editor treats exterior walls as a shared finish and interior walls as a storey finish. Room doors, windows, furniture, and fixtures have separate settings for each room. Entrance openings stay in their circulation passages so edits preserve access. Furniture is fitted inside the room, so a large rotation or shift may be limited by the existing room size.

Compact two-storey recommendations keep the confirmed plot and may combine cooking, seating and dining in one open room to save floor space. All suggestions are checked for room and stair access before they appear. If a room brief cannot fit, choose **Review same-plot alternatives**. The draft stays in place until you select a replacement model.

For stairs, choose a preferred side in **Building configuration** and expand **Staircase dimensions and style** to set the style, clear flight width, maximum riser height and minimum tread depth. Generation reserves an aligned stair opening and landings before placing rooms. If the preferred layout does not fit, Design Studio shows the configuration the solver selected. If no configuration fits, adjust the room sizes or positions, or change the usable dimensions of the smallest connected storey.

Automatic gate operation reacts to approach during walkthrough. For a manually operated gate, use **Toggle gate** when you are nearby. Walkthrough doors open on approach, and the guide waits for a closed door to open before crossing. Tours use the regenerated stairs and openings after design changes.

Individual furniture can be added from the room editor, then selected in 3D or through **Model details** after generating. Use the object's fields to resize, rotate, or move it. **Duplicate item** and **Delete item** apply to these independent objects. **Cancel edits** returns to the last applied component values.

## Use a reference image

Attach a JPG, PNG, or WEBP of up to 5 MB. **Analyze in browser** estimates visible colors, dominant line directions and other features from the pixels. Check the suggestions and edit them before applying. ArchAI 3D generates a procedural approximation from the chosen settings. You can also keep the reference attached and customize the component manually. After an analysis is saved, the assistant can apply it with “Use the design in my uploaded reference image”.

For an existing local Ollama vision installation, set **ARCHAI_LOCAL_VISION_MODEL** in the project .env and restart. **Analyze with local AI** checks for that installed vision model on 127.0.0.1:11434, then uses it to suggest editable settings. It blocks redirects and does not use a cloud endpoint. Keep any new Ollama model files inside the project by setting the service's OLLAMA_MODELS location before installing weights. [Ollama vision API](https://docs.ollama.com/capabilities/vision) · [Structured output](https://docs.ollama.com/capabilities/structured-outputs)

## Demonstrate the full workflow

For a below-grade concept, select **Include a basement** in the new-project form or Plot Configuration. Inspect the basement plan inside a suggested model and select it to open Design Studio.

To add a basement vehicle approach, open **Design**, choose **Separate vehicle ramp to basement parking**, and set its approach boundary, width, modeled slope and parking capacity. Mark the approach boundary as road-facing if you specify particular road edges. The ramp stays separate from the pedestrian stair. If the generator reports a conflict, adjust the settings or choose a larger plot. Basement design and excavation require professional verification. [Basement design and saved versions](basement-and-history.md)

1. Open **New project** and choose a building type. The **Plot Configuration** tab opens after project creation.
2. Confirm your rectangle and review the generated layouts. Use **Design** to adjust storey and room sizes, and check the available area in the plot editor.
3. Send “Make me a three-storey house; ground floor par kitchen aur TV lounge bana do; first floor par three bedrooms chahiye”. Use the room editor or chat to specify dimensions and placements. The solver reports conflicts when confirmed dimensions cannot fit.
4. Edit the gate in **Components**. The numerical distance is from the left corner when facing into the plot. Use the preview marker to drag the gate or use the slider. Apply changes and save.
5. Use floor shortcuts, camera controls and **Reassemble Building** to inspect the model. Choose interior and exterior styles in **Design** and use **Generate** to preview them in 3D. **Settings** has Low, Medium, High and Ultra profiles and a day or night preview.
6. Open **Guided Tour** for a storey or the whole building. “Full house ka walkthrough show karo” starts the full tour from chat.
7. Open **Projects** to rename, duplicate, delete, reload or restore an earlier saved version using **History**. **More exports** offers a PDF with one plan per level plus the rooftop, embedded glTF, requirements JSON, and a text dimension report.

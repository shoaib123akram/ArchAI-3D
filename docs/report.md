# ArchAI 3D final university project report

**AI-Powered Architectural Design and Interactive 3D Building Visualization System**

## Abstract

ArchAI 3D combines plot configuration, layout recommendations and interactive visualization in a local application. An offline text classifier and architectural slot parser handle English and Roman Urdu. Google OR-Tools solves room placement. The same result drives dimensioned 2D plans and a browser-based 3D model with a walkthrough.

## Background and problem

A room brief may specify a number of rooms, preferred sizes, a staircase location and features on particular storeys. Drawing each change by hand can be slow. If a change cannot fit, it is useful to find that out while the project is still conceptual. ArchAI 3D tests this idea by turning a plot and room requirements into consistent, editable visualizations.

## Functional requirements

| Area | Behavior |
| --- | --- |
| Plot | Choose regional and metric units, propose rectangular dimensions, solve for a missing dimension and review the design compass. |
| Recommendations | Try up to eight design profiles against the same geometric constraints as the regular generator. Preview the solved plans and report room sizes, floor heights, furniture ideas and unavailable options. |
| Brief | Set building type, individual storeys, room types, names and dimensions, entry side, emergency exit, circulation, outdoor features and finishes. |
| NLP | Detect commands, extract relevant details, ask for missing values and offer corrections after a conflict. |
| Layout | Place boxes within available areas, avoid overlap, align stairs and elevator and give rooms corridor doors. |
| Visualization | Draw a 2D plan, construct procedural 3D geometry and offer orbit, preset cameras, cutaway, exploded storeys and a walking camera. |
| Storage | Save and reopen the brief and messages, and download a PNG plan or a GLB scene. |

## Non-functional requirements

- Run with a local Python runtime and a standard WebGL2 browser.
- Keep saved projects, configuration and dependencies inside the project workspace.
- Give meaningful error messages for missing measurements and infeasible requirements.
- Use a responsive layout and lower render settings on touch devices.
- Keep the geometry small by combining boxes of the same material.
- Keep user messages and images local. Run optional model inference through a configured loopback service.

## System architecture

The browser holds an editable copy of the brief and a separate version of the last valid layout. Flask validates an API request before processing it. Python solves the geometry and sends room boxes, surfaces and openings to the browser. The SVG and Three.js modules consume that same layout. SQLite stores the project specification and messages, and the service regenerates the plan when a project is loaded.

The basement model, separate vehicle route, and saved-version schema are documented in the implementation guide. [Basement design and saved versions](basement-and-history.md)

```mermaid
flowchart LR
  U[User] --> UI[Browser dashboard]
  UI --> G[Plot presets and measurement conversion]
  G --> R[Recommendation profiles]
  R --> O
  UI --> F[Local Flask API]
  F --> N[Offline bilingual NLP]
  F --> O[CP-SAT and plan generator]
  F --> S[(SQLite)]
  O --> D[Layout JSON]
  D --> P[2D plan and PNG]
  D --> M[Three.js model and GLB]
```

## AI methods

### Bilingual text processing

The assistant converts common Roman Urdu words such as manzil, janub and kamray into a common vocabulary. A supervised multinomial naïve Bayes classifier learns word and character-trigram counts from labeled English and Roman Urdu command examples shipped with the project. It estimates which intent is closest to the text. Character trigrams give the classifier evidence from word fragments when a spelling changes.

A slot parser extracts details such as 4 metres, second floor, east and bedroom. Explicit field cues take priority when a request clearly identifies a field. The assistant applies changes to a copy of the current brief, runs validation and the solver, and only sends back a replacement plan when the edit is feasible. A short numeric or directional reply can complete supported clarification requests. The included training corpus is small and the assistant understands architectural vocabulary covered by its intent and slot definitions.

### Constraint optimization

The solver measures in centimetres because CP-SAT uses integer variables. It defines the possible position and corridor side of each fixed-size room rectangle. The model enforces plot and corridor boundaries, reserves room for stairs and elevator access, and uses a non-overlap constraint on both axes. The objective encourages compact placement near the north end. If the solver proves a conflict or cannot find a solution in its time budget, the interface explains the condition.

The planner adds corridor connections, partitions, doors and windows after room positions are selected. A landing and a shared access core tie adjacent storeys together. Users confirm the usable rectangle before the recommendation engine tries architectural programs. The same solver checks each option against the plot envelope, open-space target, access core, and room packing constraints.

Plot suggestions preserve area using four length-to-width ratios. With area A and ratio r, the suggested width is √(A/r) and length is √(A×r). When one side is known, the app divides area by that side to calculate the other. Numeric plot dimensions are stored in meters with extra precision so unit conversion preserves the confirmed area.

The recommendation engine tries six layout profiles against the confirmed dimensions and the chosen storey count. Each profile proposes a room program and footprint scaled to the available space. It tests that program with the same constraint solver used by the editor. If a layout cannot fit, the engine retries with a smaller program or reports why the option is unavailable. On larger sites, it proposes a limited building footprint and leaves the remaining plot area open.

Interior and exterior styles select procedural materials, with explicit component edits taking precedence. The WebGL renderer uses simple room-scale geometry and shared textures for wood, brick, ceramic and other finishes. The high graphics profiles use a generated environment reflection map. Night preview adjusts sunlight and ambient light and activates local fixtures. Reflections approximate the surrounding environment, and the renderer uses directional shadows with no screen-space ambient occlusion.

```mermaid
flowchart TD
  A[Enter requirements] --> B[Validate and normalize]
  B --> Q{Complete and valid?}
  Q -->|No| C[Ask for missing values or corrections]
  C --> A
  Q -->|Yes| O[Build constraints and solve]
  O --> F{Feasible plan?}
  F -->|No| C
  F -->|Yes| D[Create layout and openings]
  D --> E[Render plans and model]
  E --> S[Save or export]
```

## Database design

| Column in projects | Type | Meaning |
| --- | --- | --- |
| id | INTEGER PRIMARY KEY | Local project identifier |
| name | TEXT | Project name shown in the library |
| specification | TEXT | JSON containing the plot, building settings, floors and rooms |
| messages | TEXT | JSON array containing saved messages and roles |
| updated_at | TEXT | SQLite timestamp of the last save |

Each project row stores one complete editable brief. Saving uses a SQLite transaction, and API queries bind values as parameters. The layout is derived from the specification at load time.

The references table keeps uploaded bytes local. A SHA-256 identifier lets several project components refer to the same image without storing a second copy. The specification stores these references in JSON, so deleting a project does not remove a shared image.

```mermaid
erDiagram
  PROJECTS {
    int id PK
    text name
    text specification
    text messages
    text updated_at
  }
  DESIGN_REFERENCES {
    text id PK
    text mime
    blob data
    text analyses
  }
  PROJECTS }o..o{ DESIGN_REFERENCES : "references by ID in specification"
```

## Data flow

```mermaid
flowchart TD
  P[Plot area and rectangle] --> V[Plot and requirements validation]
  G[Optional authorized map] --> V
  C[Bilingual chat and component controls] --> V
  V --> O[OR-Tools constraint solver]
  O --> M[Shared metric layout]
  M --> S[Local SQLite project library]
  M --> D[2D plans and reports]
  M --> R[Three.js geometry and exports]
  R --> A[Walkable surfaces and A-star routes]
```

The intent classifier and optional model interpret input. CP-SAT and A* are optimization and search methods. Flask routes, SQLite transactions, 3D geometry construction, and exports are conventional software modules.

## Use cases

```mermaid
flowchart LR
  U((Designer)) --> P([Locate and measure plot])
  U --> B([Edit building brief])
  U --> A([Describe changes in chat])
  U --> V([Inspect or walk through model])
  U --> S([Save and reopen design])
  U --> E([Export plans or model])
  A --> L([Generate a feasible layout])
  B --> L
  P --> B
  L --> V
  L --> E
```

## Walkthrough and geometry

The model uses metre-based boxes for slabs, furniture, railings and shell segments. For an opening, geometry is added on the side and above the door or window, leaving a gap in the wall. Collision checks the same wall data and accounts for the player's radius. The staircase moves the camera continuously between heights while the visible steps represent the stair flight. A first-person camera can pan with the mouse or by dragging the screen.

### Automatic walkthrough routing

The renderer supplies collision footprints from the wall sections, door leaves, furniture, and railings it actually draws. A navigation grid subdivides each level along obstacle edges and floor boundaries. Its nodes leave room for the visitor's clearance. A reachability search identifies which rooms can be entered from the starting point. A* finds routes between their viewpoints, and verified straight segments remove unnecessary turns. Stair links connect the measured lower and upper landings. The guide follows the route at eye height, slows at viewpoints, and turns to show the room before continuing. Unreachable rooms are reported separately. A new layout clears the cached routes so the next tour uses the updated geometry.

## Testing and limitations

The [testing record](testing.md) describes local API tests, browser checks and external integrations that need live credentials or hardware. Conceptual layouts use a corridor-based model with rectangular rooms, rectangular setbacks, and a single aligned stair core. The emergency exit setting adds a ground-level opening on the chosen side. The visualization has no building-code evaluation of egress, structural stability, daylighting or accessibility compliance.

## References

- [Google OR-Tools CP-SAT guide](https://developers.google.com/optimization/cp/cp_solver/)
- [Three.js GLTFExporter](https://threejs.org/docs/pages/GLTFExporter.html)

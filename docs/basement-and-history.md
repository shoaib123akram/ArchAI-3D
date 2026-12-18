# Basement design and saved versions

Choose **Include a basement** on project creation or under plot recommendations. The basement has a negative elevation equal to its storey height. The ground-floor elevation stays at zero. The solver fits basement rooms inside the ground envelope and aligns the stair opening and optional elevator shaft. Its level is available in the plan, 3D views and guided tours.

For a straight vehicle ramp, the app divides depth by the modeled gradient expressed as a decimal. It reserves a separate vehicle approach and checks the length and width needed for tandem parking. Use **Design** to choose the approach boundary, width, gradient and number of bays. People use the internal stair. The model visualizes an open cut and retaining sides. Tandem vehicles share one lane and may need to leave in order.

Excavation, drainage, ventilation, waterproofing, vehicle turning, transition grades, structural design, accessibility, safety and regulatory approval require professional verification.

The project library uses SQLite transactions to keep versions consistent. Updating a saved design archives its previous specification and messages. Restoring a version validates it, regenerates the plan and archives the design it replaces.

```mermaid
erDiagram
  PROJECTS ||--o{ PROJECT_REVISIONS : has
  PROJECTS {
    integer id PK
    text name
    text specification
    text messages
    text updated_at
  }
  PROJECT_REVISIONS {
    integer id PK
    integer project_id FK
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
```

# ArchAI 3D feature checklist

| Area | Status | Coverage or limit |
| --- | --- | --- |
| Local workspace and Windows startup | Completed and tested | D: workspace inspected, portable dependencies retained, setup.bat available and start.bat verified on localhost. |
| Plot configuration | Implemented | Six selectable area-preserving aspect ratios, regional units, bidirectional dimension calculation, confirmation and design compass. |
| Four-section workflow | Implemented | Plot Configuration, Suggested Models, Design Studio and AI Assistant share one project brief. Manual design and component tools are available from Design Studio. |
| Recommendation profiles and floor-plan preview | Implemented | OR-Tools validates proposals. Compare rendered 3D previews and measured plan details before transferring a layout to Design Studio. |
| Gate-first Design Studio | Implemented | Eighteen review steps link to the existing model and component controls. Compatible components support alternate settings and reference uploads. |
| Basement and separate parking ramp | Implemented | One below-grade storey plus up to twelve above-ground storeys. Straight separate vehicle access, tandem stalls, aligned pedestrian stairs and an optional lift. Infeasible ramp geometry is reported. |
| Site circulation | Implemented in part | Surface bays, covered parking, front orientation, side setbacks, service and rear entrances. Independent external upper-floor staircases, curved vehicle ramps and engineered driving paths are pending. |
| Procedural materials and details | Implemented | Interior and exterior style previews, per-storey palettes, room fixtures, optional cars, day, evening and night, and four graphics tiers. |
| Bilingual assistant | Implemented | Local intent classification, architectural slot extraction, metric conversion, persisted follow-up and tour commands. |
| Optional local LLM and vision model | Awaiting API configuration | Installed loopback Ollama models can extend text or image interpretation. Real model inference depends on the local installation. |
| Multi-storey solver | Completed and tested | Up to twelve floors, room placement, individual setbacks, shared stair and elevator cores. |
| 2D and 3D viewer | Implemented | Generated geometry, all exterior presets, storey shortcuts, cutaway, roof and partition visibility, exploded and reassembled views. |
| Manual and guided walkthrough | Implemented | Door and furniture collision, basement stairs, accessible-space reports, individual level tours and full tours returning to the main building entrance. |
| Component customization | Implemented | Gate design and placement, structural finishes, openings, roof profiles, stair families, balconies, lighting, and individual additional furniture. Structural layouts and part positions are constrained by room and building geometry. |
| Reference images | Implemented | Validated local uploads and browser-based estimates. Fitting shapes from one image remains approximate. |
| Submission demo models | Completed and tested | Five saved designs, actual four-side and interior renders, 56 reachable rooms, and return-to-origin verification. Captures and the verification record are in test-results/submission. |
| Image comparison | Awaiting reference image | Captures were inspected against the written visual target. Direct comparison needs the supplied reference image. |
| Project library and exports | Implemented | Save, load, rename, duplicate, history restoration, delete with confirmation, PNG, PDF, glTF, GLB, JSON and dimension reports. |
| Graphics and devices | Implemented | Low, Medium, High and Ultra quality plus day, evening and night previews. Mobile layouts tested through emulation. |
| Private mobile network | Implemented, physical-device test pending | Optional private IPv4 HTTPS mode requires an existing trusted certificate. Startup defaults to loopback. |
| Architectural scope | Known limitations | Rectangular conceptual plots and corridor layouts. Structural analysis and construction compliance require separate work. |

See the [testing record](docs/testing.md) for the checks actually run and the [user manual](docs/user-manual.md) for the demonstration workflow.

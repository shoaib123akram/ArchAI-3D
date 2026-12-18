# Testing and verification

## Submission build

The latest API run passed 17 tests. Headless Edge exercised the four-section workflow, six plot proportions, transfer into Design Studio, manual creation, the bilingual assistant, basement plans, and guided playback. The five locally saved demonstration models were rendered and inspected from each exterior side and internally. The room graph reached all 56 rooms and returned to the starting camera position on the full and individual level tours.

| Local demo | Levels | Rooms reached |
| --- | --- | --- |
| Demo 01 · 3 Marla furnished house | 1 above ground | 4 of 4 |
| Demo 02 · 5 Marla double-storey house | 2 above ground | 8 of 8 |
| Demo 03 · Triple-storey courtyard house | 3 above ground | 8 of 8 |
| Demo 04 · Basement and tandem parking | Basement and 3 above ground | 12 of 12 |
| Demo 05 · Three-storey office | 3 above ground | 24 of 24 |

The viewport captures, contact sheet and per-model JSON results are inside `test-results/submission`. The visual check used the written stone, wood, concrete and glass target. A reference image was unavailable for direct comparison.

## Earlier regression coverage

On 17 December 2026, 17 API tests and 14 headless Edge scenarios passed across the regression and focused runs. Edge used software WebGL with desktop and Pixel 7 layouts. Complete tours on recommended one- and two-storey homes and a three-storey commercial building visited every room and returned to their starting positions. A four-level design verified the below-grade floor, the separate ramp, and a complete gate-to-gate tour.

## Run the checks

From PowerShell inside **D:\Ai project**, run these commands after setup.

    & '.\.runtime\python\python.exe' -m unittest discover -s tests -p test_api.py -v
    & '.\.runtime\python\python.exe' tests\browser.py

Add `--master` for the demonstration workflow and architectural geometry, `--guided` for guided tours, `--customization` for component tests, or `--basement` for the basement and gate-first workflow.

The browser suite starts a temporary loopback server and uses an isolated SQLite database. It launches the installed Microsoft Edge browser headlessly, using software WebGL. The test-results folder holds desktop and mobile screenshots and sample downloads. The regular project database is separate.

## Coverage

| Check | Method |
| --- | --- |
| One-, two- and three-storey houses, three-storey commercial project, office, apartment and mixed-use projects | Flask tests solve all five building types at each height and assert plot bounds, corridor access and rectangle separation. |
| Room dimensions and shared circulation | Flask tests verify room settings, stair alignment, elevator openings and emergency exit settings. |
| Invalid brief | Malformed JSON fields, impossible room sizes, incompatible entrance/exit settings and invalid measurements must return usable errors. |
| English and Roman Urdu | API and browser checks apply chat edits and compare the returned design. API checks cover numeric clarification and impossible edits. |
| Plot configuration | Test Marla, Kanal, Killa, square meter units, regional standards, exact area and multiple aspect ratios. Browser tests exercise manual and automatic dimension entry. |
| Recommendations and visualization | API tests cover requested storey counts, recommendations with dimensions, reserved open area and large plots. Browser checks apply a design, compare day and night, change the graphics setting and start a tour. |
| Basement and Design Studio | The API verifies negative basement elevation, ramp dimensions, invalid geometry, side setbacks and restored ceiling settings. The browser verifies a recommended basement plan, gate-first sequencing, a basement-only tour and full gate-to-gate playback through every planned room. |
| Exterior and floor controls | API checks confirm four façade walls per storey, front and rear passage windows, and separated openings. Playwright exercises horizontal and vertical orbit, wheel zoom, right-drag pan, all six angle buttons, Auto Rotate, Pause Rotation, Reset Camera, and return from walkthrough. It also checks storey selection, room inspection, rooftop and exploded views. |
| Walkthrough | Keyboard movement and exit, touch joystick and touch rotation, and the movement function over the generated plan. The route test checks an entrance, a room door, a solid wall, ascent to both upper floors and the rooftop, and descent. |
| Guided route and playback | Complete and individual tours for one-, two-, and three-storey homes, a four-storey commercial project and a three-storey apartment project. Tests verify continuity, room counts, furniture and wall clearance, balcony and rooftop visits, ascent and descent, inaccessible-room reporting, and finishing at the original eye position. |
| Guided browser controls | Desktop and mobile-emulated playback verify live camera movement, floor selection, pause, resume, stop, restart, fullscreen and switching to manual or exterior mode. Desktop also generates another storey and starts a new tour on it. |
| Architectural customization | API checks cover dimensional validation, road-facing boundaries, unit conversion, multilingual commands and stable component identifiers in saved projects. Browser checks edit the gate through the panel, preview its movement, pick the roof in 3D, undo and redo edits, and inspect the component geometry and gate nodes in a GLB export. |
| References and local vision | The tests upload and reload an image, use browser suggestions to change the gate material and finish, and verify the optional loopback model request with a simulated response. Live model inference requires an installed vision model and was not part of the test environment. |
| Customized circulation | A full tour uses the real U-shaped stair flights and retains its accessible-room count after layout and finish changes. Wall collision checks distinguish a closed entrance door from a clear opening. |
| Saved projects | Browser and API tests exercise save, load, rename, duplicate and confirmed deletion. Saved specifications retain conversation follow-ups and component settings. |
| Export | Browser tests download and validate PNG, four-page PDF, GLB, embedded glTF, JSON and the text dimension report. They verify file headers, PDF cross-reference offsets, scene buffers, meshes, and dimension data. |
| Master architectural additions | Browser tests generate L-shaped and spiral stair geometry with ascent and descent links, gabled and curved closed roofs, arched double doors, glass gate material and independent furniture. The API tests smaller upper-storey envelopes and rejects ones that exceed the ground envelope. |
| Startup and optional AI | The Windows batch launcher serves the updated studio. The API tests validate local chat and vision contract responses using mocks and check that a public bind is rejected. |
| Desktop and touch browser layouts | Edge desktop viewport and Pixel 7 emulation in the same Chromium-family engine. Mobile checks exercise one-finger orbit, pinch zoom, two-finger pan and camera buttons. |

Live Ollama inference requires an installed model. Automated tests simulate the optional model response. Physical phones, Safari and Firefox are outside the automated test environment.

## Output examples

- test-results/desktop.png
- test-results/mobile.png
- test-results/verified-plan.png
- test-results/verified-model.glb

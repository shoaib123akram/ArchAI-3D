# Viva questions and simple answers

1. **What does ArchAI 3D do?** It turns a plot and building brief into editable floor plans and a 3D walkthrough.
2. **Where is artificial intelligence used?** A trained text classifier estimates the intention of a command. A constraint solver searches for feasible room positions.
3. **Does the assistant need an internet connection?** The built-in text classifier runs locally. An optional Ollama model can also be installed locally.
4. **How does it understand Roman Urdu?** It maps common words such as manzil and janub to the same design vocabulary used by English commands.
5. **What is an intent?** It is the action a user wants, such as resizing a room, adding a floor or moving a gate.
6. **What is a slot?** It is a detail needed for an action, such as a floor number, room type or measurement.
7. **How does CP-SAT work here?** It tests possible room positions against rules about size, boundaries, overlap and corridor access.
8. **Why use centimetres in the solver?** CP-SAT uses whole numbers. A value like 4.25 metres becomes 425 centimetres.
9. **How are the floors connected?** Each storey uses the same position for the stair core. The stair treads connect the heights of adjacent levels.
10. **How does collision work?** The walking camera checks whether it is about to enter a wall. A door opening has enough clearance for the camera to pass.
11. **Why store requirements in SQLite?** One local database file can hold complete projects without running a separate database server.
12. **What is GLB?** It is a binary file that packages the generated 3D scene and materials.
13. **How are suggested dimensions calculated?** Choose a length-to-width ratio, divide the area by that ratio, and take the square root to calculate width. Multiply by the ratio for length.
14. **Can these models be used to build a real structure?** They are conceptual designs. Qualified professionals prepare and verify construction and engineering drawings.
15. **How would you extend the project?** A larger bilingual training corpus, nonrectangular plot geometry and additional circulation topologies are natural research directions.

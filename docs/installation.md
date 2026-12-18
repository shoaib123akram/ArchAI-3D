# Installation and troubleshooting

## Windows setup

1. Keep the project in **D:\Ai project**. Run **setup.bat** once, then **start.bat** to launch.
2. Open **Start ArchAI 3D.cmd**. Setup installs portable Python 3.12, Flask, OR-Tools, dotenv, the Playwright test driver, and Three.js. Its downloads, Python packages, and caches live inside the project.
3. Open **http://127.0.0.1:5050** in a WebGL2-capable browser. For a port conflict, set ARCHAI_PORT in .env, restart, and use that port in the browser URL.
4. Restart the application after editing .env. The file is ignored by Git and can be edited with Notepad.

For direct startup from a PowerShell prompt in the project directory, run the following.

    & '.\.runtime\python\python.exe' app.py

From the project folder, source an existing Python install only if you prefer to manage that installation yourself. The supplied command script uses the packaged runtime.

## Browser and network

- **Plot configuration** runs locally. Choose a preset or enter an area, select your regional unit conversion and confirm a dimension pair.
- **Desktop and phones** share the responsive interface. The launcher binds to the computer's loopback address. A physical phone requires a separately configured private connection and HTTPS.
- **3D** requires WebGL2. Refresh after turning on browser graphics acceleration or picking a browser with a supported software renderer. The 2D editor, save and PNG export are available independently of WebGL.
- **Performance** can be improved by turning off shadows under Settings. On touch devices the default uses fewer render pixels and disables shadows.
- **Saving** writes to data/archai.sqlite3. Copy the stopped application's database file inside the project for a local backup if needed.

## Optional integrations

- Leave **ARCHAI_LOCAL_CHAT_MODEL** and **ARCHAI_LOCAL_VISION_MODEL** blank for offline intent classification and in-browser visual estimates. If you already run Ollama locally, enter the installed model names in .env. Text fallback and visual analysis use the service on 127.0.0.1:11434. Vision requires a model with image capability. [Ollama vision configuration](https://docs.ollama.com/capabilities/vision)
- For phone testing over a trusted private network, set **ARCHAI_LAN_HOST** to the PC's specific private IPv4 address. Set **ARCHAI_TLS_CERT** and **ARCHAI_TLS_KEY** to trusted certificate and key files inside the project, then open the printed HTTPS address on the phone. The certificate must be valid for that address and trusted by the phone. Leave ARCHAI_LAN_HOST blank to serve only the current computer.
- For downloaded exports, choose an export folder inside **D:\Ai project** in the browser's download settings.

# application: CT-CORA3D (interface and local server)

Graphical interface of the program. It **does no segmentation computation itself**: it calls the steps of
`code_source/` (the same as `lancer_tout.py`). The CORA planning runs in the web page of the window
(`code_source/cora/`, assembled in `interface/cora/index.html`); the printable guides (step 7) are built by the server
at the request of the CORA tab.

## Principle

```
native window (fenetre.py: pywebview, WebKit on macOS, WebView2 on Windows; development launcher: Chrome / Edge as a fallback)
  interface/index.html ── page with two tabs ──┬── interface/ct/    tab 1: CT segmentation (slices, 3D bones, corrections)
                                               └── interface/cora/  tab 2: CORA planning (segmented or synthetic bone)
        │  local HTTP requests (127.0.0.1 only: nothing leaves the computer)
        ▼
serveur.py (Python) ──► code_source/etape1 … etape7 ──► CT-CORA3D/resultats/<series>/
```

* `serveur.py` starts a small **local** web server, chooses a free port and launches `fenetre.py`, which shows the
  interface in a window of the system: “CT-CORA3D” name and icon in the Dock / taskbar, menus in English, “Save as”
  dialogs for the exports (STL, ZIP). The `target=_blank` links to a file of the server (previews, reports) open a small
  window of the application, those to the internet (DOI) the usual browser. If the native window is impossible
  (`fenetre.py` exits with code 3: pywebview missing or unusable), the server opens a Chrome / Edge window without an
  address bar (otherwise the default browser).
* pywebview is installed by the launchers (`fenetre.py --installer`) in a folder of the computer and of the Python
  version, outside OneDrive (`~/Library/Application Support/CTCORA3D/fenetre-py3XX`,
  `%LOCALAPPDATA%\CTCORA3D\fenetre-py3XX`): the Python environment of the project is not modified. It is left out of
  `requirements.txt` on purpose: a failure of its installation must not prevent the application from starting.
* The segmentation computations run in the main thread of Python (VTK requires it on macOS), one at a time; the
  interface follows their progress (6 steps, the last one = landmarks for CORA). During a computation, the server
  prevents the computer from going to sleep (`sans_mise_en_veille`: `caffeinate -i` on macOS,
  `SetThreadExecutionState` on Windows): without this, a computation started before leaving the computer stayed frozen
  until it woke up.
* The two 3D views (CT and CORA tabs) are redrawn **on demand**: only when the camera moves (inertia included), when a
  view is animated or when the scene changes, instead of 60 frames per second all the time (checked in Chrome: 0 frames
  per second at rest); pixel density limited to 2 (4K screens under Windows).
* The two tabs are two independent pages (each in its own frame): the home page sends them the theme (light / dark) and
  links the “CORA →” button of tab 1 to tab 2 (`postMessage` messages).
* Stop: ⏻ button (the native window then closes by itself), or closing the window: the server stops as soon as the
  computation in progress is finished. Chrome / Edge window: one minute without a sign of life (`/api/ping`).

## Standalone application (macOS and Windows)

`lanceurs/creer_app_autonome.sh` builds `~/Applications/CT-CORA3D.app` with PyInstaller (recipe
`lanceurs/ct_cora3d.spec`): Python, all the libraries (pywebview included), the program and its data (interface, icon,
calibration of the landmarks) are in the package (≈ 500 MB). Built outside OneDrive, in `~/Library/Caches/CTCORA3D/`
(build environment and intermediate files); ≈ 3 min.

Windows: `lanceurs\creer_app_windows.bat` (double-click) builds, with the same recipe, the folder
`%LOCALAPPDATA%\Programs\CT-CORA3D` (CT-CORA3D.exe and its libraries) and creates the shortcuts of the Start menu and of
the Desktop; built in `%LOCALAPPDATA%\CTCORA3D\construction-app`. The recipe chooses the window engine according to the
system (WebKit / Cocoa on macOS; WebView2 through pythonnet and WinForms on Windows) and the icon (`.icns` / `.ico`),
and makes the `.app` package only on macOS. Not built yet on a Windows PC (PyInstaller only builds for the system it runs
on).

```
CT-CORA3D.app/Contents/MacOS/CT-CORA3D            (ct_cora3d_app.py)
  ├─ no argument: WINDOW process (fenetre.py) ── shows “Starting the computation engine…”, then the interface as soon as the server
  │               answers; closing the window stops the server
  └─ --serveur …: COMPUTATION process (serveur.py --sans-fenetre --suivre-parent), started by the window, without an icon
                  in the Dock (“Prohibited” activation policy), standard input connected to the window by a pipe
```

* Two processes because the window (Cocoa) and the computations (VTK) each require the main thread on macOS.
* `--suivre-parent`: the server stops (after the computation in progress) when the pipe of its standard input closes,
  that is when the window ends, whatever the cause. The ⏻ button stops the server, and the window closes by itself.
* The HTTP server (`Serveur`) does not do the reverse lookup of the name of the machine (`socket.getfqdn`) that
  `HTTPServer` does: for an application that macOS does not know yet, it goes through mDNS and blocked the start for
  ≈ 30 s (start measured afterwards: 5.8 s).
* Folders: see `code_source/parametres.py` (project folder from which the application was built, noted in
  `construction.json` of the package, otherwise `~/Documents/CT-CORA3D`). Nothing is written in the package.
* Trial without building: `python ct_cora3d_app.py` with a Python that has the libraries and pywebview.

## Start

| System | Double-click on (folder `CT-CORA3D/`) |
|---|---|
| macOS | `~/Applications/CT-CORA3D.app` (standalone application) or `CT-CORA3D.app` (development launcher) |
| Windows | “CT-CORA3D” shortcut (standalone application, `creer_app_windows.bat`) or `Run on Windows.bat` (development) |
| Command line | `python serveur.py` (options `--port`, `--sans-fenetre` (no window), `--dossier` (DICOM folder), `--resultats` (results folder), `--sans-veille` (no automatic stop), `--suivre-parent` (follow the parent process)) |

Windows: the server runs with `pythonw.exe` (no console); log `%LOCALAPPDATA%\CTCORA3D\CTCORA3D.log`.

**Python.** The launcher first uses the environment of the computer, outside OneDrive, if it holds the libraries;
otherwise `PMD2/.venv`; otherwise, at the first start, it creates the environment of the computer and installs
`requirements.txt` in it (Python 3.10 or newer and an internet connection, only once). Locations: macOS
`~/Library/Application Support/CTCORA3D/venv` (log `~/Library/Logs/CTCORA3D.log`), Windows
`%LOCALAPPDATA%\CTCORA3D\venv`. Why this order: OneDrive (“files on demand”) makes some of the files of `PMD2/.venv`
“online only”; importing them downloads them again, which blocked a start for more than two minutes (15/10/2026: 1,435
files out of 11,163 online only).

## API of the server (used by both tabs)

| Request | Role |
|---|---|
| `GET /api/etat`, `/api/config`, `/api/serie`, `/api/coupe`, `/api/point`, `/api/maillage` | tab 1; `/api/serie` also gives the CORA state of each femur / tibia |
| `POST /api/action` | `inventaire`, `ouvrir`, `segmenter`, `nommer`, `separer`, `oublier` (inventory, open, segment, name, separate, forget; computations in the main thread) |
| `POST /api/action` (`guide`) | CORA tab, step 12: `{prescription, sommets, triangles, voisins?, articulaire?, serie?, nom_os?}` (planned bone in base64: float32, uint32; `voisins` = `[{nom, sommets, triangles}]`, fibula, patella, fabellae as planned; `articulaire` = 1 byte per vertex, ≥ 128 = cartilage) → `etape7_guide.py` in the computation thread; result in `resultats/<series>/guide_<bone>_<wedge>/` (synthetic bone: `resultats/_os_fictif/…`), folder returned by `/api/etat` (`travail.resultat`) |
| `GET /api/cora/cas` | the bone to plan: complete bone detected in the series open in tab 1 (otherwise the last one segmented), reason for the choice, other bones and why they are ignored (`cora_cas.json`) |
| `GET /api/cora/guide?dossier=…` | `guide.json` of a guide folder (checks, operating procedure) and list of the files |
| `GET /api/cora/guide/fichier?dossier=…&f=…` | one file of this folder (`.stl`, `.bin`, `.json`, `.png`; `&telecharger=1` to save it) |
| `GET /api/cora/liste` | all the segmented femurs and tibias of `resultats/`: ready, incomplete (cut), to analyse |
| `GET /api/cora/os?serie=…&os=…` | `cora_<bone>.json` (computed on demand, in ≈ 1.3 s, if it is missing or older than the STL) |
| `GET /api/cora/maillage?serie=…&quoi=…` | mesh in the frame of the bone (`cora_<what>.bin`) |
| `POST /api/montrer`, `/api/choisir_dossier`, `/api/quitter`, `/api/ping` | show the results folder (or the folder of a guide: `{dossier_guide}`), choose the DICOM folder, quit, sign of life |

After a correction in tab 1 (rename, separate) that concerns the femur, the tibia or the fibula, step 6 is done again
for these bones.

## Contents

| File | Role |
|---|---|
| `serveur.py` | local server, computations, API |
| `ct_cora3d_app.py` | entry point of the standalone application: window, or computation server with `--serveur` |
| `fenetre.py` | native window of the application (pywebview); waiting page when the server starts at the same time; `--verifier` (check), `--installer` (install) for the launchers |
| `interface/index.html` | home page with two tabs (theme, quit, link between the tabs) |
| `interface/ct/` | tab 1: `index.html`, `app.js`, `style.css`, icon |
| `interface/cora/index.html` | tab 2: **generated file**, by `code_source/cora/build_app.py` (do not edit by hand) |
| `interface/vendor/` | Three.js r170 (MIT licence) for tab 1 |
| `lancer_mac.sh`, `lanceurs/` | macOS development launcher (`creer_app_mac.sh` rebuilds the `CT-CORA3D.app` of the project); standalone application (`creer_app_autonome.sh`, `creer_app_windows.bat`, PyInstaller recipe `ct_cora3d.spec`) |
| `icone/` | icon (`creer_icone.py`) in PNG, ICNS and ICO formats |
| `requirements.txt` | Python libraries (including manifold3d for step 7, imported only when a guide is built) |

## Trial without a window

```bash
python serveur.py --sans-fenetre --sans-veille --port 8765
# then http://127.0.0.1:8765/ in a browser
```

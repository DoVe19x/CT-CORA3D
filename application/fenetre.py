#!/usr/bin/env python3
"""
fenetre.py: native window of the application “CT-CORA3D” (a desktop application, not a browser tab).

Role      : shows the interface served by serveur.py in a window of the system, thanks to pywebview: WebKit engine
            on macOS (the one of Safari), WebView2 on Windows (the one of Edge). The window has its own name and icon
            in the Dock / taskbar, its menus and its “Save as” dialogs for the exports.
            The files opened from the interface (PNG previews, reports) open in a small window of the
            application; the links to the internet (DOI references) in the usual browser.
Start     : by serveur.py (python fenetre.py URL); not meant to be used alone.
            python fenetre.py --verifier   : code 0 if pywebview is available (launchers)
            python fenetre.py --installer  : installs pywebview for this computer (launchers, first start)
pywebview : installed outside OneDrive, in a folder of its own for each computer and Python version (macOS
            ~/Library/Application Support/CTCORA3D/fenetre-py3XX, Windows %LOCALAPPDATA%\\CTCORA3D\\fenetre-py3XX):
            the Python environment of the project (PMD2/.venv) is not modified.
Exit code : 0 = window closed by the user or server stopped; 3 = native window impossible (pywebview missing
            or unusable): serveur.py then opens a Chrome / Edge window instead.
"""
import argparse
import importlib
import importlib.util
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path
from urllib.parse import unquote, urlparse

NOM = "CT-CORA3D"
AUTONOME = getattr(sys, "frozen", False)  # standalone application (PyInstaller): icons inside the package
ICI = Path(sys._MEIPASS) / "application" if AUTONOME else Path(__file__).resolve().parent
INDISPONIBLE = 3
FOND = "#0a1015"                       # background of the interface (dark theme): no white flash at opening
TAILLE = (1680, 1020)                  # size at the first opening (afterwards: the last size used)


def dossier_local():
    """Folder of this computer only, outside OneDrive (nothing in it is synchronised)."""
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "CTCORA3D"
    if os.name == "nt":
        return Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "CTCORA3D"
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "ctcora3d"


# pywebview is compiled for one Python version: one folder per version. Added at the end of the path: if the
# Python environment already contains pywebview (requirements.txt), that version is the one used.
BIBLIO = dossier_local() / f"fenetre-py{sys.version_info.major}{sys.version_info.minor}"
if not AUTONOME:                       # standalone application: pywebview is inside the package
    sys.path.append(str(BIBLIO))
REGLAGES = dossier_local() / "fenetre.json"

FRANCAIS = {
    "global.quitConfirmation": "Do you really want to quit?", "global.ok": "OK", "global.quit": "Quit",
    "global.cancel": "Cancel", "global.saveFile": "Save the file",
    "cocoa.menu.about": "About", "cocoa.menu.services": "Services", "cocoa.menu.view": "View",
    "cocoa.menu.edit": "Edit", "cocoa.menu.hide": "Hide", "cocoa.menu.hideOthers": "Hide Others",
    "cocoa.menu.showAll": "Show All", "cocoa.menu.quit": "Quit",
    "cocoa.menu.fullscreen": "Enter Full Screen", "cocoa.menu.cut": "Cut", "cocoa.menu.copy": "Copy",
    "cocoa.menu.paste": "Paste", "cocoa.menu.selectAll": "Select All",
    "windows.fileFilter.allFiles": "All files", "windows.fileFilter.otherFiles": "Other file types",
}


# page shown while the server of the standalone application loads its libraries (a few seconds)
STYLE = ("html,body{margin:0;height:100%;background:#0a1015;color:#cfe3ee;font:15px -apple-system,system-ui,sans-serif}"
         "body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:0 24px}"
         "h1{margin:0;font-size:22px;font-weight:600;letter-spacing:.06em}p{margin:0;color:#7f97a5;text-align:center}"
         ".r{width:26px;height:26px;border:3px solid #22384a;border-top-color:#4fb3d9;border-radius:50%;"
         "animation:t 1s linear infinite}@keyframes t{to{transform:rotate(360deg)}}")
ACCUEIL = (f'<!doctype html><html lang="en"><meta charset="utf-8"><style>{STYLE}</style>'
           f'<h1>{NOM}</h1><div class="r"></div><p>Starting the computation engine…</p></html>')


JOURNAL_LISIBLE = ("~/Library/Logs/CTCORA3D.log" if sys.platform == "darwin" else
                   r"%LOCALAPPDATA%\CTCORA3D\CTCORA3D.log" if os.name == "nt" else "~/.local/state/ctcora3d/CTCORA3D.log")


def page_erreur(message):
    return (f'<!doctype html><html lang="en"><meta charset="utf-8"><style>{STYLE}</style><h1>{NOM}</h1>'
            f'<p>{message}</p><p>Details: {JOURNAL_LISIBLE}</p></html>')


# =============================================================================== installation (launchers)
def presente():
    importlib.invalidate_caches()
    return importlib.util.find_spec("webview") is not None


def installer():
    """Installs pywebview in BIBLIO (once per computer and per Python version; internet needed)."""
    if presente():
        return 0
    BIBLIO.mkdir(parents=True, exist_ok=True)
    cmd = [sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "--no-warn-script-location",
           "--upgrade", "--target", str(BIBLIO), "pywebview>=5.0"]
    for _ in range(2):                 # proxy_tools (dependency) comes as sources: the 1st try sometimes fails
        if subprocess.run(cmd).returncode == 0 and presente():
            print(f"pywebview installed in {BIBLIO}", flush=True)
            return 0
    print("pywebview could not be installed: the application will open in Chrome / Edge.", flush=True)
    return 1


# =============================================================================== window
def identite_systeme():
    """Name and icon of the application for the system, before the window is created (otherwise: “Python”)."""
    if sys.platform == "darwin":
        import AppKit                  # pyobjc, installed with pywebview
        # name shown in the menu bar, the Dock and Cmd+Tab (read by macOS when the application starts)
        AppKit.NSBundle.mainBundle().infoDictionary()["CFBundleName"] = NOM
        # macOS adds Dictation, Emoji and Full Screen by itself each time pywebview installs the menus:
        # duplicates. Settings in memory only (registerDefaults writes nothing to the disk).
        AppKit.NSUserDefaults.standardUserDefaults().registerDefaults_({
            "NSDisabledDictationMenuItem": True, "NSDisabledCharacterPaletteMenuItem": True,
            "NSFullScreenMenuItemEverywhere": False})
        return str(ICI / "icone" / "icone.icns")
    if os.name == "nt":
        import ctypes
        # own group in the taskbar (with the icon of the window) instead of the one of python.exe
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("be.ecam.pmd2.ctcora3d")
        return str(ICI / "icone" / "icone.ico")
    return str(ICI / "icone" / "icone.png")


def menus_sans_doublons():
    """macOS: the entry “Enter Full Screen” appears twice in the View menu of pywebview 6
    (duplicate added by AppKit); the repeated entries are removed (same title, same action). Main thread."""
    import AppKit
    for m in AppKit.NSApp.mainMenu().itemArray():
        sous_menu, vues = m.submenu(), set()
        for item in list(sous_menu.itemArray()) if sous_menu else []:
            cle = (str(item.title()), str(item.action()))
            if item.isSeparatorItem():
                continue
            if cle in vues:
                sous_menu.removeItem_(item)
            vues.add(cle)


def lire_taille(ecran):
    """Last size of the window (fenetre.json), limited to the screen."""
    l, h = TAILLE
    try:
        r = json.loads(REGLAGES.read_text(encoding="utf-8"))
        l, h = int(r["largeur"]), int(r["hauteur"])
    except (OSError, ValueError, KeyError, TypeError):
        pass
    if ecran:
        l, h = min(l, ecran.width - 40), min(h, ecran.height - 60)
    return max(l, 1000), max(h, 650)


def ecrire_taille(fenetre):
    try:
        REGLAGES.parent.mkdir(parents=True, exist_ok=True)
        REGLAGES.write_text(json.dumps({"largeur": fenetre.width, "hauteur": fenetre.height}), encoding="utf-8")
    except (OSError, TypeError):
        pass


def attendre_serveur(fenetre, origine, serveur, direct):
    """Standalone application: the interface shows as soon as the server answers; if it stops before, a message."""
    while not fenetre.events.closed.is_set():
        if serveur.poll() is not None:
            fenetre.load_html(page_erreur(f"The computation server stopped at start-up (code {serveur.returncode})."))
            return False
        try:
            direct.open(urllib.request.Request(origine + "/api/ping", data=b"", method="POST"), timeout=2).read()
        except OSError:                # not listening yet (refused), or time-out while loading
            time.sleep(0.25)
            continue
        fenetre.load_url(origine + "/")
        return True
    return False


def surveiller(fenetre, origine, serveur=None):
    """Closes the window when the server has stopped (⏻ Quit button of the interface, or unexpected stop).
    A busy server answers slowly (time-out): this is ignored; only a refused connection counts.
    serveur: process of the server (standalone application, which started it), otherwise None."""
    if sys.platform == "darwin" and fenetre.events.shown.wait(15):
        from PyObjCTools import AppHelper
        AppHelper.callAfter(menus_sans_doublons)
    direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # 127.0.0.1: never through a proxy
    if serveur is not None and not attendre_serveur(fenetre, origine, serveur, direct):
        fenetre.events.closed.wait()   # error message shown until the user closes the window
        return
    refus = 0
    # pywebview runs this function in an ordinary thread: Python waits for its end before quitting. It therefore stops as
    # soon as the window is closed (otherwise the process would stay open and the server would never stop).
    while not fenetre.events.closed.wait(3):
        try:
            direct.open(urllib.request.Request(origine + "/api/ping", data=b"", method="POST"), timeout=10).read()
            refus = 0
        except urllib.error.URLError as exc:
            refus = refus + 1 if isinstance(exc.reason, ConnectionError) else 0
        except ConnectionError:
            refus += 1
        except OSError:                # time-out: server busy
            refus = 0
        if refus >= 2 or (serveur is not None and serveur.poll() is not None):
            print("window: server stopped, closing", flush=True)
            fenetre.destroy()
            return


def ouvrir(url, serveur=None):
    """Window of the application on url. serveur: process of the server started at the same time (standalone application):
    the window opens at once on a waiting page and shows the interface as soon as the server answers."""
    if not presente():
        print(f"native window not available: pywebview missing (neither in Python nor in {BIBLIO})", flush=True)
        return INDISPONIBLE
    try:
        icone = identite_systeme()
        import webview
    except Exception as exc:           # incomplete library, unsupported system…
        print(f"native window not available: {exc!r}", flush=True)
        return INDISPONIBLE

    u = urlparse(url)
    origine = f"{u.scheme}://{u.netloc}"
    webview.settings["ALLOW_DOWNLOADS"] = True                   # STL / ZIP exports: “Save as” dialog
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True    # target=_blank links: see ouvrir_lien

    ecran = webview.screens[0] if webview.screens else None
    largeur, hauteur = lire_taille(ecran)
    principale = webview.create_window(NOM, None if serveur else url, html=ACCUEIL if serveur else None, width=largeur,
                                       height=hauteur, min_size=(1000, 650), background_color=FOND, text_select=True)

    # pywebview hands the “new window” links (target=_blank) to webbrowser.open. A file of the application
    # (PNG preview, .md / .json report of the CT tab) opens in a small window of the application; a link to the
    # internet (DOI reference of the CORA tab) in the usual browser, as in other applications.
    navigateur = webbrowser.open

    def ouvrir_lien(adresse, *args, **kwargs):
        if not str(adresse).startswith(origine + "/"):
            return navigateur(adresse, *args, **kwargs)
        titre = f"{unquote(urlparse(adresse).path.rsplit('/', 1)[-1])} · {NOM}"
        threading.Thread(target=webview.create_window, args=(titre, adresse),
                         kwargs={"width": min(1100, largeur), "height": min(820, hauteur), "text_select": True},
                         daemon=True).start()
        return True

    webbrowser.open = ouvrir_lien

    def a_la_fermeture():
        ecrire_taille(principale)

    def apres_fermeture():             # closing the main window also closes the previews: the application stops
        for w in list(webview.windows):
            if w is not principale:
                w.destroy()

    principale.events.closing += a_la_fermeture
    principale.events.closed += apres_fermeture
    gui = {"darwin": "cocoa", "win32": "edgechromium"}.get(sys.platform)    # Windows: never the old IE engine
    try:
        webview.start(surveiller, (principale, origine, serveur), gui=gui, private_mode=False,
                      storage_path=str(dossier_local() / "webview"), localization=FRANCAIS, icon=icone)
    except Exception as exc:
        print(f"native window: {exc!r}", flush=True)
        return 0 if principale.events.shown.is_set() else INDISPONIBLE
    return 0


def main():
    a = argparse.ArgumentParser(description=f"{NOM}: native window of the application (started by serveur.py)")
    a.add_argument("url", nargs="?", help="address of the local server, e.g. http://127.0.0.1:8765/")
    a.add_argument("--verifier", action="store_true", help="code 0 if pywebview is available")
    a.add_argument("--installer", action="store_true", help="install pywebview for this computer if needed")
    x = a.parse_args()
    if x.verifier:
        return 0 if presente() else 1
    if x.installer:
        return installer()
    if not x.url:
        a.error("server address missing")
    return ouvrir(x.url)


if __name__ == "__main__":
    sys.exit(main())

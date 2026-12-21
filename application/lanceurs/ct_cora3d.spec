# -*- mode: python ; coding: utf-8 -*-
# ct_cora3d.spec: PyInstaller recipe of the standalone application CT-CORA3D, for macOS (“CT-CORA3D.app”) and for
# Windows (folder “CT-CORA3D” with CT-CORA3D.exe). PyInstaller builds for the system it runs on:
# started by creer_app_autonome.sh (macOS) or creer_app_windows.bat (Windows), which set CTCORA3D_CONSTRUCTION
# (work folder, outside OneDrive).
# Content: Python, the libraries (numpy, scipy, SimpleITK, VTK, trimesh, manifold3d, matplotlib, pydicom,
# pywebview), the program (application/ and code_source/) and its data (interface, icon, calibration of the landmarks,
# ECAM logo of the 2D drawings).
# Nothing is written inside the application during use: see parametres.py for the folders.
import json
import os
import sys
import time
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules

MAC, WINDOWS = sys.platform == "darwin", sys.platform == "win32"
LANCEURS = Path(SPECPATH)
APPLI = LANCEURS.parent
PROJET = APPLI.parent
CODE = PROJET / "code_source"
TRAVAIL = Path(os.environ["CTCORA3D_CONSTRUCTION"])
TRAVAIL.mkdir(parents=True, exist_ok=True)
VERSION = time.strftime("%Y.%m.%d")

# folder of the original project: the application stores its results there as long as it exists (parametres.py)
(TRAVAIL / "construction.json").write_text(json.dumps({"projet": str(PROJET), "version": VERSION}), encoding="utf-8")

donnees = [
    (str(APPLI / "interface"), "application/interface"),
    (str(APPLI / "icone"), "application/icone"),
    (str(CODE / "calibration_reperes.json"), "."),
    (str(CODE / "logo_ecam.png"), "."),                   # logo of the title block of the 2D drawings (dessin_guide.py)
    (str(TRAVAIL / "construction.json"), "."),
]
donnees += collect_data_files("trimesh")

modules = ["serveur", "fenetre", "etape1_lecture_dicom", "etape2_segmentation", "etape3_identification",
           "etape4_maillage", "etape5_controle", "etape6_reperes", "etape7_guide", "dessin_guide", "lancer_tout",
           "parametres", "vtk_leger", "rendu_apercu", "vtkmodules.util.numpy_support",
           # exports loaded by matplotlib when saving (2D drawings of the guide in PDF and SVG)
           "matplotlib.backends.backend_agg", "matplotlib.backends.backend_pdf", "matplotlib.backends.backend_svg"]
# engine of the window: WebKit (Cocoa) on macOS; WebView2 (Edge, through pythonnet and WinForms) on Windows
modules += ["webview.platforms.cocoa"] if MAC else ["webview.platforms.winforms", "webview.platforms.edgechromium", "clr"]
modules += collect_submodules("pydicom")

a = Analysis(
    [str(APPLI / "ct_cora3d_app.py")],
    pathex=[str(APPLI), str(CODE)],
    datas=donnees,
    hiddenimports=modules,
    # pyvista and “vtk” (which imports ALL of VTK) excluded: only the VTK modules of vtk_leger.py are embedded; the
    # PNG previews go through rendu_apercu.py (numpy). Before: 806 MB, of which ≈ 510 MB of VTK.
    excludes=["tkinter", "_tkinter", "IPython", "jupyter", "notebook", "pytest", "PyQt5", "PyQt6", "PySide2",
              "PySide6", "wx", "PyObjCTest", "pyvista", "vtk", "vtkmodules.all", "vtkmodules.web", "trame"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="CT-CORA3D", console=False, argv_emulation=False,
          icon=str(APPLI / "icone" / ("icone.icns" if MAC else "icone.ico")))
coll = COLLECT(exe, a.binaries, a.datas, name="CT-CORA3D")
if MAC:                            # .app package (Windows: the folder CT-CORA3D, with CT-CORA3D.exe, is enough)
    app = BUNDLE(
        coll,
        name="CT-CORA3D.app",
        icon=str(APPLI / "icone" / "icone.icns"),
        bundle_identifier="be.ecam.pmd2.ctcora3d",
        version=VERSION,
        info_plist={
            "CFBundleName": "CT-CORA3D",
            "CFBundleDisplayName": "CT-CORA3D",
            "CFBundleShortVersionString": VERSION,
            "LSApplicationCategoryType": "public.app-category.medical",
            "LSMinimumSystemVersion": "12.0",
            "NSHighResolutionCapable": True,
            "NSRequiresAquaSystemAppearance": False,
            # texts of the access requests of macOS (first access to each of these folders)
            "NSDocumentsFolderUsageDescription": "CT-CORA3D reads the DICOM series and saves its results (segmentation, guides) in the chosen folder.",
            "NSDesktopFolderUsageDescription": "CT-CORA3D reads the DICOM series of the chosen folder.",
            "NSDownloadsFolderUsageDescription": "CT-CORA3D reads the DICOM series of the chosen folder.",
            "NSRemovableVolumesUsageDescription": "CT-CORA3D reads the DICOM series of an external drive or USB stick.",
            "NSNetworkVolumesUsageDescription": "CT-CORA3D reads the DICOM series of a network folder.",
            "NSFileProviderDomainUsageDescription": "CT-CORA3D reads the DICOM series and saves its results in the project folder (OneDrive).",
        },
    )

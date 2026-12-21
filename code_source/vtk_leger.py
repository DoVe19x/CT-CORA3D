"""
vtk_leger.py: “light” VTK, only the classes the program uses.

Why: `import vtk` loads the WHOLE VTK library (rendering, web, input-output…): ≈ 2 s at each start of the
application (measured: 2.2 s), for about fifteen classes used. This module imports them from their
`vtkmodules` submodules (≈ 0.5 s). Usage, without changing anything in the rest of the code:

    import vtk_leger as vtk
    fe = vtk.vtkFlyingEdges3D()

A newly used VTK class must be added here (otherwise: explicit AttributeError at the first try).
The 3D PNG previews do not use VTK: numpy engine of rendu_apercu.py (lighter standalone application).
"""
from vtkmodules.util import numpy_support                                   # noqa: F401
from vtkmodules.vtkCommonCore import vtkIdList, vtkPoints                     # noqa: F401
from vtkmodules.vtkCommonDataModel import (vtkCellArray, vtkImageData, vtkPlane, vtkPolyData,  # noqa: F401
                                           vtkStaticCellLocator)
from vtkmodules.vtkFiltersCore import (vtkCleanPolyData, vtkCutter, vtkFlyingEdges3D,  # noqa: F401
                                       vtkPolyDataConnectivityFilter, vtkQuadricDecimation,
                                       vtkWindowedSincPolyDataFilter)
from vtkmodules.vtkFiltersModeling import vtkSelectEnclosedPoints           # noqa: F401
from vtkmodules.vtkImagingStencil import vtkImageStencilToImage, vtkPolyDataToImageStencil  # noqa: F401

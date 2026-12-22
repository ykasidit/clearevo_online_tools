# ClearEvo.com DICOM Viewer - review round 12 (reviewer F): data for fable_d3_r12_voxel_said.mjs
# Copyright (C) 2026 Kasidit Yusuf
#
# This program is free software; you can redistribute it and/or modify it
# under the terms of the GNU General Public License as published by the Free
# Software Foundation; either version 2 of the License, or (at your option)
# any later version.
#
# This program is distributed in the hope that it will be useful, but WITHOUT
# ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
# FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
# more details: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
# Source: https://github.com/ykasidit/clearevo_online_tools
#
# Written into test/browser/data/ (gitignored), synthetic, no patient data:
# r12_fine_NN.dcm - one axial CT series with the shape of a temporal-bone reconstruction: 10 slices 0.3 mm apart,
#                   600 x 448 pixels of 0.2 mm (120 x 90 mm): wider than the 3D's 256-voxel budget across a slice, so
#                   the volume is coarser across the slices (0.47 mm) than between them (0.3 mm). A bone block in water.
# Needs: pip install pydicom numpy.
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
out.mkdir(exist_ok=True)
COLS, ROWS, PX, GAP, N = 600, 448, 0.2, 0.3, 10
c, r = np.meshgrid(np.arange(COLS), np.arange(ROWS))
study, uid, frame = generate_uid(), generate_uid(), generate_uid()
for i in range(N):
    fm = FileMetaDataset()
    fm.TransferSyntaxUID = ExplicitVRLittleEndian
    fm.MediaStorageSOPClassUID = pydicom.uid.CTImageStorage
    fm.MediaStorageSOPInstanceUID = generate_uid()
    ds = Dataset()
    ds.file_meta = fm
    ds.SOPClassUID = fm.MediaStorageSOPClassUID
    ds.SOPInstanceUID = fm.MediaStorageSOPInstanceUID
    ds.PatientName = 'Review^F12'
    ds.PatientID = 'R12'
    ds.Modality = 'CT'
    ds.StudyInstanceUID = study
    ds.SeriesInstanceUID = uid
    ds.FrameOfReferenceUID = frame
    ds.SeriesNumber = 12
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = 'R12 fine'
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = 'MONOCHROME2'
    ds.Rows = ROWS
    ds.Columns = COLS
    ds.PixelSpacing = [PX, PX]
    ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
    ds.ImagePositionPatient = [-COLS * PX / 2, -ROWS * PX / 2, i * GAP]
    ds.SliceThickness = GAP
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 1
    ds.RescaleIntercept = 0
    ds.RescaleSlope = 1
    ds.WindowCenter = 700
    ds.WindowWidth = 4000
    hu = np.full(c.shape, 0.0)
    hu[(abs(c - COLS / 2) < 150) & (abs(r - ROWS / 2) < 100)] = 1500
    ds.PixelData = hu.astype('<i2').tobytes()
    pydicom.dcmwrite(out / f'r12_fine_{i:02d}.dcm', ds, write_like_original=False)
print('r12_fine: 10 slices')

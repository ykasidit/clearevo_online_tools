# ClearEvo.com DICOM Viewer - review round 14 (reviewer Opus): data for opus_d3_r14_detail_inside.mjs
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
# r14_room_NNN.dcm - one axial CT series, 200 slices 1 mm apart (z 0..199), 96 x 96 pixels of 1 mm. In air, a closed
#                    room of bone (a cube, outer half 24 mm, walls 6 mm thick) filled with water, centred at z 168:
#                    its floor's inner face at z 150, its roof from z 186 to z 192. The slice on view after the open
#                    (the middle, z 100) lies below the room and below a "Detail here" box around its floor.
# Needs: pip install pydicom numpy.
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
out.mkdir(exist_ok=True)
COLS, ROWS, PX, GAP, N = 96, 96, 1.0, 1.0, 200
ZC, OUT, IN = 168.0, 24.0, 18.0
c, r = np.meshgrid(np.arange(COLS), np.arange(ROWS))
x, y = (c - (COLS - 1) / 2) * PX, (r - (ROWS - 1) / 2) * PX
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
    ds.PatientName = 'Review^O14'
    ds.PatientID = 'R14'
    ds.Modality = 'CT'
    ds.StudyInstanceUID = study
    ds.SeriesInstanceUID = uid
    ds.FrameOfReferenceUID = frame
    ds.SeriesNumber = 14
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = 'R14 room'
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = 'MONOCHROME2'
    ds.Rows = ROWS
    ds.Columns = COLS
    ds.PixelSpacing = [PX, PX]
    ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
    ds.ImagePositionPatient = [-(COLS - 1) * PX / 2, -(ROWS - 1) * PX / 2, i * GAP]
    ds.SliceThickness = GAP
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 1
    ds.RescaleIntercept = 0
    ds.RescaleSlope = 1
    ds.WindowCenter = 400
    ds.WindowWidth = 3000
    dz = abs(i * GAP - ZC)
    m = np.maximum(np.maximum(np.abs(x), np.abs(y)), dz)
    hu = np.full(c.shape, -1000.0)
    hu[m < OUT] = 1500
    hu[m < IN] = 0
    ds.PixelData = hu.astype('<i2').tobytes()
    pydicom.dcmwrite(out / f'r14_room_{i:03d}.dcm', ds, write_like_original=False)
print('r14_room: 200 slices')

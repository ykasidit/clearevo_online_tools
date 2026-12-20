# ClearEvo.com DICOM Viewer - review round 13 (reviewer F): data for fable_d3_r13_detail_cut.mjs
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
# r13_tall_NNN.dcm - one axial CT series, fine across and long: 160 slices 1 mm apart (z 0..159), 96 x 96 pixels of
#                    0.25 mm (24 mm square). A water rod (radius 11 mm) in air with two bone balls (radius 6 mm) on
#                    its axis, at z 30 and z 130. A "Detail here" box (at most 64 mm at this pixel size) around the
#                    upper ball does not reach the middle slice (z 80), which is the slice on view after the open.
# Needs: pip install pydicom numpy.
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
out.mkdir(exist_ok=True)
COLS, ROWS, PX, GAP, N = 96, 96, 0.25, 1.0, 160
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
    ds.PatientName = 'Review^F13'
    ds.PatientID = 'R13'
    ds.Modality = 'CT'
    ds.StudyInstanceUID = study
    ds.SeriesInstanceUID = uid
    ds.FrameOfReferenceUID = frame
    ds.SeriesNumber = 13
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = 'R13 tall'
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
    z = i * GAP
    hu = np.full(c.shape, -1000.0)
    hu[x * x + y * y < 11 * 11] = 0
    for zc in (30, 130):
        hu[x * x + y * y + (z - zc) ** 2 < 6 * 6] = 1500
    ds.PixelData = hu.astype('<i2').tobytes()
    pydicom.dcmwrite(out / f'r13_tall_{i:03d}.dcm', ds, write_like_original=False)
print('r13_tall: 160 slices')

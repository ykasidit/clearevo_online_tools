#!/usr/bin/env python3
# ClearEvo.com DICOM Viewer - review round 19 (reviewer Opus): a synthetic stack big enough to need a few MB in 3D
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
# opus_d3_r19_gen.py OUT_DIR -> r19_000.dcm .. r19_095.dcm: a CT of 96 axial slices, 128 x 128 at 1 mm, 1 mm apart:
# a water ball of 45 mm with a bone shell in air. No patient data.
import sys
from pathlib import Path
import numpy as np
import pydicom
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
N, SL = 128, 96
study, series, frame = generate_uid(), generate_uid(), generate_uid()
c, r = np.meshgrid(np.arange(N) - 63.5, np.arange(N) - 63.5)
for i in range(SL):
    z = i - 47.5
    d = np.sqrt(c ** 2 + r ** 2 + z ** 2)
    hu = np.where(d < 40, 30, np.where(d < 45, 1000, -1000)).astype('<i2')
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = '1.2.840.10008.5.1.4.1.1.2'
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds = FileDataset('', {}, file_meta=meta, preamble=b'\0' * 128)
    ds.SOPClassUID, ds.SOPInstanceUID = meta.MediaStorageSOPClassUID, meta.MediaStorageSOPInstanceUID
    ds.PatientName, ds.PatientID, ds.Modality = 'TEST^ROUND19', 'R19', 'CT'
    ds.StudyInstanceUID, ds.SeriesInstanceUID, ds.FrameOfReferenceUID = study, series, frame
    ds.SeriesNumber, ds.InstanceNumber, ds.SeriesDescription = 1, i + 1, 'R19 axial'
    ds.Rows = ds.Columns = N
    ds.PixelSpacing, ds.SliceThickness = [1, 1], 1
    ds.ImageOrientationPatient, ds.ImagePositionPatient = [1, 0, 0, 0, 1, 0], [-63.5, -63.5, z]
    ds.SamplesPerPixel, ds.PhotometricInterpretation = 1, 'MONOCHROME2'
    ds.BitsAllocated = ds.BitsStored = 16
    ds.HighBit, ds.PixelRepresentation = 15, 1
    ds.RescaleIntercept, ds.RescaleSlope, ds.WindowCenter, ds.WindowWidth = 0, 1, 40, 400
    ds.PixelData = hu.tobytes()
    ds.save_as(out / f'r19_{i:03d}.dcm', write_like_original=False)
print(f'{SL} slices -> {out}')

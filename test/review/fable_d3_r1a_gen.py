#!/usr/bin/env python3
# ClearEvo.com DICOM Viewer - review round 1, reviewer A: extra browser test data (into test/browser/data/)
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
# r1a_other_*.dcm - "VOL other scan": 20 axial CT slices in ANOTHER frame of reference whose millimetre coordinates
#                   overlap gen_dicom.py's vol_ax phantom (as two scans on one CD do around the isocentre); a plain
#                   water block, series number 2 (listed before the phantom's series 3)
# Needs: pip install pydicom numpy; run after gen_dicom.py
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
out.mkdir(exist_ok=True)
study, series, frame = generate_uid(), generate_uid(), generate_uid()
for i in range(20):
    fm = FileMetaDataset()
    fm.TransferSyntaxUID = ExplicitVRLittleEndian
    fm.MediaStorageSOPClassUID = pydicom.uid.CTImageStorage
    fm.MediaStorageSOPInstanceUID = generate_uid()
    ds = Dataset()
    ds.file_meta = fm
    ds.SOPClassUID = fm.MediaStorageSOPClassUID
    ds.SOPInstanceUID = fm.MediaStorageSOPInstanceUID
    ds.PatientName = 'Repro^Test'
    ds.PatientID = 'R1'
    ds.Modality = 'CT'
    ds.StudyInstanceUID = study
    ds.SeriesInstanceUID = series
    ds.FrameOfReferenceUID = frame
    ds.SeriesNumber = 2
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = 'VOL other scan'
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = 'MONOCHROME2'
    ds.Rows = 64
    ds.Columns = 64
    ds.PixelSpacing = [2.0, 2.0]
    ds.SliceThickness = 2.0
    ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
    ds.ImagePositionPatient = [-63, -63, -20 + 2 * i]
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 1
    ds.RescaleIntercept = 0
    ds.RescaleSlope = 1
    ds.WindowCenter = 40
    ds.WindowWidth = 400
    hu = np.full((64, 64), -1000.0)
    hu[16:48, 16:48] = 0
    ds.PixelData = hu.astype('<i2').tobytes()
    pydicom.dcmwrite(out / f'r1a_other_{i:02d}.dcm', ds, write_like_original=False)
print(f'wrote 20 review DICOMs -> {out}')

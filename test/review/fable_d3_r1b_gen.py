#!/usr/bin/env python3
# ClearEvo.com DICOM Viewer - review round 1 (reviewer B): synthetic phantoms for the fable_d3_r1b_* checks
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
# Written into test/browser/data/ (gitignored) beside gen_dicom.py's files, all synthetic:
# r1b_gap_NN.dcm - one axial CT series, 20 slices, 64x64, 2 mm pixels, UNEVEN slice positions as on a classic
#                  two-thickness head protocol: 10 slices 2 mm apart (z 0..18), then 10 slices 6 mm apart (z 24..78).
#                  A water ball (radius 34 mm, centre z 40) with a bone shell.
# r1b_mr_NN.dcm  - one axial MR series, 24 slices 3 mm apart, 64x64, no WindowCenter / WindowWidth tags (the viewer
#                  then derives a window from each slice's own pixels). A ball: inner tissue 400, outer rim 800,
#                  noise 0..20 around it; the first and last slices lie outside the ball (noise only), as the end
#                  slices of a real head MR do.
# r1b_other_NN.dcm - a second CT scan with its OWN frame of reference (another study on the same CD): axial, 12
#                  slices, far from the vol_* phantom in patient coordinates.
# r1b_vol.zip    - gen_dicom.py's vol_* phantom (three series of one scan) as one stored zip, for the remote path.
# Needs: pip install pydicom numpy; run gen_dicom.py first.
import zipfile
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
study = generate_uid()
rng = np.random.default_rng(7)
study2 = generate_uid()


def base(modality, series_uid, num, desc, i):
    fm = FileMetaDataset()
    fm.TransferSyntaxUID = ExplicitVRLittleEndian
    fm.MediaStorageSOPClassUID = pydicom.uid.CTImageStorage if modality == 'CT' else pydicom.uid.MRImageStorage
    fm.MediaStorageSOPInstanceUID = generate_uid()
    ds = Dataset()
    ds.file_meta = fm
    ds.SOPClassUID = fm.MediaStorageSOPClassUID
    ds.SOPInstanceUID = fm.MediaStorageSOPInstanceUID
    ds.PatientName = 'Review^B'
    ds.PatientID = 'R1B'
    ds.Modality = modality
    ds.StudyInstanceUID = study
    ds.SeriesInstanceUID = series_uid
    ds.SeriesNumber = num
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = desc
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = 'MONOCHROME2'
    ds.Rows = 64
    ds.Columns = 64
    ds.PixelSpacing = [2.0, 2.0]
    ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    return ds


c, r = np.meshgrid(np.arange(64), np.arange(64))
px, py = -63 + c * 2.0, -63 + r * 2.0

# ---- uneven slice positions ----
uid, frame = generate_uid(), generate_uid()
zs = [2.0 * i for i in range(10)] + [24.0 + 6.0 * i for i in range(10)]
for i, z in enumerate(zs):
    ds = base('CT', uid, 21, 'R1B gaps', i)
    ds.FrameOfReferenceUID = frame
    ds.SliceThickness = 2.0 if i < 10 else 6.0
    ds.ImagePositionPatient = [-63, -63, z]
    ds.PixelRepresentation = 1
    ds.RescaleIntercept = 0
    ds.RescaleSlope = 1
    ds.WindowCenter = 40
    ds.WindowWidth = 400
    rr = np.sqrt(px ** 2 + py ** 2 + (z - 40.0) ** 2)
    hu = np.full(px.shape, -1000.0)
    hu[rr < 34] = 40
    hu[(rr >= 30) & (rr < 34)] = 1000
    ds.PixelData = hu.astype('<i2').tobytes()
    pydicom.dcmwrite(out / f'r1b_gap_{i:02d}.dcm', ds, write_like_original=False)

# ---- MR without window tags, empty end slices ----
uid, frame = generate_uid(), generate_uid()
for i in range(24):
    z = -34.5 + 3.0 * i
    ds = base('MR', uid, 22, 'R1B mr', i)
    ds.FrameOfReferenceUID = frame
    ds.SliceThickness = 3.0
    ds.ImagePositionPatient = [-63, -63, z]
    ds.PixelRepresentation = 0
    rr = np.sqrt(px ** 2 + py ** 2 + z ** 2)
    v = rng.integers(0, 21, size=px.shape).astype(float)
    v[rr < 30] = 400
    v[(rr >= 24) & (rr < 30)] = 800
    ds.PixelData = v.astype('<u2').tobytes()
    pydicom.dcmwrite(out / f'r1b_mr_{i:02d}.dcm', ds, write_like_original=False)

# ---- another scan, its own frame of reference ----
uid, frame = generate_uid(), generate_uid()
for i in range(12):
    z = 500.0 + 3.0 * i
    ds = base('CT', uid, 23, 'R1B other scan', i)
    ds.StudyInstanceUID = study2
    ds.FrameOfReferenceUID = frame
    ds.SliceThickness = 3.0
    ds.ImagePositionPatient = [-63, -63, z]
    ds.PixelRepresentation = 1
    ds.RescaleIntercept = 0
    ds.RescaleSlope = 1
    ds.WindowCenter = 40
    ds.WindowWidth = 400
    rr = np.sqrt(px ** 2 + py ** 2 + (z - 517.0) ** 2)
    hu = np.full(px.shape, -1000.0)
    hu[rr < 16] = 300
    ds.PixelData = hu.astype('<i2').tobytes()
    pydicom.dcmwrite(out / f'r1b_other_{i:02d}.dcm', ds, write_like_original=False)

with zipfile.ZipFile(out / 'r1b_vol.zip', 'w', zipfile.ZIP_STORED) as z:
    for f in sorted(out.glob('vol_*.dcm')):
        z.write(f, f'CD/{f.name}')
print(f'wrote the r1b phantoms -> {out}')

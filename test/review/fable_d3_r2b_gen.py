#!/usr/bin/env python3
# ClearEvo.com DICOM Viewer - review round 2 (reviewer B): phantoms for the fable_d3_r2b_* checks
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
# Written into test/browser/data/ (gitignored), all synthetic, no patient data:
# r2b_gap.zip  - one axial CT series as a stored zip (the remote path): 60 slices, 512x512 (the size of a real CT
#                slice, ~525 KB each, 31 MB in all), UNEVEN positions (30 slices 2 mm apart, then 30 slices 6 mm
#                apart) - the two-thickness head protocol. A water ball with a bone shell.
# r2b_even.zip - one axial CT series as a stored zip: 60 slices 512x512, 3 mm apart (evenly spaced).
# Needs: pip install pydicom numpy.
import io
import zipfile
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
out.mkdir(exist_ok=True)
c, r = np.meshgrid(np.arange(512), np.arange(512))
px, py = -127.75 + c * 0.5, -127.75 + r * 0.5


def series(name, desc, zs):
    study, uid, frame = generate_uid(), generate_uid(), generate_uid()
    mid = (zs[0] + zs[-1]) / 2
    with zipfile.ZipFile(out / name, 'w', zipfile.ZIP_STORED) as z:
        for i, zz in enumerate(zs):
            fm = FileMetaDataset()
            fm.TransferSyntaxUID = ExplicitVRLittleEndian
            fm.MediaStorageSOPClassUID = pydicom.uid.CTImageStorage
            fm.MediaStorageSOPInstanceUID = generate_uid()
            ds = Dataset()
            ds.file_meta = fm
            ds.SOPClassUID = fm.MediaStorageSOPClassUID
            ds.SOPInstanceUID = fm.MediaStorageSOPInstanceUID
            ds.PatientName = 'Review^B2'
            ds.PatientID = 'R2B'
            ds.Modality = 'CT'
            ds.StudyInstanceUID = study
            ds.SeriesInstanceUID = uid
            ds.FrameOfReferenceUID = frame
            ds.SeriesNumber = 31
            ds.InstanceNumber = i + 1
            ds.SeriesDescription = desc
            ds.SamplesPerPixel = 1
            ds.PhotometricInterpretation = 'MONOCHROME2'
            ds.Rows = 512
            ds.Columns = 512
            ds.PixelSpacing = [0.5, 0.5]
            ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
            ds.ImagePositionPatient = [-127.75, -127.75, zz]
            ds.SliceThickness = 2.0
            ds.BitsAllocated = 16
            ds.BitsStored = 16
            ds.HighBit = 15
            ds.PixelRepresentation = 1
            ds.RescaleIntercept = 0
            ds.RescaleSlope = 1
            ds.WindowCenter = 40
            ds.WindowWidth = 400
            rr = np.sqrt(px ** 2 + py ** 2 + (zz - mid) ** 2)
            hu = np.full(px.shape, -1000.0)
            hu[rr < 90] = 40
            hu[(rr >= 84) & (rr < 90)] = 1000
            ds.PixelData = hu.astype('<i2').tobytes()
            b = io.BytesIO()
            pydicom.dcmwrite(b, ds, write_like_original=False)
            z.writestr(f'CD/IM{i:03d}.dcm', b.getvalue())


series('r2b_gap.zip', 'R2B gaps', [2.0 * i for i in range(30)] + [64.0 + 6.0 * i for i in range(30)])
series('r2b_even.zip', 'R2B even', [3.0 * i for i in range(60)])
print(f'wrote the r2b phantoms -> {out}')

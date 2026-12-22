# ClearEvo.com DICOM Viewer - review round 20 (reviewer Opus): a synthetic CT with two series of different image size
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
# A ball (soft tissue in a bone shell) in air, no patient: series 1 "R20 small" 64 slices of 64 x 64, series 2 "R20 large"
# 16 slices of 512 x 512 over the same ground (one scan, one frame of reference, as a CT with its fine reformats).
# usage: python3 opus_d3_r20_gen.py <empty folder>
import sys
from pathlib import Path

import numpy as np
import pydicom
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
study, frame = generate_uid(), generate_uid()
for num, name, n, sl in ((1, 'small', 64, 64), (2, 'large', 512, 16)):
    series, px, gap = generate_uid(), 128 / n, 128 / sl
    c, r = np.meshgrid((np.arange(n) + 0.5) * px - 64, (np.arange(n) + 0.5) * px - 64)
    for i in range(sl):
        z = (i + 0.5) * gap - 64
        d = np.sqrt(c ** 2 + r ** 2 + z ** 2)
        hu = np.where(d < 40, 30, np.where(d < 46, 1000, -1000)).astype('<i2')
        meta = FileMetaDataset()
        meta.MediaStorageSOPClassUID = '1.2.840.10008.5.1.4.1.1.2'
        meta.MediaStorageSOPInstanceUID = generate_uid()
        meta.TransferSyntaxUID = ExplicitVRLittleEndian
        ds = FileDataset('', {}, file_meta=meta, preamble=b'\0' * 128)
        ds.SOPClassUID, ds.SOPInstanceUID = meta.MediaStorageSOPClassUID, meta.MediaStorageSOPInstanceUID
        ds.PatientName, ds.PatientID, ds.Modality = 'TEST^ROUND20', 'R20', 'CT'
        ds.StudyInstanceUID, ds.SeriesInstanceUID, ds.FrameOfReferenceUID = study, series, frame
        ds.SeriesNumber, ds.InstanceNumber, ds.SeriesDescription = num, i + 1, f'R20 {name}'
        ds.Rows = ds.Columns = n
        ds.PixelSpacing, ds.SliceThickness = [px, px], gap
        ds.ImageOrientationPatient, ds.ImagePositionPatient = [1, 0, 0, 0, 1, 0], [px / 2 - 64, px / 2 - 64, z]
        ds.SamplesPerPixel, ds.PhotometricInterpretation = 1, 'MONOCHROME2'
        ds.BitsAllocated = ds.BitsStored = 16
        ds.HighBit, ds.PixelRepresentation = 15, 1
        ds.RescaleIntercept, ds.RescaleSlope, ds.WindowCenter, ds.WindowWidth = 0, 1, 40, 400
        ds.PixelData = hu.tobytes()
        ds.save_as(out / f'r20_{name}_{i:03d}.dcm', write_like_original=False)
print(f'2 series -> {out}')

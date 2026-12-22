# ClearEvo.com DICOM Viewer - review round 6 (geometry, reviewer Opus): the phantoms of opus_d3_r6_*.mjs (synthetic)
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
# r6_dwi_NN.dcm  - "R6 DWI": an MR diffusion-like series, 12 axial positions 4 mm apart, TWO images per position in ONE
#                  series (as a scanner writes b0 + b1000): instances 1..12 the b0 images head to foot, 13..24 the
#                  b1000 images. 48 x 48, 2 mm pixels; a ball of radius 20 mm, b0 bright (600), b1000 dim (200) with
#                  a bright spot (900, the "stroke") at x +8.
# r6_big_NN.dcm  - "R6 big": CT axial, 64 x 64, 2 mm pixels, z -20..20 every 2 mm: soft tissue (40 HU) everywhere.
# r6_small_NN.dcm- "R6 small": CT sagittal of the same scan, 12 x 12, 2 mm pixels, x -10..10 every 2 mm, centred:
#                  soft tissue (40 HU), its image covers y -11..11, z 11..-11 only.
# Needs: pip install pydicom numpy
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
out.mkdir(exist_ok=True)
study = generate_uid()


def write(name, i, modality, series, frame, num, desc, iop, ipp, rows, cols, px, wc, ww, icept):
    fm = FileMetaDataset()
    fm.TransferSyntaxUID = ExplicitVRLittleEndian
    fm.MediaStorageSOPClassUID = pydicom.uid.CTImageStorage if modality == 'CT' else pydicom.uid.MRImageStorage
    fm.MediaStorageSOPInstanceUID = generate_uid()
    ds = Dataset()
    ds.file_meta = fm
    ds.SOPClassUID = fm.MediaStorageSOPClassUID
    ds.SOPInstanceUID = fm.MediaStorageSOPInstanceUID
    ds.PatientName = 'Repro^R6'
    ds.PatientID = 'R6'
    ds.Modality = modality
    ds.StudyInstanceUID = study
    ds.SeriesInstanceUID = series
    ds.FrameOfReferenceUID = frame
    ds.SeriesNumber = num
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = desc
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = 'MONOCHROME2'
    ds.Rows = rows
    ds.Columns = cols
    ds.PixelSpacing = [2.0, 2.0]
    ds.SliceThickness = 2.0
    ds.ImageOrientationPatient = iop
    ds.ImagePositionPatient = list(ipp)
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 1
    ds.RescaleIntercept = icept
    ds.RescaleSlope = 1
    ds.WindowCenter = wc
    ds.WindowWidth = ww
    ds.PixelData = px.astype('<i2').tobytes()
    pydicom.dcmwrite(out / f'{name}_{i:02d}.dcm', ds, write_like_original=False)


# DWI: 12 positions, b0 then b1000
uid, fr = generate_uid(), generate_uid()
c, r = np.meshgrid(np.arange(48), np.arange(48))
for i in range(24):
    k, b = i % 12, i // 12
    z = -22 + 4 * k
    x, y = -47 + c * 2.0, -47 + r * 2.0
    ball = x ** 2 + y ** 2 + z ** 2 < 400
    v = np.zeros(x.shape)
    v[ball] = 600 if b == 0 else 200
    if b == 1:
        v[ball & ((x - 8) ** 2 + y ** 2 < 25)] = 900
    write('r6_dwi', i, 'MR', uid, fr, 7, 'R6 DWI', [1, 0, 0, 0, 1, 0], (-47, -47, z), 48, 48, v, 450, 900, 0)

# a big axial CT block and a small sagittal series inside it (one frame of reference)
fr = generate_uid()
uid = generate_uid()
for i in range(21):
    write('r6_big', i, 'CT', uid, fr, 3, 'R6 big', [1, 0, 0, 0, 1, 0], (-63, -63, -20 + 2 * i), 64, 64, np.full((64, 64), 1024 + 40), 40, 400, -1024)
uid = generate_uid()
for i in range(11):
    write('r6_small', i, 'CT', uid, fr, 4, 'R6 small', [0, 1, 0, 0, 0, -1], (-10 + 2 * i, -11, 11), 12, 12, np.full((12, 12), 1024 + 40), 40, 400, -1024)
print(f'wrote 56 test DICOMs -> {out}')

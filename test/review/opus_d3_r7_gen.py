# ClearEvo.com DICOM Viewer - review round 7 (geometry, reviewer Opus): the phantoms of opus_d3_r7_*.mjs (synthetic)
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
# r7_noisy_NN.dcm - "R7 noisy": CT sagittal, 48 x 48, 2 mm pixels, x -20..20 every 2 mm (21 slices), soft tissue
#                   (40 HU) with the noise a CT has (normal, sd 30 HU, fixed seed) everywhere: a block of tissue
#                   48 x 96 x 96 mm, nothing in it but noise.
# Needs: pip install pydicom numpy
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
out.mkdir(exist_ok=True)
study, series, frame = generate_uid(), generate_uid(), generate_uid()
rng = np.random.default_rng(7)
for i in range(21):
    fm = FileMetaDataset()
    fm.TransferSyntaxUID = ExplicitVRLittleEndian
    fm.MediaStorageSOPClassUID = pydicom.uid.CTImageStorage
    fm.MediaStorageSOPInstanceUID = generate_uid()
    ds = Dataset()
    ds.file_meta = fm
    ds.SOPClassUID = fm.MediaStorageSOPClassUID
    ds.SOPInstanceUID = fm.MediaStorageSOPInstanceUID
    ds.PatientName = 'Repro^R7'
    ds.PatientID = 'R7'
    ds.Modality = 'CT'
    ds.StudyInstanceUID = study
    ds.SeriesInstanceUID = series
    ds.FrameOfReferenceUID = frame
    ds.SeriesNumber = 5
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = 'R7 noisy'
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = 'MONOCHROME2'
    ds.Rows = 48
    ds.Columns = 48
    ds.PixelSpacing = [2.0, 2.0]
    ds.SliceThickness = 2.0
    ds.ImageOrientationPatient = [0, 1, 0, 0, 0, -1]
    ds.ImagePositionPatient = [-20.0 + 2 * i, -47.0, 47.0]
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 1
    ds.RescaleIntercept = -1024
    ds.RescaleSlope = 1
    ds.WindowCenter = 40
    ds.WindowWidth = 400
    px = 1024 + 40 + rng.normal(0, 30, (48, 48))
    ds.PixelData = np.round(px).astype('<i2').tobytes()
    pydicom.dcmwrite(out / f'r7_noisy_{i:02d}.dcm', ds, write_like_original=False)
print(f'wrote 21 test DICOMs -> {out}')

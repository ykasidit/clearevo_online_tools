# ClearEvo.com DICOM Viewer - review round 2, reviewer A: the phantom of fable_d3_r2a_data_edge.mjs (synthetic, no patient data)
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
# r2a_pad_NN.dcm - "R2A padded": 24 axial CT slices, 64 x 64, 2 mm pixels, 2 mm apart. Rows 0..19 (the anterior
#                  40 mm) are padding, exactly -1024 HU, as a reformat stores the ground outside the scanned range
#                  (the owner's coronal / sagittal reformats have such a band at the top); the rest is soft tissue
#                  (40 HU) out to the edge of the image.
# Needs: pip install pydicom numpy
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent.parent / 'browser' / 'data'
out.mkdir(exist_ok=True)
study, series, frame = generate_uid(), generate_uid(), generate_uid()
for i in range(24):
    fm = FileMetaDataset()
    fm.TransferSyntaxUID = ExplicitVRLittleEndian
    fm.MediaStorageSOPClassUID = pydicom.uid.CTImageStorage
    fm.MediaStorageSOPInstanceUID = generate_uid()
    ds = Dataset()
    ds.file_meta = fm
    ds.SOPClassUID = fm.MediaStorageSOPClassUID
    ds.SOPInstanceUID = fm.MediaStorageSOPInstanceUID
    ds.PatientName = 'Repro^Test'
    ds.PatientID = 'R2A'
    ds.Modality = 'CT'
    ds.StudyInstanceUID = study
    ds.SeriesInstanceUID = series
    ds.FrameOfReferenceUID = frame
    ds.SeriesNumber = 5
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = 'R2A padded'
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = 'MONOCHROME2'
    ds.Rows = 64
    ds.Columns = 64
    ds.PixelSpacing = [2.0, 2.0]
    ds.SliceThickness = 2.0
    ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
    ds.ImagePositionPatient = [-63, -63, 2 * i]
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 0
    ds.RescaleIntercept = -1024
    ds.RescaleSlope = 1
    ds.WindowCenter = 40
    ds.WindowWidth = 400
    px = np.full((64, 64), 1064, dtype='<u2')   # 40 HU
    px[0:20, :] = 0                              # -1024 HU: padding
    ds.PixelData = px.tobytes()
    pydicom.dcmwrite(out / f'r2a_pad_{i:02d}.dcm', ds, write_like_original=False)
print(f'wrote 24 review DICOMs -> {out}')

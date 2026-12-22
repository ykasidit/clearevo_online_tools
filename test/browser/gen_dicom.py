#!/usr/bin/env python3
# Generate the synthetic DICOM test data for the browser harness into data/:
# ct1..ct5.dcm - a 5-slice CT series, 256x256 16-bit, non-square PixelSpacing
#                [row=1.0, col=0.5] mm (catches row/col spacing swaps)
# us_clip.dcm  - a single multi-frame 8-bit "ultrasound clip", 128x128 x 8 frames
# vol_*.dcm    - a 3D phantom for the 3D panel (one frame of reference, 2 mm pixels): a water ball of radius 30 mm
#                with a 4 mm bone shell, a bone marker on the patient's LEFT (+x, outside the ball), CT padding
#                (-1024 HU exactly) outside a 60 mm circle; three series: vol_ax (axial, 40 slices, z -40..38),
#                vol_neck (axial, 20 slices below it, z -80..-42) and vol_sag (sagittal, 30 slices, x -29..29)
# Needs: pip install pydicom numpy
import numpy as np
import pydicom
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

out = Path(__file__).parent / 'data'
out.mkdir(exist_ok=True)
study = generate_uid()


def base(modality):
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
    ds.Modality = modality
    ds.StudyInstanceUID = study
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = 'MONOCHROME2'
    ds.PixelRepresentation = 0
    return ds


serA = generate_uid()
y, x = np.mgrid[0:256, 0:256]
for i in range(5):
    ds = base('CT')
    ds.SeriesInstanceUID = serA
    ds.SeriesNumber = 1
    ds.InstanceNumber = i + 1
    ds.SeriesDescription = 'AX BRAIN test'
    ds.Rows = 256
    ds.Columns = 256
    ds.PixelSpacing = [1.0, 0.5]
    ds.BitsAllocated = 16
    ds.BitsStored = 12
    ds.HighBit = 11
    ds.WindowCenter = 2048
    ds.WindowWidth = 4096
    ds.PixelData = (((x * 8 + y * 8) + i * 400) % 4096).astype('<u2').tobytes()
    pydicom.dcmwrite(out / f'ct{i + 1}.dcm', ds, write_like_original=False)

ds = base('US')
ds.SeriesInstanceUID = generate_uid()
ds.SeriesNumber = 2
ds.InstanceNumber = 1
ds.SeriesDescription = 'US clip test'
ds.Rows = 128
ds.Columns = 128
ds.BitsAllocated = 8
ds.BitsStored = 8
ds.HighBit = 7
ds.NumberOfFrames = 8
ds.FrameTime = '100'
frames = []
for k in range(8):
    f = np.zeros((128, 128), np.uint8)
    f[:, k * 16:(k + 1) * 16] = 255
    frames.append(f.tobytes())
ds.PixelData = b''.join(frames)
pydicom.dcmwrite(out / 'us_clip.dcm', ds, write_like_original=False)

frame_uid = generate_uid()


def phantom(px, py, pz):
    r = np.sqrt(px ** 2 + py ** 2 + pz ** 2)
    hu = np.full(px.shape, -1000.0)
    hu[r < 30] = 40
    hu[(r >= 26) & (r < 30)] = 1000
    hu[(np.abs(px - 44) < 6) & (np.abs(py) < 6) & (np.abs(pz) < 6)] = 1500   # marker on the patient's left, outside the ball
    return hu


def vol_series(name, num, desc, iop, positions, rows, cols, grid):
    uid = generate_uid()
    for i, pos in enumerate(positions):
        ds = base('CT')
        ds.SeriesInstanceUID = uid
        ds.FrameOfReferenceUID = frame_uid
        ds.SeriesNumber = num
        ds.InstanceNumber = i + 1
        ds.SeriesDescription = desc
        ds.Rows = rows
        ds.Columns = cols
        ds.PixelSpacing = [2.0, 2.0]
        ds.SliceThickness = 2.0
        ds.ImageOrientationPatient = iop
        ds.ImagePositionPatient = list(pos)
        ds.BitsAllocated = 16
        ds.BitsStored = 16
        ds.HighBit = 15
        ds.PixelRepresentation = 1
        ds.RescaleIntercept = 0
        ds.RescaleSlope = 1
        ds.WindowCenter = 40
        ds.WindowWidth = 400
        px, py, pz = grid(pos)
        hu = phantom(px, py, pz)
        hu[np.sqrt(px ** 2 + py ** 2 + pz ** 2) > 60] = -1024   # padding
        ds.PixelData = hu.astype('<i2').tobytes()
        pydicom.dcmwrite(out / f'{name}_{i:02d}.dcm', ds, write_like_original=False)


c, r = np.meshgrid(np.arange(64), np.arange(64))
ax_grid = lambda pos: (pos[0] + c * 2.0, pos[1] + r * 2.0, np.full(c.shape, pos[2]))
vol_series('vol_ax', 3, 'VOL axial', [1, 0, 0, 0, 1, 0], [(-63, -63, -40 + 2 * i) for i in range(40)], 64, 64, ax_grid)
vol_series('vol_neck', 4, 'VOL neck', [1, 0, 0, 0, 1, 0], [(-63, -63, -80 + 2 * i) for i in range(20)], 64, 64, ax_grid)
# sagittal: columns run posterior (+y), rows run down (-z)
sag_grid = lambda pos: (np.full(c.shape, pos[0]), pos[1] + c * 2.0, pos[2] - r * 2.0)
vol_series('vol_sag', 5, 'VOL sagittal', [0, 1, 0, 0, 0, -1], [(-29 + 2 * i, -63, 63) for i in range(30)], 64, 64, sag_grid)
print(f'wrote 96 test DICOMs -> {out}')

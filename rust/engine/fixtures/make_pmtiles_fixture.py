"""Writes fixtures/region.pmtiles for src/pmtiles_tests.rs with the reference writer (pip pmtiles).

  python3 fixtures/make_pmtiles_fixture.py
Tiles z0-8 over the whole world, each tile's bytes = "z/x/y|" + padding (a wrong lookup shows),
z8 x 0-63 y 0-63 = one shared payload "same" (deduplicated: run lengths), z5 x 3 y 3 and every
7th z8 tile left out (holes). Written in random order (explicit offsets) and big enough that the
directory needs leaf directories.
"""
import os
import random

from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

OUT = os.path.join(os.path.dirname(__file__), "region.pmtiles")
rng = random.Random(7)
tiles = {}
for z in range(9):
    for x in range(2**z):
        for y in range(2**z):
            if (z, x, y) == (5, 3, 3):
                continue
            if z == 8 and x < 64 and y < 64:
                body = b"same"
            elif z == 8 and (x * 256 + y) % 7 == 3:
                continue
            else:
                body = f"{z}/{x}/{y}|".encode() + b"." * rng.randrange(0, 12)
            tiles[zxy_to_tileid(z, x, y)] = body
with open(OUT, "wb") as f:
    w = Writer(f)
    order = sorted(tiles)
    rng.shuffle(order)
    for tid in order:
        w.write_tile(tid, tiles[tid])
    w.finalize(
        {"tile_type": TileType.PNG, "tile_compression": Compression.NONE, "min_zoom": 0,
         "max_zoom": 8, "min_lon_e7": -1800000000, "min_lat_e7": -850000000,
         "max_lon_e7": 1800000000, "max_lat_e7": 850000000, "center_zoom": 0,
         "center_lon_e7": 0, "center_lat_e7": 0},
        {"name": "phase 7 fixture"},
    )
print(OUT, os.path.getsize(OUT), len(tiles))

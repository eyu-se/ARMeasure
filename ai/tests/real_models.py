"""Downloads a real model and runs it on an invented room, to show that our code and the model fit together."""
import sys
import tempfile
import time

import numpy as np

import make
from roommap import methods, points, recording

name = sys.argv[1]
seen = {}
original = points.from_depth


def look(views, **kw):
    seen['views'] = views
    return original(views, **kw)


points.from_depth = look
with tempfile.TemporaryDirectory() as d:
    make.make(d, [[0, 0], [5.2, 0], [5.2, 4], [0, 4]], seconds=8, depth=False)
    rec, start = recording.load(d), time.time()
    try:
        r = methods.ALL[name](rec, count=8)
        found = f"{len(r['walls'])} walls"
    except ValueError as e:
        found = f'no room ({e})'
depths = np.concatenate([v.depth.reshape(-1) for v in seen['views']])
depths = depths[depths > 0]
assert len(seen['views']) >= 6 and len(depths) > 100_000 and np.isfinite(depths).all(), 'The model gave no usable distances.'
print(f"::notice title={methods.NAMES[name]}::It ran on {len(seen['views'])} pictures in {time.time() - start:.0f} s without a GPU. Middle distance {np.median(depths):.2f} m. From plain-colour pictures it found {found}.")

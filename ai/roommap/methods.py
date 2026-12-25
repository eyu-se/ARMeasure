"""The ways of finding a room in a recording. Each returns corners, how sure each wall is, and heights."""
import numpy as np

from . import fit, points
from .recording import FLIP, Recording

NAMES = {
    'depth': "Phone depth only, no AI",
    'da3': 'Depth Anything 3 Base',
    'mapanything': 'MapAnything (Apache version)',
    'gemini': 'Gemini marks the floor line',
}
# Fixed versions, so that results stay comparable. Both models are Apache 2.0, code and weights.
DA3 = 'depth-anything/DA3-BASE'
MAPANYTHING = 'facebook/map-anything-apache'


def _from_depth(rec, views, **kw):
    p, n, f = points.from_depth(views, **kw)
    floor, height = points.heights(p, n, rec.floor)
    if floor is None:
        raise ValueError('The floor was not found.')
    corners, sure = fit.room(p, n, f, floor, height, rec.path)
    return {'corners': corners, 'walls': sure, 'height': height, 'pictures': len(views)}


def depth(rec: Recording, **_):
    views = list(rec.depth_views())
    if len(views) < 10:
        raise ValueError('This recording has no depth. The phone may not support it.')
    return _from_depth(rec, views)


def _rank(c):
    """Confidence as the share of pixels that are less sure, because each model uses its own scale."""
    flat = c.reshape(-1)
    return (np.argsort(np.argsort(flat, kind='stable'), kind='stable') / max(1, len(flat) - 1)).reshape(c.shape).astype(np.float32)


_models = {}


def _device():
    import torch
    return 'cuda' if torch.cuda.is_available() else 'cpu'


def da3(rec: Recording, count=40, **_):
    import torch
    if not hasattr(torch.jit, 'script'):  # newer PyTorch dropped it; the model only uses it for speed
        torch.jit.script = lambda f, *a, **k: f
    from depth_anything_3.api import DepthAnything3
    views = rec.image_views(count)
    if 'da3' not in _models:
        _models['da3'] = DepthAnything3.from_pretrained(DA3).to(_device()).eval()
    room_to_camera = np.stack([np.linalg.inv(v.pose) for v in views]).astype(np.float32)
    out = _models['da3'].inference([v.image for v in views], extrinsics=room_to_camera, intrinsics=np.stack([v.k for v in views]).astype(np.float32))
    for v, d, k, c in zip(views, out.depth, out.intrinsics, out.conf if out.conf is not None else [None] * len(views)):
        v.depth, v.k, v.confidence, v.image = np.asarray(d), np.asarray(k, float), None if c is None else _rank(np.asarray(c)), None
    return _from_depth(rec, views, step=3)


def mapanything(rec: Recording, count=40, **_):
    import torch
    from mapanything.models import MapAnything
    from mapanything.utils.image import preprocess_inputs
    views = rec.image_views(count)
    if 'mapanything' not in _models:
        _models['mapanything'] = MapAnything.from_pretrained(MAPANYTHING).to(_device()).eval()
    inputs = preprocess_inputs([{
        'img': torch.from_numpy(v.image), 'intrinsics': torch.from_numpy(v.k.astype(np.float32)),
        'camera_poses': torch.from_numpy(v.pose.astype(np.float32)), 'is_metric_scale': torch.tensor([True]),
    } for v in views])
    fast = torch.cuda.is_available() and torch.cuda.is_bf16_supported(including_emulation=False)
    out = _models['mapanything'].infer(inputs, memory_efficient_inference=True, minibatch_size=1, use_amp=torch.cuda.is_available(), amp_dtype='bf16' if fast else 'fp16', apply_mask=True, mask_edges=True)
    for v, o in zip(views, out):
        v.depth, v.k = o['depth_z'][0, ..., 0].float().cpu().numpy(), o['intrinsics'][0].float().cpu().numpy().astype(float)
        if 'mask' in o:
            v.depth = v.depth * (o['mask'][0].cpu().numpy().reshape(v.depth.shape) > 0)
        v.confidence, v.image = _rank(o['conf'][0].float().cpu().numpy().reshape(v.depth.shape)), None
    return _from_depth(rec, views, step=3)


def on_floor(view, floor, xy):
    """Where lines of sight through picture points meet the floor. None for those that don't."""
    ray = np.stack([(xy[:, 0] - view.k[0, 2]) / view.k[0, 0], (xy[:, 1] - view.k[1, 2]) / view.k[1, 1], np.ones(len(xy))], 1) @ view.pose[:3, :3].T
    eye, drop = view.pose[:3, 3], view.pose[1, 3] - floor
    with np.errstate(divide='ignore'):
        t = np.where(ray[:, 1] < -0.05, drop / -ray[:, 1], np.nan)
    p = eye + ray * t[:, None]
    p[np.linalg.norm(p - eye, axis=1) > 7] = np.nan
    return p


def from_lines(rec, views, lines):
    """A room from lines drawn in pictures where walls meet the floor. No wall is seen, only its foot."""
    if rec.floor is None:
        raise ValueError('The floor level is missing from the recording.')
    p, n, f = [], [], []
    for i, (v, drawn) in enumerate(zip(views, lines)):
        for line in drawn:
            for a, b in zip(line[:-1], line[1:]):
                xy = np.linspace(a, b, max(2, int(np.linalg.norm(np.subtract(b, a)) / 6)))
                q = on_floor(v, rec.floor, xy)
                q = q[~np.isnan(q[:, 0])]
                if len(q) < 2 or np.linalg.norm(q[-1] - q[0]) < 0.15:
                    continue
                u = (q[-1] - q[0]) / np.linalg.norm(q[-1] - q[0])
                m = np.array([-u[2], 0, u[0]])
                m *= np.sign(m @ (v.pose[:3, 3] - q[0])) or 1
                p.append(q), n.append(np.tile(m, (len(q), 1))), f.append(np.full(len(q), i))
    if not p:
        raise ValueError('No floor lines were found.')
    corners, sure = fit.room(np.concatenate(p), np.concatenate(n), np.concatenate(f), None, None, rec.path)
    return {'corners': corners, 'walls': sure, 'height': None, 'pictures': len(views)}


def gemini(rec: Recording, key=None, model=None, count=32, **_):
    from .gemini import floor_lines
    views = rec.image_views(count, width=1024)
    return from_lines(rec, views, floor_lines(views, key, model))


ALL = {'depth': depth, 'da3': da3, 'mapanything': mapanything, 'gemini': gemini}

"""Points on floors, walls and ceilings, from depth pictures."""
import cv2
import numpy as np


def from_depth(views, nearest=0.3, farthest=6.0, least_confidence=0.3, step=2):
    """Points in room axes, the way the surface faces at each one, and which picture it came from."""
    points, normals, frame = [], [], []
    for n, v in enumerate(views):
        d = cv2.medianBlur(v.depth.astype(np.float32), 5)
        h, w = d.shape
        x, y = np.meshgrid(np.arange(w), np.arange(h))
        p = np.stack([(x - v.k[0, 2]) / v.k[0, 0] * d, (y - v.k[1, 2]) / v.k[1, 1] * d, d], -1)
        r = max(2, w // 80)
        a, b = np.zeros_like(p), np.zeros_like(p)
        a[:, r:-r], b[r:-r] = p[:, 2 * r:] - p[:, :-2 * r], p[2 * r:] - p[:-2 * r]
        c = np.cross(a, b)
        size = np.linalg.norm(c, axis=-1)
        good = (d > nearest) & (d < farthest) & (size > 0)
        # Leave out the edges of objects, where near and far are blended together.
        spread = cv2.dilate(d, np.ones((2 * r + 1,) * 2)) - cv2.erode(d, np.ones((2 * r + 1,) * 2))
        good &= spread < 0.12 * d + 0.05
        good[:r], good[-r:], good[:, :r], good[:, -r:] = False, False, False, False
        if v.confidence is not None:
            good &= cv2.resize(v.confidence, (w, h)) >= least_confidence
        pick = np.zeros_like(good)
        pick[::step, ::step] = True
        good &= pick
        q, u = p[good], c[good] / size[good][:, None]
        u[np.einsum('ij,ij->i', u, q) > 0] *= -1  # facing the camera
        points.append(q @ v.pose[:3, :3].T + v.pose[:3, 3])
        normals.append(u @ v.pose[:3, :3].T)
        frame.append(np.full(len(q), n))
    if not points:
        return np.zeros((0, 3)), np.zeros((0, 3)), np.zeros(0, int)
    return np.concatenate(points), np.concatenate(normals), np.concatenate(frame)


def level(y, near=None, reach=0.15, width=0.02):
    """The height where most of the points are, near a first guess if there is one."""
    if near is not None:
        y = y[np.abs(y - near) < reach]
    if len(y) < 50:
        return None
    n, edges = np.histogram(y, np.arange(y.min() - width, y.max() + 2 * width, width))
    n = np.convolve(n, [1, 2, 1], 'same')
    c = edges[n.argmax()] + width / 2
    return float(np.median(y[np.abs(y - c) < 2 * width]))


def heights(points, normals, phone_floor):
    """Floor level and ceiling height. Either can be None."""
    up, down = points[normals[:, 1] > 0.9, 1], points[normals[:, 1] < -0.9, 1]
    floor = level(up, phone_floor)
    if floor is None:
        floor = phone_floor if phone_floor is not None else level(np.sort(up)[: max(50, len(up) // 3)])
    if floor is None:
        return None, None
    ceiling = level(down[down > floor + 1.8])
    return floor, None if ceiling is None else ceiling - floor

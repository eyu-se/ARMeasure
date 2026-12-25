"""Makes a recording of an invented room, in the same format as the phone app, with realistic errors."""
import json
import os

import cv2
import numpy as np

W, H, F = 1920, 1080, 1450.0  # like a phone camera
DW, DH = 160, 90


def quaternion(m):
    w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    x = np.copysign(np.sqrt(max(0, 1 + m[0, 0] - m[1, 1] - m[2, 2])) / 2, m[2, 1] - m[1, 2])
    y = np.copysign(np.sqrt(max(0, 1 - m[0, 0] + m[1, 1] - m[2, 2])) / 2, m[0, 2] - m[2, 0])
    z = np.copysign(np.sqrt(max(0, 1 - m[0, 0] - m[1, 1] + m[2, 2])) / 2, m[1, 0] - m[0, 1])
    return [x, y, z, w]


def look(heading, pitch):
    """Camera axes for a phone held upright: the sensor is on its side, so its x axis points down."""
    f = np.array([np.cos(heading) * np.cos(pitch), np.sin(pitch), np.sin(heading) * np.cos(pitch)])
    right = np.cross(f, [0, 1, 0]); right /= np.linalg.norm(right)
    up = np.cross(right, f)
    return np.stack([-up, right, -f], 1)


def scene(corners, height, boxes=()):
    """Upright rectangles: a, b, bottom, top, facing. Then level ones: polygon, height."""
    c = np.array(corners, float)
    walls = [(c[i], c[(i + 1) % len(c)], 0.0, height) for i in range(len(c))]
    for x0, z0, x1, z1, top in boxes:
        b = np.array([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], float)
        walls += [(b[i], b[(i + 1) % 4], 0.0, top) for i in range(4)]
    return walls


def cast(walls, height, eye, rays):
    """Distance along each ray, and what it met: a wall number, -1 floor, -2 ceiling."""
    best = np.full(len(rays), np.inf); what = np.full(len(rays), -9)
    with np.errstate(divide='ignore', invalid='ignore'):
        for y, name in ((0.0, -1), (height, -2)):
            t = (y - eye[1]) / rays[:, 1]
            t = np.where(t > 0, t, np.inf)
            hit = t < best; best[hit], what[hit] = t[hit], name
        for i, (a, b, lo, hi) in enumerate(walls):
            d = b - a; l = np.linalg.norm(d); u = d / l; n = np.array([-u[1], u[0]])
            t = (a - eye[[0, 2]]) @ n / (rays[:, [0, 2]] @ n)
            p = eye + rays * np.where(np.isfinite(t), t, 0)[:, None]
            s = (p[:, [0, 2]] - a) @ u
            hit = (t > 0) & (t < best) & (s >= 0) & (s <= l) & (p[:, 1] >= lo) & (p[:, 1] <= hi)
            best[hit], what[hit] = t[hit], i
    return best, what


def make(folder, corners, height=2.7, boxes=(), seconds=20, noise=0.015, bias=0.0, drift=0.01, scale=1.0, video=True, depth=True, seed=0, tape=None, turn=0.4):
    rng = np.random.default_rng(seed)
    os.makedirs(os.path.join(folder, 'depth'), exist_ok=True)
    walls, c = scene(corners, height, boxes), np.array(corners, float)
    mid = c.mean(0) if len(c) == 4 else np.array([np.median(c[:, 0]) * 0.6, np.median(c[:, 1]) * 0.6])
    n = seconds * 30
    turned = np.array([[np.cos(turn), -np.sin(turn)], [np.sin(turn), np.cos(turn)]])
    spin = np.eye(3); spin[np.ix_([0, 2], [0, 2])] = turned
    away = np.cumsum(rng.normal(0, drift / np.sqrt(n), (n, 3)), 0)
    lines = [{'type': 'header', 'intrinsics': {'fx': F, 'fy': F, 'cx': W / 2, 'cy': H / 2, 'width': W, 'height': H}, 'depth': depth}]
    out = cv2.VideoWriter(os.path.join(folder, 'video.mp4'), cv2.VideoWriter_fourcc(*'mp4v'), 30, (W, H)) if video else None
    x, y = np.meshgrid(np.arange(DW), np.arange(DH))
    k = F * DW / W
    fine = np.meshgrid(np.arange(0, W, 6), np.arange(0, H, 6))
    colours = rng.integers(90, 230, (len(walls), 3))
    clock = 5_000_000_000
    for i in range(n):
        a = 2 * np.pi * i / n * 1.15
        eye = np.array([mid[0] + 0.5 * np.cos(a), 1.45, mid[1] + 0.4 * np.sin(a)])
        r = look(a, np.radians(-18 + 8 * np.sin(5 * a)))
        t = clock + int(i * 1e9 / 30)
        place = spin @ eye * scale + away[i] + [0, -1.45 * scale, 0]
        lines.append({'type': 'pose', 't': t, 'orientation': [round(float(q), 6) for q in quaternion(spin @ r)], 'position': [round(float(q), 6) for q in place], 'tracking': 'normal'})
        if depth and i % 3 == 0:
            rays = np.stack([(x - DW / 2) / k, -(y - DH / 2) / k, -np.ones_like(x, float)], -1).reshape(-1, 3) @ r.T
            d, _ = cast(walls, height, eye, rays)
            d = d.reshape(DH, DW) * scale
            d = d * (1 + bias) + rng.normal(0, noise, d.shape) * d + cv2.GaussianBlur(rng.normal(0, 1, d.shape), (0, 0), 6) * noise * 4 * d
            name = f'depth/{len(lines):06d}'
            cv2.imwrite(os.path.join(folder, name + '.png'), np.clip(np.where(d < 8, d, 0) * 1000, 0, 65535).astype(np.uint16))
            cv2.imwrite(os.path.join(folder, name + '_c.png'), np.full((DH, DW), 220, np.uint8))
            lines.append({'type': 'depth', 't': t, 'file': name + '.png', 'confidence': name + '_c.png', 'width': DW, 'height': DH, 'scale': 1000, 'fx': k, 'fy': k, 'cx': DW / 2, 'cy': DH / 2, 'source': 'arcore'})
        if video:
            rays = np.stack([(fine[0] - W / 2) / F, -(fine[1] - H / 2) / F, -np.ones_like(fine[0], float)], -1).reshape(-1, 3) @ r.T
            _, what = cast(walls, height, eye, rays)
            pic = np.where((what >= 0)[:, None], colours[np.clip(what, 0, None)], np.where((what == -1)[:, None], [60, 80, 120], [245, 245, 245]))
            frame = cv2.resize(pic.reshape(*fine[0].shape, 3).astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST)
            out.write(frame)
    if video:
        out.release()
    lengths = [float(np.linalg.norm(c[(i + 1) % len(c)] - c[i])) for i in range(len(c))]
    lines.append({'type': 'truth', 'tape': {'walls': tape or [round(l, 3) for l in lengths], 'height': height, 'notes': ''},
                  'take': {'floorY': -1.45 * scale + float(rng.normal(0, 0.004))}, 'room': {'name': 'Invented', 'corners': (c * 1.01).tolist(), 'bulges': [0] * len(c), 'height': height, 'check': None}})
    with open(os.path.join(folder, 'session.jsonl'), 'w') as f:
        f.write('\n'.join(json.dumps(l) for l in lines) + '\n')
    return np.array(lengths)

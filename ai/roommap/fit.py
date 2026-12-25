"""Finds the walls among points and joins them into a room. Plan points are [x, z], in metres."""
from dataclasses import dataclass

import numpy as np

CELL = 0.05


@dataclass
class Wall:
    n: np.ndarray  # points into the room
    c: float  # n . p = c on the wall
    lo: float = 0.0  # where it was seen, along the wall
    hi: float = 0.0
    size: float = 0.0
    points: np.ndarray | None = None
    frames: np.ndarray | None = None
    joined: bool = False  # part of it was hidden by something in front

    @property
    def u(self):
        return np.array([-self.n[1], self.n[0]])

    def at(self, s):
        return self.n * self.c + self.u * s


def cross(a: Wall, b: Wall):
    m = np.array([a.n, b.n])
    return None if abs(np.linalg.det(m)) < 0.2 else np.linalg.solve(m, [a.c, b.c])


def fit_line(p, toward, weight=None):
    """The best line through points, with little influence from points far off it."""
    w0 = np.ones(len(p)) if weight is None else weight
    w = w0
    for _ in range(8):
        mid = (p * w[:, None]).sum(0) / w.sum()
        _, v = np.linalg.eigh(((p - mid) * w[:, None]).T @ (p - mid))
        n = v[:, 0] if v[:, 0] @ toward > 0 else -v[:, 0]
        off = np.abs((p - mid) @ n)
        w = w0 / np.maximum(1, off / 0.015) ** 2
    return n, float(n @ mid)


def runs(s, gap):
    """Splits positions along a line where nothing was seen for longer than `gap`."""
    s = np.sort(s)
    cut = np.flatnonzero(np.diff(s) > gap)
    return [(s[a], s[b]) for a, b in zip([0, *(cut + 1)], [*cut, len(s) - 1])]


def find(p, n, up, frames, least, rng, tilt=14.0):
    """Lines supported by many points that face the same way. `up` is the height of each point, or None."""
    left = np.arange(len(p))
    out, near = [], np.cos(np.radians(tilt))
    for _ in range(24):
        if len(left) < 40:
            break
        q, m = p[left], n[left]
        sample = rng.choice(len(left), min(4000, len(left)), replace=False)
        best = (0, None)
        for i in rng.choice(sample, min(250, len(sample)), replace=False):
            hit = sample[(np.abs((q[sample] - q[i]) @ m[i]) < 0.035) & (m[sample] @ m[i] > near)]
            if len(hit) < 8:
                continue
            s = q[hit] @ np.array([-m[i][1], m[i][0]])
            # Large and evenly covered counts, not many points in one place.
            score = len(np.unique(np.floor(s / 0.1))) if up is None else len(np.unique(np.stack([np.floor(s / 0.1), np.floor(up[left][hit] / 0.2)]), axis=1).T)
            if score > best[0]:
                best = (score, i)
        if best[1] is None:
            break
        i = best[1]
        hit = (np.abs((q - q[i]) @ m[i]) < 0.05) & (m @ m[i] > near)
        d, c = fit_line(q[hit], m[i])
        hit = (np.abs(q @ d - c) < 0.06) & (m @ d > near)
        if hit.sum() < 20:
            left = np.delete(left, i)
            continue
        w = Wall(d, c)
        s = q[hit] @ w.u
        for lo, hi in runs(s, 1.2):
            part = (s >= lo) & (s <= hi)
            a, b = np.quantile(s[part], [0.01, 0.99])
            if up is None:
                size = len(np.unique(np.floor(s[part] / 0.1))) * 0.1
            else:
                size = np.unique(np.stack([np.floor(s[part] / 0.1), np.floor(up[left][hit][part] / 0.2)]), axis=1).shape[1] * 0.02
            if size >= least and b - a > 0.25:
                out.append(Wall(d, c, a, b, size, q[hit][part], frames[left][hit][part]))
        left = left[~hit]
    return out


def hull(w: Wall, eye):
    """The directions in which a wall is seen from a point, as start and width in radians."""
    a, b = (np.arctan2(*(w.at(s) - eye)[::-1]) for s in (w.lo, w.hi))
    d = (b - a + np.pi) % (2 * np.pi) - np.pi
    return (a, d) if d >= 0 else (b, -d)


def overlap(a, b):
    """Shared directions of two hulls."""
    d = (b[0] - a[0] + np.pi) % (2 * np.pi) - np.pi
    return max(0.0, min(a[1], d + b[1]) - max(0.0, d))


def join(walls, deepest=0.9):
    """Joins two parts of one wall when what separates them stands just in front, such as a wardrobe."""
    walls, again = list(walls), True
    while again:
        again = False
        for a in walls:
            for b in walls:
                if a is b or a.n @ b.n < 0.995 or abs(a.c - b.c) > 0.06 or b.lo <= a.hi:
                    continue
                lo, hi = a.hi, b.lo
                front = [w for w in walls if w.n @ a.n > 0.95 and 0.06 < w.c - a.c < deepest]
                if any(min(hi, w.hi) - max(lo, w.lo) > 0.6 * (hi - lo) for w in front):
                    a.points, a.frames = np.concatenate([a.points, b.points]), np.concatenate([a.frames, b.frames])
                    a.hi, a.size, a.joined, again = b.hi, a.size + b.size, True, True
                    walls = [w for w in walls if w is not b]
                    break
            if again:
                break
    return walls


def thin(walls, eye):
    """Drops furniture in front of a wall, and things seen through a door or window in one."""
    walls = [w for w in walls if w.n @ eye - w.c > 0.05]
    keep = []
    for w in sorted(walls, key=lambda w: -hull(w, eye)[1]):
        h = hull(w, eye)
        if all(overlap(h, hull(k, eye)) < 0.6 * h[1] for k in keep):
            keep.append(w)
    return keep


def around(walls, eye, steps=1440):
    """The walls in the order they are met when turning on the spot."""
    hulls, seen = [hull(w, eye) for w in walls], []
    for a in np.linspace(-np.pi, np.pi, steps, endpoint=False):
        ray, best = np.array([np.cos(a), np.sin(a)]), None
        for i, w in enumerate(walls):
            if (a - hulls[i][0]) % (2 * np.pi) <= hulls[i][1]:
                r = (w.c - w.n @ eye) / (w.n @ ray)
                if r > 0 and (best is None or r < best[0]):
                    best = (r, i)
        if best and (not seen or seen[-1] != best[1]):
            seen.append(best[1])
    while len(seen) > 1 and seen[0] == seen[-1]:
        seen.pop()
    return seen


def refine(w: Wall):
    """Fits the wall again so that every picture counts equally, however many points it gave."""
    ids, back, count = np.unique(w.frames, return_inverse=True, return_counts=True)
    w.n, w.c = fit_line(w.points, w.n, 1 / count[back])
    off = w.points @ w.n - w.c
    per = np.array([np.median(off[back == i]) for i in range(len(ids)) if count[i] >= 5] or [0.0])
    return len(ids), float(np.std(per))


def room(points, normals, frames, floor, ceiling, path, seed=0):
    """
    Joins the walls into one closed room. `points` are 3D. Pass floor=None for points that all lie on the floor.
    Returns corners in order, and for every wall how sure it is: good, check or guess.
    """
    rng = np.random.default_rng(seed)
    if floor is None:
        plan, facing, up, ids, least = points[:, [0, 2]], normals[:, [0, 2]], None, frames, 0.3
    else:
        h = points[:, 1] - floor
        side = (np.abs(normals[:, 1]) < 0.2) & (h > 0.12) & (h < (ceiling or 2.7) - 0.08)
        plan, facing, up, ids, least = points[side][:, [0, 2]], normals[side][:, [0, 2]], h[side], frames[side], 0.35
    if len(plan) < 100:
        raise ValueError('Too few wall points were found.')
    facing = facing / np.linalg.norm(facing, axis=1, keepdims=True)
    eye = np.median(path[:, [0, 2]], axis=0)
    walls = thin(join(find(plan, facing, up, ids, least, rng)), eye)
    order = [walls[i] for i in around(walls, eye)]
    if len({id(w) for w in order}) != len(order):  # a wall met twice: keep where it is largest
        order = [w for i, w in enumerate(order) if not any(w is x for x in order[:i])]
    if len(order) < 3:
        raise ValueError(f'Only {len(order)} walls were found.')
    seen = {id(w): refine(w) for w in order}
    chain = []
    for i, w in enumerate(order):
        nxt = order[(i + 1) % len(order)]
        chain.append((w, *seen[id(w)]))
        if cross(w, nxt) is None and w.n @ nxt.n > 0:
            # Two walls facing the same way. Between them there must be a short wall nobody saw well.
            a, b = min(((w.at(s), nxt.at(t)) for s in (w.lo, w.hi) for t in (nxt.lo, nxt.hi)), key=lambda e: np.linalg.norm(e[0] - e[1]))
            if abs(w.c - nxt.c) < 0.08:
                chain.pop()
                nxt.lo, nxt.hi = min(w.lo, nxt.lo), max(w.hi, nxt.hi)
                continue
            mid = (a + b) / 2
            side = w.u if (eye - mid) @ w.u > 0 else -w.u
            chain.append((Wall(side, float(side @ mid)), 0, 0.0))
    corners = []
    for i in range(len(chain)):
        c = cross(chain[i - 1][0], chain[i][0])
        if c is None:
            raise ValueError('The walls found do not meet. Part of the room is probably missing.')
        corners.append(c)
    corners = np.array(corners)
    check(corners)
    sure = []
    for i, (w, pictures, wobble) in enumerate(chain):
        a, b = corners[i], corners[(i + 1) % len(corners)]
        l = np.linalg.norm(b - a)
        if w.points is None:
            sure.append({'sure': 'guess', 'seen': 0.0, 'pictures': 0, 'wobble': 0.0})
            continue
        s = (w.points - a) @ ((b - a) / l)
        part = len(np.unique(np.floor(s[(s > 0) & (s < l)] / 0.1))) / max(1, np.ceil(l / 0.1))
        level = 'good' if part > 0.5 and pictures >= 5 and wobble < 0.03 and not w.joined else 'check' if part > 0.15 else 'guess'
        sure.append({'sure': level, 'seen': round(min(1.0, part), 2), 'pictures': int(pictures), 'wobble': round(wobble, 3)})
    return corners, sure


def area(c):
    x, y = c.T
    return 0.5 * float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))


def check(c):
    """Refuses a shape that can't be a room."""
    n = len(c)
    if abs(area(c)) < 1:
        raise ValueError('The walls found do not enclose a room.')
    side = lambda a, b, p: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    for i in range(n):
        for j in range(i + 2, n - (i == 0)):
            a, b, p, q = c[i], c[(i + 1) % n], c[j], c[(j + 1) % n]
            if side(a, b, p) * side(a, b, q) < 0 and side(p, q, a) * side(p, q, b) < 0:
                raise ValueError('The walls found cross each other.')

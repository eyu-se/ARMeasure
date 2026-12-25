"""Reads a recording made by the phone app: session.jsonl, video.mp4 and depth pictures in one zip file."""
import io
import json
import os
import tempfile
import zipfile
from dataclasses import dataclass, field

import cv2
import numpy as np

# The phone's camera has x right, y up and z backwards. Pictures have x right, y down and z forwards.
FLIP = np.diag([1.0, -1.0, -1.0])
MAX_UNPACKED = 4_000_000_000


def rotation(q):
    """A rotation matrix from a quaternion [x, y, z, w]."""
    x, y, z, w = np.asarray(q, float) / np.linalg.norm(q)
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


@dataclass
class View:
    """One picture or depth picture and where the camera was. `pose` turns picture axes into room axes, in metres."""
    t: int
    pose: np.ndarray
    k: np.ndarray
    image: np.ndarray | None = None  # RGB
    depth: np.ndarray | None = None  # metres, 0 where unknown
    confidence: np.ndarray | None = None  # 0 to 1

    def upright(self):
        """The same view with its picture the right way up. The phone's camera sits sideways, and AI models expect upright pictures."""
        down = self.pose[:3, :3].T @ [0, -1, 0]
        v = View(self.t, self.pose.copy(), self.k.copy(), self.image)
        for _ in range(int(np.round(np.degrees(np.arctan2(down[0], down[1])) / 90)) % 4):
            h = v.image.shape[0]
            v.image = np.rot90(v.image, -1)
            v.k = np.array([[v.k[1, 1], 0, h - 1 - v.k[1, 2]], [0, v.k[0, 0], v.k[0, 2]], [0, 0, 1]])
            v.pose[:3, :3] = v.pose[:3, :3] @ [[0, 1, 0], [-1, 0, 0], [0, 0, 1]]
        v.image = np.ascontiguousarray(v.image)
        return v


@dataclass
class Recording:
    header: dict
    times: np.ndarray
    poses: np.ndarray
    ok: np.ndarray
    depth_lines: list
    truth: dict | None
    folder: str
    _tmp: tempfile.TemporaryDirectory | None = field(default=None, repr=False)

    @property
    def floor(self):
        """The floor level found on the phone, if it was recorded."""
        y = ((self.truth or {}).get('take') or {}).get('floorY')
        return None if y is None else float(y)

    @property
    def path(self):
        """Where the camera was, in room axes."""
        return self.poses[self.ok, :3, 3]

    def pose_at(self, t):
        i = int(np.argmin(np.abs(self.times - t)))
        # Tracking runs at 30 pictures a second. Farther than that means it was interrupted.
        return self.poses[i] if self.ok[i] and abs(int(self.times[i]) - t) < 60_000_000 else None

    def depth_views(self, most=150):
        step = max(1, len(self.depth_lines) // most)
        for line in self.depth_lines[::step]:
            pose = self.pose_at(line['t'])
            raw = cv2.imread(os.path.join(self.folder, line['file']), cv2.IMREAD_UNCHANGED)
            if pose is None or raw is None:
                continue
            conf = cv2.imread(os.path.join(self.folder, line['confidence']), cv2.IMREAD_UNCHANGED)
            k = np.array([[line['fx'], 0, line['cx']], [0, line['fy'], line['cy']], [0, 0, 1]], float)
            yield View(line['t'], pose, k, depth=raw.astype(np.float32) / line['scale'],
                       confidence=None if conf is None else conf.astype(np.float32) / 255)

    def image_views(self, count=40, width=1024):
        """Sharp, upright pictures, spread evenly over the way the camera moved and turned."""
        path = os.path.join(self.folder, 'video.mp4')
        cap = cv2.VideoCapture(path)
        # The positions belong to the picture as the sensor sees it, so it must not be turned upright.
        cap.set(cv2.CAP_PROP_ORIENTATION_AUTO, 0)
        stamps, sharp = [], []
        while cap.grab():
            stamps.append(cap.get(cv2.CAP_PROP_POS_MSEC))
            done, frame = cap.retrieve()
            small = cv2.cvtColor(cv2.resize(frame, (320, 240)), cv2.COLOR_BGR2GRAY) if done else None
            sharp.append(cv2.Laplacian(small, cv2.CV_64F).var() if done else 0)
        cap.release()
        if not stamps:
            raise ValueError('The video could not be read.')
        # Video times start at the first picture, positions use the phone's clock.
        clock = (np.array(stamps) - stamps[0]) * 1e6 + self.times[0]
        poses = [self.pose_at(int(t)) for t in clock]
        moved, last, total = [], None, 0.0
        for p in poses:
            if p is not None and last is not None:
                turn = np.arccos(np.clip((np.trace(last[:3, :3].T @ p[:3, :3]) - 1) / 2, -1, 1))
                total += np.linalg.norm(p[:3, 3] - last[:3, 3]) + turn
            last = p if p is not None else last
            moved.append(total)
        moved, chosen = np.array(moved), []
        for lo in np.linspace(0, total, count + 1)[:-1]:
            part = [i for i in np.flatnonzero((moved >= lo) & (moved < lo + total / count + 1e-9)) if poses[i] is not None]
            if part:
                chosen.append(max(part, key=lambda i: sharp[i]))
        chosen = sorted(set(chosen))
        h, scale = self.header['intrinsics'], None
        cap = cv2.VideoCapture(path)
        cap.set(cv2.CAP_PROP_ORIENTATION_AUTO, 0)
        views, n = [], -1
        wanted = set(chosen)
        while cap.grab():
            n += 1
            if n not in wanted:
                continue
            done, frame = cap.retrieve()
            if not done:
                continue
            if (frame.shape[1], frame.shape[0]) != (h['width'], h['height']):
                raise ValueError('The video size does not match the camera details.')
            scale = min(1.0, width / frame.shape[1])
            small = cv2.resize(frame, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else frame
            k = np.array([[h['fx'] * scale, 0, h['cx'] * scale], [0, h['fy'] * scale, h['cy'] * scale], [0, 0, 1]])
            views.append(View(int(clock[n]), poses[n], k, image=cv2.cvtColor(small, cv2.COLOR_BGR2RGB)).upright())
        cap.release()
        return views


def load(source) -> Recording:
    """Opens a recording from a zip file (a path or bytes) or an unpacked folder."""
    tmp = None
    if isinstance(source, (bytes, bytearray)) or os.path.isfile(source):
        tmp = tempfile.TemporaryDirectory(prefix='room-')
        with zipfile.ZipFile(io.BytesIO(source) if isinstance(source, (bytes, bytearray)) else source) as z:
            if sum(i.file_size for i in z.infolist()) > MAX_UNPACKED:
                raise ValueError('The recording is too large.')
            z.extractall(tmp.name)  # zipfile drops ".." and absolute paths
        source = tmp.name
    log = os.path.join(source, 'session.jsonl')
    if not os.path.isfile(log):
        raise ValueError('This is not a room recording: session.jsonl is missing.')
    header, poses, depth, truth = None, [], [], None
    with open(log, encoding='utf8') as f:
        for text in f:
            line = json.loads(text) if text.strip() else {}
            kind = line.get('type')
            if kind == 'header':
                header = line
            elif kind == 'pose':
                poses.append(line)
            elif kind == 'depth':
                depth.append(line)
            elif kind == 'truth':
                truth = line
    if not header or len(poses) < 30:
        raise ValueError('The recording is too short.')
    m = np.tile(np.eye(4), (len(poses), 1, 1))
    for i, p in enumerate(poses):
        m[i, :3, :3] = rotation(p['orientation']) @ FLIP
        m[i, :3, 3] = p['position']
    lost = ('limited', 'none', 'not_available', 'unavailable', 'paused', 'stopped')
    ok = np.array([str(p.get('tracking', '')).lower() not in lost for p in poses])
    if ok.sum() < 30:
        raise ValueError('The phone lost track of its position during the recording.')
    return Recording(header, np.array([p['t'] for p in poses], np.int64), m, ok, depth, truth, source, tmp)

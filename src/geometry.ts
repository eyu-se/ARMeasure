// All lengths are metres. Plan points are [x, z] on the floor; AR points are [x, y, z] with y up.
export type P2 = [number, number];
export type V3 = [number, number, number];
export type Sample = { t: number; pos: V3; fwd: V3 };

/** Farthest floor point we accept. Beyond this, a tiny tilt of the phone moves the point a lot. */
export const MAX_REACH = 8;
/** A typical aiming error, used only to warn the user when they stand too far away. */
const AIM_ERROR_RAD = (0.5 * Math.PI) / 180;

export const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Where the line of sight meets the floor, or null if the phone isn't pointing at reachable floor. */
export function floorPoint(pos: V3, fwd: V3, floorY: number): P2 | null {
  const drop = pos[1] - floorY;
  if (drop <= 0 || fwd[1] >= -1e-6) return null;
  const t = drop / -fwd[1];
  const p: P2 = [pos[0] + fwd[0] * t, pos[2] + fwd[2] * t];
  return dist(p, [pos[0], pos[2]]) > MAX_REACH ? null : p;
}

/** Height (world y) where the line of sight passes a vertical line standing on `base`. */
export function yOnVertical(pos: V3, fwd: V3, base: P2): number | null {
  const h2 = fwd[0] ** 2 + fwd[2] ** 2;
  if (h2 < 1e-6) return null;
  const t = ((base[0] - pos[0]) * fwd[0] + (base[1] - pos[2]) * fwd[2]) / h2;
  return t <= 0 ? null : pos[1] + t * fwd[1];
}

/** How far a floor point moves if the aim is off by half a degree. */
export function floorSensitivity(pos: V3, p: P2, floorY: number): number {
  const h = pos[1] - floorY;
  const d = dist(p, [pos[0], pos[2]]);
  return h <= 0 ? Infinity : ((d * d + h * h) / h) * AIM_ERROR_RAD;
}

/** Average several readings, and report how much they wandered. */
export function average(points: P2[]): { point: P2; spread: number } | null {
  if (!points.length) return null;
  const n = points.length;
  const point: P2 = [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
  return { point, spread: Math.max(...points.map((p) => dist(p, point))) };
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function wallLengths(corners: P2[]): number[] {
  return corners.map((c, i) => dist(c, corners[(i + 1) % corners.length]));
}

export function area(corners: P2[]): number {
  let s = 0;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    s += a[0] * b[1] - b[0] * a[1];
  });
  return Math.abs(s) / 2;
}

export const perimeter = (corners: P2[]) => wallLengths(corners).reduce((a, b) => a + b, 0);

/**
 * The user taps corner 1 again at the end. The gap between the two taps is drift that built up
 * while walking, so it is shared out in proportion to the distance walked to each corner.
 */
export function closeRoom(corners: P2[], closing: P2): { corners: P2[]; gap: number } {
  const path = [0];
  const all = [...corners, closing];
  for (let i = 1; i < all.length; i++) path.push(path[i - 1] + dist(all[i - 1], all[i]));
  const total = path[path.length - 1] || 1;
  const gx = closing[0] - corners[0][0];
  const gz = closing[1] - corners[0][1];
  return {
    corners: corners.map((c, i) => [c[0] - (gx * path[i]) / total, c[1] - (gz * path[i]) / total]),
    gap: Math.hypot(gx, gz),
  };
}

export const gapIsLarge = (gap: number, perim: number) => gap > Math.max(0.1, perim * 0.02);

// ---------- Trial results ----------

export type Room = {
  id: string;
  name: string;
  createdAt: string;
  device: string;
  poorLight: boolean;
  plainWalls: boolean;
  floorY: number;
  /** Corners exactly as tapped, before the closing gap was shared out. */
  rawCorners: P2[];
  closing: P2;
  corners: P2[];
  gap: number;
  height: number | null;
  trackingLosses: number;
  /** What ARCore's own surface test returned at each tap, kept to compare the two methods. */
  arcoreHits: (V3 | null)[];
  /** Tape length of each wall, null until typed in. */
  tape: (number | null)[];
  tapeHeight: number | null;
  /** Index of the wall used as the single tape check. */
  checkWall: number | null;
};

/** The agreed target: 3 cm or 1% of the tape length, whichever is larger. */
export const tolerance = (tape: number) => Math.max(0.03, tape * 0.01);

export type WallResult = {
  index: number;
  camera: number;
  tape: number | null;
  corrected: number;
  isCheck: boolean;
  /** Error after the tape check. Null for the check wall itself, which is always zero. */
  error: number | null;
  rawError: number | null;
  ok: boolean | null;
};

export function scaleOf(room: Room): number | null {
  if (room.checkWall === null) return null;
  const tape = room.tape[room.checkWall];
  const cam = wallLengths(room.corners)[room.checkWall];
  return tape && cam > 0 ? tape / cam : null;
}

export function evaluate(room: Room): WallResult[] {
  const scale = scaleOf(room);
  return wallLengths(room.corners).map((camera, index) => {
    const tape = room.tape[index];
    const isCheck = index === room.checkWall;
    const corrected = camera * (scale ?? 1);
    const error = tape !== null && scale !== null && !isCheck ? corrected - tape : null;
    return {
      index,
      camera,
      tape,
      corrected,
      isCheck,
      error,
      rawError: tape !== null ? camera - tape : null,
      ok: error === null ? null : Math.abs(error) <= tolerance(tape!) + 1e-9,
    };
  });
}

/** A room counts when every wall has a tape length and one is chosen as the tape check. */
export const isComplete = (room: Room) => room.tape.every((t) => t !== null) && scaleOf(room) !== null;

export type Summary = {
  rooms: number;
  hasPlain: boolean;
  hasPoorLight: boolean;
  walls: number;
  within: number;
  worst: number | null;
  verdict: 'more-data' | 'pass' | 'fail';
};

export const ROOMS_NEEDED = 5;

export function summarize(rooms: Room[]): Summary {
  const done = rooms.filter(isComplete);
  const results = done.flatMap(evaluate).filter((r) => r.ok !== null);
  const within = results.filter((r) => r.ok).length;
  const hasPlain = done.some((r) => r.plainWalls);
  const hasPoorLight = done.some((r) => r.poorLight);
  const enough = done.length >= ROOMS_NEEDED && hasPlain && hasPoorLight && results.length > 0;
  return {
    rooms: done.length,
    hasPlain,
    hasPoorLight,
    walls: results.length,
    within,
    worst: results.length ? Math.max(...results.map((r) => Math.abs(r.error!))) : null,
    verdict: !enough ? 'more-data' : within / results.length >= 0.9 ? 'pass' : 'fail',
  };
}

export const wallName = (i: number, n: number) => `${i + 1} to ${((i + 1) % n) + 1}`;

/** Accepts "4.25" and "4,25". Returns null for anything that can't be a room length in metres. */
export function parseMetres(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(clean)) return null;
  const v = Number(clean);
  return v > 0 && v <= 50 ? v : null;
}

const cell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : String(v);
  // A name that starts like a formula would be run by a spreadsheet.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const m3 = (v: number | null) => (v === null ? '' : v.toFixed(3));

export function toCsv(rooms: Room[]): string {
  const rows: unknown[][] = [
    ['room', 'date', 'phone', 'poor_light', 'plain_walls', 'closing_gap_m', 'tracking_losses', 'item',
      'camera_m', 'tape_m', 'corrected_m', 'error_after_check_m', 'error_before_check_m', 'used_as_check', 'within_target'],
  ];
  for (const r of rooms) {
    const lead = [r.name, r.createdAt, r.device, r.poorLight, r.plainWalls, m3(r.gap), r.trackingLosses];
    for (const w of evaluate(r)) {
      rows.push([...lead, `wall ${wallName(w.index, r.corners.length)}`, m3(w.camera), m3(w.tape),
        scaleOf(r) === null ? '' : m3(w.corrected), m3(w.error), m3(w.rawError), w.isCheck, w.ok ?? '']);
    }
    if (r.height !== null) {
      const s = scaleOf(r);
      const t = r.tapeHeight;
      rows.push([...lead, 'ceiling height', m3(r.height), m3(t), s === null ? '' : m3(r.height * s),
        s === null || t === null ? '' : m3(r.height * s - t), t === null ? '' : m3(r.height - t), false, '']);
    }
  }
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
}

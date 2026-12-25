"""Compares walls found by a method, and walls set by hand, with a tape."""
import numpy as np

from . import fit, methods


def lengths(corners):
    c = np.asarray(corners, float)
    return np.linalg.norm(np.roll(c, -1, 0) - c, axis=1)


def match(found, hand):
    """For each wall set by hand, the number of the same wall in what was found. None if the rooms differ."""
    found, hand = np.asarray(found, float), np.asarray(hand, float)
    n = len(hand)
    if len(found) != n:
        return None
    back = fit.area(found) * fit.area(hand) < 0  # the other way round
    a, b, best = lengths(found), lengths(hand), None
    turn = lambda c: np.cross(*(lambda e: (np.c_[np.roll(e, 1, 0), np.zeros(n)], np.c_[e, np.zeros(n)]))((np.roll(c, -1, 0) - c) / lengths(c)[:, None]))[:, 2]
    bend = turn(found[::-1] if back else found), turn(hand)
    for s in range(n):
        order = [(s - i) % n if back else (s + i) % n for i in range(n)]
        # The same corner in both rooms turns the same way. This tells an L-shape's walls apart.
        corner = [(n - 1 - (order[i] + 1)) % n if back else order[i] for i in range(n)]
        cost = np.abs(a[order] - b).sum() + 2 * np.abs(bend[0][corner] - bend[1]).sum()
        if best is None or cost < best[0]:
            best = (cost, order)
    return best[1]


def score(camera, tape):
    """Errors in metres, as measured and after one tape reading on the longest wall that has one."""
    out = {'raw': [None if t is None or c is None else c - t for c, t in zip(camera, tape)], 'corrected': [None] * len(tape), 'checked': None}
    known = [i for i, (c, t) in enumerate(zip(camera, tape)) if c and t]
    if known:
        i = max(known, key=lambda j: tape[j])
        k = tape[i] / camera[i]
        out['checked'] = i
        out['corrected'] = [None if t is None or c is None or j == i else c * k - t for j, (c, t) in enumerate(zip(camera, tape))]
    return out


def run(rec, method, **options):
    """Runs one method on a recording and returns plain data for a report."""
    truth, out = rec.truth or {}, {'method': method}
    room, taped = truth.get('room') or {}, truth.get('tape') or {}
    hand = room.get('corners')
    tape = list(taped.get('walls') or [])
    straight = hand is not None and not any(room.get('bulges') or [])
    out['room'] = room.get('name')
    if hand:
        tape = (tape + [None] * len(hand))[:len(hand)]
        out['hand'] = [round(float(x), 4) for x in lengths(hand)] if straight else None
        out['tape'] = tape
        if straight:
            out['handErrors'] = score(out['hand'], tape)
    try:
        r = methods.ALL[method](rec, **options)
    except ValueError as e:
        out['error'] = str(e)
        return out
    corners = np.asarray(r['corners'], float)
    middle = corners.mean(0)
    out.update(corners=np.round(corners - middle, 4).tolist(), walls=[], height=None if r['height'] is None else round(float(r['height']), 3),
               pictures=r['pictures'], tapeHeight=taped.get('height'))
    found = lengths(corners)
    out['walls'] = [{'length': round(float(l), 4), **w} for l, w in zip(found, r['walls'])]
    order = match(corners, hand) if straight else None
    if order:
        out['order'] = order
        out['errors'] = score([float(found[i]) for i in order], tape)
    elif hand:
        out['note'] = f'It found {len(found)} walls, but {len(hand)} were set by hand.' if straight else 'Rooms with curved walls are not compared yet.'
    return out


def allowed(tape):
    return max(0.03, 0.01 * tape)


def summary(results):
    """The figures the plan asks for, over all recordings of one method."""
    def pool(key, which):
        return [(abs(e), t) for r in results if r.get(key) for e, t in zip(r[key][which], r['tape']) if e is not None]
    out = {'recordings': len(results), 'rightWalls': sum('errors' in r for r in results)}
    for name, key in (('method', 'errors'), ('hand', 'handErrors')):
        for which in ('raw', 'corrected'):
            v = pool(key, which)
            out[f'{name}_{which}'] = {'walls': len(v), 'nineOfTen': round(float(np.quantile([e for e, _ in v], 0.9)), 4), 'worst': round(max(e for e, _ in v), 4),
                                      'target': round(float(np.mean([e <= allowed(t) for e, t in v])), 3)} if v else None
    return out


def report(results):
    """The comparison as text."""
    cm = lambda e: '      -' if e is None else f'{e * 100:+7.1f}'
    lines = []
    for r in results:
        lines += ['', f"{r.get('room') or 'Room'}: {methods.NAMES[r['method']]}"]
        if r.get('error'):
            lines.append(f"  Failed. {r['error']}")
            continue
        if r.get('note'):
            lines += [f"  {r['note']}", '  Found: ' + ', '.join(f"{w['length']:.2f} m ({w['sure']})" for w in r['walls'])]
            continue
        if 'errors' not in r:
            lines.append('  Found: ' + ', '.join(f"{w['length']:.2f} m ({w['sure']})" for w in r['walls']))
            continue
        lines.append('  wall     tape m   method cm   by hand cm   | after one tape reading: method, by hand')
        for i, t in enumerate(r['tape']):
            lines.append(f"  {i + 1:>2}-{(i + 1) % len(r['tape']) + 1:<2} {'     -' if t is None else f'{t:8.3f}'}   {cm(r['errors']['raw'][i])}      {cm(r['handErrors']['raw'][i])}   | {cm(r['errors']['corrected'][i])} {cm(r['handErrors']['corrected'][i])}   {r['walls'][r['order'][i]]['sure']}")
        if r['height'] and r.get('tapeHeight'):
            lines.append(f"  Ceiling height {cm(r['height'] - r['tapeHeight'])} cm")
    for m in dict.fromkeys(r['method'] for r in results):
        s = summary([r for r in results if r['method'] == m])
        lines += ['', f"{methods.NAMES[m]}: right number of walls in {s['rightWalls']} of {s['recordings']} recordings"]
        for name, label in (('method', 'this method'), ('hand', 'set by hand')):
            for which, when in (('raw', 'no tape'), ('corrected', 'one tape reading')):
                v = s[f'{name}_{which}']
                if v:
                    lines.append(f"  {label}, {when}: 9 of 10 walls within {v['nineOfTen'] * 100:.1f} cm, worst {v['worst'] * 100:.1f} cm, {v['target'] * 100:.0f}% within 3 cm or 1% ({v['walls']} walls)")
    return '\n'.join(lines).strip()

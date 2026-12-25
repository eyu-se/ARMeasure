import json
import os
import tempfile
import unittest
from unittest import mock

import numpy as np

import make
from roommap import compare, fit, gemini, methods, points, recording

SQUARE = [[0, 0], [5.2, 0], [5.2, 4], [0, 4]]
L = [[0, 0], [6, 0], [6, 3], [3.2, 3], [3.2, 5], [0, 5]]


def invented(corners=SQUARE, **kw):
    tmp = tempfile.TemporaryDirectory()
    make.make(tmp.name, corners, **{'video': False, **kw})
    r = recording.load(tmp.name)
    r._tmp = tmp
    return r


def foot(view, corners, turn=0.4):
    """Where the feet of the walls really are in a picture."""
    spin = np.array([[np.cos(turn), -np.sin(turn)], [np.sin(turn), np.cos(turn)]])
    c, out = np.array(corners, float) @ spin.T, []
    h, w = view.image.shape[:2]
    for a, b in zip(c, np.roll(c, -1, 0)):
        s = np.linspace(0, 1, 60)[:, None]
        p = np.insert(a + (b - a) * s, 1, -1.45, axis=1)
        q = (p - view.pose[:3, 3]) @ view.pose[:3, :3]
        ok = q[:, 2] > 0.2
        xy = np.stack([q[:, 0] / q[:, 2] * view.k[0, 0] + view.k[0, 2], q[:, 1] / q[:, 2] * view.k[1, 1] + view.k[1, 2]], 1)
        ok &= (xy > 0).all(1) & (xy < [w, h]).all(1)
        if ok.sum() > 2:
            out.append(xy[ok])
    return out


class Depth(unittest.TestCase):
    def test_finds_rooms(self):
        for corners in (SQUARE, L):
            r = compare.run(invented(corners), 'depth')
            self.assertNotIn('error', r)
            self.assertEqual(len(r['walls']), len(corners))
            self.assertLess(max(abs(e) for e in r['errors']['raw']), 0.04)
            # The invented hand-set room is 1% too large, which one tape reading removes.
            self.assertLess(max(abs(e) for e in r['handErrors']['corrected'] if e is not None), 0.001)

    def test_wardrobe_against_a_wall(self):
        r = compare.run(invented(boxes=[(0, 1, .6, 3, 2.1)]), 'depth')
        self.assertEqual(len(r['walls']), 4)
        self.assertLess(max(abs(e) for e in r['errors']['raw']), 0.05)
        self.assertIn('check', [w['sure'] for w in r['walls']])

    def test_no_depth(self):
        self.assertIn('no depth', compare.run(invented(depth=False), 'depth')['error'])

    def test_wrong_scale_is_fixed_by_the_tape(self):
        r = compare.run(invented(scale=1.04), 'depth')
        self.assertGreater(abs(r['errors']['raw'][0]), 0.15)
        self.assertLess(max(abs(e) for e in r['errors']['corrected'] if e is not None), 0.05)


class Pictures(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rec = invented(video=True, seconds=10, depth=False)
        cls.views = cls.rec.image_views(24)

    def test_pictures_are_upright_and_line_up(self):
        self.assertGreaterEqual(len(self.views), 18)
        for v in self.views:
            self.assertGreater(v.image.shape[0], v.image.shape[1])
            self.assertLess(np.abs(v.pose[:3, :3].T @ [0, -1, 0])[0], 0.1)
            for line in foot(v, SQUARE):  # the colour changes from wall to floor exactly there
                x, y = line[len(line) // 2].astype(int)
                if 12 < y < v.image.shape[0] - 12:
                    above, below = v.image[y - 9, x].astype(int), v.image[y + 9, x].astype(int)
                    self.assertGreater(np.abs(above - below).sum(), 40)

    def test_floor_lines_give_the_room(self):
        rng = np.random.default_rng(3)
        lines = [[line + rng.normal(0, 3, line.shape) for line in foot(v, SQUARE)] for v in self.views]
        r = methods.from_lines(self.rec, self.views, [[l[[0, -1]] for l in ls] for ls in lines])
        self.assertLess(np.abs(np.sort(compare.lengths(r['corners'])) - [4, 4, 5.2, 5.2]).max(), 0.08)

    def test_gemini(self):
        sent, start = [], [0]

        def post(url, json=None, headers=None, timeout=None):
            sent.append((url, json, headers))
            n = sum(p['type'] == 'image' for p in json['input'])
            part = self.views[start[0]:start[0] + n]
            start[0] += n
            photos = [{'photo': i, 'lines': [[[p[1] / v.image.shape[0] * 1000, p[0] / v.image.shape[1] * 1000] for p in l[[0, -1]]] for l in foot(v, SQUARE)]} for i, v in enumerate(part)]
            text = __import__('json').dumps({'photos': photos})
            return mock.Mock(status_code=200, json=lambda: {'steps': [{'type': 'thought'}, {'type': 'model_output', 'content': [{'type': 'text', 'text': text}]}]})

        with mock.patch.object(gemini.requests, 'post', post), mock.patch.object(type(self.rec), 'image_views', lambda *_, **__: self.views):
            r = compare.run(self.rec, 'gemini', key='secret')
        self.assertLess(max(abs(e) for e in r['errors']['raw']), 0.06)
        self.assertTrue(all('secret' not in json.dumps(b) and h['x-goog-api-key'] == 'secret' and b['store'] is False for _, b, h in sent))

    def test_gemini_refuses(self):
        reply = mock.Mock(status_code=400, json=lambda: {'error': {'message': 'API key not valid'}})
        with mock.patch.object(gemini.requests, 'post', return_value=reply):
            with self.assertRaisesRegex(ValueError, 'API key not valid'):
                gemini.floor_lines(self.views[:2], 'x')


class Compare(unittest.TestCase):
    def test_matches_walls_in_any_order(self):
        c, want = np.array(L, float), compare.lengths(L)
        for s in range(6):
            for back in (False, True):
                found = np.roll(c, s, 0)[::-1] if back else np.roll(c, s, 0)
                order = compare.match(found, L)
                np.testing.assert_allclose(compare.lengths(found)[order], want)

    def test_different_number_of_walls(self):
        self.assertIsNone(compare.match(SQUARE, L))

    def test_report(self):
        text = compare.report([compare.run(invented(), 'depth'), compare.run(invented(depth=False), 'depth')])
        self.assertIn('right number of walls in 1 of 2 recordings', text)
        self.assertIn('9 of 10 walls within', text)


class Bad(unittest.TestCase):
    def test_not_a_recording(self):
        with tempfile.TemporaryDirectory() as d, self.assertRaisesRegex(ValueError, 'session.jsonl'):
            recording.load(d)

    def test_shapes_that_are_not_rooms(self):
        with self.assertRaises(ValueError):
            fit.check(np.array([[0, 0], [4, 4], [4, 0], [0, 4]], float))
        with self.assertRaises(ValueError):
            fit.check(np.array([[0, 0], [.5, 0], [.5, .5]], float))


if __name__ == '__main__':
    unittest.main()

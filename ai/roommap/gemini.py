"""Asks Google's Gemini to mark where walls meet the floor. It only marks pictures; it never measures."""
import base64
import json
import time

import cv2
import numpy as np
import requests

URL = 'https://generativelanguage.googleapis.com/v1beta/interactions'
MODEL = 'gemini-3.5-flash-lite'
ASK = (
    'These are {n} photos from inside one room. In each photo, trace the line where a wall meets the floor. '
    'Trace only the parts you can see. Stop where furniture, a door leaf or a curtain hides the line, and start a new line after it. '
    'Do not trace the edges of furniture, rugs, doors or steps. Use one straight piece for each wall, with a point exactly at every room corner. '
    'If a skirting board is there, trace its lower edge. If no such line is visible, return an empty list for that photo. '
    'Give points as [y, x], from 0 to 1000 across that photo. Photos are numbered from 0 in the order given.'
)
SCHEMA = {'type': 'object', 'required': ['photos'], 'properties': {'photos': {'type': 'array', 'items': {
    'type': 'object', 'required': ['photo', 'lines'], 'properties': {
        'photo': {'type': 'integer'},
        'lines': {'type': 'array', 'items': {'type': 'array', 'items': {'type': 'array', 'items': {'type': 'number'}}}}}}}}}


def answer(reply):
    """The text of the model's answer."""
    for step in reversed(reply.get('steps', [])):
        if step.get('type') == 'model_output':
            return ''.join(c.get('text', '') for c in step.get('content', []) if c.get('type') == 'text')
    raise ValueError('Gemini gave no answer.')


def ask(body, key, tries=5):
    for n in range(tries):
        r = requests.post(URL, json=body, headers={'x-goog-api-key': key}, timeout=180)
        if r.status_code == 200:
            return r.json()
        if r.status_code not in (429, 500, 503) or n == tries - 1:
            try:
                why = r.json()['error']['message']
            except (ValueError, KeyError, TypeError):
                why = f'error {r.status_code}'
            raise ValueError(f'Gemini refused: {why[:300]}')
        time.sleep(min(60, 15 * 2 ** n))  # the free tier allows only a few requests a minute


def floor_lines(views, key, model=None, batch=8):
    if not key:
        raise ValueError('The Gemini key is missing.')
    out = [[] for _ in views]
    for start in range(0, len(views), batch):
        part = views[start:start + batch]
        parts = [{'type': 'text', 'text': ASK.format(n=len(part))}]
        for v in part:
            k = min(1.0, 768 / max(v.image.shape[:2]))
            small = cv2.resize(v.image, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
            _, jpeg = cv2.imencode('.jpg', cv2.cvtColor(small, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 85])
            parts.append({'type': 'image', 'mime_type': 'image/jpeg', 'data': base64.b64encode(jpeg).decode()})
        reply = ask({'model': model or MODEL, 'store': False, 'input': parts,
                     'response_format': {'type': 'text', 'mime_type': 'application/json', 'schema': SCHEMA}}, key)
        try:
            photos = json.loads(answer(reply))['photos']
        except (json.JSONDecodeError, KeyError, TypeError) as e:
            raise ValueError('Gemini gave an answer that could not be read.') from e
        for photo in photos:
            i = photo.get('photo')
            if not isinstance(i, int) or not 0 <= i < len(part):
                continue
            h, w = part[i].image.shape[:2]
            for line in photo.get('lines', []):
                p = np.array([q for q in line if isinstance(q, list) and len(q) == 2], float).reshape(-1, 2)
                if len(p) >= 2:
                    out[start + i].append(np.clip(p[:, ::-1], 0, 1000) / 1000 * [w, h])
    return out

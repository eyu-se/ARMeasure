"""Takes waiting recordings from the server, runs the chosen method and sends the result back."""
import argparse
import os
import sys
import tempfile
import time
import traceback

import requests

from . import compare, methods, recording


class Stop(Exception):
    """A problem that trying again won't solve."""


class Server:
    def __init__(self, url, key):
        self.url, self.head = url.rstrip('/'), {'authorization': f'Bearer {key}'}
        if not self.url.startswith('https://') and not any(self.url.startswith(f'http://{h}') for h in ('localhost', '127.0.0.1', 'web:')):
            raise Stop('SERVER_URL must start with https://')

    def post(self, path, data, tries=4):
        for n in range(tries):
            try:
                r = requests.post(f'{self.url}/api/worker/{path}', json=data, headers=self.head, timeout=60, allow_redirects=False)
            except requests.RequestException as e:
                if n == tries - 1:
                    raise Stop(f'The server could not be reached: {type(e).__name__}') from None
            else:
                if r.ok:
                    return r.json()
                if r.status_code < 500 or n == tries - 1:
                    try:
                        why = r.json().get('error')
                    except ValueError:
                        why = None
                    raise Stop(why or f'The server answered with error {r.status_code}. Check SERVER_URL.')
            time.sleep(3 * 2 ** n)

    def fetch(self, run, to):
        for n in range(4):
            try:
                with requests.get(f'{self.url}/api/worker/{run}/recording', headers=self.head, timeout=120, stream=True, allow_redirects=False) as r:
                    if r.status_code != 200:
                        raise Stop(f'The recording could not be downloaded: error {r.status_code}')
                    to.seek(0), to.truncate()
                    for part in r.iter_content(1 << 20):
                        to.write(part)
                    if to.tell() == int(r.headers.get('content-length', to.tell())):
                        return to.flush()
            except requests.RequestException:
                pass
            time.sleep(3 * 2 ** n)
        raise Stop('The recording could not be downloaded.')


def compute(path, method, options):
    return compare.run(recording.load(path), method, **options)


def one(server, service, able, say=print, compute=compute):
    """Handles one waiting recording. Returns its result, or None when nothing is waiting."""
    run = server.post('claim', {'service': service, 'methods': able})['run']
    if not run:
        return None
    say(f"{run['name']}: {methods.NAMES[run['method']]}")
    started = time.time()
    try:
        with tempfile.NamedTemporaryFile(suffix='.zip') as f:
            server.fetch(run['id'], f)
            result = compute(f.name, run['method'], run.get('options') or {})
    except Exception as e:  # whatever happens, the server must hear about it
        if not isinstance(e, (ValueError, Stop)):
            traceback.print_exc()
        result = {'method': run['method'], 'error': str(e) if isinstance(e, (ValueError, Stop)) else f'{type(e).__name__}: {str(e)[:300]}'}
    result['seconds'] = round(time.time() - started, 1)
    server.post(f"{run['id']}/result", {'result': result})
    say(compare.report([result]))
    return result


def waiting(url, key, service, able, say=print, compute=compute):
    """Handles everything that is waiting now, then stops."""
    server, done = Server(url, key), []
    while (r := one(server, service, able, say, compute)) is not None:
        done.append(r)
    say(f"Finished. {len(done)} recording{'' if len(done) == 1 else 's'} handled." if done else 'Nothing is waiting. Upload a recording on the admin page and choose this service there.')
    return done


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('files', nargs='*', help='recordings to run here, without a server')
    p.add_argument('--service', default=os.environ.get('SERVICE', 'own'), help='one or more, separated by commas')
    p.add_argument('--methods', default=os.environ.get('METHODS', 'da3,mapanything,depth'))
    p.add_argument('--keep-running', action='store_true')
    a = p.parse_args()
    able = [m for m in a.methods.split(',') if m in methods.ALL]
    if a.files:
        print(compare.report([compare.run(recording.load(f), m, key=os.environ.get('GEMINI_API_KEY')) for f in a.files for m in able]))
        return
    url, key = os.environ.get('SERVER_URL'), os.environ.get('WORKER_KEY')
    if not url or not key:
        sys.exit('Set SERVER_URL and WORKER_KEY.')
    if not a.keep_running:
        for s in a.service.split(','):
            waiting(url, key, s, able)
        return
    server = Server(url, key)
    while True:
        busy = False
        for s in a.service.split(','):
            try:
                busy = one(server, s, able) is not None or busy
            except Stop as e:
                print(e, flush=True)
        if not busy:
            time.sleep(15)


if __name__ == '__main__':
    try:
        main()
    except Stop as e:
        sys.exit(str(e))

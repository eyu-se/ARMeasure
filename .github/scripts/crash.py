"""Shows the main facts of any crash report as notes on the workflow run."""
import glob, json, os

for path in glob.glob(os.path.expanduser('~/Library/Logs/DiagnosticReports/Measurements*.ips'))[:2]:
    text = open(path).read()
    report = json.loads(text[text.index('\n'):])
    images = report.get('usedImages', [])

    def frames(items):
        return ' < '.join(f"{images[f['imageIndex']].get('name', '?')}:{f.get('symbol', f.get('imageOffset'))}"[:110] for f in items[:14])

    crashed = next((t for t in report.get('threads', []) if t.get('triggered')), {})
    for title, value in {
        'Crash': [report.get('exception'), report.get('termination'), report.get('asi')],
        'Exception came from': frames(report.get('lastExceptionBacktrace', [])),
        'Crashed thread': frames(crashed.get('frames', [])),
    }.items():
        print(f'::notice title={title}::{json.dumps(value)[:3000]}')

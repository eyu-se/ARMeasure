"""Runpod starts this for each request. It handles the recordings that are waiting on our server."""
import os

import runpod

from roommap.worker import waiting


def handler(job):
    done = waiting(os.environ['SERVER_URL'], os.environ['WORKER_KEY'], 'runpod', ['da3', 'mapanything', 'depth'])
    return {'handled': len(done)}


runpod.serverless.start({'handler': handler})

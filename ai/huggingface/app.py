"""A Hugging Face Space with ZeroGPU. Our server calls `start`, which handles the recordings that are waiting."""
import os
import subprocess
import sys

# Their own requirement lists clash with each other, which requirements.txt cannot get around.
subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', '--no-deps', '--ignore-requires-python',
                'git+https://github.com/ByteDance-Seed/Depth-Anything-3.git@3d835ec1a5802d64a8b8b15f817a1ab54809bfe4',
                'git+https://github.com/facebookresearch/map-anything.git@b9e220cd778b8559e8a868a553bc6890e684ae94'], check=True)

import spaces  # must come before torch
import gradio as gr

from roommap import worker


@spaces.GPU(duration=120)
def on_gpu(path, method, options):
    return worker.compute(path, method, options)


def start() -> int:
    return len(worker.waiting(os.environ['SERVER_URL'], os.environ['WORKER_KEY'], 'huggingface', ['da3', 'mapanything', 'depth'], compute=on_gpu))


with gr.Blocks() as demo:
    gr.Markdown('Room mapping worker. It is started from the admin page.')
    gr.api(start, api_name='start')
demo.queue(max_size=4).launch()

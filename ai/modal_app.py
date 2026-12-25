"""Runs the AI on Modal. Setup: README.md, section Modal."""
import os

import modal

image = (
    modal.Image.debian_slim(python_version='3.12')
    .apt_install('git', 'libgl1', 'libglib2.0-0')
    .pip_install('torch', 'torchvision', 'fastapi[standard]')
    .add_local_file('requirements.txt', '/setup/requirements.txt', copy=True)
    .add_local_file('install-models.sh', '/setup/install-models.sh', copy=True)
    .run_commands('pip install -r /setup/requirements.txt', 'sh /setup/install-models.sh')
    .env({'HF_HOME': '/models', 'TORCH_HOME': '/models'})
    .add_local_dir('roommap', '/root/roommap', ignore=['**/__pycache__'])
)
app = modal.App('room-mapping', image=image)
models = modal.Volume.from_name('room-mapping-models', create_if_missing=True)


# One at a time, so a mistake can't start many GPUs.
@app.function(gpu='L4', timeout=1800, max_containers=1, volumes={'/models': models}, secrets=[modal.Secret.from_name('room-mapping')])
def work():
    from roommap.worker import waiting
    waiting(os.environ['SERVER_URL'], os.environ['WORKER_KEY'], 'modal', ['da3', 'mapanything', 'depth'])
    models.commit()


@app.function()
@modal.fastapi_endpoint(method='POST', requires_proxy_auth=True)
def start(data: dict):
    if not data.get('test'):
        work.spawn()
    return {'ok': True}

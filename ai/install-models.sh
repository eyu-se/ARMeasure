#!/bin/sh
# Installs the two AI models' programs at fixed versions. PyTorch must be there already.
# Their own lists of requirements clash with each other and with PyTorch, so only what we use is installed.
# The models themselves are downloaded on first use.
set -e
pip install -q einops omegaconf safetensors huggingface_hub addict evo e3nn trimesh plyfile imageio pillow_heif moviepy==1.0.3 pycolmap hydra-core natsort orjson python-box tqdm rerun-sdk uniception==0.1.7
pip install -q --no-deps --ignore-requires-python \
  "git+https://github.com/ByteDance-Seed/Depth-Anything-3.git@3d835ec1a5802d64a8b8b15f817a1ab54809bfe4" \
  "git+https://github.com/facebookresearch/map-anything.git@b9e220cd778b8559e8a868a553bc6890e684ae94"

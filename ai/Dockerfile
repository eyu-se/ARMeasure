# helper: small, no GPU. Runs beside the server for "This server" and Gemini.
FROM python:3.12-slim AS helper
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY roommap roommap
RUN useradd -m worker
USER worker
ENV PYTHONUNBUFFERED=1
CMD ["python", "-m", "roommap.worker", "--keep-running"]

# gpu: for an own PC or Runpod. The last one, because Runpod builds that by default.
FROM python:3.12-slim AS gpu
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir torch torchvision runpod
COPY requirements.txt install-models.sh ./
RUN pip install --no-cache-dir -r requirements.txt && PIP_NO_CACHE_DIR=1 sh install-models.sh
COPY roommap roommap
COPY runpod_handler.py .
ENV PYTHONUNBUFFERED=1 HF_HOME=/models TORCH_HOME=/models
CMD ["sh", "-c", "if [ \"$SERVICE\" = runpod ]; then exec python runpod_handler.py; else exec python -m roommap.worker --keep-running; fi"]

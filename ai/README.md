# Room mapping with AI

Reads recordings from the phone app, finds the walls, and compares them with your tape readings. You choose where it runs on the **AI settings** page of the web app. Reasons, prices and limits are in [ai-services.md](../docs/ai-mapping/ai-services.md).

## Quick test in Colab, without a server

1. On the phone, open a room, choose **Record and add tape readings**, record it, type in the tape lengths, then **Send file** to a Google Drive folder called `room-recordings`.
2. Open [the notebook in Colab](https://colab.research.google.com/github/eyu-se/ARMeasure/blob/stage-ai-test/ai/room_mapping.ipynb).
3. Choose **Runtime > Change runtime type > T4 GPU**, then **Runtime > Run all**, and allow access to Google Drive.
4. The last step prints the errors for every wall and saves `results.json`.

## The AI settings page

Set these on the server, then deploy again:

| Variable | What to put there |
| --- | --- |
| `ADMIN_EMAILS` | Who may open the page. Create the account first, then add its email here |
| `SETTINGS_KEY` | At least 32 random characters. Encrypts the keys you enter on the page |
| `AI_WORKER_KEY` | At least 20 random characters. For the helper beside the server |
| `COMPOSE_PROFILES` | `ai`. Starts that helper, which runs Gemini and "This server, without AI" |

`openssl rand -hex 32` makes a good random text.

| Service | What you need |
| --- | --- |
| Google Colab | A Google account and the worker key |
| Kaggle | A phone-verified account and the worker key. Check that Kaggle's terms allow your use |
| Gemini API | An API key and the helper |
| This server, without AI | The helper |
| Own PC | An NVIDIA card with 8 GB, Docker and the worker key |
| Modal | An account, a proxy token and the worker key |
| Runpod | Credit, an endpoint, an API key and the worker key |
| Hugging Face ZeroGPU | An account older than 30 days, a Space, an access token and the worker key |

The worker key is made on the page. The services use it to fetch recordings, so the server must be online with HTTPS.

Never put a key in the code, in a notebook cell or in a chat.

### Own PC

Install Docker and the [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html). In this folder, make a file called `worker.env`:

```
SERVER_URL=https://measure.example.com
WORKER_KEY=wk_…
```

Then:

```
docker build -t room-mapping .
docker run -d --restart unless-stopped --gpus all --env-file worker.env -e SERVICE=own -v room-models:/models room-mapping
```

### Modal

In this folder:

```
pip install modal
modal setup
modal secret create room-mapping SERVER_URL=https://measure.example.com WORKER_KEY=wk_…
modal deploy modal_app.py
```

The last command prints an address that ends in `.modal.run`. Put it on the page, with a proxy token from Modal's settings. Set a spending limit in Modal too.

### Runpod

Create a serverless endpoint from this GitHub repo:

| Setting | Value |
| --- | --- |
| Dockerfile path | `ai/Dockerfile` |
| Build context | `ai` |
| GPU | 16 GB or 24 GB |
| Active workers | 0 |
| Max workers | 1 |
| Execution timeout | 1800 seconds |
| Environment | `SERVICE=runpod`, `SERVER_URL`, `WORKER_KEY` |

### Hugging Face ZeroGPU

1. Create a private Space with the Gradio SDK and ZeroGPU hardware.
2. Put `app.py`, `requirements.txt` and `README.md` from `huggingface`, and the whole `roommap` folder, in it.
3. In the Space's settings, add the secrets `SERVER_URL` and `WORKER_KEY`.

## Methods

| Name | What it does |
| --- | --- |
| `depth` | Uses only the depth the phone recorded. No AI |
| `da3` | Depth Anything 3 Base works out the depth of about 40 pictures |
| `mapanything` | MapAnything does the same with a larger model |
| `gemini` | Gemini marks where walls meet the floor; geometry does the rest |

All of them use the phone's own position for real sizes, and the same wall fitting (`roommap/fit.py`).

## Running it by hand

```
pip install -r requirements.txt
python -m roommap.worker recording.zip --methods depth
PYTHONPATH=.:tests python -m unittest tests/test_roommap.py
```

## Limits

- Straight walls only. Rooms with curved walls are not compared with the tape yet.
- Doors and windows are not found yet.
- A wardrobe in a corner is traced as if it were part of the wall.
- Every wall must be visible from the middle of the room.

# Free and cheap ways to run the AI

Checked on 25 December 2026. Prices and free limits change often, so check again before relying on one.

## Short answer

1. **Test (now): Google Colab's free GPU**, or an office PC with an NVIDIA card with 8 GB of memory or more. Neither needs a card payment.
2. **First users: Modal.** It includes $30 of free computing a month, which should cover a few hundred rooms. It runs our own copy of the models and costs nothing when idle.
3. **Best long term: on the phone itself**, if the tests show that ARCore depth or a small model is accurate enough. That is free at any scale and works offline.

We didn't find a ready-made, pay-per-use service for the models we want (MapAnything and Depth Anything 3). They are free to download, so what we pay for is a graphics card (GPU) for a few minutes per room.

## Choosing one

The web app has an **AI settings** page for administrators, where you choose the service and fill in what it needs. Setup steps are in [ai/README.md](../../ai/README.md). All the options below are there, including Kaggle and Gemini's free tier, which the product owner asked for. Those two need a tick box first, because of their terms.

## Options

| Option | Free amount | Card needed | Good for | Problem |
| --- | --- | --- | --- | --- |
| **Phone only** (ARCore depth) | Unlimited | No | The final app, if accurate enough | Accuracy unknown until tested |
| **Own PC with NVIDIA GPU** | Unlimited | No | Tests, small use | Must stay on and online; power and internet cuts stop it |
| **[Google Colab](https://research.google.com/colaboratory/faq.html)** | Free GPU, limits not published | No | Tests | Google restricts background workers and web services on it, so you press Run for each batch |
| **[Modal](https://modal.com/pricing)** | $30 a month | Yes, for the full amount | Tests and first users | Card payment from Ethiopia |
| **[Hugging Face ZeroGPU](https://klymentiev.com/blog/huggingface-inference-api)** | 5 minutes a day; 40 with the $9 plan | Not for the free amount | A quick demo | Too little for an app |
| **[Runpod](https://gpurentalprices.com/serverless)** | None; about $0.70 to $1.10 an hour, paid by the second | Yes | Backup for Modal | Card payment |
| **[Kaggle](https://agentdeals.dev/vendor/kaggle)** | About 30 hours a week | No | Tests, if its terms allow your use | They are reported to allow only non-commercial use. We could not read the terms page itself |
| **[Gemini API](https://aistudio.google.com/docs/pricing), free tier** | Limited requests | No | Test rooms with nothing personal in view | Google may use the pictures, and people may see them. [Its terms](https://ai.google.dev/gemini-api/terms) say not to send personal information, and allow only the paid tier for apps with users in the EEA, Switzerland or the UK |

A chat model such as Gemini can name doors and windows, but it can't measure. OWLv2, which is free, can run beside our main model and does that job.

## Cost per room

Assumes 2 to 4 minutes on an L4 GPU at about $0.80 an hour. We have not measured this yet.

| Rooms a month | GPU time | After Modal's $30 credit |
| --- | --- | --- |
| 100 | $3 to $5 | $0 |
| 500 | $13 to $27 | $0 |
| 2,000 | $53 to $107 | $23 to $77 |

Processor, memory and start-up time are extra, so leave a margin.

## Ways to spend less

- Send about 60 pictures, not video. It is faster and saves mobile data.
- Use the smallest model that passes the test.
- Process scans in groups, so the model loads once for several rooms.
- Set a monthly limit per account and a spending limit at the provider.
- Move to the phone whatever the phone can do.

## Paying from Ethiopia

- Ethio telecom launched a [telebirr virtual Mastercard](https://birrmetrics.com/telebirr-opens-global-online-payments-to-customers-with-500-us-dollar-virtual-card-facility/) on 15 December 2026, for international sites, with a limit of up to $500.
- Customers [report](https://addisinsight.net/2026/12/19/telebirrs-new-mastercard-virtual-card-faces-criticism-over-travel-requirements-and-high-fees/) that loading it needs a passport, a visa and a flight ticket, and that a dollar costs about 6.75% more than the reference rate. The rules may change, so ask telebirr or Dashen Bank.
- Ask the company's bank about a foreign-currency card for business software.
- No option we found takes payment in birr. This is one more reason to prefer the phone or an own PC.

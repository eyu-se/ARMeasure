// The places where the AI can run and what each one needs. Shared by the admin page and the server.
// Reasons, prices and sources: docs/ai-mapping/ai-services.md

export type Method = 'depth' | 'da3' | 'mapanything' | 'gemini';
export type ServiceId = 'server' | 'colab' | 'kaggle' | 'own' | 'gemini' | 'modal' | 'runpod' | 'huggingface';
export type Field = { key: string; label: string; help: string; secret?: boolean; placeholder?: string; options?: [string, string][]; pattern?: RegExp; wrong?: string };
export type Service = {
  id: ServiceId; name: string; cost: string; summary: string; methods: Method[]; fields: Field[];
  /** press: someone presses Run. push: we start it. helper: the helper beside this server. always: a program that keeps running. */
  start: 'press' | 'push' | 'helper' | 'always';
  steps: string[]; link?: { title: string; url: string };
  /** Shown as a tick box that must be ticked before the service can be used. */
  agree?: string; warning?: string;
};

const repo = 'eyu-se/ARMeasure', branch = 'stage-ai-test';
export const notebook = {
  colab: `https://colab.research.google.com/github/${repo}/blob/${branch}/ai/room_mapping.ipynb`,
  raw: `https://github.com/${repo}/blob/${branch}/ai/room_mapping.ipynb`,
};
const guide = `https://github.com/${repo}/blob/${branch}/ai/README.md`;

export const methodNames: Record<Method, { name: string; about: string }> = {
  depth: { name: 'Phone depth only, no AI', about: 'Uses only the depth the phone recorded.' },
  da3: { name: 'Depth Anything 3 Base', about: 'AI works out the distance of everything in the pictures. The smaller of the two models.' },
  mapanything: { name: 'MapAnything (Apache version)', about: 'As above, with a larger model that is made for real sizes.' },
  gemini: { name: 'Gemini marks the floor line', about: 'Gemini marks where walls meet the floor. Our own geometry does the measuring.' },
};

const gpu: Method[] = ['da3', 'mapanything', 'depth'];

export const services: Service[] = [
  {
    id: 'colab', name: 'Google Colab', cost: 'Free, with limits Google does not publish', start: 'press', methods: gpu, fields: [],
    summary: 'Good for tests. You open a notebook and press Run. It handles the recordings that are waiting, then stops.',
    steps: ['Open the notebook with the link below and sign in to Google.', 'Choose Runtime > Change runtime type > T4 GPU.', 'Create a worker key below. In Colab, open Secrets (the key icon) and add SERVER_URL and WORKER_KEY.', 'Choose Runtime > Run all.'],
    link: { title: 'Open the notebook in Colab', url: notebook.colab },
    warning: 'Google restricts free Colab for background workers and web services, so you start each batch yourself. It cannot serve app users.',
  },
  {
    id: 'kaggle', name: 'Kaggle', cost: 'Free, about 30 GPU hours a week', start: 'press', methods: gpu, fields: [],
    summary: 'The same notebook as Colab, on Kaggle. Needs a phone-verified account.',
    steps: ['Download the notebook file from GitHub with the link below.', 'On Kaggle, choose Create > New Notebook, then File > Import Notebook.', 'In the settings on the right, choose GPU T4 x2 and turn Internet on. This needs a verified phone number.', 'Create a worker key below. In Kaggle, open Add-ons > Secrets and add SERVER_URL and WORKER_KEY.', 'Choose Run all.'],
    link: { title: 'Notebook file on GitHub', url: notebook.raw },
    agree: 'I have read Kaggle’s terms, and my use is allowed by them.',
    warning: 'Kaggle’s terms are reported to allow only personal, non-commercial use. Check them at kaggle.com/terms before using it for a product.',
  },
  {
    id: 'gemini', name: 'Gemini API', cost: 'Free tier with limits, or paid for each use', start: 'helper', methods: ['gemini'],
    summary: 'Needs no GPU. Gemini marks the floor line in the pictures, and the helper beside this server works out the lengths.',
    fields: [
      { key: 'geminiKey', label: 'API key', help: 'From aistudio.google.com, under Get API key.', secret: true, pattern: /^[\w-]{20,200}$/, wrong: 'That does not look like a Gemini key.' },
      { key: 'geminiPlan', label: 'Plan of this key', help: 'Google treats your pictures differently on each.', options: [['free', 'Free tier'], ['paid', 'Paid']] },
      { key: 'geminiModel', label: 'Model', help: 'Must accept pictures.', options: [['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite'], ['gemini-3.8-flash', 'Gemini 3.8 Flash'], ['gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite']] },
    ],
    steps: ['Get a key from Google AI Studio and paste it below.', 'Turn on the helper beside this server: set COMPOSE_PROFILES=ai and AI_WORKER_KEY, then deploy again.'],
    link: { title: 'Get a Gemini key', url: 'https://aistudio.google.com/apikey' },
    agree: 'I will only send rooms I am responsible for, with no people, papers or other personal things in view.',
    warning: 'On the free tier, Google may use the pictures to improve its products and people may look at them. Google’s terms say not to send personal or confidential information there.',
  },
  {
    id: 'server', name: 'This server, without AI', cost: 'Free', start: 'helper', methods: ['depth'], fields: [],
    summary: 'Uses only the depth from the phone. Nothing leaves your server.',
    steps: ['Turn on the helper beside this server: set COMPOSE_PROFILES=ai and AI_WORKER_KEY, then deploy again.'],
  },
  {
    id: 'own', name: 'Own PC with an NVIDIA card', cost: 'Free, apart from power', start: 'always', methods: gpu, fields: [],
    summary: 'A program on your PC that fetches recordings by itself. 8 GB of graphics memory or more.',
    steps: ['Install Docker and the NVIDIA Container Toolkit on the PC.', 'Create a worker key below.', 'Run the two commands in the guide. Recordings are fetched while the PC is on.'],
    link: { title: 'Commands for your PC', url: `${guide}#own-pc` },
  },
  {
    id: 'modal', name: 'Modal', cost: '$30 of free computing a month, then paid by the second', start: 'push', methods: gpu,
    summary: 'Starts by itself for each recording and costs nothing when idle. The best choice for first users.',
    fields: [
      { key: 'modalUrl', label: 'Web address', help: 'Printed by “modal deploy”. Ends in .modal.run', placeholder: 'https://yourname--room-mapping-start.modal.run', pattern: /^https:\/\/[a-z0-9-]+\.modal\.run\/?$/, wrong: 'The address must look like https://….modal.run' },
      { key: 'modalId', label: 'Proxy token ID', help: 'From Modal, under Settings > Proxy Auth Tokens. Starts with wk-', pattern: /^wk-\w{4,100}$/, wrong: 'The token ID starts with wk-' },
      { key: 'modalSecret', label: 'Proxy token secret', help: 'Starts with ws-', secret: true, pattern: /^ws-\w{4,200}$/, wrong: 'The token secret starts with ws-' },
    ],
    steps: ['Create an account at modal.com. The full free amount needs a bank card.', 'Create a worker key below.', 'Run the commands in the guide.', 'Create a proxy token in Modal and fill in the fields below.'],
    link: { title: 'Commands for Modal', url: `${guide}#modal` },
  },
  {
    id: 'runpod', name: 'Runpod', cost: 'Paid by the second, about $0.70 to $1.10 an hour', start: 'push', methods: gpu,
    summary: 'A backup for Modal. No free amount.',
    fields: [
      { key: 'runpodEndpoint', label: 'Endpoint ID', help: 'From the page of your endpoint.', pattern: /^[a-z0-9]{6,40}$/i, wrong: 'The endpoint ID has only letters and numbers.' },
      { key: 'runpodKey', label: 'API key', help: 'From Runpod, under Settings > API Keys. Limit it to this endpoint.', secret: true, pattern: /^\w{20,200}$/, wrong: 'That does not look like a Runpod key.' },
    ],
    steps: ['Create a worker key below.', 'In Runpod, create a serverless endpoint from this GitHub repo, as described in the guide.', 'Fill in the fields below.'],
    link: { title: 'Settings for Runpod', url: `${guide}#runpod` },
  },
  {
    id: 'huggingface', name: 'Hugging Face ZeroGPU', cost: 'Free for 5 GPU minutes a day', start: 'push', methods: gpu,
    summary: 'Enough for one or two recordings a day.',
    fields: [
      { key: 'hfUrl', label: 'Space address', help: 'Ends in .hf.space', placeholder: 'https://yourname-room-mapping.hf.space', pattern: /^https:\/\/[a-z0-9-]+\.hf\.space\/?$/, wrong: 'The address must look like https://….hf.space' },
      { key: 'hfToken', label: 'Access token', help: 'From Hugging Face, under Settings > Access Tokens. Read access is enough.', secret: true, pattern: /^hf_\w{10,200}$/, wrong: 'The token starts with hf_' },
    ],
    steps: ['Create a private Gradio Space with ZeroGPU hardware. The account must be more than 30 days old.', 'Create a worker key below.', 'Copy the files listed in the guide into the Space and add its secrets.', 'Fill in the fields below.'],
    link: { title: 'Files for the Space', url: `${guide}#hugging-face-zerogpu` },
  },
];
export const serviceOf = (id: unknown) => services.find((s) => s.id === id);

// ---------- Results ----------

export type Score = { raw: (number | null)[]; corrected: (number | null)[]; checked: number | null };
export type Result = {
  room?: string | null; error?: string; note?: string; corners?: [number, number][]; height?: number | null; tapeHeight?: number | null; pictures?: number;
  walls?: { length: number; sure: 'good' | 'check' | 'guess'; seen: number; pictures: number }[]; order?: number[];
  tape?: (number | null)[]; hand?: number[] | null; errors?: Score; handErrors?: Score;
};
export type Run = { id: string; service: ServiceId; method: Method; state: 'waiting' | 'running' | 'done' | 'failed'; note: string | null; created: string; result: Result | null };
export type Recording = { id: string; name: string; size: number; created: string; ready: boolean; runs: Run[] };
export type Admin = {
  service: ServiceId; method: Method; config: Record<string, string>; saved: string[]; agreed: string[]; canSave: boolean; appUrl: string | null;
  workerKey: boolean; workers: Record<string, string>; recordings: Recording[];
};

/** Our target: 3 cm or 1% of the wall, whichever is larger. */
export const allowed = (tape: number) => Math.max(0.03, 0.01 * tape);

/** The figures that decide, over all finished runs of one method. */
export function summary(results: Result[]) {
  const pool = (key: 'errors' | 'handErrors', which: 'raw' | 'corrected') => {
    const v = results.flatMap((r) => (r[key]?.[which] ?? []).flatMap((e, i) => (e === null || !r.tape?.[i] ? [] : [{ e: Math.abs(e), ok: Math.abs(e) <= allowed(r.tape[i]!) }]))).sort((a, b) => a.e - b.e);
    if (!v.length) return null;
    const at = 0.9 * (v.length - 1), lo = Math.floor(at), hi = Math.ceil(at);
    return { walls: v.length, nineOfTen: v[lo].e + (v[hi].e - v[lo].e) * (at - lo), worst: v[v.length - 1].e, target: v.filter((x) => x.ok).length / v.length };
  };
  return { recordings: results.length, right: results.filter((r) => r.errors).length, ai: pool('errors', 'corrected'), hand: pool('handErrors', 'corrected'), aiRaw: pool('errors', 'raw'), handRaw: pool('handErrors', 'raw') };
}

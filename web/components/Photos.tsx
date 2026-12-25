'use client';
import { useRef, useState } from 'react';
import { MAX_PHOTOS } from '../../shared/src/model.ts';

/** Shrinks a picture and writes it out again, which also removes the location a camera may have stored in it. */
async function shrink(file: File): Promise<Blob> {
  const image = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * k), height: Math.round(image.height * k) });
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('That picture could not be read.'))), 'image/jpeg', 0.8));
}

export function Photos({ ids = [], of, onChange }: { ids?: string[]; of: string; onChange: (ids: string[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<string | null>(null), [missing, setMissing] = useState<string[]>([]);
  const add = async (files: File[]) => {
    const room = files.slice(0, MAX_PHOTOS - ids.length), added: string[] = [];
    setNote('Uploading…');
    try {
      for (const f of room) {
        const id = crypto.randomUUID(), jpeg = await shrink(f).catch(() => { throw new Error('That picture could not be read. Try a JPEG or PNG.'); });
        const r = await fetch(`/api/photos/${id}`, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: jpeg });
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'The photo could not be uploaded.');
        added.push(id);
      }
      setNote(files.length > room.length ? `Only ${MAX_PHOTOS} photos fit here.` : null);
    } catch (e) { setNote((e as Error).message); }
    if (added.length) onChange([...ids, ...added]);
  };
  return (
    <>
      {ids.length > 0 && <ul className="photos">
        {ids.map((id, i) => (
          <li key={id}>
            {missing.includes(id) ? <p className="small muted">Not uploaded from the phone yet.</p>
              : <a href={`/api/photos/${id}`} target="_blank" rel="noreferrer"><img src={`/api/photos/${id}`} alt={`Photo ${i + 1} of ${of}`} loading="lazy" onError={() => setMissing((m) => [...m, id])} /></a>}
            <button className="quiet" aria-label={`Remove photo ${i + 1} of ${of}`} onClick={() => onChange(ids.filter((x) => x !== id))}>Remove</button>
          </li>
        ))}
      </ul>}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void add(files); }} />
      <span><button disabled={ids.length >= MAX_PHOTOS} aria-label={`Add photos to ${of}`} onClick={() => input.current?.click()}>Add photos</button></span>
      {note && <p role="status" className="small">{note}</p>}
    </>
  );
}

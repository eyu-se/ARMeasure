# Data, sync and API

## What a user's data looks like

Projects, rooms and single measurements are all "items": JSON documents with an id made on the device. The exact types are in `shared/src/model.ts`.

| Document | Main fields |
| --- | --- |
| Project | name, type (`measurements` or `model`), unit (`m`, `cm` or `ft`) |
| Room | project, name, corners, bulges, height, ceiling, openings, niches, columns, beams, tape check, taped walls, photo ids, original capture |
| Measurement | project, name, tool, points, values, photo ids |

- Lengths are in metres, whatever unit is shown.
- `corners[i]` to `corners[i + 1]` is wall `i`. `bulges[i]` is its curve, 0 when straight.
- An opening or niche has a wall number, and a distance along that wall to its nearer side.
- `capture` holds the points exactly as tapped. It is empty for rooms drawn by hand.
- Fields added in later stages are optional, so older rooms still open.

`invalid()` in `model.ts` checks every document before the server stores it.

## Server tables

| Table | Contents |
| --- | --- |
| `users` | Email, password hash, whether the email is confirmed, current revision number |
| `sessions` | Hashed session tokens and when they expire |
| `items` | Every document, with its revision and whether it is deleted |
| `photos` | JPEG files, and since when nothing has used them |
| `confirms`, `resets` | Hashed one-time links for confirmation (3 days) and password reset (1 hour) |
| `attempts` | Recent sign-in and email attempts, for rate limits |

Deleting an account deletes everything in it.

## On the phone

SQLite holds the items, the last sync position and the list of photos not yet uploaded. Photos are files. The session token is in secure storage. An edit is saved on the phone before the screen changes.

## Sync

Each account has a revision number that goes up with every saved change. The device sends its changes and the last revision it has seen. The server replies with what it saved, what conflicts, and everything newer.

- The phone syncs 1.5 seconds after an edit, when the app is opened, and every minute while it is open.
- The web app syncs half a second after an edit and when its tab is shown again.
- A request carries up to 100 changes and a reply up to 200. Longer lists take several rounds.
- An edit made while a sync is running is sent in the next one.
- Deleted items stay as empty markers, so other devices learn about the deletion.

**Conflicts.** The server refuses a change based on an old revision and returns its own version. If the two are the same, nothing happens. Otherwise the device keeps both, and that item stops syncing until the user picks one.

**Photos** upload after the documents, one at a time. One failure doesn't hold up the others. When nothing uses a photo any more, the server keeps it for 7 days, in case the removal is undone.

## API

Requests and replies are JSON, except photos. The web app uses the session cookie. The phone sends `x-client: mobile` when signing in and then `Authorization: Bearer <token>`. Errors look like `{ "error": "message for the user" }`.

| Request | Purpose |
| --- | --- |
| `POST /api/auth/signup` | Create an account. Returns `confirm: true` when the email must be confirmed first |
| `POST /api/auth/login` | Sign in |
| `POST /api/auth/confirm` | Confirm an email with the link's token and the password |
| `POST /api/auth/forgot` | Email a reset link |
| `POST /api/auth/reset` | Set a new password with the link's token |
| `POST /api/auth/logout` | End this session |
| `GET /api/me` | The signed-in email |
| `DELETE /api/account` | Delete the account. Needs the password |
| `POST /api/sync` | Send and receive changes: `{ since, changes }` |
| `GET /api/photos/<id>` | Get a photo |
| `PUT /api/photos/<id>` | Store a photo: JPEG, up to 2 MB |
| `GET /api/health` | Whether the server and database work |

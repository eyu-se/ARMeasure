# Architecture

```mermaid
flowchart LR
  subgraph Phone
    A[Camera view<br>ARCore or ARKit] --> B[Mobile app]
    R[RoomPlan scanner<br>iPhone Pro] --> B
    B <--> C[(SQLite and photo files)]
  end
  subgraph Server
    D[API] <--> E[(PostgreSQL)]
  end
  B <-->|HTTPS: sync and photos| D
  W[Web app in a browser] <-->|HTTPS| D
  S[shared: maths, room model,<br>drawings, exports, sync rules]
  B -.uses.- S
  W -.uses.- S
  D -.uses.- S
```

The web app and the API are one Next.js program. It runs in one container next to PostgreSQL.

## `shared`

Plain TypeScript with no dependencies. It never touches a screen, a file or the network.

| File | Job |
| --- | --- |
| `geometry.ts` | Lines of sight, corners, arcs, areas, closing a room |
| `ceiling.ts` | Arches, and ceilings that aren't flat |
| `model.ts` | Data types, the corrected room, totals, warnings, edits, units, and checking data from outside |
| `drawing.ts` | The plan and wall views as simple lines and text |
| `exports.ts` | DXF and GLB files |
| `roomplan.ts` | Turns an Apple scan into a room |
| `sync.ts` | Sync messages and conflict rules |

`drawing.ts` describes a drawing without painting it. The phone, web page, PNG and PDF all paint the same description, so they show the same plan.

## `mobile`

React Native with Expo. The `android` and `ios` folders are generated from `app.json` and are not in the repo.

| Path | Job |
| --- | --- |
| `src/app` | Screens: projects, project, room, measure, account |
| `src/components/MeasureRoom.tsx` | The steps of mapping a room |
| `src/components/MeasureOne.tsx` | The single measuring tools |
| `src/components/Camera.tsx` | The camera screen used by both |
| `src/lib/ar.tsx` | Camera tracking, the cursor and what is drawn in the room |
| `src/lib/store.ts` | App state, sync and sign-in |
| `src/lib/native.ts` | Everything kept on the phone |
| `modules/room-scan` | The iPhone Pro scanner, in Swift |

## `web`

| Path | Job |
| --- | --- |
| `app` | Pages: projects (`/`), project (`/p/…`), room (`/r/…`), account and sign-in |
| `app/api` | The API, listed in [data-and-sync.md](data-and-sync.md) |
| `components` | The plan, the 3D view, photos and the page frame |
| `lib/client.ts` | Browser state and sync |
| `lib/pdf.ts` | The PDF, made in the browser |
| `lib/auth.ts`, `syncServer.ts`, `photos.ts`, `db.ts`, `mail.ts` | The server side |

`db.ts` creates and updates the tables on first use.

## `ai`

A Python program that finds the walls in test recordings. It takes waiting recordings from the server and sends results back, so the same program runs on Colab, Kaggle, an own PC, Modal, Runpod or Hugging Face. A small copy without a GPU runs beside the server for Gemini. See [ai/README.md](../ai/README.md).

- Only accounts in `ADMIN_EMAILS` can open the AI settings page.
- Keys for outside services are encrypted in the database and never sent back to the browser.
- Outside services get a wake-up call only. They fetch recordings with the worker key.
- The Gemini key goes only to the helper beside the server.
- Test recordings are deleted after 30 days.

## Security

- Passwords are hashed with scrypt and a random salt.
- Browsers get the session in a cookie that scripts can't read. The phone keeps its token in the system's secure storage.
- Sessions last 60 days. Resetting a password ends all of them.
- Sign-in, sign-up, confirmation and reset are limited per address and per email.
- Sign-in and reset don't reveal whether an account exists. Sign-up does, by saying that the email is already used.
- Everything uploaded is checked before it is stored. Each query is limited to the signed-in user.
- The phone only connects over HTTPS, except to `localhost`.
- Photos are resized and saved again on the phone before upload.
- Camera video used for measuring is not uploaded.

## Builds

GitHub Actions runs on `main` and `stage-*` branches, except where noted.

| Workflow | What it does |
| --- | --- |
| Tests and web build | Runs the tests with a real PostgreSQL, then starts the containers |
| Android APK | Builds `measurements-apk`, signed with a debug key. It can be installed by hand but not published on Google Play |
| iPhone build check | On `stage-*` only. Compiles for iPhone, then starts the app on a simulated one |
| TestFlight | Started by hand. Signs the iPhone app and uploads it to Apple |

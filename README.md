# Measurements

Measure rooms with an Android phone's camera and turn them into dimensioned floor plans. This is stage 2: Android and web, with arches, sloped and uneven ceilings, beams, and DXF and GLB export.

**Accuracy:** the product owner tried stage 1 on a phone and was happy with the result. No tape figures have been recorded yet. The stage 2 shapes have only been tested with a simulated camera.

| Folder | What it is |
| --- | --- |
| `shared` | Measuring maths, the room model, drawings and sync rules, used by everything else |
| `mobile` | Android app (React Native, Expo, ViroReact) |
| `web` | Web app and API (Next.js, PostgreSQL) |

The stage 0 trial app is commit `60d486c`.

## Phone app

Open the repo's **Actions** tab, choose the latest **Android APK** run, and download `measurements-apk`. The phone must [support ARCore](https://developers.google.com/ar/devices).

Everything works without an account or internet. To sync, open **Account and sync** and enter the server's `https://` address. To fill that address in for testers, set a repository variable called `SERVER_URL`.

## Server

The web app, API and database run from `docker-compose.yml`. 

| Setting | Needed for |
| --- | --- |
| `POSTGRES_PASSWORD` | Always. Use only letters and digits |
| `APP_URL` | Password reset. The public address, such as `https://measure.example.com` |
| `SMTP_URL` | Password reset. Such as `smtps://user:password@smtp.example.com:465` |
| `MAIL_FROM` | Password reset. The sender's address |

On Dokploy: create a **Compose** service from this repo and branch, add the settings under Environment, deploy, then add a domain for the `web` service on port 3000 with HTTPS on. The tables are created on first start. Set up backups for the `db` volume.

To run it on your computer, with PostgreSQL running:

```
cd web
npm ci
DATABASE_URL=postgres://user:password@localhost:5432/armeasure npm run dev
```

## Tests

```
cd shared && npm test
cd web && DATABASE_URL=postgres://… npm test    # deletes all accounts in that database
```

## Not in this version

- iPhone (stages 3 and 4). A GitHub check compiles the app for iPhone, but it has never run on one.
- Email confirmation when signing up.
- Doors, windows, arches and niches on curved walls.
- Photos attached to measurements.

# Measurements

Measure rooms with an Android phone's camera and turn them into dimensioned floor plans. This is stage 1: Android and web.

**Not yet proven:** real-world accuracy. The stage 0 trial with a tape has not been run, and stage 1 was built assuming it passes. The camera has only been tested with simulated readings.

| Folder | What it is |
| --- | --- |
| `shared` | Measuring maths, the room model, drawings and sync rules, used by everything else |
| `mobile` | Android app (React Native, Expo, ViroReact) |
| `web` | Web app and API (Next.js, PostgreSQL) |

The stage 0 trial app is on the `main` branch until this branch is merged.

## Phone app

Open the repo's **Actions** tab, choose the latest **Android APK** run, and download `measurements-apk`. The phone must [support ARCore](https://developers.google.com/ar/devices).

Everything works without an account or internet. To sync, open **Account and sync** and enter the server's `https://` address. To fill that address in for testers, set a repository variable called `SERVER_URL`.

## Server

The web app, API and database run from `docker-compose.yml`. It needs one setting, `POSTGRES_PASSWORD`, which should contain only letters and digits.

On Dokploy: create a **Compose** service from this repo and branch, set `POSTGRES_PASSWORD` under Environment, deploy, then add a domain for the `web` service on port 3000 with HTTPS on. The tables are created on first start. Set up backups for the `db` volume.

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

- Password reset and email confirmation. Both need an email service.
- Arches, sloped ceilings, beams, DXF and GLB (stage 2).
- iPhone (stages 3 and 4).
- Doors, windows and niches on curved walls.
- Photos attached to measurements.

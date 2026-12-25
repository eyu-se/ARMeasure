# Measurements

Measure rooms with a phone's camera and turn them into dimensioned floor plans. It has an Android and iPhone app, automatic scanning on an iPhone Pro, and a web app for editing and exporting.

**Accuracy:** the product owner tried stage 1 on a phone and was happy with the result. No tape figures have been recorded yet. Everything after stage 1 has only been tested with a simulated camera, and nothing has been measured on an iPhone.

The spec, decisions, architecture and status are in [`docs`](docs/README.md).

| Folder | What it is |
| --- | --- |
| `ai` | Test program for mapping rooms with AI, with a Colab notebook. Setup is in [`ai/README.md`](ai/README.md) |
| `docs` | Spec, decisions, architecture, data and API, status |
| `shared` | Measuring maths, the room model, drawings and sync rules, used by everything else |
| `mobile` | Android and iPhone app (React Native, Expo, ViroReact). `modules/room-scan` is the iPhone Pro scanner (RoomPlan) |
| `web` | Web app and API (Next.js, PostgreSQL) |

The stage 0 trial app is commit `60d486c`.

## Phone app

Open the repo's **Actions** tab, choose the latest **Android APK** run, and download `measurements-apk`. The phone must [support ARCore](https://developers.google.com/ar/devices).

Everything works without an account or internet. To sync, open **Account and sync** and enter the server's `https://` address. To fill that address in for testers, set a repository variable called `SERVER_URL`.

### iPhone

An iPhone app can only be installed through Apple. This needs an [Apple Developer Program](https://developer.apple.com/programs/) membership.

1. In App Store Connect, create an app with the bundle ID `com.bmtechnology.measurements`.
2. Under **Users and Access > Integrations**, create an App Store Connect API key with the Admin role.
3. In this repo's **Settings > Secrets and variables > Actions**, add `APPLE_TEAM_ID`, `APP_STORE_KEY_ID`, `APP_STORE_ISSUER_ID`, and `APP_STORE_KEY` (the whole text of the `.p8` file). Keep the key out of the code and out of chats.
4. In **Actions**, run **TestFlight**.

This upload has never been run. **Scan a room automatically** appears only on an iPhone Pro or iPad Pro with a LiDAR sensor.

## Server

The web app, API and database run from `docker-compose.yml`. 

| Setting | Needed for |
| --- | --- |
| `POSTGRES_PASSWORD` | Always. Use only letters and digits |
| `APP_URL` | Email. The public address, such as `https://measure.example.com` |
| `SMTP_URL` | Email. Such as `smtps://user:password@smtp.example.com:465` |
| `MAIL_FROM` | Email. The sender's address |

The email settings turn on password reset and email confirmation. Without them, new accounts work straight away, unconfirmed.

Photos are stored in the database, up to 300 per account, so they are part of its backup.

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

## Not tested yet

- Measuring or scanning on a real iPhone. A GitHub check compiles the app and starts it on a simulated one, which has no camera.
- The TestFlight upload.
- Opening the DXF file in AutoCAD.

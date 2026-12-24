# Measure trial

Stage 0 of the Measurements app. It answers one question: can an ordinary Android phone measure rooms well enough?

**Target:** 9 out of 10 straight walls within 3 cm or 1% of the tape length (whichever is larger), after one tape check per room.

**Not yet tried on a real phone.** The maths, the screens and the JavaScript bundle have been tested with a simulated camera. The APK build and the real camera tracking have not.

## Get the app onto a phone

You need a phone that [supports ARCore](https://developers.google.com/ar/devices) with Google Play Services for AR installed.

1. Push this folder to a GitHub repo, on the `main` branch.
2. Open the repo's **Actions** tab and wait for **Android APK** to finish.
3. Download `measure-trial-apk` from that run and unzip it.
4. Copy the `.apk` to the phone, open it, and allow installing from that source.

To build on your own computer instead, you need Android Studio's SDK and JDK 17:

```
npm ci
npx expo prebuild --platform android --no-install
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Expo Go can't run this app, because it uses native AR code.

## Run the trial

Measure at least 5 rooms with straight walls, including one with plain walls and one with poor light.

1. Tap **Measure a room**, name it and switch on the conditions that apply.
2. Point at the bare floor and tap **Set floor**. Check that the height shown looks right.
3. Set each corner in order around the room, standing within about 2 m of it.
4. Tap **All corners set**, then set corner 1 again.
5. Set the ceiling height, or skip it.
6. Measure every wall with a tape and type the lengths in.

The home screen shows the result once enough rooms are finished. **Share spreadsheet** and **Share raw data** export everything.

## How it works

- The cursor is drawn on the floor in 3D, so what you line up on screen is the exact point recorded.
- Each point averages the readings from just before your finger touched the screen, and is refused if the phone was moving.
- The gap between the first and second tap of corner 1 is shared out around the room.
- The tape check rescales every length. The checked wall is left out of the score.
- Results stay on the phone until you share them. The AR library's usage reporting is turned off.

## Code

| File | What it does |
| --- | --- |
| `src/geometry.ts` | All measurement maths and scoring, with no phone code |
| `src/ar.tsx` | Camera tracking and 3D drawing |
| `src/MeasureScreen.tsx` | The measuring steps |
| `src/RoomScreen.tsx` | Plan, tape lengths and errors |
| `src/store.ts` | Saving and sharing |

`npm run check` runs the type check and the tests.

`AGENTS.md` comes from Expo's template and asks for Expo Router. This trial switches its four screens in `App.tsx` instead, because it will be replaced in Stage 1.

# Status

Last updated 25 December 2026.

| Stage | Contents | State | Branch |
| --- | --- | --- | --- |
| 0 | Android accuracy trial | Built. No tape figures recorded | commit `60d486c` |
| 1 | Android and web: tools, room mapping, sync, PDF, PNG | Accepted by the product owner after a phone test | `main` |
| 2 | Arches, sloped and uneven ceilings, beams, DXF, GLB, password reset | Written. Not tried on a phone | `stage-2` |
| 3 | iPhone app, photos, email confirmation, openings on curved walls | Written. Not tried on a phone | `stage-3` |
| 4 | Automatic scanning on iPhone Pro | Written. Has never run | `stage-3` |

`stage-3` includes `stage-2`.

## What was tested, and how

| Part | How it was tested | What that doesn't show |
| --- | --- | --- |
| Measuring maths, drawings, sync rules | Automated tests in `shared/test` | Accuracy in a real room |
| Accounts, sync, photos, reset, confirmation | Automated tests against a real PostgreSQL | A real email service |
| Phone screens and sync | The real screens in a browser, with a simulated camera and a real server | How the camera behaves on a phone |
| Android app | Builds; stage 1 was used on a phone | Stages 2 and 3 on a phone |
| iPhone app | Compiles, and shows its first screen on a simulated iPhone | Measuring |
| iPhone Pro scanning | Compiles; the conversion is tested with made-up scans | The scanner itself |
| DXF and GLB | Opened without errors in independent readers (ezdxf, trimesh) | AutoCAD |
| Server | The containers build and start on GitHub | A public server |

## What is left

**Testing**
- [ ] Try stages 2 and 3 on an Android phone
- [ ] Record tape lengths next to the app's, in at least 5 rooms
- [ ] Measure on an ordinary iPhone
- [ ] Scan rooms on an iPhone Pro or iPad Pro
- [ ] Open a DXF file in AutoCAD

**Setup**
- [ ] Merge `stage-3` into `main`
- [ ] Put the server online with a domain, HTTPS and backups
- [ ] Connect an email service
- [ ] Get an Apple Developer account and run the first TestFlight upload

**Public release**
- [ ] Choose the app name and icon
- [ ] Android release signed with a real key
- [ ] Store pages, screenshots and a privacy policy
- [ ] Replace the root `LICENSE` file, which came with the Expo template

## Known limits

- A curved wall is one circular arc. Other curves have to be split.
- Beams can't start from a curved wall in the camera view.
- The depth of a high niche is a default 30 cm until it is corrected in the web app.
- Moving corners, changing ceiling heights and exporting are only in the web app.

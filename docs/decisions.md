# Decisions

## Product decisions

Made by the product owner in December 2026.

| Topic | Decision |
| --- | --- |
| Product | A brand new app with a mobile and a web part |
| Project type | Measurements only for now, with room to add Models later |
| Phones | Ordinary Android, ordinary iPhone, and iPhone Pro or iPad Pro |
| Accuracy | Camera measurement corrected by one tape reading per room. Target: 9 of 10 walls within 3 cm or 1% |
| Uses | Interior design and 3D; construction and as-built drawings |
| Space | Many separate rooms per project |
| Shapes | Curved walls, arches, sloped and uneven ceilings, niches, columns, beams |
| Exports | PDF, DXF, PNG, GLB |
| Offline | Measuring works without internet and syncs later |
| Users | Anyone who signs up with an email and password |
| Price and language | Free, in English |
| Release | In stages, Android first |

On 25 December 2026 the product owner accepted stage 1, treating its errors as within the acceptable range, and approved the merge. No tape figures were recorded, so the accuracy target has not been shown to be met.

## Technical decisions

### React Native instead of Flutter
The phone, web app and server share one TypeScript library. The same room then gives the same numbers everywhere, and only one copy of the maths needs testing.

### Guided tapping instead of automatic scanning
Ordinary phones have no LiDAR sensor, and Apple's room scanner needs one. Tapping corners works the same way on Android and iPhone.

### Points are set on the floor, not on the walls
Phones track floors better than plain walls. Corners, curves and columns are read where the line of sight meets the floor. Points on walls are calculated from the corners already set.

### ViroReact for the camera
It covers both ARCore on Android and ARKit on iPhone from one codebase.

### RoomPlan through our own small module
Apple's scanner has no React Native equivalent we wanted to depend on. The Swift code only shows the scanner and passes on what it found. Turning that into a room happens in `shared`, where it can be tested without an iPhone.

### Camera values are kept, and the correction is applied when shown
Removing the tape check restores the original numbers. The points as they were tapped are kept separately and never edited.

### Curves are stored the way DXF stores them
Each wall has a "bulge" number, 0 when straight. Curves then export to CAD as true arcs, not short straight pieces.

### Both versions are kept in a conflict
If something is changed in two places while offline, the user chooses. Nothing is merged or overwritten silently.

### PostgreSQL stores everything, including photos
*Changed on 25 December 2026.* The first spec proposed S3-compatible storage for photos. Keeping them in the database means one less service to run and one backup. The cost is a larger database, so accounts are limited to 300 photos. Exports are made on request and not stored.

### Sessions, not signed tokens
A session can be ended at once, on every device, when a password is reset. The database holds only a hash of each session token.

### Email features switch on with the email settings
Without them the server still works: accounts are usable straight away and password reset is unavailable. Accounts made before confirmation existed count as confirmed.

### Confirming an email needs the link and the password
Otherwise someone could sign up with another person's address, and that person's click would switch on an account whose password they don't know.

### DXF release 12
It is an old text format that CAD programs widely support.

## Still open

- App name. "Measurements" is a working name.
- Approval of the mockups, or a list of changes
- Where the server is hosted, and its domain
- Email service
- Apple Developer account
- Phone models to test on

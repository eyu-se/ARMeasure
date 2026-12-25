# Product spec

A mobile and web app for measuring rooms with a phone camera and turning them into dimensioned floor plans. The phone measures. The web app is for viewing, editing and exporting.

## Who it is for

- Interior design and 3D modelling
- Construction and as-built drawings

Anyone can sign up with an email and password. It is free, in English, and works without an account or internet until the user wants to sync.

## Structure

An account holds projects. A project holds many separate rooms and any number of single measurements. Each room has its own plan; rooms are not joined into one floor plan.

The only project type in use is **Measurements**. The type `model` is reserved in the data for a later 3D models project type.

## Single measurements

| Tool | What the user does | Result |
| --- | --- | --- |
| Distance | Sets two points | Straight length |
| Height | Sets a point on the floor, then aims at the top | Vertical height |
| Depth | Sets a point on the front edge, then on the surface behind it | Depth |
| Area | Sets points around a flat surface | Area and perimeter |
| Curve | Sets at least 3 points along a curve | Length along the curve, radius, angle, straight distance across |

## Mapping a room

1. Move the phone slowly until the floor is found, then set it.
2. Set each corner where the walls meet the floor, in order.
3. For a curved wall, set points along its foot.
4. For a corner hidden by furniture, set two points on each of its two walls. The app works out where they meet.
5. Set corner 1 again to close the room, then measure the ceiling height.
6. Add doors, windows, arches, niches, columns, beams, and a sloped or uneven ceiling.
7. Save, then measure one wall with a tape and type in the length.

On an iPhone Pro or iPad Pro with a LiDAR sensor, **Scan a room automatically** replaces steps 1 to 5 and finds doors, windows and openings. The result is an ordinary room and can be edited like any other.

## Shapes

| Shape | Where it can go |
| --- | --- |
| Curved walls | Any wall, as one circular arc |
| Doors, windows, arches | Straight and curved walls. Arches can have a curved top |
| Niches | Straight and curved walls |
| Columns | Anywhere, at any angle |
| Beams | Under the ceiling. In the camera view they start from a straight wall |
| Ceilings | Flat, sloped (a height at each corner) or uneven (extra heights anywhere) |

## Web app

- Plan, each wall from the front, and a simple 3D view
- Change a wall length, move a corner, and add or edit openings, niches, columns, beams and ceiling heights
- Floor area, perimeter, wall area without openings, ceiling height and volume
- Photos on rooms and measurements
- Exports

| Export | Contents |
| --- | --- |
| PDF | Plan and wall views to scale on A4 or A3, with dimensions and totals |
| PNG | The dimensioned plan |
| DXF | Real-size geometry in millimetres, on separate layers, for CAD programs |
| GLB | A plain 3D shell in metres, without furniture or textures |

## Accuracy

One tape reading corrects the scale of the whole room. Target: after the tape check, 9 out of 10 straight walls are within 3 cm or 1% of their tape length, whichever is larger.

Every length shows where it came from: `T` for a tape reading, `*` for camera only, and no mark when it was corrected by the tape check or drawn by hand. The PDF tells readers to check with a tape or laser before ordering, cutting or building, and not to use it for structural or legal purposes.

## Limits

| Limit | Value |
| --- | --- |
| Photos per room or measurement | 10 |
| Photos per account | 300 |
| Projects, rooms and measurements per account | 10,000 in total |
| Password length | 10 to 200 characters |

## Not in this version

Joining rooms into one floor plan, multiple floors, team accounts, payments, and the Models project type.

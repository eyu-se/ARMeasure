# How measuring works

All lengths are metres. A plan point is `[x, z]` on the floor. A point in the room is `[x, y, z]`, with y pointing up. The code is in `shared/src/geometry.ts`, `shared/src/ceiling.ts` and `mobile/src/lib/ar.tsx`.

## From the camera to a point

ARCore or ARKit reports where the phone is and which way it points. The app works out where the middle of the screen lands:

| Aiming at | Calculation |
| --- | --- |
| Floor | Line of sight meets the floor's level. Farther than 8 m is refused |
| Height above a point | Line of sight passes an upright line standing on that point |
| Straight wall | Line of sight meets the upright plane through the wall's two corners |
| Curved wall | Line of sight meets the arc, at the nearest place in front of the phone |
| Underside of a beam | Line of sight meets a level plane above the phone |
| Any surface (single tools) | The surface the phone detected: a flat plane first, then a depth reading, then a single feature |

The floor itself is the median of the levels detected over 0.7 seconds, and at least 5 are needed.

### Setting a point

Touching the screen shakes the phone. The app therefore averages the readings from 0.45 to 0.05 seconds *before* the touch. It refuses the point if there are too few readings or if they wander more than 2.5 cm on the floor or 4 cm elsewhere.

The screen warns the user to move closer when aiming half a degree off would move a floor point by more than 5 cm.

## Closing the room

The user sets corner 1 a second time. The gap between the two is drift that built up while walking. It is shared across the corners in proportion to the distance walked. The app asks the user to try again when the gap is over 10 cm or 2% of the perimeter, whichever is larger. They can keep it anyway.

## Curved walls

A curved wall is one circular arc between two corners. The app fits it to the points tapped along the wall. If a point is more than 8 cm off the arc, the user is asked to tap again or split the wall in two.

The curve is stored as a bulge: `tan(angle / 4)`, as in DXF. Positions along a curved wall are measured along the arc. A niche in a curved wall has a back wall that is longer or shorter than its front, and the areas take that into account.

## Openings and niches

Two opposite corners on one wall make a rectangle. Edges within 8 cm of the floor snap to it. Edges within 6 cm of a flat ceiling snap to that.

A niche's depth is read off its base, so the phone has to be above it. For a niche that is too high, the depth starts at 30 cm and has to be corrected in the web app.

## Arches

At least 3 points along the top are fitted to a part of a circle, or to half an ellipse when the arch is taller than a half circle.

## Ceilings

A ceiling that isn't flat has a height at every corner and optional extra heights anywhere. The app joins them into triangles, so every measured height is kept exactly. Volume and wall areas come from those triangles.

## Tape check

`scale = tape length / camera length` for the chosen wall. Every length is multiplied by it when shown, so areas grow with its square and volumes with its cube. The stored camera values don't change.

Editing the room later keeps the scale. Typing a length for one straight wall moves the corners after it until a wall running in a similar direction takes up the difference, so square corners stay square.

## iPhone Pro scans

RoomPlan returns separate walls, doors, windows and openings. `roomplan.ts`:

1. follows walls end to end, joining ends within 0.5 m
2. moves each corner to where its two walls meet
3. adds curved walls where a gap matches the reported curve
4. places each opening on its wall
5. keeps a ceiling that isn't level

It shows a note for anything the user should check: a scan that didn't go all the way round, walls left out, curves, and openings that didn't match a wall.

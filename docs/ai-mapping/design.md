# Design

## Principle

The AI recognises. The phone and our geometry measure. The user confirms.

```mermaid
flowchart TD
  A[Walk around the room<br>phone records pictures, positions, depth] --> B[Phone checks the scan<br>and picks about 60 sharp pictures]
  B --> C{Internet?}
  C -- no --> D[Keep the scan and<br>send it later]
  D --> C
  C -- yes --> E[Server: AI finds floor line,<br>walls, doors, windows, depth]
  E --> F[Our geometry fits walls<br>and closes the room]
  F --> G[Draft room with a confidence<br>for every wall]
  G --> H[User fixes doubtful walls<br>and adds one tape reading]
  H --> I[Ordinary room:<br>plan, PDF, DXF, GLB]
```

## Steps

### 1. Capture on the phone

The user finds the floor as now, then turns and walks slowly for 40 to 60 seconds. The app records pictures, the phone's position for each, camera details, and depth where available. It warns about speed, light and blur, and shows which directions still need covering.

About 60 sharp, evenly spread pictures are sent, not the video. That is roughly 15 to 25 MB instead of about 80 MB for a one-minute video.

### 2. Recognition on the server

| Output | Used for |
| --- | --- |
| Floor, wall and ceiling areas in each picture | The line where a wall meets the floor or ceiling |
| Distance for every pixel, given the phone's positions | Walls whose foot is hidden by furniture |
| Doors and windows | Openings |

### 3. Measuring

1. Floor line pixels become floor points with the calculation the app uses for tapped points.
2. Depth points above the furniture add evidence for hidden walls.
3. Straight walls are fitted to the points. Walls that are nearly square to each other are made square only when the evidence allows it.
4. Neighbouring walls are crossed to get corners, and the room is closed.
5. Ceiling height comes from the wall and ceiling line.
6. Doors and windows are placed on their walls.

Real size comes from the phone's tracking, as it does today. Door height is only a check, because doors differ.

### 4. Confidence

Every wall gets a level that the user can see:

| Level | Meaning | Shown as |
| --- | --- | --- |
| Good | Seen clearly from several places | Solid line |
| Check | Partly hidden, or the methods disagree | Orange line and a question |
| Guess | Not seen; filled in to close the room | Dashed line. Must be confirmed or fixed |

### 5. Review

The draft opens over the plan. The user can accept, move or remove a wall, or set a single corner by hand in the camera view. The result is saved as an ordinary room, so exports, sync and the tape check work unchanged.

## What we reuse

| Need | Already in the app |
| --- | --- |
| Turning separate walls and openings into a room | `shared/src/roomplan.ts`, written for iPhone Pro scans |
| Floor point calculation | `shared/src/geometry.ts` |
| Editor, tape check, exports, sync | Unchanged |
| Tracking and recording | ViroReact |

## What is new

| Part | Where |
| --- | --- |
| Scan screen and picture selection | `mobile` |
| Scan upload, job list and results | `web` API and database |
| AI worker in Python, started only when there is work | New `ai` folder, on a rented GPU server |
| Wall fitting and confidence | `shared`, so it can be tested without AI |
| Review screen | `mobile` |

The main server doesn't need a GPU.

## Data changes

- `capture` gets a `method`: tapped, LiDAR scan or AI scan.
- Walls get an optional confidence level.
- A new mark on plans and PDFs shows that a length came from an AI scan and has not been checked.

## Other phones

- **Ordinary iPhones:** the same method. ViroReact lists estimated depth for iPhones without LiDAR.
- **iPhone Pro:** keep Apple's scanner.
- **Phones without ARCore:** not supported, as today.

## Limits of the first version

One room at a time, straight walls and a flat ceiling. Curved walls, arches, niches, columns, beams and sloped ceilings are added by hand afterwards.

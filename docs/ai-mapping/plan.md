# Plan

Each stage starts only when the one before it passes.

## Stage A: find out if it works

No product work yet. This stage answers the main question cheaply.

1. Add a hidden **Record for AI test** button that saves pictures, positions and depth.
2. Record 10 real rooms, and measure every wall with a tape.
3. Run the candidate methods on the recordings:
   - A: ARCore depth only, no AI
   - B: AI floor line plus geometry
   - C: MapAnything (Apache version) with the phone's positions
   - D: Depth Anything 3 Base with the phone's positions
   - E: B combined with C or D
4. Compare them with the tape and with setting points by hand.

**The 10 rooms:** 3 easy, 4 furnished, 1 with plain white walls, 1 in poor light, 1 that isn't a rectangle. Use at least 2 phone models if possible.

**Test to pass**

| Measure | Go | Change the plan | Stop |
| --- | --- | --- | --- |
| Rooms with the right number of walls | 8 of 10 | 5 to 7 | Under 5 |
| Wall error without a tape, 9 of 10 walls | Within 10 cm or 3% | Within 20 cm or 6% | Worse |
| Wall error after one tape reading, 9 of 10 walls | Within 5 cm or 1.5% | Within 10 cm or 3% | Worse |

These limits are looser than the app's 3 cm or 1%, because the result is a draft. If method A alone passes, the feature could work offline and cost nothing to run.

## Stage B: first usable version

Scan screen, upload, AI worker, draft room and review screen. Straight walls and ceiling height only.

**Test to pass:** someone who has not used it before gets an acceptable plan of a furnished room in under 3 minutes, with no more than 3 corrections.

## Stage C: doors and windows

**Test to pass:** 8 of 10 doors and 7 of 10 windows found, on the right wall and within 10 cm.

## Stage D: better and cheaper

Choose from: live feedback while scanning, running on the phone without internet, training on our own rooms with the users' permission, curved walls.

## Costs

| Item | Estimate |
| --- | --- |
| GPU time per room | $0.03 to $0.06, for 2 to 4 minutes at about [$0.80 an hour](https://gpurentalprices.com/serverless) |
| 1,000 rooms a month | About $30 to $60, plus storage and start-up time |
| Stage A | Under $20 of GPU time |

The app is free, so accounts need a limit, for example 20 AI scans a month. The processing time is an assumption until Stage A.

## Risks

| Risk | What we do |
| --- | --- |
| Accuracy isn't good enough | Stage A decides before money is spent on screens and servers |
| Users trust a wrong plan | Confidence for every wall, a mark on exports, and a tape reading asked for before export |
| Furniture hides walls | Use depth above the furniture; ask for one corner by hand |
| Mirrors and glass create false walls | Tell users to cover or avoid them; mark as Check |
| Uploads are slow or expensive on mobile data | Send selected pictures only, offer Wi-Fi only, keep scans until there is a connection |
| Pictures of homes are private | Ask first, delete after processing, never train on them without separate permission |
| A model's licence doesn't allow our use | Only Apache 2.0, MIT or similar, checked and recorded for each version |
| Patents | Legal advice before a commercial launch |
| Costs grow with use | Monthly limits, and a switch to turn the feature off |

**Privacy change to approve:** the app currently promises that camera video stays on the phone. AI scans would send pictures to a server. The spec, the camera permission text and the privacy policy must say so first.

## Open decisions

- [ ] Is a draft that needs checking acceptable, or must it be as accurate as setting points?
- [ ] May pictures of rooms be sent to a server?
- [ ] Is it fine that the first version needs internet?
- [ ] Which Android phone will be used for the tests, and does it support ARCore depth?
- [ ] Who records and tapes the 10 rooms?
- [ ] Monthly budget for GPU servers
- [ ] Test the current app on a phone first, or start Stage A alongside it?

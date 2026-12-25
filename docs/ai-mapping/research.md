# Research

Checked on 25 December 2026. Results on project pages are their authors' own claims. We have not run any of these models.

## What others have achieved without LiDAR

| Who | Method | Reported result |
| --- | --- | --- |
| [CubiCasa](https://armls.com/how-accurate-are-cubicasa-floorplan-scans) (commercial) | Phone video, processed on their servers | 95% to 97% accurate on average. On a 5 m wall that is 15 to 25 cm off |
| [Open project, MapAnything](https://github.com/Ashish94312/floor-plan) | Photos, no phone position | Average error 2.9%; 12 of 14 walls within 8% |
| Same project | Video, no phone position | Room sizes within about 10% |
| [Open project, Depth Anything 3](https://github.com/shoraaz/Floor_plan_lidar) | Video, no phone position | 5 to 17 cm over 3 m in short clips; drifts on long walks. Its own 3% wall target was not met |
| [Open project, classic photogrammetry](https://github.com/udaykr-117/capture-to-floorplan) | Video | No plan. Only 4% to 18% of the pictures could be placed, because of plain walls and blur |

**What we take from this**

- Pictures alone are weakest on real size and on long walks. The three open projects ignored the phone's own position. We can use it.
- Classic photogrammetry fails on plain walls. Newer AI models cope better.
- Room by room works better than a whole house in one go. Our app already maps separate rooms.

## Phone tracking

- One study measured an average drift of [3.4 cm on a Nokia 7.1](https://par.nsf.gov/servlets/purl/10358173) after walking away and coming back.
- ARCore's Depth API estimates distance from movement and doesn't need a special sensor. Google says it is [most accurate from about 0.5 to 5 m](https://developers.google.com/ar/develop/unity/depth/overview), and that surfaces with few features are difficult.
- Depth works on [only some ARCore phones](https://codelabs.developers.google.com/codelabs/arcore-rawdepthapi). The design must work without it.

## AI models

Licences decide a lot here. "Non-commercial" models are ruled out, because this is a product even if it is free.

| Model | Job | Licence | Use |
| --- | --- | --- | --- |
| [MapAnything, Apache version](https://github.com/facebookresearch/map-anything) | 3D shape from pictures. Accepts camera positions and depth | Apache 2.0 | **Candidate** |
| [Depth Anything 3, Base and Small](https://github.com/ByteDance-Seed/Depth-Anything-3) | Same. Accepts camera positions | Apache 2.0 | **Candidate** |
| Depth Anything 3, Large and Giant | Same, larger | Non-commercial | No |
| [OWLv2](https://huggingface.co/google/owlv2-base-patch16-ensemble) | Finds doors and windows in a picture | Apache 2.0 | **Candidate** |
| [SpatialLM](https://github.com/manycore-research/SpatialLM) | Walls, doors and windows from 3D points | Weights non-commercial | No |
| [PolyLayout](https://arxiv.org/html/2608.03323v1) | Room outline from pictures with known positions | None stated yet | Watch. Square corners only |

- MapAnything also has a non-commercial version. Only the one named `map-anything-apache` may be used.
- One open project lists Depth Anything 3 Large as Apache 2.0. The model's own page says non-commercial, so we follow that.
- SpatialLM is a useful warning about video: on rooms rebuilt from video it found walls with a score of about 69 out of 100, doors 49 and windows 47 to 51.
- A general AI such as a chat model can describe a room, but shouldn't be used for lengths.

## What our app can already record

The camera library we use, ViroReact 3.6, lists these features for Android. They are in its interface files; we have not tried them on a phone.

| Feature | Gives |
| --- | --- |
| `startRecording` | Video, movement sensors and the phone's position for every picture, with depth where the phone supports it |
| `getDepthMap` | A depth picture in metres, with camera details and position |
| `captureVPSQueryFrame` | One grey picture with camera details and position |
| `getCaptureConditions` | Light, blur and turning speed, to warn the user while scanning |
| `worldMeshEnabled` | A 3D surface of the room built up from depth, on the phone |

This removes what would have been the largest piece of phone work.

## Patents

US patents exist on making floor plans from phone pictures with known camera positions, for example [11,600,049](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11600049), [11,734,861](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11734861) and [12,154,190](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12154190). We have not analysed them. Get a patent lawyer's view before a commercial launch, especially in the US.

## Accuracy simulation

One 5.2 × 4.0 m room, 60 pictures while turning round. The AI marks the line between wall and floor, and geometry does the rest. All error sizes are assumptions.

| Assumed conditions | No tape: 9 of 10 walls within | One tape reading: 9 of 10 within | Walls that meet our target |
| --- | --- | --- | --- |
| Good AI, empty room | 9 cm | 5 cm | 89% |
| Good AI, half of each wall's foot hidden | 9 cm | 6 cm | 79% |
| Average AI, empty room | 16 cm | 10 cm | 57% |
| Average AI, half hidden | 17 cm | 13 cm | 43% |
| Poor AI and tracking | 34 cm | 31 cm | 22% |

How precisely the AI finds the floor line matters most. Hidden walls matter less, as long as part of each wall's foot is visible.

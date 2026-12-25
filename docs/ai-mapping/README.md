# AI room mapping

**Proposal, 25 December 2026. Nothing here is agreed or built yet.**

The idea: walk around a room with an ordinary Android phone, without setting any points, and get the room's plan from the camera and AI. No LiDAR sensor.

## Verdict

**It is possible and worth trying, as a fast first draft that the user checks.** It is not likely to replace careful point setting where every centimetre matters.

| Question | Answer |
| --- | --- |
| Can it work without LiDAR? | Yes. The phone already tracks its own position, which gives real size. AI finds the walls in the pictures |
| How accurate? | Expect most walls within about 5 to 15 cm before a tape check. One tape reading should roughly halve that. This is an estimate until real rooms are tested |
| Will it meet our target of 3 cm or 1%? | Only in good conditions. In the simulation, 43% to 89% of walls met it after one tape reading, against the 90% we want |
| What goes wrong? | Plain white walls, furniture hiding the floor line, mirrors, glass, poor light, fast movement |
| Does it need internet? | At first, yes. The AI models are too heavy for ordinary phones, so they run on a server |
| What does it cost to run? | Roughly $0.03 to $0.06 of server time per room |

## Recommendation

1. **Keep setting points by hand** for rooms that need accuracy, and for offline work.
2. **Add "Scan with AI"** as a second way to start a room. It makes a draft that opens in the editor we already have.
3. **Let the phone do the measuring and the AI do the recognising.** The AI marks where a wall meets the floor. The phone's position and our own geometry turn that into metres. We don't ask an AI to guess lengths.
4. **Test before building.** Record 10 real rooms, measure them with a tape, and compare the methods. Stop or change direction if the numbers are poor.

## Documents

| File | Contents |
| --- | --- |
| [research.md](research.md) | What others have achieved, which AI models we may use, and what our app can already record |
| [design.md](design.md) | How it would work, from the camera to the finished room |
| [plan.md](plan.md) | Stages, tests to pass, costs, risks and open decisions |
| [guidelines.md](guidelines.md) | Rules for scanning, for the screens, and for the AI code |
| [accuracy_simulation.py](accuracy_simulation.py) | The simulation behind the accuracy estimate |

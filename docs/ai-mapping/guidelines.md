# Guidelines

## For people scanning a room

1. Turn on the lights and open the curtains.
2. Move small things away from the walls. Large furniture can stay.
3. Cover large mirrors, or keep them out of view.
4. Start by pointing at bare floor.
5. Hold the phone at chest height, tilted so that both the wall and the floor show.
6. Walk slowly around the middle of the room, facing the walls. Take 40 to 60 seconds.
7. Pass every corner twice, from two places.
8. Finish where you started, facing the same way.
9. Measure one long wall with a tape.

These are starting points. Stage A will show which ones matter.

## For the test rooms

1. Map the room by setting points, as usual, and save it. Don't add a tape check.
2. Open the room and choose **Record and add tape readings**.
3. Record twice.
4. Measure every wall you can reach at floor level, from corner to corner, and type in the lengths.
5. Note anything unusual, such as white walls or a mirror.
6. Send each file. They can be large, so use Wi-Fi.

## For the screens

- Call the result a **draft** until the user has checked it.
- Show doubtful walls before the plan, not hidden in a note.
- Never show a guessed wall as if it had been measured.
- Say what to do, not what failed: "Show the corner behind the sofa", not "Low confidence".
- Always offer setting points by hand. An AI scan must never be the only way.
- Say how much data will be sent before sending it.
- If the AI fails, keep the recording and say so plainly.

## For the measuring code

- The AI gives positions in pictures. Lengths come from the phone's tracking and our geometry.
- Keep the wall fitting apart from the AI models, with tests that need no AI or GPU.
- Return nothing instead of a room that doesn't make sense: crossing walls, under 1 m² of floor, or a ceiling lower than 1.8 m or higher than 6 m.
- Don't force corners to 90 degrees. Many real rooms aren't square.
- Keep the original scan result with the room, as `capture` does for tapped points.

## For AI models

- Record the name, exact version, licence and source of every model in this folder before using it.
- Check the licence of the weights as well as the code. They are often different.
- Don't use non-commercial models, even for a trial that might become the product.
- Never change a model without running the test rooms again and comparing with the last results.

## For testing

- Tape readings are the truth, not another app.
- Use the same rooms every time, and keep some rooms aside that were never used for tuning.
- Report the error that 9 of 10 walls stay within, the worst wall, and how many rooms failed. Never only an average.
- Include difficult rooms, and report failures as failures.

## For privacy

- Ask before the first upload, and explain what is sent and why.
- Send only what is needed. No sound and no location.
- Delete pictures from the server when the draft is ready, and within 24 hours in any case.
- Use rooms for training only with separate permission that can be withdrawn.

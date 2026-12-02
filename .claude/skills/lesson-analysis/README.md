# lesson-analysis

Version 1.0.0

## Need

Course homework and labs are judged against the example video and the design,
not only the task text. Earlier sessions kept asking how to read the video, ran
into the `mkdir` hook, or started building from the text alone and redid the UI
after comparing it with the video.

## Focus

One repeatable path from "here is the lesson" to a requirements file with open
decisions: page text, video frames (fixed interval + scene changes), speech
transcript, design bundle, repo inventory, all merged by timecode.

## Coverage

- Getting page text and video URLs (Chrome, earlier transcripts, DevTools fallback).
- Frame and audio extraction into the session temp folder without `mkdir`.
- Local speech-to-text with `whisper-cli`.
- Parallel frame description by subagents, with a fixed brief.
- The requirements file layout and the decisions step.

Not covered: planning, implementation, recording the user's own demo (see
`demo-video`).

## Cases

- L04 homework (Blast Radius, 2026-12-01): one 7:45 video with audio, 93 frames,
  4 subagents, whisper transcript; output `docs/plans/blast-radius/hw-requirements.md`.

## Related skills

- `demo-video`: records the user's demo after the feature is built.
- `engineering-insights`: append what was learned about the course tooling.

## Changelog

- 1.0.0 (2026-12-01): first version, from the L04 homework analysis. Adds
  scene-change frames, after the 5 s interval missed short UI states.

## Sources

- ffmpeg `select='gt(scene,…)'` and `showinfo` filters: https://ffmpeg.org/ffmpeg-filters.html#select_002c-aselect
- whisper.cpp CLI: https://github.com/ggml-org/whisper.cpp

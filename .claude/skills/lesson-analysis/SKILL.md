---
name: lesson-analysis
description: Use when the user points at a course lesson, lab or homework (an LMS URL, pasted task text, screenshots, "проанализируй домашку/лабу", "разбери видео") and the work has to start from the course materials. Pulls the page text and every lesson video, transcribes the speech, describes every frame through parallel subagents, writes one requirements checklist, has it re-checked by an independent agent, and lists the decisions the user must make. Runs end to end without asking the user how to do these steps.
---

# lesson-analysis

Turns course materials into one requirements file before any planning starts.
The user compares the result with the **example video**, not only with the task
text, so the video is read frame by frame and its speech is transcribed.

Do every step yourself. Do not ask the user how to get the video, where to put
frames, or whether to transcribe. Ask only for the decisions in step 7.

## 1. Collect the sources

1. **Task text.** Use what the user pasted. If only a URL is given, read the page
   with Claude in Chrome (her real browser, signed in): `tabs_context_mcp` →
   new tab → `get_page_text`. The LMS needs her login; headless browsers fail.
2. **Video URLs.** Lesson videos are `<video>` tags on a public CDN. With Chrome:
   `javascript_tool` → `[...document.querySelectorAll('video')].map(v => v.currentSrc || v.src)`.
   Without Chrome tools in the session, find URLs an earlier session already saw:
   ```bash
   grep -ohE 'https://[a-z0-9.-]*b-cdn\.net/[^"\\ ]+\.mp4' ~/.claude/projects/<project-slug>/*.jsonl | sort -u
   ```
   Match the file name (`hw-N.mp4`, `lab-N …`) to the lesson. Only if both fail,
   give the user that one-line JS to run in DevTools and paste back.
3. **Screenshots** in the message: read each one.
4. **Design.** If the task links a design prototype and a local design bundle
   exists, decode it in memory (see `references/design-bundle.md`) and grep the
   components and mock data for the feature.
5. **Repo inventory.** Start one read-only `Explore` agent: what already exists
   for the feature (facade, contracts, routes, hooks, UI, MCP tools, tests,
   specs, INSIGHTS) with file:line. Brief it: no edits, no live app, no SQL.
   Run it in parallel with steps 2–4.

## 2. Probe each video

```bash
ffprobe -v error -show_entries format=duration:stream=codec_type,width,height -of compact "$URL"
```
Note the duration and whether there is an audio stream.

## 3. Extract frames and audio (no `mkdir`)

`mkdir` is blocked by the project hook. Write into the session's own temp folder,
which already exists, with a per-video prefix. The folder is the parent of any
background task output path, or:
```bash
S=$(ls -td /private/tmp/claude-$(id -u)/<project-slug>/*/ | head -1)
```
Then, streaming straight from the URL (no full download into the repo):
```bash
cd "$S"
ffmpeg -nostdin -v error -y -i "$URL" -vf "fps=1/5,scale=1480:-1" v1_%03d.jpg
ffmpeg -nostdin -v info -y -i "$URL" -vf "select='gt(scene,0.08)',showinfo,scale=1480:-1" -fps_mode vfr v1_scene_%03d.jpg 2>&1 | grep -oE 'pts_time:[0-9.]+' > v1_scene_times.txt
ffmpeg -nostdin -v error -y -i "$URL" -vn -ac 1 -ar 16000 v1_audio.wav
```
Fixed frames give the timeline (frame N ≈ (N-1)·5 s); scene-change frames catch
short actions between them (a row expanding, a tooltip, a modal). Line k of
`v1_scene_times.txt` is the time of `v1_scene_k`. `-v info` is required for
`showinfo` to print times; ffmpeg ≥ 7 has no `-vsync` (use `-fps_mode`).

Check before going on: count the files (`ls v1_*.jpg | wc -l` ≈ duration/5,
scene frames > 0, `v1_audio.wav` non-empty). Zero files means the command
failed: rerun with `-v error` to see why; do not continue with missing frames.

## 4. Transcribe the speech (background)

```bash
whisper-cli -m "$HOME/Library/Application Support/superwhisper/ggml-medium.bin" -l uk -t 8 -f "$S/v1_audio.wav" 2>/dev/null
```
Run it with `run_in_background`; it prints timestamped lines to stdout and writes
no files. If the model is missing: `find ~ -name 'ggml-*.bin' -size +10M`.
Course language is Ukrainian; set `-l` to match.

## 5. Describe every frame with parallel subagents

Split the frames into chunks of about 24 and start one `general-purpose` agent
per chunk **in one message**. Give scene frames to the chunk whose time range
holds them. Brief template:

> Read-only: only Read image files; no app, no browser, no edits. Frames are
> `<dir>/v1_NNN.jpg`, one every 5 s, frame N ≈ (N-1)·5 s (+ scene frames
> `v1_scene_K.jpg` at times …). Your range: NNN–MMM. Read every frame in order.
> Per frame: `### v1_NNN — m:ss`; Screen (app, URL, page, tab, tool); Verbatim
> text (all meaningful text exactly, JSON and code included, `[unreadable]`
> where needed); UI details (layout, colours, icons, open/closed state, hover);
> Change vs previous frame, or "same as NNN". End with "Observations for the
> implementer": every requirement or behaviour shown, exact strings, data
> shapes, states, tool names/args/responses, and anything that differs from a
> plain implementation. Do not invent what is not visible.

Report each agent's key findings to the user in two or three lines as it lands.

## 6. Write the requirements file

One file per lesson, English, next to the plans:
`docs/plans/<feature>/hw-requirements.md` (homework) or `lab-requirements.md` (lab).
Sections:
1. What the feature is (2–3 paragraphs).
2. Acceptance criteria, verbatim meaning, as checkboxes with IDs (P1.x, P2.x, P3.x) plus process requirements.
3. Demo video script: the task's "how to check" + what the example video additionally shows.
4. The example video by timecode (table) + speech highlights.
5. UI / behaviour: video vs design vs task text, per element.
6. Tool / API shapes the video shows (names, args, response).
7. Repo facts that shape the implementation (from the inventory, with file:line).
8. Decisions table, every row `_pending_`.

Nothing is skipped: the user's rule is "do as the course does, improve if you
like, but skip nothing". Optional (P3) items are built unless she says otherwise.

## 7. Verify the requirements file (mandatory, before showing it)

Run the whole chain to the end; do not stop at "frames described". Then start
one fresh `general-purpose` agent that did not write the file. Give it the task
text verbatim, the speech transcript, the frame reports' observation sections
and the file path, and the scene frames to read itself. Brief: find every
criterion, process rule, demo step, UI state, string or tool detail present in
the sources but missing or changed in the file, and every claim in the file
with no source; check repo facts (file:line) by opening them. Return a list,
each with source quote and fix. Apply the fixes, then tell the user in two
lines what the check changed. A check that found nothing says what it compared.

## 8. Ask for the decisions, then stop

In chat (Russian), list each place where video, text, design and repo disagree,
or where the repo cannot do what the text assumes, as a table
`# | question | my recommendation`. One recommendation per row, no menus. Wait
for her answers, write them into the decisions table, and only then start the
`implementation-planner`. Every decision also goes into the PR description's "Decisions" section.

## Don't

- Ask the user how to get, cut or read the video.
- Use `mkdir`, write frames into the repo, or download the full video into it.
- Treat the task text alone as the spec, or tick a criterion from memory.
- Start planning or coding before the decisions are answered.
- Put the transcript or frames into a commit.

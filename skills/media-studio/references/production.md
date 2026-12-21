# Edit and deliver a revision

## Inspect the source

Use the current project's tools and lockfile. Check which executables and versions are available. Run commands in a private task directory with distinct input and output paths. Pass filenames as arguments. Keep untrusted strings out of shell commands, filter expressions and executable HTML. Use local, authorized assets and fonts.

```sh
ffprobe -v error -show_format -show_streams -of json "source.mp4"
```

Check duration, start offsets, rotation, dimensions, aspect ratio, frame timestamps, colour space and audio streams. Look at a representative frame and listen to the audio. Map review times to the correct source PTS, especially with variable frame rates. Use proxy media for iteration if needed. Conform the final cut to the source.

## Choose the smallest pipeline

- For a cut, audio repair, reframe, subtitle track or format change, FFmpeg may be enough. For an image, edit at native resolution with the project's image tools. Preserve transparency, orientation and colour where relevant.
- For an existing video project, keep its timeline, assets and renderer. An offline desktop editor does not prevent a portable render from available sources. A Linux worker cannot operate a Mac-only editor or recover an unexported timeline.
- For a designed sequence, use HyperFrames when available. Read the matching local composition and CLI skills for the installed version. If tooling is missing, use a compatible existing pipeline or an authorized, isolated installation. Avoid adding a framework to the user's app just for one render.

## Design motion in HyperFrames

1. Define the canvas, frame rate, duration and timed layers. Match the root `data-composition-id` to its timeline identifier. Keep the composition self-contained with local assets and fonts. Use the installed version's documented timing attributes such as `data-start`, `data-duration` and `data-track-index`.
2. Build a seekable timeline. For GSAP, register a paused timeline on `window.__timelines[compositionId]`. Use absolute cue times derived from speech and action. Avoid wall-clock timers, randomness and autoplay. Scrub backward as well as forward. Set an explicit start state and a legible hold.
3. Use one audio owner. Either mix verified source audio in the composition or render a silent visual layer and mux the edited audio once. Align edit points before combining tracks. Check sync at both ends.
4. Inspect real rendered frames. A page preview alone can hide missing fonts, clipped media, browser dependencies or a last-frame flash. Example for a six-second project with the CLI on PATH, run from its composition directory. Check the installed `--help` and substitute actual cue times and a fresh output path.

```sh
hyperframes lint
hyperframes check --json
hyperframes snapshot --at 0.1,1.6,2.3,5.8 --output review-frames
hyperframes render --output motion-v2.mp4
```

Look at the frame before and after each reveal. Check at the delivery crop, on a phone-sized preview and with captions visible. Compare the source against rendered frames. If a title is already in the footage, use a clear area for a complementary label or leave it alone. For a layered export, use the version's supported alpha format, inspect the alpha and composite over the intended footage before delivery.

### Example of a chapter label

In a six-second shot with a quiet corner, let the viewer see the subject before introducing a short label. In the existing composition, place `#label` in that corner on its own track with `data-start="0.4"` and `data-duration="3.9"`. Add these cues to its paused GSAP timeline, in seconds from the composition start.

```js
tl.fromTo("#label", { opacity: 0, y: 10 },
  { y: 0, opacity: 1, duration: 0.26, ease: "power2.out" }, 0.52);
tl.to("#label", { opacity: 0, y: -6, duration: 0.22, ease: "power2.in" }, 4.04);
```

The label settles by 0.78 s and clears by 4.26 s. Scale the travel to the frame. If a chapter number helps navigation, introduce it one beat earlier. Avoid restating a title already visible in the shot.

## Cut and check with FFmpeg

Example for an SDR clip with square pixels and even dimensions, starting one second in and keeping four seconds. This re-encodes for an accurate cut. Keep a clean master when the brief calls for one. Preserve HDR, multiple languages, alpha or other special requirements with an appropriate pipeline instead of applying this delivery preset blindly.

```sh
ffmpeg -nostdin -n -v error -i "source.mp4" -ss 1 -t 4 \
  -map 0:v:0 -map '0:a:0?' -c:v libx264 -crf 18 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -movflags +faststart "cut-v2.mp4"
ffprobe -v error -show_format -show_streams -of json "cut-v2.mp4"
ffmpeg -nostdin -v error -xerror -i "cut-v2.mp4" -map 0:v:0 -map '0:a?' -f null -
```

Check stream count, format, colour, cadence, expected duration and audio start/end. Inspect the delivered file at each revised note plus the first and last playable frames. Listen for balance, sync, pops, clipping and missing words. Check the source and delivery side by side. Verify private information, guides, reference marks and temporary labels are absent. Report any untested audio or visual checks accurately.

## Temporary render workers

1. Prefer local tools for small work. Before using a paid worker, verify authorization, cost limits, data handling and worker capabilities. Use the installed BB worker or Modal sandbox guidance when available. Check for an existing task-owned job. Resolve an uncertain launch before creating another.
2. Use a bounded command job. Record the worker and job IDs, ownership, exact tool versions, input hashes, time limit and destination. Stage only approved footage, fonts, render source and dependencies. Exclude unrelated files, credentials and chat history. Verify the staged inputs. Use a low-resolution draft or short sample before an expensive final.
3. Check the exit status and the actual output. A paused worker can end its terminal mid-render. Resume the same worker and check its files before retrying any interrupted step. Return the revision, necessary source, timing map and useful logs through the approved channel. Compare hashes and decode the returned media on the receiving host. An ephemeral path is not a delivery.
4. On success, cancellation or failure, preserve required evidence and stop only this job's temporary resources. For a disposable BB machine you created, use `bb machine remove <worker-id> --yes --json` after verifying ownership and exports, then check `bb machine list --all --json` for removal. Suspension can retain storage. Use the owning provider's cleanup for non-BB resources. If export or ownership is uncertain, preserve the work, identify the remaining resource and explain the blocker. Never remove a shared machine, someone else's work or the source media.

[HyperFrames authoring](https://github.com/heygen-com/hyperframes/blob/main/skills/hyperframes/SKILL.md) · [CLI](https://github.com/heygen-com/hyperframes/blob/main/skills/hyperframes-cli/SKILL.md) · [FFmpeg filters](https://ffmpeg.org/ffmpeg-filters.html) · [ffprobe](https://ffmpeg.org/ffprobe.html)

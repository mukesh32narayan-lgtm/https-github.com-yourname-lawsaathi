# English Grammar video series

Short narrated lessons taught by **Maya**, the AI teacher avatar (`assets/ai-avatar-modern.svg`).
Finished videos are in `out/` (1280×720 MP4 with captions).

| # | Lesson | Length |
|---|--------|--------|
| 1 | The Eight Parts of Speech | 3:11 |
| 2 | Nouns | 3:12 |
| 3 | Pronouns | 2:34 |

## Making a lesson

1. Write or edit the script in `lessons.py` (each step = one narrated line + what shows on screen).
2. Narration (offline Kokoro voice, `af_heart`):
   `pip install kokoro-onnx soundfile` and download `kokoro-v1.0.onnx` and `voices-v1.0.bin`
   from https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0, then
   `python3 narrate.py 02-nouns /path/to/model-dir`
3. Video: `node render.js 02-nouns` (needs Playwright + ffmpeg) → `out/02-nouns.mp4`
   `PREVIEW=10,42 node render.js 02-nouns` saves still frames at those seconds instead.

Run `narrate.py` again after changing a script: `render.js` uses the copy of the script saved in the timeline.

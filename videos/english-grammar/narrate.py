"""Step 1: turn a lesson script into narration audio and a timeline.

Usage: python3 narrate.py <lesson-slug> <kokoro-model-dir>
Writes build/<slug>/audio.wav and build/<slug>/timeline.json.
"""
import json, os, sys
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
from lessons import LESSONS

FPS = 24
VOICE = os.environ.get("VOICE", "af_heart")
GAP, SCENE_GAP, LEAD = 0.45, 0.35, 0.6

slug, model_dir = sys.argv[1], sys.argv[2]
lesson = next(l for l in LESSONS if l["slug"] == slug)
k = Kokoro(os.path.join(model_dir, "kokoro-v1.0.onnx"), os.path.join(model_dir, "voices-v1.0.bin"))
SR = 24000

chunks, steps, T = [np.zeros(int(LEAD * SR), np.float32)], [], LEAD
for si, sc in enumerate(lesson["scenes"]):
    if si:
        chunks.append(np.zeros(int(SCENE_GAP * SR), np.float32)); T += SCENE_GAP
    for st in sc["steps"]:
        if "pause" in st:
            a, cap = np.zeros(int(st["pause"] * SR), np.float32), "Pause and think…"
        else:
            a, sr = k.create(st["say"], voice=VOICE, speed=0.95, lang="en-us")
            assert sr == SR
            a = np.concatenate([a.astype(np.float32), np.zeros(int(GAP * SR), np.float32)])
            cap = st["say"]
        dur = len(a) / SR
        # mouth movement: loudness per video frame
        hop = SR // FPS
        rms = [float(np.sqrt(np.mean(a[i:i + hop] ** 2))) if len(a[i:i + hop]) else 0.0 for i in range(0, len(a), hop)]
        steps.append({"scene": si, "r": st["r"], "start": T, "dur": dur, "cap": cap, "rms": rms})
        chunks.append(a); T += dur
        print(f"scene {si} step {len(steps)}: {dur:.1f}s", flush=True)
chunks.append(np.zeros(int(1.0 * SR), np.float32)); T += 1.0

allr = np.concatenate([s["rms"] for s in steps if s["rms"]])
ref = float(np.percentile(allr[allr > 0.005], 90)) if (allr > 0.005).any() else 1.0
for s in steps:
    s["amp"] = [round(float(min(1, max(0, (x / ref - 0.15) / 0.85))), 3) for x in s.pop("rms")]

out = os.path.join("build", slug); os.makedirs(out, exist_ok=True)
sf.write(os.path.join(out, "audio.wav"), np.concatenate(chunks), SR)
json.dump({"title": lesson["title"], "fps": FPS, "total": T, "scenes": lesson["scenes"], "steps": steps},
          open(os.path.join(out, "timeline.json"), "w"))
print(f"total {T:.1f}s")

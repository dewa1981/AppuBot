"""Takes from caramel.py itself, for parity with caramel.node: python reference.py <caramel-2 checkout> <weights> <out>.

Writes cases.json (each case's token ids, voice, seed, steps, takes and timing) and per take <case>-<k>.audio.f32 and
<case>-<k>.patches.f32 (raw float32), unscored and unmastered.
"""
import json, sys, time
from pathlib import Path

repo, weights, out = map(Path, sys.argv[1:4])
sys.path.insert(0, str(repo))
import mlx.core as mx
import numpy as np
import caramel

CASES = [
    {"id": "short-f1", "text": "Done. I booked the table for Friday evening.", "voice": "caramel-2-female", "style": "normal", "takes": 1},
    {"id": "chat-m1", "text": "Hmm, I checked your calendar, and you're free after four.", "voice": "caramel-2-male", "style": "normal", "takes": 1},
    {"id": "warm-f4", "text": "Oh wow, you actually finished the whole thing? That's amazing!", "voice": "caramel-2-female", "style": "happy", "takes": 4},
]

out.mkdir(parents=True, exist_ok=True)
engine = caramel.CaramelEngine(weights)
results = []
for case in CASES:
    prompt = f"({caramel.STYLES[case['style']]}){case['text']}" if caramel.STYLES[case["style"]] else case["text"]
    ids = engine.tokenizer.encode(prompt) + [caramel.AUDIO_START_ID]
    t = time.perf_counter()
    takes = engine._patches_batch(case["text"], case["voice"], 697, 16, case["style"], "cosine125_180", case["takes"])
    took = time.perf_counter() - t
    lens = []
    for k, (patches, stopped) in enumerate(takes):
        audio = engine.vocoder.decode(patches)
        np.asarray(audio, dtype=np.float32).tofile(out / f"{case['id']}-{k}.audio.f32")
        np.array(patches.astype(mx.float32), dtype=np.float32).tofile(out / f"{case['id']}-{k}.patches.f32")
        lens.append({"samples": int(len(audio)), "stopped": bool(stopped)})
    results.append({**case, "ids": ids, "seed": 697, "steps": 16, "seconds": round(took, 2), "out": lens})
    print(case["id"], lens, f"{took:.1f}s", flush=True)
(out / "cases.json").write_text(json.dumps(results, indent=1))

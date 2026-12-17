"""Where caramel.py's time goes on one line, split as the module's CARAMEL_PROFILE splits it: python bench.py <caramel-2 checkout> <weights>."""
import sys, time
from pathlib import Path

repo, weights = map(Path, sys.argv[1:3])
sys.path.insert(0, str(repo))
import mlx.core as mx
import caramel

for name, m, k, n in (("flow mlp 22x1024x8192", 22, 1024, 8192), ("step mlp 1x2048x6144", 1, 2048, 6144), ("step qkv 1x2048x2560", 1, 2048, 2560)):
    w = mx.random.normal((n, k)).astype(mx.bfloat16)
    x = mx.random.normal((m, k)).astype(mx.bfloat16)
    mx.eval(w, x)
    for _ in range(5):
        mx.eval(x @ w.T)
    t = time.perf_counter()
    for _ in range(100):
        mx.eval(x @ w.T)
    print(f"{name}: {(time.perf_counter() - t) * 10:.3f} ms", flush=True)

engine = caramel.CaramelEngine(weights)
print("device", mx.default_device(), flush=True)
for run in range(2):
    t0 = time.perf_counter()
    lm_h, res_h, prefix_cond, caches, prefix_len, cap, cache_len = engine._prepare_prefix("Done. I booked the table for Friday evening.", "caramel-2-female", "normal", "cosine125_180")
    m = engine.model
    mx.random.seed(697)
    dts, ws, t_embs, zero = engine._get_schedule(16, "cosine125_180")
    flow_step, ar_step = engine._get_flow_step(1), engine._get_ar_step(cache_len, 1)
    noise = mx.random.normal((cap, 1, engine.patch_size, engine.feat_dim), dtype=mx.bfloat16)
    mx.eval(lm_h, res_h, prefix_cond, noise, *caches)
    prefill = time.perf_counter() - t0
    flow = step = 0.0
    n = 0
    for i in range(cap):
        t = time.perf_counter()
        mu = mx.concatenate([m.lm_to_dit_proj(lm_h), m.res_to_dit_proj(res_h)], axis=-1).reshape(1, 2, -1)
        both_mu = mx.concatenate([mu, mx.zeros_like(mu)], axis=0)
        cp = m.estimator.cond_proj(prefix_cond)
        both_cond = mx.concatenate([cp, cp], axis=0)
        x = noise[i]
        for j in range(zero, 16):
            x = flow_step(x, both_mu, t_embs[j], both_cond, ws[j], dts[j])
        mx.eval(x)
        flow += time.perf_counter() - t
        t = time.perf_counter()
        out = ar_step(lm_h, x, mx.array(prefix_len + i, dtype=mx.int32), *caches)
        stop, lm_h, res_h, caches = out[0], out[1], out[2], out[3:]
        prefix_cond = x
        mx.eval(stop, lm_h, res_h, *caches)
        step += time.perf_counter() - t
        n += 1
        if i > 2 and int(stop[0].item()) == 1:
            break
    print(f"caramel.py: {n} patches, prefill {prefill*1000:.0f} ms, flow {flow*1000:.0f} ms, step {step*1000:.0f} ms", flush=True)

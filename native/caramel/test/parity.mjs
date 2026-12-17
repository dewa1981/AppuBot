// caramel.node against caramel.py's own takes (reference.py): node parity.mjs <caramel.node> <weights> <reference out>.
// The two run the same graph from the same noise, so their takes should match closely; prints how closely.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [addonPath, weights, refDir] = process.argv.slice(2);
const m = { exports: {} };
process.dlopen(m, addonPath);
const caramel = m.exports;
const cfg = JSON.parse(readFileSync(join(weights, 'config.json'), 'utf8'));
const b = cfg.backbone;
const shape = (s, kv) => ({ hidden: s.hidden_size, intermediate: s.intermediate_size, layers: s.num_layers, heads: s.num_heads, kvHeads: kv, headDim: s.head_dim });
const config = {
  backbone: shape(b, b.num_kv_heads), encoder: shape(cfg.encoder, b.num_kv_heads), flow: shape(cfg.flow, b.num_kv_heads),
  vocabSize: b.vocab_size, residualLayers: b.residual_layers, residualNoRope: b.residual_no_rope ? 1 : 0, rmsEps: b.rms_eps,
  ropeTheta: b.rope_theta, maxPos: b.max_pos, ropeOrigMaxPos: b.rope_orig_max_pos, ropeShortFactor: b.rope_short_factor,
  ropeLongFactor: b.rope_long_factor, patchSize: cfg.patch_size, featDim: cfg.feat_dim, maxLength: cfg.max_length,
  fsqScale: cfg.fsq_scale, sampleRate: cfg.sample_rate, vocoderRates: cfg.vocoder_rates,
};
let t = performance.now();
const engine = caramel.open({ model: join(weights, 'model.safetensors'), vocoder: join(weights, 'vocoder.safetensors'), voices: join(weights, 'voices.safetensors'), config, memoryLimit: 6 * 2 ** 30, cacheLimit: 256 * 2 ** 20 });
console.log(`open ${((performance.now() - t) / 1000).toFixed(1)} s`, caramel.voices(engine).map((v) => `${v.name} (${v.vec.length})`).join(', '));

const f32 = (p) => { const b = readFileSync(p); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
function compare(a, r) {
  const n = Math.min(a.length, r.length);
  let maxAbs = 0, dot = 0, aa = 0, rr = 0, err = 0;
  for (let i = 0; i < n; i++) { const d = a[i] - r[i]; maxAbs = Math.max(maxAbs, Math.abs(d)); dot += a[i] * r[i]; aa += a[i] * a[i]; rr += r[i] * r[i]; err += d * d; }
  return { n, lengths: [a.length, r.length], maxAbs: +maxAbs.toFixed(5), corr: +(dot / Math.sqrt(aa * rr || 1)).toFixed(5), snrDb: +(10 * Math.log10(rr / (err || 1e-20))).toFixed(1) };
}

const cases = JSON.parse(readFileSync(join(refDir, 'cases.json'), 'utf8'));
let worst = Infinity;
const report = [];
for (const c of cases) {
  for (const pass of [0, 1]) {
    caramel.memory(true);
    t = performance.now();
    const takes = caramel.generate(engine, { ids: Int32Array.from(c.ids), voice: c.voice, seed: c.seed, steps: c.steps, takes: c.takes });
    const took = (performance.now() - t) / 1000;
    if (pass === 0) continue;
    const mem = caramel.memory();
    takes.forEach((take, k) => {
      const audio = compare(take.audio, f32(join(refDir, `${c.id}-${k}.audio.f32`)));
      const patches = compare(take.patches, f32(join(refDir, `${c.id}-${k}.patches.f32`)));
      const row = { case: c.id, take: k, stopped: [take.stopped, c.out[k].stopped], seconds: [+took.toFixed(2), c.seconds], audio, patches, peakGb: +(mem.peak / 2 ** 30).toFixed(2) };
      report.push(row);
      console.log(JSON.stringify(row));
      worst = Math.min(worst, audio.lengths[0] === audio.lengths[1] ? audio.corr : -1);
    });
  }
}
console.log(`worst audio correlation ${worst}`);
if (process.env.PARITY_MIN && worst < Number(process.env.PARITY_MIN)) process.exit(1);

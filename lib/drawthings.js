import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { CFG, DT_MODELS } from './config.js';

const run = promisify(execFile);

export function tierOf(name) {
  const t = CFG.tiers[name]; if (!t) throw new Error(`unknown tier: ${name}`);
  return t;
}

/**
 * NOTE on batching: draw-things-cli has no batch flag, but --config-json accepts
 * batchSize. That renders N images of the SAME prompt at different seeds — it does
 * NOT speed up rendering N different prompts, which is our actual workload. So we
 * use it only for --samples (seed robustness when judging a prompt). To amortise the
 * ~7-18s model load across different prompts you need --remote against a persistent
 * server; that is what CFG.remoteUrl enables.
 */
function args({ prompt, out, seed, tier, samples }) {
  const t = tierOf(tier);
  const a = ['generate', '--model', CFG.model, '--prompt', prompt,
             '--output', out, '--models-dir', DT_MODELS,
             '--disable-preview', '--offline'];
  const cfgJson = { steps: t.steps, guidanceScale: CFG.cfg, width: t.width, height: t.height };
  if (samples > 1) cfgJson.batchSize = samples;
  a.push('--config-json', JSON.stringify(cfgJson));
  a.push('--steps', String(t.steps), '--cfg', String(CFG.cfg),
         '--width', String(t.width), '--height', String(t.height));
  if (seed != null) a.push('--seed', String(seed));
  if (CFG.remoteUrl) {
    const u = new URL(CFG.remoteUrl);
    a.push('--remote', '--remote-url', u.hostname, '--remote-port', u.port || '7859');
  }
  return a;
}

export async function capabilities() {
  try {
    const r = await run(CFG.dtCli, ['--version'], { timeout: 20000 });
    return { ok: true, version: (r.stdout || '').trim() };
  } catch (e) {
    throw new Error(`cannot run "${CFG.dtCli}". Install the prebuilt binary from ` +
      `https://github.com/drawthingsai/draw-things-community/releases`);
  }
}

export async function generateAll(cands, imgDir, { onProgress, tier = CFG.tier, samples = 1 } = {}) {
  fs.mkdirSync(imgDir, { recursive: true });
  const done = [];
  for (const c of cands) {
    const stem = tier === 'draft' ? c.id : `${c.id}@${tier}`;
    const out = path.join(imgDir, `${stem}.png`);
    const t0 = Date.now();
    try {
      await run(CFG.dtCli, args({ prompt: c.prompt, out, seed: c.seed, tier, samples }),
                { timeout: 20 * 60 * 1000, maxBuffer: 1 << 24 });
      // batchSize>1 makes the CLI write <stem>-0000.png ... instead of <stem>.png
      const produced = fs.existsSync(out) ? out
        : fs.readdirSync(imgDir).filter(f => f.startsWith(stem + '-') && f.endsWith('.png'))
            .map(f => path.join(imgDir, f)).sort()[0];
      if (produced) {
        if (tier === 'draft') c.image = path.basename(produced);
        else (c.renders ||= {})[tier] = path.basename(produced);
      }
      onProgress?.(c, Math.round((Date.now() - t0) / 1000), !!produced);
    } catch (e) {
      onProgress?.(c, Math.round((Date.now() - t0) / 1000), false, e.message?.slice(0, 160));
    }
  }
  return done;
}

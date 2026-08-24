import os from 'os';
import path from 'path';

export const HOME = os.homedir();

// Draw Things (sandboxed app) keeps its models here; draw-things-cli defaults to it too.
export const DT_MODELS = path.join(HOME,
  'Library/Containers/com.liuliu.draw-things/Data/Documents/Models');

export const CFG = {
  ollamaUrl: process.env.OLLAMA_URL || 'http://localhost:11434',
  // Qwen tracks Tongyi's Chinese Z-Image template best; override with --llm.
  llm: process.env.IMGFORGE_LLM || 'qwen3.5-heretic',
  dtCli: process.env.DT_CLI || 'draw-things-cli',
  model: process.env.IMGFORGE_MODEL || 'z_image_turbo_1.0_q6p.ckpt',
  // Z-Image Turbo is an 8-step distilled model: fewer degrades badly, more buys
  // almost nothing. So steps stay fixed and RESOLUTION is the quality/speed dial.
  // Measured on M2 Pro, 8 steps: 512px 27.9s | 768px 53.2s | 1024px 100.0s.
  cfg: Number(process.env.IMGFORGE_CFG || 1.0),
  tiers: {
    draft:   { width: 512,  height: 512,  steps: 8 },   // ~28s  — default, iterate fast
    review:  { width: 768,  height: 768,  steps: 8 },   // ~53s
    final:   { width: 1024, height: 1024, steps: 8 },   // ~100s — only for winners
  },
  tier: process.env.IMGFORGE_TIER || 'draft',
  remoteUrl: process.env.IMGFORGE_REMOTE || null,   // persistent server: saves model load
  port: Number(process.env.IMGFORGE_PORT || 8848),
  runsDir: path.join(process.cwd(), 'runs'),
};

export const K_FACTOR = 24;
export const START_ELO = 1200;

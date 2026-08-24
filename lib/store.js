import fs from 'fs';
import path from 'path';
import { CFG } from './config.js';

export function runDir(name) { return path.join(CFG.runsDir, name); }
export function statePath(name) { return path.join(runDir(name), 'state.json'); }

export function load(name) {
  const p = statePath(name);
  if (!fs.existsSync(p)) throw new Error(`no such run: ${name} (try: imgforge init)`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function save(state) {
  const d = runDir(state.name);
  fs.mkdirSync(path.join(d, 'images'), { recursive: true });
  fs.writeFileSync(statePath(state.name), JSON.stringify(state, null, 2));
  return state;
}

export function listRuns() {
  if (!fs.existsSync(CFG.runsDir)) return [];
  return fs.readdirSync(CFG.runsDir)
    .filter(f => fs.existsSync(statePath(f)));
}

export function newState(name, base, guidance, niches) {
  return {
    name, base, guidance,
    createdAt: new Date().toISOString(),
    generation: 0,
    niches,              // [{id, label, direction}]
    candidates: [],      // [{id, niche, gen, prompt, image, elo, wins, losses, draws, parent}]
    votes: [],           // [{a, b, winner, at, notes?}]
    ledger: [],          // standing critique rules the user marked as global
    nextId: 1,
  };
}

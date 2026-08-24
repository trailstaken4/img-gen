import fs from 'fs';
import path from 'path';
import { runDir } from './store.js';
import { chat } from './ollama.js';

/**
 * Base prompts are versioned on disk, never overwritten. `base/current.txt` is a
 * pointer copy for convenience; base/v1.txt, v2.txt ... are the archive, and
 * base/history.json records why each version came to exist.
 */
export function baseDir(name) { return path.join(runDir(name), 'base'); }

export function writeBase(state, text, note) {
  const d = baseDir(state.name);
  fs.mkdirSync(d, { recursive: true });
  const hp = path.join(d, 'history.json');
  const hist = fs.existsSync(hp) ? JSON.parse(fs.readFileSync(hp, 'utf8')) : [];
  const version = hist.length + 1;
  fs.writeFileSync(path.join(d, `v${version}.txt`), text + '\n');
  fs.writeFileSync(path.join(d, 'current.txt'), text + '\n');
  hist.push({ version, note, at: new Date().toISOString(), text });
  fs.writeFileSync(hp, JSON.stringify(hist, null, 2));
  state.base = text;
  state.baseVersion = version;
  return version;
}

export function baseHistory(name) {
  const hp = path.join(baseDir(name), 'history.json');
  return fs.existsSync(hp) ? JSON.parse(fs.readFileSync(hp, 'utf8')) : [];
}

/**
 * Distil an improved BASE prompt from what the human actually preferred. This is
 * deliberately NOT the top-Elo prompt: it should capture the qualities that won
 * across directions while staying open enough for niches to diverge from again.
 */
export async function distil(state, opts = {}) {
  const ranked = [...state.candidates].filter(c => c.wins + c.losses > 0)
    .sort((a, b) => b.elo - a.elo);
  if (!ranked.length) throw new Error('no rated candidates yet — vote first (imgforge serve)');

  const top = ranked.slice(0, 4).map((c, i) => `#${i + 1} (Elo ${c.elo}, ${c.wins}W/${c.losses}L):\n${c.prompt}`);
  const bottom = ranked.slice(-3).map(c => `(Elo ${c.elo}):\n${c.prompt}`);

  const out = await chat([{
    role: 'user',
    content: `Improve the BASE prompt for an image-generation run, using human preference data.

ORIGINAL BASE (v${state.baseVersion || 1}): ${state.base}
${state.guidance ? `ABSOLUTE CONSTRAINTS: ${state.guidance}` : ''}

HIGHEST RATED so far:
${top.join('\n\n')}

LOWEST RATED so far:
${bottom.join('\n\n')}

Write a new BASE prompt. It must:
- keep the original subject and intent intact;
- absorb the qualities that recur in the highest rated and avoid those in the lowest;
- stay a COMPACT brief (40-90 words), not a finished image prompt — several distinct
  directions must still be able to branch from it. Do not bake in one specific medium,
  palette or vantage that the winners happened to share; that would collapse the search.
- respect every absolute constraint above.

Return ONLY the new base prompt text, nothing else.`,
  }], { temperature: 0.7, ...opts });

  return out.replace(/^["']|["']$/g, '').trim();
}

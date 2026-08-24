import { chat } from './ollama.js';
import { ledgerText, localNotes } from './critique.js';

// Z-Image house rules. It has no negative-prompt channel, so every constraint has to
// live inside the prompt text itself, and meta-tags ("8K", "masterpiece") hurt it.
const HOUSE = `
Write for Z-Image-Turbo. Hard rules:
- One cohesive natural-language paragraph. No bullet lists, no JSON, no key:value tags.
- Objective and concrete. No metaphor, no emotional editorialising.
- Never emit meta-tags: "8K", "masterpiece", "best quality", "ultra-detailed", "trending on".
- There is NO negative prompt. Any exclusion must be phrased positively as what IS present.
- Any text that should appear in the image must be wrapped in "double quotes".`;

export async function seedNiches(base, guidance, n, opts = {}) {
  // Line format, not JSON: small models mangle quoting and truncate long JSON arrays,
  // which silently costs whole directions.
  const ask = `You are directing a set of DISTINCT visual interpretations of one subject.

SUBJECT (must survive in every interpretation): ${base}
${guidance ? `USER CONSTRAINTS (absolute, apply to all): ${guidance}` : ''}

Invent exactly ${n} genuinely different creative DIRECTIONS. They must differ on axes that
change the image fundamentally — medium, era, vantage point, palette, light, scale — not
merely on adjectives. Two directions that would produce similar images are a failure.

Output exactly ${n} lines, one per direction, in this format and nothing else:
LABEL | one sentence describing the treatment

LABEL is 2-4 words. Do not number the lines. Do not add any other text.`;

  const parse = txt => txt.split('\n')
    .map(l => l.trim())
    .filter(l => l.includes('|'))
    .map(l => {
      const i = l.indexOf('|');
      return {
        label: l.slice(0, i).replace(/^[-*\d.)\s]+/, '').replace(/["']/g, '').trim(),
        direction: l.slice(i + 1).replace(/["']/g, '').trim(),
      };
    })
    .filter(d => d.label && d.direction.length > 15);

  let found = parse(await chat([{ role: 'user', content: ask }], { temperature: 1.0, ...opts }));
  if (found.length < n) {   // one retry, hotter, before giving up on the shortfall
    const again = parse(await chat([{ role: 'user', content: ask }], { temperature: 1.15, ...opts }));
    const seen = new Set(found.map(d => d.label.toLowerCase()));
    for (const d of again) if (!seen.has(d.label.toLowerCase())) found.push(d);
  }
  if (!found.length) throw new Error('model returned no usable directions; try --niches 3 or another --llm');
  return found.slice(0, n).map((d, i) => ({ id: `n${i + 1}`, ...d }));
}

function evidence(state, nicheId) {
  const by = Object.fromEntries(state.candidates.map(c => [c.id, c]));
  const lines = [];
  for (const v of state.votes.slice(-14)) {
    const A = by[v.a], B = by[v.b];
    if (!A || !B || v.winner === 'draw') continue;
    const [w, l] = v.winner === 'a' ? [A, B] : [B, A];
    // Cross-niche losses still teach the direction something about taste.
    if (w.niche !== nicheId && l.niche !== nicheId) continue;
    lines.push(`PREFERRED: ${w.prompt}\nOVER:      ${l.prompt}`);
  }
  return lines.slice(-6);
}

export async function mutate(state, niche, count, opts = {}) {
  const mine = state.candidates.filter(c => c.niche === niche.id);
  const best = [...mine].sort((a, b) => b.elo - a.elo).slice(0, 2);
  const ev = evidence(state, niche.id);
  const ledger = ledgerText(state);
  const local = localNotes(state, niche.id);
  const siblings = state.niches.filter(n => n.id !== niche.id)
    .map(n => `- ${n.label}: ${n.direction}`).join('\n');

  const content = `Write ONE new prompt variant for one direction in a prompt-evolution run.

SUBJECT (must survive in all of them): ${state.base}
${state.guidance ? `USER CONSTRAINTS (absolute — never violate): ${state.guidance}` : ''}

THIS DIRECTION — "${niche.label}": ${niche.direction}

OTHER DIRECTIONS being explored in parallel. Stay clearly distinct from these; do NOT
drift toward them, even if they seem to be winning:
${siblings || '(none)'}

${best.length ? `CURRENT BEST IN THIS DIRECTION (Elo ${best[0].elo}):\n${best[0].prompt}` : ''}
${best[1] ? `\nRUNNER-UP (Elo ${best[1].elo}):\n${best[1].prompt}` : ''}

${ledger ? `STANDING RULES from the person's written feedback. These are explicit and
outrank anything you infer from the win/loss pairs below:\n\n${ledger}\n` : ''}
${local.length ? `WRITTEN NOTES ABOUT THIS DIRECTION SPECIFICALLY:\n${local.map(s => '- ' + s).join('\n')}\n` : ''}
${ev.length ? `WIN/LOSS PAIRS — weaker evidence, since you cannot see the images. Use them
only to break ties the written notes above do not settle — infer what the person actually likes and push that
way, without abandoning this direction:\n\n${ev.join('\n\n')}` : 'No human preferences recorded yet — explore widely within this direction.'}

It must be a real variation of the current best, not a reword: change specific choices of light,
material, vantage, palette, subject staging or lens. Keep it 120-220 words. This run seeks several
different good images, not one global optimum.
${HOUSE}
`;

  // One prompt per call, plain prose. Asking a small model for a JSON array of
  // 200-word strings truncates mid-string often enough to lose whole niches; this
  // also lets each call see its siblings and deliberately diverge from them.
  const out = [];
  for (let i = 0; i < count; i++) {
    const sibling = out.length
      ? `\n\nALREADY WRITTEN THIS ROUND — your prompt must differ from these in concrete
choices, not just wording:\n\n${out.map((p, k) => `(${k + 1}) ${p}`).join('\n\n')}`
      : '';
    const text = await chat(
      [{ role: 'user', content: content + sibling + `\n\nReturn ONLY the prompt paragraph itself — no preamble, no numbering, no quotes.` }],
      { temperature: 1.05, ...opts });
    const clean = text.replace(/^["'\s]+|["'\s]+$/g, '').replace(/^\d+[.)]\s*/, '').trim();
    if (clean.length > 40) out.push(clean);
  }
  return out;
}

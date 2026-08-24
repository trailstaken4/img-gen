import { chat } from './ollama.js';

/**
 * Two scopes, deliberately. A note about ONE image ("the fog reads as haze here")
 * must not become a rule that rewrites every direction — that is how a search with
 * several maxima collapses into one. Only notes the user marks `global` are promoted
 * to the ledger and applied everywhere.
 */
export function addNotes(state, vote, notes) {
  if (!notes) return;
  vote.notes = notes;

  // Also hang the notes on the candidates themselves, so when an image reappears in a
  // later pair the UI can show what was already said about it instead of asking again.
  const A = state.candidates.find(c => c.id === vote.a);
  const B = state.candidates.find(c => c.id === vote.b);
  const [w, l] = vote.winner === 'a' ? [A, B] : [B, A];
  const stamp = (c, liked, disliked) => {
    if (!c) return;
    c.notes ||= [];
    if (liked?.trim()) c.notes.push({ kind: 'liked', text: liked.trim(), gen: state.generation });
    if (disliked?.trim()) c.notes.push({ kind: 'disliked', text: disliked.trim(), gen: state.generation });
    if (c.notes.length > 6) c.notes = c.notes.slice(-6);
  };
  if (vote.winner !== 'draw') {
    stamp(w, notes.winnerLiked, notes.winnerDisliked);
    stamp(l, notes.loserLiked, notes.loserDisliked);
  }
  if (notes.scope === 'global') {
    for (const [k, v] of Object.entries(notes)) {
      if (k === 'scope' || !v?.trim()) continue;
      const positive = k.endsWith('Liked');
      state.ledger.push({
        text: v.trim(), kind: positive ? 'seek' : 'avoid',
        at: new Date().toISOString(),
      });
    }
  }
}

export function ledgerText(state, max = 8) {
  // Newest last, capped: small models degrade badly on long, partly-contradictory lists.
  const seek = state.ledger.filter(r => r.kind === 'seek').slice(-max);
  const avoid = state.ledger.filter(r => r.kind === 'avoid').slice(-max);
  if (!seek.length && !avoid.length) return '';
  return [
    seek.length ? `ALWAYS SEEK:\n${seek.map(r => '- ' + r.text).join('\n')}` : '',
    avoid.length ? `ALWAYS AVOID:\n${avoid.map(r => '- ' + r.text).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

/** Local notes attached to this niche's own candidates — steer the lineage, not the run. */
export function localNotes(state, nicheId, max = 5) {
  const by = Object.fromEntries(state.candidates.map(c => [c.id, c]));
  const out = [];
  for (const v of state.votes.slice().reverse()) {
    if (!v.notes || v.notes.scope === 'global') continue;
    const A = by[v.a], B = by[v.b];
    const [w, l] = v.winner === 'a' ? [A, B] : [B, A];
    if (!w || !l) continue;
    if (w.niche === nicheId) {
      if (v.notes.winnerLiked) out.push(`kept working: ${v.notes.winnerLiked}`);
      if (v.notes.winnerDisliked) out.push(`still wrong even though it won: ${v.notes.winnerDisliked}`);
    }
    if (l.niche === nicheId) {
      if (v.notes.loserDisliked) out.push(`why this direction lost: ${v.notes.loserDisliked}`);
      // The salvage case: pure Elo throws away good elements inside a losing image.
      if (v.notes.loserLiked) out.push(`worth keeping despite losing: ${v.notes.loserLiked}`);
    }
    if (out.length >= max) break;
  }
  return out;
}

export async function consolidate(state, opts = {}) {
  if (state.ledger.length < 4) return state.ledger;
  const out = await chat([{
    role: 'user',
    content: `Merge these image-critique rules into a clean list.

SEEK:\n${state.ledger.filter(r => r.kind === 'seek').map(r => '- ' + r.text).join('\n') || '(none)'}
AVOID:\n${state.ledger.filter(r => r.kind === 'avoid').map(r => '- ' + r.text).join('\n') || '(none)'}

Deduplicate near-identical rules. Where two rules contradict, keep only the more recent
(they are listed oldest first). Drop anything so vague it gives no direction. Keep at most
6 per list, each under 15 words.

Return ONLY JSON: {"seek":["..."],"avoid":["..."]}`,
  }], { json: true, temperature: 0.3, ...opts });

  const { seek = [], avoid = [] } = JSON.parse(out.match(/\{[\s\S]*\}/)[0]);
  const now = new Date().toISOString();
  state.ledger = [
    ...seek.map(t => ({ text: t, kind: 'seek', at: now })),
    ...avoid.map(t => ({ text: t, kind: 'avoid', at: now })),
  ];
  return state.ledger;
}

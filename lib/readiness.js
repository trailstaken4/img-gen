import { CFG } from './config.js';

/**
 * When is it worth paying 3.6x to re-render at 1024? When the ranking has stopped
 * moving. We look at three things rather than a single vote count, because a run can
 * accumulate votes without converging (e.g. every pair is a coin flip).
 */
export function readiness(state) {
  const rated = state.candidates.filter(c => c.wins + c.losses + c.draws > 0);
  const votes = state.votes.length;
  if (rated.length < 4 || votes < 6) {
    return { ready: false, score: 0, reason: `only ${votes} votes on ${rated.length} rated images — keep voting` };
  }

  const elos = rated.map(c => c.elo).sort((a, b) => b - a);
  const median = elos[Math.floor(elos.length / 2)];
  const lead = elos[0] - median;                        // is a winner separating out?

  // Coverage: most images should have been seen at least twice.
  const twice = rated.filter(c => c.wins + c.losses + c.draws >= 2).length / rated.length;

  // Stability: in the most recent third of votes, how often did the higher-rated
  // image win? Consistent agreement means the ranking has settled.
  const recent = state.votes.slice(-Math.max(6, Math.ceil(votes / 3)));
  const by = Object.fromEntries(state.candidates.map(c => [c.id, c]));
  let agree = 0, counted = 0;
  for (const v of recent) {
    if (v.winner === 'draw') continue;
    const A = by[v.a], B = by[v.b]; if (!A || !B) continue;
    const favourite = A.elo >= B.elo ? 'a' : 'b';
    if (favourite === v.winner) agree++;
    counted++;
  }
  const stability = counted ? agree / counted : 0;

  const score = Math.min(1,
    0.4 * Math.min(1, lead / 90) + 0.3 * twice + 0.3 * Math.min(1, stability / 0.75));

  const ready = score >= 0.7;
  const reason = ready
    ? `ranking has settled (lead ${lead} Elo, ${Math.round(stability * 100)}% of recent votes agreed with rating)`
    : lead < 60 ? `no clear winner yet — top is only ${lead} Elo above median`
    : twice < 0.7 ? `${Math.round(twice * 100)}% of images seen twice — vote more for coverage`
    : `preferences still shifting (${Math.round(stability * 100)}% agreement)`;

  return { ready, score: Number(score.toFixed(2)), lead, stability: Number(stability.toFixed(2)), reason };
}

export function suggestion(state) {
  const r = readiness(state);
  const t = CFG.tiers;
  if (!r.ready) return `  narrowing: ${Math.round(r.score * 100)}% — ${r.reason}`;
  return `  ✦ narrowed (${Math.round(r.score * 100)}%): ${r.reason}\n` +
         `    worth rendering the leaders at higher quality now:\n` +
         `      imgforge final ${state.name} --top 3            (${t.final.width}px, ~100s each)\n` +
         `      imgforge final ${state.name} --tier review      (${t.review.width}px, ~53s each)`;
}

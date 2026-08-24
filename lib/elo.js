import { K_FACTOR } from './config.js';

const expected = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));

export function applyResult(A, B, winner) {
  const ea = expected(A.elo, B.elo), eb = expected(B.elo, A.elo);
  const sa = winner === 'a' ? 1 : winner === 'b' ? 0 : 0.5;
  A.elo = Math.round(A.elo + K_FACTOR * (sa - ea));
  B.elo = Math.round(B.elo + K_FACTOR * ((1 - sa) - eb));
  if (winner === 'draw') { A.draws++; B.draws++; }
  else if (winner === 'a') { A.wins++; B.losses++; }
  else { B.wins++; A.losses++; }
}

/**
 * Pair selection deliberately spans generations. Elo only means something across the
 * whole run — if gen 3 never met gen 1 you could not tell whether evolving helped.
 * But naive all-pairs wastes votes on stale matchups, so we:
 *   - bias new candidates toward established champions (that is the progress signal),
 *   - retire candidates that are clearly dominated after a fair hearing,
 *   - keep a cross-niche bias so the several maxima stay comparable.
 */
export function activePool(cands, { retireBelow = 150, minGames = 3 } = {}) {
  const withImg = cands.filter(c => c.image);
  if (withImg.length < 6) return withImg;
  const elos = withImg.map(c => c.elo).sort((a, b) => a - b);
  const median = elos[Math.floor(elos.length / 2)];
  return withImg.filter(c =>
    (c.wins + c.losses + c.draws) < minGames || c.elo > median - retireBelow);
}

export function pickPair(cands, votes) {
  const pool = activePool(cands);
  if (pool.length < 2) return null;
  const seen = new Set(votes.map(v => [v.a, v.b].sort().join('|')));
  const games = c => c.wins + c.losses + c.draws;
  const maxGen = Math.max(...pool.map(c => c.gen || 0));

  let best = null, bestScore = -Infinity;
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const [a, b] = [pool[i], pool[j]];
      if (seen.has([a.id, b.id].sort().join('|'))) continue;
      const freshA = (a.gen === maxGen), freshB = (b.gen === maxGen);
      const crossGen = (a.gen !== b.gen);
      const score =
        -Math.abs(a.elo - b.elo) / 100            // close ratings are informative
        - (games(a) + games(b)) * 1.5             // spread attention around
        + (a.niche !== b.niche ? 3 : 0)           // keep maxima comparable
        + (freshA !== freshB ? 4 : 0)             // new challenger vs incumbent
        + (crossGen ? 2 : 0)                      // does the new generation beat the old?
        + Math.random() * 2;
      if (score > bestScore) { bestScore = score; best = [a, b]; }
    }
  }
  return best;
}

/** Is evolving actually working? Mean Elo of each generation's candidates. */
export function generationTrend(state) {
  const gens = new Map();
  for (const c of state.candidates) {
    if (!(c.wins + c.losses + c.draws)) continue;
    (gens.get(c.gen) || gens.set(c.gen, []).get(c.gen)).push(c.elo);
  }
  return [...gens.entries()].sort((a, b) => a[0] - b[0]).map(([gen, es]) => ({
    gen, n: es.length, mean: Math.round(es.reduce((x, y) => x + y, 0) / es.length),
  }));
}

export function leaderboard(state) {
  const byNiche = new Map();
  for (const n of state.niches) byNiche.set(n.id, { ...n, best: null, members: [] });
  for (const c of state.candidates) {
    const g = byNiche.get(c.niche); if (!g) continue;
    g.members.push(c);
    if (!g.best || c.elo > g.best.elo) g.best = c;
  }
  return [...byNiche.values()].sort((x, y) => (y.best?.elo ?? 0) - (x.best?.elo ?? 0));
}

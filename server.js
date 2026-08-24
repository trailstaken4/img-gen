import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { CFG } from './lib/config.js';
import { load, save, listRuns, runDir } from './lib/store.js';
import { applyResult, pickPair, leaderboard, generationTrend, activePool } from './lib/elo.js';
import { addNotes } from './lib/critique.js';
import { readiness } from './lib/readiness.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const json = (res, o, code = 200) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(o));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  if (p === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(fs.readFileSync(path.join(__dir, 'public/index.html')));
  }
  if (p === '/api/runs') return json(res, listRuns());

  if (p === '/api/pair') {
    const st = load(url.searchParams.get('run'));
    const pair = pickPair(st.candidates, st.votes);
    if (!pair) return json(res, { done: true, reason: 'no unseen pairs with images' });
    const [a, b] = Math.random() < 0.5 ? pair : [pair[1], pair[0]];   // randomise side
    const niche = id => st.niches.find(n => n.id === id)?.label || id;
    return json(res, {
      done: false, votes: st.votes.length, generation: st.generation, base: st.base,
      pool: activePool(st.candidates).length, total: st.candidates.filter(c => c.image).length,
      ready: readiness(st),
      a: { id: a.id, prompt: a.prompt, image: a.image, elo: a.elo, niche: niche(a.niche), gen: a.gen, notes: a.notes || [] },
      b: { id: b.id, prompt: b.prompt, image: b.image, elo: b.elo, niche: niche(b.niche), gen: b.gen, notes: b.notes || [] },
    });
  }

  if (p === '/api/vote' && req.method === 'POST') {
    const body = await new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => r(d)); });
    const { run, a, b, winner, notes } = JSON.parse(body);
    const st = load(run);
    const A = st.candidates.find(c => c.id === a), B = st.candidates.find(c => c.id === b);
    if (!A || !B) return json(res, { error: 'unknown candidate' }, 400);
    applyResult(A, B, winner);
    const vote = { a, b, winner, at: new Date().toISOString() };
    addNotes(st, vote, notes);
    st.votes.push(vote);
    save(st);
    return json(res, { ok: true, votes: st.votes.length });
  }

  if (p === '/api/board') {
    const st = load(url.searchParams.get('run'));
    return json(res, { trend: generationTrend(st), ready: readiness(st), niches: leaderboard(st).map(g => ({
      label: g.label, direction: g.direction, count: g.members.length,
      best: g.best && { id: g.best.id, elo: g.best.elo, image: g.best.image, prompt: g.best.prompt },
    })) });
  }

  const img = p.match(/^\/img\/([^/]+)\/(.+)$/);
  if (img) {
    const f = path.join(runDir(decodeURIComponent(img[1])), 'images', path.basename(img[2]));
    if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(fs.readFileSync(f)); }
  }
  res.writeHead(404); res.end('not found');
});

server.listen(CFG.port, () => console.log(`imgforge UI  http://localhost:${CFG.port}`));

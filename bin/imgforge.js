#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { CFG } from '../lib/config.js';
import { load, save, newState, listRuns, runDir } from '../lib/store.js';
import { seedNiches, mutate } from '../lib/evolve.js';
import { generateAll, capabilities } from '../lib/drawthings.js';
import { leaderboard } from '../lib/elo.js';
import { writeBase, baseHistory, distil } from '../lib/base.js';
import { ledgerText, consolidate } from '../lib/critique.js';
import { suggestion, readiness } from '../lib/readiness.js';

const argv = process.argv.slice(2);
const cmd = argv.shift();
const flag = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const has = n => argv.includes(n);
const positional = () => argv.filter((a, i) =>
  !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && !['--fresh'].includes(argv[i - 1])));

const HELP = `imgforge — human-in-the-loop prompt evolution for Draw Things

  imgforge init <run> "base prompt" [--guidance "avoid text"] [--niches 4]
  imgforge init-many <file> [--guidance "..."]   one run per line of <file>
  imgforge evolve <run> [--per-niche 2]          LLM writes the next generation
  imgforge gen <run> [--tier draft|review|final] [--samples 2]
  imgforge final <run> [--top 3] [--tier final]  re-render leaders at high quality
  imgforge serve [--port 8848]                   A/B voting UI
  imgforge status <run>                          niches, Elo, base version
  imgforge base <run> [--set "text"] [--distil]  show / revise / auto-improve base
  imgforge critique <run> [--consolidate]        show / merge standing rules
  imgforge runs                                  list runs
  imgforge doctor                                check draw-things-cli + ollama

Typical loop:  init -> evolve -> gen -> serve (vote) -> evolve -> gen -> ... -> base --distil`;

async function main() {
  switch (cmd) {
    case 'init': {
      const [name, base] = positional();
      if (!name || !base) return console.error(HELP);
      const n = Number(flag('--niches', 4));
      const guidance = flag('--guidance', '') || '';
      process.stdout.write(`seeding ${n} directions via ${CFG.llm}... `);
      const niches = await seedNiches(base, guidance, n);
      const st = newState(name, base, guidance, niches);
      save(st); writeBase(st, base, 'initial'); save(st);
      console.log('ok');
      for (const x of niches) console.log(`  ${x.id}  ${x.label} — ${x.direction}`);
      console.log(`\nnext: imgforge evolve ${name}`);
      break;
    }
    case 'init-many': {
      const [file] = positional();
      const guidance = flag('--guidance', '') || '';
      const lines = fs.readFileSync(file, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
      const n = Number(flag('--niches', 4));
      for (const [i, line] of lines.entries()) {
        const name = `${path.basename(file).replace(/\.\w+$/, '')}-${i + 1}`;
        process.stdout.write(`[${i + 1}/${lines.length}] ${name}: `);
        const niches = await seedNiches(line, guidance, n);
        const st = newState(name, line, guidance, niches);
        save(st); writeBase(st, line, 'initial'); save(st);
        console.log(`${niches.length} directions`);
      }
      console.log(`\n${lines.length} runs created. Each evolves to its own optimised base.`);
      break;
    }
    case 'evolve': {
      const [name] = positional();
      const st = load(name);
      const per = Number(flag('--per-niche', 2));
      st.generation++;
      for (const niche of st.niches) {
        process.stdout.write(`gen ${st.generation}  ${niche.label}: `);
        try {
          const prompts = await mutate(st, niche, per);
          for (const p of prompts) {
            st.candidates.push({
              id: `c${st.nextId++}`, niche: niche.id, gen: st.generation, prompt: p,
              baseVersion: st.baseVersion || 1, image: null,
              seed: Math.floor(Math.random() * 2 ** 31),
              elo: 1200, wins: 0, losses: 0, draws: 0,
            });
          }
          console.log(`+${prompts.length}`);
        } catch (e) { console.log(`FAILED (${e.message.slice(0, 80)})`); }
      }
      save(st);
      const pending = st.candidates.filter(c => !c.image).length;
      console.log(`\n${pending} prompts awaiting render — next: imgforge gen ${name}`);
      break;
    }
    case 'gen': {
      const [name] = positional();
      const st = load(name);
      const pending = st.candidates.filter(c => !c.image);
      if (!pending.length) return console.log('nothing pending.');
      await capabilities();
      const tier = flag('--tier', CFG.tier);
      const t = CFG.tiers[tier];
      const est = Math.round(pending.length * ({ draft: 28, review: 53, final: 100 }[tier] || 28) / 60);
      console.log(`rendering ${pending.length} images @ ${t.width}px ${t.steps} steps (~${est} min)`);
      await generateAll(pending, path.join(runDir(name), 'images'), {
        tier, samples: Number(flag('--samples', 1)),
        onProgress: (c, secs, ok, err) =>
          console.log(`  ${ok ? '✓' : '✗'} ${c.id} ${secs}s${err ? '  ' + err : ''}`),
      });
      save(st);
      console.log(`\nnext: imgforge serve   (vote at http://localhost:${CFG.port})`);
      break;
    }
    case 'final': {
      const [name] = positional(); const st = load(name);
      const tier = flag('--tier', 'final');
      const top = Number(flag('--top', 3));
      const r = readiness(st);
      if (!r.ready) console.log(`note: run is only ${Math.round(r.score * 100)}% narrowed — ${r.reason}\n`);
      // Best of EACH direction, not the global top N: the point is several maxima.
      const leaders = leaderboard(st).map(g => g.best).filter(Boolean).slice(0, top);
      if (!leaders.length) return console.log('nothing rated yet.');
      console.log(`re-rendering ${leaders.length} direction leaders @ ${CFG.tiers[tier].width}px`);
      await generateAll(leaders, path.join(runDir(name), 'images'), {
        tier, onProgress: (c, s2, ok) => console.log(`  ${ok ? '✓' : '✗'} ${c.id} ${s2}s`),
      });
      save(st);
      break;
    }
    case 'status': {
      const st = load(positional()[0]);
      console.log(`${st.name}  gen ${st.generation}  base v${st.baseVersion || 1}  ${st.votes.length} votes`);
      console.log(`base: ${st.base}\n`);
      for (const g of leaderboard(st)) {
        console.log(`${g.label}  (best Elo ${g.best?.elo ?? '-'}, ${g.members.length} candidates)`);
        console.log(`   ${g.direction}`);
      }
      console.log('\n' + suggestion(st));
      break;
    }
    case 'base': {
      const [name] = positional();
      const st = load(name);
      if (has('--distil')) {
        process.stdout.write('distilling improved base from preferences... ');
        const next = await distil(st);
        const v = writeBase(st, next, `distilled at gen ${st.generation} from ${st.votes.length} votes`);
        save(st);
        console.log(`ok -> v${v}\n\n${next}`);
      } else if (flag('--set')) {
        const v = writeBase(st, flag('--set'), 'manual'); save(st);
        console.log(`base -> v${v}`);
      } else {
        for (const h of baseHistory(name)) console.log(`v${h.version}  (${h.note})\n  ${h.text}\n`);
      }
      break;
    }
    case 'serve': {
      const port = flag('--port'); if (port) process.env.IMGFORGE_PORT = port;
      await import('../server.js');
      return;   // keep the process alive
    }
    case 'critique': {
      const [name] = positional(); const st = load(name);
      if (has('--consolidate')) {
        process.stdout.write(`merging ${st.ledger.length} rules... `);
        await consolidate(st); save(st); console.log('ok');
      }
      console.log(ledgerText(st) || '(no standing rules yet — mark feedback "global" in the UI)');
      break;
    }
    case 'runs':
      for (const r of listRuns()) {
        const st = load(r);
        console.log(`${r.padEnd(24)} gen ${st.generation}  ${st.candidates.length} cands  ${st.votes.length} votes`);
      }
      break;
    case 'doctor': {
      try {
        const caps = await capabilities();
        console.log(`✓ ${CFG.dtCli} ${caps.version || ''}`);
        for (const [k, t] of Object.entries(CFG.tiers))
          console.log(`  tier ${k.padEnd(7)} ${t.width}x${t.height} ${t.steps} steps` +
            (k === CFG.tier ? '   <- default' : ''));
        console.log(`  remote     : ${CFG.remoteUrl || 'no (model reloads each image, ~7-18s)'}`);
      } catch (e) { console.log(`✗ draw-things-cli: ${e.message}`); }
      try {
        const r = await fetch(`${CFG.ollamaUrl}/api/tags`);
        const names = (await r.json()).models.map(m => m.name);
        console.log(`✓ ollama (${names.length} models)  using: ${CFG.llm}` +
          (names.some(n => n.startsWith(CFG.llm)) ? '' : `  ⚠ ${CFG.llm} NOT INSTALLED`));
      } catch { console.log('✗ ollama not reachable at ' + CFG.ollamaUrl); }
      const mp = path.join(process.env.HOME, 'Library/Containers/com.liuliu.draw-things/Data/Documents/Models', CFG.model);
      console.log(fs.existsSync(mp) ? `✓ model ${CFG.model}` : `✗ model missing: ${mp}`);
      break;
    }
    default: console.log(HELP);
  }
}
main().catch(e => { console.error('error:', e.message); process.exit(1); });

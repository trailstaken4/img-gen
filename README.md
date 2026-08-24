# imgforge

Human-in-the-loop prompt evolution for Z-Image-Turbo via Draw Things.

It does **not** hill-climb toward one best prompt. It maintains several *niches* —
distinct visual directions — and evolves each separately, so you end with several
different good images rather than one local optimum wearing a crown.

## Loop

```bash
imgforge init boats "a lone fishing boat moored in a tidal estuary at low water" \
    --guidance "no text or lettering anywhere; no people" --niches 4
imgforge evolve boats            # LLM writes the next generation, per niche
imgforge gen boats               # render at 512px (~28s each)
imgforge serve                   # vote A/B at http://localhost:8848
imgforge evolve boats && imgforge gen boats     # repeat
imgforge final boats --top 3     # re-render the leaders at 1024px
imgforge base boats --distil     # synthesise an improved base prompt
```

## Why the defaults are what they are

Measured on an M2 Pro, Z-Image-Turbo 6-bit, 8 steps:

| res | total | per step | 12 candidates |
|-----|-------|----------|---------------|
| 512 | 27.9s | 2.66s | 5.6 min |
| 768 | 53.2s | 5.44s | 10.6 min |
| 1024| 100.0s| 10.23s | 20.0 min |

Cost is ~linear in pixel count. Model load is only ~7-18s of that — **sampling
dominates**, so a persistent server saves less than you would guess.

- **Steps are fixed at 8.** Z-Image-Turbo is an 8-step distilled model; fewer degrades
  sharply, more buys almost nothing. Resolution is the real quality dial.
- **Draft at 512 by default.** An evolution loop needs many images to vote on. 512
  is enough to judge composition, palette, medium and mood — the things niches
  actually differ on.
- **`imgforge final` when it narrows.** The tool scores convergence (rating spread,
  coverage, agreement between recent votes and current Elo) and tells you when the
  3.6x cost of 1024px is earned.

### Batching

`draw-things-cli` has no batch flag. `--config-json {"batchSize":N}` works, but it
renders N images of the **same** prompt at different seeds — it does not speed up
rendering N *different* prompts, which is the actual workload. It is exposed as
`gen --samples N` for judging a prompt independently of seed luck.

To amortise model load across different prompts, run a persistent server and set
`IMGFORGE_REMOTE=http://host:7859`.

## Feedback

A/B voting drives Elo. Pairs deliberately span generations — otherwise you cannot
tell whether evolving improved anything. Clearly-dominated candidates retire from the
pool after a fair hearing so votes are not wasted.

Optional written feedback (key `n`) is a 2x2: what worked / what was wrong, for each
image. This matters because the LLM never sees the images — inferring *why* one prompt
beat another from text diffs alone is the weakest link, and one sentence of critique
replaces many pairwise votes. Two scopes:

- **local** — steers only that lineage.
- **global** — promoted to a standing rule applied to every direction.

The split is deliberate: a note about one image ("the fog reads as haze") must not
silently rewrite every direction, which is how a multi-maxima search collapses.
Notes stick to the candidate, so when an image reappears you click to reuse them
rather than retyping. `imgforge critique <run> --consolidate` merges and dedupes the
standing rules (capped at 6 per list — small models degrade on long contradictory ones).

## Base prompts

Versioned, never overwritten: `runs/<run>/base/v1.txt`, `v2.txt`, `history.json`.
`imgforge base <run> --distil` reads the highest- and lowest-rated prompts and writes a
new base that keeps what won while staying compact enough for niches to diverge from
again. `imgforge init-many <file>` creates one run per line, each evolving to its own
optimised base.

## Config

`IMGFORGE_LLM` (default `qwen3.5-heretic`) · `IMGFORGE_MODEL` · `IMGFORGE_TIER`
`IMGFORGE_REMOTE` · `IMGFORGE_PORT` · `OLLAMA_URL`

`imgforge doctor` checks all three dependencies.

## Requires

- `draw-things-cli` — prebuilt binary from [releases](https://github.com/drawthingsai/draw-things-community/releases)
  (the Homebrew `--HEAD` formula needs current Xcode Command Line Tools; the binary does not)
- Draw Things with Z-Image Turbo 6-bit downloaded
- ollama with a prompt-writing model

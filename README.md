# Launch Radar — token-radar-01

Pre-token protocols ranked by implied launch value, priced from the sealed
snapshot's own traded protocols: category median market-cap/TVL multiples
(shrunk toward the global median), adjusted for 7-day momentum, maturity
and chain breadth. The board carries every rankable pre-token protocol
(198 rows, including all 40 watchlist protocols), each with a value range
and a concrete six-step farm plan. Live-token protocols are shown apart as
the comps that price the board.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
# then open out/dashboard/index.html in a browser (no network needed)
```

Node 22.18 or later. Standard library only; deterministic output.

Screenshots in `screenshots/` were rendered from the generated board data
with `tools/render-screenshots.py` (no usable browser on the build machine);
re-shooting `out/dashboard/index.html` in a browser gives the same views
(`#detail=veda`, `#cat=RWA&sort=farm`).

Implied values are estimates, not predictions that a token will launch,
and not financial advice.

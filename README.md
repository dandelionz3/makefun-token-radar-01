# Launch Radar — token-radar-01

A token launch radar built from the sealed DefiLlama snapshot (29 Nov 2026).
It ranks every pre-token protocol the snapshot's own exclusion rule allows,
and costs each one as a farm, dollar by dollar.

## Model: radar-4

Implied value starts from the listed protocols: a log-log curve
`log10(FDV) = 3.13 + 0.51 × log10(TVL)` fitted on 89 cleaned comparables,
times a growth factor from the 7-day TVL move and a seasoning factor from
protocol age. Launch odds are each cohort's own tokenization record
(category × age band, shrunk to the global 16.9%). Expected value is
implied × odds; the farm verdict is net = expected × 10% (the airdrop
pool) ÷ N farmers − capital − gas, expressed in $/hour (default N = 200,
the optimistic case; 1,000 / 5,000 on the dashboard to stress-test).

Category-median multiples were tested and dropped: they miss by ×4.91 on
leave-one-out, against ×2.83 for the curve. The full validation table —
including the dropped terms — is computed at run time and shown on the
dashboard, in the method section.

## Run

```sh
node main.ts --input <snapshot.json> --output <dir>
```

Defaults: input `/input/snapshot.json`, output `$MAKEFUN_OUTPUT_DIR` or
`/output`. Node 22+, stdlib only, no network. The program writes
`board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json`.
It is deterministic: two runs over the same snapshot are byte-identical.

## What is in the repo

- `main.ts` — entry point; reads the snapshot, writes the outputs, fails
  closed on any board-rule violation.
- `lib/model.ts` — the radar-4 model: curve fit, launch odds, blind
  validation (leave-one-out + time-split), farm economics, farm steps.
- `dashboard/` — static, offline dashboard: board, detail per protocol,
  filters, live-token comparables, set-aside accounting, method section.
- `vendor/makefun-board.ts` — kit file, copied verbatim from the official kit.
- `screenshots/` — board, detail and filtered views.

## The board, in one line

178 ranked rows (the full 40-protocol watchlist + 138 early pre-token
protocols), 24 live comparables, and 164 set-aside protocols with reasons —
all 758 snapshot protocols accounted for.

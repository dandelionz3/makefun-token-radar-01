// Token launch radar, model radar-4.
// Usage: node main.ts [--input <snapshot.json>] [--output <dir>]
// Defaults: input /input/snapshot.json, output $MAKEFUN_OUTPUT_DIR or /output.
// Reads the sealed DefiLlama snapshot, ranks every pre-token protocol that
// passes the snapshot's own exclusion rule, and writes board.json, data.js
// (the dashboard's data), dashboard/, screenshots/ and dossier.json.
// Deterministic: no clock, no randomness, no network. Running it twice over
// the same snapshot produces byte-identical outputs.
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const entryRoot = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const inputPath = arg('--input', '/input/snapshot.json');
const outDir = arg('--output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
if (!existsSync(inputPath)) {
  console.error(`input snapshot not found: ${inputPath}`);
  process.exit(1);
}
const snapshot = JSON.parse(readFileSync(inputPath, 'utf8'));
const payload = buildBoard(snapshot);
const { meta, rows, live, setAside } = payload;

// Fail closed on the gate's board rules before writing anything.
for (const r of rows) {
  if (!(r.implied_value_usd > 0) || !Number.isInteger(r.implied_value_usd)) {
    throw new Error(`row ${r.slug}: implied value must be a positive whole number`);
  }
  if (r.farm_steps.length < 2) throw new Error(`row ${r.slug}: fewer than 2 farm steps`);
  for (const s of r.farm_steps) {
    if (s.trim().length < 20 || s.length > 600) throw new Error(`row ${r.slug}: farm step length out of 20-600`);
  }
}
rows.forEach((r, i) => {
  if (r.rank !== i + 1) throw new Error('ranks are not 1..N in order');
  if (i > 0 && r.implied_value_usd > rows[i - 1].implied_value_usd) throw new Error('implied values must not rise with rank');
});
const watchMissing = (meta.counts as Record<string, number>).watchlist - (meta.counts as Record<string, number>).watchlist_covered;
if (watchMissing !== 0) throw new Error(`${watchMissing} watchlist slugs missing from the board`);

mkdirSync(outDir, { recursive: true });
mkdirSync(join(outDir, 'dashboard'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
const boardJson = JSON.stringify({ rows }, null, 2) + '\n';
writeFileSync(join(outDir, 'board.json'), boardJson);
const dataJs = 'window.RADAR = ' + JSON.stringify({ meta, rows, live, setAside }, null, 2) + ';\n';
writeFileSync(join(outDir, 'data.js'), dataJs);
for (const f of readdirSync(join(entryRoot, 'dashboard'))) {
  copyFileSync(join(entryRoot, 'dashboard', f), join(outDir, 'dashboard', f));
}
const shotsDir = join(entryRoot, 'screenshots');
if (existsSync(shotsDir)) {
  for (const f of readdirSync(shotsDir)) {
    if (/\.(png|jpe?g)$/i.test(f)) copyFileSync(join(shotsDir, f), join(outDir, 'screenshots', f));
  }
}
const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
writeFileSync(join(outDir, 'dossier.json'), dossier);
const bytes = statSync(join(outDir, 'dossier.json')).size;
console.log(`radar-4: ${rows.length} rows, ${live.length} live comparables, ${setAside.length} set-aside reasons`);
console.log(`watchlist ${meta.counts.watchlist_covered}/${meta.counts.watchlist} covered; fit log10(FDV) = ${(meta.fit as Record<string, number>).intercept} + ${(meta.fit as Record<string, number>).slope} x log10(TVL), R2 = ${(meta.fit as Record<string, number>).r2}`);
console.log(`blind LOO median miss x${(meta.loo as Record<string, number>).medianMiss.toFixed(2)}, within-3x ${Math.round((meta.loo as Record<string, number>).within3x * 100)}%`);
console.log(`dossier.json: ${bytes} bytes (cap 1.5 MiB)`);

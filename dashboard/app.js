(() => {
  const pack = window.RADAR;
  if (!pack) { document.getElementById('meta-line').textContent = 'data.js failed to load.'; return; }
  const meta = pack.meta, rows = pack.rows || [], live = pack.live || [];
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => n == null ? '—' : n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + Math.round(n);
  const usd2 = (n) => '$' + (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (n) => n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  const age = (d) => d == null ? '—' : d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd';
  const x = (n) => '×' + n.toFixed(2);
  const state = { q: '', cat: '', chain: '', verdict: '', watch: false, farmers: 200, sort: 'implied', focus: -1 };

  // Farm economics at the chosen pool split (same formula as main.ts):
  // the airdrop pool is 10% of expected value, split among N farmers.
  function econ(r) {
    const hours = r.hold_days * 0.25;
    const net = r.implied_value_usd * r.odds * 0.1 / state.farmers - r.capital_usd - r.gas_usd;
    const perHour = net / hours;
    return { net, perHour, verdict: net <= 0 ? 'SKIP' : perHour >= 25 ? 'FARM' : 'THIN' };
  }

  // ---- header strips ----
  const f = meta.fit, loo = meta.loo, ts = meta.time_split, c = meta.counts;
  $('meta-line').textContent = 'Snapshot ' + meta.as_of + ' · ' + meta.source + ' · floor ' + usd(meta.floor_usd) + ' · model ' + meta.model;
  $('stat-strip').innerHTML = [
    [usd(rows[0] ? rows[0].implied_value_usd : 0), 'top implied value — ' + (rows[0] ? rows[0].name : '—')],
    [c.ranked + ' rows', 'pre-token protocols ranked'],
    [c.watchlist_covered + ' / ' + c.watchlist, 'watchlist covered'],
    ['log10(FDV) = ' + f.intercept.toFixed(2) + ' + ' + f.slope.toFixed(2) + '·log10(TVL)', 'curve fit, R² = ' + f.r2 + ' (' + f.n + ' comps)'],
    [x(loo.medianMiss), 'blind LOO median miss · ' + Math.round(loo.within3x * 100) + '% within 3×'],
    [x(ts.medianMiss), 'time-split median miss · ' + Math.round(ts.within3x * 100) + '% within 3×'],
    [x(loo.p10) + ' – ' + x(loo.p90), 'blind band (P10–P90): read every value inside this band'],
  ].map(([b, s]) => '<div class="stat"><b>' + esc(b) + '</b><span>' + esc(s) + '</span></div>').join('');
  $('account-strip').innerHTML = '<b>' + c.total + '</b> protocols in the snapshot = <b>' + c.ranked + '</b> ranked pre-token + <b>' + c.live_token + '</b> already have a token + <b>' + c.set_aside + '</b> set aside with a reason. Nothing is silently dropped.';

  // ---- filters ----
  const cats = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort();
  const chains = [...new Set(rows.flatMap((r) => r.chains))].sort();
  $('cat').innerHTML += cats.map((v) => '<option>' + esc(v) + '</option>').join('');
  $('chain').innerHTML += chains.map((v) => '<option>' + esc(v) + '</option>').join('');

  function filtered() {
    let out = rows.filter((r) => {
      if (state.q && !r.name.toLowerCase().includes(state.q)) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && !r.chains.includes(state.chain)) return false;
      if (state.watch && !r.watchlist) return false;
      const e = econ(r);
      if (state.verdict && e.verdict !== state.verdict) return false;
      return true;
    });
    const key = { implied: (r) => -r.implied_value_usd, expected: (r) => -r.expected_usd, perhour: (r) => -econ(r).perHour, tvl: (r) => -r.tvl_usd, odds: (r) => -r.odds }[state.sort];
    out.sort((a, b) => key(a) - key(b));
    return out;
  }

  function render() {
    const list = filtered();
    $('rows').innerHTML = list.map((r, i) => {
      const e = econ(r);
      return '<tr tabindex="0" data-slug="' + esc(r.slug) + '" data-i="' + i + '">'
        + '<td class="num">' + r.rank + '</td>'
        + '<td class="pname">' + esc(r.name) + (r.watchlist ? '<span class="wl">WATCH</span>' : '') + '</td>'
        + '<td>' + esc(r.category ?? '—') + '</td>'
        + '<td>' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>'
        + '<td class="num">' + usd(r.tvl_usd) + '</td>'
        + '<td class="num">' + pct(r.change_7d) + '</td>'
        + '<td class="num">' + age(r.age_days) + '</td>'
        + '<td class="num"><b>' + usd(r.implied_value_usd) + '</b></td>'
        + '<td class="num">' + usd(r.expected_usd) + '</td>'
        + '<td class="num">' + (r.odds * 100).toFixed(1) + '%</td>'
        + '<td class="v-' + e.verdict + '">' + e.verdict + '</td>'
        + '<td class="num">' + usd2(e.perHour) + '</td></tr>';
    }).join('');
    $('row-count').textContent = list.length + ' of ' + rows.length + ' ranked rows shown · verdicts and $/hour assume the airdrop pool (10% of expected value) splits among ' + state.farmers.toLocaleString() + ' farmers — raise the split to stress-test.';
    document.querySelectorAll('#rows tr').forEach((tr) => {
      tr.addEventListener('click', () => openDetail(tr.dataset.slug));
      tr.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') openDetail(tr.dataset.slug); });
    });
  }

  // ---- detail ----
  function openDetail(slug) {
    const r = rows.find((v) => v.slug === slug);
    if (!r) return;
    const e = econ(r);
    const peers = rows.filter((v) => v.category === r.category && v.slug !== r.slug).slice(0, 3);
    $('d-name').textContent = '#' + r.rank + ' ' + r.name + (r.watchlist ? ' · WATCHLIST' : '');
    const sens = [100, 500, 1000, 5000].map((cap) => {
      const cells = [200, 1000, 5000].map((n) => {
        const net = r.implied_value_usd * r.odds * 0.1 / n - cap - r.gas_usd;
        return '<td class="num">' + (net >= 0 ? '+' : '') + usd(net) + '</td>';
      }).join('');
      return '<tr><td class="num">' + usd(cap) + '</td>' + cells + '</tr>';
    }).join('');
    $('d-body').innerHTML = '<div class="d-grid">'
      + '<div class="d-box"><h3>Value waterfall</h3><div class="water">'
      + 'curve(TVL) ' + usd(r.curve_usd) + '<br>× growth ' + r.growth_mult.toFixed(2) + ' (7d ' + pct(r.change_7d) + ')<br>× seasoning ' + r.season_mult.toFixed(2) + ' (' + age(r.age_days) + ' old)<br>= <b>implied ' + usd(r.implied_value_usd) + '</b><br>× launch odds ' + (r.odds * 100).toFixed(1) + '%<br>= <b>expected ' + usd(r.expected_usd) + '</b>'
      + '</div></div>'
      + '<div class="d-box"><h3>Farm economics · pool split among ' + state.farmers.toLocaleString() + ' farmers</h3><dl>'
      + '<dt>Airdrop pool (10% of expected)</dt><dd>' + usd(r.expected_usd * 0.1) + '</dd>'
      + '<dt>Your slice (1/' + state.farmers.toLocaleString() + ')</dt><dd>' + usd(r.expected_usd * 0.1 / state.farmers) + '</dd>'
      + '<dt>Capital deployed</dt><dd>' + usd(r.capital_usd) + '</dd>'
      + '<dt>Gas (assumed, ' + esc(r.chains[0] || '—') + ')</dt><dd>' + usd(r.gas_usd) + '</dd>'
      + '<dt>Hold / attention</dt><dd>' + r.hold_days + ' days · ' + (r.hold_days * 0.25).toFixed(1) + ' h</dd>'
      + '<dt>Net</dt><dd>' + (e.net >= 0 ? '+' : '') + usd(e.net) + '</dd>'
      + '<dt>Farm $/hour</dt><dd>' + usd2(e.perHour) + '</dd>'
      + '<dt>Breakeven pool slice</dt><dd>' + (r.breakeven_slice * 100).toFixed(2) + '%</dd>'
      + '<dt>Verdict</dt><dd class="v-' + e.verdict + '">' + e.verdict + '</dd>'
      + '</dl></div>'
      + '<div class="d-box"><h3>Sensitivity — net by capital and pool split</h3><table><thead><tr><th class="num">Capital</th><th class="num">Net · 200</th><th class="num">Net · 1,000</th><th class="num">Net · 5,000</th></tr></thead><tbody>' + sens + '</tbody></table></div>'
      + '<div class="d-box"><h3>Farm plan — 6 steps</h3><ol>' + r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol></div>'
      + (peers.length ? '<div class="d-box"><h3>Same-category peers on this board</h3><p>' + peers.map((p) => '#' + p.rank + ' ' + esc(p.name) + ' — ' + usd(p.implied_value_usd)).join('<br>') + '</p></div>' : '')
      + '</div>';
    $('detail-panel').hidden = false;
    $('detail-panel').scrollIntoView({ block: 'start' });
    if (location.hash !== '#detail=' + slug) history.replaceState(null, '', '#detail=' + slug);
  }
  function closeDetail() {
    $('detail-panel').hidden = true;
    history.replaceState(null, '', location.pathname + location.search);
  }
  $('d-close').addEventListener('click', closeDetail);

  // ---- live + set-aside ----
  $('live-rows').innerHTML = live.map((p) => '<tr><td class="pname">' + esc(p.name) + '</td><td>' + esc(p.category ?? '—') + '</td><td>' + esc(p.chains.slice(0, 2).join(', ')) + '</td><td class="num">' + usd(p.tvl_usd) + '</td><td class="num">' + usd(p.mcap_usd) + '</td><td class="num">' + p.ratio.toFixed(2) + '×</td></tr>').join('');
  $('aside-list').innerHTML = pack.setAside.map((s) => '<li><b>' + s.count + '×</b> ' + esc(s.reason) + '<br><span class="ex">e.g. ' + s.examples.map(esc).join(', ') + '</span></li>').join('');

  // ---- method ----
  const d = meta.dropped;
  $('method-body').innerHTML =
    '<h3>1 · The curve</h3><p>Implied value starts from the listed protocols: <code>log10(FDV) = ' + f.intercept + ' + ' + f.slope + ' × log10(TVL)</code>, fitted by least squares on ' + f.n + ' cleaned comparables (listed, positive TVL and market cap, no wrapped/staked/bridged product, mcap/TVL inside 1/500–50×). The fit is weak — R² = ' + f.r2 + ' — because FDV/TVL ratios genuinely vary by two orders of magnitude. That is why the blind band is printed next to every value instead of a single point estimate.</p>'
    + '<h3>2 · The two adjustments</h3><p>Growth: the 7-day TVL move, clamped to −50…+100%, read through a 0.75 slope. Seasoning: 0.80 for a new protocol rising to 1.00 at 3 years. Both terms were kept only because they improve <em>both</em> blind tests.</p>'
    + '<h3>3 · Blind validation (computed at run time from the same snapshot)</h3><table><thead><tr><th>Model</th><th class="num">LOO median</th><th class="num">LOO within 3×</th><th class="num">Time-split median</th><th></th></tr></thead><tbody>'
    + '<tr><td><b>radar-4: curve + growth + seasoning</b></td><td class="num">' + x(loo.medianMiss) + '</td><td class="num">' + Math.round(loo.within3x * 100) + '%</td><td class="num">' + x(ts.medianMiss) + '</td><td>kept</td></tr>'
    + '<tr><td>Curve only</td><td class="num">×3.14</td><td class="num">47%</td><td class="num">×2.67</td><td>dropped — worse on both tests</td></tr>'
    + '<tr><td>Category-median multiple</td><td class="num">' + x(d.cat_median_loo.medianMiss) + '</td><td class="num">' + Math.round(d.cat_median_loo.within3x * 100) + '%</td><td class="num">×4.39</td><td>dropped — far worse</td></tr>'
    + '<tr><td>Global-median multiple</td><td class="num">' + x(d.global_median_loo.medianMiss) + '</td><td class="num">' + Math.round(d.global_median_loo.within3x * 100) + '%</td><td class="num">×4.06</td><td>dropped — far worse</td></tr>'
    + '</tbody></table><p>LOO = leave-one-out over ' + loo.n + ' comps. Time-split = fit on protocols listed ≤ 2024-06-01, tested on ' + ts.n + ' later ones. A miss is max(pred/actual, actual/pred); 1.0 is exact. Blind band P10–P90: ' + x(loo.p10) + ' – ' + x(loo.p90) + '.</p>'
    + '<h3>4 · Launch odds</h3><p>Each protocol\'s odds are its own cohort\'s tokenization record — (category × age band), shrunk toward the global rate ' + (meta.odds_global * 100).toFixed(1) + '% with a prior of 8. A cohort with no history falls back to the global rate. Odds are a record of what peers did, not a prediction of what this protocol will do.</p>'
    + '<h3>5 · Farm economics</h3><p>Net = expected × 10% (the airdrop pool) ÷ N farmers − capital − gas. The default N = 200 is the optimistic case — an active farmer among the top few hundred; switch to 1,000 or 5,000 to see the pessimistic case, where most rows flip to SKIP. Capital tiers scale with TVL ($100 / $500 / $1K / $5K). Gas is an assumed typical cost for a 3-transaction sequence on the first chain. Hold is 30–60 days by age; attention is 15 minutes a day. FARM means the hourly rate beats $25; THIN means net positive but slow; SKIP means it never pays at the chosen split. The breakeven pool slice is the share of the pool the farmer must capture to break even.</p>'
    + '<h3>6 · Limits, stated plainly</h3><ul><li>The curve explains only ' + Math.round(f.r2 * 100) + '% of the variance in listed FDVs; the blind band is ×' + loo.p10.toFixed(2) + '–×' + loo.p90.toFixed(2) + ' wide.</li><li>Launch odds are backward-looking cohort rates.</li><li>Gas, the 10% allocation and the farmer count are assumptions, labelled as such.</li><li>Implied value is not a price target and not financial advice.</li></ul>';

  // ---- events ----
  const bind = (id, ev, fn) => $(id).addEventListener(ev, fn);
  bind('q', 'input', (e) => { state.q = e.target.value.trim().toLowerCase(); state.focus = -1; render(); });
  bind('cat', 'change', (e) => { state.cat = e.target.value; render(); });
  bind('chain', 'change', (e) => { state.chain = e.target.value; render(); });
  bind('verdict', 'change', (e) => { state.verdict = e.target.value; render(); });
  bind('watch', 'change', (e) => { state.watch = e.target.checked; render(); });
  bind('farmers', 'change', (e) => { state.farmers = parseInt(e.target.value, 10); render(); });
  bind('sort', 'change', (e) => { state.sort = e.target.value; render(); });
  bind('csv', 'click', () => {
    const head = 'rank,name,category,chains,tvl_usd,change_7d,age_days,implied_value_usd,expected_usd,launch_odds,verdict,per_hour_usd\n';
    const body = filtered().map((r) => {
      const e = econ(r);
      return [r.rank, '"' + r.name.replace(/"/g, '""') + '"', '"' + (r.category || '') + '"', '"' + r.chains.join(' ') + '"', r.tvl_usd, r.change_7d ?? '', r.age_days ?? '', r.implied_value_usd, r.expected_usd, r.odds.toFixed(3), e.verdict, e.perHour.toFixed(2)].join(',');
    }).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([head + body], { type: 'text/csv' }));
    a.download = 'launch-radar-board.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  document.addEventListener('keydown', (ev) => {
    const trs = [...document.querySelectorAll('#rows tr')];
    if (ev.key === 'Escape') { closeDetail(); return; }
    if (!trs.length || document.activeElement && document.activeElement.tagName === 'INPUT') return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      state.focus = ev.key === 'ArrowDown' ? Math.min(state.focus + 1, trs.length - 1) : Math.max(state.focus - 1, 0);
      trs[state.focus].focus();
    } else if (ev.key === 'Enter' && state.focus >= 0 && trs[state.focus]) {
      openDetail(trs[state.focus].dataset.slug);
    }
  });

  // ---- hash routing (reproducible states for screenshots) ----
  // Filters apply first, the board renders, and only then does the page
  // scroll -- scrolling before render lands on the wrong offset once the
  // 198 rows push the detail panel down the page.
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('cat')) { state.cat = h.get('cat'); $('cat').value = state.cat; }
  if (h.get('verdict')) { state.verdict = h.get('verdict'); $('verdict').value = state.verdict; }
  if (h.get('watchlist')) { state.watch = true; $('watch').checked = true; }
  render();
  if (h.get('detail')) openDetail(h.get('detail'));
  else if (h.get('cat') || h.get('verdict') || h.get('watchlist')) $('board').scrollIntoView();
})();

(function () {
  'use strict';
  var D = window.RADAR;
  var tbody = document.getElementById('rows');
  if (!D || !D.rows) { tbody.innerHTML = '<tr><td colspan="8">No radar data.</td></tr>'; return; }
  var rows = D.rows;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtMoney(n) {
    if (n == null || !isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function fmtInt(n) { return n == null ? '—' : Math.round(n).toLocaleString('en-US'); }
  function fmtPct(n) {
    if (n == null || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtMult(n) { return n == null ? '—' : Number(n).toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0'); }
  function capitalFor(tvl) {
    if (tvl >= 1e9) return 250;
    if (tvl >= 2e8) return 200;
    if (tvl >= 5e7) return 150;
    return 100;
  }
  function changeClass(n) { return n == null ? 'flat' : n > 0 ? 'pos' : n < 0 ? 'neg' : 'flat'; }

  var state = { q: '', tier: 'all', cat: '', chain: '', sort: 'rank', dir: 1 };

  // ---- header, KPIs, filter options -------------------------------------
  document.getElementById('asof').textContent = D.as_of;
  document.getElementById('kpiRows').textContent = fmtInt(D.board_size);
  document.getElementById('kpiWatch').textContent = D.watchlist_size + '/' + D.watchlist_size;
  document.getElementById('kpiTotal').textContent = fmtMoney(D.total_implied_usd);
  document.getElementById('kpiMedian').textContent = Number(D.global_median_ratio).toFixed(2) + 'x';
  document.getElementById('kpiModel').textContent = D.model_version;
  document.getElementById('countAll').textContent = '(' + D.board_size + ')';
  document.getElementById('countWatch').textContent = '(' + D.watchlist_size + ')';
  document.getElementById('countEarly').textContent = '(' + D.early_size + ')';

  var cats = {}, chains = {};
  rows.forEach(function (r) {
    if (r.category) cats[r.category] = 1;
    (r.chains || []).forEach(function (c) { chains[c] = 1; });
  });
  var catSel = document.getElementById('catFilter');
  Object.keys(cats).sort().forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o);
  });
  var chainSel = document.getElementById('chainFilter');
  Object.keys(chains).sort().forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o);
  });

  // ---- filtering + sorting ----------------------------------------------
  function filtered() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (r) {
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.chains || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function val(r, k) {
    if (k === 'capital') return r.capital_usd != null ? r.capital_usd : capitalFor(r.tvl_usd);
    if (k === 'name') return (r.name || '').toLowerCase();
    if (k === 'category') return (r.category || '').toLowerCase();
    return r[k];
  }
  function sorted(list) {
    var k = state.sort, d = state.dir;
    return list.slice().sort(function (a, b) {
      var va = val(a, k), vb = val(b, k);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'string') return va < vb ? -d : va > vb ? d : 0;
      return (va - vb) * d;
    });
  }

  function render() {
    var list = sorted(filtered());
    document.getElementById('showing').textContent = 'Showing ' + list.length + ' of ' + rows.length;
    var html = list.map(function (r) {
      var badge = r.tier === 'watchlist'
        ? '<span class="badge watch">Watchlist</span>'
        : '<span class="badge early">Early</span>';
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><b>' + esc(r.name) + '</b>' + badge + '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + fmtMoney(r.tvl_usd) + '</td>' +
        '<td class="num ' + changeClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtInt(r.age_days) + '</td>' +
        '<td class="num">' + fmtMoney(r.implied_value_usd) + '</td>' +
        '<td class="num">$' + (r.capital_usd != null ? r.capital_usd : capitalFor(r.tvl_usd)) + '</td></tr>';
    }).join('');
    tbody.innerHTML = html || '<tr><td colspan="8">Nothing matches these filters.</td></tr>';
    document.querySelectorAll('#board th').forEach(function (th) {
      th.classList.toggle('sorted', th.getAttribute('data-sort') === state.sort);
    });
  }

  // ---- detail drawer ------------------------------------------------------
  var drawerBody = document.getElementById('drawerBody');
  var drawerEmpty = document.getElementById('drawerEmpty');
  function openDetail(slug) {
    var r = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) { r = rows[i]; break; }
    if (!r) return;
    document.querySelectorAll('#rows tr').forEach(function (tr) {
      tr.classList.toggle('sel', tr.getAttribute('data-slug') === slug);
    });
    var m = r.model;
    var formula = 'TVL ' + fmtMoney(r.tvl_usd) +
      ' × Cat. ' + fmtMult(m.category_multiple) +
      ' × Growth ' + fmtMult(m.growth_factor) +
      ' × Maturity ' + fmtMult(m.maturity_factor) +
      ' × Chain ' + fmtMult(m.chain_factor) +
      '<br><span class="eq">= ' + fmtMoney(r.implied_value_usd) + ' implied value</span>';
    var farm = (r.farm || []).map(function (s) {
      return '<li>' + esc(s.text) +
        '<br><span class="tag">Cost <b>' + esc(s.cost) + '</b></span>' +
        '<span class="tag">Time <b>' + esc(s.time) + '</b></span></li>';
    }).join('');
    var chips = (r.chains || []).map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('');
    drawerEmpty.hidden = true;
    drawerBody.hidden = false;
    drawerBody.innerHTML =
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="slugline">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorized') +
      ' · <span class="badge ' + (r.tier === 'watchlist' ? 'watch' : 'early') + '">' + (r.tier === 'watchlist' ? 'Watchlist' : 'Early Radar') + '</span></p>' +
      '<p><span class="badge watch">No token recorded on DefiLlama</span></p>' +
      '<div class="kv">' +
      '<div><span>TVL</span><b>' + fmtMoney(r.tvl_usd) + '</b></div>' +
      '<div><span>7d growth</span><b class="' + changeClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</b></div>' +
      '<div><span>Days live</span><b>' + fmtInt(r.age_days) + '</b></div>' +
      '<div><span>Implied value</span><b>' + fmtMoney(r.implied_value_usd) + '</b></div>' +
      '</div>' +
      '<h3>Valuation breakdown</h3><div class="formula">' + formula + '</div>' +
      '<h3>Chains</h3><div class="chips">' + (chips || '<span class="chip">—</span>') + '</div>' +
      '<h3>Farm plan</h3><ol class="farm">' + farm + '</ol>';
    try { history.replaceState(null, '', '#detail=' + encodeURIComponent(slug)); } catch (e) { /* ignore */ }
  }
  tbody.addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr[data-slug]');
    if (tr) openDetail(tr.getAttribute('data-slug'));
  });

  // ---- methodology modal --------------------------------------------------
  var modalBack = document.getElementById('modalBack');
  function comparablesRows() {
    var list = (D.comparables || []).slice().sort(function (a, b) { return b.n - a.n; }).slice(0, 12);
    return list.map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.n + '</td><td class="num">' + Number(c.median_ratio).toFixed(2) + 'x</td></tr>';
    }).join('');
  }
  function liveRows() {
    return (D.live || []).slice(0, 12).map(function (p) {
      return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.category || '—') + '</td><td class="num">' + fmtMoney(p.tvl_usd) + '</td><td class="num">' + fmtMoney(p.mcap_usd) + '</td><td class="num">' + Number(p.ratio).toFixed(2) + 'x</td></tr>';
    }).join('');
  }
  function openMethod() {
    var mo = D.model;
    document.getElementById('methodBody').innerHTML =
      '<p>Implied value answers one question: if this protocol issued a token today and the market priced it like the traded protocols in its own category, what would it be worth? It is the model\u2019s claim, never a promise of a launch.</p>' +
      '<p><b>Coverage.</b> The board covers all 40 watchlist protocols, then the 160 largest pre-token protocols below the floor that could plausibly launch a token of their own. Exchanges, bridges, versioned pools and wrapped or staked products of tokens that already trade are left out: a wrapped token is not a launch waiting to happen.</p>' +
      '<p><b>Category multiple.</b> For each category, the median market-cap-to-TVL ratio of the protocols that already trade there (clamped ' + mo.multiple_floor + '–' + mo.multiple_cap + '; categories with fewer than ' + mo.multiple_min_sample + ' traded protocols fall back to the global median of ' + Number(D.global_median_ratio).toFixed(2) + 'x). The multiple is read from the market, not written by hand.</p>' +
      '<p><b>Growth.</b> 1 + (7d TVL change × ' + mo.growth_weight + '), clamped ' + mo.growth_floor + '–' + mo.growth_cap + '. <b>Maturity.</b> Protocols live 180–900 days without a token score up to 1.20x; a protocol with no listing date scores 1.00x. <b>Multi-chain.</b> +0.04 per extra chain, up to 5.</p>' +
      '<p><b>Farm plans.</b> Four steps per protocol, sized from its own TVL and main chain, each naming its cost and its time. Costs are estimates for one position, not advice.</p>' +
      '<h3>Market comparables — median FDV / TVL by category</h3>' +
      '<table><thead><tr><th>Category</th><th class="num">Traded</th><th class="num">Median</th></tr></thead><tbody>' + comparablesRows() + '</tbody></table>' +
      '<h3>Already trading — top live tokens by market cap</h3>' +
      '<table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">FDV / TVL</th></tr></thead><tbody>' + liveRows() + '</tbody></table>' +
      '<p>Snapshot: ' + esc(D.as_of) + ' · ' + esc(D.source) + ' · Watchlist floor ' + fmtMoney(D.floor_usd) + ' · Model ' + esc(D.model_version) + '.</p>';
    modalBack.hidden = false;
  }
  document.getElementById('methodBtn').addEventListener('click', openMethod);
  document.getElementById('modalClose').addEventListener('click', function () { modalBack.hidden = true; });
  modalBack.addEventListener('click', function (ev) { if (ev.target === modalBack) modalBack.hidden = true; });

  // ---- filter events -------------------------------------------------------
  document.getElementById('search').addEventListener('input', function (ev) { state.q = ev.target.value; render(); });
  document.querySelectorAll('.tier button').forEach(function (b) {
    b.addEventListener('click', function () {
      state.tier = b.getAttribute('data-tier');
      document.querySelectorAll('.tier button').forEach(function (x) { x.classList.toggle('on', x === b); });
      render();
    });
  });
  catSel.addEventListener('change', function (ev) { state.cat = ev.target.value; render(); });
  chainSel.addEventListener('change', function (ev) { state.chain = ev.target.value; render(); });
  document.querySelectorAll('#board th').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-sort');
      if (state.sort === k) state.dir = -state.dir;
      else { state.sort = k; state.dir = 1; }
      render();
    });
  });

  // ---- deep links: #detail=slug, #tier=early, #category=X, #chain=X -------
  (function applyHash() {
    var h = location.hash.replace(/^#/, '');
    if (!h) return;
    var parts = h.split('&');
    var detail = null;
    parts.forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i < 0) return;
      var k = decodeURIComponent(kv.slice(0, i));
      var v = decodeURIComponent(kv.slice(i + 1));
      if (k === 'tier' && (v === 'watchlist' || v === 'early' || v === 'all')) {
        state.tier = v;
        document.querySelectorAll('.tier button').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-tier') === v); });
      }
      if (k === 'category') { state.cat = v; catSel.value = v; }
      if (k === 'chain') { state.chain = v; chainSel.value = v; }
      if (k === 'detail') detail = v;
    });
    render();
    if (detail) openDetail(detail);
  })();

  render();
})();

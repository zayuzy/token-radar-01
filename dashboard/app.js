// Launch Radar dashboard — renders window.RADAR (data.js) with no network.
// Board, filters, sorting and a detail view for every protocol. The model
// section states the pricing formula and its measured error, so a reader
// can audit every number on the page against the snapshot.
(function () {
  var D = window.RADAR;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var money = function (n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  };
  var pct = function (n) {
    if (n == null) return '<span class="slug">—</span>';
    return '<span class="' + (n >= 0 ? 'pos' : 'neg') + '">' +
      (n >= 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  };

  var cal = D.calibration;
  var totalImplied = D.rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
  $('stats').innerHTML = [
    [D.board_size + ' protocols ranked', 'every rankable pre-token protocol'],
    [D.watchlist_size + ' / ' + D.watchlist_size + ' watchlist', 'full coverage, floor is not the board'],
    [money(totalImplied), 'combined implied launch value'],
    [cal.comps + ' traded comps', 'price the board, from the same snapshot'],
  ].map(function (s) {
    return '<div class="stat"><b>' + esc(s[0]) + '</b><span>' + esc(s[1]) + '</span></div>';
  }).join('');

  $('model').innerHTML =
    '<b>How each implied value is priced.</b> ' +
    '<span class="formula">implied = TVL × category multiple × momentum × maturity × chain breadth</span><br>' +
    'The category multiple is the median market-cap/TVL of traded protocols in that category, ' +
    'shrunk toward the global median (' + cal.global_multiple + '×) when a category has few comps. ' +
    'Momentum is a damped 7-day TVL change, maturity rewards time tracked without a token, ' +
    'breadth rewards multi-chain presence. Calibration honesty: across ' + cal.comps +
    ' traded comps the log-log fit of market cap on TVL has slope ' + cal.loglog_slope +
    ', R² ' + cal.loglog_r2 + ' and a median miss of ' + cal.median_fold_error +
    '× — so every row shows a range, not false precision. Live-token protocols are kept apart below, never ranked.';

  var cats = {}, chains = {};
  D.rows.forEach(function (r) {
    if (r.category) cats[r.category] = 1;
    r.chains.forEach(function (c) { chains[c] = 1; });
  });
  $('cat').innerHTML = '<option value="">All categories</option>' +
    Object.keys(cats).sort().map(function (c) {
      return '<option>' + esc(c) + '</option>';
    }).join('');
  $('chain').innerHTML = '<option value="">All chains</option>' +
    Object.keys(chains).sort().map(function (c) {
      return '<option>' + esc(c) + '</option>';
    }).join('');

  var selected = D.rows[0] && D.rows[0].slug;

  function detail(r) {
    if (!r) { $('detail').innerHTML = '<p class="slug">Select a protocol.</p>'; return; }
    var age = r.age_days == null ? 'unknown' : r.age_days + ' days tracked';
    $('detail').innerHTML =
      '<h2>' + esc(r.name) + (r.watchlist ? '<span class="badge">watchlist</span>' : '') + '</h2>' +
      '<div class="sub">#' + r.rank + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.slug) + '</div>' +
      '<div class="kv">' +
      '<div><span>Implied value</span><b>' + money(r.implied_value_usd) + '</b></div>' +
      '<div><span>Range</span><b>' + money(r.implied_low_usd) + ' – ' + money(r.implied_high_usd) + '</b></div>' +
      '<div><span>TVL</span><b>' + money(r.tvl_usd) + '</b></div>' +
      '<div><span>7-day TVL</span><b>' + pct(r.change_7d) + '</b></div>' +
      '<div><span>Farm score</span><b>' + r.farm_score + ' / 100</b></div>' +
      '<div><span>Age</span><b>' + esc(age) + '</b></div></div>' +
      '<h3>Show the working</h3><div class="work">' +
      money(r.tvl_usd) + ' TVL × ' + r.model.multiple + '× category multiple\n' +
      '× ' + r.model.momentum + ' momentum × ' + r.model.maturity +
      ' maturity × ' + r.model.breadth + ' breadth\n= ' + money(r.implied_value_usd) +
      ' implied (range ÷/× ' + cal.median_fold_error + ')</div>' +
      '<p class="slug">Chains: ' + esc(r.chains.join(', ') || '—') +
      (r.listed_at ? ' · tracked since ' + esc(r.listed_at) : '') + '</p>' +
      '<h3>How to farm it</h3><ol>' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol>';
  }

  function render() {
    var q = $('q').value.toLowerCase(), cat = $('cat').value,
      chain = $('chain').value, watch = $('watch').checked,
      minFarm = Number($('minfarm').value), sort = $('sort').value;
    $('minfarmv').textContent = minFarm;
    var rows = D.rows.filter(function (r) {
      return (!q || (r.name + ' ' + r.slug).toLowerCase().indexOf(q) >= 0) &&
        (!cat || r.category === cat) &&
        (!chain || r.chains.indexOf(chain) >= 0) &&
        (!watch || r.watchlist) && r.farm_score >= minFarm;
    });
    var key = { rank: 'rank', farm: 'farm_score', tvl: 'tvl_usd', mom: 'change_7d' }[sort];
    rows.sort(function (a, b) {
      return sort === 'rank' ? a.rank - b.rank
        : (b[key] == null ? -1e18 : b[key]) - (a[key] == null ? -1e18 : a[key]);
    });
    $('count').textContent = rows.length + ' shown';
    $('rows').innerHTML = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"' +
        (r.slug === selected ? ' class="sel"' : '') + '>' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' +
        (r.watchlist ? '<span class="badge">watchlist</span>' : '') +
        '<div class="slug">' + esc(r.slug) + '</div></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + money(r.tvl_usd) + '</td><td>' + pct(r.change_7d) + '</td>' +
        '<td class="val">' + money(r.implied_value_usd) + '</td>' +
        '<td class="range">' + money(r.implied_low_usd) + '–' + money(r.implied_high_usd) + '</td>' +
        '<td><span class="farm' + (r.farm_score >= 60 ? ' hi' : '') + '">' + r.farm_score + '</span></td>' +
        '<td class="chains">' + esc(r.chains.slice(0, 4).join(', ')) +
        (r.chains.length > 4 ? ' +' + (r.chains.length - 4) : '') + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call($('rows').children, function (tr) {
      tr.addEventListener('click', function () {
        selected = tr.getAttribute('data-slug');
        detail(D.rows.find(function (r) { return r.slug === selected; }));
        render();
      });
    });
  }

  ['q', 'cat', 'chain', 'watch', 'minfarm', 'sort'].forEach(function (id) {
    $(id).addEventListener('input', render);
    $(id).addEventListener('change', render);
  });

  // Deep links for screenshots and sharing: #detail=<slug>, #cat=<category>,
  // #watch=1, #q=<text>. Purely local state, still no network.
  var hash = {};
  location.hash.replace(/^#/, '').split('&').forEach(function (kv) {
    var i = kv.indexOf('=');
    if (i > 0) hash[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  });
  if (hash.cat) $('cat').value = hash.cat;
  if (hash.chain) $('chain').value = hash.chain;
  if (hash.q) $('q').value = hash.q;
  if (hash.watch) $('watch').checked = true;
  if (hash.sort) $('sort').value = hash.sort;
  if (hash.detail) selected = hash.detail;

  detail(D.rows.find(function (r) { return r.slug === selected; }) || D.rows[0]);
  render();

  $('live').innerHTML = '<h3>Already trading — the comps that price this board (not ranked)</h3>' +
    '<div class="livegrid">' + D.live.map(function (p) {
      return '<div class="livecard"><b>' + esc(p.name) + '</b>' +
        esc(p.category || '') + ' · mcap ' + money(p.mcap_usd) +
        ' · TVL ' + money(p.tvl_usd) + ' · ' + p.multiple + '×</div>';
    }).join('') + '</div>';

  $('foot').textContent = 'Snapshot as of ' + D.as_of + ' · ' + D.source +
    ' · Universe ' + D.universe + ' protocols, watchlist floor ' + money(D.floor_usd) +
    '. Static page: renders from local data with no network requests.';
})();

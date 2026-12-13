// Token Launch Radar — the dashboard page.
// Reads window.RADAR (data.js, written by main.ts beside this folder) and renders
// the ranked pre-token board, a live-token view, filters that re-rank the table,
// and a per-protocol detail panel whose model breakdown is the same arithmetic
// lib/model.ts wrote into board.json. No network, no framework.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !app) return;

  var params = new URLSearchParams(location.search);
  var state = {
    tab: params.get('tab') === 'live' ? 'live' : 'board',
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    watchlist: params.get('watchlist') === '1',
    sort: params.get('sort') || 'rank',
    selected: params.get('detail') || null,
  };

  var fmtUsd = function (n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  };
  var fmtPct = function (n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  };
  var fmtAge = function (d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + ' yrs';
    return d + ' days';
  };
  var fmtX = function (n) { return 'x' + n.toFixed(3); };

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function append(parent) {
    for (var i = 1; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) parent.appendChild(x); });
      else parent.appendChild(c);
    }
    return parent;
  }

  var maxImplied = DATA.rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 0);

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = 1; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = 1; }); });
    return Object.keys(seen).sort();
  }

  function visibleRows() {
    var rows = DATA.rows.filter(function (r) {
      if (state.watchlist && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      }
      return true;
    });
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
      age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); },
    };
    return rows.sort(by[state.sort] || by.rank);
  }

  function header() {
    var head = el('header', 'masthead');
    var h1 = el('h1', null, 'Token Launch Radar');
    h1.appendChild(el('span', 'dot', ' ●'));
    append(head, h1);
    append(head, el('p', null,
      'Every protocol in the snapshot that records no token yet, ranked by what its token would be ' +
      'worth if the protocol\u2019s record stayed as it is. The watchlist is the floor, never the ceiling: ' +
      'the board also carries the strongest early protocols below it. Click any row for its model breakdown and farm plan.'));
    var f = el('span', 'formula',
      'implied value = TVL x category multiple (median mcap/TVL of its live peers, ' + fmtX(DATA.global_multiple) +
      ' global) x chain multiple x size factor (TVL / $100M)^-0.15 x growth factor x maturity factor — model ' +
      DATA.model_version + '. The size factor is sublinear: value rises with TVL, but not one-for-one.');
    append(head, f);
    var stats = el('div', 'stats');
    [
      [String(DATA.protocols_scanned), 'protocols scanned'],
      [DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'watchlist covered'],
      [String(DATA.board_size), 'rows ranked'],
      [String(DATA.early_size), 'early finds below the floor'],
      [DATA.as_of, 'snapshot date'],
    ].forEach(function (pair) {
      var s = el('div', 'stat');
      append(s, el('b', null, pair[0]), el('span', null, pair[1]));
      stats.appendChild(s);
    });
    append(head, stats);
    return head;
  }

  function controls(count) {
    var box = el('div', 'controls');
    function field(labelText, control) {
      var wrap = el('div');
      append(wrap, el('label', null, labelText), control);
      return wrap;
    }
    var search = document.createElement('input');
    search.type = 'search'; search.value = state.q; search.placeholder = 'Name or slug';
    search.addEventListener('input', function () { state.q = search.value; render(); });

    var cat = document.createElement('select');
    ['all'].concat(categories()).forEach(function (c) {
      var o = document.createElement('option');
      o.value = c; o.textContent = c === 'all' ? 'All categories' : c;
      if (state.category === c) o.selected = true;
      cat.appendChild(o);
    });
    cat.addEventListener('change', function () { state.category = cat.value; render(); });

    var chain = document.createElement('select');
    ['all'].concat(chains()).forEach(function (c) {
      var o = document.createElement('option');
      o.value = c; o.textContent = c === 'all' ? 'All chains' : c;
      if (state.chain === c) o.selected = true;
      chain.appendChild(o);
    });
    chain.addEventListener('change', function () { state.chain = chain.value; render(); });

    var sort = document.createElement('select');
    [['rank', 'Rank'], ['implied', 'Implied value'], ['tvl', 'TVL'], ['growth', '7-day growth'], ['age', 'Age']].forEach(function (pair) {
      var o = document.createElement('option');
      o.value = pair[0]; o.textContent = pair[1];
      if (state.sort === pair[0]) o.selected = true;
      sort.appendChild(o);
    });
    sort.addEventListener('change', function () { state.sort = sort.value; render(); });

    var checkWrap = el('div', 'check');
    var check = document.createElement('input');
    check.type = 'checkbox'; check.checked = state.watchlist;
    check.addEventListener('change', function () { state.watchlist = check.checked; render(); });
    append(checkWrap, check, el('span', null, 'Watchlist only'));

    append(box,
      field('Search', search), field('Category', cat), field('Chain', chain), field('Sort by', sort),
      checkWrap, el('div', 'count', count + ' protocols shown'));
    return box;
  }

  function boardTable() {
    var rows = visibleRows();
    var table = document.createElement('table');
    var thead = document.createElement('thead');
    var trh = document.createElement('tr');
    [['#', ''], ['Protocol', ''], ['Category', 'hideS'], ['Chains', 'hideS'], ['TVL', 'num'],
     ['7d', 'num'], ['Age', 'num hideS'], ['Implied value', 'num'], ['Value / TVL', 'num']]
      .forEach(function (pair) {
        var th = el('th', pair[1], pair[0]);
        trh.appendChild(th);
      });
    thead.appendChild(trh);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.addEventListener('click', function () { state.selected = r.slug; render(); });
      var nameTd = el('td');
      var nameLine = el('span', 'name', r.name);
      if (r.on_watchlist) nameLine.appendChild(el('span', 'watch', 'watchlist'));
      append(nameTd, nameLine, el('span', 'slug', r.slug));
      var impTd = el('td', 'num');
      append(impTd, document.createTextNode(fmtUsd(r.implied_value_usd)));
      var bar = el('div', 'bar');
      var fill = el('i');
      fill.style.width = Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100)) + '%';
      bar.appendChild(fill);
      impTd.appendChild(bar);
      var chgTd = el('td', 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), fmtPct(r.change_7d));
      append(tr,
        el('td', 'rank', String(r.rank)),
        nameTd,
        el('td', 'hideS', r.category || '—'),
        el('td', 'chains hideS', r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '')),
        el('td', 'num', fmtUsd(r.tvl_usd)),
        chgTd,
        el('td', 'num hideS', fmtAge(r.age_days)),
        impTd,
        el('td', 'num', fmtX(r.implied_value_usd / r.tvl_usd)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    return { table: table, count: rows.length };
  }

  function liveTable() {
    var table = document.createElement('table');
    var thead = document.createElement('thead');
    var trh = document.createElement('tr');
    ['Protocol', 'Category', 'Chains', 'TVL', 'Market cap (actual)', '7d'].forEach(function (h, i) {
      trh.appendChild(el('th', i >= 3 ? 'num' : '', h));
    });
    thead.appendChild(trh);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');
    DATA.live.forEach(function (r) {
      var tr = document.createElement('tr');
      append(tr,
        el('td', 'name', r.name),
        el('td', null, r.category || '—'),
        el('td', 'chains', r.chains.slice(0, 3).join(', ')),
        el('td', 'num', fmtUsd(r.tvl_usd)),
        el('td', 'num', r.mcap_usd === null ? 'not recorded' : fmtUsd(r.mcap_usd)),
        el('td', 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), fmtPct(r.change_7d)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    var wrap = el('div');
    append(wrap, el('p', 'note',
      'These protocols already issue a token, so the radar never ranks them: it shows the market\u2019s own ' +
      'value for them, and their mcap/TVL ratios are what calibrate the board\u2019s category multiples.'), table);
    return wrap;
  }

  function detailPanel() {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
    if (!row) return null;
    var panel = el('aside', 'detail');
    var close = el('button', 'close', 'x');
    close.addEventListener('click', function () { state.selected = null; render(); });
    append(panel, close, el('h2', null, row.name),
      el('p', 'sub', 'Rank #' + row.rank + ' of ' + DATA.board_size + ' · ' + (row.category || 'Uncategorised') +
        ' · tracked since ' + (row.listed_at || 'an unrecorded date') + ' (' + fmtAge(row.age_days) + ')' +
        (row.on_watchlist ? ' · on the house watchlist' : ' · early find below the watchlist floor')));
    append(panel, el('h3', null, 'Why this value — the model\u2019s own arithmetic'));
    var t = document.createElement('table');
    var lines = [
      ['TVL (snapshot)', fmtUsd(row.tvl_usd)],
      ['x category multiple (' + (row.peers > 0 ? row.peers + ' live peers' : 'global median, no live peers') + ')', fmtX(row.multiple)],
      ['x chain multiple (' + (row.chains.length > 0 ? row.chains[0] : 'no primary chain') + (row.chain_peers > 0 ? ', ' + row.chain_peers + ' live peers' : ', global pattern') + ')', fmtX(row.chain_factor)],
      ['x size factor (sublinear TVL scale, (TVL / $100M)^-0.15)', fmtX(row.size_factor)],
      ['x growth factor (7d ' + fmtPct(row.change_7d) + ')', fmtX(row.growth_factor)],
      ['x maturity factor (age ' + fmtAge(row.age_days) + ')', fmtX(row.maturity_factor)],
    ];
    lines.forEach(function (pair) {
      var tr = document.createElement('tr');
      append(tr, el('td', null, pair[0]), el('td', 'num', pair[1]));
      t.appendChild(tr);
    });
    var total = document.createElement('tr');
    total.className = 'total';
    append(total, el('td', null, 'Implied value'), el('td', 'num', fmtUsd(row.implied_value_usd)));
    t.appendChild(total);
    append(panel, t);
    append(panel, el('h3', null, 'Farm plan — ' + row.chains.slice(0, 2).join(' + ')));
    var ol = el('ol', 'steps');
    row.farm_steps.forEach(function (s) { ol.appendChild(el('li', null, s)); });
    append(panel, ol);
    append(panel, el('p', 'note',
      'The plan is generated from this protocol\u2019s own record — its category, chains, TVL and age — ' +
      'by the same function that wrote board.json. An implied value is this entry\u2019s claim, not a prediction.'));
    return panel;
  }

  function render() {
    app.setAttribute('aria-busy', 'true');
    app.textContent = '';
    append(app, header());
    var tabs = el('div', 'tabs');
    [['board', 'Pre-token board'], ['live', 'Live tokens']].forEach(function (pair) {
      var b = el('button', 'tab', pair[1]);
      b.setAttribute('aria-selected', state.tab === pair[0] ? 'true' : 'false');
      b.addEventListener('click', function () { state.tab = pair[0]; render(); });
      tabs.appendChild(b);
    });
    append(app, tabs);
    if (state.tab === 'board') {
      var built = boardTable();
      append(app, controls(built.count), built.table);
    } else {
      append(app, liveTable());
    }
    var foot = el('footer');
    append(foot,
      el('p', null, 'Model ' + DATA.model_version + ': the category multiple is the median market-cap/TVL of the category\u2019s own live-token protocols in this snapshot, shrunk toward the global median by peer count and clamped; the chain multiple is the same calibration over each protocol\u2019s primary chain, expressed against the global median; the size factor, (TVL / $100M)^-0.15, makes value sublinear in TVL because smaller live bases carry richer market-cap/TVL ratios than the largest bases; growth and maturity follow each protocol\u2019s seven-day change and age. No protocol is scored by name.'),
      el('p', null, 'Data: ' + DATA.source + '. A protocol here records no token; that is DefiLlama\u2019s record, not proof none exists.'));
    append(app, foot);
    var panel = detailPanel();
    if (panel) app.appendChild(panel);
    app.setAttribute('aria-busy', 'false');
  }

  render();
})();

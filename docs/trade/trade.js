/* Trade market. Three views of trade.json (every week of the season):
 *   Market:        one row per player, priced like a stock, sortable, with a season chart
 *   Classic chart: one row per value, a name + trend slot per position, shaded by tier
 *   Listing (?p=id): one player's price history, summary and comparable players
 * Trend is the change from the week before. */
(() => {
  "use strict";
  const { esc, fmt, signed, injTag, posTag, logo, avatar, spark, chg, dir, listingURL } = FT;
  const $ = (s) => document.querySelector(s);
  const COLS = ["RB", "WR", "TE", "QB"];
  const VIEW_KEY = "ft-market-view";
  const S = { data: null, week: null, q: "", pos: "ALL", sort: "value", view: "chart", hist: null, heads: {} };

  const weekRows = (wk) => FT.rows({ cols: S.data.cols, rows: S.data.weeks.find((w) => w.week === wk).rows });
  /** a player's value in weeks 1..upto, holes filled (see FT.fillHist) */
  const history = (id, upto = S.data.current) => FT.fillHist(S.hist.slice(0, upto).map((m) => m.get(id) ?? null));
  /** % change since week 1, or null when he started the season at 0 */
  const seasonPct = (h, now) => (h[0] ? (now - h[0]) / h[0] * 100 : null);
  const tierVars = (t) => { const hs = [[150, 60], [125, 50], [85, 40], [54, 80], [40, 85], [26, 85], [8, 75], [350, 55]][t - 1] || [0, 0];
    return `--h:${hs[0]};--s:${hs[1]}%`; };

  const STATUS_LABEL = { DNP: "Missed practice", Limited: "Limited" };
  function status(r) {
    if (!r.injury) return '<span class="stat ok">Active</span>';
    const q = ["Questionable", "Doubtful", "DNP", "Limited"].includes(r.injury);
    return `<span class="stat ${q ? "q" : "out"}" title="${esc(r.injury_part || "")}">${esc(STATUS_LABEL[r.injury] || r.injury)}</span>`;
  }
  /** our value minus the experts' price, colored: positive = we like him more */
  const edgeCell = (r) => (r.edge == null ? '<span class="s muted">—</span>'
    : `<span class="chg ${Math.abs(r.edge) < 2 ? "flat" : dir(r.edge)}" title="Experts price him at ${fmt(r.market)}">${signed(r.edge)}</span>`);

  /* ---------------- market list ---------------- */
  function renderList() {
    const q = S.q.trim().toLowerCase();
    let list = weekRows(S.week).map((r) => {
      const h = history(r.id, S.week), seen = h.filter((x) => x != null);
      return { ...r, h, hi: Math.max(...seen), lo: Math.min(...seen), season: seasonPct(h, r.value), fresh: !h[0] };
    });
    if (S.pos !== "ALL") list = list.filter((r) => r.pos === S.pos);
    if (q) list = list.filter((r) => r.name.toLowerCase().includes(q) || r.team.toLowerCase() === q);
    const key = { value: (r) => r.value, trend: (r) => r.trend ?? -999, season: (r) => r.season ?? -999, ppg: (r) => r.ppg,
      market: (r) => r.market ?? -999, edge: (r) => r.edge ?? -999 }[S.sort];
    list.sort((a, b) => key(b) - key(a));

    const th = (k, label) => `<button type="button" data-sort="${k}" class="${S.sort === k ? "on" : ""}">${label}</button>`;
    const head = `<div class="mk-grid mk-th" role="row"><span>#</span><span>PLAYER</span><span class="r">${th("value", "VALUE")}</span>
      <span class="r">${th("trend", "1W")}</span><span class="r">${th("season", "SEASON")}</span><span class="c">WK 1–${S.week}</span>
      <span class="r">HIGH</span><span class="r">LOW</span><span class="r">${th("market", "EXPERTS")}</span><span class="r">${th("edge", "EDGE")}</span>
      <span class="r">${th("ppg", "PPG")}</span><span>STATUS</span></div>`;
    const body = list.map((r, i) => `<a class="mk-grid mk-row" href="${listingURL(r.id)}">
        <span class="rk">${i + 1}</span>
        <span class="who">${avatar(S.heads[r.id], r.name, 36)}<span><span class="nm">${esc(r.name)}${injTag(r.injury)}</span>
          <span class="sub">${logo(r.team, 14)}${esc(r.pos)} · ${esc(r.team)} · <i class="tierdot" style="${tierVars(r.tier)}"></i> Tier ${r.tier}</span></span></span>
        <span class="v">${fmt(r.value)}</span>
        <span class="r">${chg(r.trend)}</span>
        <span class="r"><span class="chg ${dir(r.season)}">${r.season == null ? (r.fresh ? "New" : "—") : `${signed(r.season, 0)}%`}</span></span>
        <span class="c">${spark(r.h, 120, 30)}</span>
        <span class="s">${fmt(r.hi)}</span><span class="s">${fmt(r.lo)}</span>
        <span class="s">${r.market == null ? "—" : fmt(r.market)}</span><span class="r">${edgeCell(r)}</span><span class="s">${fmt(r.ppg)}</span>
        <span>${status(r)}</span></a>`).join("");
    $("#mk-table").innerHTML = head + (body || '<p class="mk-empty">No players match.</p>');
  }

  /* ---------------- classic chart ---------------- */
  function trendCell(t) {
    if (t == null) return '<td class="num tr new" title="Not on last week\'s chart">new</td>';
    if (Math.abs(t) < 0.25) return '<td class="num tr muted">0.0</td>';
    const a = Math.min(Math.abs(t) / 10, 1) * 0.55 + 0.12;
    const rgb = t > 0 ? "143,227,106" : "255,122,107";
    return `<td class="num tr" style="background:rgba(${rgb},${a.toFixed(2)})">${signed(t)}</td>`;
  }

  function renderChart() {
    const list = weekRows(S.week);
    const q = S.q.trim().toLowerCase();
    const hit = (r) => q && (r.name.toLowerCase().includes(q) || r.team.toLowerCase() === q);

    // group by value, then stack same-value players at a position onto extra rows
    const byVal = new Map();
    for (const r of list) {
      if (!byVal.has(r.value)) byVal.set(r.value, Object.fromEntries(COLS.map((p) => [p, []])));
      byVal.get(r.value)[r.pos].push(r);
    }
    const html = [];
    for (const [v, slots] of [...byVal.entries()].sort((a, b) => b[0] - a[0])) {
      const n = Math.max(...COLS.map((p) => slots[p].length));
      const tier = slots[COLS.find((p) => slots[p].length)][0].tier;
      for (let i = 0; i < n; i++) {
        const cells = COLS.map((p) => {
          const r = slots[p][i];
          if (!r) return '<td class="nm-c"></td><td class="tr"></td>';
          const title = `${r.name} · ${r.team} · ${fmt(r.ppg)} PPR/g over ${r.games} g${r.ecr ? ` · ECR ${r.ecr}` : ""}`;
          return `<td class="nm-c ${hit(r) ? "hl" : ""}" title="${esc(title)}"><a href="${listingURL(r.id)}" style="color:inherit">${esc(r.name)}</a>${injTag(r.injury)}</td>${trendCell(r.trend)}`;
        }).join("");
        html.push(`<tr class="t${tier}"><td class="num val">${v.toFixed(1)}</td>${cells}</tr>`);
      }
    }
    $("#trade tbody").innerHTML = html.join("");
    if (q) document.querySelector("#trade .hl")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function renderMovers() {
    const list = weekRows(S.week).filter((r) => r.trend != null);
    const item = (r) => `<li><span>${posTag(r.pos)}<a href="${listingURL(r.id)}" style="color:inherit">${esc(r.name)}</a> <span class="muted">${esc(r.team)}</span></span>
      <span class="r"><span class="${r.trend > 0 ? "pos-c" : "neg-c"}">${signed(r.trend)}</span> → ${fmt(r.value)}</span></li>`;
    const up = [...list].sort((a, b) => b.trend - a.trend).filter((r) => r.trend > 0).slice(0, 10);
    const down = [...list].sort((a, b) => a.trend - b.trend).filter((r) => r.trend < 0).slice(0, 10);
    const none = S.week === 1 ? "Week 1 is the starting point." : "No changes.";
    $("#risers").innerHTML = up.map(item).join("") || `<li class="muted">${none}</li>`;
    $("#fallers").innerHTML = down.map(item).join("") || `<li class="muted">${none}</li>`;
  }

  function render() {
    document.querySelectorAll("#view-seg button").forEach((b) => b.classList.toggle("on", b.dataset.view === S.view));
    document.querySelectorAll("#pos-seg button").forEach((b) => b.classList.toggle("on", b.dataset.pos === S.pos));
    $("#pos-seg").hidden = S.view !== "list";
    $("#list-view").hidden = S.view !== "list";
    $("#chart-view").hidden = S.view !== "chart";
    const live = S.week === S.data.current;
    const rows = weekRows(S.week);
    $("#asof").textContent = `Fantasy · ${S.data.season} · week ${S.week}${live ? " · updates after every game" : ""}`;
    const w = S.data.weeks.find((x) => x.week === S.week);
    $("#generated").textContent = live ? `${FT.updated(S.data.generated)}.` : `Rankings from ${w.ecr_date}.`;
    const ups = rows.filter((r) => r.trend > 0).length, downs = rows.filter((r) => r.trend < 0).length;
    $("#mk-stats").innerHTML = `<div><dt>PRICED</dt><dd>${rows.length}</dd></div>
      <div><dt>RISING</dt><dd class="chg up">${ups}</dd></div><div><dt>FALLING</dt><dd class="chg down">${downs}</dd></div>`;
    if (S.view === "list") renderList(); else { renderChart(); renderMovers(); }
  }

  /* ---------------- listing ---------------- */
  function renderListing(id) {
    const d = S.data;
    // his latest week on the market (he may have dropped off since)
    let wk = d.current, r;
    for (; wk >= 1; wk--) { r = weekRows(wk).find((x) => x.id === id); if (r) break; }
    const box = $("#listing-view");
    $("#market-view").hidden = true;
    box.hidden = false;
    const back = `<a class="back" href="./">← Back to the market</a>`;
    if (!r) { box.innerHTML = `${back}<p class="mk-empty">That player isn't on the market.</p>`; return; }
    document.title = `${r.name} · Trade Market · ${FT.BRAND}`;
    document.documentElement.dataset.cat = "fantasy";

    const h = history(id, wk), seen = h.filter((x) => x != null);
    const first = h.find((v) => v > 0) ?? r.value, hi = Math.max(...seen), lo = Math.min(...seen);
    const diffs = h.map((v, i) => (i && v != null && h[i - 1] != null ? v - h[i - 1] : null)).filter((x) => x != null);
    const mean = diffs.reduce((a, b) => a + b, 0) / (diffs.length || 1);
    const vol = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / (diffs.length || 1));
    const all = weekRows(wk);
    const posRank = all.filter((x) => x.pos === r.pos).findIndex((x) => x.id === id) + 1;
    const comps = all.filter((x) => x.id !== id).sort((a, b) => Math.abs(a.value - r.value) - Math.abs(b.value - r.value)).slice(0, 4);
    const [firstName, ...rest] = r.name.split(" ");
    const pct = seasonPct(h, r.value);

    box.innerHTML = `${back}
      <section class="listing-hero">
        <div class="who">${avatar(S.heads[id], r.name, 104)}<span>
          <p class="eyebrow">${esc(r.pos)} <span aria-hidden="true">/</span> ${logo(r.team, 16)} ${esc(r.team)} <span aria-hidden="true">/</span> Tier ${r.tier}</p>
          <h2>${esc(firstName)} <em>${esc(rest.join(" "))}</em></h2>
          <div class="meta"><span>${fmt(r.ppg)} PPR/g</span><span aria-hidden="true">·</span><span>${r.games} games</span>
            ${r.ecr ? `<span aria-hidden="true">·</span><span>Expert rank ${r.ecr}</span>` : ""}
            ${r.injury ? status(r) : ""}</div>
        </span></div>
        <div class="listing-price"><span>TRADE VALUE · WEEK ${wk}</span><b>${fmt(r.value)}</b>
          <span class="chg-pill ${dir(r.trend)}">${r.trend == null ? "New this week" : `${r.trend > 0 ? "▲" : r.trend < 0 ? "▼" : ""} ${signed(r.trend)} this week`}</span></div>
      </section>
      <div class="listing">
       <div class="main-col">
        <section class="chartcard" aria-labelledby="ph-h">
          <div class="chartcard-h"><div><h3 id="ph-h">Price history</h3><span id="range-chg"></span></div>
            <div class="seg2" role="group" aria-label="Range" id="range-seg">
              <button type="button" data-n="0">Season</button><button type="button" data-n="8">Last 8</button><button type="button" data-n="4">Last 4</button></div></div>
          <div id="bigchart"></div>
        </section>
        <section class="chartcard weekcard" aria-labelledby="wp-h">
        <div class="chartcard-h"><h3 id="wp-h">Weekly prices</h3></div>
        <div class="weeks">${h.map((v, i) => {
          const c = i && v != null && h[i - 1] != null ? v - h[i - 1] : null;
          return `<div class="wk"><i>WK ${i + 1}</i><b>${v == null ? "—" : fmt(v)}</b>${v == null ? '<span class="chg flat">off</span>' : c == null ? '<span class="chg flat">open</span>' : chg(c)}</div>`;
        }).join("")}</div>
        </section>
       </div>
        <aside class="side">
          <div class="sidecard"><h3>Market summary</h3>
            <dl class="sumgrid">
              <div><dt>SEASON HIGH</dt><dd>${fmt(hi)}</dd></div><div><dt>SEASON LOW</dt><dd>${fmt(lo)}</dd></div>
              <div><dt>FIRST PRICE</dt><dd>${fmt(first)}</dd></div><div><dt>SEASON CHANGE</dt><dd class="chg ${dir(pct)}">${pct == null ? `New wk ${h.findIndex((v) => v > 0) + 1}` : `${signed(pct, 0)}%`}</dd></div>
              <div><dt>SWINGS</dt><dd>±${fmt(vol)}/wk</dd></div><div><dt>${esc(r.pos)} RANK</dt><dd>#${posRank}</dd></div>
            </dl></div>
          <div class="sidecard"><h3>Our value vs the experts</h3>
            <dl class="sumgrid">
              <div><dt>OUR VALUE</dt><dd>${fmt(r.value)}</dd></div>
              <div><dt>EXPERT PRICE</dt><dd>${r.market == null ? "Unranked" : fmt(r.market)}</dd></div>
              <div><dt>EDGE</dt><dd>${edgeCell(r)}</dd></div><div><dt>EXPERT RANK</dt><dd>${r.ecr ? `#${r.ecr}` : "—"}</dd></div>
              <div><dt>NEXT GAME</dt><dd>${r.proj == null ? "—" : `${fmt(r.proj)} <span class="muted">vs ${esc(r.opp)}</span>`}</dd></div>
              <div><dt>CHANCE HE PLAYS</dt><dd>${r.avail == null ? "—" : `${Math.round(r.avail * 100)}%`}</dd></div>
              <div><dt>REST OF SEASON</dt><dd>${r.ros == null ? "—" : `${fmt(r.ros)} pts`}</dd></div>
              <div><dt>FROM INJURIES</dt><dd>${r.boost ? `+${fmt(r.boost)} pts` : "—"}</dd></div>
            </dl>
            <p class="lede2" style="margin-top:12px">${r.edge == null ? "The experts don't rank him." : Math.abs(r.edge) < 2 ? "We and the experts agree."
              : r.edge > 0 ? "We value him above the experts: a buy." : "The experts value him above us: a sell."}
              ${r.boost ? " Part of his value is work he inherits from an injured teammate." : ""}</p></div>
          <div class="sidecard"><h3>Trades for about the same</h3><p class="lede2">The closest values on this week's market</p>
            ${comps.map((c) => `<a class="comp" href="${listingURL(c.id)}"><span class="who">${avatar(S.heads[c.id], c.name, 32)}<span>
              <span class="nm">${esc(c.name)}</span><span class="sub">${logo(c.team, 14)}${esc(c.pos)} · ${esc(c.team)}</span></span></span>
              <span class="r">${fmt(c.value)}${chg(c.trend)}</span></a>`).join("")}</div>
        </aside>
      </div>
`;

    const draw = (n) => {
      document.querySelectorAll("#range-seg button").forEach((b) => b.classList.toggle("on", +b.dataset.n === n));
      const start = n ? Math.max(0, h.length - n) : 0;
      const pts = h.map((v, i) => ({ v, wk: i + 1 })).slice(start);
      const vals = pts.map((p) => p.v).filter((x) => x != null);
      const step = 10, gLo = Math.max(0, Math.floor((Math.min(...vals) - 2) / step) * step), gHi = Math.ceil((Math.max(...vals) + 2) / step) * step;
      const x0 = 44, x1 = 784, top = 14, bot = 262;
      const X = (i) => x0 + (pts.length > 1 ? i * (x1 - x0) / (pts.length - 1) : (x1 - x0) / 2);
      const Y = (v) => bot - (v - gLo) / (gHi - gLo || 1) * (bot - top);
      const on = pts.map((p, i) => ({ ...p, x: X(i), y: p.v == null ? null : Y(p.v) })).filter((p) => p.y != null);
      const line = on.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
      const grid = [];
      for (let g = gLo; g <= gHi; g += step) grid.push(`<line class="grid" x1="${x0}" x2="${x1}" y1="${Y(g)}" y2="${Y(g)}"/><text x="0" y="${Y(g) + 4}">${g}</text>`);
      const first = on[0], last = on[on.length - 1];
      const delta = last.v - first.v;
      $("#range-chg").innerHTML = `${chg(delta)} <span class="muted" style="font-size:13px">over ${n ? `the last ${pts.length} weeks` : "the season"}</span>`;
      $("#bigchart").innerHTML = `<svg class="bigchart" viewBox="0 0 800 300" role="img"
          aria-label="${esc(r.name)} trade value from week ${pts[0].wk} to ${pts[pts.length - 1].wk}: ${fmt(first.v)} to ${fmt(last.v)}">
        ${grid.join("")}
        <path class="area" d="M${first.x},${bot} L${line.split(" ").join(" L")} L${last.x},${bot} Z"/>
        <polyline class="ln" points="${line}"/>
        ${on.map((p) => `<circle class="pt ${p === last ? "now" : ""}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p === last ? 6 : 3.5}"><title>Week ${p.wk}: ${fmt(p.v)}</title></circle>`).join("")}
        ${pts.map((p, i) => `<text x="${X(i)}" y="292" text-anchor="middle">W${p.wk}</text>`).join("")}
      </svg>`;
    };
    $("#range-seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) draw(+b.dataset.n); });
    draw(0);
    window.scrollTo(0, 0);
  }

  function legend() {
    const t = S.data.tiers;
    $("#tier-legend").innerHTML = t.map((lo, i) => {
      const hi = i === 0 ? null : t[i - 1];
      return `<span class="tchip t${i + 1}" title="${hi ? `${lo}–${hi}` : `${lo}+`}">${i + 1}</span>`;
    }).join("");
  }

  function method() {
    const s = S.data.settings;
    const rp = s.replacement;
    $("#trade-method").innerHTML = `
      <p>The value is <b>ours</b>: how many PPR points a week a player should add over the best player you could pick
        up off waivers (about QB${rp.QB}, RB${rp.RB}, WR${rp.WR}, TE${rp.TE}) for the rest of the fantasy season, through
        week ${s.end_week}, times ${s.scale}. The best players land near 100.</p>
      <p>Each of his remaining games is projected by a model trained on every game since 2016: his usage (targets,
        carries, snap share, target and air-yards share), recent form, last season, the defense he faces, home or away,
        and Vegas' implied total for his team when there's a line. On past seasons it beat the expert consensus on
        start/sit calls (see <a href="../experts/">Us vs the Experts</a>). Then the news: the injury report and live injury tags turn into a chance he plays each game,
        so a questionable tag costs a little, out costs a game, and IR or a season-ending injury costs the rest of the
        season. The points an injured player will miss go to the healthy players behind him on the depth chart
        (${Math.round(s.transfer * 100)}% of them, mostly to the backup). In the live week, a player being added in
        thousands of leagues moves part of the way toward the lead role at his position before the report confirms it,
        and the starter ahead of him gives up that work (up to a quarter of his projection): negative buzz counts too.</p>
      <p><b>Experts</b> is the market price: FantasyPros' expert consensus rank, put on our scale (the experts' Nth player
        gets the value of our Nth player). <b>Edge</b> is our value minus that price: positive means we like him more
        than the experts do (buy), negative means less (sell). Past weeks are rebuilt from what was known at the time,
        and the current week also counts games already played, so values move after every game and every report.</p>`;
  }

  async function init() {
    S.data = await FT.getJSON("trade.json");
    S.heads = S.data.headshots || {};
    S.hist = S.data.weeks.map((w) => new Map(w.rows.map((r) => [r[0], r[4]])));
    S.week = S.data.current;

    const pid = new URLSearchParams(location.search).get("p");
    if (pid) { renderListing(pid); return; }

    try { if (localStorage.getItem(VIEW_KEY) === "list") S.view = "list"; } catch (_) { /* private mode */ }
    $("#week-sel").innerHTML = [...S.data.weeks].reverse().map((w) =>
      `<option value="${w.week}">${w.week}${w.week === S.data.current ? " (now)" : ""}</option>`).join("");
    $("#week-sel").addEventListener("change", (e) => { S.week = +e.target.value; render(); });
    $("#view-seg").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      S.view = b.dataset.view;
      try { localStorage.setItem(VIEW_KEY, S.view); } catch (_) { /* private mode */ }
      render();
    });
    $("#pos-seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { S.pos = b.dataset.pos; render(); } });
    $("#mk-table").addEventListener("click", (e) => { const b = e.target.closest("button[data-sort]"); if (b) { e.preventDefault(); S.sort = b.dataset.sort; renderList(); } });
    let t;
    $("#search").addEventListener("input", (e) => { S.q = e.target.value; clearTimeout(t); t = setTimeout(render, 150); });
    legend();
    method();
    render();
  }

  init().catch((err) => { console.error(err); $("#asof").textContent = "Couldn't load trade values."; });
})();

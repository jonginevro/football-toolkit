/* Home: the week's market movers, a featured listing, the slate, and every tool by category. */
(() => {
  "use strict";
  const { esc, fmt, signed, posTag, PAGES, CATS, ROOT, logo, avatar, spark, chg, dir, listingURL, wxIcon } = FT;
  const $ = (s) => document.querySelector(s);
  const page = (k) => new URL(PAGES.find((p) => p.key === k).href, ROOT).pathname;
  const lastName = (n) => n.replace(/ (Jr\.|Sr\.|II|III|IV)$/, "").split(" ").slice(-1)[0].toUpperCase();

  /* ---- trade market: ticker, featured mover, movers boards ---- */
  async function market() {
    const d = await FT.getJSON("trade.json");
    const heads = d.headshots || {};
    const weeks = d.weeks.map((w) => new Map(w.rows.map((r) => [r[0], r[4]])));
    const hist = (id) => FT.fillHist(weeks.map((m) => m.get(id) ?? null));
    const cur = FT.rows({ cols: d.cols, rows: d.weeks.find((w) => w.week === d.current).rows });
    const moved = cur.filter((r) => r.trend != null);
    const up = [...moved].filter((r) => r.trend > 0).sort((a, b) => b.trend - a.trend);
    const down = [...moved].filter((r) => r.trend < 0).sort((a, b) => a.trend - b.trend);

    $("#asof").textContent = `${d.season} season · Week ${d.current}`;
    $("#wk-title").innerHTML = `Week ${d.current} <em>at a glance</em>`;

    // the tape: two copies side by side, scrolled half its width so it loops seamlessly
    const tape = [...up.slice(0, 10), ...down.slice(0, 10)].sort((a, b) => Math.abs(b.trend) - Math.abs(a.trend))
      .map((r) => `<a href="${listingURL(r.id)}"><b>${esc(lastName(r.name))}</b> ${fmt(r.value)} ${chg(r.trend)}</a>`).join("");
    $("#ticker-lab").textContent = `MOVERS · WK ${d.current}`;
    const tk = $("#ticker");
    tk.innerHTML = `<div class="tape">${tape}</div>`;
    // repeat the movers until one copy is wider than the screen (zoomed out too), then add the copy that loops
    const one = tk.firstElementChild.scrollWidth || 1;
    const reps = Math.max(1, Math.ceil(Math.max(screen.width, innerWidth) * 1.2 / one));
    const copy = tape.repeat(reps);
    tk.innerHTML = `<div class="tape">${copy}</div><div class="tape" aria-hidden="true">${copy.replace(/<a /g, '<a tabindex="-1" ')}</div>`;
    tk.style.setProperty("--dur", `${Math.round(one * reps / 45)}s`); // about 45 px a second

    // featured: the biggest riser who's healthy enough to trade for and worth a roster spot (20+),
    // so a deep-bench guy going 2 -> 8 doesn't take the spot
    const healthy = (r) => !r.injury || r.injury === "Questionable";
    const f = up.find((r) => healthy(r) && r.value >= 20) || up.find(healthy) || cur[0];
    if (f) feature(f, hist(f.id), heads[f.id], d.current);

    const row = (r) => `<a class="mrow" href="${listingURL(r.id)}">
        <span class="who">${avatar(heads[r.id], r.name, 34)}<span><span class="nm">${esc(r.name)}</span>
          <span class="sub">${logo(r.team, 14)}${esc(r.pos)} · ${esc(r.team)}</span></span></span>
        ${spark(hist(r.id), 96, 28, dir(r.trend))}
        <span class="v">${fmt(r.value)}</span>${chg(r.trend)}</a>`;
    const none = '<p class="mk-empty">No changes yet this season.</p>';
    $("#gainers").innerHTML = up.slice(0, 5).map(row).join("") || none;
    $("#losers").innerHTML = down.slice(0, 5).map(row).join("") || none;
    return { drop: down[0] };
  }


  /* ---- featured mover: price chart with a hover readout, and its key numbers ---- */
  function feature(f, h, head, current) {
    const seen = h.filter((x) => x != null);
    const first = seen[0], hi = Math.max(...seen), lo = Math.min(...seen);
    const step = 10, gLo = Math.max(0, Math.floor((lo - 2) / step) * step), gHi = Math.ceil((hi + 2) / step) * step;
    const W = 640, H = 200, x0 = 30, x1 = 630, top = 10, bot = 176, n = h.length - 1;
    const X = (i) => x0 + i * (x1 - x0) / n, Y = (v) => bot - (v - gLo) / (gHi - gLo || 1) * (bot - top);
    const on = h.map((v, i) => ({ v, i, wk: i + 1 })).filter((p) => p.v != null);
    const line = on.map((p) => `${X(p.i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(" ");
    const grid = [];
    for (let g = gLo; g <= gHi; g += step) grid.push(`<line x1="${x0}" x2="${x1}" y1="${Y(g)}" y2="${Y(g)}" class="fgrid"/><text x="0" y="${Y(g) + 4}">${g}</text>`);
    const hiP = on.find((p) => p.v === hi), loP = on.find((p) => p.v === lo);
    const mark = (p, label, dy) => `<circle cx="${X(p.i)}" cy="${Y(p.v)}" r="3.5" class="fmark"/>
      <text x="${Math.min(Math.max(X(p.i), x0 + 20), x1 - 20)}" y="${Y(p.v) + dy}" text-anchor="middle" class="flab">${label} ${fmt(p.v)}</text>`;
    const pct = h[0] ? (f.value - h[0]) / h[0] * 100 : null;
    const el = $("#feature");
    el.href = listingURL(f.id);
    el.innerHTML = `
      <div class="feature-top">
        <div class="who">${avatar(head, f.name, 64)}<span>
          <span class="cat-l fantasy">Biggest mover this week</span>
          <span class="nm">${esc(f.name)}</span>
          <span class="sub">${logo(f.team, 16)}${esc(f.pos)} · ${esc(f.team)} · Tier ${f.tier}${f.injury ? ` · ${esc(f.injury)}` : ""}</span></span></div>
        <div class="price"><b>${fmt(f.value)}</b><span class="chg-pill ${dir(f.trend)}">${f.trend > 0 ? "▲" : "▼"} ${signed(f.trend)} this week</span></div>
      </div>
      <div class="fchart">
        <svg class="feature-chart" viewBox="0 0 ${W} ${H}" role="img"
          aria-label="${esc(f.name)} trade value by week: first ${fmt(first)}, high ${fmt(hi)}, low ${fmt(lo)}, now ${fmt(f.value)}">
          ${grid.join("")}
          <path d="M${X(on[0].i)},${bot} L${line.split(" ").join(" L")} L${X(on[on.length - 1].i)},${bot} Z" class="farea"/>
          <polyline points="${line}" class="fline"/>
          ${mark(hiP, "High", -10)}${hiP.i === loP.i || Math.abs(X(hiP.i) - X(loP.i)) < 70 ? "" : mark(loP, "Low", 18)}
          ${h.map((v, i) => `<text x="${X(i)}" y="196" text-anchor="middle">${i + 1}</text>`).join("")}
          <line class="fcross" x1="0" x2="0" y1="${top}" y2="${bot}" visibility="hidden"/>
          <circle class="fdot" r="6" visibility="hidden"/>
        </svg>
        <div class="ftip" hidden></div>
      </div>
      <dl class="fstats">
        <div><dt>1W</dt><dd>${chg(f.trend)}</dd></div>
        <div><dt>SEASON</dt><dd><span class="chg ${dir(pct)}">${pct == null ? "New" : `${signed(pct, 0)}%`}</span></dd></div>
        <div><dt>HIGH</dt><dd>${fmt(hi)}</dd></div><div><dt>LOW</dt><dd>${fmt(lo)}</dd></div>
        <div><dt>PPR/G</dt><dd>${fmt(f.ppg)}</dd></div><div><dt>EXPERT RANK</dt><dd>${f.ecr ?? "—"}</dd></div>
      </dl>`;

    // hover: snap to the nearest priced week, show its value and change
    const svg = el.querySelector("svg"), tip = el.querySelector(".ftip"), cross = el.querySelector(".fcross"), dot = el.querySelector(".fdot");
    const show = (clientX) => {
      const r = svg.getBoundingClientRect(), vx = (clientX - r.left) / r.width * W;
      const p = on.reduce((best, q) => (Math.abs(X(q.i) - vx) < Math.abs(X(best.i) - vx) ? q : best), on[0]);
      const prev = p.i ? h[p.i - 1] : null, c = prev != null ? p.v - prev : null;
      cross.setAttribute("x1", X(p.i)); cross.setAttribute("x2", X(p.i)); cross.setAttribute("visibility", "visible");
      dot.setAttribute("cx", X(p.i)); dot.setAttribute("cy", Y(p.v)); dot.setAttribute("visibility", "visible");
      tip.innerHTML = `<i>WEEK ${p.wk}${p.wk === current ? " · NOW" : ""}</i><b>${fmt(p.v)}</b>${c == null ? '<span class="chg flat">first price</span>' : chg(c)}`;
      tip.hidden = false;
      const left = X(p.i) / W * 100;
      tip.style.left = `${left}%`;
      tip.style.top = `${Y(p.v) / H * 100}%`;
      tip.classList.toggle("flip", left > 75);
    };
    const hide = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); };
    svg.addEventListener("pointermove", (e) => show(e.clientX));
    svg.addEventListener("pointerleave", hide);
  }

  /* ---- the slate: lines, implied totals, weather and upset flags in one card per game ---- */
  async function slate() {
    const [v, w, u] = await Promise.all([FT.getJSON("vegas.json"), FT.getJSON("weather.json"), FT.getJSON("upsets.json")]);
    const wx = new Map(w.games.map((g) => [g.id, g]));
    const picks = new Set(u.picks);
    const games = [...v.games].sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
    const card = (g, reason) => {
      const awayFav = g.away_imp >= g.home_imp, fav = awayFav ? g.away : g.home;
      const line = g.spread ? `${fav} −${Math.abs(g.spread)}` : "Pick'em";
      const tags = [];
      if (g.final) tags.push(`<span class="tag2">Final · ${g.away} ${g.away_score ?? ""}–${g.home_score ?? ""} ${g.home}</span>`);
      if (picks.has(g.id) && reason !== "Upset pick") tags.push(`<a class="tag2 pools" href="${page("upsets")}">Upset pick</a>`);
      const wg = wx.get(g.id), c = wg && wg.conditions;
      if (wg && wg.level >= 2 && !g.final) tags.push(`<a class="tag2 research" href="${page("weather")}">${esc(w.levels[wg.level])}</a>`);
      const fc = !wg || g.final ? "" : c ? `${wxIcon(wg, 16)}${c.temp}° · ${c.wind} mph${c.precip_prob >= 30 ? ` · ${c.precip_prob}% ${c.snow > 0 ? "snow" : "rain"}` : ""}`
        : wg.level === 0 ? `${wxIcon(wg, 16)}Indoors` : "";
      const team = (t, pts, isFav) => `<div class="sg-t ${isFav ? "fav" : ""}">${logo(t, 20)}${t === g.home ? "@ " : ""}${esc(t)}<span class="mono">${fmt(pts)}</span></div>`;
      return `<div class="sg ${g.final ? "final" : ""}">
        ${reason ? `<div class="sg-why">${esc(reason)}</div>` : ""}
        <div class="sg-h"><span>${esc(FT.kickoff(g.kickoff))}</span><span class="mono">${esc(line)} · O/U ${fmt(g.total)}</span></div>
        ${team(g.away, g.away_imp, awayFav)}${team(g.home, g.home_imp, !awayFav)}
        <div class="sg-bar" aria-hidden="true"><i style="width:${(g.away_imp / (g.away_imp + g.home_imp) * 100).toFixed(1)}%"></i><u></u></div>
        ${fc ? `<div class="sg-wx">${fc}</div>` : ""}
        <div class="sg-tags">${tags.join("")}</div></div>`;
    };
    // four games worth a look, each for its own reason: the shootout, the closest line,
    // an upset pick and the worst weather. Empty slots go to whatever kicks off next.
    const open = games.filter((g) => !g.final);
    const why = new Map();
    const take = (g, label) => { if (g && !why.has(g.id) && why.size < 4) why.set(g.id, label); };
    take([...open].sort((a, b) => b.total - a.total)[0], "Highest total");
    take([...open].sort((a, b) => Math.abs(a.spread) - Math.abs(b.spread))[0], "Closest line");
    take(open.find((g) => picks.has(g.id) && !why.has(g.id)), "Upset pick");
    const rough = open.filter((g) => (wx.get(g.id)?.level ?? 0) >= 2 && !why.has(g.id)).sort((a, b) => wx.get(b.id).level - wx.get(a.id).level)[0];
    take(rough, "Weather watch");
    open.forEach((g) => take(g, "Up next"));
    const featured = open.filter((g) => why.has(g.id)); // keeps kickoff order
    const ordered = [...open, ...games.filter((g) => g.final)];
    let all = false;
    const paint = () => {
      $("#slate").innerHTML = all ? ordered.map((g) => card(g, why.get(g.id))).join("") : featured.map((g) => card(g, why.get(g.id))).join("");
      const btn = $("#slate-more");
      btn.hidden = ordered.length <= featured.length;
      btn.innerHTML = `${all ? "Just the 4 to watch" : `All ${ordered.length} games`}<i class="chev" aria-hidden="true"></i>`;
      btn.classList.toggle("open", all);
      $("#slate-sub").firstChild.textContent = all ? `All ${ordered.length} games, in kickoff order, with each team's implied points · `
        : "Four games to watch, with each team's implied points · ";
      btn.setAttribute("aria-expanded", all);
    };
    $("#slate-more").addEventListener("click", () => { all = !all; paint(); if (!all) $("#slate-h").scrollIntoView({ block: "nearest" }); });
    paint();
    const sides = open.flatMap((g) => [{ t: g.away, p: g.away_imp }, { t: g.home, p: g.home_imp }]).sort((a, b) => b.p - a.p);
    const worst = w.games.filter((g) => !g.final && g.level != null).sort((a, b) => b.level - a.level)[0];
    return { picks: u.picks.map((id) => u.games.find((g) => g.id === id)).filter(Boolean), top: sides[0], worst, levels: w.levels };
  }

  async function safest() {
    const d = await FT.getJSON("survivor.json");
    const w = d.weeks.find((x) => x.games.some((g) => !g.final));
    if (!w) return null;
    return w.games.filter((g) => !g.final).flatMap((g) => [
      { team: g.home, opp: g.away, at: "vs", p: g.p_home }, { team: g.away, opp: g.home, at: "@", p: 1 - g.p_home }])
      .sort((a, b) => b.p - a.p)[0];
  }

  async function glance() {
    const [m, s, sv] = await Promise.all([market(), slate(), safest().catch(() => null)]);
    const item = (cat, label, right, href) => `<a href="${href}"><span><span class="cat-l ${cat}">${cat}</span><span class="gl-l">${label}</span></span>
      <span class="gl-r">${right}</span></a>`;
    const out = [];
    if (s.picks.length) out.push(item("pools", "Upset picks", s.picks.map((g) => `<span class="tm">${logo(g.dog, 18)}${esc(g.dog)}</span>`).join(""), page("upsets")));
    if (sv) out.push(item("pools", "Safest survivor pick", `${logo(sv.team, 18)}${esc(sv.team)} ${Math.round(sv.p * 100)}%`, page("survivor")));
    if (s.top) out.push(item("research", "Highest team total", `${logo(s.top.t, 18)}${esc(s.top.t)} ${fmt(s.top.p)}`, page("vegas")));
    if (s.worst && s.worst.level >= 2) out.push(item("research", "Worst weather", `${wxIcon(s.worst, 18)}${esc(s.worst.away)} @ ${esc(s.worst.home)}`, page("weather")));
    if (m.drop) out.push(item("fantasy", "Biggest drop", `${esc(m.drop.name)} <span class="chg down">${signed(m.drop.trend)}</span>`, listingURL(m.drop.id)));
    $("#glance").insertAdjacentHTML("beforeend", out.join(""));
  }

  /* ---- every tool, by category, each with a live peek at its data ---- */
  const list = (items) => `<ul class="peek">${items.join("")}</ul>`;
  const li = (left, right) => `<li><span>${left}</span><span class="r">${right}</span></li>`;

  async function vegas() {
    const d = await FT.getJSON("vegas.json");
    const top = FT.rows(d).filter((r) => !r.final).slice(0, 3);
    return list(top.map((r) => li(`${posTag(r.pos)}${esc(r.name)}`, `${fmt(r.vegas)} PPR`)));
  }

  async function weather() {
    const d = await FT.getJSON("weather.json");
    // games arrive worst-first; games with a forecast come before domes and finished games
    const top = [...d.games.filter((g) => g.conditions), ...d.games.filter((g) => !g.conditions)].slice(0, 3);
    const label = (g) => (g.level != null ? d.levels[g.level] : g.final ? "Final" : "No forecast yet");
    return list(top.map((g) => li(`${esc(g.away)} @ ${esc(g.home)}`, esc(label(g)))));
  }

  async function trade() {
    const d = await FT.getJSON("trade.json");
    const w = d.weeks.find((x) => x.week === d.current);
    const all = FT.rows({ cols: d.cols, rows: w.rows });
    return list(all.slice(0, 3).map((r) => li(`${posTag(r.pos)}${esc(r.name)}`, fmt(r.value))));
  }

  async function upsets() {
    const d = await FT.getJSON("upsets.json");
    const ml = (v) => (v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`);
    // the picks first, then the next-best long shots so there are always three lines
    const ids = [...d.picks, ...d.games.filter((g) => g.long_shot && !g.final && !d.picks.includes(g.id)).map((g) => g.id)];
    const rows = ids.slice(0, 3).map((id) => d.games.find((g) => g.id === id));
    return list(rows.map((g) => li(`${esc(g.dog)} <span class="muted">${g.dog === g.home ? "vs" : "@"} ${esc(g.fav)}</span>`,
      ml(g.dog_ml))));
  }

  async function survivor() {
    const d = await FT.getJSON("survivor.json");
    const w = d.weeks.find((x) => x.games.some((g) => !g.final));
    if (!w) return '<p class="peek-empty">The season is over.</p>';
    const sides = w.games.filter((g) => !g.final).flatMap((g) => [
      { team: g.home, opp: g.away, at: "vs", p: g.p_home }, { team: g.away, opp: g.home, at: "@", p: 1 - g.p_home }]);
    return list(sides.sort((a, b) => b.p - a.p).slice(0, 3).map((s) =>
      li(`${esc(s.team)} <span class="muted">${s.at} ${esc(s.opp)}</span>`, `${Math.round(s.p * 100)}% to win`)));
  }

  async function marketRows() {
    const d = await FT.getJSON("trade.json");
    const w = d.weeks.find((x) => x.week === d.current);
    return FT.rows({ cols: d.cols, rows: [...w.rows, ...(d.extra || [])] });
  }

  // the Waiver Wire page's own default: rostered in under half of leagues, or outside the experts' top 120
  async function waivers() {
    const all = await marketRows();
    const known = all.some((r) => r.own != null);
    const free = all.filter((r) => (known ? (r.own ?? 0) < 50 : r.ecr == null || r.ecr > 120))
      .sort((a, b) => b.value - a.value).slice(0, 3);
    return list(free.map((r) => li(`${posTag(r.pos)}${esc(r.name)}`, fmt(r.value))));
  }

  // buy-low targets: who we value furthest above the experts' price
  async function calc() {
    const top = (await marketRows()).filter((r) => r.edge != null && r.value >= 15).sort((a, b) => b.edge - a.edge).slice(0, 3);
    return list(top.map((r) => li(`${posTag(r.pos)}${esc(r.name)}`, `${signed(r.edge)} vs experts`)));
  }

  async function sitstart() {
    const top = (await marketRows()).filter((r) => r.proj != null).sort((a, b) => b.proj - a.proj).slice(0, 3);
    return list(top.map((r) => li(`${posTag(r.pos)}${esc(r.name)}`, `${fmt(r.proj)} proj`)));
  }

  // this week's game, from what's saved in the browser
  async function confidence() {
    const d = await FT.getJSON("confidence.json");
    let e = null;
    try { e = (JSON.parse(localStorage.getItem("ft-confidence")) || { weeks: {} }).weeks[`${d.season}-${d.week}`]; } catch (_) { /* none */ }
    const picks = e ? e.rounds.filter((r) => r.pick != null).length : 0;
    const status = !e ? "Not started" : picks < 13 ? `${picks} of 13 picks made` : e.captain ? "Team set" : "Pick a captain";
    return list([li(`Week ${d.week} draft`, esc(status)), li("Players in the pool", d.rows.length)]);
  }

  const PEEK = { vegas, weather, trade, upsets, survivor, waivers, calc, sitstart, confidence };

  // a category with more than three tools spans the row and lays its tools out in a grid
  $("#tools").innerHTML = CATS.map((c) => {
    const tools = PAGES.filter((p) => p.cat === c.key);
    const cols = tools.length % 4 === 0 ? 4 : 3; // full rows: 4 across for 4 or 8 tools, else 3
    return `<div class="catcard ${c.key} ${tools.length > 3 ? "wide" : ""}" style="--cols:${cols}">
      <div class="catcard-h"><b>${esc(c.label.toUpperCase())}</b><p>${esc(c.blurb)}</p></div>
      <div class="cat-tools">${tools.map((p) => `<a class="tool" href="${page(p.key)}">
        <h3>${esc(p.label)}</h3><p>${esc(p.blurb)}</p>
        <div id="peek-${p.key}" class="muted">Loading…</div></a>`).join("")}</div></div>`;
  }).join("");

  for (const p of PAGES) {
    // a tool without a preview just shows its description, and never stops the rest of the page
    if (!PEEK[p.key]) { $(`#peek-${p.key}`).remove(); continue; }
    PEEK[p.key]().then((html) => { $(`#peek-${p.key}`).outerHTML = html; })
      .catch(() => { $(`#peek-${p.key}`).textContent = "Not available right now."; });
  }

  glance().catch((err) => { console.error(err); $("#asof").textContent = "Couldn't load this week's data."; });
})();

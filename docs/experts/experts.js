/* Us vs the experts: experts.json graded weekly and rest-of-season. */
(() => {
  "use strict";
  const { esc, fmt, signed, posTag } = FT;
  const $ = (s) => document.querySelector(s);
  const POS = ["QB", "RB", "WR", "TE"];
  const pct = (r, n) => (n ? (r / n) * 100 : null);
  const sum = (xs, k) => xs.reduce((s, x) => s + (x[k] || 0), 0);
  const cls = (p) => (p == null ? "flat" : p >= 52 ? "up" : p <= 48 ? "down" : "flat");
  const pctTxt = (p) => (p == null ? "—" : `${fmt(p, 0)}%`);

  function tiles(d) {
    const w = d.weekly, r = d.ros;
    const wp = pct(sum(w, "right"), sum(w, "pairs")), rp = pct(sum(r, "right"), sum(r, "pairs"));
    const last = w.filter((x) => x.week === d.played), lp = pct(sum(last, "right"), sum(last, "pairs"));
    const past = d.past || [], pp = pct(sum(past, "right"), sum(past, "pairs"));
    const seasons = [...new Set(past.map((x) => x.season))];
    const seasonsWon = seasons.filter((s) => { const xs = past.filter((x) => x.season === s); return sum(xs, "right") > sum(xs, "pairs") / 2; }).length;
    const weeksWon = [...new Set(w.map((x) => x.week))].filter((wk) => {
      const xs = w.filter((x) => x.week === wk); return sum(xs, "right") > sum(xs, "pairs") / 2;
    }).length;
    $("#tiles").innerHTML = `
      <div><dt>START/SIT CALLS RIGHT</dt><dd class="chg ${cls(wp)}">${pctTxt(wp)}</dd><span class="muted">of ${sum(w, "pairs").toLocaleString()} disagreements, weeks 1–${d.played}</span></div>
      <div><dt>WEEKS WE WON</dt><dd>${weeksWon} of ${new Set(w.map((x) => x.week)).size}</dd><span class="muted">more right than wrong</span></div>
      <div><dt>PAST SEASONS (2022–25)</dt><dd class="chg ${cls(pp)}">${pctTxt(pp)}</dd><span class="muted">of ${sum(d.past, "pairs").toLocaleString()} disagreements, ${seasonsWon} of ${seasons.length} seasons won</span></div>
      <div><dt>REST-OF-SEASON VALUES</dt><dd class="chg ${cls(rp)}">${pctTxt(rp)}</dd><span class="muted">of ${sum(r, "pairs").toLocaleString()} disagreements</span></div>`;
  }

  function weeklyChart(d) {
    const weeks = [...new Set(d.weekly.map((x) => x.week))].sort((a, b) => a - b);
    const pts = weeks.map((wk) => { const xs = d.weekly.filter((x) => x.week === wk); return { wk, p: pct(sum(xs, "right"), sum(xs, "pairs")) }; });
    const W = 820, H = 200, x0 = 40, x1 = W - 10, top = 10, bot = H - 28, lo = 30, hi = 70;
    const bw = (x1 - x0) / Math.max(pts.length, 1);
    const Y = (p) => bot - ((Math.max(lo, Math.min(hi, p)) - lo) / (hi - lo)) * (bot - top);
    $("#weekly-lede").textContent = "Share of disagreements we got right each week. Above the line, we beat the experts.";
    $("#weekly-chart").innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="ex-chart" role="img" aria-label="Share right by week">
      ${[30, 40, 50, 60, 70].map((g) => `<line x1="${x0}" x2="${x1}" y1="${Y(g)}" y2="${Y(g)}" class="${g === 50 ? "mid" : "grid"}"/><text x="${x0 - 6}" y="${Y(g) + 4}" text-anchor="end">${g}%</text>`).join("")}
      ${pts.map((p, i) => { const y = Y(p.p), b = Y(50); return `<rect x="${x0 + i * bw + bw * 0.2}" width="${bw * 0.6}" y="${Math.min(y, b)}" height="${Math.abs(b - y)}" class="${p.p >= 50 ? "win" : "loss"}"><title>Week ${p.wk}: ${fmt(p.p, 1)}%</title></rect>
        <text x="${x0 + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">W${p.wk}</text>`; }).join("")}
    </svg>`;
    const rows = POS.map((pos) => {
      const xs = d.weekly.filter((x) => x.pos === pos);
      const p = pct(sum(xs, "right"), sum(xs, "pairs"));
      const ours = sum(xs, "ours_top") / (xs.length || 1), theirs = sum(xs, "theirs_top") / (xs.length || 1);
      return `<tr><td>${posTag(pos)}</td><td class="num">${sum(xs, "pairs").toLocaleString()}</td>
        <td class="num"><span class="chg ${cls(p)}">${pctTxt(p)}</span></td>
        <td class="num">${fmt(ours)}</td><td class="num">${fmt(theirs)}</td><td class="num"><span class="chg ${ours - theirs > 0.05 ? "up" : ours - theirs < -0.05 ? "down" : "flat"}">${signed(ours - theirs, 2)}</span></td></tr>`;
    }).join("");
    $("#weekly-pos").innerHTML = `<thead><tr><th>POS</th><th class="num">DISAGREEMENTS</th><th class="num">WE WERE RIGHT</th>
      <th class="num">OUR TOP-K PTS</th><th class="num">THEIR TOP-K PTS</th><th class="num">DIFF</th></tr></thead><tbody>${rows}</tbody>`;
  }

  function pastTable(d) {
    const seasons = [...new Set((d.past || []).map((x) => x.season))].sort();
    if (!seasons.length) { $("#past-box").hidden = true; return; }
    const row = (label, xs) => { const p = pct(sum(xs, "right"), sum(xs, "pairs"));
      return `<tr><td>${label}</td><td class="num">${sum(xs, "pairs").toLocaleString()}</td><td class="num"><span class="chg ${cls(p)}">${pctTxt(p)}</span></td>
        ${POS.map((pos) => { const q = xs.filter((x) => x.pos === pos), pq = pct(sum(q, "right"), sum(q, "pairs")); return `<td class="num ss-hide"><span class="chg ${cls(pq)}">${pctTxt(pq)}</span></td>`; }).join("")}</tr>`; };
    $("#past").innerHTML = `<thead><tr><th>SEASON</th><th class="num">DISAGREEMENTS</th><th class="num">WE WERE RIGHT</th>${POS.map((p) => `<th class="num ss-hide">${p}</th>`).join("")}</tr></thead>
      <tbody>${seasons.map((s) => row(s, d.past.filter((x) => x.season === s))).join("")}
      ${row(`${d.season} so far`, d.weekly)}</tbody>`;
  }

  function rosTable(d) {
    const rows = POS.map((pos) => {
      const xs = d.ros.filter((x) => x.pos === pos);
      const p = pct(sum(xs, "right"), sum(xs, "pairs"));
      return `<tr><td>${posTag(pos)}</td><td class="num">${sum(xs, "pairs").toLocaleString()}</td><td class="num"><span class="chg ${cls(p)}">${pctTxt(p)}</span></td></tr>`;
    }).join("");
    $("#ros-pos").innerHTML = `<thead><tr><th>POS</th><th class="num">DISAGREEMENTS</th><th class="num">WE WERE RIGHT</th></tr></thead><tbody>${rows}</tbody>`;
  }

  function calls(d) {
    const live = d.upcoming && d.upcoming.length;
    const list = live ? d.upcoming : d.last_calls;
    if (!list.length) { $("#calls-box").hidden = true; return; }
    $("#calls-h").textContent = live ? `Where we break from the experts in week ${d.current}` : `Biggest disagreements of week ${d.last_week}`;
    $("#calls-lede").textContent = live ? "Ranks are within position. Check back after the games for the result."
      : "Ranks are within position among the graded players. Whoever's rank was closer to where he actually finished was right.";
    const rows = list.map((c) => {
      let res = "";
      if (c.actual != null) {
        const us = Math.abs(c.ours - c.actual_rank), them = Math.abs(c.experts - c.actual_rank);
        res = us < them ? '<span class="ss-pill start">US</span>' : them < us ? '<span class="ss-pill sit">EXPERTS</span>' : '<span class="muted">tie</span>';
      }
      return `<tr><td>${posTag(c.pos)} <a href="${FT.listingURL(c.id)}" style="color:inherit"><b>${esc(c.name)}</b></a> <span class="muted">${esc(c.team)} vs ${esc(c.opp)}</span></td>
        <td class="num"><b>#${c.ours}</b></td><td class="num">#${c.experts}</td>
        <td class="num muted">${c.best != null ? `#${c.best}–${c.worst}` : "—"}</td>
        <td class="num">${fmt(c.proj)}</td>
        ${live ? "" : `<td class="num">${fmt(c.actual)} <span class="muted">(#${c.actual_rank})</span></td><td>${res}</td>`}</tr>`;
    }).join("");
    $("#calls").innerHTML = `<thead><tr><th>PLAYER</th><th class="num">OUR RANK</th><th class="num">EXPERTS</th><th class="num" title="Highest and lowest single expert">WRITERS' RANGE</th>
      <th class="num">OUR PROJ</th>${live ? "" : '<th class="num">SCORED</th><th>RIGHT</th>'}</tr></thead><tbody>${rows}</tbody>`;
  }

  async function init() {
    const d = await FT.getJSON("experts.json");
    $("#asof").textContent = `Fantasy · ${d.season} · graded through week ${d.played}`;
    $("#generated").textContent = `${FT.updated(d.generated)}.`;
    tiles(d); weeklyChart(d); pastTable(d); calls(d); rosTable(d);
  }
  init();
})();

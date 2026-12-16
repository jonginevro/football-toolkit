/* Waiver wire: players most leagues haven't rostered, ranked four ways from
 * trade.json (this week's market plus playable depth). */
(() => {
  "use strict";
  const { esc, fmt, signed } = FT;
  const $ = (s) => document.querySelector(s);
  const S = { V: null, tab: "ros", pos: "ALL", own: 50, known: false };
  const TABS = {
    ros: { key: (r) => r.value, lede: "Ranked by our rest-of-season value." },
    week: { key: (r) => r.proj ?? 0, lede: "Ranked by our projection for his next game." },
    fill: { key: (r) => r.boost ?? 0, lede: "Picking up work from an injured teammate, ranked by the rest-of-season points that adds.",
            keep: (r) => (r.boost ?? 0) >= 1 },
    stash: { key: (r) => (r.breakout ?? 0) * (r.upside ?? 0), lede: "Ranked by his chance to break out times the value he'd add if he does.",
             keep: (r) => (r.breakout ?? 0) > 0.05 },
  };

  /** on waivers in most leagues: ESPN roster % when we have it, else the experts' rank as a stand-in */
  const available = (r) => (S.known ? (r.own ?? 0) < S.own : r.ecr == null || r.ecr > 120);

  function why(r) {
    const out = [];
    if ((r.boost ?? 0) >= 1) out.push(`+${fmt(r.boost)} pts from an injured teammate's work`);
    if ((r.breakout ?? 0) > 0.05) out.push(`${Math.round(r.breakout * 100)}% breakout chance`);
    if (r.edge != null && r.edge >= 3) out.push("we like him more than the experts");
    if (r.adds) out.push(`${Number(r.adds).toLocaleString()} Sleeper adds today`);
    if ((r.own_chg ?? 0) >= 3) out.push(`rostered +${fmt(r.own_chg, 0)}% this week`);
    if (r.matchup != null && r.matchup >= 1.1) out.push(`good matchup vs ${esc(r.opp)}`);
    return out.slice(0, 3).join(" · ");
  }

  function render() {
    document.querySelectorAll("#tab-seg button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
    document.querySelectorAll("#pos-seg button").forEach((b) => b.classList.toggle("on", b.dataset.pos === S.pos));
    const t = TABS[S.tab];
    let list = S.V.rows.filter((r) => available(r) && (S.pos === "ALL" || r.pos === S.pos) && (!t.keep || t.keep(r)));
    list = list.sort((a, b) => t.key(b) - t.key(a)).slice(0, 40);
    $("#tab-lede").textContent = t.lede;
    $("#wv").innerHTML = `<thead><tr><th>#</th><th>PLAYER</th><th class="num">VALUE</th><th class="num ss-hide">EDGE</th>
      <th class="num">NEXT GAME</th><th class="num">ROSTERED</th><th class="ss-hide">WHY</th></tr></thead><tbody>${
      list.map((r, i) => `<tr><td class="muted">${i + 1}</td><td>${FTV.who(r, S.V.heads, 32)}</td>
        <td class="num"><b>${fmt(r.value)}</b></td>
        <td class="num ss-hide">${r.edge == null ? '<span class="muted">—</span>' : `<span class="chg ${Math.abs(r.edge) < 2 ? "flat" : r.edge > 0 ? "up" : "down"}">${signed(r.edge)}</span>`}</td>
        <td class="num">${r.proj == null ? "—" : `${fmt(r.proj)} <span class="muted">${r.opp ? `vs ${esc(r.opp)}` : ""}</span>`}</td>
        <td class="num">${r.own == null ? '<span class="muted">—</span>' : `${fmt(r.own, 0)}%${r.own_chg ? ` <span class="chg ${r.own_chg > 0 ? "up" : "down"}">${signed(r.own_chg, 0)}</span>` : ""}`}</td>
        <td class="ss-hide"><span class="muted" style="font-size:12.5px">${why(r)}</span></td></tr>`).join("")
      || '<tr><td colspan="7" class="muted">Nobody fits.</td></tr>'}</tbody>`;
    $("#own-note").textContent = S.known ? "" :
      "Roster % isn't available right now, so players the experts rank outside the top 120 stand in for what's on waivers.";
  }

  async function init() {
    S.V = await FTV.load();
    const d = S.V.data;
    S.known = S.V.rows.some((r) => r.own != null);
    $("#asof").textContent = `Fantasy · ${d.season} · week ${d.current}`;
    $("#generated").textContent = `${FT.updated(d.generated)}.`;
    $("#tab-seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { S.tab = b.dataset.tab; render(); } });
    $("#pos-seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { S.pos = b.dataset.pos; render(); } });
    $("#own-sel").addEventListener("change", (e) => { S.own = +e.target.value; render(); });
    render();
  }
  init();
})();

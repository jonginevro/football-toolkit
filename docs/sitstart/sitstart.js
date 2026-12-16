/* Sit or start: the players you're choosing between, ranked by next-game
 * projection, with matchup, chance he plays, range and head-to-head odds.
 * State lives in the URL hash (#p=id,id). */
(() => {
  "use strict";
  const { esc, fmt } = FT;
  const $ = (s) => document.querySelector(s);
  const Z90 = 1.2816;
  const S = { ids: [], n: 1, V: null };

  // standard normal CDF (Abramowitz-Stegun)
  const phi = (x) => {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
  };
  /** chance A outscores B, both normal, a sit counted as 0 */
  function beats(a, b) {
    const pa = a.avail ?? 1, pb = b.avail ?? 1;
    const ma = a.mean, mb = b.mean, sa = a.sd ?? 6, sb = b.sd ?? 6;
    const both = phi((ma - mb) / Math.sqrt(sa * sa + sb * sb));
    const aOnly = phi(ma / sa);
    return pa * pb * both + pa * (1 - pb) * aOnly;  // he can't outscore anyone from the bench
  }

  function render() {
    FTV.writeHash({ p: S.ids.join(","), n: S.n > 1 ? S.n : "" });
    const cur = S.V.data.current;
    const list = S.ids.map((id) => S.V.byId.get(id)).filter(Boolean).map((r) => ({
      ...r, mean: r.avail ? (r.proj ?? 0) / r.avail : 0,
    })).sort((a, b) => (b.proj ?? 0) - (a.proj ?? 0));
    if (!list.length) { $("#ss-out").innerHTML = '<p class="muted">Add two or more players to compare.</p>'; return; }
    const hi = Math.max(...list.map((r) => r.mean + Z90 * (r.sd ?? 6)), 10);
    const at = (v) => `${Math.max(0, Math.min(100, (v / hi) * 100))}%`;
    const rows = list.map((r, i) => {
      const start = i < S.n;
      const lo = Math.max(0, r.mean - Z90 * (r.sd ?? 6)), up = r.mean + Z90 * (r.sd ?? 6);
      const next = list[i + 1];
      const when = r.next_week == null ? "No game left" : r.next_week === cur ? `vs ${esc(r.opp)}` : `wk ${r.next_week} vs ${esc(r.opp)}`;
      const m = r.matchup == null ? "—" : `${r.matchup >= 1 ? "+" : ""}${Math.round((r.matchup - 1) * 100)}%`;
      return `<tr class="${start ? "start" : ""}">
        <td><span class="ss-pill ${start ? "start" : "sit"}">${start ? "START" : "SIT"}</span></td>
        <td>${FTV.who(r, S.V.heads, 32)}</td>
        <td class="num"><b>${fmt(r.proj ?? 0)}</b></td>
        <td>${when}</td>
        <td class="num ss-hide"><span class="chg ${r.matchup > 1.03 ? "up" : r.matchup < 0.97 ? "down" : "flat"}">${m}</span></td>
        <td class="num">${r.avail == null ? "—" : `${Math.round(r.avail * 100)}%`}</td>
        <td class="ss-hide"><div class="range-bar" title="${fmt(lo)}–${fmt(up)} if he plays"><i style="left:${at(lo)};width:calc(${at(up)} - ${at(lo)})"></i><b style="left:${at(r.mean)}"></b></div>
          <span class="muted" style="font-size:12px">${fmt(lo, 0)}–${fmt(up, 0)}</span></td>
        <td class="num">${next ? `${Math.round(beats(r, next) * 100)}%` : "—"}</td>
        <td class="num ss-hide">${fmt(r.value)}</td>
        <td><button class="x" data-id="${esc(r.id)}" aria-label="Remove ${esc(r.name)}">×</button></td></tr>`;
    }).join("");
    const second = list[1];
    const starters = list.slice(0, S.n).map((r) => `<b>${esc(r.name)}</b>`);
    const names = starters.length > 1 ? `${starters.slice(0, -1).join(", ")} and ${starters.at(-1)}` : starters[0];
    const call = second ? `Start ${names}. ${
      S.n >= list.length ? "" : (() => {
        const a = list[S.n - 1], b = list[S.n], p = beats(a, b);
        return Math.abs(p - 0.5) < 0.08 ? `The last spot is close between ${esc(a.name)} and ${esc(b.name)}: a coin flip, so go with the better matchup.`
          : `${esc(a.name)} outscores ${esc(b.name)} ${Math.round(p * 100)}% of the time.`;
      })()}` : "Add another player to compare.";
    const warn = list.filter((r) => r.avail != null && r.avail < 0.9).map((r) => `${esc(r.name)} (${esc(r.injury)})`);
    $("#ss-out").innerHTML = `<p style="font-size:16px;margin:6px 0 4px">${call}</p>
      ${warn.length ? `<p class="muted">Check the news before kickoff: ${warn.join(", ")}.</p>` : ""}
      <div class="table-wrap"><table class="ss-table"><thead><tr><th></th><th>PLAYER</th><th class="num">PROJ</th><th>GAME</th>
        <th class="num ss-hide">MATCHUP</th><th class="num">PLAYS</th><th class="ss-hide">RANGE</th><th class="num">BEATS NEXT</th>
        <th class="num ss-hide">VALUE</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  async function init() {
    S.V = await FTV.load();
    const d = S.V.data;
    $("#asof").textContent = `Fantasy · ${d.season} · week ${d.current}`;
    $("#generated").textContent = `${FT.updated(d.generated)}.`;
    const rows = [...S.V.rows].sort((a, b) => (b.proj ?? 0) - (a.proj ?? 0));
    FTV.picker($("#ss-pick"), rows, (r) => { if (!S.ids.includes(r.id)) S.ids.push(r.id); render(); }, "Add a player");
    const h = FTV.readHash();
    S.ids = (h.p || "").split(",").filter((id) => S.V.byId.has(id));
    S.n = +(h.n || 1);
    $("#ss-n").value = S.n;
    $("#ss-n").addEventListener("change", (e) => { S.n = +e.target.value; render(); });
    $("#ss-clear").addEventListener("click", () => { S.ids = []; render(); });
    $("#ss-out").addEventListener("click", (e) => {
      const x = e.target.closest("button.x");
      if (x) { S.ids = S.ids.filter((i) => i !== x.dataset.id); render(); }
    });
    render();
  }
  init();
})();

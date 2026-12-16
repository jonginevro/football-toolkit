/* Trade calculator: two sides of a deal, totalled with our values (and the
 * experts' prices), with roster-spot discounting and players to balance it.
 * State lives in the URL hash (#give=id,id&get=id) so a deal can be shared. */
(() => {
  "use strict";
  const { esc, fmt, signed } = FT;
  const $ = (s) => document.querySelector(s);
  const DEPTH = 0.85;           // each extra player on a side counts this much more lightly
  const FAIR_PTS = 3, FAIR_PCT = 0.07;
  const S = { give: [], get: [], V: null };

  /** Side total: best player in full, then ×0.85, ×0.72, … */
  const total = (ids, key) => ids.map((id) => S.V.byId.get(id)?.[key] ?? 0)
    .sort((a, b) => b - a).reduce((s, v, i) => s + v * DEPTH ** i, 0);
  const fair = (a, b) => Math.abs(a - b) <= Math.max(FAIR_PTS, FAIR_PCT * Math.max(a, b));

  function sideList(key) {
    const ids = S[key];
    const head = ids.length ? `<li class="hd"><span>PLAYER</span><span class="num">OURS</span><span class="num">EXPERTS</span><span></span></li>` : "";
    $(`#${key}-list`).innerHTML = head + ids.map((id) => {
      const r = S.V.byId.get(id);
      return `<li>${FTV.who(r, S.V.heads)}<span class="num">${fmt(r.value)}</span>
        <span class="num muted">${r.market == null ? "—" : fmt(r.market)}</span>
        <button class="x" data-side="${key}" data-id="${esc(id)}" aria-label="Remove ${esc(r.name)}">×</button></li>`;
    }).join("");
    $(`#${key}-tot`).textContent = fmt(total(ids, "value"));
  }

  function verdict() {
    const box = $("#verdict");
    if (!S.give.length || !S.get.length) { box.hidden = true; return; }
    box.hidden = false;
    const give = total(S.give, "value"), get = total(S.get, "value");
    const eGive = total(S.give, "market"), eGet = total(S.get, "market");
    const diff = get - give, eDiff = eGet - eGive;
    const ours = fair(give, get) ? "fair" : diff > 0 ? "win" : "lose";
    const theirs = fair(eGive, eGet) ? "fair" : eDiff > 0 ? "win" : "lose";
    const head = { fair: "It's a fair deal", win: "You win this trade", lose: "You lose this trade" }[ours];
    const expertLine = {
      fair: "The experts' prices call it even",
      win: "The experts' prices also have you ahead",
      lose: "The experts' prices have the other side ahead",
    }[theirs];
    let pitch = "";
    if (ours === "win" && theirs !== "win") pitch = "We like your side and the experts don't: the other manager is likely to accept. Good deal to send.";
    else if (ours === "win") pitch = "You're ahead either way. The other manager may want a little more.";
    else if (ours === "fair" && theirs === "lose") pitch = "Even by our numbers, and the experts think you're overpaying, so it's an easy sell for you to them, less so the other way.";
    else if (ours === "lose" && theirs !== "lose") pitch = "The experts' prices hide the gap. If you're the one being offered this, ask for more.";
    else if (ours === "lose") pitch = "Add value to your side of the ask, or walk away.";
    const share = get + give ? (get / (get + give)) * 100 : 50;
    $("#verdict-main").innerHTML = `<p class="big">${head}</p>
      <p class="muted">${ours === "fair" ? `Within ${fmt(Math.abs(diff))} points.` : `By ${fmt(Math.abs(diff))} points (${fmt(Math.abs(diff) / Math.max(give, get, 1) * 100, 0)}%).`}
        ${expertLine} (${signed(eDiff)}).</p>
      <div class="bar2" aria-hidden="true"><i class="r" style="width:${100 - share}%"></i><i class="g" style="width:${share}%"></i></div>
      <dl>
        <dt>You give</dt><dd>${fmt(give)} ours · ${fmt(eGive)} experts</dd>
        <dt>You get</dt><dd>${fmt(get)} ours · ${fmt(eGet)} experts</dd>
        <dt>Points a week</dt><dd>${signed(diff / S.V.data.settings.scale)} for you, rest of season</dd>
      </dl>
      ${pitch ? `<p style="margin-top:12px">${esc(pitch)}</p>` : ""}`;

    // players who'd close the gap, added to the short side
    const short = ours === "fair" ? null : diff > 0 ? "give" : "get";
    if (!short) { $("#verdict-fill").innerHTML = `<h3>Balanced</h3><p class="muted">Nothing to add.</p>`; return; }
    const used = new Set([...S.give, ...S.get]);
    const need = (cand) => Math.abs(total([...S[short], cand.id], "value") - (short === "give" ? get : give));
    const opts = S.V.rows.filter((r) => !used.has(r.id) && r.value > 0)
      .map((r) => ({ r, gap: need(r) })).sort((a, b) => a.gap - b.gap).slice(0, 5);
    $("#verdict-fill").innerHTML = `<h3>To even it out</h3>
      <p class="muted">Players who'd balance it if added to <b>${short === "give" ? "your" : "their"}</b> side.</p>
      <ul class="fill-list">${opts.map(({ r }) => `<li><span>${FT.posTag(r.pos)} ${esc(r.name)} <span class="muted">${esc(r.team)}</span></span>
        <span><span class="num">${fmt(r.value)}</span><button type="button" data-add="${short}" data-id="${esc(r.id)}">Add</button></span></li>`).join("")}</ul>`;
  }

  function render() {
    sideList("give"); sideList("get"); verdict();
    FTV.writeHash({ give: S.give.join(","), get: S.get.join(",") });
  }

  function add(side, id) {
    if (S.give.includes(id) || S.get.includes(id)) return;
    S[side].push(id); render();
  }

  async function init() {
    S.V = await FTV.load();
    const d = S.V.data;
    $("#asof").textContent = `Fantasy · ${d.season} · week ${d.current} values`;
    $("#generated").textContent = `${FT.updated(d.generated)}.`;
    const rows = [...S.V.rows].sort((a, b) => b.value - a.value);
    FTV.picker($("#give-pick"), rows, (r) => add("give", r.id), "Add a player you'd give");
    FTV.picker($("#get-pick"), rows, (r) => add("get", r.id), "Add a player you'd get");
    const h = FTV.readHash();
    for (const side of ["give", "get"])
      S[side] = (h[side] || "").split(",").filter((id) => S.V.byId.has(id));
    document.body.addEventListener("click", (e) => {
      const x = e.target.closest("button.x");
      if (x) { S[x.dataset.side] = S[x.dataset.side].filter((i) => i !== x.dataset.id); render(); return; }
      const a = e.target.closest("button[data-add]");
      if (a) add(a.dataset.add, a.dataset.id);
    });
    render();
  }
  init();
})();

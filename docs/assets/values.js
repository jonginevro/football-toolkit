/* Shared by the trade calculator and sit/start: this week's values from
 * trade.json, and a type-ahead player picker. Exposes window.FTV. */
window.FTV = (() => {
  "use strict";
  const { esc, fmt, avatar, posTag } = FT;

  /** {data, rows, byId, heads} for the current week */
  async function load() {
    const data = await FT.getJSON("trade.json");
    const cur = data.weeks.find((w) => w.week === data.current);
    // the market plus this week's playable depth (projected but below the market floor)
    const rows = FT.rows({ cols: data.cols, rows: [...cur.rows, ...(data.extra || [])] });
    return { data, rows, byId: new Map(rows.map((r) => [r.id, r])), heads: data.headshots || {} };
  }

  /** Type-ahead search over `rows` inside `box`; calls onPick(row). */
  function picker(box, rows, onPick, placeholder = "Add a player") {
    box.classList.add("picker");
    box.innerHTML = `<input type="search" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off" />
      <ul class="picker-list" hidden></ul>`;
    const input = box.querySelector("input"), list = box.querySelector("ul");
    let hits = [], at = 0;
    const paint = () => {
      list.innerHTML = hits.map((r, i) => `<li data-i="${i}" class="${i === at ? "on" : ""}">${posTag(r.pos)}
        <span class="nm">${esc(r.name)}</span><span class="muted">${esc(r.team)}</span><span class="v">${fmt(r.value)}</span></li>`).join("");
      list.hidden = !hits.length;
    };
    const pick = (r) => { if (!r) return; input.value = ""; hits = []; paint(); onPick(r); input.focus(); };
    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase();
      hits = q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.team.toLowerCase() === q).slice(0, 8) : [];
      at = 0; paint();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { at = Math.min(at + 1, hits.length - 1); paint(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { at = Math.max(at - 1, 0); paint(); e.preventDefault(); }
      else if (e.key === "Enter") { pick(hits[at]); e.preventDefault(); }
      else if (e.key === "Escape") { hits = []; paint(); }
    });
    list.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (li) { e.preventDefault(); pick(hits[+li.dataset.i]); } });
    input.addEventListener("blur", () => setTimeout(() => { hits = []; paint(); }, 100));
  }

  /** One player line: headshot, name, position/team, injury tag. */
  const who = (r, heads, size = 36) => `<span class="who">${avatar(heads[r.id], r.name, size)}<span>
    <span class="nm"><a href="${FT.listingURL(r.id)}" style="color:inherit">${esc(r.name)}</a>${FT.injTag(r.injury)}</span>
    <span class="sub">${FT.logo(r.team, 14)}${esc(r.pos)} · ${esc(r.team)}</span></span></span>`;

  /** Ids in the URL hash: #give=a,b&get=c */
  const readHash = () => Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  const writeHash = (o) => history.replaceState(null, "", "#" + new URLSearchParams(
    Object.entries(o).filter(([, v]) => v)).toString());

  return { load, picker, who, readHash, writeHash };
})();

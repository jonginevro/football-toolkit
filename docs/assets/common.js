/* Shared shell for every page: brand + nav, dark/light theme, data
 * loading, small formatters.
 * Load it right after <header id="topbar" data-page="..."> so the nav renders
 * before the page paints. Exposes window.FT. */
window.FT = (() => {
  // One place to rename the site.
  const BRAND = "Football Toolkit";
  const SOURCE_URL = "https://github.com/jonginevro/football-toolkit";

  const script = document.currentScript;
  const ROOT = new URL("../", script.src); // docs/

  // Tools, grouped into the three categories the header and home page use.
  const CATS = [
    { key: "fantasy", label: "Fantasy", blurb: "Player values and who's about to break out, for redraft leagues." },
    { key: "pools", label: "Pools", blurb: "Survivor and pick'em help: who to take, and who could pull an upset." },
    { key: "research", label: "Research", blurb: "What the betting lines and the forecast say about each game." },
    { key: "games", label: "Games", blurb: "Play the week: draft a team from scratch and watch it score in real games." },
  ];
  const PAGES = [
    { key: "trade", cat: "fantasy", href: "trade/", label: "Trade Market",
      blurb: "Every player priced like a stock: redraft trade values with charts, highs, lows and weekly change." },
    { key: "calc", cat: "fantasy", href: "calc/", label: "Trade Calculator",
      blurb: "Put both sides of a deal on the scale with our values, see what the experts would say, and what evens it out." },
    { key: "sitstart", cat: "fantasy", href: "sitstart/", label: "Sit or Start",
      blurb: "Who to start this week: our projections with matchup, injury odds and each player's range, head to head." },
    { key: "waivers", cat: "fantasy", href: "waivers/", label: "Waiver Wire", also: ["breakouts"],
      blurb: "Who to pick up: the best players left on waivers, this week's streamers, injury fill-ins and breakouts before they happen." },
    { key: "survivor", cat: "pools", href: "survivor/", label: "Survivor Helper",
      blurb: "Mark the teams you've used and get this week's survivor pick, planned so you don't burn a team you'll need later." },
    { key: "upsets", cat: "pools", href: "upsets/", label: "Upset Watch",
      blurb: "Three long shots a week with the most pointing their way: rest, travel, weather and injuries. Most will lose, but they're worth a look." },
    { key: "vegas", cat: "research", href: "vegas/", label: "Vegas Rankings",
      blurb: "This week's lines turned into implied team totals, and every player's PPR scaled by how much Vegas likes his offense." },
    { key: "weather", cat: "research", href: "weather/", label: "Weather Report",
      blurb: "Game-time forecasts for every outdoor game and what wind, rain, snow or cold usually does to fantasy scoring." },
    { key: "confidence", cat: "games", href: "confidence/", label: "Confidence",
      blurb: "Draft a new team every week, 13 rounds of five players with the ratings hidden until you pick, then ride it through Sunday." },
  ];

  // ---- themes: dark or light, with a team's colors as the accents ---------
  // [code, nickname, color, color2, color3, ESPN logo id] from nflverse's
  // teams_colors_logos table, grouped by division. Used for logos.
  const DIVISIONS = [
    ["AFC East", [["BUF", "Bills", "#00338D", "#C60C30", "#0C2E82", "buf"], ["MIA", "Dolphins", "#008E97", "#F58220", "#005778", "mia"], ["NE", "Patriots", "#002244", "#C60C30", "#B0B7BC", "ne"], ["NYJ", "Jets", "#003F2D", "#000000", null, "nyj"]]],
    ["AFC North", [["BAL", "Ravens", "#241773", "#9E7C0C", "#9E7C0C", "bal"], ["CIN", "Bengals", "#FB4F14", "#000000", "#000000", "cin"], ["CLE", "Browns", "#FF3C00", "#311D00", "#A5ACAF", "cle"], ["PIT", "Steelers", "#000000", "#FFB612", "#C60C30", "pit"]]],
    ["AFC South", [["HOU", "Texans", "#03202F", "#A71930", "#00071C", "hou"], ["IND", "Colts", "#002C5F", "#A5ACAF", "#013369", "ind"], ["JAX", "Jaguars", "#006778", "#000000", "#9F792C", "jax"], ["TEN", "Titans", "#4495D2", "#D50A0A", null, "ten"]]],
    ["AFC West", [["DEN", "Broncos", "#002244", "#FB4F14", "#00234C", "den"], ["KC", "Chiefs", "#E31837", "#FFB612", "#000000", "kc"], ["LV", "Raiders", "#000000", "#A5ACAF", "#A6AEB0", "lv"], ["LAC", "Chargers", "#007BC7", "#FFC20E", "#FFB612", "lac"]]],
    ["NFC East", [["DAL", "Cowboys", "#002244", "#B0B7BC", "#ACC0C6", "dal"], ["NYG", "Giants", "#0B2265", "#A71930", "#A5ACAF", "nyg"], ["PHI", "Eagles", "#004C54", "#A5ACAF", "#ACC0C6", "phi"], ["WAS", "Commanders", "#5A1414", "#FFB612", "#000000", "wsh"]]],
    ["NFC North", [["CHI", "Bears", "#0B162A", "#E64100", "#0B162A", "chi"], ["DET", "Lions", "#0076B6", "#B0B7BC", "#000000", "det"], ["GB", "Packers", "#203731", "#FFB612", "#1C2D25", "gb"], ["MIN", "Vikings", "#4F2683", "#FFC62F", "#E9BF9B", "min"]]],
    ["NFC South", [["ATL", "Falcons", "#A71930", "#000000", "#A5ACAF", "atl"], ["CAR", "Panthers", "#0085CA", "#000000", "#BFC0BF", "car"], ["NO", "Saints", "#D3BC8D", "#000000", "#9F8958", "no"], ["TB", "Buccaneers", "#A71930", "#322F2B", "#000000", "tb"]]],
    ["NFC West", [["ARI", "Cardinals", "#97233F", "#000000", "#FFB612", "ari"], ["LA", "Rams", "#003594", "#FFD100", "#001532", "lar"], ["SF", "49ers", "#AA0000", "#B3995D", "#000000", "sf"], ["SEA", "Seahawks", "#002244", "#69BE28", "#A5ACAF", "sea"]]],
  ];
  const TEAMS = Object.fromEntries(DIVISIONS.flatMap(([, ts]) =>
    ts.map(([code, name, c1, c2, c3, logo]) => [code, { code, name, c1, c2, c3, logo }])));
  const PREFS_KEY = "ft-theme";
  const logoURL = (t, mode, px = 80) =>
    `https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/${mode === "dark" ? "500-dark" : "500"}/${t.logo}.png&h=${px}&w=${px}`;

  // ---- theme: dark or light, saved as {mode} ------------------------------
  function loadMode() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw && raw.startsWith("{")) return JSON.parse(raw).mode || null;
      if (raw === "dark" || raw === "light") return raw; // older format
    } catch (_) { /* storage unavailable */ }
    return null;
  }
  const systemMode = () => (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  let theme = { mode: loadMode() || systemMode() };

  const ICON_MOON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
  const ICON_SUN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';

  function applyTheme(th) {
    const root = document.documentElement;
    const mode = th.mode === "light" ? "light" : "dark";
    root.dataset.mode = mode;
    root.style.colorScheme = mode;
    try { // read back by the snippet in each page's <head>, so the first paint is already themed
      localStorage.setItem("ft-theme-css", JSON.stringify({ mode }));
    } catch (_) { /* private mode */ }
    const btn = document.getElementById("mode-btn");
    if (btn) {
      btn.innerHTML = mode === "dark" ? ICON_SUN : ICON_MOON;
      btn.setAttribute("aria-label", `Switch to ${mode === "dark" ? "light" : "dark"} mode`);
      btn.title = btn.getAttribute("aria-label");
    }
    document.querySelectorAll("img.tlogo[data-team]").forEach((i) => { i.src = logoURL(TEAMS[i.dataset.team], mode, +i.dataset.px); });
  }
  function toggleMode() {
    theme = { mode: theme.mode === "dark" ? "light" : "dark" };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(theme)); } catch (_) { /* private mode */ }
    applyTheme(theme);
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (v, d = 1) => (v == null || Number.isNaN(v) ? "—" : Number(v).toFixed(d));
  const signed = (v, d = 1) => {
    if (v == null || Number.isNaN(v)) return "—";
    const t = Math.abs(v).toFixed(d);
    return +t === 0 ? (0).toFixed(d) : `${v > 0 ? "+" : "−"}${t}`;
  };

  // <main> stays hidden (html.loading) until the page's first batch of data
  // has arrived and been drawn, then fades in once instead of filling in piece by piece.
  let inFlight = 0, revealed = false;
  function reveal() {
    if (revealed) return;
    revealed = true;
    document.documentElement.classList.remove("loading");
  }
  document.documentElement.classList.add("loading");
  setTimeout(reveal, 1500); // never hold the page longer than this

  async function getJSON(path) {
    inFlight++;
    try {
      const res = await fetch(new URL(`data/${path}`, ROOT), { cache: "no-cache" });
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      return await res.json();
    } finally {
      // the caller renders right after this resolves; two frames later it's on screen
      if (--inFlight === 0) requestAnimationFrame(() => requestAnimationFrame(() => { if (!inFlight) reveal(); }));
    }
  }

  /** NFL headshots come full size (megabytes); ask the image CDN for a thumbnail. */
  const thumb = (url, px = 96) => (url && url.includes("static.www.nfl.com/image/upload/f_auto,q_auto/")
    ? url.replace("f_auto,q_auto/", `f_auto,q_auto,w_${px}/`) : url);

  /** {cols, rows} -> array of objects */
  const rows = (t) => t.rows.map((r) => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])));

  const posTag = (pos) => `<span class="pos ${esc(pos)}">${esc(pos)}</span>`;

  function injTag(status) {
    if (!status || status === "Limited") return "";
    const t = status === "Questionable" || status === "DNP" ? "Q" : status === "Doubtful" ? "D" : "O";
    const label = status === "DNP" ? "P" : t;
    const title = status === "DNP" ? "Missed practice" : status;
    return `<span class="inj ${t}" title="${esc(title)}">${label}</span>`;
  }

  function kickoff(iso, opts = {}) {
    const d = new Date(iso);
    return d.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", ...opts });
  }

  function updated(iso) {
    if (!iso) return "";
    return `Updated ${new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
  }

  const ICON_MENU = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  const href = (p) => new URL(p, ROOT).pathname;

  function header() {
    const el = document.getElementById("topbar");
    if (!el) return;
    const active = el.dataset.page;
    const page = PAGES.find((p) => p.key === active || (p.also || []).includes(active));
    if (page) document.documentElement.dataset.cat = page.cat;
    const on = (p) => p === page;
    const item = (p) => `<a href="${href(p.href)}" class="menu-item ${on(p) ? "active" : ""}"
        ${on(p) ? 'aria-current="page"' : ""}><b>${esc(p.label)}</b><span>${esc(p.blurb)}</span></a>`;
    const cat = (c) => `<div class="navcat ${page && page.cat === c.key ? "active" : ""}" data-cat="${c.key}">
        <button type="button" class="navbtn" aria-expanded="false" aria-controls="nav-${c.key}"><i class="dot" aria-hidden="true"></i>${esc(c.label)}<i class="chev" aria-hidden="true"></i></button>
        <div class="navpanel" id="nav-${c.key}"><div class="navpanel-h"><i class="dot" aria-hidden="true"></i>${esc(c.label.toUpperCase())}</div>
          ${PAGES.filter((p) => p.cat === c.key).map(item).join("")}</div></div>`;
    el.innerHTML = `
      <div class="tb-left">
        <a class="brand" href="${ROOT.pathname}" aria-label="${esc(BRAND)} home"><span class="mark" aria-hidden="true">FT</span><span class="bname">${esc(BRAND)}</span></a>
        <nav class="mainnav" id="mainnav" aria-label="Tools">
          ${CATS.map(cat).join("")}
        </nav>
      </div>
      <div class="tb-right">
        <button type="button" class="menu-btn icon-btn" id="mode-btn"></button>
        <button type="button" class="menu-btn navtoggle" id="navtoggle" aria-label="Menu" aria-expanded="false" aria-controls="mainnav">${ICON_MENU}</button>
      </div>`;

    el.querySelector("#mode-btn").addEventListener("click", toggleMode);

    const cats = [...el.querySelectorAll(".navcat")];
    const closeAll = (except) => cats.forEach((c) => { if (c !== except) { c.classList.remove("open"); c.querySelector(".navbtn").setAttribute("aria-expanded", "false"); } });
    cats.forEach((c) => c.querySelector(".navbtn").addEventListener("click", (e) => {
      e.stopPropagation();
      const open = !c.classList.contains("open");
      closeAll(c);
      c.classList.toggle("open", open);
      e.currentTarget.setAttribute("aria-expanded", open);
    }));
    const tog = el.querySelector("#navtoggle");
    tog.addEventListener("click", () => { const open = el.classList.toggle("open"); tog.setAttribute("aria-expanded", open); });
    document.addEventListener("click", (e) => { if (!e.target.closest(".navcat")) closeAll(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeAll(); el.classList.remove("open"); } });

    document.title = page ? `${page.label} · ${BRAND}` : BRAND;
  }

  /** A player's weekly values with holes filled: 0 before he first had a price and after his
   *  last one (he wasn't worth a roster spot), his last price through a gap in between
   *  (a week out hurt or off the roster shouldn't draw a crash to 0). */
  function fillHist(h) {
    const first = h.findIndex((v) => v != null);
    if (first < 0) return h.map(() => 0);
    let last = h.length - 1;
    while (h[last] == null) last--;
    let prev = 0;
    return h.map((v, i) => (i < first || i > last ? 0 : (prev = v ?? prev)));
  }

  /* ---- Waiver Wire: one tool across two pages (waivers/ and breakouts/) ---- */
  const PICKUP_TABS = [["ros", "Best available"], ["week", "This week"], ["fill", "Injury fill-ins"], ["breakouts", "Breakouts"]];
  /** The tool's tab strip; `on` is the active tab. Lists live on waivers/#tab, breakouts on its own page. */
  const pickupTabs = (on) => `<nav class="seg2 picktabs" aria-label="Waiver Wire">${PICKUP_TABS.map(([k, label]) =>
    `<a href="${href(k === "breakouts" ? "breakouts/" : `waivers/#${k}`)}" class="${k === on ? "on" : ""}"
      ${k === on ? 'aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
  /** Put the tab strip in `el`, scrolled so the active tab shows on a narrow screen. */
  function mountPickupTabs(el, on) {
    el.innerHTML = pickupTabs(on);
    const nav = el.firstElementChild, a = nav.querySelector(".on");
    if (a && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - 8;
  }
  /** League depth, shared by both pages: show players rostered in under this share of leagues (0 = everyone). */
  const OWN_KEY = "ft-own";
  const ownLimit = (fallback) => { try { const v = localStorage.getItem(OWN_KEY); return v == null ? fallback : +v; } catch (_) { return fallback; } };
  const setOwnLimit = (v) => { try { localStorage.setItem(OWN_KEY, String(v)); } catch (_) { /* private mode */ } };
  /** On waivers in most leagues at `limit`: ESPN roster % when known, else outside the experts' top 120. */
  const onWaivers = (r, limit, known) => !limit || (known ? (r.own ?? 0) < limit : r.ecr == null || r.ecr > 120);
  const OWN_OPTIONS = (sel) => [[25, "25%"], [40, "40%"], [50, "50%"], [65, "65%"], [0, "Any"]]
    .map(([v, l]) => `<option value="${v}" ${v === sel ? "selected" : ""}>${l}</option>`).join("");

  const listingURL = (id) => `${href("trade/")}?p=${encodeURIComponent(id)}`;

  /** Team logo from ESPN's CDN, sized on their side so it stays small. */
  const logo = (code, px = 36) => {
    const t = TEAMS[code];
    return t ? `<img class="tlogo" data-team="${code}" data-px="${px * 2}" src="${logoURL(t, theme.mode, px * 2)}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async">` : "";
  };

  /** Headshot thumbnail, or initials when there's no picture. */
  function avatar(url, name, px = 36) {
    const ini = esc(String(name || "").split(" ").map((w) => w[0]).slice(0, 2).join(""));
    return url ? `<img class="ava" src="${esc(thumb(url, px * 2))}" alt="" width="${px}" height="${px}" style="width:${px}px;height:${px}px" loading="lazy" decoding="async">`
      : `<span class="ava" style="width:${px}px;height:${px}px" aria-hidden="true">${ini}</span>`;
  }

  /** Sparkline <svg>; nulls (weeks without a price) are skipped. */
  function spark(vals, w = 96, h = 28, dir) {
    const v = vals.filter((x) => x != null);
    if (v.length < 2) return `<svg class="spark" width="${w}" height="${h}" aria-hidden="true"></svg>`;
    const lo = Math.min(...v), span = Math.max(...v) - lo || 1, n = vals.length - 1;
    const pts = vals.map((x, i) => (x == null ? null : `${(i * w / n).toFixed(1)},${(h - 2 - (x - lo) / span * (h - 4)).toFixed(1)}`)).filter(Boolean).join(" ");
    const d = dir || (v[v.length - 1] > v[0] ? "up" : v[v.length - 1] < v[0] ? "down" : "flat");
    return `<svg class="spark ${d}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }
  const dir = (v) => (v == null || Math.abs(v) < 0.05 ? "flat" : v > 0 ? "up" : "down");
  const chg = (v, d = 1) => `<span class="chg ${dir(v)}">${v == null ? "new" : signed(v, d)}</span>`;

  /* ---- weather icons: one small line icon per forecast (WMO weather code), or a dome ---- */
  const WX_PATHS = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    partly: '<path d="M8 3.5v1.5M3.5 8H2M4.6 4.6l1 1M12.4 4.6l-1 1"/><path d="M5.3 11.2A3.5 3.5 0 1 1 11.6 8"/><path d="M8.5 20h9a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 8.4 13a3.5 3.5 0 0 0 .1 7z"/>',
    cloud: '<path d="M7 19h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.3 3.3 0 0 0 7 19z"/>',
    fog: '<path d="M4 9h16M3 13h18M5 17h14"/>',
    rain: '<path d="M7 15h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.3 3.3 0 0 0 7 15z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
    snow: '<path d="M7 14h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.3 3.3 0 0 0 7 14z"/><path d="M8 18h.01M12 20h.01M16 18h.01M10 22h.01M14 22h.01" stroke-width="3"/>',
    storm: '<path d="M7 14h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.3 3.3 0 0 0 7 14z"/><path d="M12.5 14l-2 4h3l-2 4"/>',
    wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7"/>',
    dome: '<path d="M3 19a9 9 0 0 1 18 0z"/><path d="M12 10v9M7.5 11.5l2 7.5M16.5 11.5l-2 7.5M2 19h20"/>',
  };
  const WX_LABEL = { sun: "Clear", moon: "Clear night", partly: "Partly cloudy", cloud: "Cloudy", fog: "Fog", rain: "Rain",
    snow: "Snow", storm: "Thunderstorms", wind: "Windy", dome: "Indoors" };
  /** Which icon a game gets: dome when it's indoors, wind when it's breezy and otherwise dry. */
  function wxKind(g) {
    if (!g) return null;
    if (g.roof && g.roof !== "open" && g.roof !== "outdoors") return "dome";
    const c = g.conditions;
    if (!c) return g.level === 0 ? "dome" : null;
    const code = c.code ?? 0, night = +String(g.kickoff).slice(11, 13) >= 17;
    let k = code >= 95 ? "storm" : (code >= 71 && code <= 77) || code === 85 || code === 86 || c.snow > 0 ? "snow"
      : code >= 51 ? "rain" : code >= 45 ? "fog" : code === 3 ? "cloud" : code >= 1 ? "partly" : night ? "moon" : "sun";
    if (c.wind >= 15 && ["sun", "moon", "partly", "cloud"].includes(k)) k = "wind";
    return k;
  }
  function wxIcon(g, px = 18) {
    const k = wxKind(g);
    if (!k) return "";
    return `<span class="wxi ${k}" title="${WX_LABEL[k]}"><svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${WX_LABEL[k]}">${WX_PATHS[k]}</svg></span>`;
  }

  /** Every page's footer leads with the source code link. */
  function footer() {
    const p = document.querySelector("footer p");
    if (p) p.insertAdjacentHTML("afterbegin",
      `<a href="${SOURCE_URL}" target="_blank" rel="noopener">Source code on GitHub</a> · `);
  }

  header();
  applyTheme(theme);
  document.addEventListener("DOMContentLoaded", () => {
    footer();
    // pages with no data to wait for
    setTimeout(() => { if (!inFlight) requestAnimationFrame(() => { if (!inFlight) reveal(); }); }, 0);
  });
  return { BRAND, ROOT, CATS, PAGES, TEAMS, thumb, esc, fmt, signed, getJSON, rows, posTag, injTag, kickoff, updated,
    logo, avatar, spark, dir, chg, listingURL, fillHist, pickupTabs, mountPickupTabs, ownLimit, setOwnLimit, onWaivers, OWN_OPTIONS, wxIcon, wxKind, mode: () => theme.mode };
})();

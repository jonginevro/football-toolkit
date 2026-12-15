/* Shared shell for every page: brand + nav, dark/light themes with team-colored accents, data
 * loading, small formatters.
 * Load it right after <header id="topbar" data-page="..."> so the nav renders
 * before the page paints. Exposes window.FT. */
window.FT = (() => {
  // One place to rename the site.
  const BRAND = "Football Toolkit";
  const SOURCE_URL = "https://github.com/jonginevro/football-toolkit";

  const script = document.currentScript;
  const ROOT = new URL("../", script.src); // docs/

  const PAGES = [
    { key: "breakouts", href: "breakouts/", label: "Breakout Board",
      blurb: "Who's most likely to jump to a startable level over the rest of the season, weighted by how cheap they are." },
    { key: "vegas", href: "vegas/", label: "Vegas Rankings",
      blurb: "This week's lines turned into implied team totals, and every player's PPR scaled by how much Vegas likes his offense." },
    { key: "weather", href: "weather/", label: "Weather Report",
      blurb: "Game-time forecasts for every outdoor game and what wind, rain, snow or cold usually does to fantasy scoring." },
    { key: "trade", href: "trade/", label: "Trade Value Chart",
      blurb: "A week-by-week redraft trade value chart that updates after every game, with each player's trend." },
    { key: "upsets", href: "upsets/", label: "Upset Watch",
      blurb: "Three long shots a week with the most pointing their way: rest, travel, weather and injuries. Most will lose, but they're worth a look." },
    { key: "survivor", href: "survivor/", label: "Survivor Helper",
      blurb: "Mark the teams you've used and get this week's survivor pick, planned so you don't burn a team you'll need later." },
  ];


  // ---- themes: dark or light, with a team's colors as the accents ---------
  // [code, nickname, color, color2, color3, ESPN logo id] from nflverse's
  // teams_colors_logos table, grouped by division for the picker.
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

  const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const rgb2hex = (c) => "#" + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
  const mix = (a, b, w) => rgb2hex(hex2rgb(a).map((v, i) => v + (hex2rgb(b)[i] - v) * w)); // w of b into a
  const lum = (h) => {
    const [r, g, b] = hex2rgb(h).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const chroma = (h) => { const c = hex2rgb(h); return Math.max(...c) - Math.min(...c); };
  const toHsl = (h) => {
    const [r, g, b] = hex2rgb(h), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const sat = d / (1 - Math.abs(2 * l - 1));
    const hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(hue * 60 + 360) % 360, sat, l];
  };
  const fromHsl = ([hh, sat, l]) => {
    const c = (1 - Math.abs(2 * l - 1)) * sat, x = c * (1 - Math.abs(((hh / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
    return rgb2hex([r + m, g + m, b + m]);
  };
  // Raise (dark page) or lower (light page) a color's lightness, keeping its
  // hue and saturation, until it reads against bg. Returns the color and how
  // far it had to move.
  function readable(h, bg, target = 3.5) {
    const up = lum(bg) < 0.2, [hh, sat, l0] = toHsl(h);
    let l = l0, c = h;
    for (let i = 0; i < 50 && contrast(c, bg) < target; i++) { l = Math.min(1, Math.max(0, l + (up ? 0.02 : -0.02))); c = fromHsl([hh, sat, l]); }
    return { hex: c, moved: Math.abs(l - l0) };
  }

  const BG = { dark: "#0b0f17", light: "#f4f6f9" };
  const PANEL = { dark: "#121826", light: "#ffffff" };

  /** A team only recolors the accents; the page itself stays dark or light. */
  function teamAccents(t, mode) {
    const bg = PANEL[mode];
    // accent (bars, highlights, active states): the most vivid team color once
    // readable, the primary favored. accent-2 (links, controls): the next
    // colorful one, or the accent again when the rest are black/silver.
    // Only the two main colors: nflverse's third is often a minor trim color.
    const opts = [[t.c1, 0.3], [t.c2, 0]].map(([c, bonus]) => {
      const r = readable(c, bg);
      // vivid beats dull; a color that had to move far from itself loses
      return { hex: r.hex, score: chroma(r.hex) + bonus - r.moved * 0.9 };
    });
    const [a, ...rest] = [...opts].sort((x, y) => y.score - x.score);
    const b = rest.find((o) => chroma(o.hex) > 0.25 && o.hex !== a.hex);
    const accent = a.hex, accent2 = b ? b.hex : a.hex;
    return {
      accent, "accent-2": accent2,
      "on-accent": contrast("#ffffff", accent) >= 3 ? "#ffffff" : "#111111",
      "chip-on-bg": mix(PANEL[mode], accent2, mode === "dark" ? 0.16 : 0.12),
      glow: mix(BG[mode], t.c1, mode === "dark" ? 0.22 : 0.1), // faint team tint at the top of the page
    };
  }
  const ACCENT_VARS = ["accent", "accent-2", "on-accent", "chip-on-bg", "glow"];

  // Saved as {mode: "dark"|"light", team: code|null}.
  function loadTheme() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        if (raw.startsWith("{")) return JSON.parse(raw);
        return TEAMS[raw] ? { mode: null, team: raw } : { mode: raw, team: null }; // previous format
      }
      const old = JSON.parse(localStorage.getItem("ft-prefs") || "null"); // earliest format
      if (old) return { mode: old.mode, team: old.team || null };
    } catch (_) { /* storage unavailable */ }
    return null;
  }
  function saveTheme(v) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(v)); } catch (_) { /* private mode */ } }
  const systemMode = () => (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  const saved = loadTheme();
  const firstVisit = !saved;
  let theme = { mode: (saved && saved.mode) || systemMode(), team: (saved && TEAMS[saved.team]) ? saved.team : null };

  function applyTheme(th) {
    const root = document.documentElement;
    const mode = th.mode === "light" ? "light" : "dark";
    for (const k of ACCENT_VARS) root.style.removeProperty(`--${k}`);
    const t = TEAMS[th.team];
    if (t) for (const [k, val] of Object.entries(teamAccents(t, mode))) root.style.setProperty(`--${k}`, val);
    root.dataset.mode = mode;
    root.style.colorScheme = mode;
    try { // read back by the snippet in each page's <head>, so the first paint is already themed
      localStorage.setItem("ft-theme-css", JSON.stringify({ mode, vars: t ? Object.fromEntries(
        Object.entries(teamAccents(t, mode)).map(([k, v]) => [`--${k}`, v])) : {} }));
    } catch (_) { /* private mode */ }
    const prof = document.getElementById("profile");
    if (prof) prof.innerHTML = profileHTML(th);
  }

  /** Top-right button: your team (or "Pick your team"); opens the picker. */
  const profileHTML = (th) => {
    const t = TEAMS[th.team];
    return `<button type="button" class="menu-btn team-btn" id="team-btn" aria-haspopup="dialog">
      ${t ? `<img src="${logoURL(t, th.mode, 40)}" alt="${esc(t.name)}"><span class="tname">${esc(t.name)}</span>` : `<span>Pick your team</span>`}<i class="chev" aria-hidden="true"></i></button>`;
  };

  function picker() {
    let dlg = document.getElementById("prefs");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "prefs";
      dlg.className = "prefs";
      const tile = (code, name) => `<button type="button" class="tile" data-team="${code}">
        <img data-team="${code}" alt="">${esc(name)}</button>`;
      const conf = (c) => `<section class="conf"><h3>${c}</h3><div class="conf-grid">${DIVISIONS
        .filter(([div]) => div.startsWith(c))
        .map(([div, ts]) => `<div class="div-col"><h4>${div.slice(4)}</h4>${ts.map(([code, name]) => tile(code, name)).join("")}</div>`)
        .join("")}</div></section>`;
      dlg.innerHTML = `<form method="dialog">
        <header class="prefs-head">
          <h2>Choose your team</h2>
          <p>The site picks up your team's colors. You can change this any time.</p>
          <button value="close" class="x" aria-label="Close">×</button>
        </header>
        <div class="confs">${conf("AFC")}${conf("NFC")}</div>
        <footer class="prefs-foot">
          <div class="seg" role="group" aria-label="Theme">
            <button type="button" data-mode="dark">Dark</button><button type="button" data-mode="light">Light</button></div>
          <button type="button" class="tile none" data-team="">No team</button>
          <button value="done" class="done">Done</button>
        </footer></form>`;
      document.body.appendChild(dlg);
      dlg.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-team]"), m = e.target.closest("[data-mode]");
        if (b) theme = { ...theme, team: b.dataset.team || null };
        else if (m) theme = { ...theme, mode: m.dataset.mode };
        else { if (e.target === dlg) dlg.close(); return; } // backdrop
        applyTheme(theme);
        paint();
      });
      dlg.addEventListener("close", () => saveTheme(theme));
    }
    function paint() {
      dlg.querySelectorAll("button[data-team]").forEach((b) => b.classList.toggle("on", (b.dataset.team || null) === theme.team));
      dlg.querySelectorAll("[data-mode]").forEach((c) => c.classList.toggle("on", c.dataset.mode === theme.mode));
      dlg.querySelectorAll("img[data-team]").forEach((i) => { i.src = logoURL(TEAMS[i.dataset.team], theme.mode); });
    }
    paint();
    dlg.showModal();
    dlg.querySelector(".tile.on, .done").focus({ preventScroll: true });
    dlg.scrollTop = 0;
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
    if (firstVisit) setTimeout(picker, 350); // first visit: ask for a team once the page is up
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
    if (!status) return "";
    const t = status === "Questionable" ? "Q" : status === "Doubtful" ? "D" : "O";
    return `<span class="inj ${t}" title="${esc(status)}">${t}</span>`;
  }

  function kickoff(iso, opts = {}) {
    const d = new Date(iso);
    return d.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", ...opts });
  }

  function updated(iso) {
    if (!iso) return "";
    return `Updated ${new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
  }

  function header() {
    const el = document.getElementById("topbar");
    if (!el) return;
    const active = el.dataset.page;
    const page = PAGES.find((p) => p.key === active);
    const item = (p) => `<a href="${new URL(p.href, ROOT).pathname}" class="menu-item ${p.key === active ? "active" : ""}"
        ${p.key === active ? 'aria-current="page"' : ""}><b>${esc(p.label)}</b><span>${esc(p.blurb)}</span></a>`;
    el.innerHTML = `
      <div class="crumbs">
        <a class="brand" href="${ROOT.pathname}">${esc(BRAND)}</a>
        <span class="crumb-sep" aria-hidden="true">/</span>
        <div class="tools-menu">
          <button type="button" class="menu-btn" id="menu-btn" aria-expanded="false" aria-controls="menu-panel">
            ${esc(page ? page.label : "All tools")}<i class="chev" aria-hidden="true"></i></button>
          <nav class="menu-panel" id="menu-panel" aria-label="Tools" hidden>
            <div class="menu-grid">${PAGES.map(item).join("")}</div>
            <a class="menu-home" href="${ROOT.pathname}">Overview of every tool</a>
          </nav>
        </div>
      </div>
      <div class="profile" id="profile">${profileHTML(theme)}</div>`;

    // the button is re-rendered by applyTheme, so listen on its wrapper
    el.querySelector("#profile").addEventListener("click", (e) => { if (e.target.closest("#team-btn")) picker(); });

    const btn = el.querySelector("#menu-btn"), panel = el.querySelector("#menu-panel");
    const setOpen = (open) => { panel.hidden = !open; btn.setAttribute("aria-expanded", open); };
    btn.addEventListener("click", (e) => { e.stopPropagation(); setOpen(panel.hidden); });
    document.addEventListener("click", (e) => { if (!panel.hidden && !panel.contains(e.target)) setOpen(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { setOpen(false); btn.focus(); } });

    document.title = page ? `${page.label} · ${BRAND}` : BRAND;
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
  return { BRAND, ROOT, PAGES, TEAMS, picker, thumb, esc, fmt, signed, getJSON, rows, posTag, injTag, kickoff, updated };
})();

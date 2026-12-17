/* Confidence: a weekly draft game.
 *
 * Draft 13 rounds of five players (ratings hidden until you pick), set a lineup
 * of eight starters and five bench players, name a captain for double points,
 * and score it with real games (half PPR, live from Sleeper).
 *
 * Everything the player does lives in localStorage (one entry per week); the
 * pool, ratings and kickoffs come from data/confidence.json. */
(() => {
  "use strict";
  const { esc, fmt, TEAMS } = FT;
  const $ = (s, el = document) => el.querySelector(s);
  const app = $("#cf-app");

  /* ---- rules -------------------------------------------------------------- */
  const SLOTS = ["QB", "RB1", "RB2", "WR1", "WR2", "TE", "FLEX", "K", "BN1", "BN2", "BN3", "BN4", "BN5"];
  const STARTERS = SLOTS.slice(0, 8);
  const FITS = { QB: ["QB"], RB1: ["RB"], RB2: ["RB"], WR1: ["WR"], WR2: ["WR"], TE: ["TE"], FLEX: ["RB", "WR", "TE"], K: ["K"] };
  const fits = (slot, pos) => slot.startsWith("BN") || FITS[slot].includes(pos);
  const slotLabel = (s) => (s.startsWith("BN") ? "BN" : s.replace(/\d$/, ""));
  const ROUND = {
    QB: { name: "Quarterback" }, RB: { name: "Running back" }, WR: { name: "Wide receiver" },
    TE: { name: "Tight end" }, K: { name: "Kicker" },
    FLEX: { name: "Flex", sub: "RB / WR / TE" }, BN: { name: "Bench", sub: "Mixed positions" },
  };
  const ROUND_TYPES = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "K", "BN", "BN", "BN", "BN", "BN"];
  // The quality of the 13 rounds: the same in every draft, dealt to rounds at random.
  const LEVELS = [93, 90, 88, 86, 84, 82, 80, 79, 77, 75, 73, 71, 68];
  const BENCH_MIX = [["RB", "RB", "WR", "WR", "TE"], ["RB", "WR", "WR", "WR", "TE"], ["RB", "RB", "WR", "WR", "QB"],
    ["RB", "RB", "RB", "WR", "WR"], ["RB", "WR", "WR", "TE", "TE"]];
  const OUT = new Set(["Out", "IR", "PUP", "Sus", "Suspended"]);
  const GAME_LEN = 3.6 * 3600e3; // kickoff to final, roughly
  const tier = (r) => (r >= 90 ? "elite" : r >= 80 ? "gold" : r >= 70 ? "silver" : "bronze");
  const TIER_NAME = { elite: "Elite", gold: "Gold", silver: "Silver", bronze: "Bronze" };

  /* ---- storage: {weeks: {"2026-15": entry}} -------------------------------- */
  const KEY = "ft-confidence";
  const store = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || { weeks: {} }; } catch (_) { return { weeks: {} }; } })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (_) { /* private mode */ } };
  const wkKey = (season, week) => `${season}-${week}`;

  const S = { data: null, byId: new Map(), games: new Map(), entry: null, reveal: null, sel: null, pts: null, ptsAt: 0, timer: null, summary: false, busy: false };

  /* ---- small helpers ---------------------------------------------------------- */
  const rnd = (n) => Math.floor(Math.random() * n);
  const pickOne = (a) => a[rnd(a.length)];
  const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  const kickoffOf = (p) => (S.games.get(p.team) || {}).kickoff || p.kickoff;
  const gameOf = (p) => S.games.get(p.team);
  /** "pre" before kickoff, "live" during, "final" after (or once the week has moved on). */
  function gameState(p, entry = S.entry) {
    if (entry && S.data && (entry.season !== S.data.season || entry.week !== S.data.week)) return "final";
    const g = gameOf(p), t = Date.parse(kickoffOf(p)), now = Date.now();
    if (g && g.final) return "final";
    return now < t ? "pre" : now < t + GAME_LEN ? "live" : "final";
  }
  const locked = (p) => gameState(p) !== "pre";
  const injuryNow = (p) => (S.byId.get(p.id) || p).injury;
  const isOut = (p) => OUT.has(injuryNow(p));
  const when = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
  const splitName = (n) => { const i = n.indexOf(" "); return i < 0 ? ["", n] : [n.slice(0, i), n.slice(i + 1)]; };
  const head = (p, px) => (p.head ? FT.thumb(p.head, px) : null);

  /* ---- the draft ------------------------------------------------------------ */
  /** Deal the 13 quality levels to the rounds: strong and weak rounds on both the starting and bench side,
   *  and the kicker never gets one of the three best (a great kicker isn't worth a great round). */
  function dealLevels(types) {
    const hi = (v) => v >= 86, lo = (v) => v <= 73;
    for (let t = 0; t < 1000; t++) {
      const L = shuffle(LEVELS);
      const bench = L.filter((_, i) => types[i] === "BN"), start = L.filter((_, i) => types[i] !== "BN");
      const k = L[types.indexOf("K")];
      if (bench.some(hi) && bench.some(lo) && start.some(hi) && start.some(lo) && bench.filter(hi).length <= 2 && k < 88) return L;
    }
    return shuffle(LEVELS);
  }

  /** Five players for a round, each as close to the round's level as the pool allows. */
  function offersFor(type, level, pool, used) {
    const positions = type === "FLEX" ? shuffle(["RB", "RB", "WR", "WR", "TE"])
      : type === "BN" ? shuffle(pickOne(BENCH_MIX)) : Array(5).fill(type);
    const center = level + rnd(3) - 1, out = [];
    for (const pos of positions) {
      let cand = [];
      for (let w = 2; w <= 60 && !cand.length; w++) {
        cand = pool.filter((p) => p.pos === pos && !used.has(p.id) && !out.includes(p) && Math.abs(p.rating - center) <= w);
      }
      // a bench or flex spot whose position has run dry takes any RB/WR/TE instead
      if (!cand.length && type !== pos) {
        cand = pool.filter((p) => ["RB", "WR", "TE"].includes(p.pos) && !used.has(p.id) && !out.includes(p))
          .sort((a, b) => Math.abs(a.rating - center) - Math.abs(b.rating - center)).slice(0, 3);
      }
      if (!cand.length) return null;
      out.push(pickOne(cand));
    }
    return shuffle(out);
  }

  function newDraft() {
    const now = Date.now();
    const pool = FT.rows(S.data).filter((p) => !OUT.has(p.injury) && Date.parse(kickoffOf(p)) > now);
    const types = shuffle(ROUND_TYPES), levels = dealLevels(types), used = new Set(), rounds = [];
    for (let i = 0; i < types.length; i++) {
      const offers = offersFor(types[i], levels[i], pool, used);
      if (!offers) return null;
      offers.forEach((p) => used.add(p.id));
      rounds.push({ type: types[i], level: levels[i], offers, pick: null });
    }
    return { season: S.data.season, week: S.data.week, created: new Date().toISOString(), rounds,
      lineup: Object.fromEntries(SLOTS.map((s) => [s, null])), captain: null };
  }

  const roundNo = (e) => e.rounds.findIndex((r) => r.pick == null);
  const drafted = (e) => e.rounds.filter((r) => r.pick != null).map((r) => r.offers[r.pick]);
  const player = (e, id) => { for (const r of e.rounds) { const p = r.offers.find((o) => o.id === id); if (p) return p; } return null; };

  /** Where a pick goes on the roster as you draft: its own spot, else the first open bench spot. */
  function place(e, type, p) {
    const want = { QB: ["QB"], RB: ["RB1", "RB2"], WR: ["WR1", "WR2"], TE: ["TE"], K: ["K"], FLEX: ["FLEX"] }[type] || [];
    const slot = [...want, "BN1", "BN2", "BN3", "BN4", "BN5"].find((s) => !e.lineup[s]);
    e.lineup[slot] = p.id;
    return slot;
  }

  /** How close each pick came to the best player on offer: 1 = took the best. */
  function pickRank(r) { const mine = r.offers[r.pick].rating; return 1 + r.offers.filter((o) => o.rating > mine).length; }
  function grade(e) {
    const done = e.rounds.filter((r) => r.pick != null);
    if (!done.length) return null;
    const ranks = done.map(pickRank);
    const score = (5 - avg(ranks)) / 4;
    const letter = score >= 0.9 ? "A+" : score >= 0.8 ? "A" : score >= 0.7 ? "B+" : score >= 0.6 ? "B" : score >= 0.5 ? "C+" : score >= 0.4 ? "C" : "D";
    return { letter, best: ranks.filter((r) => r === 1).length, of: done.length };
  }
  const starterIds = (e) => STARTERS.map((s) => e.lineup[s]).filter(Boolean);
  const teamOVR = (e) => { const ids = starterIds(e); return ids.length ? Math.round(avg(ids.map((id) => player(e, id).rating))) : null; };

  /* ---- scoring ---------------------------------------------------------------- */
  const statsURL = (season, week) => `https://api.sleeper.app/v1/stats/nfl/regular/${season}/${week}`;
  async function fetchPoints(season, week) {
    const res = await fetch(statsURL(season, week), { cache: "no-cache" });
    if (!res.ok) throw new Error(`stats ${res.status}`);
    const raw = await res.json();
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => v && v.pts_half_ppr != null).map(([k, v]) => [k, v.pts_half_ppr]));
  }
  const ptsOf = (p, pts) => (pts && p.sid && pts[p.sid] != null ? pts[p.sid] : null);
  function score(e, pts) {
    let total = 0, cap = 0;
    for (const id of starterIds(e)) {
      const p = player(e, id);
      const v = gameState(p, e) === "pre" ? 0 : ptsOf(p, pts) || 0;
      total += v;
      if (id === e.captain) cap = v;
    }
    return { total: total + cap, cap };
  }

  /** Close out weeks that are over: their scores are saved so History doesn't need the network again. */
  async function finalize() {
    for (const e of Object.values(store.weeks)) {
      if (e.final || roundNo(e) !== -1) continue;
      const moved = e.season !== S.data.season || e.week !== S.data.week;
      const allDone = !moved && S.data.games.every((g) => g.final);
      if (!moved && !allDone) continue;
      try {
        const pts = await fetchPoints(e.season, e.week);
        const ids = drafted(e).map((p) => p.id);
        e.final = { total: Math.round(score(e, pts).total * 10) / 10,
          pts: Object.fromEntries(ids.map((id) => [id, ptsOf(player(e, id), pts)])) };
        save();
      } catch (_) { /* try again next visit */ }
    }
  }

  /* ---- cards ------------------------------------------------------------------ */
  function matchupTag(p) {
    if (p.matchup == null) return null;
    const m = p.matchup;
    return m >= 1.05 ? ["Great", "gr"] : m >= 1.01 ? ["Good", "gd"] : m > 0.97 ? ["Even", "ev"] : m > 0.93 ? ["Tough", "tf"] : ["Brutal", "br"];
  }
  const teamVars = (code) => { const t = TEAMS[code] || {}; return `--tc:${t.c1 || "#334"};--tc2:${t.c2 || "#223"}`; };
  const portrait = (p, px, cls = "cf-head") => {
    const url = head(p, px * 2), [f, l] = splitName(p.name);
    return `<span class="${cls}">${url ? `<img src="${esc(url)}" alt="" decoding="async" onerror="this.remove()">` : ""}<i>${esc((f[0] || "") + (l[0] || ""))}</i></span>`;
  };
  /** Injury status as a pill: the full word on draft cards, a letter on the smaller lineup cards. */
  const injTag = (p, short) => {
    const s = injuryNow(p);
    if (!s || s === "Limited" || s === "DNP") return "";
    const out = OUT.has(s), cls = out ? "out" : s === "Doubtful" ? "d" : "q";
    const word = out ? "Out" : s;
    return `<span class="cf-inj ${cls}" title="${esc(s)}">${esc(short ? (out ? "OUT" : word[0]) : word)}</span>`;
  };
  const l3 = (p) => {
    const hi = Math.max(20, ...p.l3.filter((v) => v != null));
    return `<span class="cf-l3" aria-label="Last three weeks"><em>LAST 3</em>${p.l3.map((v, i) => `<span title="Week ${S.data.recent_weeks[i]}: ${v == null ? "didn't play" : `${fmt(v)} pts`}">
      <s><i style="height:${v == null ? 0 : Math.max(6, (v / hi) * 100)}%"></i></s><b>${v == null ? "–" : fmt(v, 0)}</b></span>`).join("")}</span>`;
  };

  function card(p, i, state) {
    const [first, last] = splitName(p.name), t = tier(p.rating), mt = matchupTag(p);
    const at = p.home ? "vs" : "@";
    const shown = state !== "hidden";
    const cls = ["cf-card", shown ? `t-${t} shown` : "", state === "picked" ? "picked" : "", state === "passed" ? "passed" : "",
      S.sel === i && !shown ? "sel" : ""].join(" ");
    return `<button type="button" class="${cls}" data-i="${i}" style="${teamVars(p.team)};--d:${i * 110}ms" ${shown ? "tabindex=-1" : ""}
        aria-label="${esc(p.name)}, ${p.pos}, ${esc(p.team)} ${at} ${esc(p.opp)}${shown ? `, rated ${p.rating}` : ""}">
      <span class="cf-glow" aria-hidden="true"></span>
      <span class="cf-top">
        <span class="cf-ovr" aria-hidden="true"><span class="cf-ovr-in"><span class="q">?</span><b data-r="${p.rating}">${shown ? p.rating : ""}</b></span>
          <em>${shown ? TIER_NAME[t] : "OVR"}</em></span>
        <span class="cf-pos ${p.pos}">${p.pos}</span>
        ${portrait(p, 120)}
        <span class="cf-logo">${FT.logo(p.team, 26)}</span>
        ${injTag(p)}
      </span>
      <span class="cf-name"><small>${esc(first)}</small><b>${esc(last)}</b></span>
      <span class="cf-game">${esc(p.team)} <i>${at}</i> ${esc(p.opp)} · ${esc(when(kickoffOf(p)))}</span>
      <span class="cf-stats">
        <span><b>${p.ppg == null ? "–" : fmt(p.ppg)}</b>PPG</span>
        <span><b>${p.implied == null ? "–" : fmt(p.implied)}</b>Team total</span>
        <span>${mt ? `<b class="mt ${mt[1]}">${mt[0]}</b>` : `<b>${p.gp || "–"}</b>`}${mt ? "Matchup" : "Games"}</span>
      </span>
      ${l3(p)}
    </button>`;
  }

  /* ---- screens ---------------------------------------------------------------- */
  function intro() {
    const now = Date.now(), d = S.data;
    const started = d.games.filter((g) => Date.parse(g.kickoff) <= now).length;
    const first = d.games.map((g) => g.kickoff).sort()[0];
    const left = d.games.length - started;
    app.innerHTML = `<div class="cf-stage cf-intro">
      <div class="cf-intro-l">
        <span class="cf-kicker">WEEK ${d.week} DRAFT</span>
        <h3>Thirteen rounds. Five players a round. <span>No ratings until you pick.</span></h3>
        <ul class="cf-rules">
          <li><b>8</b>starters: QB, RB, RB, WR, WR, TE, FLEX, K</li>
          <li><b>5</b>bench picks, any position. Use them to fix a weak round</li>
          <li><b>2×</b>for your Confidence Captain</li>
        </ul>
        ${left ? `<button type="button" class="cf-btn big" id="cf-start">Start the draft</button>
          <p class="cf-note">${started ? `${started} of ${d.games.length} games have kicked off. Players from those games aren't in the draft.`
            : `First kickoff ${esc(when(first))}. Once it starts, those players leave the pool.`} You get one draft a week.</p>`
          : `<p class="cf-note">Every game this week has kicked off. The week ${d.week + 1} draft opens when the slate updates.</p>`}
      </div>
      <div class="cf-intro-r" aria-hidden="true">${["elite", "gold", "silver", "bronze"].map((t, i) =>
        `<span class="cf-fan t-${t}" style="--k:${i}"><b>${[94, 86, 75, 64][i]}</b><em>${TIER_NAME[t]}</em></span>`).join("")}</div>
    </div>`;
    const b = $("#cf-start");
    if (b) b.addEventListener("click", () => {
      const e = newDraft();
      if (!e) { b.insertAdjacentHTML("afterend", '<p class="cf-note">Not enough players left to fill a draft this week.</p>'); b.remove(); return; }
      S.entry = store.weeks[wkKey(e.season, e.week)] = e;
      save(); render(); bringIntoView();
    });
  }

  function rail(e, fresh) {
    const ovr = teamOVR(e);
    const row = (s) => {
      const p = e.lineup[s] ? player(e, e.lineup[s]) : null;
      return `<li class="${p ? "" : "empty"} ${s === "BN1" ? "gap" : ""} ${s === fresh ? "new" : ""}"><span class="sl">${slotLabel(s)}</span>${p
        ? `<span class="nm">${esc(p.name)}</span><span class="cf-chip t-${tier(p.rating)}">${p.rating}</span>` : '<span class="nm">—</span>'}</li>`;
    };
    return `<aside class="cf-rail"><div class="cf-rail-h"><span>YOUR TEAM</span><b>${ovr ?? "–"}<small>OVR</small></b></div>
      <ul>${SLOTS.map(row).join("")}</ul></aside>`;
  }

  function roundHead(e, i) {
    const meta = ROUND[e.rounds[i].type], g = grade(e);
    return `<div><span class="cf-kicker">ROUND ${i + 1} OF 13</span><h3>${meta.name}${meta.sub ? ` <small>${meta.sub}</small>` : ""}</h3></div>
      <div class="cf-pips" aria-hidden="true">${e.rounds.map((x, k) => `<i class="${x.pick != null ? `t-${tier(x.offers[x.pick].rating)} on` : ""} ${k === i ? "now" : ""}"></i>`).join("")}</div>
      ${g ? `<div class="cf-grade"><b>${g.letter}</b><span>Draft grade<br>${g.best}/${g.of} best picks</span></div>` : ""}`;
  }

  function pickPrompt(r) {
    const p = S.sel != null ? r.offers[S.sel] : null;
    return `<p>${p ? `Lock in <b>${esc(p.name)}</b>? You can't take it back.` : "Pick a player. Ratings show once you lock in."}</p>
      <button type="button" class="cf-btn" id="cf-lock" ${p ? "" : "disabled"}>Lock in pick <kbd>↵</kbd></button>`;
  }

  /** A round is drawn once; picking, revealing and moving on change it in place. */
  function draft() {
    const e = S.entry, i = roundNo(e), r = e.rounds[i];
    app.innerHTML = `<div class="cf-stage cf-draft">
      <div class="cf-main">
        <div class="cf-round">${roundHead(e, i)}</div>
        <div class="cf-cards">${r.offers.map((p, k) => card(p, k, "hidden")).join("")}</div>
        <div class="cf-result">${pickPrompt(r)}</div>
      </div>
      ${rail(e)}
    </div>`;
  }

  function select(k) {
    const e = S.entry, r = e.rounds[roundNo(e)];
    if (S.busy || S.reveal != null || !r) return;
    S.sel = k;
    app.querySelectorAll(".cf-card").forEach((c) => c.classList.toggle("sel", +c.dataset.i === k));
    $(".cf-result", app).innerHTML = pickPrompt(r);
  }

  /** Count a rating up from 40 to its value. */
  function countUp(b, to) {
    const t0 = performance.now(), dur = 480;
    const step = (t) => {
      const x = Math.min(1, (t - t0) / dur);
      b.textContent = Math.round(40 + (to - 40) * (1 - (1 - x) ** 3));
      if (x < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** Turn one card face up: it spins edge-on, takes its tier at the halfway point, and spins back. */
  function flip(c, p, picked) {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    c.classList.add("flipping");
    setTimeout(() => {
      const t = tier(p.rating);
      c.classList.add("shown", `t-${t}`, picked ? "picked" : "passed");
      c.classList.remove("flipping");
      $(".cf-ovr em", c).textContent = TIER_NAME[t];
      c.setAttribute("aria-label", `${c.getAttribute("aria-label")}, rated ${p.rating}`);
      const b = $(".cf-ovr b", c);
      if (reduce) b.textContent = p.rating; else countUp(b, p.rating);
    }, reduce ? 0 : 200);
  }

  function lockPick() {
    const e = S.entry, i = roundNo(e), r = e.rounds[i];
    if (S.busy || S.sel == null || i < 0) return;
    r.pick = S.sel;
    const slot = place(e, r.type, r.offers[r.pick]);
    save();
    S.reveal = i; S.sel = null; S.busy = true;
    const cards = [...app.querySelectorAll(".cf-card")];
    $(".cf-cards", app).classList.add("locked");
    cards.forEach((c) => c.classList.remove("sel"));
    const res = $(".cf-result", app);
    res.innerHTML = "<p>Revealing…</p>";
    // yours first, then the rest left to right
    flip(cards[r.pick], r.offers[r.pick], true);
    const rest = cards.map((_, k) => k).filter((k) => k !== r.pick);
    rest.forEach((k, n) => setTimeout(() => flip(cards[k], r.offers[k], false), 750 + n * 130));
    setTimeout(() => {
      const mine = r.offers[r.pick], best = r.offers.reduce((a, b) => (b.rating > a.rating ? b : a));
      const won = pickRank(r) === 1;
      res.classList.toggle("win", won);
      res.innerHTML = `<p>${won ? `<b>Best pick on the board.</b> ${esc(mine.name)} is a ${mine.rating}.`
        : `You took a ${mine.rating}. <b>${esc(best.name)}</b> was the best here at ${best.rating}.`}</p>
        <button type="button" class="cf-btn" id="cf-next">${roundNo(e) === -1 ? "See your team" : "Next round"} <kbd>↵</kbd></button>`;
      $(".cf-round", app).innerHTML = roundHead(e, i);
      $(".cf-rail", app).outerHTML = rail(e, slot);
      $("#cf-next").focus({ preventScroll: true });
      S.busy = false;
    }, 750 + rest.length * 130 + 380);
  }

  function nextRound() {
    if (S.busy || S.reveal == null) return;
    S.busy = true;
    $(".cf-cards", app).classList.add("leaving");
    setTimeout(() => {
      S.busy = false; S.reveal = null;
      if (roundNo(S.entry) === -1) S.summary = true;
      render();
      bringIntoView();
    }, 220);
  }

  /** Keep the game on screen when it changes size (a new round, the team screen). */
  function bringIntoView() {
    const top = app.getBoundingClientRect().top;
    if (top < 60 || top > innerHeight * 0.4) window.scrollTo({ top: scrollY + top - 76, behavior: "smooth" });
  }

  /* ---- after the draft: summary, lineup, scoring ---------------------------------- */
  function summary(e) {
    const g = grade(e), picks = e.rounds.map((r) => ({ p: r.offers[r.pick], r, rank: pickRank(r), best: Math.max(...r.offers.map((o) => o.rating)) }));
    const top = picks.reduce((a, b) => (b.p.rating > a.p.rating ? b : a));
    const miss = picks.reduce((a, b) => (b.best - b.p.rating > a.best - a.p.rating ? b : a));
    const bench = ["BN1", "BN2", "BN3", "BN4", "BN5"].map((s) => player(e, e.lineup[s]).rating);
    return `<div class="cf-modal" role="dialog" aria-modal="true" aria-labelledby="cf-sum-h"><div class="cf-sum">
      <span class="cf-kicker">DRAFT COMPLETE</span>
      <h3 id="cf-sum-h">Week ${e.week} team</h3>
      <div class="cf-sum-big">
        <div class="t-${tier(teamOVR(e))}"><b>${teamOVR(e)}</b><span>Starting OVR</span></div>
        <div><b>${g.letter}</b><span>Draft grade</span></div>
        <div><b>${g.best}<small>/13</small></b><span>Best picks</span></div>
        <div><b>${Math.round(avg(bench))}</b><span>Bench OVR</span></div>
      </div>
      <ul class="cf-sum-l">
        <li><span>Top pick</span><b>${esc(top.p.name)}</b><span class="cf-chip t-${tier(top.p.rating)}">${top.p.rating}</span></li>
        ${miss.best > miss.p.rating ? `<li><span>Biggest miss</span><b>${esc(miss.r.offers.find((o) => o.rating === miss.best).name)}</b>
          <span class="muted">${miss.best} vs your ${miss.p.rating}</span></li>` : ""}
      </ul>
      <button type="button" class="cf-btn big" id="cf-sum-ok">Set your lineup</button>
    </div></div>`;
  }

  // the formation on the field: [slot, grid column, grid row]
  const FIELD = [["WR1", 1, 1], ["TE", 2, 1], ["FLEX", 4, 1], ["WR2", 5, 1], ["QB", 3, 2], ["RB1", 2, 3], ["RB2", 4, 3], ["K", 3, 4]];

  function slotCard(e, s, pts) {
    const p = player(e, e.lineup[s]), st = gameState(p), v = ptsOf(p, pts);
    const cap = e.captain === p.id, sel = S.sel === s;
    const can = S.sel && S.sel !== s && canSwap(e, S.sel, s);
    const [first, last] = splitName(p.name);
    const bottom = st === "pre" ? `<span class="cf-when">${p.home ? "vs" : "@"} ${esc(p.opp)} · ${esc(when(kickoffOf(p)))}</span>`
      : `<span class="cf-pts ${st}">${v == null ? (st === "final" ? "0.0" : "–") : fmt(v)}${cap && v ? `<small>×2</small>` : ""}${st === "live" ? '<i class="cf-live" title="Playing now"></i>' : ""}</span>`;
    return `<button type="button" class="cf-slot t-${tier(p.rating)} ${sel ? "sel" : ""} ${can ? "can" : ""} ${S.sel && !can && !sel ? "dim" : ""} ${locked(p) ? "lock" : ""}"
        data-slot="${s}" data-id="${esc(p.id)}" style="${teamVars(p.team)}" aria-label="${slotLabel(s)}: ${esc(p.name)}, rated ${p.rating}${cap ? ", captain" : ""}${locked(p) ? ", locked" : ""}">
      <span class="cf-slot-h"><span class="cf-slot-s">${slotLabel(s)}</span><span class="cf-chip t-${tier(p.rating)}">${p.rating}</span></span>
      <span class="cf-face">${portrait(p, 64, "cf-head sm")}${injTag(p, true)}</span>
      ${cap ? `<span class="cf-cap ${S.capPop === p.id ? "pop" : ""}" title="Confidence Captain">C</span>` : ""}
      ${locked(p) ? '<span class="cf-lock" title="Locked: his game has started"></span>' : ""}
      <span class="cf-slot-n"><small>${esc(first)} ${p.pos !== slotLabel(s) ? `· ${p.pos}` : ""}</small><b>${esc(last)}</b></span>
      ${bottom}
    </button>`;
  }

  function canSwap(e, a, b) {
    const pa = player(e, e.lineup[a]), pb = player(e, e.lineup[b]);
    return !locked(pa) && !locked(pb) && fits(b, pa.pos) && fits(a, pb.pos);
  }
  function swap(e, a, b) {
    [e.lineup[a], e.lineup[b]] = [e.lineup[b], e.lineup[a]];
    if (e.captain && !starterIds(e).includes(e.captain)) e.captain = null; // a benched captain stops being captain
    save();
  }
  /** Best lineup by rating, moving only players whose games haven't started. */
  function autoSet(e) {
    const free = SLOTS.filter((s) => !locked(player(e, e.lineup[s])));
    const pool = free.map((s) => player(e, e.lineup[s])).filter((p) => !isOut(p)).sort((a, b) => b.rating - a.rating);
    const outs = free.map((s) => player(e, e.lineup[s])).filter((p) => isOut(p));
    const next = {};
    for (const s of ["QB", "K", "TE", "RB1", "RB2", "WR1", "WR2", "FLEX"].filter((x) => free.includes(x))) {
      const k = pool.findIndex((p) => fits(s, p.pos));
      if (k >= 0) next[s] = pool.splice(k, 1)[0].id;
    }
    const rest = [...pool, ...outs];
    for (const s of free) if (!next[s]) {
      const k = rest.findIndex((p) => fits(s, p.pos));
      next[s] = rest.splice(k, 1)[0].id;
    }
    Object.assign(e.lineup, next);
    if (e.captain && !starterIds(e).includes(e.captain)) e.captain = null;
    save();
  }

  /** The line above the field: what the selected player can do, or what still needs doing. */
  function teamBar(e) {
    const selP = S.sel ? player(e, e.lineup[S.sel]) : null, capP = e.captain ? player(e, e.captain) : null;
    const outs = starterIds(e).map((id) => player(e, id)).filter((p) => isOut(p) && !locked(p));
    if (selP) {
      const capOK = STARTERS.includes(S.sel) && !locked(selP) && (!capP || !locked(capP)) && e.captain !== selP.id;
      const n = SLOTS.filter((s) => s !== S.sel && canSwap(e, S.sel, s)).length;
      return ["sel", `<span><b>${esc(selP.name)}</b> ${locked(selP) ? "is locked: his game has started."
        : n ? "Tap a highlighted spot to swap him." : "has nowhere to move right now."}</span>
        ${capOK ? '<button type="button" class="cf-btn sm" id="cf-cap">Make captain</button>' : ""}
        <button type="button" class="cf-btn sm ghost" id="cf-cancel">Done</button>`];
    }
    if (outs.length) return ["warn", `<span><b>${outs.map((p) => esc(p.name)).join(", ")}</b> ${outs.length > 1 ? "are" : "is"} ruled out. Swap in a bench player.</span>`];
    if (!e.captain && starterIds(e).some((id) => !locked(player(e, id))))
      return ["warn", "<span>Pick your <b>Confidence Captain</b>: tap a starter, then Make captain. He scores double.</span>"];
    return ["", "<span class=\"quiet\">Tap a player to move him or make him captain. Players lock when their game kicks off.</span>"];
  }

  /** Selection only changes highlights and the bar; nothing is redrawn. */
  function refreshSel() {
    const e = S.entry;
    app.querySelectorAll(".cf-slot").forEach((el) => {
      const s = el.dataset.slot, can = !!S.sel && S.sel !== s && canSwap(e, S.sel, s);
      el.classList.toggle("sel", S.sel === s);
      el.classList.toggle("can", can);
      el.classList.toggle("dim", !!S.sel && S.sel !== s && !can);
    });
    const bar = $("#cf-bar", app);
    if (bar) { const [cls, html] = teamBar(e); bar.className = `cf-bar ${cls}`; bar.innerHTML = html; }
  }

  /** Redraw the team and slide every player from where he was to where he is now. */
  function rerenderTeam() {
    const before = new Map([...app.querySelectorAll(".cf-slot")].map((el) => [el.dataset.id, el.getBoundingClientRect()]));
    render();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    app.querySelectorAll(".cf-slot").forEach((el) => {
      const a = before.get(el.dataset.id); if (!a) return;
      const b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      el.style.zIndex = 2;
      el.animate([{ transform: `translate(${dx}px,${dy}px) scale(${a.width / b.width})` }, { transform: "none" }],
        { duration: 380, easing: "cubic-bezier(.2,.8,.2,1)" }).onfinish = () => { el.style.zIndex = ""; };
    });
  }

  function closeSummary() {
    S.summary = false;
    const m = $(".cf-modal", app);
    if (!m) return;
    m.classList.add("closing");
    setTimeout(() => m.remove(), 200);
  }

  function team() {
    const e = S.entry, pts = S.pts, ovr = teamOVR(e), g = grade(e);
    const sc = score(e, pts), any = drafted(e).some((p) => gameState(p) !== "pre");
    const live = drafted(e).some((p) => gameState(p) === "live");
    const capP = e.captain ? player(e, e.captain) : null;
    const nextKick = drafted(e).filter((p) => gameState(p) === "pre").map(kickoffOf).sort()[0];
    app.innerHTML = `<div class="cf-stage cf-team">
      <div class="cf-score">
        <div class="cf-score-main">
          <span class="cf-kicker">WEEK ${e.week} ${live ? '<span class="cf-livetag">LIVE</span>' : any && !nextKick ? "· FINAL" : ""}</span>
          <b class="cf-total">${any ? fmt(sc.total) : "0.0"}<small>pts</small></b>
          <span class="muted">${any ? (capP && sc.cap ? `Includes ${fmt(sc.cap)} captain bonus from ${esc(capP.name)}. ` : "") : ""}${nextKick ? `Next kickoff ${esc(when(nextKick))}.` : "All games final."}
            ${S.ptsAt ? `Stats as of ${new Date(S.ptsAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.` : ""}</span>
        </div>
        <div class="cf-score-side">
          <div class="t-${tier(ovr)}"><b>${ovr}</b><span>OVR</span></div>
          <div><b>${g.letter}</b><span>Grade</span></div>
          <div><b>${capP ? esc(splitName(capP.name)[1]) : "—"}</b><span>Captain</span></div>
        </div>
      </div>
      <div class="cf-bar" id="cf-bar"></div>
      <div class="cf-field">
        <div class="cf-formation">${FIELD.map(([s, c, r]) => `<div class="cf-spot" style="grid-column:${c};grid-row:${r}">${slotCard(e, s, pts)}</div>`).join("")}</div>
      </div>
      <div class="cf-bench">
        <div class="cf-bench-h"><span class="cf-kicker">BENCH</span>
          <button type="button" class="cf-btn sm ghost" id="cf-auto" title="Start the highest-rated players whose games haven't started">Best lineup by rating</button></div>
        <div class="cf-bench-row">${["BN1", "BN2", "BN3", "BN4", "BN5"].map((s) => slotCard(e, s, pts)).join("")}</div>
      </div>
    </div>${S.summary ? summary(e) : ""}`;
    refreshSel();
    S.capPop = null;
    S.lockSig = lockSig();
  }

  /* ---- history ------------------------------------------------------------------- */
  function history() {
    const el = $("#cf-history");
    const done = Object.values(store.weeks).filter((e) => roundNo(e) === -1).sort((a, b) => b.season - a.season || b.week - a.week);
    if (!done.length) { el.hidden = true; return; }
    const cur = (e) => e.season === S.data.season && e.week === S.data.week;
    const total = (e) => (e.final ? e.final.total : cur(e) && S.pts ? score(e, S.pts).total : null);
    const finals = done.filter((e) => e.final).map((e) => e.final.total);
    const best = finals.length ? Math.max(...finals) : null;
    const tiles = [["Weeks played", done.length], ["Best week", best == null ? "–" : fmt(best)],
      ["Average", finals.length ? fmt(avg(finals)) : "–"], ["Best OVR", Math.max(...done.map(teamOVR))]];
    el.hidden = false;
    el.innerHTML = `<h3>Your weeks</h3>
      <div class="cf-recs">${tiles.map(([l, v]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>
      <div class="table-wrap"><table><thead><tr><th>WEEK</th><th class="num">OVR</th><th>GRADE</th><th>CAPTAIN</th><th class="num">POINTS</th></tr></thead><tbody>
      ${done.map((e) => { const c = e.captain ? player(e, e.captain) : null, t = total(e);
        return `<tr><td>${e.season} · week ${e.week}${cur(e) && !e.final ? ' <span class="muted">(in progress)</span>' : ""}</td>
          <td class="num"><span class="cf-chip t-${tier(teamOVR(e))}">${teamOVR(e)}</span></td><td>${grade(e).letter}</td>
          <td>${c ? esc(c.name) : '<span class="muted">none</span>'}</td>
          <td class="num"><b>${t == null ? "–" : fmt(t)}</b>${e.final && e.final.total === best ? ' <span class="cf-pb">BEST</span>' : ""}</td></tr>`; }).join("")}
      </tbody></table></div>`;
  }

  /* ---- live scoring loop ------------------------------------------------------------ */
  async function refreshPoints() {
    const e = S.entry;
    if (!e || roundNo(e) !== -1 || !drafted(e).some((p) => gameState(p) !== "pre")) return;
    try {
      S.pts = await fetchPoints(e.season, e.week);
      S.ptsAt = Date.now();
      if (S.reveal == null && !S.summary && S.sel == null) render();
    } catch (err) { console.warn("live stats unavailable", err); }
  }
  const lockSig = () => drafted(S.entry).map((p) => gameState(p)).join();
  function schedule() {
    clearInterval(S.timer);
    S.timer = setInterval(() => {
      if (document.hidden || !S.entry || roundNo(S.entry) !== -1) return;
      if (drafted(S.entry).some((p) => gameState(p) === "live")) refreshPoints();
      else if (S.sel == null && !S.summary && lockSig() !== S.lockSig) render(); // a game kicking off locks its players
    }, 60e3);
  }

  /* ---- dispatch ------------------------------------------------------------------- */
  function render() {
    const e = S.entry;
    if (!e) intro();
    else if (roundNo(e) !== -1) draft();
    else team();
    history();
  }

  app.addEventListener("click", (ev) => {
    const t = ev.target, e = S.entry;
    if (!e) return;
    if (roundNo(e) !== -1 || S.reveal != null) {
      const c = t.closest(".cf-card");
      if (c) return select(+c.dataset.i);
      if (t.closest("#cf-lock")) return lockPick();
      if (t.closest("#cf-next")) return nextRound();
      return;
    }
    if (t.closest("#cf-sum-ok") || t.classList.contains("cf-modal")) return closeSummary();
    if (t.closest("#cf-auto")) { S.sel = null; autoSet(e); return rerenderTeam(); }
    if (t.closest("#cf-cancel")) { S.sel = null; return refreshSel(); }
    if (t.closest("#cf-cap")) { e.captain = S.capPop = e.lineup[S.sel]; S.sel = null; save(); return rerenderTeam(); }
    const slot = t.closest(".cf-slot");
    if (slot) {
      const s = slot.dataset.slot;
      if (S.sel && S.sel !== s && canSwap(e, S.sel, s)) { swap(e, S.sel, s); S.sel = null; return rerenderTeam(); }
      S.sel = S.sel === s ? null : s;
      refreshSel();
    }
  });
  document.addEventListener("keydown", (ev) => {
    const e = S.entry;
    if (!e || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (S.summary && (ev.key === "Escape" || ev.key === "Enter")) { closeSummary(); ev.preventDefault(); return; }
    if (roundNo(e) === -1 && S.reveal == null) { if (ev.key === "Escape" && S.sel) { S.sel = null; refreshSel(); } return; }
    if (/^[1-5]$/.test(ev.key)) { select(+ev.key - 1); ev.preventDefault(); }
    else if (ev.key === "Enter") { ev.preventDefault(); if (S.reveal != null) nextRound(); else lockPick(); }
  });

  async function init() {
    const d = await FT.getJSON("confidence.json");
    S.data = d;
    S.byId = new Map(FT.rows(d).map((p) => [p.id, p]));
    S.games = new Map(d.games.flatMap((g) => [[g.home, g], [g.away, g]]));
    $("#asof").textContent = `Games · ${d.season} · week ${d.week}`;
    $("#generated").textContent = `${FT.updated(d.generated)}.`;
    S.entry = store.weeks[wkKey(d.season, d.week)] || null;
    render();
    await finalize();
    await refreshPoints();
    history();
    schedule();
  }
  init().catch((err) => { console.error(err); app.innerHTML = '<p class="muted">Couldn\'t load this week\'s players. Try again in a bit.</p>'; });
})();

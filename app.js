/* Goals checklist PWA */
(function () {
  "use strict";

  const SUPABASE_URL = "https://rhnqgvzpyxtpkxbmslzr.supabase.co";
  const SUPABASE_KEY = "sb_publishable_xw3ZrLT0rgOEstMDqqo3Ig_KGZReXFx";
  const VAPID_PUBLIC_KEY = "BEw3UP2qnD4avda44OMi50p92CtiyuTBxGp92X_H7TZJj_tLzKApi3Kz-94ueCjL4hKDmsyBbQLftTdmQgJYQmU";
  const AREAS = ["Work", "Education", "Lifestyle", "Health", "Money", "Projects"];
  const LEVELS = [["overall", "Overall"], ["year", "Year"], ["month", "Month"], ["habit", "Habits"]];
  const STATUSES = [["not_started", "Not started"], ["in_progress", "In progress"], ["done", "Done"]];
  const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const CACHE_KEY = "goals-cache-v1";

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storage: window.localStorage,
      detectSessionInUrl: true,
    },
  });
  const root = document.getElementById("app");

  const state = {
    session: null,
    tab: localStorage.getItem("goals-tab") || "week",
    weekOffset: 0,
    goals: [],
    targets: [],
    checkins: [],
    settings: null,
    offline: false,
    loading: true,
  };

  // ---------- utils ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let toastTimer;
  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  const tz = () => (state.settings && state.settings.timezone) || "Pacific/Auckland";

  function localParts(zone, at) {
    const fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" });
    const p = {};
    for (const part of fmt.formatToParts(at || new Date())) p[part.type] = part.value;
    const dows = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return { y: +p.year, m: +p.month, d: +p.day, dow: dows[p.weekday] };
  }
  const iso = (dt) => dt.toISOString().slice(0, 10);
  function addDays(dateStr, n) {
    const dt = new Date(dateStr + "T00:00:00Z");
    dt.setUTCDate(dt.getUTCDate() + n);
    return iso(dt);
  }
  function currentWeekStart() {
    const p = localParts(tz());
    const dt = new Date(Date.UTC(p.y, p.m - 1, p.d));
    const back = (p.dow + 6) % 7;
    dt.setUTCDate(dt.getUTCDate() - back);
    return iso(dt);
  }
  function todayIndex() {
    const p = localParts(tz());
    return (p.dow + 6) % 7;
  }
  function fmtWeek(ws) {
    const a = new Date(ws + "T00:00:00Z");
    const b = new Date(addDays(ws, 6) + "T00:00:00Z");
    const f = (d) => d.toLocaleDateString("en-NZ", { day: "numeric", month: "short", timeZone: "UTC" });
    return f(a) + " – " + f(b);
  }
  function isoWeekLabel(ws) {
    const d = new Date(ws + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 3);
    const year = d.getUTCFullYear();
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const week = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
    return "W" + week;
  }

  // ---------- progress maths ----------
  function activeTargets() { return state.targets.filter((t) => t.active).sort((a, b) => a.sort_order - b.sort_order); }
  function doneCount(target, ws) {
    const rows = state.checkins.filter((c) => c.target_id === target.id && c.week_start === ws);
    if (target.kind === "daily") return rows.filter((c) => c.day !== null && c.amount > 0).length;
    const r = rows.find((c) => c.day === null);
    return r ? r.amount : 0;
  }
  function ratio(target, ws) { return Math.min(doneCount(target, ws), target.target_count) / target.target_count; }
  function met(target, ws) { return doneCount(target, ws) >= target.target_count; }
  function weekPct(ws, targets) {
    const ts = targets || activeTargets();
    if (!ts.length) return 0;
    return ts.reduce((s, t) => s + ratio(t, ws), 0) / ts.length;
  }
  function streaks(target) {
    const cur = currentWeekStart();
    const weeks = [];
    for (let i = 0; i < 104; i++) weeks.push(addDays(cur, -7 * i));
    // current streak: count back from this week if met, otherwise from last week
    let i = met(target, weeks[0]) ? 0 : 1;
    let current = 0;
    for (; i < weeks.length; i++) { if (met(target, weeks[i])) current++; else break; }
    let best = 0, run = 0;
    for (let j = weeks.length - 1; j >= 0; j--) {
      if (met(target, weeks[j])) { run++; best = Math.max(best, run); } else run = 0;
    }
    return { current, best };
  }

  // ---------- data ----------
  function saveCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ uid: state.session.user.id, goals: state.goals, targets: state.targets, checkins: state.checkins, settings: state.settings }));
    } catch (e) {}
  }
  function loadCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (c && state.session && c.uid === state.session.user.id) {
        state.goals = c.goals || []; state.targets = c.targets || []; state.checkins = c.checkins || []; state.settings = c.settings;
        return true;
      }
    } catch (e) {}
    return false;
  }

  async function loadAll() {
    const uid = state.session.user.id;
    try {
      let [g, t, c, s] = await Promise.all([
        sb.from("goals").select("*").order("sort_order"),
        sb.from("weekly_targets").select("*").order("sort_order"),
        sb.from("checkins").select("*"),
        sb.from("user_settings").select("*").eq("user_id", uid).maybeSingle(),
      ]);
      for (const r of [g, t, c, s]) if (r.error) throw r.error;
      if (!s.data) {
        const ins = await sb.from("user_settings").insert({ user_id: uid }).select().single();
        if (ins.error) throw ins.error;
        s = { data: ins.data };
      }
      state.goals = g.data; state.targets = t.data; state.checkins = c.data; state.settings = s.data;
      state.offline = false;
      if (!state.settings.seeded_at && state.goals.length === 0 && state.targets.length === 0) await seedDefaults();
      saveCache();
    } catch (e) {
      if (loadCache()) { state.offline = true; toast("Offline: showing last saved data"); }
      else { toast("Could not load your goals: " + (e.message || e)); }
    }
    state.loading = false;
  }

  async function seedDefaults() {
    const uid = state.session.user.id;
    const seed = window.GOALS_SEED;
    const rows = seed.goals.map((g, i) => ({ user_id: uid, title: g.title, notes: g.notes || null, level: g.level, area: g.area, sort_order: i }));
    const gi = await sb.from("goals").insert(rows).select();
    if (gi.error) { toast("Seeding failed: " + gi.error.message); return; }
    const idByKey = {};
    seed.goals.forEach((g, i) => { const row = gi.data.find((r) => r.title === g.title && r.level === g.level); if (row) idByKey[g.key] = row.id; });
    const trows = seed.targets.map((t, i) => ({ user_id: uid, name: t.name, target_count: t.target_count, kind: t.kind, area: t.area, goal_id: idByKey[t.goal] || null, sort_order: i }));
    const ti = await sb.from("weekly_targets").insert(trows).select();
    if (ti.error) { toast("Seeding failed: " + ti.error.message); return; }
    const up = await sb.from("user_settings").update({ seeded_at: new Date().toISOString() }).eq("user_id", uid).select().single();
    state.goals = gi.data; state.targets = ti.data;
    if (up.data) state.settings = up.data;
  }

  // ---------- rendering ----------
  function render() {
    if (!state.session) return renderLogin();
    if (state.loading) { root.innerHTML = '<div class="boot"><div class="spinner" aria-label="Loading"></div></div>'; return; }
    const views = { week: renderWeek, dashboard: renderDashboard, goals: renderGoals, settings: renderSettings };
    root.innerHTML = (views[state.tab] || renderWeek)() + navHtml();
    bindCommon();
  }

  function navHtml() {
    const tabs = [["week", "✓", "Week"], ["dashboard", "◔", "Dashboard"], ["goals", "◎", "Goals"], ["settings", "⚙", "Settings"]];
    return '<nav class="tabs" aria-label="Main"><div class="inner">' + tabs.map(([k, ico, label]) =>
      '<button data-tab="' + k + '"' + (state.tab === k ? ' aria-current="page"' : "") + '><span class="ico" aria-hidden="true">' + ico + '</span>' + label + "</button>").join("") + "</div></nav>";
  }

  function bindCommon() {
    root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
      state.tab = b.dataset.tab; localStorage.setItem("goals-tab", state.tab); window.scrollTo(0, 0); render();
    }));
  }

  function offlineBanner() { return state.offline ? '<div class="banner">You appear to be offline. Changes need a connection.</div>' : ""; }

  // ----- login -----
  function renderLogin(msg) {
    root.innerHTML = '<div class="login">' +
      '<img class="logo" src="./icon-192.png" alt="" />' +
      "<h1>Goals</h1>" +
      '<p class="muted">Your weekly targets and goals. Sign in with your email and password.</p>' +
      '<form id="login-form" class="card">' +
      '<label class="field">Email<input type="email" name="email" id="login-email" autocomplete="username" inputmode="email" autocapitalize="none" value="b.d.doogue@gmail.com" required /></label>' +
      '<label class="field">Password<input type="password" name="password" id="login-password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required /></label>' +
      '<label class="small muted" style="display:flex;align-items:center;gap:8px;margin:0 0 14px"><input type="checkbox" id="login-show" /> Show password</label>' +
      '<button class="btn primary" type="submit" id="login-signin" style="width:100%">Sign in</button>' +
      '<button class="btn" type="button" id="login-create" style="width:100%;margin-top:10px">Create account</button>' +
      '<p class="' + (msg ? "small" : "small muted") + '" id="login-msg" role="status" style="margin-bottom:0">' + esc(msg || "First time here? Choose a password of at least 8 characters and tap Create account.") + "</p>" +
      "</form></div>";

    const form = document.getElementById("login-form");
    const signIn = document.getElementById("login-signin");
    const create = document.getElementById("login-create");
    const passwordInput = document.getElementById("login-password");
    const message = document.getElementById("login-msg");
    let busy = false;
    document.getElementById("login-show").addEventListener("change", (e) => {
      passwordInput.type = e.target.checked ? "text" : "password";
    });

    async function submit(isNew) {
      if (busy || !form.reportValidity()) return;
      const email = document.getElementById("login-email").value.trim().toLowerCase();
      const password = passwordInput.value;
      if (isNew && password.length < 8) {
        message.className = "small";
        message.textContent = "Use a password with at least 8 characters.";
        return;
      }
      busy = true;
      signIn.disabled = true; create.disabled = true;
      const button = isNew ? create : signIn;
      const original = button.textContent;
      button.textContent = isNew ? "Creating account…" : "Signing in…";
      let problem = "";
      try {
        if (isNew) {
          const res = await fetch(SUPABASE_URL + "/functions/v1/goals-signup", {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
            body: JSON.stringify({ email, password }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) problem = data.error || "Could not create the account. Please try again.";
        }
        if (!problem) {
          const { data, error } = await sb.auth.signInWithPassword({ email, password });
          if (error) {
            if (isNew) problem = "Account created. Please sign in with your password.";
            else if (error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message)) problem = "Incorrect email or password.";
            else problem = "Could not sign in: " + error.message;
          } else if (data && data.session) {
            passwordInput.value = "";
            if (!state.session) await onSession(data.session);
          }
        }
      } catch (e) {
        problem = "Could not connect. Check your internet connection and try again.";
      }
      busy = false;
      signIn.disabled = false; create.disabled = false;
      button.textContent = original;
      if (problem) { message.className = "small"; message.textContent = problem; }
    }

    form.addEventListener("submit", (e) => { e.preventDefault(); submit(false); });
    create.addEventListener("click", () => submit(true));
  }

  // ----- week -----
  function renderWeek() {
    const ws = addDays(currentWeekStart(), 7 * state.weekOffset);
    const ts = activeTargets();
    const pct = Math.round(weekPct(ws, ts) * 100);
    const metN = ts.filter((t) => met(t, ws)).length;
    const title = state.weekOffset === 0 ? "This week" : state.weekOffset === -1 ? "Last week" : state.weekOffset === 1 ? "Next week" : "Week of";
    let html = '<header class="top"><div><h1>' + title + '</h1><div class="sub">' + fmtWeek(ws) + " · " + isoWeekLabel(ws) + "</div></div></header><main>";
    html += offlineBanner();
    html += '<section class="card"><div class="weeknav">' +
      '<button class="iconbtn" data-week="-1" aria-label="Previous week">‹</button>' +
      '<div class="label"><strong>' + metN + " of " + ts.length + ' targets met</strong><span class="small muted">' + pct + "% complete</span></div>" +
      '<button class="iconbtn" data-week="1" aria-label="Next week">›</button></div>' +
      '<div class="progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + pct + '%"></span></div></section>';
    html += '<section class="card">';
    if (!ts.length) html += '<p class="muted">No weekly targets yet. Add some in Settings.</p>';
    const tIdx = todayIndex();
    for (const t of ts) {
      const done = doneCount(t, ws);
      const isMet = done >= t.target_count;
      html += '<div class="target' + (isMet ? " met" : "") + '" data-target="' + t.id + '"><div class="row"><div class="name">' + esc(t.name) +
        '<div><span class="chip">' + esc(t.area) + "</span></div></div>" +
        '<div class="count">' + Math.min(done, t.target_count) + " / " + t.target_count + "</div></div>";
      if (t.kind === "daily") {
        html += '<div class="days">';
        for (let d = 0; d < 7; d++) {
          const on = state.checkins.some((c) => c.target_id === t.id && c.week_start === ws && c.day === d && c.amount > 0);
          const dayNum = new Date(addDays(ws, d) + "T00:00:00Z").getUTCDate();
          html += '<button class="day' + (on ? " on" : "") + (state.weekOffset === 0 && d === tIdx ? " today" : "") + '" data-day="' + d + '" aria-pressed="' + on + '" aria-label="' + DAY_LABELS[d] + " " + esc(t.name) + '"><span class="d">' + DAY_LABELS[d] + '</span><span class="n">' + dayNum + "</span></button>";
        }
        html += "</div>";
      } else {
        const pips = Math.max(t.target_count, Math.min(done, 12));
        html += '<div class="stepper"><button data-step="-1" aria-label="Decrease ' + esc(t.name) + '">−</button><div class="pips">';
        for (let i = 0; i < Math.min(pips, 12); i++) html += '<span class="pip' + (i < done ? " on" : "") + '"></span>';
        html += '</div><button data-step="1" aria-label="Increase ' + esc(t.name) + '">+</button></div>';
      }
      html += "</div>";
    }
    html += "</section></main>";
    setTimeout(bindWeek, 0);
    return html;
  }

  function bindWeek() {
    root.querySelectorAll("[data-week]").forEach((b) => b.addEventListener("click", () => { state.weekOffset += +b.dataset.week; render(); }));
    root.querySelectorAll(".target").forEach((el) => {
      const t = state.targets.find((x) => x.id === el.dataset.target);
      const ws = addDays(currentWeekStart(), 7 * state.weekOffset);
      el.querySelectorAll("[data-day]").forEach((b) => b.addEventListener("click", () => enqueue(t.id, () => toggleDay(t, ws, +b.dataset.day))));
      el.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => enqueue(t.id, () => stepCount(t, ws, +b.dataset.step))));
    });
  }

  // Serialise writes per target so fast taps don't race each other.
  const queues = {};
  function enqueue(key, fn) {
    const prev = queues[key] || Promise.resolve();
    const next = prev.then(fn, fn);
    queues[key] = next.catch(() => {});
    return next;
  }

  async function toggleDay(t, ws, day) {
    const uid = state.session.user.id;
    const existing = state.checkins.find((c) => c.target_id === t.id && c.week_start === ws && c.day === day);
    if (existing) {
      state.checkins = state.checkins.filter((c) => c !== existing);
      render();
      const { error } = await sb.from("checkins").delete().eq("id", existing.id);
      if (error) { state.checkins.push(existing); toast("Could not save: " + error.message); render(); return; }
    } else {
      const temp = { id: "tmp-" + Math.random(), user_id: uid, target_id: t.id, week_start: ws, day, amount: 1 };
      state.checkins.push(temp);
      render();
      const { data, error } = await sb.from("checkins").insert({ user_id: uid, target_id: t.id, week_start: ws, day, amount: 1 }).select().single();
      state.checkins = state.checkins.filter((c) => c !== temp);
      if (error) { toast("Could not save: " + error.message); render(); return; }
      state.checkins.push(data);
    }
    saveCache();
  }

  async function stepCount(t, ws, delta) {
    const uid = state.session.user.id;
    const existing = state.checkins.find((c) => c.target_id === t.id && c.week_start === ws && c.day === null);
    const prev = existing ? existing.amount : 0;
    const next = Math.max(0, Math.min(100, prev + delta));
    if (next === prev) return;
    if (existing) existing.amount = next; else state.checkins.push({ id: "tmp", user_id: uid, target_id: t.id, week_start: ws, day: null, amount: next });
    render();
    let res;
    if (existing && !String(existing.id).startsWith("tmp")) {
      res = await sb.from("checkins").update({ amount: next }).eq("id", existing.id).select().single();
    } else {
      state.checkins = state.checkins.filter((c) => !(c.target_id === t.id && c.week_start === ws && c.day === null));
      res = await sb.from("checkins").insert({ user_id: uid, target_id: t.id, week_start: ws, day: null, amount: next }).select().single();
    }
    if (res.error) {
      if (existing) existing.amount = prev; else state.checkins = state.checkins.filter((c) => !(c.target_id === t.id && c.week_start === ws && c.day === null));
      toast("Could not save: " + res.error.message);
    } else {
      state.checkins = state.checkins.filter((c) => !(c.target_id === t.id && c.week_start === ws && c.day === null));
      state.checkins.push(res.data);
    }
    saveCache();
    render();
  }

  // ----- dashboard -----
  function ringSvg(pct) {
    const r = 50, c = 2 * Math.PI * r;
    const off = c * (1 - pct);
    return '<svg class="ring" viewBox="0 0 120 120" role="img" aria-label="' + Math.round(pct * 100) + '% complete this week">' +
      '<circle class="track" cx="60" cy="60" r="' + r + '" fill="none" stroke-width="12"/>' +
      '<circle class="val" cx="60" cy="60" r="' + r + '" fill="none" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '" transform="rotate(-90 60 60)"/>' +
      '<text x="60" y="66" text-anchor="middle" font-size="24">' + Math.round(pct * 100) + "%</text></svg>";
  }

  function trendSvg(points) {
    const W = 340, H = 170, pl = 30, pr = 10, pt = 12, pb = 26;
    const iw = W - pl - pr, ih = H - pt - pb;
    const n = points.length;
    const bw = iw / n;
    let s = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Completion over the last 12 weeks">';
    [0, 0.5, 1].forEach((g) => {
      const y = pt + ih * (1 - g);
      s += '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '"/>';
      s += '<text class="axis" x="' + (pl - 6) + '" y="' + (y + 3) + '" text-anchor="end">' + Math.round(g * 100) + "</text>";
    });
    const xy = points.map((p, i) => [pl + bw * i + bw / 2, pt + ih * (1 - p.pct)]);
    points.forEach((p, i) => {
      const h = ih * p.pct;
      s += '<rect class="bar" x="' + (pl + bw * i + bw * 0.2).toFixed(1) + '" y="' + (pt + ih - h).toFixed(1) + '" width="' + (bw * 0.6).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3"><title>' + esc(p.label) + ": " + Math.round(p.pct * 100) + "%</title></rect>";
      if (i % 2 === 1 || i === n - 1) s += '<text class="axis" x="' + xy[i][0].toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(p.short) + "</text>";
    });
    s += '<polyline class="line" points="' + xy.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") + '"/>';
    xy.forEach((p) => { s += '<circle class="dot" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3"/>'; });
    return s + "</svg>";
  }

  function statusSelect(g) {
    return '<select class="status ' + g.status + '" data-status="' + g.id + '" aria-label="Status of ' + esc(g.title) + '">' +
      STATUSES.map(([v, l]) => '<option value="' + v + '"' + (g.status === v ? " selected" : "") + ">" + l + "</option>").join("") + "</select>";
  }

  function renderDashboard() {
    const cur = currentWeekStart();
    const ts = activeTargets();
    const pct = weekPct(cur, ts);
    const metN = ts.filter((t) => met(t, cur)).length;
    let html = '<header class="top"><div><h1>Dashboard</h1><div class="sub">' + fmtWeek(cur) + " · " + isoWeekLabel(cur) + "</div></div></header><main>";
    html += offlineBanner();
    html += '<section class="card hero">' + ringSvg(pct) + '<div class="stats"><div class="big">This week</div>' +
      '<div class="muted small">' + metN + " of " + ts.length + " weekly targets fully met</div>";
    const open = ts.filter((t) => !met(t, cur));
    html += open.length ? '<div class="small">Open: ' + open.map((t) => esc(t.name)).join(", ") + "</div>" : '<div class="small">All targets met 🎉</div>';
    html += "</div></section>";

    // by area
    html += '<section class="card"><h2>Completion by area<span class="hint">this week</span></h2><div class="bars">';
    for (const a of AREAS) {
      const at = ts.filter((t) => t.area === a);
      if (!at.length) { html += '<div class="bar"><div class="top"><span>' + a + '</span><span class="muted">no targets</span></div><div class="track"></div></div>'; continue; }
      const p = Math.round(weekPct(cur, at) * 100);
      html += '<div class="bar"><div class="top"><span>' + a + '</span><span class="muted">' + p + "%</span></div><div class=\"track\"><div class=\"fill\" style=\"width:" + p + '%"></div></div></div>';
    }
    html += "</div></section>";

    // streaks
    html += '<section class="card"><h2>Streaks<span class="hint">weeks in a row fully met</span></h2><table class="streaks"><thead><tr><th>Target</th><th>Current</th><th>Best</th></tr></thead><tbody>';
    for (const t of ts) {
      const s = streaks(t);
      html += "<tr><td>" + esc(t.name) + '<div><span class="chip">' + esc(t.area) + "</span></div></td><td>" + s.current + "</td><td>" + s.best + "</td></tr>";
    }
    html += "</tbody></table></section>";

    // trend
    const pts = [];
    for (let i = 11; i >= 0; i--) {
      const ws = addDays(cur, -7 * i);
      pts.push({ pct: weekPct(ws, ts), label: fmtWeek(ws), short: isoWeekLabel(ws) });
    }
    html += '<section class="card"><h2>12-week trend<span class="hint">% of weekly targets</span></h2>' + trendSvg(pts) + "</section>";

    // year & month goals
    for (const [lvl, label] of [["year", "Year goals"], ["month", "Month goals"]]) {
      const gs = state.goals.filter((g) => g.level === lvl).sort((a, b) => a.sort_order - b.sort_order);
      const done = gs.filter((g) => g.status === "done").length;
      html += '<section class="card goalsmini"><h2>' + label + '<span class="hint">' + done + " of " + gs.length + " done</span></h2>";
      if (!gs.length) html += '<p class="muted small">None yet.</p>';
      for (const g of gs) {
        html += '<div class="goal"><div class="body"><div class="title">' + esc(g.title) + '</div><div><span class="chip">' + esc(g.area) + "</span></div></div>" + statusSelect(g) + "</div>";
      }
      html += "</section>";
    }
    html += "</main>";
    setTimeout(bindStatus, 0);
    return html;
  }

  function bindStatus() {
    root.querySelectorAll("[data-status]").forEach((sel) => sel.addEventListener("change", async () => {
      const g = state.goals.find((x) => x.id === sel.dataset.status);
      const prev = g.status;
      g.status = sel.value;
      const { error } = await sb.from("goals").update({ status: sel.value }).eq("id", g.id);
      if (error) { g.status = prev; toast("Could not save: " + error.message); }
      saveCache();
      render();
    }));
  }

  // ----- goals -----
  function renderGoals() {
    let html = '<header class="top"><div><h1>Goals</h1><div class="sub">Overall, habits, year and month</div></div></header><main>';
    html += offlineBanner();
    for (const [lvl, label] of LEVELS) {
      const gs = state.goals.filter((g) => g.level === lvl).sort((a, b) => a.sort_order - b.sort_order);
      html += '<section class="card"><div class="section-head"><h2>' + label + '</h2><button class="btn small" data-add-goal="' + lvl + '">+ Add</button></div>';
      if (!gs.length) html += '<p class="muted small">Nothing here yet.</p>';
      for (const g of gs) {
        html += '<div class="goal"><div class="body" data-edit-goal="' + g.id + '" role="button" tabindex="0"><div class="title">' + esc(g.title) + "</div>" +
          (g.notes ? '<div class="notes">' + esc(g.notes) + "</div>" : "") + '<div><span class="chip">' + esc(g.area) + "</span></div></div>" +
          (lvl === "habit" || lvl === "overall" ? "" : statusSelect(g)) + "</div>";
      }
      html += "</section>";
    }
    html += "</main>";
    setTimeout(() => {
      bindStatus();
      root.querySelectorAll("[data-add-goal]").forEach((b) => b.addEventListener("click", () => goalDialog(null, b.dataset.addGoal)));
      root.querySelectorAll("[data-edit-goal]").forEach((b) => b.addEventListener("click", () => goalDialog(state.goals.find((g) => g.id === b.dataset.editGoal))));
    }, 0);
    return html;
  }

  function areaOptions(sel) { return AREAS.map((a) => '<option' + (a === sel ? " selected" : "") + ">" + a + "</option>").join(""); }

  function openDialog(inner) {
    let d = document.getElementById("dlg");
    if (d) d.remove();
    d = document.createElement("dialog");
    d.id = "dlg";
    d.innerHTML = inner;
    document.body.appendChild(d);
    d.showModal();
    d.addEventListener("close", () => d.remove());
    return d;
  }

  function goalDialog(g, level) {
    const isNew = !g;
    g = g || { title: "", notes: "", level: level || "month", area: "Projects", status: "not_started" };
    const d = openDialog('<form method="dialog" id="goal-form"><h3>' + (isNew ? "New goal" : "Edit goal") + "</h3>" +
      '<label class="field">Goal<textarea name="title" required maxlength="300">' + esc(g.title) + "</textarea></label>" +
      '<label class="field">Notes<input type="text" name="notes" maxlength="2000" value="' + esc(g.notes || "") + '" /></label>' +
      '<label class="field">Level<select name="level">' + LEVELS.map(([v, l]) => '<option value="' + v + '"' + (v === g.level ? " selected" : "") + ">" + l + "</option>").join("") + "</select></label>" +
      '<label class="field">Area<select name="area">' + areaOptions(g.area) + "</select></label>" +
      '<label class="field">Status<select name="status">' + STATUSES.map(([v, l]) => '<option value="' + v + '"' + (v === g.status ? " selected" : "") + ">" + l + "</option>").join("") + "</select></label>" +
      '<div class="actions">' + (isNew ? "<span></span>" : '<button class="btn danger" type="button" id="goal-del">Delete</button>') +
      '<span class="btnrow"><button class="btn" type="button" id="goal-cancel">Cancel</button><button class="btn primary" value="save">Save</button></span></div></form>');
    d.querySelector("#goal-cancel").onclick = () => d.close();
    const del = d.querySelector("#goal-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this goal?")) return;
      const { error } = await sb.from("goals").delete().eq("id", g.id);
      if (error) return toast("Could not delete: " + error.message);
      state.goals = state.goals.filter((x) => x.id !== g.id);
      d.close(); saveCache(); render();
    };
    d.querySelector("#goal-form").addEventListener("submit", async (e) => {
      const f = new FormData(e.target);
      const row = { title: String(f.get("title")).trim(), notes: String(f.get("notes")).trim() || null, level: f.get("level"), area: f.get("area"), status: f.get("status") };
      if (!row.title) return;
      if (isNew) {
        row.user_id = state.session.user.id;
        row.sort_order = state.goals.length;
        const { data, error } = await sb.from("goals").insert(row).select().single();
        if (error) return toast("Could not save: " + error.message);
        state.goals.push(data);
      } else {
        const { data, error } = await sb.from("goals").update(row).eq("id", g.id).select().single();
        if (error) return toast("Could not save: " + error.message);
        Object.assign(g, data);
      }
      saveCache(); render();
    });
  }

  // ----- settings -----
  function renderSettings() {
    const s = state.settings || {};
    const reminders = Array.isArray(s.reminders) ? s.reminders : [];
    let html = '<header class="top"><div><h1>Settings</h1><div class="sub">' + esc(state.session.user.email || "") + "</div></div></header><main>";
    html += offlineBanner();
    html += '<section class="card"><h2>Reminders</h2>' +
      '<label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="rem-enabled"' + (s.reminders_enabled ? " checked" : "") + ' /> Send reminders about unmet weekly targets</label>' +
      '<label class="field">Time zone<input type="text" id="rem-tz" list="tzlist" value="' + esc(s.timezone || "Pacific/Auckland") + '" /><datalist id="tzlist"><option>Pacific/Auckland</option><option>Asia/Colombo</option><option>Australia/Sydney</option><option>UTC</option></datalist></label>' +
      '<div id="rem-list">' + reminders.map((r, i) => reminderRow(r, i)).join("") + "</div>" +
      '<div class="btnrow"><button class="btn small" id="rem-add">+ Add reminder</button><button class="btn small primary" id="rem-save">Save reminders</button></div>' +
      '<p class="small muted">Reminders are checked hourly, so they arrive within the hour you pick. Sri Lanka is Asia/Colombo (UTC+5:30).</p></section>';

    html += '<section class="card"><h2>Notifications on this device</h2><p class="small muted" id="push-status">Checking…</p>' +
      '<div class="btnrow"><button class="btn primary" id="push-enable">Enable notifications</button><button class="btn" id="push-test">Send test notification</button><button class="btn" id="push-disable">Turn off</button></div>' +
      '<p class="small muted">On Android, install the app first (Chrome menu → Add to Home screen), then open it from the home screen to allow notifications.</p></section>';

    html += '<section class="card"><div class="section-head"><h2>Weekly targets</h2><button class="btn small" id="target-add">+ Add</button></div>';
    const all = state.targets.slice().sort((a, b) => a.sort_order - b.sort_order);
    for (const t of all) {
      html += '<div class="goal"><div class="body" data-edit-target="' + t.id + '" role="button" tabindex="0"><div class="title">' + esc(t.name) + (t.active ? "" : ' <span class="muted small">(paused)</span>') + "</div>" +
        '<div class="notes">' + t.target_count + "× per week · " + (t.kind === "daily" ? "daily ticks" : "counter") + '</div><div><span class="chip">' + esc(t.area) + "</span></div></div></div>";
    }
    html += "</section>";
    html += '<section class="card"><h2>Account</h2><button class="btn" id="signout">Sign out</button></section>';
    html += '<section class="card"><p class="small muted" style="margin:0">Install: in Chrome, open the menu and choose “Add to Home screen” or “Install app”.</p></section>';
    html += "</main>";
    setTimeout(bindSettings, 0);
    return html;
  }

  function reminderRow(r, i) {
    const time = String(r.hour).padStart(2, "0") + ":" + String(r.minute || 0).padStart(2, "0");
    return '<div class="reminder" data-rem="' + i + '"><select aria-label="Day">' + DOW.map((d, k) => '<option value="' + k + '"' + (Number(r.dow) === k ? " selected" : "") + ">" + d + "</option>").join("") +
      '</select><input type="time" aria-label="Time" value="' + time + '" step="3600" /><button class="iconbtn" data-rem-del="' + i + '" aria-label="Remove reminder">×</button></div>';
  }

  function bindSettings() {
    let reminders = JSON.parse(JSON.stringify((state.settings && state.settings.reminders) || []));
    const list = document.getElementById("rem-list");
    const redraw = () => { list.innerHTML = reminders.map((r, i) => reminderRow(r, i)).join(""); bindDel(); };
    const collect = () => {
      reminders = Array.from(list.querySelectorAll(".reminder")).map((el) => {
        const [h, m] = (el.querySelector("input").value || "19:00").split(":").map(Number);
        return { dow: +el.querySelector("select").value, hour: h, minute: m || 0 };
      });
    };
    const bindDel = () => list.querySelectorAll("[data-rem-del]").forEach((b) => b.addEventListener("click", () => { collect(); reminders.splice(+b.dataset.remDel, 1); redraw(); }));
    bindDel();
    document.getElementById("rem-add").onclick = () => { collect(); reminders.push({ dow: 1, hour: 19, minute: 0 }); redraw(); };
    document.getElementById("rem-save").onclick = async () => {
      collect();
      const zone = document.getElementById("rem-tz").value.trim() || "Pacific/Auckland";
      try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); } catch (e) { return toast("Unknown time zone: " + zone); }
      const patch = { reminders, timezone: zone, reminders_enabled: document.getElementById("rem-enabled").checked };
      const { data, error } = await sb.from("user_settings").update(patch).eq("user_id", state.session.user.id).select().single();
      if (error) return toast("Could not save: " + error.message);
      state.settings = data; saveCache(); toast("Reminders saved"); render();
    };
    document.getElementById("target-add").onclick = () => targetDialog(null);
    root.querySelectorAll("[data-edit-target]").forEach((b) => b.addEventListener("click", () => targetDialog(state.targets.find((t) => t.id === b.dataset.editTarget))));
    document.getElementById("signout").onclick = async () => { await sb.auth.signOut(); localStorage.removeItem(CACHE_KEY); };
    document.getElementById("push-enable").onclick = enablePush;
    document.getElementById("push-test").onclick = testPush;
    document.getElementById("push-disable").onclick = disablePush;
    updatePushStatus();
  }

  function targetDialog(t) {
    const isNew = !t;
    t = t || { name: "", target_count: 1, kind: "count", area: "Projects", goal_id: null, active: true };
    const goalOpts = '<option value="">None</option>' + state.goals.slice().sort((a, b) => a.sort_order - b.sort_order).map((g) => '<option value="' + g.id + '"' + (g.id === t.goal_id ? " selected" : "") + ">" + esc(g.title.slice(0, 60)) + "</option>").join("");
    const d = openDialog('<form method="dialog" id="target-form"><h3>' + (isNew ? "New weekly target" : "Edit weekly target") + "</h3>" +
      '<label class="field">Name<input type="text" name="name" required maxlength="200" value="' + esc(t.name) + '" /></label>' +
      '<label class="field">Times per week<input type="number" name="target_count" min="1" max="50" value="' + t.target_count + '" /></label>' +
      '<label class="field">Tracking<select name="kind"><option value="count"' + (t.kind === "count" ? " selected" : "") + '>Counter (+/−)</option><option value="daily"' + (t.kind === "daily" ? " selected" : "") + ">Daily ticks (Mon–Sun)</option></select></label>" +
      '<label class="field">Area<select name="area">' + areaOptions(t.area) + "</select></label>" +
      '<label class="field">Linked goal<select name="goal_id">' + goalOpts + "</select></label>" +
      '<label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="active"' + (t.active ? " checked" : "") + " /> Active</label>" +
      '<div class="actions">' + (isNew ? "<span></span>" : '<button class="btn danger" type="button" id="t-del">Delete</button>') +
      '<span class="btnrow"><button class="btn" type="button" id="t-cancel">Cancel</button><button class="btn primary">Save</button></span></div></form>');
    d.querySelector("#t-cancel").onclick = () => d.close();
    const del = d.querySelector("#t-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this target and its check-ins?")) return;
      const { error } = await sb.from("weekly_targets").delete().eq("id", t.id);
      if (error) return toast("Could not delete: " + error.message);
      state.targets = state.targets.filter((x) => x.id !== t.id);
      state.checkins = state.checkins.filter((c) => c.target_id !== t.id);
      d.close(); saveCache(); render();
    };
    d.querySelector("#target-form").addEventListener("submit", async (e) => {
      const f = new FormData(e.target);
      const row = { name: String(f.get("name")).trim(), target_count: Math.max(1, Math.min(50, +f.get("target_count") || 1)), kind: f.get("kind"), area: f.get("area"), goal_id: f.get("goal_id") || null, active: f.get("active") === "on" };
      if (!row.name) return;
      if (isNew) {
        row.user_id = state.session.user.id; row.sort_order = state.targets.length;
        const { data, error } = await sb.from("weekly_targets").insert(row).select().single();
        if (error) return toast("Could not save: " + error.message);
        state.targets.push(data);
      } else {
        const { data, error } = await sb.from("weekly_targets").update(row).eq("id", t.id).select().single();
        if (error) return toast("Could not save: " + error.message);
        Object.assign(t, data);
      }
      saveCache(); render();
    });
  }

  // ----- push -----
  function b64ToUint8(base64) {
    const padding = "=".repeat((4 - (base64.length % 4)) % 4);
    const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(b64);
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  }
  const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  async function updatePushStatus() {
    const el = document.getElementById("push-status");
    if (!el) return;
    if (!pushSupported()) { el.textContent = "Push notifications are not supported in this browser."; return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    el.textContent = sub ? "Notifications are on for this device." : (Notification.permission === "denied" ? "Notifications are blocked. Allow them in the browser's site settings." : "Notifications are off for this device.");
  }

  async function enablePush() {
    if (!pushSupported()) return toast("Push not supported here");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return toast("Notification permission not granted");
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(VAPID_PUBLIC_KEY) });
      const j = sub.toJSON();
      const { error } = await sb.from("push_subscriptions").upsert({ user_id: state.session.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 300) }, { onConflict: "endpoint" });
      if (error) return toast("Could not save subscription: " + error.message);
      toast("Notifications enabled");
    } catch (e) { toast("Could not enable: " + (e.message || e)); }
    updatePushStatus();
  }

  async function disablePush() {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
      toast("Notifications off on this device");
    } catch (e) { toast("Could not turn off: " + (e.message || e)); }
    updatePushStatus();
  }

  async function testPush() {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) { await enablePush(); }
      const { data, error } = await sb.functions.invoke("goals-reminders", { body: { mode: "test" } });
      if (error) return toast("Test failed: " + error.message);
      if (!data || !data.sent) return toast("No notification sent" + (data && data.errors && data.errors.length ? " (" + data.errors.join(", ") + ")" : data && data.subscriptions === 0 ? ": enable notifications first" : ""));
      toast("Test notification sent to " + data.sent + " device" + (data.sent === 1 ? "" : "s"));
    } catch (e) { toast("Test failed: " + (e.message || e)); }
  }

  // ---------- boot ----------
  async function onSession(session) {
    const wasSignedIn = !!state.session;
    state.session = session;
    if (session && !wasSignedIn) { state.loading = true; render(); await loadAll(); }
    if (!session) { state.goals = []; state.targets = []; state.checkins = []; }
    render();
  }

  sb.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") { state.session = null; render(); return; }
    if (session && (!state.session || state.session.user.id !== session.user.id)) onSession(session);
    else if (session) state.session = session;
  });

  sb.auth.getSession().then(({ data }) => onSession(data.session));

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
  }

  window.goalsApp = { state, render, streaks, weekPct, currentWeekStart };
})();

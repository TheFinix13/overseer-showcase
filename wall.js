/* Overseer monitor wall. The Overseer is a scope across the top; the agents sit in the three whiteboard groups
   (1 the loop, 2 money, 3 career), each with its own pulse strip drawn from its real run history.
   No orb, no radar: a strip with no data is a dashed flatline marked NO SIGNAL. Real data only (look/data.json). */
(function () {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = n => n == null ? "n/a" : Number(n).toLocaleString("en-GB");
  const dur = m => m == null ? "n/a" : m < 90 ? Math.round(m) + " min" : m < 2880 ? (m / 60).toFixed(1) + " h" : (m / 1440).toFixed(1) + " days";
  const SCOL = { ok: "#3aa89c", warn: "#c4a35a", bad: "#d4707f", none: "#64748b" };
  let D = null, sceneKey = null, sel = 0;
  const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  /* whiteboard groups: AI splits into [Overseer, Reels, Brain Box, Raphael], [Trading, Portfolio, Dividend], [Job, PhD] */
  const GROUPS = [
    { id: 1, name: "The loop", sub: "Reels → Brain Box → Raphael · the part that is live", keys: ["reels", "brainbox", "raphael"] },
    { id: 2, name: "Money", sub: "Trading → Portfolio → Dividend · research runs; the rest waits", keys: ["trading", "portfolio", "dividend"] },
    { id: 3, name: "Career", sub: "Job · PhD · on the whiteboard, not watched yet", keys: ["job", "phd"] },
  ];
  const DEPTS = {
    overseer: { k: "overseer", n: "00", name: "Overseer", c: "--c-ov", projects: ["m3-watch", "m3-host", "sync", "repo-hygiene"], exclude: ["git_multi_pair_trading_agent", "git_multi_broker"] },
    reels: { k: "reels", n: "01", name: "Reels", c: "--c-reels", projects: ["reel-loop", "overwatch-bridge"] },
    brainbox: { k: "brainbox", n: "02", name: "Brain Box", c: "--c-bb", projects: ["brain-box"] },
    raphael: { k: "raphael", n: "03", name: "Raphael", c: "--c-rap", projects: ["raphael"] },
    trading: { k: "trading", n: "04", name: "Trading", c: "--c-tr", projects: ["trading-research"], only: { "trading-agents": ["mpta_state_age"], "repo-hygiene": ["git_multi_pair_trading_agent", "git_finance_research_experiments"] }, stamp: "RESEARCH ONLY · NO LIVE TRADING", stampCls: "nm" },
    portfolio: { k: "portfolio", n: "05", name: "Portfolio", c: "--c-pf", only: { "trading-agents": ["hub_http"], "repo-hygiene": ["git_multi_broker"] }, dim: true, stamp: "NOT BUILT" },
    dividend: { k: "dividend", n: "06", name: "Dividend", c: "--c-dv", projects: [], dim: true, stamp: "NOT BUILT" },
    job: { k: "job", n: "07", name: "Job", c: "--c-sy", projects: [], dim: true, stamp: "NOT WATCHED" },
    phd: { k: "phd", n: "08", name: "PhD", c: "--c-bb", projects: [], dim: true, stamp: "NOT WATCHED" },
  };
  const BLURB = {
    overseer: "The watcher of everything: the laptop checks the M3 and its checker, the M3 checks its own restarts, and two checks ask whether the Macs are level and whether any work exists only as unsaved files.",
    reels: "Collects saved reels, checks the evidence, gates them, adopts ideas. Runs on the M3. Collection is paused on purpose since Instagram asked for a login.",
    brainbox: "Fiyin's knowledge base (school, life, work) and the Jarvis City that shows it. Served from the M3 over Tailscale.",
    raphael: "The assistant that turns the Brain Box into daily action. Only its two jobs and its lessons file are watched.",
    trading: "The trading research programme: pre-registered trials, sealed validation data, a second model reviewing each step. Research and demo only; the Overseer never trades.",
    portfolio: "The multi-broker portfolio hub. Waiting on the Bamboo live API before its first end-to-end walkthrough. Only whether it answers and whether its work is saved are measured.",
    dividend: "Third node of the money group. Nothing is built or measured here.",
    job: "On the whiteboard under AI, not watched yet.", phd: "On the whiteboard under AI, not watched yet.",
  };
  const st = c => c.ok == null ? "none" : c.ok ? "ok" : (c.alert && c.say ? "bad" : "warn");
  function checksOf(d) {
    const out = [];
    (d.projects || []).forEach(p => D.projects[p] && D.projects[p].checks.forEach(c => { if (!(d.exclude || []).includes(c.id)) out.push(Object.assign({ project: p }, c)); }));
    for (const p in (d.only || {})) D.projects[p] && D.projects[p].checks.forEach(c => { if (d.only[p].includes(c.id)) out.push(Object.assign({ project: p }, c)); });
    return out;
  }
  const state = cs => { let s = null; for (const c of cs) { const x = st(c); if (x === "bad") return "bad"; if (x === "warn") s = "warn"; else if (x === "ok" && !s) s = "ok"; } return s || "none"; };
  const chk = (p, i) => D.projects[p] && D.projects[p].checks.find(c => c.id === i);
  const H = () => D.health || {}, A = () => D.applications || {};
  function val(c) {
    if (c.ok == null) return "n/m"; const m = /newest file (\d+) min old/.exec(c.detail || ""); if (m) return dur(+m[1]);
    if (c.id === "m3_login" || c.id === "m3_restart") return c.ok ? "ok" : "no";
    if (c.value === 1 || c.value === 0) return c.ok ? "ok" : "no"; return c.shown;
  }

  /* ---------- pulse: share of a part's checks passing, per hour, from the overseer's own run history ---------- */
  function pulse(d) {
    const keys = checksOf(d).map(c => c.project + "/" + c.id), buckets = {};
    keys.forEach(k => (D.series.okhist[k] || []).forEach(([ts, ok]) => { const b = Math.floor(ts / 3600); (buckets[b] = buckets[b] || [0, 0]); buckets[b][0] += ok; buckets[b][1]++; }));
    return Object.keys(buckets).map(Number).sort((a, b) => a - b).map(b => [b * 3600, buckets[b][0] / buckets[b][1]]);
  }
  function drawPulse(cv, pts, col, o) {
    o = o || {}; const ctx = cv.getContext("2d"), dpr = devicePixelRatio || 1, W = cv.clientWidth, Hh = cv.clientHeight; cv.width = W * dpr; cv.height = Hh * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t1 = D.generated, t0 = D.series.uptime.length ? new Date(D.series.uptime[0].date + "T00:00:00").getTime() / 1000 : t1 - 86400 * 9, padT = o.big ? 24 : 10, padB = o.big ? 28 : 8, X = t => 4 + (t - t0) / (t1 - t0) * (W - 8), Y = r => padT + (1 - r) * (Hh - padT - padB);
    let head = 0;
    function frame() {
      if (!cv.isConnected) return; ctx.clearRect(0, 0, W, Hh);
      ctx.strokeStyle = "#ffffff10"; ctx.lineWidth = 1; [0, .5, 1].forEach(r => { ctx.beginPath(); ctx.moveTo(0, Y(r)); ctx.lineTo(W, Y(r)); ctx.stroke(); });
      if (o.big) { ctx.fillStyle = "#5f6b7c"; ctx.font = "400 11px JetBrains Mono,monospace"; ctx.textAlign = "center"; D.series.uptime.forEach(u => { const d0 = new Date(u.date + "T00:00:00").getTime() / 1000; ctx.fillText(u.date.slice(5), X(d0 + 43200), Hh - 8); ctx.strokeStyle = "#ffffff0c"; ctx.beginPath(); ctx.moveTo(X(d0), padT); ctx.lineTo(X(d0), Hh - padB); ctx.stroke(); }); ctx.textAlign = "left"; ctx.fillText("100% passing", 6, Y(1) - 6); ctx.fillText("0%", 6, Y(0) - 4); }
      if (!pts.length) { ctx.setLineDash([4, 6]); ctx.strokeStyle = "#64748b"; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(6, Hh / 2); ctx.lineTo(W - 6, Hh / 2); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = "#7b8798"; ctx.font = "500 11px JetBrains Mono,monospace"; ctx.textAlign = "center"; ctx.fillText("NO SIGNAL", W / 2, Hh / 2 - 8); return; }
      ctx.lineWidth = o.big ? 2 : 1.6; let prev = null; const gaps = []; ctx.strokeStyle = col; ctx.beginPath();
      pts.forEach(([t, r]) => { const x = X(t), y = Y(r); if (!prev) ctx.moveTo(x, y); else if (t - prev[0] > 3 * 3600 + 60) { gaps.push([prev, [t, r]]); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y); } else { ctx.lineTo(x, Y(prev[1])); ctx.lineTo(x, y); } prev = [t, r]; });
      ctx.stroke();
      ctx.setLineDash([2, 5]); ctx.strokeStyle = "#64748b"; gaps.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(X(a[0]), Y(a[1])); ctx.lineTo(X(b[0]), Y(b[1])); ctx.stroke(); if (o.big && X(b[0]) - X(a[0]) > 80) { ctx.fillStyle = "#7b8798"; ctx.font = "400 10.5px JetBrains Mono,monospace"; ctx.textAlign = "center"; ctx.fillText("no run recorded", (X(a[0]) + X(b[0])) / 2, Y(a[1]) - 8); } }); ctx.setLineDash([]);
      (o.marks || []).forEach(m => { const x = X(m.ts); if (x < 0 || x > W) return; ctx.strokeStyle = m.col; ctx.globalAlpha = .75; ctx.beginPath(); ctx.moveTo(x, padT - 6); ctx.lineTo(x, Hh - padB); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = m.col; ctx.beginPath(); ctx.arc(x, padT - 6, 3, 0, 6.283); ctx.fill(); });
      const last = pts[pts.length - 1]; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(last[0]), Y(last[1]), 3.4, 0, 6.283); ctx.fill();
      const sx = (head % (W + 60)) - 30, g = ctx.createLinearGradient(sx - 40, 0, sx, 0); g.addColorStop(0, col + "00"); g.addColorStop(1, col + "55"); ctx.fillStyle = g; ctx.fillRect(sx - 40, padT - 4, 40, Hh - padT - padB + 8);
      head += reduce ? 0 : 1.6; if (!reduce && !document.hidden) requestAnimationFrame(frame); else if (!reduce) setTimeout(frame, 500);
    }
    frame();
  }

  /* ---------- card bodies ---------- */
  const tile = (n, l) => '<div class="tile"><div class="n' + (typeof n === "number" ? "" : " txt") + '" data-count="' + (typeof n === "number" ? n : "") + '">' + (typeof n === "number" ? "0" : esc(n)) + '</div><div class="l">' + esc(l) + "</div></div>";
  function bar(label, pct, goal, shown, range) { return '<div class="bar"><span>' + esc(label) + "</span><b>" + esc(shown) + '</b><div class="tr"><i data-w="' + Math.max(0, Math.min(100, pct || 0)) + '" style="width:0"></i>' + (goal ? '<u style="left:' + goal + '%" title="goal ' + goal + '%"></u>' : "") + "</div>" + (range ? '<span class="rg">' + esc(range) + "</span>" : "") + "</div>"; }
  const row = (s, a, v) => '<div class="rw"><span class="d ' + s + '"></span><span>' + esc(a) + '</span><span class="v">' + esc(v) + "</span></div>";
  function body(d) {
    const h = H(), a = A(), cs = checksOf(d);
    if (d.k === "reels") {
      const au = chk("reel-loop", "audit_80"), li = chk("reel-loop", "links_95"), hg = chk("reel-loop", "hand_gate"), rg = D.series.ranges || {};
      const rr = k => rg[k] && rg[k].ci ? "range " + rg[k].ci[0] + "–" + rg[k].ci[1] + "% (n=" + rg[k].n + ")" : "";
      return '<div class="tiles">' + tile(h.library, "reels") + tile(h.adopt, "adopted") + tile(h.tried, "tried") + '</div><div class="bars">' +
        bar("Blind audit agrees", parseFloat(au && au.shown), 80, au ? au.shown : "n/a", rr("audit_80")) + bar("Sources still alive", parseFloat(li && li.shown), 95, li ? li.shown : "n/a", rr("links_95")) + bar("Gate agrees with hand-judged", parseFloat(hg && hg.shown), null, hg ? hg.shown : "n/a", rr("hand_gate")) + "</div>";
    }
    if (d.k === "brainbox") { const n = i => (chk("brain-box", i) || {}).value; return '<div class="tiles">' + tile(n("notes_school"), "school notes") + tile(n("notes_life"), "life notes") + tile(n("notes_work"), "work notes") + '</div><div class="rows">' + cs.filter(c => !/^notes_/.test(c.id)).map(c => row(st(c), c.label, val(c))).join("") + "</div>"; }
    if (d.k === "raphael") { const les = chk("raphael", "lessons_age"); return '<div class="tiles">' + tile(a.worked, "worked") + tile(a.failed, "failed") + tile(les && les.value != null ? dur(les.value) : "n/a", "lessons age") + '</div><div class="rows">' + cs.map(c => row(st(c), c.label, val(c))).join("") + "</div>"; }
    if (d.k === "trading") { const t = ['trials_r1','trials_r2','trials_r3','trials_r4'].map(i => (chk('trading-research', i) || {}).value || 0), sum = t.reduce((a, b) => a + b, 0), sealed = chk('trading-research', 'val_sealed'); return '<div class="tiles">' + tile(sum, 'trials registered') + tile(4, 'research streams') + tile(sealed && sealed.ok ? 'sealed' : 'open', 'validation span') + '</div><div class="rows">' + cs.filter(c => !/^trials_/.test(c.id)).map(c => row(st(c) === 'bad' ? 'warn' : st(c), c.label, val(c))).join('') + '</div>'; }
    if (d.k === "job" || d.k === "phd" || d.k === "dividend") return '<p class="note2">' + (d.k === "dividend" ? "Nothing built or measured yet." : "On the whiteboard, not watched yet.") + "</p>";
    return '<div class="rows">' + (cs.length ? cs.map(c => row(st(c) === "bad" ? "warn" : st(c), c.label, val(c))).join("") : '<p class="note2">Nothing measured yet.</p>') + "</div>";
  }
  function card(d) {
    const cs = checksOf(d), s = cs.length ? state(cs) : "none", ok = cs.filter(c => c.ok === true).length, pts = pulse(d);
    const b = document.createElement("button"); b.className = "dept" + (d.dim ? " dim" : ""); b.style.setProperty("--c", "var(" + d.c + ")"); b.dataset.k = d.k;
    b.innerHTML = '<div class="dh"><span class="dn">' + d.n + '</span><span class="dt">' + esc(d.name) + '</span><span class="sp"></span><span class="dc"><span class="d ' + s + '"></span>' + (cs.length ? ok + "/" + cs.length : "n/m") + "</span></div>" + body(d) +
      '<div class="pl2"><canvas class="pulse"></canvas><div class="plc"><span>PULSE</span><span>' + (pts.length ? Math.round(pts[pts.length - 1][1] * 100) + "% now" : "NO SIGNAL") + "</span></div></div>" + (d.stamp ? '<div class="stamp' + (d.stamp !== "NOT BUILT" ? " nm" : "") + '">' + d.stamp + "</div>" : "") + (d.k === "reels" ? '<div class="stamp pause">COLLECTOR PAUSED ON PURPOSE</div>' : "");
    b.onclick = () => openScene(d.k, b); b._pts = pts; b._d = d; return b;
  }

  /* ---------- page ---------- */
  function flowPill(g, i) {
    const h = H(), t = g === 1 ? [h.library != null ? fmt(h.library) + " reels → " + fmt(h.adopt) + " adopted" : "n/a", "no flow counter yet"][i] : "not built";
    return '<div class="fl f' + i + (g === 2 || i === 1 ? " dead" : "") + '"><span>' + esc(t) + "</span></div>";
  }
  function mount(data) {
    D = data; const root = document.getElementById("mapwrap"), c = D.overall.counts, m3 = D.sources.find(s => s.id === "m3") || {};
    root.innerHTML = '<div class="maptitle"><small>OVERSEER · THE WATCHER OF EVERYTHING</small><h2>The Overseer <em>Wall</em></h2></div>' +
      '<div class="mapstat"><span><b>' + (D.open.length ? D.open.length + " need you" : "Nothing needs you") + ".</b></span><span><b>" + c.pass + "</b> of " + (c.pass + c.fail) + " checks passing</span><span><b>" + D.totals.heals_ok + "</b> fixed by itself</span><span><b>" + fmt(D.totals.runs) + "</b> runs watched</span><span>M3 data <b>" + dur(m3.age_min) + "</b> old</span></div>";
    const ov = DEPTS.overseer, w = document.createElement("section"); w.className = "watcher"; w.style.setProperty("--c", "var(--c-ov)");
    w.innerHTML = '<div class="gh"><span class="gn">OVERSEER</span><span class="gs">Watches every group below. One scope for everything it can measure; click it for its own checks.</span></div><button class="scope" data-k="overseer"><canvas></canvas></button>' +
      '<div class="duty">' + [["m3-watch", "Who watches the watcher"], ["m3-host", "M3 restarts"], ["sync", "Macs level"], ["repo-hygiene", "Unsaved work"]].map(([p, l]) => { const pr = D.projects[p], cs = pr ? pr.checks : [], ok = cs.filter(x => x.ok === true).length; return '<button class="dty" data-k="overseer"><span class="d ' + (cs.length ? state(cs) : "none") + '"></span><span class="dl">' + l + '</span><span class="dv">' + ok + "/" + cs.length + "</span></button>"; }).join("") + "</div>";
    root.appendChild(w);
    GROUPS.forEach(g => {
      const sec = document.createElement("section"); sec.className = "group g" + g.id;
      sec.innerHTML = '<div class="gh"><span class="gn">GROUP ' + g.id + " · " + g.name.toUpperCase() + '</span><span class="gs">' + esc(g.sub) + "</span></div>";
      const grid = document.createElement("div"); grid.className = "gg n" + g.keys.length;
      g.keys.forEach((k, i) => { grid.appendChild(card(DEPTS[k])); if (g.id < 3 && i < g.keys.length - 1) grid.insertAdjacentHTML("beforeend", flowPill(g.id, i)); });
      sec.appendChild(grid); root.appendChild(sec);
    });
    root.insertAdjacentHTML("beforeend", '<div class="bottom one"><div class="btm"><h4>Needs your call</h4>' + (D.open.length ? D.open.map(o => '<div class="call"><b>' + esc(o.say) + '</b><br><span style="color:var(--warn)">' + esc(o.need) + "</span></div>").join("") : '<div class="call clear">Nothing needs you right now.</div>') + "</div></div>");
    w.querySelectorAll("[data-k]").forEach(b => b.onclick = () => openScene("overseer", b));
    requestAnimationFrame(() => {
      const marks = D.timeline.filter(e => ["heal", "incident", "reboot"].includes(e.kind)).map(e => ({ ts: new Date(e.date + "T" + (e.time || "12:00") + ":00").getTime() / 1000, col: e.kind === "heal" ? "#3aa89c" : e.kind === "reboot" ? "#8b7ec8" : "#d4707f" }));
      drawPulse(w.querySelector("canvas"), pulse(ov), cssv("--c-ov"), { big: true, marks });
      root.querySelectorAll(".dept").forEach(cd => drawPulse(cd.querySelector("canvas.pulse"), cd._pts, cssv(cd._d.c)));
      root.querySelectorAll("[data-w]").forEach(i => i.style.width = i.dataset.w + "%"); countUp(root);
    });
  }
  function countUp(root) {
    root.querySelectorAll("[data-count]").forEach(e => { const to = parseFloat(e.dataset.count); if (isNaN(to)) return; if (reduce) { e.textContent = fmt(to); return; } const t0 = performance.now(); (function f(t) { const k = Math.min(1, (t - t0) / 900); e.textContent = fmt(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(f); })(t0); });
  }

  /* ---------- scene (fly-in) ---------- */
  function openScene(k, from, cid) {
    const d = DEPTS[k]; sceneKey = k; sel = 0; if (cid) { const ord = ["uptime", "quality", "outcome"], cs = checksOf(d).sort((a, b) => ord.indexOf(a.kind) - ord.indexOf(b.kind)), i = cs.findIndex(c => c.id === cid); if (i >= 0) sel = i; } const sc = document.getElementById("scene"); sc.style.setProperty("--c", "var(" + d.c + ")");
    if (from && !reduce) { const r = from.getBoundingClientRect(); sc.style.transformOrigin = (r.left + r.width / 2) + "px " + (r.top + r.height / 2) + "px"; } else sc.style.transformOrigin = "50% 40%";
    sc.classList.remove("on"); void sc.offsetWidth; sc.classList.add("on"); document.body.style.overflow = "hidden"; renderScene();
  }
  function closeScene() { document.getElementById("scene").classList.remove("on"); document.body.style.overflow = ""; sceneKey = null; document.dispatchEvent(new Event("scene-closed")); }
  const KIND = { uptime: "IS IT RUNNING", quality: "ARE ITS DECISIONS RIGHT", outcome: "DOES IT HELP" };
  const short = (t, n) => { t = String(t || ""); return t.length > n ? t.slice(0, n - 1).trim() + "…" : t; };
  const agoMin = c => { const pr = D.projects[c.project]; if (!pr || !pr.as_of) return null; return Math.max(0, Math.round((D.generated - new Date(pr.as_of.replace(" ", "T")).getTime() / 1000) / 60)); };
  function spark(c) { const h = (D.series.okhist || {})[c.project + "/" + c.id] || []; if (h.length < 3) return '<svg class="sp" viewBox="0 0 100 22"><line x1="0" x2="100" y1="11" y2="11" stroke="#475569" stroke-dasharray="2 3"/></svg>'; const t0 = h[0][0], t1 = h[h.length - 1][0] || 1; let d = ""; h.forEach(([t, ok], i) => { const x = (t - t0) / (t1 - t0 || 1) * 100, y = ok ? 4 : 18; d += (i ? "L" + x.toFixed(1) + "," + (h[i - 1][1] ? 4 : 18) + "L" : "M") + x.toFixed(1) + "," + y; }); return '<svg class="sp" viewBox="0 0 100 22" preserveAspectRatio="none"><path d="' + d + '" fill="none" stroke="' + SCOL[st(c)] + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>'; }
  function renderScene() {
    const d = DEPTS[sceneKey], ord = ["uptime", "quality", "outcome"], cs = checksOf(d).sort((a, b) => ord.indexOf(a.kind) - ord.indexOf(b.kind)), sc = document.getElementById("scene"), c0 = cs[Math.min(sel, cs.length - 1)];
    const seg = cs.map((c, i) => '<i data-i="' + i + '" title="' + esc(c.label) + '" class="' + st(c) + (i === sel ? " on" : "") + '"></i>').join("");
    const g = GROUPS.find(x => x.keys.includes(d.k)), pass = cs.filter(c => c.ok === true).length;
    let h = '<div class="sh"><h3><em>' + (g ? "G" + g.id : "00") + "</em> " + esc(d.name) + '</h3><div class="seg">' + seg + '</div><span class="hint">' + pass + " of " + cs.length + " passing</span>" + (d.url ? '<a class="cls open" href="' + d.url + '" target="_blank" rel="noopener">' + esc(d.urlLabel || "Open it") + " ↗</a>" : "") + '<button class="cls" id="scls">Close ✕</button></div><div class="sb"><div class="tl2">';
    if (!cs.length) h += '<div class="empty0 flat"><div class="stamp" style="font-size:18px">' + esc(d.stamp || "NOT MEASURED") + '</div><p class="note2">Nothing reports from here yet.</p></div>';
    let lastKind = ""; cs.forEach((c, i) => { if (c.kind !== lastKind) { lastKind = c.kind; h += '<div class="kh">' + (KIND[c.kind] || c.kind) + "</div>"; } const s = st(c), ago = agoMin(c); h += '<button class="gt' + (i === sel ? " sel" : "") + '" data-i="' + i + '" style="--st:' + SCOL[s] + '"><span class="ic">' + (s === "ok" ? "✓" : s === "none" ? "○" : "!") + '</span><span class="gtt">' + esc(short(c.label, 38)) + '</span><span class="gv">' + esc(short(val(c), 12)) + "</span>" + spark(c) + '<span class="ga">' + (c.paused ? "paused" : ago == null ? "" : "seen " + dur(ago) + " ago") + "</span></button>"; });
    h += '</div><div class="right"><div class="ill" id="ill"></div>';
    if (c0) { const s = st(c0), hist = (D.series.checkhist || {})[c0.project + "/" + c0.id];
      h += '<div class="narr" style="--st:' + SCOL[s] + '"><div class="verd"><span class="vb">' + (c0.paused ? "PAUSED ON PURPOSE" : c0.ok == null ? "NOT MEASURED" : c0.ok ? "PASSING" : s === "bad" ? "NEEDS YOU" : c0.goal_text ? "GOAL NOT MET" : "WATCHING") + '</span><span class="vk">' + esc(short(c0.label, 60)) + "</span></div>" +
        (c0.ok === false && c0.need && c0.need !== "nothing" ? '<div class="need">' + esc(c0.need) + "</div>" : "") + ((c0.healed || []).length ? '<div class="need" style="color:var(--ok)">Fixed by itself: ' + esc(c0.healed.join(", ")) + "</div>" : "") +
        '<div class="chart" id="nchart"></div><details class="more2"><summary>What is this?</summary><p>' + esc(c0.detail || "") + " " + esc(BLURB[d.k]) + "</p></details></div>";
      sc.innerHTML = h + "</div></div>"; drawChart(hist);
    } else sc.innerHTML = h + "</div></div>";
    sc.querySelector("#scls").onclick = closeScene;
    sc.querySelectorAll(".seg i").forEach(i => i.onclick = () => { sel = +i.dataset.i; renderScene(); });
    sc.querySelectorAll(".gt").forEach(b => b.onclick = () => { sel = +b.dataset.i; renderScene(); });
    illustrate(d, cs);
  }
  function drawChart(hist) {
    const el = document.getElementById("nchart"); if (!el) return;
    if (!hist || hist.length < 3) { el.innerHTML = '<div class="note2">No numeric history for this check.</div>'; return; }
    const W = 520, Hh = 90, xs = hist.map(p => p[0]), ys = hist.map(p => p[1]), x0 = xs[0], x1 = xs[xs.length - 1] || 1, y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), span = (y1 - y0) || 1;
    const P = hist.map(p => [(p[0] - x0) / (x1 - x0 || 1) * (W - 8) + 4, Hh - 8 - (p[1] - y0) / span * (Hh - 20)]), dd = P.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
    el.innerHTML = '<svg viewBox="0 0 ' + W + " " + Hh + '" style="width:100%;height:90px;display:block"><path d="' + dd + '" fill="none" stroke="var(--c)" stroke-width="2" ' + (reduce ? "" : 'pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"') + ">" + (reduce ? "" : '<animate attributeName="stroke-dashoffset" from="1" to="0" dur="1.4s" fill="freeze"/>') + '</path><circle cx="' + P[P.length - 1][0] + '" cy="' + P[P.length - 1][1] + '" r="4" fill="var(--c)"/></svg><div class="note2 sm">' + esc(fmt(Math.round(y0 * 10) / 10)) + " to " + esc(fmt(Math.round(y1 * 10) / 10)) + " over " + Math.max(1, Math.round((x1 - x0) / 86400)) + " days, " + hist.length + " readings</div>";
  }
  function illustrate(d, cs) {
    const box = document.getElementById("ill"); if (!box) return; box.innerHTML = "";
    if (d.k === "reels") return tunnel(box);
    if (!cs.length) { box.innerHTML = '<div class="empty0"><div class="stamp" style="font-size:20px">' + esc(d.stamp || "NOT MEASURED") + '</div><p class="note2">No signal. Nothing reports from here yet.</p></div>'; return; }
    const cv = document.createElement("canvas"); box.appendChild(cv);
    const marks = D.timeline.filter(e => ["heal", "incident", "reboot", "recovered"].includes(e.kind) && cs.some(c => e.detail && e.detail.indexOf(c.project + "/" + c.id) === 0)).map(e => ({ ts: new Date(e.date + "T" + (e.time || "12:00") + ":00").getTime() / 1000, col: e.kind === "incident" ? "#d4707f" : e.kind === "reboot" ? "#8b7ec8" : "#3aa89c" }));
    drawPulse(cv, pulse(d), cssv("--c-ov") && getComputedStyle(document.getElementById("scene")).getPropertyValue("--c").trim() ? cssv(d.c) : "#5b9fd4", { big: true, marks });
    box.insertAdjacentHTML("beforeend", '<div class="icap">PULSE · share of this part’s checks passing, hour by hour. Dotted = no run recorded. Ticks: red went wrong, green came back or was fixed.</div>');
  }
  function tunnel(box) {
    const s2 = D.pipeline, n = s2.length, max = Math.max.apply(null, s2.map(x => x.n || 0)) || 1, X = i => 70 + i * (460 / (n - 1)), hh = v => 8 + Math.sqrt((v || 0) / max) * 70, cy = 150;
    const top = s2.map((s, i) => [X(i), cy - hh(s.n)]), bot = s2.map((s, i) => [X(i), cy + hh(s.n)]).reverse();
    const sm = pts => { let q = "M" + pts[0][0] + "," + pts[0][1]; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], r = pts[i], m = (p[0] + r[0]) / 2; q += " C" + m + "," + p[1] + " " + m + "," + r[1] + " " + r[0] + "," + r[1]; } return q; };
    const shape = sm([[10, top[0][1]]].concat(top, [[590, top[n - 1][1]]])) + " L590," + bot[0][1] + " " + sm([[590, bot[0][1]]].concat(bot, [[10, bot[n - 1][1]]])).replace(/^M[^C]*/, "") + " Z";
    let g = '<svg viewBox="0 0 600 300"><defs><linearGradient id="tg2" x1="0" x2="1"><stop offset="0" stop-color="#ef7a45" stop-opacity=".12"/><stop offset="1" stop-color="#ef7a45" stop-opacity=".42"/></linearGradient><clipPath id="tc2"><path d="' + shape + '"/></clipPath></defs><path d="' + shape + '" fill="url(#tg2)" stroke="#ef7a45" stroke-opacity=".7"/>';
    if (!reduce) { g += '<g clip-path="url(#tc2)">'; for (let i = 0; i < 50; i++) { const y = 40 + Math.random() * 220, dd = 4 + Math.random() * 6; g += '<circle cy="' + y.toFixed(0) + '" r="' + (1 + Math.random() * 1.4).toFixed(1) + '" fill="#ffd2b8" opacity=".7"><animate attributeName="cx" from="0" to="600" dur="' + dd.toFixed(1) + 's" begin="-' + (Math.random() * dd).toFixed(1) + 's" repeatCount="indefinite"/></circle>'; } g += "</g>"; }
    s2.forEach((s, i) => g += '<text x="' + X(i) + '" y="24" text-anchor="middle" fill="#f2ebe0" font-size="17">' + fmt(s.n) + '</text><text x="' + X(i) + '" y="290" text-anchor="middle" fill="#9aa6b5" font-size="10.5">' + esc(s.label) + "</text>");
    box.innerHTML = g + "</svg>";
  }
  document.addEventListener("keydown", e => { if (!sceneKey) return; const n = checksOf(DEPTS[sceneKey]).length; if (e.key === "Escape") closeScene(); if (e.key === "ArrowDown" || e.key === "ArrowRight") { sel = Math.min(n - 1, sel + 1); renderScene(); } if (e.key === "ArrowUp" || e.key === "ArrowLeft") { sel = Math.max(0, sel - 1); renderScene(); } });
  window.OverseerMap = { mount, open: (k, cid) => openScene(k, null, cid), api: { setData: d => { D = d; }, GROUPS, DEPTS, checksOf, state, pulse, drawPulse, cssv, val, st } };
})();

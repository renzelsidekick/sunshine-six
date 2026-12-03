// Sunshine Six admin dashboard
const A = {
  token: sessionStorage.getItem("ss_admin") || "",
  name: sessionStorage.getItem("ss_admin_name") || "",
  d: null,
  page: "overview",
  week: null,
  f: { q: "", type: "", status: "", subStatus: "pending", subMission: "", attWeek: "", msgStatus: "draft" },
  importState: null,
};
const PAGES = [
  ["overview", "Overview"], ["participants", "Participants"], ["attendance", "Attendance"], ["import", "Mindbody Import"], ["missions", "Missions"],
  ["submissions", "Submissions"], ["leaderboard", "Leaderboard"], ["scorecards", "Scorecards"], ["reports", "Reports"], ["settings", "Settings"],
];
const root = () => $("#root");
const aapi = (path, opts = {}) => api(path, { ...opts, token: A.token }).catch((e) => {
  if (e.status === 401) logout();
  throw e;
});
const P = (id) => A.d.participants.find((p) => p.id === id);
const W = () => A.week || A.d.defaultWeek;
const S_ = () => A.d.settings;
const srcLabel = { import: "Imported", sync: "Synced", manual: "Manual", demo: "Demo" };
const typeLabel = (t) => (t === "member" ? "Member" : "Pack holder");
const demo = (x) => (x?.demo || String(x?.pid || x?.id || "").startsWith("DEMO-") ? '<span class="demo-tag">DEMO</span>' : "");
function fileUrl(key) {
  return `/api/file/${encodeURIComponent(key)}?t=${encodeURIComponent(A.token)}`;
}

function logout() {
  sessionStorage.removeItem("ss_admin");
  A.token = "";
  renderLogin();
}

function renderLogin(msg = "") {
  root().innerHTML = `<div class="login-wrap"><div class="card" style="max-width:420px;width:100%">
    <div class="eyebrow">Studio Pilates Maroochydore</div>
    <h1 style="font-style:italic">Sunshine <span style="color:var(--terra)">Six</span> Admin</h1>
    <form id="lf" class="mt">
      <label class="f"><span>Admin email</span><input type="email" name="email" autocomplete="username" value="${esc(localStorage.getItem("ss_admin_email") || "maroochydore@studiopilates.com")}" required></label>
      <label class="f"><span>Password</span><input type="password" name="password" autocomplete="current-password" required></label>
      <label class="f"><span>Your name <span class="opt">(optional, so changes show who made them)</span></span><input type="text" name="name" value="${esc(localStorage.getItem("ss_admin_who") || "")}" placeholder="e.g. Tash"></label>
      <div id="le">${msg ? `<div class="err">${esc(msg)}</div>` : ""}</div>
      <button class="btn block big">Log in</button>
    </form>
    <p class="tiny muted center mt mb0"><a href="/">Back to the participant app</a></p></div></div>`;
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api("/admin/login", { method: "POST", body: { email: e.target.email.value, name: e.target.name.value, password: e.target.password.value } });
      localStorage.setItem("ss_admin_email", e.target.email.value);
      localStorage.setItem("ss_admin_who", e.target.name.value);
      A.token = r.token;
      A.name = r.name;
      sessionStorage.setItem("ss_admin", r.token);
      sessionStorage.setItem("ss_admin_name", r.name);
      await refresh();
    } catch (ex) {
      $("#le").innerHTML = `<div class="err">${esc(ex.message)}</div>`;
    }
  };
}

async function refresh(keepScroll = false) {
  const y = window.scrollY;
  A.d = await aapi("/admin/data");
  render();
  if (keepScroll) window.scrollTo(0, y);
}

function counts() {
  const subs = A.d.submissions.filter((s) => s.status === "pending");
  return { submissions: subs.length, import: 0 };
}

function render() {
  const c = counts();
  const pg = (location.hash.replace("#/", "") || "overview").split("?")[0];
  A.page = PAGES.some(([k]) => k === pg) ? pg : "overview";
  root().innerHTML = `
  ${A.d.participants.some((p) => p.demo) ? `<div class="demo-banner">DEMO DATA is loaded. Remove it in Settings before launch so it doesn't appear to clients.</div>` : ""}
  ${S_().previewDate ? `<div class="demo-banner" style="background:var(--terra-soft);color:var(--terra-dark)">Preview date is ON: the app is acting as if today is ${fmtDate(S_().previewDate, true)}. Clear it in Settings.</div>` : ""}
  <div class="shell"><aside class="side">
    <div class="brand">Sunshine <span>Six</span></div><div class="sub">Admin</div>
    ${PAGES.map(([k, l]) => `<a href="#/${k}" class="${A.page === k ? "active" : ""}">${l}${c[k] ? `<span class="n">${c[k]}</span>` : ""}</a>`).join("")}
    <div class="who">Logged in as <b style="color:#fff">${esc(A.name)}</b><br><button id="lo">Log out</button> · <a href="/" target="_blank" style="display:inline;padding:0;color:#e9a27f">Open app</a></div>
  </aside><section class="content" id="pg"></section></div>`;
  $("#lo").onclick = logout;
  const fn = { overview: pgOverview, participants: pgParticipants, attendance: pgAttendance, import: pgImport, missions: pgMissions, submissions: pgSubmissions, leaderboard: pgLeaderboard, scorecards: pgScorecards, reports: pgReports, settings: pgSettings }[A.page];
  fn($("#pg"));
}
window.addEventListener("hashchange", () => {
  if (!A.d) return;
  render();
  refresh(true).catch(() => {});
});
let lastFocus = Date.now();
window.addEventListener("focus", () => {
  if (A.d && Date.now() - lastFocus > 30000 && !document.querySelector(".modal-bg")) refresh(true).catch(() => {});
  lastFocus = Date.now();
});

function pageTop(title, sub, right = "") {
  return `<div class="topbar"><div><div class="eyebrow">${esc(sub || "")}</div><h1>${esc(title)}</h1></div><div class="row">${right}</div></div>`;
}
function weekPicker(id = "wkp", withAll = false, cur = W()) {
  const s = S_();
  return `<select id="${id}" style="width:auto">${withAll ? `<option value="">All weeks</option>` : ""}${Array.from({ length: s.weeks }, (_, i) => i + 1).map((w) => {
    const r = weekRange(w, s);
    return `<option value="${w}" ${String(w) === String(cur) ? "selected" : ""}>Week ${w} · ${fmtDate(r.start, true)} to ${fmtDate(r.end, true)}${w === A.d.cw ? " (current)" : ""}</option>`;
  }).join("")}</select>`;
}
function bindWeek(id = "wkp") {
  const el = $("#" + id);
  if (el) el.onchange = () => {
    A.week = Number(el.value);
    render();
  };
}
function weekLabel() {
  const cw = A.d.cw, s = S_();
  if (cw === 0) return `Starts ${fmtDate(s.startDate, true)} (${daysBetween(A.d.today, s.startDate)} days)`;
  if (cw > s.weeks) return "Challenge finished";
  return `Week ${cw} of ${s.weeks} · today ${fmtDate(A.d.today, true)}`;
}

// ---------- Overview ----------
function pgOverview(el) {
  const d = A.d, s = S_(), w = W();
  const act = d.participants.filter((p) => p.status === "active");
  const elig = act.filter((p) => w >= p.startWeek);
  const won = elig.filter((p) => p.stats.weeks[w - 1].won);
  const notWon = elig.filter((p) => !p.stats.weeks[w - 1].won);
  const totalClasses = d.participants.reduce((a, p) => a + p.stats.totalClasses, 0);
  const finishedWeeks = Math.min(Math.max(d.cw - 1, 0), s.weeks) || (d.cw > s.weeks ? s.weeks : 0);
  const weeklyAvgs = [];
  for (let k = 1; k <= Math.max(finishedWeeks, 1); k++) {
    const e = act.filter((p) => k >= p.startWeek);
    if (e.length) weeklyAvgs.push(e.reduce((a, p) => a + p.stats.weeks[k - 1].classes, 0) / e.length);
  }
  const avg = weeklyAvgs.length ? (weeklyAvgs.reduce((a, b) => a + b, 0) / weeklyAvgs.length).toFixed(1) : "0";
  const pendM = d.submissions.filter((x) => x.status === "pending" && x.category === "mission").length;
  const pendP = d.submissions.filter((x) => x.status === "pending" && x.category === "photo").length;
  const hp = act.filter((p) => p.stats.holidayPass).length;
  const fin = act.filter((p) => p.stats.finisher).length;
  const tile = (k, v, sub = "", link = "") => `<div class="tile" ${link ? `style="cursor:pointer" onclick="location.hash='#/${link}'"` : ""}><div class="k">${k}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`;
  const b = d.boards[w].filter((r) => r.consent).slice(0, 5);
  el.innerHTML = pageTop("Overview", weekLabel(), weekPicker()) + `
  <div class="kpis">
    ${tile("Registered", d.participants.length, `${d.participants.filter((p) => p.startWeek > 1).length} Second Wind`, "participants")}
    ${tile("Active", act.length, `${d.participants.length - act.length} paused or withdrawn`)}
    ${tile("Members / packs", `${act.filter((p) => p.clientType === "member").length} / ${act.filter((p) => p.clientType === "pack").length}`)}
    ${tile("Total classes", totalClasses, "attended, all weeks", "attendance")}
    ${tile("Avg weekly attendance", avg, `classes per participant${finishedWeeks ? `, weeks 1 to ${finishedWeeks}` : ""}`)}
    ${tile(`Week ${w} goal achieved`, won.length, `of ${elig.length} eligible`, "leaderboard")}
    ${tile(`Week ${w} not reached`, notWon.length, `${notWon.filter((p) => p.stats.weeks[w - 1].classes === 1).length} on 1 class`, "scorecards")}
    ${tile("Missions to review", pendM, "awaiting approval", "submissions")}
    ${tile("Photos to review", pendP, "awaiting approval", "submissions")}
    ${tile("Holiday Pass eligible", hp, "", "participants")}
    ${tile("All 6 weeks won", fin, "challenge finishers")}
    ${tile("Logged in", d.participants.filter((p) => p.loginCount > 0).length, `${d.participants.filter((p) => p.lastSeenAt && Date.now() - Date.parse(p.lastSeenAt) < 7 * 864e5).length} opened the app this week`, "participants")}
  </div>
  <div class="grid g2 mt2">
    <div class="card"><div class="row between"><h3>Week ${w} leaderboard</h3><a href="#/leaderboard" class="small">Full board</a></div>
      ${b.length ? b.map((r) => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)"><span><b>${r.rank}.</b> ${esc(r.firstName)}${demo(r)}</span><b>${r.points} pts</b></div>`).join("") : `<p class="muted small">No points yet.</p>`}
    </div>
    <div class="card"><div class="row between"><h3>Google Sheet</h3><a href="#/settings" class="small">Settings</a></div>
      ${sheetStatusHTML()}
    </div>
  </div>
  <div class="card mt"><h3>This week's to-do</h3>
    <ol class="list-steps mt small">
      <li><b>Monday:</b> export last week's attendance from Mindbody and upload it in <a href="#/import">Mindbody Import</a>.</li>
      <li>Review <a href="#/submissions">mission and photo submissions</a> (${pendM + pendP} waiting).</li>
      <li>Open <a href="#/scorecards">Scorecards</a>, generate last week's scorecards and Monday SMS, approve and send.</li>
      <li>Midweek: generate "1 class so far" and "no classes yet" reminders from Scorecards.</li>
      <li>Tag new registrations as "Sunshine Six" in Mindbody (${d.participants.filter((p) => !p.mindbodyTagged && !p.demo).length} to tag, see <a href="#/participants">Participants</a>).</li>
    </ol>
  </div>`;
  bindWeek();
}

// ---------- Participants ----------
function filteredParticipants() {
  const q = A.f.q.trim().toLowerCase();
  const qd = q.replace(/\D/g, "");
  return A.d.participants.filter((p) => {
    if (A.f.type && p.clientType !== A.f.type) return false;
    if (A.f.status === "untagged") { if (p.mindbodyTagged) return false; }
    else if (A.f.status === "holiday") { if (!p.stats.holidayPass) return false; }
    else if (A.f.status && p.status !== A.f.status) return false;
    if (!q) return true;
    return p.firstName.toLowerCase().includes(q) || p.email.includes(q) || (qd.length >= 3 && p.mobile.includes(qd)) || p.id.toLowerCase().includes(q);
  });
}
function pgParticipants(el) {
  const w = W();
  el.innerHTML = pageTop("Participants", `${A.d.participants.length} registered`, `<button class="btn sm ghost" id="tagExp">Mindbody tag list</button><button class="btn sm" id="pExp">Export CSV</button>`) + `
  <div class="filters">
    <input type="search" id="fq" placeholder="Search name, mobile, email or ID" value="${esc(A.f.q)}" style="min-width:260px">
    <select id="ft"><option value="">All client types</option><option value="member" ${A.f.type === "member" ? "selected" : ""}>Members</option><option value="pack" ${A.f.type === "pack" ? "selected" : ""}>Pack holders</option></select>
    <select id="fs"><option value="">All statuses</option>${["active", "paused", "withdrawn"].map((x) => `<option ${A.f.status === x ? "selected" : ""}>${x}</option>`).join("")}<option value="holiday" ${A.f.status === "holiday" ? "selected" : ""}>Holiday Pass eligible</option><option value="untagged" ${A.f.status === "untagged" ? "selected" : ""}>Not yet tagged in Mindbody</option></select>
    ${weekPicker()}
  </div>
  <div class="tbl"><table class="t"><thead><tr><th>Name</th><th>ID</th><th>Mobile</th><th>Email</th><th>Type</th><th>Wk ${w}</th><th>Total</th><th>Weeks won</th><th>Streak</th><th>Last class</th><th>Board</th><th>MBO tag</th><th>Status</th></tr></thead>
  <tbody id="ptb"></tbody></table></div>`;
  const draw = () => {
    const rows = filteredParticipants();
    $("#ptb").innerHTML = rows.map((p) => {
      const ws = p.stats.weeks[w - 1];
      return `<tr class="click" data-id="${p.id}"><td><b>${esc(p.firstName)}</b>${demo(p)}${p.startWeek > 1 ? ' <span class="badge terra">SW wk' + p.startWeek + "</span>" : ""}</td><td class="small">${p.id}</td><td>${p.mobile}</td><td class="small">${esc(p.email)}</td><td>${typeLabel(p.clientType)}</td>
      <td>${ws.eligible ? `${ws.classes}/${S_().weeklyGoal} ${ws.won ? "✓" : ""}` : "-"}</td><td>${p.stats.totalClasses}/${p.stats.target}</td><td>${p.stats.weeksWon}${p.stats.holidayPass ? ' <span class="badge ok">HP</span>' : ""}</td><td>${p.stats.streak}</td>
      <td class="small">${p.stats.lastAttendance ? fmtDate(p.stats.lastAttendance, true) : "-"}</td><td>${p.leaderboardConsent ? "Yes" : '<span class="muted">Hidden</span>'}</td><td>${p.mindbodyTagged ? "✓" : '<span class="muted">No</span>'}</td>
      <td><span class="badge ${p.status === "active" ? "ok" : "warn"}">${p.status}</span></td></tr>`;
    }).join("") || `<tr><td colspan="13" class="center muted">No participants match.</td></tr>`;
    $$("#ptb tr.click").forEach((tr) => (tr.onclick = () => openParticipant(tr.dataset.id)));
  };
  draw();
  bindWeek();
  $("#fq").oninput = (e) => { A.f.q = e.target.value; draw(); };
  $("#ft").onchange = (e) => { A.f.type = e.target.value; draw(); };
  $("#fs").onchange = (e) => { A.f.status = e.target.value; draw(); };
  $("#pExp").onclick = () => exportParticipants(filteredParticipants());
  $("#tagExp").onclick = tagListModal;
}

function exportParticipants(rows) {
  downloadFile(`sunshine-six-participants-${A.d.today}.csv`, toCSV(rows, [
    { label: "Participant ID", get: "id" }, { label: "First name", get: "firstName" }, { label: "Email", get: "email" }, { label: "Mobile", get: "mobile" },
    { label: "Client type", get: (p) => typeLabel(p.clientType) }, { label: "Usual days", get: (p) => p.classDays.join(" ") }, { label: "Usual times", get: (p) => p.classTimes.join("; ") },
    { label: "Instagram", get: "instagram" }, { label: "Leaderboard consent", get: (p) => (p.leaderboardConsent ? "Yes" : "No") }, { label: "Photo consent", get: (p) => (p.photoConsent ? "Yes" : "No") },
    { label: "Registered", get: "registeredAt" }, { label: "Start week", get: "startWeek" }, { label: "Status", get: "status" }, { label: "Total classes", get: (p) => p.stats.totalClasses },
    { label: "Weeks won", get: (p) => p.stats.weeksWon }, { label: "Holiday Pass", get: (p) => (p.stats.holidayPass ? "Yes" : "No") }, { label: "Last login", get: (p) => p.lastLoginAt || "" }, { label: "Last app visit", get: (p) => p.lastSeenAt || "" }, { label: "Login count", get: (p) => p.loginCount || 0 },
    { label: "Tagged in Mindbody", get: (p) => (p.mindbodyTagged ? "Yes" : "No") }, { label: "Demo", get: (p) => (p.demo ? "DEMO" : "") },
  ]));
}

function tagListModal() {
  const list = A.d.participants.filter((p) => !p.mindbodyTagged && !p.demo);
  const m = modal(`<h2>Mindbody "Sunshine Six" tag</h2>
    <div class="note"><b>Mindbody integration: pending.</b> Until it's connected, add the "Sunshine Six" tag (Client Index) manually in Mindbody for these clients, then mark them as tagged here.</div>
    <div class="tbl mt" style="max-height:45vh"><table class="t"><thead><tr><th><input type="checkbox" id="ta" checked></th><th>Name</th><th>Email</th><th>Mobile</th><th>Registered</th></tr></thead><tbody>
    ${list.map((p) => `<tr><td><input type="checkbox" class="tc" value="${p.id}" checked></td><td>${esc(p.firstName)}</td><td>${esc(p.email)}</td><td>${p.mobile}</td><td class="small">${fmtDateTime(p.registeredAt)}</td></tr>`).join("") || `<tr><td colspan=5 class="center muted">Everyone is tagged.</td></tr>`}
    </tbody></table></div>
    <div class="row mt"><button class="btn ghost" id="tdl">Download list</button><button class="btn" id="tmk">Mark selected as tagged</button></div>`);
  $("#ta", m.el).onchange = (e) => $$(".tc", m.el).forEach((c) => (c.checked = e.target.checked));
  $("#tdl", m.el).onclick = () => downloadFile(`mindbody-tag-list-${A.d.today}.csv`, toCSV(list, [{ label: "First name", get: "firstName" }, { label: "Email", get: "email" }, { label: "Mobile", get: "mobile" }, { label: "Tag", get: () => "Sunshine Six" }]));
  $("#tmk", m.el).onclick = async () => {
    const ids = $$(".tc", m.el).filter((c) => c.checked).map((c) => c.value);
    for (const id of ids) await aapi(`/admin/participants/${id}`, { method: "PUT", body: { mindbodyTagged: true } });
    m.close();
    toast(`${ids.length} marked as tagged`);
    refresh(true);
  };
}

function openParticipant(id) {
  const p = P(id);
  const s = S_();
  const subs = A.d.submissions.filter((x) => x.pid === id);
  const adjs = A.d.adjustments.filter((x) => x.pid === id);
  const m = modal(`
    <div class="eyebrow">${p.id} · registered ${fmtDateTime(p.registeredAt)}</div>
    <h2 style="margin-top:4px">${esc(p.firstName)}${demo(p)}</h2>
    <div class="grid g4" style="gap:8px">
      <div class="tile"><div class="k">Total</div><div class="v">${p.stats.totalClasses}/${p.stats.target}</div></div>
      <div class="tile"><div class="k">Weeks won</div><div class="v">${p.stats.weeksWon}</div></div>
      <div class="tile"><div class="k">Streak</div><div class="v">${p.stats.streak}</div></div>
      <div class="tile"><div class="k">Holiday Pass</div><div class="v" style="font-size:20px">${p.stats.holidayPass ? "Earned" : `${p.stats.weeksWon}/${p.stats.holidayPassRequired}`}</div></div>
    </div>
    <div class="weeks mt">${p.stats.weeks.map((w) => `<div class="wk ${w.won ? "won" : ""} ${w.eligible ? "" : "na"}"><div class="n">Wk ${w.week}</div><div class="c">${w.classes}</div><div class="tiny">${w.points} pts</div></div>`).join("")}</div>

    <h3 class="mt2">Details</h3>
    <form id="pf" class="grid g2" style="gap:0 14px">
      <label class="f"><span>First name</span><input type="text" name="firstName" value="${esc(p.firstName)}"></label>
      <label class="f"><span>Status</span><select name="status">${["active", "paused", "withdrawn"].map((x) => `<option ${p.status === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
      <label class="f"><span>Email</span><input type="email" name="email" value="${esc(p.email)}"></label>
      <label class="f"><span>Mobile</span><input type="tel" name="mobile" value="${esc(p.mobile)}"></label>
      <label class="f"><span>Client type</span><select name="clientType"><option value="member" ${p.clientType === "member" ? "selected" : ""}>Current member</option><option value="pack" ${p.clientType === "pack" ? "selected" : ""}>Pack holder</option></select></label>
      <label class="f"><span>Participation starts (week)</span><select name="startWeek">${Array.from({ length: s.weeks }, (_, i) => `<option ${p.startWeek === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
      <label class="f"><span>Instagram</span><input type="text" name="instagram" value="${esc(p.instagram)}"></label>
      <div class="f"><span class="flabel">Usual</span><div class="small">${esc(p.classDays.join(", "))}<br>${esc(p.classTimes.join(", "))}</div></div>
      <label class="check"><input type="checkbox" name="leaderboardConsent" ${p.leaderboardConsent ? "checked" : ""}><span>Leaderboard consent</span></label>
      <label class="check"><input type="checkbox" name="photoConsent" ${p.photoConsent ? "checked" : ""}><span>Photo reshare consent</span></label>
      <label class="check"><input type="checkbox" name="mindbodyTagged" ${p.mindbodyTagged ? "checked" : ""}><span>Tagged "Sunshine Six" in Mindbody</span></label>
      <div class="small muted" style="padding-top:12px">Last login: <b>${p.lastLoginAt ? fmtDateTime(p.lastLoginAt) : "Never"}</b> · Last visit: <b>${p.lastSeenAt ? fmtDateTime(p.lastSeenAt) : "-"}</b> · Logins: <b>${p.loginCount || 0}</b></div>
      <label class="f" style="grid-column:1/-1"><span>Notes (admin only)</span><textarea name="notes" style="min-height:60px">${esc(p.notes || "")}</textarea></label>
      <div style="grid-column:1/-1"><div class="perr"></div><button class="btn">Save details</button></div>
    </form>

    <div class="row mt"><button type="button" class="btn sm ghost" id="resendWe">Resend welcome email</button><span class="tiny muted">${(() => { const em = A.d.messages.find((x) => x.pid === p.id && x.channel === "email"); return em ? (em.status === "sent" ? "Welcome email sent " + fmtDateTime(em.sentAt) : "Welcome email waiting: " + esc(em.error || "")) : "No welcome email yet"; })()}</span></div>
    <h3 class="mt2">Attendance history</h3>
    <div class="tbl" style="max-height:260px"><table class="t"><thead><tr><th>Date</th><th>Time</th><th>Class</th><th>Week</th><th>Source</th><th></th></tr></thead><tbody>
      ${p.attendance.length ? p.attendance.map((r) => `<tr><td>${fmtDate(r.date, true)}</td><td>${r.time || "-"}</td><td>${esc(r.className)}</td><td>${r.week}</td><td><span class="src ${r.source}">${srcLabel[r.source]}</span>${r.note ? `<div class="tiny muted">${esc(r.note)}</div>` : ""}</td><td><button class="btn sm ghost rm" data-k="${esc(r.key)}">Remove</button></td></tr>`).join("") : `<tr><td colspan=6 class="muted center">No attendance recorded.</td></tr>`}
    </tbody></table></div>
    <form id="af" class="card soft mt" style="padding:16px">
      <div class="flabel">Manual attendance correction</div>
      <p class="tiny muted">Only add a class that Mindbody confirms was attended (signed in). Never add bookings.</p>
      <div class="grid g3" style="gap:10px"><input type="date" name="date" min="${s.startDate}" max="${s.endDate}" required><input type="text" name="time" placeholder="Time e.g. 6:00am"><input type="text" name="className" placeholder="Class name"></div>
      <input type="text" name="reason" placeholder="Reason (required) e.g. Signed in at desk, missing from report" class="mt" required>
      <div class="aerr"></div><button class="btn sm mt">Add attendance</button>
    </form>

    <h3 class="mt2">Points adjustments</h3>
    ${adjs.length ? adjs.map((a) => `<div class="row between small" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>Week ${a.week}: <b>${a.points > 0 ? "+" : ""}${a.points}</b> · ${esc(a.reason)} <span class="muted">(${esc(a.by)})</span></span><button class="btn sm ghost radj" data-id="${a.id}">Remove</button></div>`).join("") : `<p class="small muted">None.</p>`}
    <form id="jf" class="row mt"><select name="week" style="width:auto">${Array.from({ length: s.weeks }, (_, i) => `<option value="${i + 1}" ${i + 1 === W() ? "selected" : ""}>Week ${i + 1}</option>`).join("")}</select>
      <input type="number" name="points" placeholder="+/- pts" style="width:110px"><input type="text" name="reason" placeholder="Reason" style="flex:1;min-width:160px"><button class="btn sm">Add</button></form>
    <p class="tiny muted">Adjustments affect leaderboard points only. They never change whether a week is won.</p>

    <h3 class="mt2">Submissions</h3>
    ${subs.length ? subs.map((x) => `<div class="row between small" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${esc(x.missionTitle)} · wk ${x.week} · ${fmtDateTime(x.submittedAt)}</span><span class="badge ${x.status === "approved" ? "ok" : x.status === "rejected" ? "bad" : "warn"}">${x.status}${x.status === "approved" ? " +" + x.points : ""}</span></div>`).join("") : `<p class="small muted">None.</p>`}
  `, { wide: true });
  const after = async (fn, errSel) => {
    try {
      await fn();
      toast("Saved");
      await refresh(true);
      m.close();
      openParticipant(id);
    } catch (e) {
      $(errSel, m.el).innerHTML = `<div class="err">${esc(e.message)}</div>`;
    }
  };
  $("#resendWe", m.el).onclick = async () => {
    try {
      await aapi("/admin/email/resend", { method: "POST", body: { pid: id } });
      toast("Welcome email sent to " + p.email);
      refresh(true);
    } catch (e) {
      toast(e.message, 5000);
    }
  };
  $("#pf", m.el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    after(() => aapi(`/admin/participants/${id}`, { method: "PUT", body: { firstName: f.firstName.value, status: f.status.value, email: f.email.value, mobile: f.mobile.value, clientType: f.clientType.value, startWeek: f.startWeek.value, instagram: f.instagram.value, leaderboardConsent: f.leaderboardConsent.checked, photoConsent: f.photoConsent.checked, mindbodyTagged: f.mindbodyTagged.checked, notes: f.notes.value } }), ".perr");
  };
  $("#af", m.el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    after(() => aapi(`/admin/attendance/${id}/add`, { method: "POST", body: { date: f.date.value, time: f.time.value, className: f.className.value, reason: f.reason.value } }), ".aerr");
  };
  $$(".rm", m.el).forEach((b) => (b.onclick = () => {
    const reason = prompt("Reason for removing this class (recorded in the audit log):");
    if (!reason) return;
    after(() => aapi(`/admin/attendance/${id}/remove`, { method: "POST", body: { key: b.dataset.k, reason } }), ".aerr");
  }));
  $("#jf", m.el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    after(() => aapi(`/admin/adjust`, { method: "POST", body: { pid: id, week: f.week.value, points: f.points.value, reason: f.reason.value } }), ".aerr");
  };
  $$(".radj", m.el).forEach((b) => (b.onclick = () => after(() => aapi(`/admin/adjust/${b.dataset.id}`, { method: "DELETE" }), ".aerr")));
}

// ---------- Attendance ----------
function attendanceRows() {
  const s = S_();
  const wk = A.f.attWeek;
  const weeks = wk ? [Number(wk)] : Array.from({ length: s.weeks }, (_, i) => i + 1);
  const out = [];
  for (const p of A.d.participants) {
    for (const w of weeks) {
      const ws = p.stats.weeks[w - 1];
      if (!ws.eligible) continue;
      const recs = p.attendance.filter((r) => r.week === w);
      out.push({ p, w, ws, recs, sources: [...new Set(recs.map((r) => r.source))], last: recs.map((r) => r.date).sort().pop() || "" });
    }
  }
  return out;
}
function pgAttendance(el) {
  if (A.f.attWeek === "") A.f.attWeek = String(Math.min(Math.max(A.d.cw, 1), S_().weeks));
  el.innerHTML = pageTop("Attendance", "From confirmed Mindbody attendance only", `<button class="btn sm ghost" id="arExp">Export records</button><button class="btn sm" id="aExp">Export table</button>`) + `
  <div class="filters"><select id="aw" style="width:auto"><option value="all">All weeks</option>${Array.from({ length: S_().weeks }, (_, i) => `<option value="${i + 1}" ${A.f.attWeek === String(i + 1) ? "selected" : ""}>Week ${i + 1}</option>`).join("")}</select>
  <input type="search" id="aq" placeholder="Search" value="${esc(A.f.q)}">
  <span class="small muted">Source key: <span class="src import">Imported</span> <span class="src sync">Synced</span> <span class="src manual">Manual</span> <span class="src demo">Demo</span></span></div>
  <div class="tbl"><table class="t"><thead><tr><th>Participant</th><th>Email</th><th>Mobile</th><th>Week</th><th>Classes</th><th>Weekly goal</th><th>Total classes</th><th>Weeks won</th><th>Last attendance</th><th>Data source</th></tr></thead><tbody id="atb"></tbody></table></div>
  <p class="small muted mt">Click a row to view the participant's attendance history and make manual corrections (with a reason, logged in the audit trail).</p>`;
  const draw = () => {
    const q = A.f.q.toLowerCase();
    const rows = attendanceRows().filter((r) => !q || r.p.firstName.toLowerCase().includes(q) || r.p.email.includes(q) || r.p.mobile.includes(q.replace(/\D/g, "") || "@@"));
    $("#atb").innerHTML = rows.map((r) => `<tr class="click" data-id="${r.p.id}"><td><b>${esc(r.p.firstName)}</b>${demo(r.p)}</td><td class="small">${esc(r.p.email)}</td><td>${r.p.mobile}</td><td>${r.w}</td><td>${r.ws.classes}</td>
      <td>${r.ws.won ? '<span class="badge ok">Achieved</span>' : r.w < A.d.cw || A.d.cw > S_().weeks ? '<span class="badge bad">Not achieved</span>' : '<span class="badge warn">In progress</span>'}</td>
      <td>${r.p.stats.totalClasses}</td><td>${r.p.stats.weeksWon}</td><td class="small">${r.last ? fmtDate(r.last, true) : "-"}</td><td>${r.sources.map((x) => `<span class="src ${x}">${srcLabel[x]}</span>`).join(" ") || '<span class="muted small">No data</span>'}</td></tr>`).join("") || `<tr><td colspan=10 class="center muted">No rows.</td></tr>`;
    $$("#atb tr.click").forEach((tr) => (tr.onclick = () => openParticipant(tr.dataset.id)));
  };
  draw();
  $("#aw").onchange = (e) => { A.f.attWeek = e.target.value === "all" ? "0" : e.target.value; render(); };
  if (A.f.attWeek === "0") { $("#aw").value = "all"; }
  $("#aq").oninput = (e) => { A.f.q = e.target.value; draw(); };
  $("#aExp").onclick = () => downloadFile(`sunshine-six-attendance-summary-${A.d.today}.csv`, toCSV(attendanceRows(), [
    { label: "Participant", get: (r) => r.p.firstName }, { label: "Email", get: (r) => r.p.email }, { label: "Mobile", get: (r) => r.p.mobile }, { label: "Week", get: "w" },
    { label: "Classes attended", get: (r) => r.ws.classes }, { label: "Weekly goal", get: (r) => (r.ws.won ? "Achieved" : "Not achieved") }, { label: "Total classes", get: (r) => r.p.stats.totalClasses },
    { label: "Weeks won", get: (r) => r.p.stats.weeksWon }, { label: "Last attendance", get: "last" }, { label: "Data source", get: (r) => r.sources.map((x) => srcLabel[x]).join(" + ") },
  ]));
  $("#arExp").onclick = exportAttendanceRecords;
}
function exportAttendanceRecords() {
  const rows = A.d.participants.flatMap((p) => p.attendance.map((r) => ({ ...r, firstName: p.firstName, email: p.email, mobile: p.mobile, pid: p.id })));
  downloadFile(`sunshine-six-attendance-records-${A.d.today}.csv`, toCSV(rows, [
    { label: "Participant ID", get: "pid" }, { label: "First name", get: "firstName" }, { label: "Email", get: "email" }, { label: "Mobile", get: "mobile" }, { label: "Date", get: "date" },
    { label: "Time", get: "time" }, { label: "Class", get: "className" }, { label: "Week", get: "week" }, { label: "Source", get: (r) => srcLabel[r.source] }, { label: "Import ID", get: "importId" },
    { label: "Added by", get: "by" }, { label: "Added at", get: "addedAt" }, { label: "Note", get: "note" },
  ]));
}

// ---------- Mindbody import ----------
const FIELD_GUESS = {
  name: [/^client(\s*name)?$/i, /^name$/i, /full\s*name/i, /client/i],
  email: [/e-?mail/i],
  mobile: [/mobile/i, /cell/i, /phone/i],
  date: [/^(visit|class)?\s*date$/i, /date/i],
  time: [/^(visit|class|start)?\s*time$/i, /time/i],
  className: [/^(class|visit\s*type|service|class name|description)$/i, /class/i, /visit type/i, /service/i],
  status: [/status/i, /signed/i, /attend/i],
};
const FIELD_LABEL = { name: "Client name", email: "Email", mobile: "Mobile / phone", date: "Visit date", time: "Time", className: "Class", status: "Status (signed in, late cancel…)" };

async function loadXLSX() {
  if (window.XLSX) return;
  await new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
    s.onload = res;
    s.onerror = () => rej(new Error("Couldn't load the Excel reader. Save the report as CSV instead."));
    document.head.appendChild(s);
  });
}
async function readSheet(file) {
  if (/\.xlsx?$/i.test(file.name)) {
    await loadXLSX();
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false, raw: false });
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
  }
  return parseCSV(await file.text());
}
function findHeaderRow(rows) {
  // Mindbody reports often have title lines before the header. Pick the first row that looks like headers.
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const r = rows[i].map((x) => String(x).toLowerCase());
    if (r.some((x) => /date/.test(x)) && r.some((x) => /client|name|email|phone|mobile/.test(x))) return i;
  }
  return 0;
}

function pgImport(el) {
  const st = A.importState;
  const s = S_();
  el.innerHTML = pageTop("Mindbody Import", "Weekly attendance upload") + `
  <div class="grid g2">
    <div class="card">
      <h3>1. Upload the attendance report</h3>
      <ol class="small" style="padding-left:18px">
        <li>In Mindbody, run an attendance or visits report for the week (Mon to Sun). Use a report showing <b>who attended (signed in)</b>, not just bookings.</li>
        <li>Include client email and/or mobile, visit date, time, class and visit status columns if available.</li>
        <li>Export as CSV (or Excel) and upload it here every Monday.</li>
      </ol>
      <label class="upload mt" id="drop"><input type="file" id="impFile" accept=".csv,.xlsx,.xls" hidden><span>${st?.fileName ? `<b>${esc(st.fileName)}</b> · ${st.rows.length} rows. Tap to choose another file.` : "Tap to choose a CSV or Excel file"}</span></label>
    </div>
    <div class="card pending-int">
      <div class="row between"><h3>Mindbody API sync</h3><span class="badge warn">Integration pending</span></div>
      <p class="small">Automatic daily sync isn't connected yet. Once a Mindbody API key is set up, attendance will be pulled daily and labelled <span class="src sync">Synced</span>. Until then, the weekly CSV upload is the official method.</p>
      <p class="small mb0">Duplicate protection is already on: the same client, date, time and class is never counted twice, across uploads or a future sync.</p>
    </div>
  </div>
  <div id="impMap"></div><div id="impRes"></div>
  <div class="card mt"><h3>Import history</h3>
    ${A.d.imports.length ? `<div class="tbl"><table class="t"><thead><tr><th>When</th><th>By</th><th>File</th><th>Rows</th><th>New</th><th>Duplicates</th><th>Unmatched</th><th>Skipped</th><th>Errors</th><th></th></tr></thead><tbody>
      ${A.d.imports.map((i) => `<tr><td>${fmtDateTime(i.at)}</td><td>${esc(i.by)}</td><td class="small">${esc(i.fileName)} <span class="src ${i.source}">${srcLabel[i.source]}</span></td><td>${i.summary.total}</td><td><b>${i.summary.new}</b></td><td>${i.summary.duplicate}</td><td>${i.summary.unmatched}</td><td>${i.summary.skipped}</td><td>${i.summary.error}</td>
      <td>${i.unmatched?.length ? `<button class="btn sm ghost um" data-id="${i.id}">Unmatched list</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : `<p class="small muted">No imports yet.</p>`}
  </div>`;
  $("#impFile").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const all = await readSheet(file);
      const hi = findHeaderRow(all);
      const headers = all[hi].map((h) => String(h).trim());
      const rows = all.slice(hi + 1).filter((r) => r.some((x) => String(x).trim()));
      const map = {};
      for (const [k, pats] of Object.entries(FIELD_GUESS)) {
        for (const re of pats) {
          const idx = headers.findIndex((h, i) => re.test(h) && !Object.values(map).includes(i));
          if (idx >= 0) { map[k] = idx; break; }
        }
      }
      A.importState = { fileName: file.name, headers, rows, map, confirm: false, preview: null };
      pgImport(el);
    } catch (ex) {
      toast(ex.message, 4000);
    }
  };
  $$(".um").forEach((b) => (b.onclick = () => {
    const i = A.d.imports.find((x) => x.id === b.dataset.id);
    downloadFile(`unmatched-${i.id}.csv`, toCSV(i.unmatched, [{ label: "Name", get: "name" }, { label: "Email", get: "email" }, { label: "Mobile", get: "mobile" }, { label: "Date", get: "date" }]));
  }));
  if (st) drawImportMap(st);
}

function drawImportMap(st) {
  const opts = (k) => `<option value="">(not in file)</option>` + st.headers.map((h, i) => `<option value="${i}" ${st.map[k] === i ? "selected" : ""}>${esc(h || "Column " + (i + 1))}</option>`).join("");
  $("#impMap").innerHTML = `<div class="card mt"><h3>2. Check the columns</h3>
    <p class="small muted">We've matched the columns automatically. Participants are matched by email first, then mobile.</p>
    <div class="grid g4" style="gap:10px">${Object.keys(FIELD_LABEL).map((k) => `<label class="f" style="margin:0"><span>${FIELD_LABEL[k]}</span><select data-k="${k}">${opts(k)}</select></label>`).join("")}</div>
    ${st.map.status === undefined ? `<label class="check mt"><input type="checkbox" id="impConfirm" ${st.confirm ? "checked" : ""}><span><b>No status column found.</b> I confirm this report only lists classes clients actually attended (signed in), not bookings, late cancels or no-shows.</span></label>` : `<p class="small mt">Rows count only when status is one of: <b>${esc(S_().attendedStatuses.join(", "))}</b> (edit in Settings).</p>`}
    <div class="row mt"><button class="btn" id="impPrev">Preview import</button><span class="small muted">${st.rows.length} rows in file. Nothing is saved until you confirm.</span></div></div>`;
  $$("#impMap select").forEach((s) => (s.onchange = () => {
    st.map[s.dataset.k] = s.value === "" ? undefined : Number(s.value);
    st.preview = null;
    drawImportMap(st);
  }));
  const c = $("#impConfirm");
  if (c) c.onchange = () => (st.confirm = c.checked);
  $("#impPrev").onclick = () => runImport(st, false);
  if (st.preview) drawImportPreview(st);
}

function importPayload(st) {
  const g = (r, k) => (st.map[k] === undefined ? "" : String(r[st.map[k]] ?? "").trim());
  return {
    rows: st.rows.map((r) => ({ name: g(r, "name"), email: g(r, "email"), mobile: g(r, "mobile"), date: g(r, "date"), time: g(r, "time"), className: g(r, "className"), status: g(r, "status") })),
    statusColumn: st.map.status !== undefined, confirmAttendedOnly: !!st.confirm, fileName: st.fileName,
  };
}
async function runImport(st, commit) {
  if (st.map.date === undefined) return toast("Please choose the visit date column.");
  if (st.map.email === undefined && st.map.mobile === undefined) return toast("Please choose an email or mobile column to match participants.");
  try {
    const r = await aapi(commit ? "/admin/import/commit" : "/admin/import/preview", { method: "POST", body: importPayload(st) });
    if (commit) {
      toast(`Imported ${r.summary.new} classes for ${r.participantsUpdated} participants`, 4000);
      A.importState = null;
      await refresh();
    } else {
      st.preview = r;
      drawImportPreview(st);
    }
  } catch (e) {
    toast(e.message, 5000);
  }
}
function drawImportPreview(st) {
  const r = st.preview, sm = r.summary;
  const tag = { new: "ok", duplicate: "", unmatched: "warn", skipped: "", error: "bad" };
  const lbl = { new: "Will import", duplicate: "Duplicate", unmatched: "Unmatched", skipped: "Skipped", error: "Error" };
  st.show = st.show || "all";
  const rows = r.rows.filter((x) => st.show === "all" || x.result === st.show);
  $("#impRes").innerHTML = `<div class="card mt"><h3>3. Review and confirm</h3>
    <div class="kpis" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">
      ${[["new", "New classes"], ["duplicate", "Duplicates"], ["unmatched", "Unmatched"], ["skipped", "Skipped"], ["error", "Errors"]].map(([k, l]) => `<div class="tile" style="cursor:pointer;${st.show === k ? "border-color:var(--terra)" : ""}" data-show="${k}"><div class="k">${l}</div><div class="v">${sm[k]}</div></div>`).join("")}
      <div class="tile" style="cursor:pointer" data-show="all"><div class="k">All rows</div><div class="v">${sm.total}</div></div>
    </div>
    <div class="tbl mt" style="max-height:420px"><table class="t"><thead><tr><th>Row</th><th>Result</th><th>Name in file</th><th>Matched to</th><th>Date</th><th>Time</th><th>Class</th><th>Status</th><th>Reason</th></tr></thead><tbody>
      ${rows.slice(0, 800).map((x) => `<tr><td>${x.row}</td><td><span class="badge ${tag[x.result]}">${lbl[x.result]}</span></td><td>${esc(x.name)}<div class="tiny muted">${esc(x.email || x.mobile)}</div></td><td>${x.firstName ? `${esc(x.firstName)} <span class="tiny muted">by ${x.matchedBy}</span>` : "-"}</td>
      <td>${x.date ? fmtDate(x.date, true) : esc(x.rawDate)}</td><td>${x.time}</td><td class="small">${esc(x.className)}</td><td class="small">${esc(x.status)}</td><td class="small muted">${esc(x.reason)}</td></tr>`).join("")}
    </tbody></table></div>
    ${sm.unmatched ? `<p class="small mt">Unmatched rows are clients in the report who aren't registered for Sunshine Six (or whose email and mobile differ from their registration). Fix their details in Participants and re-upload. Duplicates are safely ignored.</p>` : ""}
    <div class="row mt"><button class="btn ok" id="impGo" ${sm.new ? "" : "disabled"}>Confirm import of ${sm.new} classes</button><button class="btn ghost" id="impCancel">Cancel</button></div></div>`;
  $$("#impRes [data-show]").forEach((t) => (t.onclick = () => { st.show = t.dataset.show; drawImportPreview(st); }));
  $("#impGo").onclick = () => runImport(st, true);
  $("#impCancel").onclick = () => { A.importState = null; render(); };
}

// ---------- Missions ----------
function pgMissions(el) {
  const ms = A.d.missions;
  el.innerHTML = pageTop("Missions", "Optional bonus activities", `<button class="btn sm" id="newM">New mission</button>`) + `
  <p class="small muted">The 2-class weekly goal is the only qualification requirement. Missions only add leaderboard points.</p>
  ${ms.map((m) => {
    const subs = A.d.submissions.filter((x) => x.missionId === m.id);
    const r = m.kind === "weekly" ? weekRange(m.week, S_()) : null;
    return `<div class="card accent mission"><span class="badge ${m.published ? "ok" : ""} pts">${m.published ? "Published" : "Draft"}</span>
      <div class="eyebrow" style="color:var(--terra)">${m.kind === "always" ? "Always on" : `Week ${m.week} · ${fmtDate(r.start, true)} to ${fmtDate(m.deadline || r.end, true)}`} · ${m.category === "photo" ? "Photo mission" : "Bonus mission"}${m.theme ? " · " + esc(m.theme) : ""}</div>
      <h3>${esc(m.title)}</h3><p class="small">${esc(m.description)}</p>
      <div class="row small"><span class="pill">+${m.points} pts${m.weeklyCap ? `, cap ${m.weeklyCap}/week` : ""}</span><span class="pill">Accepts: ${m.accepts.join(", ")}</span>${m.social ? '<span class="pill">Social</span>' : ""}${m.lead ? '<span class="pill">Friend lead</span>' : ""}<span class="pill">${subs.length} submissions · ${subs.filter((x) => x.status === "pending").length} pending</span></div>
      ${m.image ? `<img src="/api/file/${encodeURIComponent(m.image)}" style="max-height:140px;border-radius:10px;margin-top:10px">` : ""}
      <div class="row mt"><button class="btn sm ghost ed" data-id="${m.id}">Edit</button><label class="btn sm ghost">Upload image<input type="file" accept="image/*" hidden class="mimg" data-id="${m.id}"></label>
      <button class="btn sm ghost" onclick="location.hash='#/submissions';A.f.subMission='${m.id}'">Submissions</button></div></div>`;
  }).join("")}`;
  $("#newM").onclick = () => missionForm(null);
  $$(".ed").forEach((b) => (b.onclick = () => missionForm(A.d.missions.find((m) => m.id === b.dataset.id))));
  $$(".mimg").forEach((inp) => (inp.onchange = async () => {
    try {
      const image = await compressImage(inp.files[0], 1400);
      await aapi(`/admin/missions/${inp.dataset.id}/image`, { method: "POST", body: { image } });
      toast("Image uploaded");
      refresh(true);
    } catch (e) {
      toast(e.message);
    }
  }));
}
function missionForm(m) {
  const s = S_();
  m = m || { kind: "weekly", category: "mission", week: Math.min(Math.max(A.d.cw, 1), s.weeks), theme: "", title: "", description: "", instructions: "", points: 3, weeklyCap: 0, deadline: "", accepts: ["photo", "link"], published: true };
  const md = modal(`<h2>${m.id ? "Edit mission" : "New mission"}</h2><form id="mf">
    <div class="grid g3" style="gap:0 12px">
      <label class="f"><span>Type</span><select name="kind"><option value="weekly" ${m.kind === "weekly" ? "selected" : ""}>Weekly mission</option><option value="always" ${m.kind === "always" ? "selected" : ""}>Always on</option></select></label>
      <label class="f"><span>Points count as</span><select name="category"><option value="mission" ${m.category === "mission" ? "selected" : ""}>Bonus mission points</option><option value="photo" ${m.category === "photo" ? "selected" : ""}>Photo mission points</option></select></label>
      <label class="f"><span>Week</span><select name="week">${Array.from({ length: s.weeks }, (_, i) => `<option ${m.week === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
      <label class="f"><span>Weekly theme</span><input type="text" name="theme" value="${esc(m.theme)}"></label>
      <label class="f"><span>Bonus points</span><input type="number" name="points" value="${m.points}" min="0" max="100"></label>
      <label class="f"><span>Submission deadline</span><input type="date" name="deadline" value="${m.deadline}"></label>
    </div>
    <label class="f"><span>Mission title</span><input type="text" name="title" value="${esc(m.title)}" required></label>
    <label class="f"><span>Description</span><textarea name="description">${esc(m.description)}</textarea></label>
    <label class="f"><span>Instructions</span><textarea name="instructions">${esc(m.instructions)}</textarea></label>
    <div class="row"><span class="flabel" style="margin:0">Accepts</span>${["photo", "link", "text"].map((a) => `<label class="check" style="margin:0 10px 0 0"><input type="checkbox" name="acc" value="${a}" ${m.accepts.includes(a) ? "checked" : ""}><span>${a}</span></label>`).join("")}
    <label class="f" style="margin:0;width:160px"><span>Weekly cap (always on)</span><input type="number" name="weeklyCap" value="${m.weeklyCap || 0}" min="0"></label></div>
    <label class="check"><input type="checkbox" name="social" ${m.social ? "checked" : ""}><span>Social mission (shows Instagram and Facebook buttons)</span></label>
    <label class="check"><input type="checkbox" name="lead" ${m.lead ? "checked" : ""}><span>Friend lead mission (answers go to the Friend Leads tab in the Google Sheet)</span></label>
    <label class="check"><input type="checkbox" name="published" ${m.published ? "checked" : ""}><span>Published (visible to participants from its week's Monday)</span></label>
    <p class="tiny muted">Leave the deadline blank to close at the end of the mission's week. Photo missions should remind people to only photograph themselves or friends who agree.</p>
    <div class="merr"></div><button class="btn">Save mission</button></form>`);
  $("#mf", md.el).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = { kind: f.kind.value, category: f.category.value, week: f.week.value, theme: f.theme.value, points: f.points.value, deadline: f.deadline.value, title: f.title.value, description: f.description.value, instructions: f.instructions.value, accepts: $$("input[name=acc]:checked", f).map((x) => x.value), weeklyCap: f.weeklyCap.value, published: f.published.checked, social: f.social.checked, lead: f.lead.checked };
    try {
      await aapi(m.id ? `/admin/missions/${m.id}` : "/admin/missions", { method: m.id ? "PUT" : "POST", body });
      md.close();
      toast("Mission saved");
      refresh(true);
    } catch (ex) {
      $(".merr", md.el).innerHTML = `<div class="err">${esc(ex.message)}</div>`;
    }
  };
}

// ---------- Submissions ----------
function pgSubmissions(el) {
  const f = A.f;
  const list = A.d.submissions.filter((x) => (!f.subStatus || x.status === f.subStatus) && (!f.subMission || x.missionId === f.subMission));
  el.innerHTML = pageTop("Submissions", "Approve before points are awarded", `<button class="btn sm ghost" id="sExp">Export CSV</button>`) + `
  <div class="filters"><select id="ss">${[["pending", "Awaiting approval"], ["approved", "Approved"], ["rejected", "Rejected"], ["", "All"]].map(([v, l]) => `<option value="${v}" ${f.subStatus === v ? "selected" : ""}>${l}</option>`).join("")}</select>
  <select id="sm"><option value="">All missions</option>${A.d.missions.map((m) => `<option value="${m.id}" ${f.subMission === m.id ? "selected" : ""}>${esc(m.title)}</option>`).join("")}</select></div>
  <div class="note" style="margin-bottom:14px"><b>Privacy:</b> photos are private. Only reshare publicly when the entry is marked <span class="badge ok">OK to share</span>. Reject any photo that shows other clients without their consent.</div>
  ${list.map((x) => {
    const p = P(x.pid);
    return `<div class="card sub-card">
      <div class="ph">${x.photo ? `<img src="${fileUrl(x.photo)}" alt="" data-full="${fileUrl(x.photo)}" class="zoom">` : `<span class="small muted">${x.link ? "Link" : "Text"} entry</span>`}</div>
      <div>
        <div class="row between"><div><b>${esc(x.firstName)}</b>${demo(x)} <span class="small muted">· ${esc(x.missionTitle)} · week ${x.week} · ${fmtDateTime(x.submittedAt)}</span></div>
        <span class="badge ${x.status === "approved" ? "ok" : x.status === "rejected" ? "bad" : "warn"}">${x.status}${x.status === "approved" ? " +" + x.points : ""}</span></div>
        <div class="row small mt" style="gap:6px"><span class="badge ${x.category === "photo" ? "terra" : ""}">${x.category === "photo" ? "Photo mission" : "Bonus mission"}</span>
          <span class="badge ${x.ownPhotoConfirmed ? "ok" : "bad"}">${x.ownPhotoConfirmed ? "Own photo / friends consented" : "No photo confirmation"}</span>
          <span class="badge ${x.shareConsent && p?.photoConsent ? "ok" : ""}">${x.shareConsent && p?.photoConsent ? "OK to share" : "Do not publish"}</span>${p?.instagram ? `<span class="badge">@${esc(p.instagram)}</span>` : ""}</div>
        ${x.link ? `<p class="small mt mb0"><a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(x.link)}</a></p>` : ""}
        ${x.text ? `<p class="small mt mb0" style="white-space:pre-wrap">${esc(x.text)}</p>` : ""}
        ${x.reviewedBy ? `<p class="tiny muted mt mb0">Reviewed by ${esc(x.reviewedBy)} ${fmtDateTime(x.reviewedAt)}${x.reviewNote ? " · " + esc(x.reviewNote) : ""}</p>` : ""}
        <div class="row mt"><input type="number" class="pts" value="${x.status === "approved" ? x.points : A.d.missions.find((m) => m.id === x.missionId)?.points || 0}" style="width:90px" title="Points">
          <input type="text" class="note" placeholder="Note to participant (optional)" style="flex:1;min-width:160px">
          <button class="btn sm ok rv" data-id="${x.id}" data-s="approved">Approve</button><button class="btn sm bad rv" data-id="${x.id}" data-s="rejected">Reject</button>
          ${x.status !== "pending" ? `<button class="btn sm ghost rv" data-id="${x.id}" data-s="pending">Reset</button>` : ""}</div>
      </div></div>`;
  }).join("") || `<div class="card center muted">Nothing here. ${f.subStatus === "pending" ? "All caught up!" : ""}</div>`}`;
  $("#ss").onchange = (e) => { f.subStatus = e.target.value; render(); };
  $("#sm").onchange = (e) => { f.subMission = e.target.value; render(); };
  $$(".zoom").forEach((i) => (i.onclick = () => modal(`<img src="${i.dataset.full}" style="width:100%;border-radius:12px">`)));
  $$(".rv").forEach((b) => (b.onclick = async () => {
    const card = b.closest(".sub-card");
    try {
      await aapi(`/admin/submissions/${b.dataset.id}`, { method: "POST", body: { status: b.dataset.s, points: Number($(".pts", card).value), note: $(".note", card).value } });
      toast(b.dataset.s === "approved" ? "Approved and points awarded" : b.dataset.s === "rejected" ? "Rejected" : "Reset to pending");
      refresh(true);
    } catch (e) {
      toast(e.message, 4000);
    }
  }));
  $("#sExp").onclick = () => downloadFile(`sunshine-six-submissions-${A.d.today}.csv`, toCSV(A.d.submissions, [
    { label: "ID", get: "id" }, { label: "Participant", get: "firstName" }, { label: "Mission", get: "missionTitle" }, { label: "Type", get: "category" }, { label: "Week", get: "week" },
    { label: "Submitted", get: "submittedAt" }, { label: "Link", get: "link" }, { label: "Text", get: "text" }, { label: "Has photo", get: (x) => (x.photo ? "Yes" : "No") },
    { label: "OK to share", get: (x) => (x.shareConsent ? "Yes" : "No") }, { label: "Status", get: "status" }, { label: "Points", get: "points" }, { label: "Reviewed by", get: "reviewedBy" },
  ]));
}

// ---------- Leaderboard ----------
function pgLeaderboard(el) {
  const w = W();
  const rows = A.d.boards[w];
  const ww = A.d.weekWon[w];
  el.innerHTML = pageTop("Leaderboard", "Weekly, resets every Monday", weekPicker() + `<button class="btn sm" id="lExp">Export</button>`) + `
  <div class="grid" style="grid-template-columns:1.5fr 1fr">
    <div class="card"><h3>Week ${w} ranking</h3><p class="small muted">Includes participants hidden from the public board (marked Hidden). Public view shows the top 10 opted-in, first names only.</p>
      <div class="tbl"><table class="t"><thead><tr><th>#</th><th>Name</th><th>Classes</th><th>Class pts</th><th>Mission</th><th>Photo</th><th>Adj.</th><th>Total</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="click" data-id="${r.pid}"><td><b>${r.rank}</b></td><td>${esc(r.firstName)}${demo(r)}${r.consent ? "" : ' <span class="badge">Hidden</span>'}${r.secondWind ? ' <span class="badge terra">SW</span>' : ""}</td><td>${r.classes}</td><td>${r.classPoints}</td><td>${r.missionPoints}</td><td>${r.photoPoints}</td><td>${r.adjustPoints}</td><td><b>${r.points}</b></td></tr>`).join("") || `<tr><td colspan=8 class="center muted">No points this week.</td></tr>`}
      </tbody></table></div></div>
    <div class="card"><h3>Week Won · ${ww.total}</h3><p class="small muted">Everyone who attended ${S_().weeklyGoal}+ classes. Bonus points are never used here.</p>
      <div class="won-grid">${A.d.participants.filter((p) => p.status === "active" && w >= p.startWeek && p.stats.weeks[w - 1].won).map((p) => `<span class="won-name">${esc(p.firstName)}${demo(p)}${p.leaderboardConsent ? "" : ' <span class="tiny muted">(hidden)</span>'}</span>`).join("") || '<span class="muted small">No one yet.</span>'}</div></div>
  </div>`;
  bindWeek();
  $$("tr.click").forEach((tr) => (tr.onclick = () => openParticipant(tr.dataset.id)));
  $("#lExp").onclick = () => {
    const all = [];
    for (let k = 1; k <= S_().weeks; k++) A.d.boards[k].forEach((r) => all.push({ week: k, ...r }));
    downloadFile(`sunshine-six-leaderboards-${A.d.today}.csv`, toCSV(all, [{ label: "Week", get: "week" }, { label: "Rank", get: "rank" }, { label: "First name", get: "firstName" }, { label: "Public", get: (r) => (r.consent ? "Yes" : "Hidden") }, { label: "Classes", get: "classes" }, { label: "Class points", get: "classPoints" }, { label: "Mission points", get: "missionPoints" }, { label: "Photo points", get: "photoPoints" }, { label: "Adjustments", get: "adjustPoints" }, { label: "Total", get: "points" }]));
  };
}

// ---------- Scorecards & messages ----------
const TRIGGERS = [
  ["scorecard", "Monday scorecard SMS", "Everyone active, for the selected week"],
  ["one_class", "1 class so far reminder", "Only 1 class in the selected week"],
  ["no_class", "No classes yet reminder", "0 classes in the selected week"],
  ["new_mission", "New weekly mission", "Mission for the selected week"],
  ["welcome", "Welcome / registration confirmation", "New registrations without one"],
  ["holiday_pass", "Holiday Pass earned", "Everyone who has earned it"],
  ["completion", "Challenge completion", "Finale message with totals"],
];
async function pgScorecards(el) {
  const w = W();
  el.innerHTML = pageTop("Scorecards", "Monday progress and messages", weekPicker()) + loadingHTML;
  bindWeek();
  let sc;
  try {
    sc = await aapi(`/admin/scorecards?week=${w}`);
  } catch (e) {
    el.innerHTML += `<div class="err">${esc(e.message)}</div>`;
    return;
  }
  const s = S_();
  const follow = sc.cards.filter((c) => c.followUp);
  const msgs = A.d.messages.filter((m) => !A.f.msgStatus || m.status === A.f.msgStatus);
  el.innerHTML = pageTop("Scorecards", "Monday progress and messages", weekPicker() + `<button class="btn sm ghost" id="scCsv">Download CSV</button><button class="btn sm ghost" id="scPrint">Download printable</button><button class="btn sm" id="scGen">Generate week ${w} scorecards</button>`) + `
  <p class="small muted">${sc.snapshot ? `Week ${w} scorecards last generated ${fmtDateTime(sc.snapshot.at)} by ${esc(sc.snapshot.by)} (${sc.snapshot.count} cards). ` : "Not generated yet for this week. "}Participants always see their latest scorecard in the app.</p>
  <div class="tbl"><table class="t"><thead><tr><th>Name</th><th>Classes</th><th>Goal</th><th>Total</th><th>Weeks won</th><th>Streak</th><th>Bonus</th><th>Rank</th><th>Message</th><th></th></tr></thead><tbody>
    ${sc.cards.map((c, i) => `<tr><td><b>${esc(c.firstName)}</b>${demo(c)}</td><td>${c.eligible ? c.classes + "/" + c.goal : "-"}</td><td>${!c.eligible ? '<span class="badge">Not joined</span>' : c.won ? '<span class="badge ok">Achieved</span>' : '<span class="badge bad">Not achieved</span>'}</td><td>${c.totalClasses}</td><td>${c.weeksWon}</td><td>${c.streak}</td><td>${c.bonusPoints}</td><td>${c.optedIn ? c.rank || "-" : "Off"}</td><td class="small">${esc(c.message)}</td><td><button class="btn sm ghost vw" data-i="${i}">View</button></td></tr>`).join("")}
  </tbody></table></div>

  <div class="card mt"><div class="row between"><h3>Needs follow-up · week ${w}</h3><span class="badge warn">${follow.length}</span></div>
    <p class="small muted">Eligible participants who didn't reach ${s.weeklyGoal} classes in week ${w}.</p>
    <div class="won-grid">${follow.map((c) => `<span class="pill">${esc(c.firstName)} · ${c.classes}/${c.goal} · ${c.mobile}</span>`).join("") || '<span class="small muted">Nobody, great week!</span>'}</div></div>

  <div class="card mt">
    <div class="row between"><h3>Message centre</h3><span class="badge warn">SMS ${s.integrations.sms === "configured" ? "configured" : "integration pending"} · Email ${s.integrations.email === "configured" ? "configured" : "integration pending"}</span></div>
    <p class="small">Messages are never sent automatically. Generate drafts, check and <b>approve</b> them, then send. Until an SMS integration is connected, copy each message (or export the approved list for a bulk SMS tool) and mark it sent. Every step is logged.</p>
    <div class="grid g4" style="gap:10px">${TRIGGERS.map(([k, l, d]) => `<button class="tile gen" data-k="${k}" style="text-align:left;cursor:pointer;font:inherit"><div class="k">${["scorecard", "one_class", "no_class", "new_mission"].includes(k) ? `Week ${w}` : "Any time"}</div><div style="font-weight:700;margin-top:6px">${l}</div><div class="s">${d}</div></button>`).join("")}</div>
    <div class="filters mt2"><select id="msf">${[["draft", "Drafts"], ["approved", "Approved, to send"], ["sent", "Sent"], ["queued", "Emails waiting"], ["cancelled", "Cancelled"], ["", "All"]].map(([v, l]) => `<option value="${v}" ${A.f.msgStatus === v ? "selected" : ""}>${l} (${v ? A.d.messages.filter((m) => m.status === v).length : A.d.messages.length})</option>`).join("")}</select>
      <button class="btn sm ghost" id="mAll">Select all</button>
      ${A.f.msgStatus === "draft" ? `<button class="btn sm ok" id="mApprove">Approve selected</button><button class="btn sm bad" id="mCancel">Cancel selected</button>` : ""}
      ${A.f.msgStatus === "approved" ? `<button class="btn sm" id="mSent">Mark selected as sent</button><button class="btn sm ghost" id="mExp">Export for bulk SMS</button>` : ""}</div>
    <div class="tbl" style="max-height:480px"><table class="t"><thead><tr><th></th><th>To</th><th>Type</th><th>Message</th><th>Status</th><th></th></tr></thead><tbody>
      ${msgs.map((m) => `<tr><td><input type="checkbox" class="mc" value="${m.id}"></td><td><b>${esc(m.firstName)}</b>${demo(m)}<div class="tiny muted">${m.mobile}</div></td><td class="small">${m.channel === "email" ? '<span class="badge terra">Email</span> Welcome email' : esc(TRIGGERS.find((t) => t[0] === m.trigger)?.[1] || m.trigger)}${m.week ? " · wk " + m.week : ""}${m.error ? `<div class="tiny" style="color:var(--bad)">${esc(m.error)}</div>` : ""}</td>
        <td class="small" style="max-width:460px">${esc(m.text)}${m.channel === "email" ? `<div class="tiny muted">to ${esc(m.email)}</div>` : `<div class="tiny muted">${m.text.length} chars${m.text.length > 160 ? " (" + Math.ceil(m.text.length / 153) + " SMS)" : ""}</div>`}</td>
        <td><span class="badge ${m.status === "sent" ? "ok" : m.status === "approved" ? "terra" : m.status === "cancelled" ? "" : "warn"}">${m.status === "queued" ? "waiting" : m.status}</span><div class="tiny muted">${m.approvedBy ? "OK " + esc(m.approvedBy) : ""}${m.sentAt ? "<br>Sent " + fmtDateTime(m.sentAt) : ""}</div></td>
        <td><button class="btn sm ghost cp" data-id="${m.id}">Copy</button>${m.status === "draft" ? ` <button class="btn sm ghost me" data-id="${m.id}">Edit</button>` : ""}</td></tr>`).join("") || `<tr><td colspan=6 class="center muted">No messages.</td></tr>`}
    </tbody></table></div>
  </div>`;
  bindWeek();
  $$(".vw").forEach((b) => (b.onclick = () => modal(scorecardHTML(sc.cards[b.dataset.i]))));
  $("#scGen").onclick = async () => {
    await aapi("/admin/scorecards/generate", { method: "POST", body: { week: w } });
    toast("Scorecards generated");
    pgScorecards(el);
  };
  $("#scCsv").onclick = () => downloadFile(`sunshine-six-scorecards-week${w}.csv`, toCSV(sc.cards, [
    { label: "First name", get: "firstName" }, { label: "Mobile", get: "mobile" }, { label: "Email", get: "email" }, { label: "Week", get: "week" }, { label: "Classes", get: "classes" },
    { label: "Goal achieved", get: (c) => (!c.eligible ? "Not joined" : c.won ? "Yes" : "No") }, { label: "Total classes", get: "totalClasses" }, { label: "Weeks won", get: "weeksWon" },
    { label: "Streak", get: "streak" }, { label: "Bonus points", get: "bonusPoints" }, { label: "Rank", get: (c) => (c.optedIn ? c.rank || "" : "Opted out") }, { label: "Next mission", get: "nextMission" }, { label: "Message", get: "message" },
  ]));
  $("#scPrint").onclick = () => {
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Sunshine Six scorecards week ${w}</title><link rel="stylesheet" href="${location.origin}/styles.css"><style>body{padding:20px}.modal{box-shadow:none;margin:0 auto 20px;border:1px solid #e4d8ca}</style></head><body>${sc.cards.map((c) => `<div class="modal print-card">${scorecardHTML(c)}</div>`).join("")}</body></html>`;
    downloadFile(`sunshine-six-scorecards-week${w}.html`, html, "text/html");
  };
  $$(".gen").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.k;
    const week = ["scorecard", "one_class", "no_class", "new_mission"].includes(k) ? w : 0;
    try {
      const r = await aapi("/admin/messages/generate", { method: "POST", body: { trigger: k, week } });
      toast(`${r.created} draft message${r.created === 1 ? "" : "s"} created`);
      A.f.msgStatus = "draft";
      await refresh(true);
    } catch (e) {
      toast(e.message);
    }
  }));
  $("#msf").onchange = (e) => { A.f.msgStatus = e.target.value; render(); };
  $("#mAll").onclick = () => $$(".mc").forEach((c) => (c.checked = true));
  const sel = () => $$(".mc:checked").map((c) => c.value);
  const bulk = async (status) => {
    const ids = sel();
    if (!ids.length) return toast("Select messages first");
    const r = await aapi("/admin/messages/status", { method: "POST", body: { ids, status } });
    toast(`${r.updated} updated`);
    refresh(true);
  };
  if ($("#mApprove")) $("#mApprove").onclick = () => bulk("approved");
  if ($("#mCancel")) $("#mCancel").onclick = () => bulk("cancelled");
  if ($("#mSent")) $("#mSent").onclick = () => bulk("sent");
  if ($("#mExp")) $("#mExp").onclick = () => downloadFile(`sunshine-six-sms-approved-${A.d.today}.csv`, toCSV(A.d.messages.filter((m) => m.status === "approved"), [{ label: "Mobile", get: "mobile" }, { label: "First name", get: "firstName" }, { label: "Message", get: "text" }]));
  $$(".cp").forEach((b) => (b.onclick = () => copyText(A.d.messages.find((m) => m.id === b.dataset.id).text)));
  $$(".me").forEach((b) => (b.onclick = () => {
    const m = A.d.messages.find((x) => x.id === b.dataset.id);
    const md = modal(`<h3>Edit message to ${esc(m.firstName)}</h3><textarea id="mt" style="min-height:160px">${esc(m.text)}</textarea><div class="row mt"><button class="btn" id="ms">Save and approve</button></div>`);
    $("#ms", md.el).onclick = async () => {
      await aapi("/admin/messages/status", { method: "POST", body: { ids: [m.id], status: "approved", text: $("#mt", md.el).value } });
      md.close();
      refresh(true);
    };
  }));
}
function scorecardHTML(c) {
  return `<div class="eyebrow">Sunshine Six · Week ${c.week} scorecard · ${fmtDate(c.range.start, true)} to ${fmtDate(c.range.end, true)}</div>
  <h2 style="margin-top:6px">${esc(c.firstName)}${demo(c)}</h2>
  <div class="grid g4" style="gap:8px">
    <div class="tile"><div class="k">Classes</div><div class="v">${c.classes}/${c.goal}</div></div>
    <div class="tile"><div class="k">Weekly goal</div><div class="v" style="font-size:18px">${!c.eligible ? "Not joined" : c.won ? "Achieved" : "Not achieved"}</div></div>
    <div class="tile"><div class="k">Total classes</div><div class="v">${c.totalClasses}</div><div class="s">target ${c.target}</div></div>
    <div class="tile"><div class="k">Weeks won</div><div class="v">${c.weeksWon}</div></div>
    <div class="tile"><div class="k">Streak</div><div class="v">${c.streak}</div></div>
    <div class="tile"><div class="k">Bonus points</div><div class="v">${c.bonusPoints}</div></div>
    <div class="tile"><div class="k">Leaderboard</div><div class="v">${c.optedIn ? (c.rank ? "#" + c.rank : "-") : "Off"}</div></div>
    <div class="tile"><div class="k">Next mission</div><div style="font-weight:700;margin-top:6px">${esc(c.nextMission || "TBC")}</div></div>
  </div>
  <p class="mt"><b>${esc(c.message)}</b></p>
  <a class="btn block" href="${esc(c.bookingUrl)}" target="_blank" rel="noopener">Book your week</a>`;
}

// ---------- Reports ----------
function pgReports(el) {
  const d = A.d, s = S_();
  el.innerHTML = pageTop("Reports", "Exports, backups and audit log") + `
  <div class="grid g3">
    ${[["rParts", "Participants", "All registration details and progress"], ["rAtt", "Attendance records", "Every class counted, with source"], ["rWeekly", "Weekly progress", "One row per participant per week"],
      ["rLb", "Leaderboards", "All weeks, all participants"], ["rSubs", "Mission submissions", "Status, points and consent"],
      ["rMsgs", "Notification log", "Every generated, approved and sent message"], ["rAudit", "Audit log", "Manual attendance, points and admin changes"], ["rBackup", "Full backup (JSON)", "Download a complete copy of the database"]]
      .map(([id, l, dsc]) => `<button class="tile" id="${id}" style="text-align:left;cursor:pointer;font:inherit"><div style="font-weight:800">${l}</div><div class="s">${dsc}</div></button>`).join("")}
  </div>
  <div class="card mt"><h3>Audit log</h3><p class="small muted">Latest 300 admin actions. Every manual attendance change, point change, approval, setting change and import is recorded.</p>
    <div class="tbl" style="max-height:480px"><table class="t"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead><tbody>
    ${d.audit.map((a) => `<tr><td class="small">${fmtDateTime(a.at)}</td><td>${esc(a.by)}</td><td><span class="badge">${esc(a.action)}</span></td><td class="small" style="max-width:520px;word-break:break-word">${esc(auditText(a))}</td></tr>`).join("")}
    </tbody></table></div></div>`;
  $("#rParts").onclick = () => exportParticipants(d.participants);
  $("#rAtt").onclick = exportAttendanceRecords;
  $("#rWeekly").onclick = () => {
    const rows = d.participants.flatMap((p) => p.stats.weeks.map((w) => ({ p, w })));
    downloadFile(`sunshine-six-weekly-progress-${d.today}.csv`, toCSV(rows, [{ label: "Participant ID", get: (r) => r.p.id }, { label: "First name", get: (r) => r.p.firstName }, { label: "Week", get: (r) => r.w.week }, { label: "Eligible", get: (r) => (r.w.eligible ? "Yes" : "Before joining") }, { label: "Classes", get: (r) => r.w.classes }, { label: "Week won", get: (r) => (r.w.won ? "Yes" : "No") }, { label: "Class points", get: (r) => r.w.classPoints }, { label: "Mission points", get: (r) => r.w.missionPoints }, { label: "Photo points", get: (r) => r.w.photoPoints }, { label: "Adjustments", get: (r) => r.w.adjustPoints }, { label: "Total points", get: (r) => r.w.points }]));
  };
  $("#rLb").onclick = () => {
    const all = [];
    for (let k = 1; k <= s.weeks; k++) d.boards[k].forEach((r) => all.push({ week: k, ...r }));
    downloadFile(`sunshine-six-leaderboards-${d.today}.csv`, toCSV(all, [{ label: "Week", get: "week" }, { label: "Rank", get: "rank" }, { label: "First name", get: "firstName" }, { label: "Public", get: (r) => (r.consent ? "Yes" : "Hidden") }, { label: "Classes", get: "classes" }, { label: "Class points", get: "classPoints" }, { label: "Mission points", get: "missionPoints" }, { label: "Photo points", get: "photoPoints" }, { label: "Adjustments", get: "adjustPoints" }, { label: "Total", get: "points" }]));
  };
  $("#rSubs").onclick = () => downloadFile(`sunshine-six-submissions-${d.today}.csv`, toCSV(d.submissions, [{ label: "Participant", get: "firstName" }, { label: "Mission", get: "missionTitle" }, { label: "Week", get: "week" }, { label: "Status", get: "status" }, { label: "Points", get: "points" }, { label: "OK to share", get: (x) => (x.shareConsent ? "Yes" : "No") }, { label: "Link", get: "link" }, { label: "Text", get: "text" }]));
  $("#rMsgs").onclick = () => downloadFile(`sunshine-six-notification-log-${d.today}.csv`, toCSV(d.messages, [{ label: "Created", get: "createdAt" }, { label: "To", get: "firstName" }, { label: "Mobile", get: "mobile" }, { label: "Type", get: "trigger" }, { label: "Week", get: "week" }, { label: "Message", get: "text" }, { label: "Status", get: "status" }, { label: "Approved by", get: "approvedBy" }, { label: "Sent at", get: "sentAt" }, { label: "Sent via", get: "sentVia" }]));
  $("#rAudit").onclick = () => downloadFile(`sunshine-six-audit-${d.today}.csv`, toCSV(d.audit, [{ label: "When", get: "at" }, { label: "Who", get: "by" }, { label: "Action", get: "action" }, { label: "Details", get: (a) => JSON.stringify(a.detail) }]));
  $("#rBackup").onclick = async () => {
    const res = await fetch("/api/admin/backup", { headers: { authorization: "Bearer " + A.token } });
    if (!res.ok) return toast("Backup failed");
    downloadFile(`sunshine-six-backup-${d.today}.json`, await res.blob());
  };
}
function auditText(a) {
  const x = a.detail || {};
  switch (a.action) {
    case "attendance.add": return `Added class for ${x.firstName}: ${x.date} ${x.time || ""} ${x.className}. Reason: ${x.reason}`;
    case "attendance.remove": return `Removed class for ${x.firstName}: ${x.record?.date} ${x.record?.className}. Reason: ${x.reason}`;
    case "attendance.import": return `Import ${x.id} (${x.fileName}): ${x.summary?.new} new, ${x.summary?.duplicate} duplicate, ${x.summary?.unmatched} unmatched`;
    case "points.adjust": return `${x.points > 0 ? "+" : ""}${x.points} pts for ${x.firstName}, week ${x.week}. Reason: ${x.reason}`;
    case "submission.review": return `${x.mission}: ${x.from} to ${x.to}${x.to === "approved" ? ` (+${x.points})` : ""}`;
    case "participant.update": return `${x.firstName}: ${Object.entries(x.changes || {}).map(([k, v]) => `${k} ${JSON.stringify(v.from)} to ${JSON.stringify(v.to)}`).join("; ") || "no changes"}`;
    default: return JSON.stringify(x);
  }
}

// ---------- Settings ----------
function sheetStatusHTML() {
  const st = A.d.sheet;
  if (!S_().sheetsWebhookUrl) return `<p class="small muted mb0">Not connected yet. Set it up in <a href="#/settings">Settings</a>.</p>`;
  if (!st) return `<p class="small muted mb0">Connected. Waiting for the first sync.</p>`;
  return `<p class="small mb0">${st.ok ? `<span class="badge ok">Up to date</span> Last synced ${fmtDateTime(st.lastOkAt || st.lastAt)}${st.rows ? ` · ${st.rows} rows` : ""}` : `<span class="badge bad">Sync problem</span> ${esc(st.error || "")}${st.lastOkAt ? `<br><span class="tiny muted">Last good sync ${fmtDateTime(st.lastOkAt)}</span>` : ""}`}</p>`;
}

function pgSettings(el) {
  const s = S_();
  const appUrl = s.appUrl || location.origin;
  el.innerHTML = pageTop("Settings", "Challenge configuration") + `
  <div class="grid g2">
    <form class="card" id="sf">
      <h3>Challenge</h3>
      <div class="grid g2" style="gap:0 12px">
        <label class="f"><span>Start date (Monday of week 1)</span><input type="date" name="startDate" value="${s.startDate}"></label>
        <label class="f"><span>Last attendance date</span><input type="date" name="endDate" value="${s.endDate}"></label>
        <label class="f"><span>Finale date</span><input type="date" name="finaleDate" value="${s.finaleDate}"></label>
        <label class="f"><span>Weekly class goal</span><input type="number" name="weeklyGoal" value="${s.weeklyGoal}" min="1"></label>
        <label class="f"><span>Points per class</span><input type="number" name="pointsPerClass" value="${s.pointsPerClass}" min="0"></label>
        <label class="f"><span>Max class points per week (0 = no cap)</span><input type="number" name="maxClassPointsPerWeek" value="${s.maxClassPointsPerWeek}" min="0"></label>
        <label class="f"><span>Weeks won for Holiday Pass</span><input type="number" name="holidayPassWeeks" value="${s.holidayPassWeeks}" min="1" max="6"></label>
      </div>
      <p class="tiny muted">Second Wind joiners need all the weeks in their own period, up to this number.</p>
      <label class="f"><span>Booking page link (BOOK YOUR WEEK button)</span><input type="url" name="bookingUrl" value="${esc(s.bookingUrl)}"></label>
      <label class="f"><span>App link (used in SMS)</span><input type="url" name="appUrl" value="${esc(appUrl)}"></label>
      <label class="f"><span>Mindbody statuses that count as attended (comma separated)</span><input type="text" name="attendedStatuses" value="${esc(s.attendedStatuses.join(", "))}"></label>
      <label class="check"><input type="checkbox" name="registrationOpen" ${s.registrationOpen ? "checked" : ""}><span>Registrations open (Second Wind joiners can sign up during the challenge)</span></label>
      <h3 class="mt2">Admin accounts</h3>
      <label class="f"><span>Admin emails (one per line)</span><textarea name="adminEmails" style="min-height:70px">${esc((s.adminEmails || ["maroochydore@studiopilates.com"]).join("\n"))}</textarea></label>
      <p class="tiny muted">maroochydore@studiopilates.com is always an admin. All admins use the team password (ADMIN_PASSWORD in Netlify).</p>
      <h3 class="mt2">Studio socials (used in missions)</h3>
      <label class="f"><span>Instagram link</span><input type="url" name="instagramUrl" value="${esc(s.instagramUrl)}"></label>
      <label class="f"><span>Instagram handle to tag</span><input type="text" name="instagramHandle" value="${esc(s.instagramHandle)}"></label>
      <label class="f"><span>Facebook page link</span><input type="url" name="facebookUrl" value="${esc(s.facebookUrl)}"></label>
      <div class="serr"></div><button class="btn mt">Save settings</button>
    </form>
    <div>
      <div class="card"><h3>Registration QR code</h3><p class="small muted">Print this for reception. It opens the sign-up page.</p>
        <div id="qr" style="background:#fff;padding:16px;border-radius:14px;display:inline-block"></div>
        <p class="small"><b>${esc(appUrl)}</b></p><div class="row"><button class="btn sm ghost" id="qrDl">Download QR</button><button class="btn sm ghost" id="cpUrl">Copy link</button></div></div>
      <div class="card" id="sheetCard"><div class="row between"><h3>Google Sheet</h3>${s.sheetsWebhookUrl ? '<span class="badge ok">Connected</span>' : '<span class="badge warn">Not connected</span>'}</div>
        <p class="small">Every registration, login, app visit, mission and progress update is copied to the <b>sunshine six</b> Google Sheet automatically (within about a minute, plus a catch-up every 10 minutes).</p>
        ${sheetStatusHTML()}
        <details class="more mt" ${s.sheetsWebhookUrl ? "" : "open"}><summary>${s.sheetsWebhookUrl ? "Reconnect or change the sheet" : "Connect the sheet (one-time, about 2 minutes)"}</summary>
          <ol class="small" style="padding-left:18px">
            <li>Open the <a href="https://docs.google.com/spreadsheets/d/1Ecg8HOySpDz2E-fPDzbcxwcVLSKcmy0O9l7z81KRuSM/edit" target="_blank" rel="noopener">sunshine six Google Sheet</a> (signed in as the sheet's owner).</li>
            <li>Click <b>Extensions &gt; Apps Script</b>. Delete anything in the editor.</li>
            <li><button type="button" class="btn sm ghost" id="cpScript">Copy the sync script</button> and paste it in. Click <b>Save</b>.</li>
            <li>Click <b>Deploy &gt; New deployment</b>, choose type <b>Web app</b>. Set <b>Execute as: Me</b> and <b>Who has access: Anyone</b>. Click <b>Deploy</b> and allow the permissions Google asks for.</li>
            <li>Back in the editor, choose <b>authorizeEmail</b> in the function menu and click <b>Run</b>, then allow the email permission. (This lets the welcome email send.)</li>
            <li>Copy the <b>Web app URL</b> (ends in /exec), paste it below and click Connect.</li>
          </ol>
          <div class="row"><input type="url" id="sheetUrl" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(s.sheetsWebhookUrl)}" style="flex:1;min-width:200px"><button type="button" class="btn sm" id="sheetSave">Connect</button></div>
          <p class="tiny muted mt mb0">The script includes a private key so only this app can write to your sheet.</p>
        </details>
        <div class="row mt"><button type="button" class="btn sm ghost" id="sheetSync" ${s.sheetsWebhookUrl ? "" : "disabled"}>Sync now</button><a class="btn sm ghost" href="https://docs.google.com/spreadsheets/d/1Ecg8HOySpDz2E-fPDzbcxwcVLSKcmy0O9l7z81KRuSM/edit" target="_blank" rel="noopener">Open sheet</a></div>
      </div>
      <div class="card" id="emailCard"><div class="row between"><h3>Welcome email</h3>${s.welcomeEmailEnabled ? (s.sheetsWebhookUrl ? '<span class="badge ok">Sending automatically</span>' : '<span class="badge warn">Waiting for Google connection</span>') : '<span class="badge">Off</span>'}</div>
        <p class="small">Every new sign-up gets a welcome email straight away, sent through the Google connection above. Emails that can't be sent yet are queued and retried every 10 minutes.</p>
        <label class="check"><input type="checkbox" id="weOn" ${s.welcomeEmailEnabled ? "checked" : ""}><span>Send the welcome email automatically</span></label>
        <label class="f"><span>Reply-to address</span><input type="email" id="weReply" value="${esc(s.replyToEmail || "maroochydore@studiopilates.com")}"></label>
        <label class="f"><span>Subject</span><input type="text" id="weSubj" value="${esc(s.welcomeEmailSubject)}"></label>
        <label class="f"><span>Message</span><textarea id="weBody" style="min-height:260px">${esc(s.welcomeEmailBody)}</textarea></label>
        <p class="tiny muted">Placeholders: {client_name} {participant_id} {start_date} {end_date} {instagram} {second_wind_note}. Lines starting with "- " become bullet points. Dashboard and Book your week buttons are added automatically.</p>
        <div class="row"><button type="button" class="btn sm" id="weSave">Save email</button><button type="button" class="btn sm ghost" id="wePrev">Preview</button></div>
        <div class="row mt"><input type="email" id="weTo" placeholder="Send a test to…" value="maroochydore@studiopilates.com" style="flex:1;min-width:180px"><button type="button" class="btn sm ghost" id="weTest" ${s.sheetsWebhookUrl ? "" : "disabled"}>Send test</button></div>
      </div>
      <div class="card"><h3>Integrations</h3>
        ${[["mindbody", "Mindbody API", "Weekly CSV upload is active. Daily API sync and auto-tagging are pending."], ["sms", "SMS sending", "Messages are drafted and approved here, then sent manually or via bulk SMS export."], ["email", "Email sending", "Email templates use the same approved messages."]]
          .map(([k, l, d]) => `<div class="row between" style="padding:10px 0;border-bottom:1px solid var(--line)"><div><b>${l}</b><div class="tiny muted">${d}</div></div><span class="badge ${s.integrations[k] === "configured" ? "ok" : "warn"}">${s.integrations[k] === "configured" ? "Configured" : "Pending"}</span></div>`).join("")}
      </div>
      <div class="card"><h3>Testing tools</h3>
        <label class="f"><span>Preview date (pretend today is…)</span><input type="date" id="pvd" value="${s.previewDate}"></label>
        <div class="row"><button class="btn sm ghost" id="pvSet">Set preview date</button><button class="btn sm ghost" id="pvClr">Clear (use real date)</button></div>
        <p class="tiny muted mt">Lets you walk through any week before the challenge starts. Clear it before launch.</p>
        <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
        <p class="small"><b>Demo data</b> adds 24 sample participants (DEMO-01 to DEMO-24) with sample attendance, logins and submissions, all labelled DEMO.</p>
        <div class="row"><button class="btn sm ghost" id="dLoad">Load demo data</button><button class="btn sm bad" id="dClr">Remove all demo data</button></div>
      </div>
    </div>
  </div>
  <form class="card mt" id="tf"><h3>SMS and email templates</h3>
    <p class="small muted">Placeholders: {client_name} {week} {classes} {won_text} {total} {weeks_won} {encouragement} {booking_link} {app_link} {mission_title} {points}</p>
    ${Object.entries(s.smsTemplates).map(([k, v]) => `<label class="f"><span>${esc(TRIGGERS.find((t) => t[0] === k)?.[1] || k)}</span><textarea name="${k}" style="min-height:70px">${esc(v)}</textarea></label>`).join("")}
    <button class="btn">Save templates</button></form>`;
  const save = async (body, msg = "Saved") => {
    try {
      await aapi("/admin/settings", { method: "PUT", body });
      toast(msg);
      refresh(true);
    } catch (e) {
      toast(e.message, 4000);
    }
  };
  $("#sf").onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    save({
      startDate: f.startDate.value, endDate: f.endDate.value, finaleDate: f.finaleDate.value, weeklyGoal: f.weeklyGoal.value,
      pointsPerClass: f.pointsPerClass.value, maxClassPointsPerWeek: f.maxClassPointsPerWeek.value, holidayPassWeeks: f.holidayPassWeeks.value, bookingUrl: f.bookingUrl.value,
      appUrl: f.appUrl.value, attendedStatuses: f.attendedStatuses.value.split(","), registrationOpen: f.registrationOpen.checked,
      adminEmails: f.adminEmails.value.split(/[\n,]/).map((x) => x.trim()).filter(Boolean),
      instagramUrl: f.instagramUrl.value, instagramHandle: f.instagramHandle.value, facebookUrl: f.facebookUrl.value,
    });
  };
  $("#tf").onsubmit = (e) => {
    e.preventDefault();
    const t = {};
    Object.keys(s.smsTemplates).forEach((k) => (t[k] = e.target[k].value));
    save({ smsTemplates: t }, "Templates saved");
  };
  $("#pvSet").onclick = () => save({ previewDate: $("#pvd").value }, "Preview date set");
  $("#pvClr").onclick = () => save({ previewDate: "" }, "Using the real date");
  $("#dLoad").onclick = async () => {
    const r = await aapi("/admin/demo/load", { method: "POST" });
    toast(`${r.loaded} demo participants loaded`);
    refresh(true);
  };
  $("#dClr").onclick = async () => {
    if (!confirm("Remove all DEMO participants, their attendance, submissions and messages? Real participants are not affected.")) return;
    const r = await aapi("/admin/demo/clear", { method: "POST" });
    toast(`${r.removed} demo participants removed`);
    refresh(true);
  };
  $("#cpUrl").onclick = () => copyText(appUrl);
  $("#weSave").onclick = () => save({ welcomeEmailEnabled: $("#weOn").checked, replyToEmail: $("#weReply").value, welcomeEmailSubject: $("#weSubj").value, welcomeEmailBody: $("#weBody").value }, "Welcome email saved");
  $("#weOn").onchange = () => save({ welcomeEmailEnabled: $("#weOn").checked }, $("#weOn").checked ? "Welcome email on" : "Welcome email off");
  $("#wePrev").onclick = async () => {
    await aapi("/admin/settings", { method: "PUT", body: { welcomeEmailSubject: $("#weSubj").value, welcomeEmailBody: $("#weBody").value, replyToEmail: $("#weReply").value } });
    const m = await aapi("/admin/email/preview");
    const md = modal(`<div class="eyebrow">Preview (sample client "Sam")</div><h3 style="margin-top:6px">${esc(m.subject)}</h3><iframe id="weFrame" style="width:100%;height:70vh;border:1px solid var(--line);border-radius:12px;background:#fff"></iframe>`, { wide: true });
    $("#weFrame", md.el).srcdoc = m.html;
  };
  $("#weTest").onclick = async () => {
    try {
      await aapi("/admin/email/test", { method: "POST", body: { to: $("#weTo").value } });
      toast("Test email sent. Check the inbox (and spam).", 4000);
    } catch (e) {
      toast(e.message, 6000);
    }
  };
  $("#cpScript").onclick = async () => {
    const r = await aapi("/admin/sheet/script");
    copyText(r.code);
    toast("Script copied. Paste it into Apps Script.");
  };
  $("#sheetSave").onclick = async () => {
    try {
      await aapi("/admin/settings", { method: "PUT", body: { sheetsWebhookUrl: $("#sheetUrl").value.trim() } });
      const r = await aapi("/admin/sheet/sync", { method: "POST" });
      toast(r.ok ? "Connected! Your sheet is filling up now." : r.error || r.skipped, 5000);
      refresh(true);
    } catch (e) {
      toast(e.message, 5000);
    }
  };
  $("#sheetSync").onclick = async () => {
    toast("Syncing to Google Sheet…");
    const r = await aapi("/admin/sheet/sync", { method: "POST" });
    toast(r.ok ? `Synced ${r.rows} rows` : r.error || r.skipped, 5000);
    refresh(true);
  };
  loadQR(appUrl);
}
async function loadQR(url) {
  if (!window.qrcode) {
    await new Promise((res) => {
      const sc = document.createElement("script");
      sc.src = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js";
      sc.onload = res;
      sc.onerror = res;
      document.head.appendChild(sc);
    });
  }
  if (!window.qrcode) return ($("#qr").textContent = "QR library unavailable");
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  $("#qr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: false });
  $("#qrDl").onclick = () => {
    const cv = document.createElement("canvas");
    const n = qr.getModuleCount(), cell = 16, m = 4;
    cv.width = cv.height = (n + m * 2) * cell;
    const g = cv.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = "#2a1f1a";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + m) * cell, (r + m) * cell, cell, cell);
    cv.toBlob((b) => downloadFile("sunshine-six-registration-qr.png", b));
  };
}

// ---------- boot ----------
(async () => {
  if (!A.token) return renderLogin();
  try {
    await refresh();
  } catch (e) {
    renderLogin(e.status === 401 ? "" : e.message);
  }
})();

// Sunshine Six participant app
const S = {
  token: localStorage.getItem("ss_token") || "",
  pub: null,
  me: null,
  lbWeek: null,
  wwWeek: null,
  reg: { clientType: "", classDays: [], classTimes: [] },
};

const view = () => $("#view");
const loggedIn = () => !!S.token;

function setToken(t) {
  S.token = t || "";
  if (t) localStorage.setItem("ss_token", t);
  else localStorage.removeItem("ss_token");
  S.me = null;
}

async function loadPub(week) {
  S.pub = await api("/public" + (week ? "?week=" + week : ""));
  $("#demoBanner").classList.toggle("hidden", !S.pub.demoActive);
  const s = S.pub.settings;
  $("#mDates").textContent = `${fmtDate(s.startDate, true)} to ${fmtDate(s.finaleDate, true)}`;
  let status = "";
  if (S.pub.cw === 0) status = `<span>Starts in</span><b>${daysBetween(S.pub.today, s.startDate)} days</b>`;
  else if (S.pub.cw <= s.weeks) status = `<span>Now</span><b>Week ${S.pub.cw} of ${s.weeks}</b>`;
  else status = `<span>Status</span><b>Finished</b>`;
  $("#mStatus").innerHTML = status;
  return S.pub;
}
async function loadMe() {
  try {
    S.me = await api("/me", { token: S.token });
  } catch (e) {
    if (e.status === 401) {
      setToken("");
      location.hash = "#/login";
    }
    throw e;
  }
  return S.me;
}

const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  join: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  attendance: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8.5 15l2 2 4-4"/>',
  progress: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 9 9h-9z"/>',
  missions: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
  leaderboard: '<path d="M4 20V12h4v8M10 20V6h4v14M16 20v-5h4v5"/>',
  weekwon: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  login: '<path d="M10 17l5-5-5-5M15 12H3M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/>',
};
function tabs(route) {
  const items = loggedIn()
    ? [["home", "Home", "Home"], ["attendance", "My Attendance", "Attendance"], ["missions", "Missions", "Missions"], ["leaderboard", "Leaderboard", "Board"], ["weekwon", "Week Won", "Week Won"], ["profile", "My Profile", "Profile"]]
    : [["join", "Details", "Join"], ["missions", "Missions", "Missions"], ["leaderboard", "Leaderboard", "Board"], ["weekwon", "Week Won", "Week Won"], ["login", "Log in", "Log in"]];
  $("#tabs").innerHTML = items.map(([r, l]) => `<a href="#/${r}" class="${route === r ? "active" : ""}">${l}</a>`).join("");
  $("#bottomNav").innerHTML = items.map(([r, , short]) => `<a href="#/${r}" class="${route === r ? "active" : ""}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[r]}</svg><span>${short}</span></a>`).join("");
  const a = $("#tabs a.active");
  if (a) a.scrollIntoView({ inline: "center", block: "nearest" });
}

async function route() {
  let r = (location.hash.replace(/^#\/?/, "") || "").split("?")[0];
  if (!r) r = loggedIn() ? "home" : "join";
  if (r === "progress") r = "attendance";
  if (loggedIn() && (r === "join" || r === "login")) r = "home";
  if (!loggedIn() && ["home", "attendance", "profile"].includes(r)) r = "login";
  tabs(r);
  view().innerHTML = loadingHTML;
  try {
    const pages = { join: pageJoin, login: pageLogin, welcome: pageWelcome, home: pageHome, attendance: pageProgress, missions: pageMissions, leaderboard: pageLeaderboard, weekwon: pageWeekWon, profile: pageProfile };
    await (pages[r] || pageJoin)();
  } catch (e) {
    view().innerHTML = `<div class="card"><h3>Hmm, that didn't load</h3><p class="muted">${esc(e.message)}</p><button class="btn" onclick="route()">Try again</button></div>`;
  }
  window.scrollTo({ top: 0 });
}
window.addEventListener("hashchange", route);

// ---------- Join / register ----------
async function pageJoin() {
  const pub = await loadPub();
  const s = pub.settings;
  const regOpen = s.registrationOpen && pub.cw <= s.weeks;
  const secondWind = pub.cw >= 2 && pub.cw <= s.weeks;
  view().innerHTML = `
  <div class="split">
    <div>
      <h2>Your summer of showing up starts here.</h2>
      <p>Summer on the Sunshine Coast is beautiful, busy and full of reasons to skip a class. Sunshine Six is our way of keeping you strong, consistent and connected to the studio community right through the holidays.</p>
      <p>This isn't about smashing it out or burning out. It's about showing up for yourself, week after week.</p>
      <p><b>The commitment is simple: 2 classes a week for 6 weeks. That's 12 classes.</b></p>
      ${secondWind ? `<div class="card accent" style="margin:18px 0"><div class="eyebrow">Second Wind</div><h3>Joining now? You haven't missed out.</h3><p class="mb0">Late joiners start from this week (week ${pub.cw}). Weeks before you joined don't count against you, and you can win this week's leaderboard straight away.</p></div>` : ""}
      <div class="card dark" style="margin:22px 0 16px">
        <div class="eyebrow">Your reward</div>
        <p style="margin:8px 0 0">Hit your 2 classes each week to win the week. Every week you win moves you closer to your <b>Sunshine Six Holiday Pass</b>. Win all six and you're a Sunshine Six finisher, celebrated at the finale.</p>
      </div>
      <div class="card accent">
        <div class="eyebrow" style="color:var(--terra)">Bonus: points and missions</div>
        <p style="margin:8px 0 0">Every class earns ${s.pointsPerClass} point. Complete optional weekly missions to earn bonus points and climb the weekly leaderboard, which resets every Monday. Missions are the fun extra layer. Your weekly goal is always about your 2 classes, never your points.</p>
      </div>
      <div class="card" style="margin-top:16px">
        <div class="eyebrow">How it works</div>
        <ol class="list-steps mt">
          <li><b>Sign up</b> with the same email and mobile you use for your Studio Pilates bookings.</li>
          <li><b>Book and attend 2 classes</b> every week, Monday to Sunday.</li>
          <li><b>Watch your progress</b> update each week from the studio's attendance records.</li>
          <li><b>Do the missions</b> for bonus points and share the love on socials.</li>
          <li><b>Celebrate at the finale</b> on ${fmtDate(s.finaleDate, true)}.</li>
        </ol>
      </div>
      <div class="card" style="margin-top:16px">
        <div class="eyebrow">Fine print</div>
        <ul class="small" style="padding-left:18px;margin:10px 0 0">
          <li>Open to Studio Pilates Maroochydore members and class pack holders.</li>
          <li>Only classes you actually attend count. Bookings, late cancels and no-shows don't.</li>
          <li>Classes must be attended between ${fmtDate(s.startDate, true)} and ${fmtDate(s.endDate, true)}.</li>
          <li>Bonus points never replace the 2-classes-a-week goal.</li>
          <li>Only first names appear publicly, and you can opt out of the leaderboard anytime.</li>
        </ul>
      </div>
    </div>
    <div>
      <div class="card" id="regCard">
        ${regOpen ? regFormHTML(pub) : `<h2>Registrations are closed</h2><p class="muted">Already registered? Log in to see your progress.</p><a class="btn" href="#/login">Log in</a>`}
      </div>
      <p class="center small mt">Already signed up? <a href="#/login">Log in to your dashboard</a></p>
    </div>
  </div>`;
  if (regOpen) bindRegForm(pub);
}

function regFormHTML(pub) {
  const s = pub.settings;
  return `
  <h2 style="font-style:italic">Sign me up</h2>
  <form id="regForm" novalidate>
    <label class="f"><span>First name</span><input type="text" name="firstName" autocomplete="given-name" placeholder="Your first name" required></label>
    <label class="f"><span>Mobile number</span><input type="tel" name="mobile" autocomplete="tel" placeholder="04xx xxx xxx" required></label>
    <label class="f"><span>Email address</span><input type="email" name="email" autocomplete="email" placeholder="you@email.com" required></label>
    <div class="f" style="margin-bottom:16px"><span class="flabel">I am a</span>
      <div class="seg" data-single="clientType"><button type="button" class="chip" data-v="member">Current member</button><button type="button" class="chip" data-v="pack">Pack holder</button></div></div>
    <div style="margin-bottom:16px"><span class="flabel">Usual class days</span>
      <div class="chips" data-multi="classDays">${s.classDays.map((d) => `<button type="button" class="chip" data-v="${d}">${d}</button>`).join("")}</div></div>
    <div style="margin-bottom:16px"><span class="flabel">Usual class times</span>
      <div class="chips" data-multi="classTimes">${s.classTimes.map((d) => `<button type="button" class="chip" data-v="${esc(d)}">${esc(d)}</button>`).join("")}</div></div>
    <label class="f"><span>Instagram handle <span class="opt">(optional)</span></span><input type="text" name="instagram" placeholder="@yourhandle"></label>
    <label class="check"><input type="checkbox" name="leaderboardConsent" checked><span><b>Show me on the leaderboard.</b> Only my first name and points are shown. I can opt out anytime.</span></label>
    <label class="check"><input type="checkbox" name="photoConsent"><span><b>Photo sharing.</b> I'm happy for the studio to reshare photos I submit, only when I tick "OK to share" on that photo.</span></label>
    <label class="check"><input type="checkbox" name="privacyAccepted"><span>I agree to the <a href="#" id="privLink">privacy and photo guidelines</a>, and I'll only upload photos of myself or friends who've said yes.</span></label>
    <div id="regErr"></div>
    <button class="btn big block mt" type="submit">Register now</button>
    <p class="tiny muted center mt mb0">By registering you're committing to 2 classes a week between ${fmtDate(s.startDate)} and ${fmtDate(s.endDate)}.</p>
  </form>`;
}

function privacyModal() {
  modal(`<h2>Privacy and photo guidelines</h2>
  <p><b>What we collect.</b> Your first name, mobile, email, membership type, usual class days and times, optional Instagram handle, app logins and visits, and any mission entries you submit.</p>
  <p><b>Why.</b> To run Sunshine Six: matching your Studio Pilates attendance to your progress, sending you challenge updates, and running the leaderboard and missions. Your details and progress are kept in the studio's private records, including a private Google Sheet the team uses. We won't sell or share your details outside Studio Pilates Maroochydore.</p>
  <p><b>Attendance.</b> Your progress comes from the studio's Mindbody attendance records (classes you attended, not bookings).</p>
  <p><b>Leaderboard.</b> Only your first name appears publicly, and only if you opt in. You can opt out anytime in My Profile.</p>
  <p><b>Photos.</b> Only upload photos of yourself, or friends who have given permission. Please never photograph other clients during class. Submitted photos are private and only seen by the studio team. We will never post your photo publicly without your explicit permission.</p>
  <p class="mb0"><b>Messages.</b> You'll get a welcome email when you sign up, and we may text or email you challenge updates. Reply to the studio anytime to stop.</p>`);
}

function bindRegForm(pub) {
  const f = $("#regForm");
  $("#privLink").onclick = (e) => {
    e.preventDefault();
    privacyModal();
  };
  $$("[data-single]", f).forEach((g) => {
    const key = g.dataset.single;
    $$("[data-v]", g).forEach((b) => (b.onclick = () => {
      S.reg[key] = b.dataset.v;
      $$("[data-v]", g).forEach((x) => x.classList.toggle("on", x === b));
    }));
  });
  $$("[data-multi]", f).forEach((g) => {
    const key = g.dataset.multi;
    $$("[data-v]", g).forEach((b) => (b.onclick = () => {
      const v = b.dataset.v;
      const arr = S.reg[key];
      const i = arr.indexOf(v);
      i >= 0 ? arr.splice(i, 1) : arr.push(v);
      b.classList.toggle("on", i < 0);
    }));
  });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const body = {
      firstName: fd.get("firstName"), mobile: fd.get("mobile"), email: fd.get("email"), instagram: fd.get("instagram"),
      clientType: S.reg.clientType, classDays: S.reg.classDays, classTimes: S.reg.classTimes,
      leaderboardConsent: !!fd.get("leaderboardConsent"), photoConsent: !!fd.get("photoConsent"), privacyAccepted: !!fd.get("privacyAccepted"),
    };
    const errEl = $("#regErr");
    errEl.innerHTML = "";
    const btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    btn.textContent = "Registering…";
    try {
      const r = await api("/register", { method: "POST", body });
      setToken(r.token);
      sessionStorage.setItem("ss_welcome", JSON.stringify(r));
      location.hash = "#/welcome";
    } catch (err) {
      errEl.innerHTML = `<div class="err">${esc(err.message)}${err.status === 409 ? ` <a href="#/login">Log in</a>` : ""}</div>`;
      btn.disabled = false;
      btn.textContent = "Register now";
    }
  };
}

async function pageWelcome() {
  if (!loggedIn()) return (location.hash = "#/join");
  const [me, pub] = await Promise.all([loadMe(), loadPub()]);
  const p = me.participant;
  const s = pub.settings;
  const sw = p.startWeek > 1;
  tabs("home");
  view().innerHTML = `
  <div class="card center" style="max-width:680px;margin:0 auto;padding:36px 26px">
    <div class="eyebrow" style="color:var(--terra)">You're in!</div>
    <h1 style="font-style:italic">Hey, ${esc(p.firstName)}! Welcome to Sunshine Six.</h1>
    <p class="muted">Your participant ID is <b style="color:var(--espresso)">${esc(p.id)}</b></p>
    <p class="small muted">We've sent a welcome email to <b style="color:var(--espresso)">${esc(p.email)}</b>. If it's not in your inbox, check your spam folder.</p>
    ${sw ? `<div class="note" style="margin:14px 0"><b>Second Wind:</b> your Sunshine Six runs from week ${p.startWeek} to week ${s.weeks}. Your personal goal is ${me.stats.target} classes, and earlier weeks don't count against you.</div>` : ""}
    <div style="text-align:left;margin:24px auto 0;max-width:460px">
      <ol class="list-steps">
        <li><b>Book 2 classes</b> for ${pub.cw >= 1 && pub.cw <= s.weeks ? "this week" : `week 1 (from ${fmtDate(s.startDate, true)})`}.</li>
        <li><b>Attend them.</b> Your progress updates after the studio uploads attendance each Monday.</li>
        <li><b>Try the missions</b> for bonus points on the weekly leaderboard.</li>
        <li><b>Save this page</b> to your home screen so your dashboard is one tap away.</li>
      </ol>
    </div>
    <div class="row" style="justify-content:center;margin-top:18px">
      <a class="btn big" href="${esc(s.bookingUrl)}" target="_blank" rel="noopener">Book your week</a>
      <a class="btn big ghost" href="#/home">Go to my dashboard</a>
    </div>
  </div>`;
}

// ---------- Login ----------
async function pageLogin() {
  await loadPub();
  view().innerHTML = `
  <div class="card" style="max-width:460px;margin:0 auto">
    <h2>Welcome back</h2>
    <p class="muted small">Enter the email and mobile you registered with.</p>
    <form id="loginForm">
      <label class="f"><span>Email address</span><input type="email" name="email" autocomplete="email" required></label>
      <label class="f"><span>Mobile number</span><input type="tel" name="mobile" autocomplete="tel" placeholder="04xx xxx xxx" required></label>
      <div id="loginErr"></div>
      <button class="btn block big" type="submit">Log in</button>
    </form>
    <p class="center small mt mb0">Not registered yet? <a href="#/join">Join Sunshine Six</a></p>
  </div>`;
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const r = await api("/login", { method: "POST", body: { email: fd.get("email"), mobile: fd.get("mobile") } });
      setToken(r.token);
      location.hash = "#/home";
    } catch (err) {
      $("#loginErr").innerHTML = `<div class="err">${esc(err.message)}</div>`;
    }
  };
}

// ---------- Home dashboard ----------
function holidayPassCard(st, s) {
  const earned = st.holidayPass;
  return `<div class="card ${earned ? "dark" : "soft"}">
    <div class="row between"><div class="eyebrow" ${earned ? "" : 'style="color:var(--terra-dark)"'}>Holiday Pass</div>
    <span class="badge ${earned ? "terra" : ""}">${earned ? "Holiday Pass available" : "Not yet earned"}</span></div>
    <h3 style="margin-top:10px">${earned ? "You've earned your Holiday Pass!" : `${st.weeksWon} of ${st.holidayPassRequired} weekly goals completed`}</h3>
    <div class="bar" style="margin:10px 0 8px;${earned ? "background:rgba(255,255,255,.15)" : ""}"><i style="width:${Math.min(100, (st.weeksWon / Math.max(1, st.holidayPassRequired)) * 100)}%;${earned ? "background:#e9a27f" : ""}"></i></div>
    <p class="small mb0" style="${earned ? "color:var(--sand)" : ""}">${earned ? "Chat to the team at reception about your pass." : `Win ${st.holidayPassRequired - st.weeksWon} more week${st.holidayPassRequired - st.weeksWon === 1 ? "" : "s"} (2 classes each) to earn it. Bonus points don't count towards this one, it's all about showing up.`}</p>
  </div>`;
}

function weekStrip(me) {
  const s = me.settings;
  return `<div class="weeks">${me.stats.weeks.map((w, i) => `<div class="wk ${w.won ? "won" : ""} ${me.cw === w.week ? "now" : ""} ${w.eligible ? "" : "na"}" title="${esc(me.weekMessages[i])}">
    <div class="n">Wk ${w.week}</div><div class="c">${w.eligible ? `${w.classes}/${s.weeklyGoal}` : "-"}</div><div class="tiny">${w.won ? "Won" : me.cw === w.week ? "Now" : w.week > me.cw ? fmtDate(weekRange(w.week, s).start, false).replace(/ \d{4}$/, "") : w.eligible ? "" : "Before"}</div></div>`).join("")}</div>`;
}

async function pageHome() {
  const me = await loadMe();
  await loadPub();
  const p = me.participant, st = me.stats, s = me.settings;
  const tw = st.thisWeek;
  const before = me.cw === 0, after = me.cw > s.weeks;
  const curMission = me.missions.find((m) => m.kind === "weekly" && m.week === me.cw && !m.locked);
  view().innerHTML = `
  <div class="row between" style="margin-bottom:18px">
    <div><h1 style="font-style:italic;margin:0">Hey, ${esc(p.firstName)}! Welcome to Sunshine Six.</h1>
    <p class="muted mb0">${esc(me.encouragement)}</p></div>
  </div>
  ${p.startWeek > 1 ? `<div class="note" style="margin-bottom:16px"><b>Second Wind</b> · Your Sunshine Six runs week ${p.startWeek} to week ${s.weeks} (${fmtDate(weekRange(p.startWeek, s).start, true)} to ${fmtDate(s.endDate, true)}). The full challenge runs ${fmtDate(s.startDate, true)} to ${fmtDate(s.endDate, true)}.</div>` : ""}
  <div class="grid g2">
    <div class="card center">
      <div class="eyebrow">${before ? `Starts ${fmtDate(s.startDate, true)}` : after ? "Challenge complete" : `This week · Week ${me.cw}`}</div>
      <div style="margin:16px auto 6px;display:flex;justify-content:center">${ring(tw ? tw.classes : 0, s.weeklyGoal, { size: 190, stroke: 14, sub: "classes", big: true, color: tw?.won ? "var(--ok)" : "var(--terra)" })}</div>
      <h3 style="margin:10px 0 4px">${before ? `${daysBetween(me.today, s.startDate)} days to go` : after ? `${st.weeksWon} of ${st.eligibleWeeks} weeks won` : esc(me.weekMessages[me.cw - 1])}</h3>
      <p class="small muted">${before ? "Book your first two classes now so you start strong." : tw?.won ? "Goal reached. Any extra classes are bonus points!" : after ? "Thank you for showing up this summer." : "Attendance updates after the studio uploads the Mindbody report."}</p>
      <a class="btn block big" href="${esc(s.bookingUrl)}" target="_blank" rel="noopener">Book your week</a>
    </div>
    <div class="card">
      <div class="grid g3 keep" style="gap:8px">
        ${ring(st.totalClasses, st.target, { size: 104, stroke: 9, label: "Total classes" })}
        ${ring(st.weeksWon, st.eligibleWeeks, { size: 104, stroke: 9, label: "Weeks won", color: "var(--ok)" })}
        ${ring(st.streak, st.eligibleWeeks, { size: 104, stroke: 9, label: "Streak", color: "#d08a5c" })}
      </div>
      <div class="grid g3 keep mt" style="gap:8px">
        <div class="tile center"><div class="k">To go</div><div class="v">${st.remaining}</div><div class="s">classes to ${st.target}</div></div>
        <div class="tile center"><div class="k">Bonus</div><div class="v">${st.bonusTotal}</div><div class="s">approved pts</div></div>
        <div class="tile center"><div class="k">Rank</div><div class="v">${me.rank ? "#" + me.rank : "-"}</div><div class="s">${p.leaderboardConsent ? "this week" : "opted out"}</div></div>
      </div>
      <div class="mt">${weekStrip(me)}</div>
    </div>
  </div>
  <div class="grid g2 mt">
    ${holidayPassCard(st, s)}
    <div class="card">
      <div class="eyebrow">${curMission ? `This week's mission · +${curMission.points} pts` : "Weekly missions"}</div>
      ${curMission ? `<h3 style="font-style:italic;margin-top:8px">${esc(curMission.title)}</h3><p class="small">${esc(curMission.description)}</p>
        ${curMission.mySubs.length ? `<span class="badge ${curMission.mySubs[0].status === "approved" ? "ok" : curMission.mySubs[0].status === "rejected" ? "bad" : "warn"}">${curMission.mySubs[0].status === "pending" ? "Submitted, awaiting approval" : curMission.mySubs[0].status}</span>` : `<a class="btn sm" href="#/missions">Take on this mission</a>`}`
        : `<p class="small mt">${before ? "The first mission unlocks on " + fmtDate(s.startDate, true) + "." : "Optional bonus missions for extra leaderboard points."}</p><a class="btn sm ghost" href="#/missions">See missions</a>`}
    </div>
  </div>
  <div class="card mt"><div class="row between"><div class="eyebrow">My recent classes</div><a class="small" href="#/attendance">See all attendance</a></div>
    ${(me.attendance || []).slice(-4).reverse().map((a) => `<div class="row between" style="padding:9px 0;border-bottom:1px solid var(--line)"><span><b>${fmtDate(a.date, true)}</b> <span class="muted small">${a.time ? fmtTime(a.time) + " · " : ""}${esc(a.className)}</span></span><span class="badge ok">Week ${a.week}</span></div>`).join("") || `<p class="small muted mt mb0">No classes recorded yet. ${before ? "The challenge hasn't started." : "Attendance is updated from Mindbody each Monday."}</p>`}
  </div>
  ${me.scorecard ? scorecardCard(me.scorecard) : ""}`;
}

function scorecardCard(sc) {
  return `<div class="card mt" style="border-top:3px solid var(--terra)">
    <div class="row between"><div><div class="eyebrow">Weekly scorecard · Week ${sc.week}</div><h3 style="margin-top:6px">${esc(sc.firstName)}, here's your week</h3></div>
    <span class="badge ${sc.won ? "ok" : sc.eligible ? "warn" : ""}">${!sc.eligible ? "Before you joined" : sc.won ? "Goal achieved" : "Goal not achieved"}</span></div>
    <div class="grid g4 mt" style="gap:8px">
      <div class="tile"><div class="k">Classes</div><div class="v">${sc.classes}/${sc.goal}</div></div>
      <div class="tile"><div class="k">Total</div><div class="v">${sc.totalClasses}</div><div class="s">of ${sc.target}</div></div>
      <div class="tile"><div class="k">Weeks won</div><div class="v">${sc.weeksWon}</div></div>
      <div class="tile"><div class="k">Streak</div><div class="v">${sc.streak}</div></div>
      <div class="tile"><div class="k">Bonus pts</div><div class="v">${sc.bonusPoints}</div></div>
      <div class="tile"><div class="k">Leaderboard</div><div class="v">${sc.optedIn ? (sc.rank ? "#" + sc.rank : "-") : "Off"}</div></div>
      <div class="tile" style="grid-column:span 2"><div class="k">Next week's mission</div><div style="font-weight:700;margin-top:8px">${esc(sc.nextMission || "Revealed Monday")}</div></div>
    </div>
    <p class="mt"><b>${esc(sc.message)}</b></p>
    <a class="btn big block" href="${esc(sc.bookingUrl)}" target="_blank" rel="noopener">Book your week</a>
  </div>`;
}

// ---------- Progress ----------
async function pageProgress() {
  const me = await loadMe();
  const st = me.stats, s = me.settings;
  const done = me.missions.flatMap((m) => m.mySubs.map((x) => ({ ...x, title: m.title, category: m.category })));
  const att = me.attendance || [];
  view().innerHTML = `
  <h2>My attendance</h2>
  <p class="muted mb0">Every class that counts towards your Sunshine Six. Your weekly goal is ${s.weeklyGoal} attended classes.</p>
  <p class="small muted">${me.attendanceUpdatedAt ? `Last updated from the studio's Mindbody records ${fmtDateTime(me.attendanceUpdatedAt)}.` : "Your classes appear here after the studio uploads attendance each Monday."}</p>
  <div class="grid g4" style="margin-bottom:16px">
    <div class="tile"><div class="k">Classes this week</div><div class="v">${st.thisWeek ? st.thisWeek.classes : 0}/${s.weeklyGoal}</div></div>
    <div class="tile"><div class="k">Total classes</div><div class="v">${st.totalClasses}/${st.target}</div></div>
    <div class="tile"><div class="k">Weeks won</div><div class="v">${st.weeksWon}/${st.eligibleWeeks}</div></div>
    <div class="tile"><div class="k">Current streak</div><div class="v">${st.streak}</div><div class="s">${st.lastAttendance ? "Last class " + fmtDate(st.lastAttendance, true) : "No classes recorded yet"}</div></div>
  </div>
  <div class="card">
    ${st.weeks.map((w, i) => {
      const r = weekRange(w.week, s);
      return `<div class="row between" style="padding:12px 0;border-bottom:1px solid var(--line)">
        <div><b>Week ${w.week}</b> <span class="muted small">${fmtDate(r.start, true)} to ${fmtDate(r.end, true)}</span><br>
        <span class="small">${w.eligible ? `${w.classes}/${s.weeklyGoal} classes · ${esc(me.weekMessages[i])}` : "Before you joined (not counted)"}</span>
        ${att.filter((a) => a.week === w.week).map((a) => `<div class="tiny" style="margin-top:4px">✓ ${fmtDate(a.date, true)}${a.time ? " · " + fmtTime(a.time) : ""} · ${esc(a.className)}</div>`).join("")}</div>
        <div style="text-align:right">${w.won ? '<span class="badge ok">Week won</span>' : me.cw === w.week ? '<span class="badge terra">In progress</span>' : ""}
        <div class="tiny muted">${w.points} pts${w.points ? ` (${w.classPoints} class${w.missionPoints ? ", " + w.missionPoints + " mission" : ""}${w.photoPoints ? ", " + w.photoPoints + " photo" : ""}${w.adjustPoints ? ", " + w.adjustPoints + " bonus" : ""})` : ""}</div></div>
      </div>`;
    }).join("")}
  </div>
  <div class="note mt"><b>Something missing?</b> Only classes you were signed in to count (not bookings, late cancels or no-shows). If a class you attended isn't showing after Monday's update, text the studio on 0483 966 521 and we'll check it in Mindbody.</div>
  <div class="mt">${holidayPassCard(st, s)}</div>
  <div class="card mt"><div class="eyebrow">My missions</div>
    ${done.length ? done.map((d) => `<div class="row between" style="padding:10px 0;border-bottom:1px solid var(--line)"><div><b>${esc(d.title)}</b><div class="tiny muted">Week ${d.week} · submitted ${fmtDateTime(d.submittedAt)}${d.reviewNote ? " · " + esc(d.reviewNote) : ""}</div></div>
      <span class="badge ${d.status === "approved" ? "ok" : d.status === "rejected" ? "bad" : "warn"}">${d.status === "approved" ? "+" + d.points + " pts" : d.status}</span></div>`).join("") : `<p class="small muted mt mb0">No missions yet. <a href="#/missions">See this week's mission</a></p>`}
  </div>
  ${me.scorecard ? scorecardCard(me.scorecard) : ""}`;
}

function fmtTime(t) {
  const [h, m] = t.split(":").map(Number);
  if (isNaN(h)) return t;
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

// ---------- Missions ----------
async function pageMissions() {
  const pub = await loadPub();
  const me = loggedIn() ? await loadMe() : null;
  const missions = me ? me.missions : pub.missions;
  const always = missions.filter((m) => m.kind === "always");
  const weekly = missions.filter((m) => m.kind === "weekly");
  view().innerHTML = `
  <h2 style="font-size:clamp(30px,5vw,44px)">Missions</h2>
  <p style="max-width:680px">Missions are optional extras that earn bonus points on the weekly leaderboard. You don't need any missions to win your week. That's all about your 2 classes. Think of missions as the fun layer for those who want to go further.</p>
  <div class="row" style="margin:14px 0 24px"><span class="pill"><i class="dot"></i>${pub.settings.pointsPerClass} point per class attended</span><span class="pill"><i class="dot"></i>Bonus points per mission</span><span class="pill"><i class="dot" style="background:var(--sand-3)"></i>Points approved by the studio team</span></div>
  <div class="card soft" style="margin-bottom:16px;padding:16px"><div class="row between"><div><b>Follow along</b><div class="small muted">Most missions happen on our socials. Tag ${esc(pub.settings.instagramHandle)}</div></div>${socialButtons(pub.settings)}</div></div>
  <div class="note" style="margin-bottom:20px"><b>Photo guidelines:</b> only upload photos of yourself or friends who've said yes. Please never photograph other clients during class. Your photos stay private with the studio team unless you tick "OK to share".</div>
  ${always.map((m) => missionCard(m, me)).join("")}
  <div class="divider">Weekly missions</div>
  ${weekly.map((m) => missionCard(m, me)).join("")}
  ${!me ? `<div class="card center mt"><h3>Want to take part?</h3><a class="btn" href="#/join">Join Sunshine Six</a> <a class="btn ghost" href="#/login">Log in</a></div>` : ""}`;
  if (me) bindMissionForms(me);
}

function missionCard(m, me) {
  const s = (me || S.pub).settings;
  const range = m.kind === "weekly" ? weekRange(m.week, s) : null;
  const subs = m.mySubs || [];
  const label = m.kind === "always" ? `Always on · ${fmtDate(s.startDate, true)} to ${fmtDate(s.endDate, true)}` : `Mission ${String(m.week).padStart(2, "0")} · Week ${m.week}`;
  const ptsLabel = m.kind === "always" ? `+${m.points} pt each` : `+${m.points} pts`;
  if (m.locked) {
    return `<div class="card mission locked"><span class="badge pts">${ptsLabel}</span><div class="eyebrow">${label}</div><h3>Unlocks soon</h3><div class="tiny muted">${fmtDate(range.start, true)} to ${fmtDate(range.end, true)}</div></div>`;
  }
  const canSubmit = me && m.open && me.participant.status === "active" && (m.kind === "always" ? (!m.weeklyCap || subs.filter((x) => x.week === me.cw && x.status !== "rejected").length < m.weeklyCap) : !subs.some((x) => x.status !== "rejected")) && (m.kind === "always" || m.week >= me.participant.startWeek);
  return `<div class="card mission accent" id="m-${m.id}">
    <span class="badge dark pts">${ptsLabel}</span>
    <div class="eyebrow" style="color:var(--terra)">${label}${m.theme && m.kind !== "always" ? " · " + esc(m.theme) : ""}</div>
    <h3>${esc(m.title)}</h3>
    ${range ? `<div class="tiny muted">${fmtDate(range.start, true)} to ${fmtDate(m.deadline, true)}</div>` : ""}
    ${m.image ? `<img class="mimg" src="/api/file/${encodeURIComponent(m.image)}" alt="">` : ""}
    <p class="mt">${esc(m.description)}</p>
    ${m.social ? socialButtons(s) : ""}
    ${m.instructions ? `<div class="howto">${esc(m.instructions)}${m.weeklyCap ? `<br><br>Cap: maximum ${m.weeklyCap} approved per week.` : ""}</div>` : ""}
    ${subs.length ? `<div class="mt">${subs.map((x) => `<div class="row between small" style="padding:6px 0"><span>Your entry · ${fmtDateTime(x.submittedAt)}</span><span class="badge ${x.status === "approved" ? "ok" : x.status === "rejected" ? "bad" : "warn"}">${x.status === "approved" ? "Approved +" + x.points : x.status === "pending" ? "Awaiting approval" : "Not approved"}</span></div>${x.reviewNote ? `<div class="tiny muted">${esc(x.reviewNote)}</div>` : ""}`).join("")}</div>` : ""}
    ${canSubmit ? submitFormHTML(m) : me && !m.open ? `<p class="small muted mt mb0">${m.unlocked ? "Submissions for this mission have closed." : ""}</p>` : ""}
  </div>`;
}

function socialButtons(s) {
  return `<div class="row" style="gap:8px;margin:4px 0 6px">
    <a class="btn sm ghost" href="${esc(s.instagramUrl)}" target="_blank" rel="noopener"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>Instagram</a>
    <a class="btn sm ghost" href="${esc(s.facebookUrl)}" target="_blank" rel="noopener"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M14 8h3V4h-3c-2.8 0-4 1.7-4 4.3V10H7v4h3v8h4v-8h3l1-4h-4V8.6c0-.4.3-.6.6-.6z"/></svg>Facebook</a></div>`;
}

function submitFormHTML(m) {
  const a = m.accepts || [];
  return `<form class="subForm mt" data-mid="${m.id}" style="border-top:1px solid var(--line);padding-top:16px">
    ${a.includes("photo") ? `<div style="margin-bottom:14px"><span class="flabel">Upload a photo</span><label class="upload"><input type="file" accept="image/*" hidden><span class="up-in">Tap to choose a photo</span></label></div>` : ""}
    ${a.includes("link") ? `<label class="f"><span>${a.includes("photo") ? "Or paste" : "Paste"} your post link</span><input type="url" name="link" placeholder="https://www.instagram.com/p/…"></label>` : ""}
    ${a.includes("text") ? `<label class="f"><span>Your answer</span><textarea name="text" placeholder="${m.lead ? "Friend's first name, mobile and the class you did together" : "Tell us…"}"></textarea></label>` : ""}
    <label class="check"><input type="checkbox" name="own"><span>${m.lead ? "My friend is happy for the studio to contact them, and any photo is of me or friends who gave permission." : "Any photo is of me, or of friends who gave permission. No other clients are in it without their consent."}</span></label>
    <label class="check"><input type="checkbox" name="share"><span>OK to share. The studio may reshare this on its socials.</span></label>
    <div class="ferr"></div>
    <button class="btn block" type="submit">Submit for approval</button>
  </form>`;
}

function bindMissionForms() {
  $$(".subForm").forEach((f) => {
    let photo = "";
    const file = f.querySelector("input[type=file]");
    if (file) {
      file.onchange = async () => {
        const box = f.querySelector(".up-in");
        box.textContent = "Preparing photo…";
        try {
          photo = await compressImage(file.files[0]);
          box.innerHTML = `<img src="${photo}" alt=""><span>Tap to change photo</span>`;
        } catch (e) {
          photo = "";
          box.textContent = e.message;
        }
      };
    }
    f.onsubmit = async (e) => {
      e.preventDefault();
      const err = f.querySelector(".ferr");
      err.innerHTML = "";
      const body = { missionId: f.dataset.mid, photo, link: f.link?.value || "", text: f.text?.value || "", ownPhotoConfirmed: f.own.checked, shareConsent: f.share.checked };
      const btn = f.querySelector("button");
      btn.disabled = true;
      btn.textContent = "Submitting…";
      try {
        await api("/me/submit", { method: "POST", body, token: S.token });
        toast("Submitted! We'll review it soon.");
        route();
      } catch (ex) {
        err.innerHTML = `<div class="err">${esc(ex.message)}</div>`;
        btn.disabled = false;
        btn.textContent = "Submit for approval";
      }
    };
  });
}

// ---------- Leaderboard & Week Won ----------
function weekSel(cur, max, cw, onPick) {
  const id = "ws" + Math.random().toString(36).slice(2, 7);
  setTimeout(() => $$(`#${id} [data-w]`).forEach((b) => (b.onclick = () => onPick(Number(b.dataset.w)))));
  return `<div class="weeksel" id="${id}">${Array.from({ length: max }, (_, i) => i + 1).map((w) => `<button class="chip ${w === cur ? "on" : ""}" data-w="${w}" ${cw >= 1 && w > cw ? "disabled style=opacity:.4" : ""}>Week ${w}</button>`).join("")}</div>`;
}

async function pageLeaderboard() {
  const pub = await loadPub(S.lbWeek);
  const me = loggedIn() ? S.me || (await loadMe()) : null;
  const s = pub.settings;
  const r = weekRange(pub.week, s);
  const myName = me?.participant.firstName;
  view().innerHTML = `
  <h2 style="font-size:clamp(30px,5vw,44px)">Leaderboard</h2>
  <p class="muted">Top 10 for each week. Resets every Monday, so everyone gets a fresh shot, including Second Wind joiners. Points come from classes attended plus approved mission and photo points. First names only.</p>
  ${weekSel(pub.week, s.weeks, pub.cw, (w) => { S.lbWeek = w; route(); })}
  <div class="row between" style="margin-bottom:10px"><b>Week ${pub.week}</b><span class="small muted">${fmtDate(r.start, true)} to ${fmtDate(r.end, true)}</span></div>
  ${pub.leaderboard.length ? pub.leaderboard.map((x) => `<div class="lb-row ${x.rank <= 3 ? "top" : ""} ${myName && x.firstName === myName && me.rank === x.rank ? "me" : ""}">
    <div class="rk">${x.rank}</div>
    <div><div class="nm">${esc(x.firstName)}${x.demo ? '<span class="demo-tag">DEMO</span>' : ""}${x.secondWind ? ' <span class="badge terra" style="font-size:9px">Second Wind</span>' : ""}</div>
    <div class="br">${x.classes} class${x.classes === 1 ? "" : "es"} · ${x.classPoints} class pts${x.missionPoints ? " · " + x.missionPoints + " mission" : ""}${x.photoPoints ? " · " + x.photoPoints + " photo" : ""}${x.adjustPoints ? " · " + x.adjustPoints + " bonus" : ""}</div></div>
    <div class="pts">${x.points} <small>pts</small></div></div>`).join("") : `<div class="card center muted">${pub.cw === 0 ? "The leaderboard opens when Sunshine Six starts." : "No points yet this week. Be the first!"}</div>`}
  <div class="card soft mt small"><b>Is the leaderboard how you win?</b> Not quite. Winning your week is about your 2 classes. See everyone who did it on the <a href="#/weekwon">Week Won</a> wall.${me && !me.participant.leaderboardConsent ? " You're currently hidden from the leaderboard. Change this in My Profile." : ""}</div>`;
}

async function pageWeekWon() {
  const pub = await loadPub(S.wwWeek);
  const s = pub.settings;
  const r = weekRange(pub.week, s);
  const ww = pub.weekWon;
  const hidden = ww.total - ww.names.length;
  view().innerHTML = `
  <h2 style="font-size:clamp(30px,5vw,44px)">Week Won!</h2>
  <p class="muted">Consistency is the real win. Everyone here hit their ${s.weeklyGoal} classes for the week. Points don't decide this list, showing up does.</p>
  ${weekSel(pub.week, s.weeks, pub.cw, (w) => { S.wwWeek = w; route(); })}
  <div class="card">
    <div class="row between"><div><div class="eyebrow">Week ${pub.week} · ${fmtDate(r.start, true)} to ${fmtDate(r.end, true)}</div><h3 style="margin-top:6px">${ww.total} ${ww.total === 1 ? "person" : "people"} won the week</h3></div></div>
    <div class="won-grid mt">${ww.names.map((n) => `<span class="won-name">${esc(n.firstName)}${n.demo ? '<span class="demo-tag">DEMO</span>' : ""}</span>`).join("")}
    ${hidden > 0 ? `<span class="won-name" style="opacity:.7">+${hidden} keeping it private</span>` : ""}</div>
    ${!ww.total ? `<p class="muted mb0">${pub.cw === 0 ? "Week 1 starts " + fmtDate(s.startDate, true) + "." : "No one yet. Two classes gets you on this wall!"}</p>` : ""}
  </div>`;
}

// ---------- Profile ----------
async function pageProfile() {
  const me = await loadMe();
  const p = me.participant, s = me.settings;
  view().innerHTML = `
  <div class="split">
    <div class="card">
      <h2>My profile</h2>
      <form id="profForm">
        <label class="f"><span>First name</span><input type="text" name="firstName" value="${esc(p.firstName)}"></label>
        <div style="margin-bottom:16px"><span class="flabel">Usual class days</span><div class="chips" data-multi="classDays">${s.classDays.map((d) => `<button type="button" class="chip ${p.classDays.includes(d) ? "on" : ""}" data-v="${d}">${d}</button>`).join("")}</div></div>
        <div style="margin-bottom:16px"><span class="flabel">Usual class times</span><div class="chips" data-multi="classTimes">${s.classTimes.map((d) => `<button type="button" class="chip ${p.classTimes.includes(d) ? "on" : ""}" data-v="${esc(d)}">${esc(d)}</button>`).join("")}</div></div>
        <label class="f"><span>Instagram handle <span class="opt">(optional)</span></span><input type="text" name="instagram" value="${esc(p.instagram ? "@" + p.instagram : "")}"></label>
        <label class="check"><input type="checkbox" name="leaderboardConsent" ${p.leaderboardConsent ? "checked" : ""}><span><b>Show me on the public leaderboard and Week Won wall</b> (first name only).</span></label>
        <label class="check"><input type="checkbox" name="photoConsent" ${p.photoConsent ? "checked" : ""}><span><b>Photo sharing:</b> the studio may reshare photos I mark "OK to share".</span></label>
        <div id="profErr"></div>
        <button class="btn block" type="submit">Save changes</button>
      </form>
    </div>
    <div>
      <div class="card">
        <div class="eyebrow">Registration</div>
        <table class="small" style="width:100%;margin-top:10px;border-collapse:collapse">
          ${[["Participant ID", p.id], ["Email", p.email], ["Mobile", p.mobile], ["Client type", p.clientType === "member" ? "Current member" : "Pack holder"], ["Registered", fmtDateTime(p.registeredAt)],
            ["My Sunshine Six", `Week ${p.startWeek} to week ${s.weeks}${p.startWeek > 1 ? " (Second Wind)" : ""}`], ["Status", p.status]]
            .map(([k, v]) => `<tr><td class="muted" style="padding:6px 0">${k}</td><td style="text-align:right;font-weight:600">${esc(v)}</td></tr>`).join("")}
        </table>
        <p class="tiny muted mt mb0">To change your email or mobile, text the studio on 0483 966 521. They need to match your Mindbody profile so your classes count.</p>
      </div>
      <div class="card"><button class="btn ghost block" id="logout">Log out</button></div>
    </div>
  </div>`;
  const state = { classDays: [...p.classDays], classTimes: [...p.classTimes] };
  $$("[data-multi]").forEach((g) => $$("[data-v]", g).forEach((b) => (b.onclick = () => {
    const arr = state[g.dataset.multi], v = b.dataset.v, i = arr.indexOf(v);
    i >= 0 ? arr.splice(i, 1) : arr.push(v);
    b.classList.toggle("on", i < 0);
  })));
  $("#logout").onclick = () => {
    setToken("");
    location.hash = "#/join";
  };
  $("#profForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api("/me", { method: "PUT", token: S.token, body: { firstName: f.firstName.value, instagram: f.instagram.value, leaderboardConsent: f.leaderboardConsent.checked, photoConsent: f.photoConsent.checked, ...state } });
      toast("Profile saved");
      route();
    } catch (ex) {
      $("#profErr").innerHTML = `<div class="err">${esc(ex.message)}</div>`;
    }
  };
}

route();

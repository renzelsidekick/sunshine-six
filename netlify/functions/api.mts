import type { Config, Context } from "@netlify/functions";
import { db, getMany, getPrefix } from "../lib/store.mts";
import {
  DEFAULT_SETTINGS, CLASS_DAYS, CLASS_TIMES, computeStats, currentWeek, todayStr, weekOf, weekRange, normEmail, normMobile,
  parseDate, normTime, attendanceKey, rankRows, fillTemplate, encouragement, weekMessage, addDays,
} from "../lib/logic.mts";
import type { Settings, Participant, AttRecord, Mission, Submission, Adjustment, Stats } from "../lib/logic.mts";

declare const Netlify: any;

// ---------- helpers ----------
const json = (data: any, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}
const fail = (status: number, msg: string): never => {
  throw new HttpError(status, msg);
};
function env(k: string): string {
  try {
    const v = (globalThis as any).Netlify?.env?.get(k);
    if (v) return v;
  } catch {}
  return (globalThis as any).process?.env?.[k] || "";
}
const nowIso = () => new Date().toISOString();
const ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function rid(n = 6) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (x) => ALPH[x % ALPH.length]).join("");
}
const clean = (v: any, max = 200) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// ---------- secrets & tokens ----------
let secretCache = "";
async function secret(): Promise<string> {
  if (secretCache) return secretCache;
  const fromEnv = env("SESSION_SECRET");
  if (fromEnv) return (secretCache = fromEnv);
  let s = await db().get("sys/secret");
  if (!s) {
    await db().set("sys/secret", { v: rid(40) }, { onlyIfNew: true });
    s = await db().get("sys/secret");
  }
  return (secretCache = s.v);
}
async function sign(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(await secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
}
async function makeToken(kind: "p" | "a", sub: string, days: number): Promise<string> {
  const exp = Date.now() + days * 86400000;
  const payload = `${kind}.${b64url(new TextEncoder().encode(sub))}.${exp}`;
  return `${payload}.${await sign(payload)}`;
}
async function readToken(tok: string | null, kind: "p" | "a"): Promise<string | null> {
  if (!tok) return null;
  const parts = tok.split(".");
  if (parts.length !== 4 || parts[0] !== kind) return null;
  const payload = parts.slice(0, 3).join(".");
  if ((await sign(payload)) !== parts[3]) return null;
  if (Number(parts[2]) < Date.now()) return null;
  const s = parts[1].replace(/-/g, "+").replace(/_/g, "/");
  return new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
}
function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") || "";
  if (h.startsWith("Bearer ")) return h.slice(7);
  return new URL(req.url).searchParams.get("t");
}

// ---------- data loading ----------
type World = {
  s: Settings;
  cw: number;
  today: string;
  participants: Participant[];
  att: Map<string, AttRecord[]>;
  missions: Mission[];
  missionMap: Map<string, Mission>;
  subs: Submission[];
  adjs: Adjustment[];
};
let cache: { at: number; w: World } | null = null;
const invalidate = () => {
  cache = null;
};

async function getSettings(): Promise<Settings> {
  const saved = (await db().get("settings")) || {};
  return { ...DEFAULT_SETTINGS, ...saved, smsTemplates: { ...DEFAULT_SETTINGS.smsTemplates, ...(saved.smsTemplates || {}) }, integrations: { ...DEFAULT_SETTINGS.integrations, ...(saved.integrations || {}) } };
}

async function ensureSeeded() {
  if (await db().get("sys/seeded-v2")) return;
  if (!(await db().set("sys/seeded-v2", { at: nowIso() }, { onlyIfNew: true }))) return;
  // Adds any starter mission that doesn't exist yet. Missions the studio has edited are never overwritten.
  for (const m of starterMissions()) await db().set(`m/${m.id}`, m, { onlyIfNew: true });
  const s = (await db().get("settings")) || {};
  if (!s.sheetsSecret) await db().set("settings", { ...s, sheetsSecret: rid(32) });
}

async function world(): Promise<World> {
  if (cache && Date.now() - cache.at < 8000) return cache.w;
  await ensureSeeded();
  const [s, participants, attDocs, missions, subs, adjs] = await Promise.all([
    getSettings(),
    getPrefix<Participant>("p/"),
    getPrefix<{ pid: string; records: AttRecord[] }>("att/"),
    getPrefix<Mission>("m/"),
    getPrefix<Submission>("s/"),
    getPrefix<Adjustment>("adj/"),
  ]);
  const today = todayStr(s);
  const w: World = {
    s,
    today,
    cw: currentWeek(s, today),
    participants: participants.sort((a, b) => a.registeredAt.localeCompare(b.registeredAt)),
    att: new Map(attDocs.map((d) => [d.pid, d.records || []])),
    missions: missions.sort((a, b) => (a.kind === b.kind ? a.week - b.week : a.kind === "always" ? -1 : 1)),
    missionMap: new Map(missions.map((m) => [m.id, m])),
    subs: subs.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    adjs,
  };
  cache = { at: Date.now(), w };
  return w;
}

function statsFor(w: World, p: Participant): Stats {
  return computeStats(
    p,
    w.att.get(p.id) || [],
    w.subs.filter((x) => x.pid === p.id),
    w.adjs.filter((x) => x.pid === p.id),
    w.missionMap,
    w.s,
    w.cw,
  );
}

function board(w: World, week: number, opts: { includeHidden?: boolean } = {}) {
  const rows = w.participants
    .filter((p) => p.status === "active" && week >= p.startWeek && (opts.includeHidden || p.leaderboardConsent))
    .map((p) => {
      const ws = statsFor(w, p).weeks[week - 1];
      return {
        pid: p.id, firstName: p.firstName, points: ws.points, classes: ws.classes, classPoints: ws.classPoints,
        missionPoints: ws.missionPoints, photoPoints: ws.photoPoints, adjustPoints: ws.adjustPoints, demo: !!p.demo,
        secondWind: p.startWeek > 1, consent: p.leaderboardConsent,
      };
    })
    .filter((r) => r.points > 0);
  return rankRows(rows as any);
}

function weekWon(w: World, week: number) {
  const winners = w.participants.filter((p) => p.status === "active" && week >= p.startWeek && statsFor(w, p).weeks[week - 1].won);
  return {
    total: winners.length,
    names: winners.filter((p) => p.leaderboardConsent).map((p) => ({ firstName: p.firstName, demo: !!p.demo, secondWind: p.startWeek > 1 })),
  };
}

function missionState(w: World, m: Mission) {
  if (m.kind === "always") {
    const open = w.cw >= 1 && w.cw <= w.s.weeks;
    return { unlocked: w.cw >= 1, open, opensOn: w.s.startDate, deadline: w.s.endDate };
  }
  const r = weekRange(m.week, w.s);
  const deadline = m.deadline || r.end;
  const unlocked = w.today >= r.start;
  return { unlocked, open: unlocked && w.today <= deadline, opensOn: r.start, deadline };
}

function publicMission(w: World, m: Mission) {
  const st = missionState(w, m);
  const base = { id: m.id, kind: m.kind, category: m.category, week: m.week, points: m.points, weeklyCap: m.weeklyCap, social: !!m.social, lead: !!m.lead, ...st };
  if (!st.unlocked && m.kind === "weekly") return { ...base, locked: true, theme: "", title: "Unlocks soon", description: "", instructions: "", accepts: [], image: "" };
  return { ...base, locked: false, theme: m.theme, title: m.title, description: m.description, instructions: m.instructions, accepts: m.accepts, image: m.image || "" };
}

async function audit(by: string, action: string, detail: any) {
  const key = `audit/${Date.now().toString().padStart(15, "0")}-${rid(4)}`;
  await db().set(key, { at: nowIso(), by, action, detail });
}

async function saveAtt(pid: string, records: AttRecord[]) {
  records.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  await db().set(`att/${pid}`, { pid, records });
}

async function readImage(dataUrl: string, maxBytes = 4_500_000): Promise<{ buf: ArrayBuffer; type: string }> {
  const m = String(dataUrl || "").match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) fail(400, "Please upload a JPG, PNG or WebP image.");
  const bin = Uint8Array.from(atob(m![2]), (c) => c.charCodeAt(0));
  if (bin.byteLength > maxBytes) fail(400, "That image is too large. Please choose a smaller photo.");
  return { buf: bin.buffer, type: m![1] };
}

// ---------- starter content ----------
function starterMissions(): Mission[] {
  const base = { published: true, weeklyCap: 0, deadline: "", image: "", social: false, lead: false };
  const tagNote = "Tag Studio Pilates Maroochydore on Instagram and Facebook so we can find it. Make sure your account or post is public, or send us a screenshot.";
  const photoRule = "Only photograph yourself, or friends who've said yes. Please never photograph other clients in class.";
  const m = (x: Partial<Mission>) => ({ ...base, ...x }) as Mission;
  return [
    // ---- Always on: social and referral missions, available every week ----
    m({ id: "always-share", kind: "always", category: "photo", week: 0, theme: "Always on", social: true, title: "Studio Selfie, Tag Us",
      description: "Take a photo of yourself in the studio, post it on your Instagram and Facebook, and tag Studio Pilates Maroochydore.",
      instructions: `${photoRule} ${tagNote} Then paste your post link here or upload a screenshot.`, points: 2, weeklyCap: 2, accepts: ["photo", "link"] }),
    m({ id: "always-comment", kind: "always", category: "mission", week: 0, theme: "Always on", social: true, title: "Comment and Connect",
      description: "Leave a comment on any of our Instagram or Facebook posts. Tell us about your class, cheer on the community or ask a question.",
      instructions: "Comment on any Studio Pilates Maroochydore post, then upload a screenshot of your comment or paste the post link.", points: 1, weeklyCap: 3, accepts: ["photo", "link"] }),
    m({ id: "always-tag3", kind: "always", category: "mission", week: 0, theme: "Always on", social: true, title: "Tag 3 Friends or Family",
      description: "In the comments of one of our posts, tag 3 friends or family members who'd love Sunshine Six.",
      instructions: "Tag 3 people you think would enjoy reformer Pilates (just their @handles, nothing else needed). Upload a screenshot of your comment.", points: 2, weeklyCap: 1, accepts: ["photo", "link"] }),
    m({ id: "always-story", kind: "always", category: "mission", week: 0, theme: "Always on", social: true, title: "Share Us to Your Story",
      description: "Share one of our Instagram or Facebook posts to your story so your friends can see what you're up to this summer.",
      instructions: "Share any Studio Pilates Maroochydore post to your story, then upload a screenshot before it disappears.", points: 1, weeklyCap: 2, accepts: ["photo"] }),
    m({ id: "always-bring-friend", kind: "always", category: "mission", week: 0, theme: "Always on", lead: true, title: "Bring a Friend",
      description: "Bring a friend who's new to the studio to a class with you. This is the biggest bonus in Sunshine Six!",
      instructions: "Tell us your friend's first name, their mobile, and the class you did together. Only share their details if they're happy for the studio to contact them. Points are approved once your friend has attended.", points: 10, weeklyCap: 1, accepts: ["text", "photo"] }),

    // ---- Week 1: Kick-off ----
    m({ id: "w1-starting-line", kind: "weekly", category: "photo", week: 1, theme: "Kick-off Week", social: true, title: "Your Starting Line",
      description: "Snap a post-class selfie to mark the start of your Sunshine Six.", instructions: `${photoRule} Upload it here, or post it and paste the link.`, points: 3, accepts: ["photo", "link"] }),
    m({ id: "w1-follow-us", kind: "weekly", category: "mission", week: 1, theme: "Kick-off Week", social: true, title: "Follow Us on Both",
      description: "Follow Studio Pilates Maroochydore on Instagram and Facebook so you never miss a mission, class update or community shout-out.",
      instructions: "Follow both pages, then upload a screenshot showing you're following.", points: 2, accepts: ["photo"] }),
    m({ id: "w1-hydration-hero", kind: "weekly", category: "mission", week: 1, theme: "Kick-off Week", title: "Hydration Hero",
      description: "Drink at least 1 litre of water a day for 5 days this week. Summer on the Coast is thirsty work!",
      instructions: "Tell us which 5 days you hit your litre. A photo of your bottle is a bonus.", points: 3, accepts: ["text", "photo"] }),

    // ---- Week 2: Better Together ----
    m({ id: "w2-bring-a-friend", kind: "weekly", category: "photo", week: 2, theme: "Better Together", social: true, title: "Friends Who Reformer Together",
      description: "Do a class with a friend this week and capture the moment.", instructions: `Upload a photo of you and your friend after class. ${photoRule}`, points: 5, accepts: ["photo", "link"] }),
    m({ id: "w2-green-plate", kind: "weekly", category: "mission", week: 2, theme: "Better Together", title: "Green Plate Day",
      description: "Fill half your plate with veggies or salad for every meal on one day this week.",
      instructions: "Share a photo of one of your green plates, or tell us what you ate.", points: 3, accepts: ["photo", "text"] }),
    m({ id: "w2-step-it-up", kind: "weekly", category: "mission", week: 2, theme: "Better Together", title: "Step It Up",
      description: "Hit 8,000 steps on 3 days this week. A beach walk counts!", instructions: "Upload a screenshot of your step count, or tell us which days you did it.", points: 3, accepts: ["photo", "text"] }),

    // ---- Week 3: Festive Week ----
    m({ id: "w3-red-green", kind: "weekly", category: "photo", week: 3, theme: "Festive Week", social: true, title: "Red and Green Day",
      description: "Wear red and green to class this week and bring the festive spirit to the reformer.",
      instructions: `Take a photo of your festive outfit at the studio. Post it and tag us for extra love. ${photoRule}`, points: 3, accepts: ["photo", "link"] }),
    m({ id: "w3-festive-hydration", kind: "weekly", category: "mission", week: 3, theme: "Festive Week", title: "Festive Hydration",
      description: "Between the Christmas parties, drink at least 1 litre of water every day this week.", instructions: "Tell us how you went. Honesty is the best policy!", points: 3, accepts: ["text", "photo"] }),
    m({ id: "w3-favourite-move", kind: "weekly", category: "mission", week: 3, theme: "Festive Week", title: "Favourite Reformer Move",
      description: "Tell us your favourite reformer exercise and why you love it.", instructions: "Write a few lines about your favourite move. Add a photo of yourself doing it if you like.", points: 3, accepts: ["text", "photo"] }),

    // ---- Week 4: Holiday Reset ----
    m({ id: "w4-summer-fuel", kind: "weekly", category: "mission", week: 4, theme: "Holiday Reset", title: "Summer Fuel",
      description: "Share your go-to healthy summer snack, smoothie or salad.", instructions: "Write out the recipe or idea. We'll share our favourites with the Sunshine Six community.", points: 3, accepts: ["text", "photo"] }),
    m({ id: "w4-move-outdoors", kind: "weekly", category: "photo", week: 4, theme: "Holiday Reset", title: "Move Outdoors",
      description: "Get 30 minutes of movement outdoors: a beach walk, swim, bike ride or paddle.", instructions: "Share a photo from your outdoor session (scenery counts!).", points: 3, accepts: ["photo", "text"] }),
    m({ id: "w4-sleep-reset", kind: "weekly", category: "mission", week: 4, theme: "Holiday Reset", title: "Sleep Reset",
      description: "Get 7 or more hours of sleep on 3 nights this week. Recovery is part of getting stronger.", instructions: "Tell us which nights you nailed it.", points: 2, accepts: ["text"] }),

    // ---- Week 5: New Year Strong ----
    m({ id: "w5-sunshine-yellow", kind: "weekly", category: "photo", week: 5, theme: "New Year Strong", social: true, title: "Sunshine Yellow Day",
      description: "Wear something yellow (or your brightest summer colour) to class for a Sunshine Six colour day.",
      instructions: `Snap your outfit at the studio and tag us if you post it. ${photoRule}`, points: 3, accepts: ["photo", "link"] }),
    m({ id: "w5-studio-moment", kind: "weekly", category: "photo", week: 5, theme: "New Year Strong", social: true, title: "Sunshine Six Studio Moment",
      description: "Capture a moment at the studio that sums up your summer.", instructions: `${photoRule} Photos of yourself or the studio space are perfect.`, points: 3, accepts: ["photo", "link"] }),
    m({ id: "w5-new-year-intention", kind: "weekly", category: "mission", week: 5, theme: "New Year Strong", title: "New Year Intention",
      description: "What's one healthy habit you're taking into 2027?", instructions: "Share your intention in a sentence or two.", points: 2, accepts: ["text"] }),

    // ---- Week 6: Finale ----
    m({ id: "w6-all-white", kind: "weekly", category: "photo", week: 6, theme: "Finale Week", social: true, title: "Finale Colour Day: All White",
      description: "Wear white to class for finale week and celebrate how far you've come.", instructions: `Take a photo at the studio and tag us when you post. ${photoRule}`, points: 3, accepts: ["photo", "link"] }),
    m({ id: "w6-water-streak", kind: "weekly", category: "mission", week: 6, theme: "Finale Week", title: "7-Day Water Streak",
      description: "Finish strong: 1 litre of water every day for 7 days straight.", instructions: "Tell us how your streak went.", points: 3, accepts: ["text", "photo"] }),
    m({ id: "w6-reflection", kind: "weekly", category: "mission", week: 6, theme: "Finale Week", title: "What Sunshine Six Gave Me",
      description: "Six weeks done! Tell us what showing up all summer has meant for you.", instructions: "Write a short reflection. Add a progress photo of yourself if you'd like to.", points: 5, accepts: ["text", "photo"] }),
  ];
}

const DEMO_NAMES = ["Jess", "Mia", "Sarah", "Olivia", "Chloe", "Emma", "Grace", "Hannah", "Lily", "Zoe", "Amelia", "Ruby", "Kate", "Lauren", "Tegan", "Brooke", "Megan", "Sophie", "Ella", "Holly", "Kristy", "Natalie", "Georgia", "Tom"];

async function loadDemo(by: string) {
  const w = await world();
  const s = w.s;
  let n = 0;
  for (let i = 0; i < DEMO_NAMES.length; i++) {
    const id = `DEMO-${String(i + 1).padStart(2, "0")}`;
    if (await db().get(`p/${id}`)) continue;
    const startWeek = i >= 20 ? 2 : 1;
    const p: Participant = {
      id, firstName: DEMO_NAMES[i], email: `${DEMO_NAMES[i].toLowerCase()}${i + 1}@demo.summersix`, mobile: `04000000${String(i + 10).padStart(2, "0")}`,
      clientType: i % 3 === 0 ? "pack" : "member", classDays: [CLASS_DAYS[i % 6], CLASS_DAYS[(i + 2) % 6]], classTimes: [CLASS_TIMES[i % 5]],
      instagram: "", leaderboardConsent: i % 9 !== 4, photoConsent: true, privacyAccepted: true, registeredAt: addDays(s.startDate, -3 + (startWeek - 1) * 7) + "T08:00:00.000Z",
      startWeek, status: "active", mindbodyTagged: false, demo: true,
    };
    await db().set(`p/${id}`, p);
    await db().set(`idx/email/${p.email}`, { id });
    await db().set(`idx/mobile/${p.mobile}`, { id });
    // Demo attendance for weeks 1 and 2 only, clearly marked as demo.
    const pattern = [[3, 2], [2, 3], [2, 2], [2, 1], [1, 2], [3, 3], [2, 0], [0, 2], [4, 2], [1, 1], [2, 2], [3, 2]][i % 12];
    const records: AttRecord[] = [];
    pattern.forEach((count, wi) => {
      const wk = wi + 1;
      if (wk < startWeek) return;
      for (let c = 0; c < count; c++) {
        const date = addDays(s.startDate, wi * 7 + ((i + c * 2) % 6));
        const time = ["06:00", "07:15", "09:30", "17:30"][((i + c) % 4)];
        records.push({ key: attendanceKey(date, time, "Studio Pilates Reformer"), date, time, className: "Studio Pilates Reformer", week: wk, source: "demo", addedAt: nowIso(), by: "demo" });
      }
    });
    await saveAtt(id, records);
    if (i < 8) {
      const sid = `DEMO-S${i + 1}`;
      const mid = i % 2 ? "w1-starting-line" : "always-share";
      const approved = i < 5;
      await db().set(`s/${sid}`, {
        id: sid, pid: id, missionId: mid, week: 1, submittedAt: addDays(s.startDate, 1 + (i % 4)) + "T09:00:00.000Z",
        link: mid === "always-share" ? "https://www.instagram.com/p/DEMO" + i : "", text: mid === "w1-starting-line" ? "Post-class selfie (demo, no photo attached)" : "",
        ownPhotoConfirmed: true, shareConsent: i % 2 === 0, status: approved ? "approved" : "pending", points: approved ? w.missionMap.get(mid)?.points || 1 : 0,
        reviewedAt: approved ? nowIso() : undefined, reviewedBy: approved ? "demo" : undefined, demo: true,
      } as Submission);
    }
    n++;
  }
  await audit(by, "demo.load", { participants: n });
  invalidate();
  return n;
}

async function clearDemo(by: string) {
  const w = await world();
  let n = 0;
  for (const p of w.participants.filter((x) => x.demo)) {
    await db().del(`p/${p.id}`);
    await db().del(`att/${p.id}`);
    await db().del(`v/${p.id}`);
    const e = await db().get(`idx/email/${p.email}`);
    if (e?.id === p.id) await db().del(`idx/email/${p.email}`);
    const m = await db().get(`idx/mobile/${p.mobile}`);
    if (m?.id === p.id) await db().del(`idx/mobile/${p.mobile}`);
    n++;
  }
  for (const s of w.subs.filter((x) => x.demo || x.pid.startsWith("DEMO-"))) await db().del(`s/${s.id}`);
  for (const a of w.adjs.filter((x) => x.demo || x.pid.startsWith("DEMO-"))) await db().del(`adj/${a.id}`);
  for (const k of await db().list("msg/")) {
    const m = await db().get(k);
    if (m?.pid?.startsWith("DEMO-")) await db().del(k);
  }
  await audit(by, "demo.clear", { participants: n });
  invalidate();
  return n;
}

// ---------- registration & participant ----------
function validateProfile(b: any, s: Settings, partial = false) {
  const out: any = {};
  if (!partial || "classDays" in b) {
    const days = Array.isArray(b.classDays) ? b.classDays.filter((d: string) => CLASS_DAYS.includes(d)) : [];
    if (!days.length) fail(400, "Please choose at least one usual class day.");
    out.classDays = days;
  }
  if (!partial || "classTimes" in b) {
    const times = Array.isArray(b.classTimes) ? b.classTimes.filter((d: string) => CLASS_TIMES.includes(d)) : [];
    if (!times.length) fail(400, "Please choose at least one usual class time.");
    out.classTimes = times;
  }
  if (!partial || "instagram" in b) {
    const ig = clean(b.instagram, 40).replace(/^@+/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "");
    if (ig && !/^[A-Za-z0-9._]{1,30}$/.test(ig)) fail(400, "That Instagram handle doesn't look right.");
    out.instagram = ig;
  }
  if (!partial || "leaderboardConsent" in b) out.leaderboardConsent = !!b.leaderboardConsent;
  if (!partial || "photoConsent" in b) out.photoConsent = !!b.photoConsent;
  return out;
}

async function register(req: Request) {
  const b = await req.json().catch(() => ({}));
  const w = await world();
  const s = w.s;
  if (!s.registrationOpen) fail(403, "Registrations are closed.");
  if (w.cw > s.weeks) fail(403, "Sunshine Six has finished. Thanks for your interest!");
  const firstName = clean(b.firstName, 40);
  if (!firstName) fail(400, "Please enter your first name.");
  const email = normEmail(b.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail(400, "Please enter a valid email address.");
  const mobile = normMobile(b.mobile);
  if (!mobile) fail(400, "Please enter a valid Australian mobile number (04xx xxx xxx).");
  if (!["member", "pack"].includes(b.clientType)) fail(400, "Please tell us if you're a member or a pack holder.");
  if (!b.privacyAccepted) fail(400, "Please accept the privacy and photo information to join.");
  const prof = validateProfile(b, s);

  if (await db().get(`idx/email/${email}`)) fail(409, "This email is already registered. Use Log in to see your dashboard.");
  if (await db().get(`idx/mobile/${mobile}`)) fail(409, "This mobile number is already registered. Use Log in to see your dashboard.");
  let id = "";
  for (let i = 0; i < 5 && !id; i++) {
    const c = "SS-" + rid(5);
    if (await db().set(`idx/id/${c}`, { at: nowIso() }, { onlyIfNew: true })) id = c;
  }
  if (!(await db().set(`idx/email/${email}`, { id }, { onlyIfNew: true }))) fail(409, "This email is already registered. Use Log in to see your dashboard.");
  if (!(await db().set(`idx/mobile/${mobile}`, { id }, { onlyIfNew: true }))) {
    await db().del(`idx/email/${email}`);
    fail(409, "This mobile number is already registered. Use Log in to see your dashboard.");
  }
  const p: Participant = {
    id, firstName, email, mobile, clientType: b.clientType, ...prof, privacyAccepted: true, registeredAt: nowIso(),
    startWeek: Math.min(Math.max(w.cw, 1), s.weeks), status: "active", mindbodyTagged: false,
    lastLoginAt: nowIso(), lastSeenAt: nowIso(), loginCount: 1,
  } as any;
  await db().set(`p/${id}`, p);
  await queueMessage(w, p, "welcome", 0, "system");
  if (s.welcomeEmailEnabled) {
    // Welcome email goes out straight after sign-up (sent through the Google Apps Script). Logged in the notification log.
    const origin = new URL(req.url).origin;
    const job = sendWelcomeEmail(p, origin).catch((e) => console.error("welcome email", e));
    if (reqCtx?.waitUntil) reqCtx.waitUntil(job);
    else await job;
  }
  await logEvent("registered", p, p.startWeek > 1 ? `Second Wind, starts week ${p.startWeek}` : "");
  invalidate();
  afterWrite();
  return json({ token: await makeToken("p", id, 120), id, secondWind: p.startWeek > 1, startWeek: p.startWeek });
}

async function login(req: Request) {
  const b = await req.json().catch(() => ({}));
  const email = normEmail(b.email);
  const mobile = normMobile(b.mobile);
  const byEmail = await db().get(`idx/email/${email}`);
  const byMobile = await db().get(`idx/mobile/${mobile}`);
  if (!byEmail || !byMobile || byEmail.id !== byMobile.id) fail(401, "We couldn't find a registration with that email and mobile. Check both match what you signed up with.");
  const p = await db().get(`p/${byEmail.id}`);
  if (!p) fail(401, "Registration not found.");
  await db().set(`p/${p.id}`, { ...p, lastLoginAt: nowIso(), lastSeenAt: nowIso(), loginCount: (p.loginCount || 0) + 1 });
  await logEvent("login", p, "");
  invalidate();
  afterWrite();
  return json({ token: await makeToken("p", p.id, 120) });
}

async function me(req: Request): Promise<{ w: World; p: Participant }> {
  const pid = await readToken(bearer(req), "p");
  if (!pid) fail(401, "Please log in again.");
  const w = await world();
  const p = w.participants.find((x) => x.id === pid);
  if (!p) fail(401, "Registration not found.");
  return { w, p: p! };
}

function scorecard(w: World, p: Participant, week: number) {
  const st = statsFor(w, p);
  const ws = st.weeks[week - 1];
  const rows = board(w, week);
  const rank = p.leaderboardConsent ? rows.find((r) => r.pid === p.id)?.rank ?? null : null;
  const next = w.missions.find((m) => m.kind === "weekly" && m.week === week + 1 && m.published);
  // Stats as at the end of that week, so a scorecard stays correct when viewed later.
  const upto = st.weeks.slice(0, week);
  let streak = 0;
  for (let i = upto.length - 1; i >= 0; i--) {
    if (upto[i].won) streak++;
    else break;
  }
  const totalToDate = upto.reduce((a, x) => a + x.classes, 0);
  const wonToDate = upto.filter((x) => x.won).length;
  let message = "";
  if (!ws.eligible) message = "You joined after this week. Your Sunshine Six starts now!";
  else if (ws.won && streak >= 2) message = `Week won, and that's ${streak} in a row. You're on fire!`;
  else if (ws.won) message = "Week won! That's exactly how consistency is built.";
  else if (ws.classes === 1) message = "One class done. Let's lock in two this week.";
  else message = "New week, fresh start. Book your two classes now.";
  return {
    pid: p.id, firstName: p.firstName, mobile: p.mobile, email: p.email, week, range: weekRange(week, w.s),
    eligible: ws.eligible, classes: ws.classes, goal: w.s.weeklyGoal, won: ws.won, totalClasses: totalToDate, target: st.target,
    weeksWon: wonToDate, streak, bonusPoints: ws.missionPoints + ws.photoPoints + ws.adjustPoints, points: ws.points,
    rank, optedIn: p.leaderboardConsent, nextMission: next ? next.title : "", message, bookingUrl: w.s.bookingUrl,
    followUp: ws.eligible && ws.classes < w.s.weeklyGoal, demo: !!p.demo,
  };
}

async function meGet(req: Request) {
  const { w, p } = await me(req);
  const st = statsFor(w, p);
  const mySubs = w.subs.filter((x) => x.pid === p.id);
  const missions = w.missions.filter((m) => m.published).map((m) => {
    const pm = publicMission(w, m);
    const subs = mySubs.filter((x) => x.missionId === m.id).map((x) => ({ id: x.id, status: x.status, points: x.points, week: x.week, submittedAt: x.submittedAt, reviewNote: x.reviewNote || "", hasPhoto: !!x.photo, link: x.link || "", text: x.text || "" }));
    return { ...pm, mySubs: subs };
  });
  const lbWeek = Math.min(Math.max(w.cw, 1), w.s.weeks);
  const rows = board(w, lbWeek);
  const lastWeek = w.cw > w.s.weeks ? w.s.weeks : w.cw - 1;
  const seen = (p as any).lastSeenAt ? Date.parse((p as any).lastSeenAt) : 0;
  if (Date.now() - seen > 30 * 60 * 1000) {
    // Record app visits (at most every 30 minutes) so the studio can see who's engaged.
    await db().set(`p/${p.id}`, { ...p, lastSeenAt: nowIso() });
    await logEvent("app_visit", p, "");
    invalidate();
    afterWrite();
  }
  const imports = await db().list("imp/");
  const lastUpdate = imports.length ? ((await db().get(imports.sort().pop()!))?.at || "") : "";
  const myAtt = (w.att.get(p.id) || []).filter((r) => r.week >= p.startWeek).map((r) => ({ date: r.date, time: r.time, className: r.className, week: r.week, source: r.source }));
  return json({
    attendance: myAtt,
    attendanceUpdatedAt: lastUpdate,
    participant: { ...p },
    stats: st,
    weekMessages: st.weeks.map((ws) => weekMessage(ws, w.s.weeklyGoal, w.cw, ws.week)),
    encouragement: encouragement(st, w.cw),
    cw: w.cw, today: w.today,
    missions,
    rank: p.leaderboardConsent ? rows.find((r) => r.pid === p.id)?.rank ?? null : null,
    scorecard: lastWeek >= 1 ? scorecard(w, p, lastWeek) : null,
    settings: publicSettings(w.s),
  });
}

async function meUpdate(req: Request) {
  const { w, p } = await me(req);
  const b = await req.json().catch(() => ({}));
  const upd = validateProfile(b, w.s, true);
  if ("firstName" in b) {
    const fn = clean(b.firstName, 40);
    if (!fn) fail(400, "First name can't be empty.");
    upd.firstName = fn;
  }
  const np = { ...p, ...upd };
  await db().set(`p/${p.id}`, np);
  await logEvent("profile_update", p, Object.keys(upd).join(", "));
  invalidate();
  afterWrite();
  return json({ ok: true });
}

async function meSubmit(req: Request) {
  const { w, p } = await me(req);
  if (p.status !== "active") fail(403, "Your participation is paused. Please chat to the studio.");
  const b = await req.json().catch(() => ({}));
  const m = w.missionMap.get(clean(b.missionId, 60));
  if (!m || !m.published) fail(404, "Mission not found.");
  const st = missionState(w, m!);
  if (!st.open) fail(403, st.unlocked ? "This mission's submission deadline has passed." : "This mission isn't open yet.");
  const week = m!.kind === "weekly" ? m!.week : (weekOf(w.today, w.s) as number);
  if (week < p.startWeek) fail(403, "This mission was before your Sunshine Six started.");
  if (!b.ownPhotoConfirmed) fail(400, "Please confirm the photo is of you, or of friends who gave permission.");
  const link = clean(b.link, 400);
  const text = clean(b.text, 2000);
  if (link && !/^https?:\/\/\S+$/i.test(link)) fail(400, "Please paste a full link starting with https://");
  if (!link && !text && !b.photo) fail(400, "Please add a photo, a link or your answer.");
  const mine = w.subs.filter((x) => x.pid === p.id && x.missionId === m!.id && x.status !== "rejected" && x.week === week);
  if (m!.kind === "weekly" && mine.length) fail(409, "You've already submitted this mission. We'll review it soon.");
  if (m!.kind === "always" && m!.weeklyCap && mine.length >= m!.weeklyCap) fail(409, `You've reached this week's limit of ${m!.weeklyCap} for this mission.`);
  const id = "S-" + Date.now().toString(36).toUpperCase() + rid(3);
  let photo = "";
  if (b.photo) {
    const img = await readImage(b.photo);
    photo = `sub/${id}`;
    await db().setBin(photo, img.buf, img.type);
  }
  const sub: Submission = {
    id, pid: p.id, missionId: m!.id, week, submittedAt: nowIso(), photo, link, text, ownPhotoConfirmed: true,
    shareConsent: !!b.shareConsent, status: "pending", points: 0,
  };
  await db().set(`s/${id}`, sub);
  await logEvent("mission_submitted", p, m!.title);
  invalidate();
  afterWrite();
  return json({ ok: true, id });
}

function publicSettings(s: Settings) {
  return {
    studioName: s.studioName, startDate: s.startDate, endDate: s.endDate, finaleDate: s.finaleDate, weeks: s.weeks, weeklyGoal: s.weeklyGoal,
    pointsPerClass: s.pointsPerClass, registrationOpen: s.registrationOpen, bookingUrl: s.bookingUrl,
    instagramUrl: s.instagramUrl, facebookUrl: s.facebookUrl, instagramHandle: s.instagramHandle, holidayPassWeeks: s.holidayPassWeeks, previewDate: s.previewDate, classDays: CLASS_DAYS, classTimes: CLASS_TIMES,
  };
}

async function publicGet(req: Request) {
  const w = await world();
  const u = new URL(req.url);
  const def = Math.min(Math.max(w.cw, 1), w.s.weeks);
  const week = Math.min(Math.max(Number(u.searchParams.get("week")) || def, 1), w.s.weeks);
  const rows = board(w, week).filter((r) => r.rank <= 10);
  return json({
    settings: publicSettings(w.s), cw: w.cw, today: w.today, week,
    leaderboard: rows.map(({ pid, ...r }) => r),
    weekWon: weekWon(w, week),
    missions: w.missions.filter((m) => m.published).map((m) => publicMission(w, m)),
    participants: w.participants.filter((p) => p.status === "active").length,
    demoActive: w.participants.some((p) => p.demo),
  });
}

// ---------- admin ----------
async function adminLogin(req: Request) {
  const b = await req.json().catch(() => ({}));
  const pw = env("ADMIN_PASSWORD");
  if (!pw) fail(503, "Admin password isn't configured yet. Set ADMIN_PASSWORD in Netlify environment variables.");
  const s = await getSettings();
  const email = normEmail(b.email);
  const allowed = (s.adminEmails?.length ? s.adminEmails : DEFAULT_SETTINGS.adminEmails).map(normEmail);
  const okPw = String(b.password || "") === pw;
  if (!allowed.includes(email) || !okPw) {
    await new Promise((r) => setTimeout(r, 600));
    fail(401, "Incorrect email or password.");
  }
  // Shared studio account: an optional name records which team member made each change.
  const who = clean(b.name, 40);
  const name = who ? `${who} (${email})` : email;
  await audit(name, "admin.login", { email });
  return json({ token: await makeToken("a", name, 0.5), name, email });
}

async function admin(req: Request): Promise<string> {
  const name = await readToken(bearer(req), "a");
  if (!name) fail(401, "Admin session expired. Please log in again.");
  return name!;
}

async function adminData() {
  const w = await world();
  const participants = w.participants.map((p) => {
    const st = statsFor(w, p);
    const recs = w.att.get(p.id) || [];
    return {
      ...p, stats: st,
      sources: [...new Set(recs.map((r) => r.source))],
      attendance: recs,
    };
  });
  const [imports, messages, auditKeys] = await Promise.all([getPrefix("imp/"), getPrefix("msg/"), db().list("audit/")]);
  const recentAudit = (await getMany(auditKeys.slice(-300))).filter(Boolean).reverse();
  const def = Math.min(Math.max(w.cw, 1), w.s.weeks);
  const boards: Record<number, any> = {};
  const won: Record<number, any> = {};
  for (let wk = 1; wk <= w.s.weeks; wk++) {
    boards[wk] = board(w, wk, { includeHidden: true });
    won[wk] = weekWon(w, wk);
  }
  return json({
    settings: w.s, cw: w.cw, today: w.today, defaultWeek: def,
    participants, missions: w.missions,
    submissions: w.subs.map((s) => ({ ...s, firstName: w.participants.find((p) => p.id === s.pid)?.firstName || "?", missionTitle: w.missionMap.get(s.missionId)?.title || "?", category: w.missionMap.get(s.missionId)?.category || "mission" })),
    adjustments: w.adjs,
    boards, weekWon: won,
    imports: (imports as any[]).sort((a, b) => b.at.localeCompare(a.at)),
    messages: (messages as any[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    audit: recentAudit,
    env: { adminConfigured: !!env("ADMIN_PASSWORD") },
    sheet: (await db().get("sys/sheet")) || null,
  });
}

async function adminUpdateParticipant(by: string, id: string, req: Request) {
  const w = await world();
  const p = w.participants.find((x) => x.id === id);
  if (!p) fail(404, "Participant not found.");
  const b = await req.json().catch(() => ({}));
  const upd: any = validateProfile(b, w.s, true);
  if ("firstName" in b) upd.firstName = clean(b.firstName, 40) || p!.firstName;
  if ("clientType" in b && ["member", "pack"].includes(b.clientType)) upd.clientType = b.clientType;
  if ("status" in b && ["active", "paused", "withdrawn"].includes(b.status)) upd.status = b.status;
  if ("startWeek" in b) upd.startWeek = Math.min(Math.max(Number(b.startWeek) || 1, 1), w.s.weeks);
  if ("mindbodyTagged" in b) upd.mindbodyTagged = !!b.mindbodyTagged;
  if ("notes" in b) upd.notes = clean(b.notes, 1000);
  if ("email" in b) {
    const e = normEmail(b.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) fail(400, "Invalid email.");
    if (e !== p!.email) {
      if (!(await db().set(`idx/email/${e}`, { id }, { onlyIfNew: true }))) fail(409, "Another participant already uses that email.");
      await db().del(`idx/email/${p!.email}`);
      upd.email = e;
    }
  }
  if ("mobile" in b) {
    const m = normMobile(b.mobile);
    if (!m) fail(400, "Invalid mobile.");
    if (m !== p!.mobile) {
      if (!(await db().set(`idx/mobile/${m}`, { id }, { onlyIfNew: true }))) fail(409, "Another participant already uses that mobile.");
      await db().del(`idx/mobile/${p!.mobile}`);
      upd.mobile = m;
    }
  }
  const changes: any = {};
  for (const k of Object.keys(upd)) if (JSON.stringify((p as any)[k]) !== JSON.stringify(upd[k])) changes[k] = { from: (p as any)[k], to: upd[k] };
  await db().set(`p/${id}`, { ...p, ...upd });
  await audit(by, "participant.update", { id, firstName: p!.firstName, changes });
  invalidate();
  return json({ ok: true });
}

async function adminAddAttendance(by: string, pid: string, req: Request) {
  const w = await world();
  const p = w.participants.find((x) => x.id === pid);
  if (!p) fail(404, "Participant not found.");
  const b = await req.json().catch(() => ({}));
  const date = parseDate(b.date);
  const week = weekOf(date, w.s);
  if (!week) fail(400, "That date is outside the Sunshine Six dates.");
  const reason = clean(b.reason, 300);
  if (!reason) fail(400, "Please give a reason. Manual corrections must match a confirmed Mindbody visit.");
  const time = normTime(b.time) || "";
  const className = clean(b.className, 80) || "Class";
  const key = attendanceKey(date, time, className);
  const recs = [...(w.att.get(pid) || [])];
  if (recs.some((r) => r.key === key)) fail(409, "That class is already recorded.");
  const rec: AttRecord = { key, date, time, className, week: week!, source: "manual", addedAt: nowIso(), by, note: reason };
  recs.push(rec);
  await saveAtt(pid, recs);
  await audit(by, "attendance.add", { pid, firstName: p!.firstName, date, time, className, reason });
  invalidate();
  return json({ ok: true });
}

async function adminRemoveAttendance(by: string, pid: string, req: Request) {
  const w = await world();
  const b = await req.json().catch(() => ({}));
  const reason = clean(b.reason, 300);
  if (!reason) fail(400, "Please give a reason for removing this attendance.");
  const recs = w.att.get(pid) || [];
  const rec = recs.find((r) => r.key === b.key);
  if (!rec) fail(404, "Record not found.");
  await saveAtt(pid, recs.filter((r) => r.key !== b.key));
  await audit(by, "attendance.remove", { pid, firstName: w.participants.find((p) => p.id === pid)?.firstName, record: rec, reason });
  invalidate();
  return json({ ok: true });
}

type ImportRow = { name?: string; email?: string; mobile?: string; date?: string; time?: string; className?: string; status?: string };

function analyseImport(w: World, rows: ImportRow[], opts: { statusColumn: boolean }) {
  const emailIdx = new Map(w.participants.map((p) => [p.email, p]));
  const mobileIdx = new Map(w.participants.map((p) => [p.mobile, p]));
  const seen = new Set<string>();
  const statuses = w.s.attendedStatuses.map((x) => x.toLowerCase());
  const out = rows.slice(0, 20000).map((r, i) => {
    const date = parseDate(r.date || "");
    const base = { row: i + 2, name: clean(r.name, 60), email: normEmail(r.email || ""), mobile: normMobile(r.mobile || ""), rawDate: clean(r.date, 40), date, time: normTime(r.time || ""), className: clean(r.className, 80) || "Class", status: clean(r.status, 40) };
    if (!date) return { ...base, result: "error", reason: "Unreadable date" };
    if (opts.statusColumn) {
      const st = base.status.toLowerCase();
      if (!statuses.some((x) => st === x || st.includes(x))) return { ...base, result: "skipped", reason: `Not attended${base.status ? ` (${base.status})` : ""}` };
    }
    const week = weekOf(date, w.s);
    if (!week) return { ...base, result: "skipped", reason: "Outside Sunshine Six dates" };
    const p = (base.email && emailIdx.get(base.email)) || (base.mobile && mobileIdx.get(base.mobile)) || null;
    if (!p) return { ...base, week, result: "unmatched", reason: "Not a registered participant" };
    const matchedBy = base.email && emailIdx.get(base.email) ? "email" : "mobile";
    if (week < p.startWeek) return { ...base, week, pid: p.id, firstName: p.firstName, matchedBy, result: "skipped", reason: `Before they joined (week ${p.startWeek})` };
    const key = attendanceKey(date, base.time, base.className);
    const dupKey = p.id + "#" + key;
    if (seen.has(dupKey) || (w.att.get(p.id) || []).some((x) => x.key === key)) return { ...base, week, pid: p.id, firstName: p.firstName, matchedBy, result: "duplicate", reason: "Already recorded" };
    seen.add(dupKey);
    return { ...base, week, pid: p.id, firstName: p.firstName, matchedBy, key, result: "new", reason: "" };
  });
  const summary: Record<string, number> = { total: out.length, new: 0, duplicate: 0, unmatched: 0, skipped: 0, error: 0 };
  for (const r of out) summary[r.result]++;
  return { rows: out, summary };
}

async function adminImport(by: string, req: Request, commit: boolean) {
  const w = await world();
  const b = await req.json().catch(() => ({}));
  if (!Array.isArray(b.rows)) fail(400, "No rows received.");
  const statusColumn = !!b.statusColumn;
  if (!statusColumn && !b.confirmAttendedOnly) fail(400, "Your file has no status column. Tick the box confirming it only contains attended (signed in) visits, not bookings.");
  const a = analyseImport(w, b.rows, { statusColumn });
  if (!commit) return json(a);
  const id = "IMP-" + Date.now().toString(36).toUpperCase();
  const byPid = new Map<string, AttRecord[]>();
  for (const r of a.rows as any[]) {
    if (r.result !== "new") continue;
    if (!byPid.has(r.pid)) byPid.set(r.pid, [...(w.att.get(r.pid) || [])]);
    byPid.get(r.pid)!.push({ key: r.key, date: r.date, time: r.time, className: r.className, week: r.week, source: b.source === "sync" ? "sync" : "import", importId: id, addedAt: nowIso(), by });
  }
  for (const [pid, recs] of byPid) await saveAtt(pid, recs);
  const unmatched = (a.rows as any[]).filter((r) => r.result === "unmatched").map((r) => ({ name: r.name, email: r.email, mobile: r.mobile, date: r.date }));
  await db().set(`imp/${id}`, { id, at: nowIso(), by, fileName: clean(b.fileName, 120), summary: a.summary, participantsUpdated: byPid.size, unmatched: unmatched.slice(0, 500), source: b.source === "sync" ? "sync" : "import" });
  await audit(by, "attendance.import", { id, fileName: clean(b.fileName, 120), summary: a.summary });
  invalidate();
  return json({ ok: true, id, summary: a.summary, participantsUpdated: byPid.size });
}

async function adminMissionSave(by: string, id: string | null, req: Request) {
  const w = await world();
  const b = await req.json().catch(() => ({}));
  const existing = id ? w.missionMap.get(id) : null;
  if (id && !existing) fail(404, "Mission not found.");
  const kind = b.kind === "always" ? "always" : "weekly";
  const m: Mission = {
    id: existing?.id || "M-" + rid(6),
    kind,
    category: b.category === "photo" ? "photo" : "mission",
    week: kind === "weekly" ? Math.min(Math.max(Number(b.week) || 1, 1), w.s.weeks) : 0,
    theme: clean(b.theme, 60),
    title: clean(b.title, 80) || fail(400, "Please add a mission title."),
    description: clean(b.description, 1000),
    instructions: clean(b.instructions, 2000),
    points: Math.min(Math.max(Math.round(Number(b.points) || 0), 0), 100),
    weeklyCap: kind === "always" ? Math.min(Math.max(Math.round(Number(b.weeklyCap) || 0), 0), 20) : 0,
    deadline: parseDate(b.deadline || "") || "",
    accepts: (Array.isArray(b.accepts) ? b.accepts : []).filter((x: string) => ["photo", "link", "text"].includes(x)),
    image: existing?.image || "",
    published: !!b.published,
    social: !!b.social,
    lead: !!b.lead,
  };
  if (!m.accepts.length) fail(400, "Choose at least one way to submit (photo, link or text).");
  await db().set(`m/${m.id}`, m);
  await audit(by, existing ? "mission.update" : "mission.create", { id: m.id, title: m.title, points: m.points });
  invalidate();
  return json({ ok: true, id: m.id });
}

async function adminMissionImage(by: string, id: string, req: Request) {
  const w = await world();
  const m = w.missionMap.get(id);
  if (!m) fail(404, "Mission not found.");
  const b = await req.json().catch(() => ({}));
  const img = await readImage(b.image);
  const key = `pub/mission-${id}-${Date.now()}`;
  await db().setBin(key, img.buf, img.type);
  await db().set(`m/${id}`, { ...m, image: key });
  await audit(by, "mission.image", { id });
  invalidate();
  return json({ ok: true });
}

async function adminReview(by: string, id: string, req: Request) {
  const w = await world();
  const sub = w.subs.find((x) => x.id === id);
  if (!sub) fail(404, "Submission not found.");
  const b = await req.json().catch(() => ({}));
  const status = b.status;
  if (!["approved", "rejected", "pending"].includes(status)) fail(400, "Invalid status.");
  const m = w.missionMap.get(sub!.missionId);
  let points = 0;
  if (status === "approved") {
    points = Math.min(Math.max(Math.round(Number(b.points ?? m?.points ?? 0)), 0), 100);
    if (m?.kind === "weekly" && w.subs.some((x) => x.id !== id && x.pid === sub!.pid && x.missionId === sub!.missionId && x.status === "approved")) fail(409, "This participant already has an approved entry for this mission.");
    if (m?.kind === "always" && m.weeklyCap) {
      const n = w.subs.filter((x) => x.id !== id && x.pid === sub!.pid && x.missionId === sub!.missionId && x.week === sub!.week && x.status === "approved").length;
      if (n >= m.weeklyCap) fail(409, `Weekly cap of ${m.weeklyCap} already reached for this participant.`);
    }
  }
  const upd = { ...sub!, status, points, reviewNote: clean(b.note, 300), reviewedAt: nowIso(), reviewedBy: by };
  await db().set(`s/${id}`, upd);
  await audit(by, "submission.review", { id, pid: sub!.pid, mission: m?.title, from: sub!.status, to: status, points });
  const p = w.participants.find((x) => x.id === sub!.pid);
  if (status === "approved" && p) await queueMessage(w, p, "mission_approved", sub!.week, by, { mission_title: m?.title || "", points });
  invalidate();
  return json({ ok: true });
}

async function adminAdjust(by: string, req: Request) {
  const w = await world();
  const b = await req.json().catch(() => ({}));
  const p = w.participants.find((x) => x.id === b.pid);
  if (!p) fail(404, "Participant not found.");
  const week = Math.round(Number(b.week));
  if (!(week >= 1 && week <= w.s.weeks)) fail(400, "Invalid week.");
  const points = Math.round(Number(b.points));
  if (!points || Math.abs(points) > 100) fail(400, "Points must be between -100 and 100 and not zero.");
  const reason = clean(b.reason, 300);
  if (!reason) fail(400, "Please give a reason.");
  const a: Adjustment = { id: "ADJ-" + Date.now().toString(36).toUpperCase() + rid(3), pid: p!.id, week, points, reason, by, at: nowIso() };
  await db().set(`adj/${a.id}`, a);
  await audit(by, "points.adjust", { pid: p!.id, firstName: p!.firstName, week, points, reason });
  invalidate();
  return json({ ok: true });
}

async function adminRemoveAdjust(by: string, id: string) {
  const a = await db().get(`adj/${id}`);
  if (!a) fail(404, "Not found.");
  await db().del(`adj/${id}`);
  await audit(by, "points.remove", a);
  invalidate();
  return json({ ok: true });
}

async function adminSettings(by: string, req: Request) {
  const w = await world();
  const b = await req.json().catch(() => ({}));
  const s: any = { ...w.s };
  const dates = ["startDate", "endDate", "finaleDate"];
  for (const k of dates) if (k in b) s[k] = parseDate(b[k]) || fail(400, `Invalid ${k}.`);
  if ("previewDate" in b) s.previewDate = b.previewDate ? parseDate(b.previewDate) || fail(400, "Invalid preview date.") : "";
  for (const k of ["weeklyGoal", "pointsPerClass", "maxClassPointsPerWeek", "holidayPassWeeks"]) if (k in b) s[k] = Math.max(0, Math.round(Number(b[k]) || 0));
  if (s.weeklyGoal < 1) s.weeklyGoal = 2;
  if ("registrationOpen" in b) s.registrationOpen = !!b.registrationOpen;
  if ("bookingUrl" in b) s.bookingUrl = clean(b.bookingUrl, 300);
  if ("appUrl" in b) s.appUrl = clean(b.appUrl, 300);
  if ("attendedStatuses" in b && Array.isArray(b.attendedStatuses)) s.attendedStatuses = b.attendedStatuses.map((x: any) => clean(x, 40).toLowerCase()).filter(Boolean);
  if ("smsTemplates" in b) for (const [k, v] of Object.entries(b.smsTemplates || {})) if (k in DEFAULT_SETTINGS.smsTemplates) s.smsTemplates[k] = clean(v, 1000);
  for (const k of ["instagramUrl", "facebookUrl", "instagramHandle"]) if (k in b) s[k] = clean(b[k], 300);
  if ("welcomeEmailEnabled" in b) s.welcomeEmailEnabled = !!b.welcomeEmailEnabled;
  if ("welcomeEmailSubject" in b) s.welcomeEmailSubject = clean(b.welcomeEmailSubject, 200) || DEFAULT_SETTINGS.welcomeEmailSubject;
  if ("welcomeEmailBody" in b) s.welcomeEmailBody = String(b.welcomeEmailBody || "").replace(/\r/g, "").slice(0, 5000) || DEFAULT_SETTINGS.welcomeEmailBody;
  if ("replyToEmail" in b) s.replyToEmail = normEmail(b.replyToEmail) || "maroochydore@studiopilates.com";
  if ("adminEmails" in b && Array.isArray(b.adminEmails)) {
    const list = [...new Set(b.adminEmails.map((x: any) => normEmail(x)).filter((x: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x)))] as string[];
    if (!list.includes("maroochydore@studiopilates.com")) list.unshift("maroochydore@studiopilates.com");
    s.adminEmails = list.slice(0, 10);
  }
  if ("sheetsWebhookUrl" in b) {
    const u = clean(b.sheetsWebhookUrl, 400);
    if (u && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)) fail(400, "That doesn't look like an Apps Script web app URL. It should start with https://script.google.com/macros/s/ and end with /exec");
    s.sheetsWebhookUrl = u;
  }
  if ("integrations" in b) for (const k of ["mindbody", "sms", "email"]) if (b.integrations?.[k]) s.integrations[k] = b.integrations[k] === "configured" ? "configured" : "pending";
  const { smsTemplates, ...rest } = s;
  const saved = { ...rest, smsTemplates };
  const changed = Object.keys(b);
  await db().set("settings", saved);
  await audit(by, "settings.update", { fields: changed });
  invalidate();
  return json({ ok: true });
}

// ---------- messages (notification log) ----------
async function queueMessage(w: World, p: Participant, trigger: string, week: number, by: string, extra: Record<string, any> = {}) {
  const st = statsFor(w, p);
  const t = w.s.smsTemplates[trigger];
  if (!t) return null;
  const sc = week >= 1 ? scorecard(w, p, week) : null;
  const vars: Record<string, any> = {
    client_name: p.firstName, week, classes: sc?.classes ?? st.thisWeek?.classes ?? 0, won_text: sc?.won ? ", WEEK WON" : "",
    total: st.totalClasses, weeks_won: st.weeksWon, encouragement: sc?.message || encouragement(st, w.cw), booking_link: w.s.bookingUrl,
    app_link: w.s.appUrl || "", mission_title: "", points: "", ...extra,
  };
  const id = `MSG-${Date.now().toString(36).toUpperCase()}${rid(3)}`;
  const msg = {
    id, pid: p.id, firstName: p.firstName, mobile: p.mobile, email: p.email, trigger, week, channel: "sms",
    text: fillTemplate(t, vars).replace(/\s+/g, " ").trim(), status: "draft", createdAt: nowIso(), createdBy: by,
  };
  await db().set(`msg/${id}`, msg);
  return msg;
}

async function adminGenerateMessages(by: string, req: Request) {
  const w = await world();
  const b = await req.json().catch(() => ({}));
  const trigger = String(b.trigger || "");
  if (!(trigger in w.s.smsTemplates)) fail(400, "Unknown message type.");
  const week = Math.round(Number(b.week) || 0);
  const existing = (await getPrefix<any>("msg/")).filter((m) => m.trigger === trigger && m.week === week && m.status !== "cancelled");
  const already = new Set(existing.map((m) => m.pid));
  let n = 0;
  for (const p of w.participants) {
    if (p.status !== "active" || already.has(p.id)) continue;
    const st = statsFor(w, p);
    const ws = week >= 1 ? st.weeks[week - 1] : null;
    let ok = false;
    let extra: any = {};
    switch (trigger) {
      case "welcome": ok = true; break;
      case "scorecard": ok = !!ws && ws.eligible; break;
      case "one_class": ok = !!ws && ws.eligible && ws.classes === 1; break;
      case "no_class": ok = !!ws && ws.eligible && ws.classes === 0; break;
      case "new_mission": {
        const m = w.missions.find((x) => x.kind === "weekly" && x.week === week && x.published);
        ok = !!m && week >= p.startWeek;
        extra = { mission_title: m?.title || "" };
        break;
      }
      case "holiday_pass": ok = st.holidayPass; break;
      case "completion": ok = st.weeksWon > 0; break;
      default: ok = false;
    }
    if (!ok) continue;
    await queueMessage(w, p, trigger, week, by, extra);
    n++;
  }
  await audit(by, "messages.generate", { trigger, week, count: n });
  return json({ ok: true, created: n });
}

async function adminMessageStatus(by: string, req: Request) {
  const b = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(b.ids) ? b.ids : [];
  const status = b.status;
  if (!["approved", "sent", "cancelled", "draft"].includes(status)) fail(400, "Invalid status.");
  let n = 0;
  for (const id of ids.slice(0, 500)) {
    const m = await db().get(`msg/${id}`);
    if (!m) continue;
    if (status === "sent" && m.status !== "approved") continue; // must be approved first
    const upd: any = { ...m, status };
    if (typeof b.text === "string" && ids.length === 1) upd.text = clean(b.text, 1000);
    if (status === "approved") Object.assign(upd, { approvedBy: by, approvedAt: nowIso() });
    if (status === "sent") Object.assign(upd, { sentBy: by, sentAt: nowIso(), sentVia: "manual (integration pending)" });
    await db().set(`msg/${id}`, upd);
    n++;
  }
  await audit(by, "messages.status", { status, count: n });
  return json({ ok: true, updated: n });
}

async function adminScorecards(req: Request) {
  const w = await world();
  const week = Math.min(Math.max(Number(new URL(req.url).searchParams.get("week")) || 1, 1), w.s.weeks);
  const cards = w.participants.filter((p) => p.status === "active").map((p) => scorecard(w, p, week));
  const snap = await db().get(`sc/${week}`);
  return json({ week, cards, snapshot: snap ? { at: snap.at, by: snap.by, count: snap.cards.length } : null });
}

async function adminScorecardSnapshot(by: string, req: Request) {
  const w = await world();
  const b = await req.json().catch(() => ({}));
  const week = Math.min(Math.max(Number(b.week) || 1, 1), w.s.weeks);
  const cards = w.participants.filter((p) => p.status === "active").map((p) => scorecard(w, p, week));
  await db().set(`sc/${week}`, { week, at: nowIso(), by, cards });
  await audit(by, "scorecards.generate", { week, count: cards.length });
  return json({ ok: true, count: cards.length });
}

async function adminBackup() {
  const keys = (await db().list("")).filter((k) => !k.startsWith("sys/"));
  const vals = await getMany(keys);
  const out: Record<string, any> = {};
  keys.forEach((k, i) => (out[k] = vals[i]));
  return new Response(JSON.stringify({ exportedAt: nowIso(), data: out }, null, 1), {
    headers: { "content-type": "application/json", "content-disposition": `attachment; filename="summer-six-backup-${nowIso().slice(0, 10)}.json"`, "cache-control": "no-store" },
  });
}

async function serveFile(req: Request, key: string) {
  if (!key.startsWith("pub/")) {
    // Submission photos are private: admins, or the participant who uploaded it.
    const tok = bearer(req);
    const isAdmin = !!(await readToken(tok, "a"));
    if (!isAdmin) {
      const pid = await readToken(tok, "p");
      const subId = key.replace(/^sub\//, "");
      const sub = pid ? await db().get(`s/${subId}`) : null;
      if (!sub || sub.pid !== pid) fail(403, "Not allowed.");
    }
  }
  const f = await db().getBin(key);
  if (!f) fail(404, "Not found.");
  return new Response(f!.data, { headers: { "content-type": f!.type, "cache-control": key.startsWith("pub/") ? "public, max-age=86400" : "private, no-store" } });
}


// ---------- activity log & Google Sheet sync ----------
let reqCtx: Context | undefined;
let syncWanted = false;
function afterWrite() {
  syncWanted = true;
}

async function logEvent(type: string, p: Participant, detail: string) {
  const key = `evt/${Date.now().toString().padStart(15, "0")}-${rid(4)}`;
  await db().set(key, { at: nowIso(), type, pid: p.id, firstName: p.firstName, email: p.email, mobile: p.mobile, detail, demo: !!p.demo });
}

const EVENT_LABEL: Record<string, string> = { welcome_email_sent: "Welcome email sent", registered: "Registered", login: "Logged in", app_visit: "Opened app", mission_submitted: "Submitted mission", profile_update: "Updated profile" };
const yes = (b: any) => (b ? "Yes" : "No");
const tel = (m: string) => (m ? "'" + m : ""); // keep the leading 0 in Sheets
const bris = (iso: string) => (iso ? new Date(Date.parse(iso) + 10 * 3600e3).toISOString().replace("T", " ").slice(0, 16) : "");

async function buildSheetTabs(w: World) {
  const s = w.s;
  const weeks = Array.from({ length: s.weeks }, (_, i) => i + 1);
  const stats = new Map(w.participants.map((p) => [p.id, statsFor(w, p)]));
  const active = w.participants.filter((p) => p.status === "active");
  const cw = Math.min(Math.max(w.cw, 1), s.weeks);
  const events = (await getPrefix<any>("evt/")).reverse();
  const tabs: { name: string; rows: any[][] }[] = [];

  tabs.push({ name: "Summary", rows: [
    ["Sunshine Six", "Studio Pilates Maroochydore"],
    ["Last updated (Brisbane time)", bris(nowIso())],
    ["Challenge", `${s.startDate} to ${s.endDate}`],
    ["Current week", w.cw === 0 ? "Not started" : w.cw > s.weeks ? "Finished" : `Week ${w.cw} of ${s.weeks}`],
    ["Registered", w.participants.length],
    ["Active", active.length],
    ["Members", active.filter((p) => p.clientType === "member").length],
    ["Pack holders", active.filter((p) => p.clientType === "pack").length],
    ["Second Wind joiners", w.participants.filter((p) => p.startWeek > 1).length],
    [`Week ${cw} goal achieved`, active.filter((p) => cw >= p.startWeek && stats.get(p.id)!.weeks[cw - 1].won).length],
    ["Total classes attended", w.participants.reduce((a, p) => a + stats.get(p.id)!.totalClasses, 0)],
    ["Holiday Pass eligible", active.filter((p) => stats.get(p.id)!.holidayPass).length],
    ["All 6 weeks won", active.filter((p) => stats.get(p.id)!.finisher).length],
    ["Submissions awaiting approval", w.subs.filter((x) => x.status === "pending").length],
    ["Logged in at least once", w.participants.filter((p: any) => p.loginCount > 0).length],
    ["Demo participants (remove before launch)", w.participants.filter((p) => p.demo).length],
  ] });

  tabs.push({ name: "Participants", rows: [
    ["Participant ID", "First name", "Email", "Mobile", "Client type", "Usual days", "Usual times", "Instagram", "Leaderboard consent", "Photo consent",
     "Registered", "Last login", "Last app visit", "Login count", "Start week", "Status", "Total classes", "Target", "Weeks won", "Streak", "Holiday Pass",
     "Bonus points", "Last class", ...weeks.map((k) => `Wk ${k} classes`), ...weeks.map((k) => `Wk ${k} points`), "Tagged in Mindbody", "Demo"],
    ...w.participants.map((p: any) => {
      const st = stats.get(p.id)!;
      return [p.id, p.firstName, p.email, tel(p.mobile), p.clientType === "member" ? "Member" : "Pack holder", p.classDays.join(", "), p.classTimes.join(", "),
        p.instagram ? "@" + p.instagram : "", yes(p.leaderboardConsent), yes(p.photoConsent), bris(p.registeredAt), bris(p.lastLoginAt || ""), bris(p.lastSeenAt || ""),
        p.loginCount || 0, p.startWeek, p.status, st.totalClasses, st.target, st.weeksWon, st.streak, yes(st.holidayPass), st.bonusTotal, st.lastAttendance,
        ...st.weeks.map((x) => (x.eligible ? x.classes : "")), ...st.weeks.map((x) => (x.eligible ? x.points : "")), yes(p.mindbodyTagged), p.demo ? "DEMO" : ""];
    }),
  ] });

  tabs.push({ name: "Weekly Progress", rows: [
    ["Participant ID", "First name", "Week", "Week dates", "Classes", "Goal", "Week won", "Class points", "Mission points", "Photo points", "Adjustments", "Total points", "Demo"],
    ...w.participants.flatMap((p) => stats.get(p.id)!.weeks.filter((x) => x.eligible).map((x) => {
      const r = weekRange(x.week, s);
      return [p.id, p.firstName, x.week, `${r.start} to ${r.end}`, x.classes, s.weeklyGoal, yes(x.won), x.classPoints, x.missionPoints, x.photoPoints, x.adjustPoints, x.points, p.demo ? "DEMO" : ""];
    })),
  ] });

  tabs.push({ name: "Attendance", rows: [
    ["Participant ID", "First name", "Date", "Time", "Class", "Week", "Source", "Added by", "Note"],
    ...w.participants.flatMap((p) => (w.att.get(p.id) || []).map((r) => [p.id, p.firstName, r.date, r.time, r.className, r.week, r.source, r.by || "", r.note || ""])),
  ] });

  tabs.push({ name: "Missions Submitted", rows: [
    ["Submitted", "Participant ID", "First name", "Mission", "Week", "Status", "Points", "Link", "Answer", "Has photo", "OK to share", "Reviewed by"],
    ...w.subs.map((x) => {
      const p = w.participants.find((q) => q.id === x.pid);
      return [bris(x.submittedAt), x.pid, p?.firstName || "", w.missionMap.get(x.missionId)?.title || x.missionId, x.week, x.status, x.points, x.link || "", x.text || "", yes(!!x.photo), yes(x.shareConsent), x.reviewedBy || ""];
    }),
  ] });

  tabs.push({ name: "Friend Leads", rows: [
    ["Submitted", "Referred by", "Referrer mobile", "Mission", "Friend details (as entered)", "Status", "Follow-up notes"],
    ...w.subs.filter((x) => w.missionMap.get(x.missionId)?.lead).map((x) => {
      const p = w.participants.find((q) => q.id === x.pid);
      return [bris(x.submittedAt), p?.firstName || "", tel(p?.mobile || ""), w.missionMap.get(x.missionId)?.title || "", x.text || "", x.status, ""];
    }),
  ] });

  tabs.push({ name: "Leaderboard", rows: [
    ["Week", "Rank", "First name", "Public", "Classes", "Class points", "Mission points", "Photo points", "Adjustments", "Total"],
    ...weeks.flatMap((k) => board(w, k, { includeHidden: true }).map((r: any) => [k, r.rank, r.firstName, r.consent ? "Yes" : "Hidden", r.classes, r.classPoints, r.missionPoints, r.photoPoints, r.adjustPoints, r.points])),
  ] });

  tabs.push({ name: "Activity Log", rows: [
    ["When (Brisbane)", "Activity", "Participant ID", "First name", "Email", "Mobile", "Detail"],
    ...events.slice(0, 20000).map((e) => [bris(e.at), EVENT_LABEL[e.type] || e.type, e.pid, e.firstName, e.email, tel(e.mobile), e.detail || ""]),
  ] });
  return tabs;
}

export async function syncSheet(force = false): Promise<any> {
  const s = await getSettings();
  if (!s.sheetsWebhookUrl) return { ok: false, skipped: "Google Sheet not connected yet." };
  const st = (await db().get("sys/sheet")) || {};
  if (!force && st.lastAt && Date.now() - Date.parse(st.lastAt) < 45000) {
    await db().set("sys/sheet", { ...st, dirty: true });
    return { ok: true, skipped: "Synced recently; queued for the next scheduled sync." };
  }
  invalidate();
  const w = await world();
  const started = nowIso();
  let result: any;
  try {
    const tabs = await buildSheetTabs(w);
    const res = await fetch(s.sheetsWebhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: s.sheetsSecret, tabs }), redirect: "follow" });
    const text = await res.text();
    let body: any = {};
    try { body = JSON.parse(text); } catch { body = { ok: false, error: `Unexpected reply from Google (HTTP ${res.status}). Check the web app is deployed with access set to "Anyone".` }; }
    result = body.ok ? { ok: true, lastAt: started, rows: tabs.reduce((a, t) => a + t.rows.length - 1, 0), dirty: false } : { ok: false, lastAt: started, error: body.error || "Google Sheet rejected the update.", dirty: true };
  } catch (e: any) {
    result = { ok: false, lastAt: started, error: "Couldn't reach the Google Sheet: " + (e?.message || e), dirty: true };
  }
  await db().set("sys/sheet", { ...st, ...result, lastAttemptAt: started, ...(result.ok ? { lastOkAt: started } : {}) });
  return result;
}

/** Called every 10 minutes by the scheduled function: pushes any changes that were throttled. */
export async function scheduledSheetSync() {
  const emailed = await retryQueuedEmails().catch((e) => (console.error("email retry", e), 0));
  if (emailed) console.log("welcome emails sent on retry:", emailed);
  const st = (await db().get("sys/sheet")) || {};
  if (st.dirty || !st.lastOkAt || Date.now() - Date.parse(st.lastOkAt) > 6 * 3600e3) return await syncSheet(true);
  return { ok: true, skipped: "nothing to sync" };
}

async function sheetScript() {
  const s = await getSettings();
  const code = SHEET_SCRIPT.replace("__SECRET__", s.sheetsSecret);
  return json({ code });
}

const SHEET_SCRIPT = `// Sunshine Six -> Google Sheet sync (Studio Pilates Maroochydore)
// Paste this into Extensions > Apps Script in the "sunshine six" sheet, then Deploy > New deployment > Web app.
const SECRET = "__SECRET__";

function doPost(e) {
  const body = JSON.parse(e.postData.contents || "{}");
  if (body.secret !== SECRET) return reply({ ok: false, error: "Secret doesn't match. Copy the script again from the Sunshine Six admin Settings." });
  if (body.type === "email") {
    try {
      MailApp.sendEmail({ to: body.to, subject: body.subject, htmlBody: body.html, body: body.text, name: body.name, replyTo: body.replyTo });
      return reply({ ok: true, sent: body.to });
    } catch (err) {
      return reply({ ok: false, error: "Email failed: " + String(err) });
    }
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    (body.tabs || []).forEach(function (t) { writeTab(ss, t.name, t.rows || []); });
    const blank = ss.getSheetByName("Sheet1");
    if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
    return reply({ ok: true, at: new Date().toISOString() });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// Run this once from the editor (select it, then Run) to approve the email permission.
function authorizeEmail() {
  MailApp.getRemainingDailyQuota();
}

function doGet() {
  return reply({ ok: true, service: "Sunshine Six sheet sync is running" });
}

function writeTab(ss, name, rows) {
  let sh = ss.getSheetByName(name);
  const isNew = !sh;
  if (!sh) sh = ss.insertSheet(name);
  sh.clearContents();
  if (!rows.length) return;
  const width = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 1);
  const data = rows.map(function (r) { const a = r.slice(); while (a.length < width) a.push(""); return a; });
  if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
  if (sh.getMaxRows() < data.length + 1) sh.insertRowsAfter(sh.getMaxRows(), data.length + 1 - sh.getMaxRows());
  sh.getRange(1, 1, data.length, width).setValues(data);
  // Hot espresso theme
  const head = name === "Summary" ? sh.getRange(1, 1, 1, 2) : sh.getRange(1, 1, 1, width);
  head.setBackground("#2a1f1a").setFontColor("#f7f2eb").setFontWeight("bold");
  if (name !== "Summary") {
    sh.setFrozenRows(1);
    if (data.length > 1) {
      const body = sh.getRange(2, 1, data.length - 1, width);
      body.setBackground(null).setFontColor("#2a1f1a");
      sh.getBandings().forEach(function (b) { b.remove(); });
      body.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, false, false).setFirstRowColor("#fffdf9").setSecondRowColor("#f1e7da");
    }
  } else {
    sh.getRange(2, 1, data.length - 1, 1).setFontWeight("bold").setFontColor("#964a2e");
  }
  if (isNew) sh.autoResizeColumns(1, width);
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;


// ---------- welcome email ----------
function emailVars(s: Settings, p: Participant, origin: string) {
  const app = (s.appUrl || origin || "").replace(/\/+$/, "");
  const fmt = (d: string) => {
    const dt = new Date(Date.parse(d + "T00:00:00Z"));
    return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getUTCDay()]} ${dt.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][dt.getUTCMonth()]}`;
  };
  return {
    client_name: p.firstName, participant_id: p.id, start_date: fmt(s.startDate), end_date: fmt(s.endDate),
    app_link: app ? `${app}/#/home` : "", booking_link: s.bookingUrl, instagram: s.instagramHandle,
    second_wind_note: p.startWeek > 1 ? `\n\nYou've joined with Second Wind, so your Sunshine Six starts this week (week ${p.startWeek}). Earlier weeks don't count against you, and your personal goal is ${(s.weeks - p.startWeek + 1) * s.weeklyGoal} classes.` : "",
  };
}

function htmlEsc(t: string) {
  return t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);
}

export function buildWelcomeEmail(s: Settings, p: Participant, origin: string) {
  const v = emailVars(s, p, origin);
  const subject = fillTemplate(s.welcomeEmailSubject, v);
  const text = fillTemplate(s.welcomeEmailBody, v);
  const blocks = text.split(/\n{2,}/).map((para) => {
    const lines = para.split("\n");
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
      return `<ul style="margin:0 0 16px;padding-left:20px">${lines.map((l) => `<li style="margin:0 0 6px">${htmlEsc(l.replace(/^\s*[-•]\s+/, ""))}</li>`).join("")}</ul>`;
    }
    if (lines.length > 1 && lines.slice(1).every((l) => /^\s*[-•]\s+/.test(l))) {
      return `<p style="margin:0 0 8px">${htmlEsc(lines[0])}</p><ul style="margin:0 0 16px;padding-left:20px">${lines.slice(1).map((l) => `<li style="margin:0 0 6px">${htmlEsc(l.replace(/^\s*[-•]\s+/, ""))}</li>`).join("")}</ul>`;
    }
    return `<p style="margin:0 0 16px">${lines.map(htmlEsc).join("<br>")}</p>`;
  }).join("");
  const btn = (href: string, label: string, dark: boolean) => href ? `<a href="${htmlEsc(href)}" style="display:inline-block;background:${dark ? "#2a1f1a" : "#b5603f"};color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:1.5px;text-transform:uppercase;padding:14px 22px;border-radius:12px;margin:0 8px 10px 0">${label}</a>` : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f7f2eb;font-family:Helvetica,Arial,sans-serif;color:#2a1f1a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2eb;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fffdf9;border-radius:18px;overflow:hidden;border:1px solid #e4d8ca">
<tr><td style="background:#2a1f1a;padding:28px 28px 24px">
<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#dccbb6;font-weight:700">Studio Pilates Maroochydore</div>
<div style="font-family:Georgia,serif;font-style:italic;font-weight:700;font-size:40px;line-height:1.05;color:#ffffff;margin-top:10px">Sunshine <span style="color:#e9a27f">Six</span></div>
<div style="font-family:Georgia,serif;font-style:italic;font-size:16px;color:#ece2d5;margin-top:8px">6 Weeks. 12 Classes. One Stronger You.</div>
</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6">${blocks}
<div style="margin-top:8px">${btn(v.app_link, "Open my dashboard", true)}${btn(v.booking_link, "Book your week", false)}</div>
</td></tr>
<tr><td style="padding:16px 28px 24px;font-size:12px;color:#85756a;border-top:1px solid #e4d8ca">Studio Pilates Maroochydore · Sunshine Plaza, Maroochydore<br>Questions? Reply to this email or text the studio on 0483 966 521.</td></tr>
</table></td></tr></table></body></html>`;
  const plain = text + (v.app_link ? `\n\nYour dashboard: ${v.app_link}` : "") + `\nBook your week: ${v.booking_link}`;
  return { subject, html, text: plain };
}

async function postToScript(s: Settings, payload: any): Promise<{ ok: boolean; error?: string }> {
  if (!s.sheetsWebhookUrl) return { ok: false, error: "Google Apps Script not connected yet (Settings > Google Sheet)." };
  try {
    const res = await fetch(s.sheetsWebhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: s.sheetsSecret, ...payload }), redirect: "follow" });
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      return j.ok ? { ok: true } : { ok: false, error: j.error || "Google rejected the request." };
    } catch {
      return { ok: false, error: `Unexpected reply from Google (HTTP ${res.status}).` };
    }
  } catch (e: any) {
    return { ok: false, error: "Couldn't reach Google: " + (e?.message || e) };
  }
}

async function sendWelcomeEmail(p: Participant, origin: string, msgId?: string) {
  const s = await getSettings();
  const mail = buildWelcomeEmail(s, p, origin);
  const id = msgId || `MSG-${Date.now().toString(36).toUpperCase()}${rid(3)}`;
  const prev = msgId ? await db().get(`msg/${msgId}`) : null;
  const base = prev || { id, pid: p.id, firstName: p.firstName, mobile: p.mobile, email: p.email, trigger: "welcome_email", week: 0, channel: "email", text: mail.subject, createdAt: nowIso(), createdBy: "system", attempts: 0, origin };
  const r = await postToScript(s, { type: "email", to: p.email, subject: mail.subject, html: mail.html, text: mail.text, name: "Studio Pilates Maroochydore", replyTo: s.replyToEmail });
  const upd = r.ok
    ? { ...base, status: "sent", sentAt: nowIso(), sentBy: "system", sentVia: "email (automatic)", error: "", attempts: (base.attempts || 0) + 1 }
    : { ...base, status: "queued", error: r.error, attempts: (base.attempts || 0) + 1 };
  await db().set(`msg/${id}`, upd);
  if (r.ok) await logEvent("welcome_email_sent", p, p.email);
  return upd;
}

/** Retries welcome emails that couldn't be sent yet (e.g. before the Apps Script was connected). */
async function retryQueuedEmails(limit = 40) {
  const s = await getSettings();
  if (!s.sheetsWebhookUrl || !s.welcomeEmailEnabled) return 0;
  const queued = (await getPrefix<any>("msg/")).filter((m) => m.channel === "email" && m.status === "queued" && (m.attempts || 0) < 6).slice(0, limit);
  let n = 0;
  for (const m of queued) {
    const p = await db().get(`p/${m.pid}`);
    if (!p || p.demo) continue;
    const r = await sendWelcomeEmail(p, m.origin || "", m.id);
    if (r.status === "sent") n++;
  }
  return n;
}

async function adminTestEmail(by: string, req: Request) {
  const s = await getSettings();
  const b = await req.json().catch(() => ({}));
  const to = normEmail(b.to || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) fail(400, "Enter an email address to send the test to.");
  const sample: Participant = { id: "SS-TEST1", firstName: "Sam", email: to, mobile: "0400000000", clientType: "member", classDays: [], classTimes: [], instagram: "", leaderboardConsent: true, photoConsent: false, privacyAccepted: true, registeredAt: nowIso(), startWeek: 1, status: "active", mindbodyTagged: false };
  const mail = buildWelcomeEmail(s, sample, new URL(req.url).origin);
  const r = await postToScript(s, { type: "email", to, subject: "[TEST] " + mail.subject, html: mail.html, text: mail.text, name: "Studio Pilates Maroochydore", replyTo: s.replyToEmail });
  await audit(by, "email.test", { to, ok: r.ok, error: r.error || "" });
  if (!r.ok) fail(502, r.error || "Couldn't send.");
  return json({ ok: true });
}

async function adminEmailPreview(req: Request) {
  const s = await getSettings();
  const sample: Participant = { id: "SS-AB3CD", firstName: "Sam", email: "sam@example.com", mobile: "0400000000", clientType: "member", classDays: [], classTimes: [], instagram: "", leaderboardConsent: true, photoConsent: false, privacyAccepted: true, registeredAt: nowIso(), startWeek: 1, status: "active", mindbodyTagged: false };
  const mail = buildWelcomeEmail(s, sample, new URL(req.url).origin);
  return json(mail);
}

async function adminResendEmail(by: string, req: Request) {
  const b = await req.json().catch(() => ({}));
  const p = await db().get(`p/${clean(b.pid, 40)}`);
  if (!p) fail(404, "Participant not found.");
  const r = await sendWelcomeEmail(p, new URL(req.url).origin);
  await audit(by, "email.resend", { pid: p.id, firstName: p.firstName, status: r.status, error: r.error || "" });
  if (r.status !== "sent") fail(502, r.error || "Couldn't send.");
  return json({ ok: true });
}

// ---------- router ----------
async function routeReq(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
    const M = req.method;
    const seg = path.split("/").filter(Boolean);

    if (M === "GET" && path === "/public") return await publicGet(req);
    if (M === "POST" && path === "/register") return await register(req);
    if (M === "POST" && path === "/login") return await login(req);
    if (M === "GET" && seg[0] === "file") return await serveFile(req, decodeURIComponent(seg.slice(1).join("/")));
    if (M === "GET" && path === "/me") return await meGet(req);
    if (M === "PUT" && path === "/me") return await meUpdate(req);
    if (M === "POST" && path === "/me/submit") return await meSubmit(req);
    if (M === "POST" && path === "/admin/login") return await adminLogin(req);

    if (seg[0] === "admin") {
      const by = await admin(req);
      if (M !== "GET" && seg[1] !== "sheet" && seg[1] !== "email") afterWrite();
      const r = seg.slice(1).join("/");
      if (M === "GET" && r === "data") return await adminData();
      if (M === "PUT" && seg[1] === "participants" && seg[2]) return await adminUpdateParticipant(by, seg[2], req);
      if (M === "POST" && seg[1] === "attendance" && seg[2] && seg[3] === "add") return await adminAddAttendance(by, seg[2], req);
      if (M === "POST" && seg[1] === "attendance" && seg[2] && seg[3] === "remove") return await adminRemoveAttendance(by, seg[2], req);
      if (M === "POST" && r === "import/preview") return await adminImport(by, req, false);
      if (M === "POST" && r === "import/commit") return await adminImport(by, req, true);
      if (M === "POST" && r === "missions") return await adminMissionSave(by, null, req);
      if (M === "PUT" && seg[1] === "missions" && seg[2] && !seg[3]) return await adminMissionSave(by, seg[2], req);
      if (M === "POST" && seg[1] === "missions" && seg[3] === "image") return await adminMissionImage(by, seg[2], req);
      if (M === "POST" && seg[1] === "submissions" && seg[2]) return await adminReview(by, seg[2], req);
      if (M === "POST" && r === "adjust") return await adminAdjust(by, req);
      if (M === "DELETE" && seg[1] === "adjust" && seg[2]) return await adminRemoveAdjust(by, seg[2]);
      if (M === "PUT" && r === "settings") return await adminSettings(by, req);
      if (M === "POST" && r === "sheet/sync") return json(await syncSheet(true));
      if (M === "GET" && r === "sheet/script") return await sheetScript();
      if (M === "POST" && r === "email/test") return await adminTestEmail(by, req);
      if (M === "GET" && r === "email/preview") return await adminEmailPreview(req);
      if (M === "POST" && r === "email/resend") return await adminResendEmail(by, req);
      if (M === "POST" && r === "messages/generate") return await adminGenerateMessages(by, req);
      if (M === "POST" && r === "messages/status") return await adminMessageStatus(by, req);
      if (M === "GET" && r === "scorecards") return await adminScorecards(req);
      if (M === "POST" && r === "scorecards/generate") return await adminScorecardSnapshot(by, req);
      if (M === "POST" && r === "demo/load") return json({ ok: true, loaded: await loadDemo(by) });
      if (M === "POST" && r === "demo/clear") return json({ ok: true, removed: await clearDemo(by) });
      if (M === "GET" && r === "backup") return await adminBackup();
    }
    return json({ error: "Not found" }, 404);
  } catch (e: any) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}

export default async (req: Request, context?: Context) => {
  reqCtx = context;
  syncWanted = false;
  const res = await routeReq(req);
  if (syncWanted && res.status < 400) {
    const job = syncSheet(false).catch((e) => console.error("sheet sync", e));
    if (context?.waitUntil) context.waitUntil(job);
    else await job;
  }
  return res;
};

export const config: Config = { path: "/api/*" };

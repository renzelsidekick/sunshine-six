// Pure challenge logic for Sunshine Six. No storage access here so it can be tested directly.

export type Settings = {
  studioName: string;
  appUrl: string;
  startDate: string; // YYYY-MM-DD (Monday of week 1)
  endDate: string; // last day attendance counts
  finaleDate: string;
  weeks: number;
  weeklyGoal: number;
  pointsPerClass: number;
  maxClassPointsPerWeek: number; // 0 = no cap
  holidayPassWeeks: number;
  registrationOpen: boolean;
  bookingUrl: string;
  attendedStatuses: string[];
  instagramUrl: string;
  facebookUrl: string;
  instagramHandle: string;
  sheetsWebhookUrl: string;
  adminEmails: string[];
  welcomeEmailEnabled: boolean;
  welcomeEmailSubject: string;
  welcomeEmailBody: string;
  replyToEmail: string;
  sheetsSecret: string;
  smsTemplates: Record<string, string>;
  integrations: { mindbody: string; sms: string; email: string };
  previewDate: string;
};

export const DEFAULT_SETTINGS: Settings = {
  studioName: "Studio Pilates Maroochydore",
  appUrl: "",
  startDate: "2026-12-07",
  endDate: "2027-01-16",
  finaleDate: "2027-01-16",
  weeks: 6,
  weeklyGoal: 2,
  pointsPerClass: 1,
  maxClassPointsPerWeek: 0,
  holidayPassWeeks: 6,
  registrationOpen: true,
  bookingUrl: "https://www.studiopilates.com/studios/maroochydore/",
  attendedStatuses: ["signed in", "signed-in", "attended", "checked in", "checked-in", "completed", "visited", "present"],
  instagramUrl: "https://www.instagram.com/studiopilates_maroochydore/",
  facebookUrl: "https://www.studiopilates.com/studios/maroochydore/",
  instagramHandle: "@studiopilates_maroochydore",
  sheetsWebhookUrl: "",
  adminEmails: ["maroochydore@studiopilates.com"],
  welcomeEmailEnabled: true,
  replyToEmail: "maroochydore@studiopilates.com",
  welcomeEmailSubject: "Welcome to Sunshine Six, {client_name}!",
  welcomeEmailBody: `Hi {client_name},

Welcome to Sunshine Six! We're so happy you're joining us for 6 weeks of summer at Studio Pilates Maroochydore.

Your goal is simple: 2 classes a week from {start_date} to {end_date}. That's 12 classes and one stronger you.{second_wind_note}

Here's how it works:
- Book and attend 2 classes each week (Monday to Sunday)
- Your progress updates each Monday from the studio's attendance records
- Try the optional weekly missions for bonus points on the leaderboard
- Win every week to earn your Sunshine Six Holiday Pass

Your participant ID is {participant_id}. Check your progress anytime on your dashboard. Just log in with this email and your mobile number.

Follow us on Instagram {instagram} so you never miss a mission.

We can't wait to see you in the studio.

Tash and the Studio Pilates Maroochydore team`,
  sheetsSecret: "",
  smsTemplates: {
    welcome:
      "Hi {client_name}, it's Tash from Studio Pilates Maroochydore. You're officially in Sunshine Six! 2 classes a week for 6 weeks. Track your progress here: {app_link} See you on the reformer!",
    scorecard:
      "Hi {client_name}, it's Tash from Studio Pilates Maroochydore. Your Sunshine Six week {week} scorecard: {classes}/2 classes{won_text}. Total classes: {total}. Weeks won: {weeks_won}/6. {encouragement} Book your week: {booking_link} See you on the reformer!",
    one_class:
      "Hi {client_name}, it's Tash from Studio Pilates Maroochydore. You're just 1 class away from winning Sunshine Six week {week}! Grab a spot before Sunday: {booking_link} See you on the reformer!",
    no_class:
      "Hi {client_name}, it's Tash from Studio Pilates Maroochydore. Sunshine Six week {week} is still wide open for you. Two classes is all it takes and we'd love to see you: {booking_link} See you on the reformer!",
    new_mission:
      "Hi {client_name}, it's Tash from Studio Pilates Maroochydore. This week's Sunshine Six mission is live: {mission_title}. Earn bonus points here: {app_link} See you on the reformer!",
    mission_approved:
      "Hi {client_name}, it's Tash from Studio Pilates Maroochydore. Your Sunshine Six mission \"{mission_title}\" is approved, +{points} points! See you on the reformer!",
    holiday_pass:
      "Hi {client_name}, it's Tash from Studio Pilates Maroochydore. You've earned your Sunshine Six Holiday Pass! Thank you for showing up all summer. See you on the reformer!",
    completion:
      "Hi {client_name}, it's Tash from Studio Pilates Maroochydore. You did it! {total} classes and {weeks_won}/6 weeks won in Sunshine Six. Join us for the finale on Sat 16 Jan. See you on the reformer!",
  },
  integrations: { mindbody: "pending", sms: "pending", email: "pending" },
  previewDate: "",
};

export const CLASS_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const CLASS_TIMES = ["Early morning (5 to 7am)", "Morning (7 to 10am)", "Midday (10am to 2pm)", "Afternoon (2 to 5pm)", "Evening (5pm onwards)"];

const DAY = 86400000;

export function parseYmd(s: string): number {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
export function ymd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
export function addDays(s: string, n: number): string {
  return ymd(parseYmd(s) + n * DAY);
}

/** Today in Brisbane (UTC+10, no daylight saving), or the admin preview date. */
export function todayStr(settings: Settings, now = Date.now()): string {
  if (settings.previewDate && /^\d{4}-\d{2}-\d{2}$/.test(settings.previewDate)) return settings.previewDate;
  return ymd(now + 10 * 3600 * 1000);
}

/** Week number 1..weeks for a date inside the challenge, otherwise null. */
export function weekOf(date: string, s: Settings): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (date < s.startDate || date > s.endDate) return null;
  const w = Math.floor((parseYmd(date) - parseYmd(s.startDate)) / DAY / 7) + 1;
  return w >= 1 && w <= s.weeks ? w : null;
}

/** 0 = before the challenge, 1..weeks = live, weeks+1 = finished. */
export function currentWeek(s: Settings, today = todayStr(s)): number {
  if (today < s.startDate) return 0;
  if (today > s.endDate) return s.weeks + 1;
  return weekOf(today, s) ?? s.weeks + 1;
}

export function weekRange(w: number, s: Settings): { start: string; end: string } {
  const start = addDays(s.startDate, (w - 1) * 7);
  let end = addDays(start, 6);
  if (end > s.endDate) end = s.endDate;
  return { start, end };
}

export function normEmail(e: string): string {
  return String(e || "").trim().toLowerCase();
}
/** Normalise Australian mobiles to 04XXXXXXXX. Returns "" when not plausible. */
export function normMobile(m: string): string {
  let d = String(m || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+61")) d = "0" + d.slice(3);
  else if (d.startsWith("61") && d.length === 11) d = "0" + d.slice(2);
  d = d.replace(/\D/g, "");
  if (d.length === 9 && d.startsWith("4")) d = "0" + d;
  return /^0\d{9}$/.test(d) ? d : "";
}

/** Parse Mindbody style dates. Slash dates are read day-first (Australian). */
export function parseDate(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  m = s.match(/(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?,?\s+(\d{4})/);
  if (m) {
    const mi = months.indexOf(m[2].toLowerCase());
    if (mi >= 0) return `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  m = s.match(/([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m) {
    const mi = months.indexOf(m[1].toLowerCase());
    if (mi >= 0) return `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  return "";
}

export function normTime(raw: string): string {
  const s = String(raw || "").trim().toLowerCase();
  const m = s.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return "";
  let h = Number(m[1]);
  const min = m[2] || "00";
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${min}`;
}

export function attendanceKey(date: string, time: string, className: string): string {
  return `${date}|${normTime(time) || "--"}|${String(className || "class").trim().toLowerCase().replace(/\s+/g, " ")}`;
}

export type AttRecord = {
  key: string;
  date: string;
  time: string;
  className: string;
  week: number;
  source: "import" | "sync" | "manual" | "demo";
  importId?: string;
  addedAt: string;
  by?: string;
  note?: string;
};

export type Participant = {
  id: string;
  firstName: string;
  email: string;
  mobile: string;
  clientType: "member" | "pack";
  classDays: string[];
  classTimes: string[];
  instagram: string;
  leaderboardConsent: boolean;
  photoConsent: boolean;
  privacyAccepted: boolean;
  registeredAt: string;
  startWeek: number;
  status: "active" | "paused" | "withdrawn";
  mindbodyTagged: boolean;
  demo?: boolean;
  notes?: string;
};

export type Mission = {
  id: string;
  kind: "weekly" | "always";
  category: "mission" | "photo";
  week: number; // for weekly missions
  theme: string;
  title: string;
  description: string;
  instructions: string;
  points: number;
  weeklyCap: number; // for always-on missions: max approved per week
  deadline: string; // YYYY-MM-DD, blank = end of mission week
  accepts: ("photo" | "link" | "text")[];
  image?: string;
  published: boolean;
  social?: boolean; // show Instagram and Facebook buttons
  lead?: boolean; // answers are friend leads, listed in the Friend Leads sheet
  demo?: boolean;
};

export type Submission = {
  id: string;
  pid: string;
  missionId: string;
  week: number;
  submittedAt: string;
  photo?: string;
  link?: string;
  text?: string;
  ownPhotoConfirmed: boolean;
  shareConsent: boolean;
  status: "pending" | "approved" | "rejected";
  points: number;
  reviewNote?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  demo?: boolean;
};

export type Adjustment = { id: string; pid: string; week: number; points: number; reason: string; by: string; at: string; demo?: boolean };

export type WeekStat = {
  week: number;
  eligible: boolean;
  classes: number;
  won: boolean;
  classPoints: number;
  missionPoints: number;
  photoPoints: number;
  adjustPoints: number;
  points: number;
  lastDate: string;
};

export type Stats = {
  weeks: WeekStat[];
  totalClasses: number;
  weeksWon: number;
  eligibleWeeks: number;
  target: number;
  remaining: number;
  streak: number;
  holidayPassRequired: number;
  holidayPass: boolean;
  finisher: boolean;
  bonusTotal: number;
  lastAttendance: string;
  thisWeek: WeekStat | null;
};

export function computeStats(
  p: Participant,
  records: AttRecord[],
  subs: Submission[],
  adjs: Adjustment[],
  missions: Map<string, Mission>,
  s: Settings,
  cw: number,
): Stats {
  const weeks: WeekStat[] = [];
  for (let w = 1; w <= s.weeks; w++) {
    weeks.push({ week: w, eligible: w >= p.startWeek, classes: 0, won: false, classPoints: 0, missionPoints: 0, photoPoints: 0, adjustPoints: 0, points: 0, lastDate: "" });
  }
  let lastAttendance = "";
  for (const r of records) {
    const ws = weeks[r.week - 1];
    if (!ws || !ws.eligible) continue;
    ws.classes++;
    if (r.date > ws.lastDate) ws.lastDate = r.date;
    if (r.date > lastAttendance) lastAttendance = r.date;
  }
  for (const sub of subs) {
    if (sub.status !== "approved") continue;
    const ws = weeks[sub.week - 1];
    if (!ws || !ws.eligible) continue;
    const m = missions.get(sub.missionId);
    if (m?.category === "photo") ws.photoPoints += sub.points;
    else ws.missionPoints += sub.points;
  }
  for (const a of adjs) {
    const ws = weeks[a.week - 1];
    if (!ws || !ws.eligible) continue;
    ws.adjustPoints += a.points;
  }
  let totalClasses = 0, weeksWon = 0, bonusTotal = 0;
  for (const ws of weeks) {
    // The weekly goal is decided by attendance alone. Bonus points never count towards it.
    ws.won = ws.eligible && ws.classes >= s.weeklyGoal;
    const counted = s.maxClassPointsPerWeek > 0 ? Math.min(ws.classes, s.maxClassPointsPerWeek) : ws.classes;
    ws.classPoints = counted * s.pointsPerClass;
    ws.points = ws.classPoints + ws.missionPoints + ws.photoPoints + ws.adjustPoints;
    totalClasses += ws.classes;
    if (ws.won) weeksWon++;
    bonusTotal += ws.missionPoints + ws.photoPoints + ws.adjustPoints;
  }
  const eligibleWeeks = weeks.filter((w) => w.eligible).length;
  const target = eligibleWeeks * s.weeklyGoal;
  // Streak: consecutive weeks won counting back from the current week (if already won) or the last finished week.
  let streak = 0;
  const last = Math.min(cw, s.weeks);
  let startFrom = last;
  if (last >= 1 && cw <= s.weeks && !weeks[last - 1].won) startFrom = last - 1;
  for (let w = startFrom; w >= 1; w--) {
    if (weeks[w - 1].won) streak++;
    else break;
  }
  const holidayPassRequired = Math.min(s.holidayPassWeeks, eligibleWeeks);
  return {
    weeks,
    totalClasses,
    weeksWon,
    eligibleWeeks,
    target,
    remaining: Math.max(0, target - totalClasses),
    streak,
    holidayPassRequired,
    holidayPass: holidayPassRequired > 0 && weeksWon >= holidayPassRequired,
    finisher: weeksWon >= s.weeks,
    bonusTotal,
    lastAttendance,
    thisWeek: cw >= 1 && cw <= s.weeks ? weeks[cw - 1] : null,
  };
}

export function weekMessage(ws: WeekStat | null, goal: number, cw: number, w: number): string {
  if (!ws) return "";
  if (!ws.eligible) return "Before you joined";
  if (ws.won) return "WEEK WON!";
  if (w > cw) return "Coming up";
  const left = goal - ws.classes;
  if (w < cw) return ws.classes > 0 ? `${ws.classes}/${goal}, so close` : "A fresh start next week";
  if (left === 1) return "One more to go!";
  return "Your next class is waiting!";
}

export function encouragement(st: Stats, cw: number): string {
  const tw = st.thisWeek;
  if (st.finisher) return "Six weeks won. You're a Sunshine Six finisher!";
  if (tw?.won) return "Week won! Anything extra this week is bonus points.";
  if (tw && tw.classes === 1) return "One more class and this week is yours.";
  if (st.streak >= 2) return `${st.streak} weeks in a row. Keep the streak alive!`;
  if (cw === 0) return "The challenge starts soon. Book your first two classes now.";
  return "Two classes this week is all it takes. Your next class is waiting!";
}

export type BoardRow = { pid: string; firstName: string; points: number; classes: number; classPoints: number; missionPoints: number; photoPoints: number; adjustPoints: number; rank: number; demo?: boolean; secondWind: boolean };

export function rankRows(rows: Omit<BoardRow, "rank">[]): BoardRow[] {
  const sorted = [...rows].sort((a, b) => b.points - a.points || b.classes - a.classes || a.firstName.localeCompare(b.firstName));
  let rank = 0, prev: number | null = null, prevC: number | null = null;
  return sorted.map((r, i) => {
    if (r.points !== prev || r.classes !== prevC) rank = i + 1;
    prev = r.points;
    prevC = r.classes;
    return { ...r, rank };
  });
}

export function fillTemplate(t: string, vars: Record<string, string | number>): string {
  return t.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

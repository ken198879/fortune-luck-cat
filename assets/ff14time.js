// FF14 の時刻計算(サイトと Discord 通知の両方で使う共通モジュール)
// すべて日本時間(JST)基準。ブラウザでも Node.js でも動く。

export const MIN = 60e3, H = 3600e3, D = 86400e3, W = 7 * D;

/** JST の年月日時分 → UTC ミリ秒 */
export const jst = (y, mo, d, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h - 9, mi);
/** UTC ミリ秒 → JST の {y, mo, d, h, mi, wd} */
export function parts(ms) {
  const t = new Date(ms + 9 * H);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), wd: t.getUTCDay() };
}
/** その日の JST 0:00 */
export const dayStart = ms => Math.floor((ms + 9 * H) / D) * D - 9 * H;

const WD = ["日", "月", "火", "水", "木", "金", "土"];
const p2 = n => String(n).padStart(2, "0");
export const fmtTime = ms => { const p = parts(ms); return `${p2(p.h)}:${p2(p.mi)}`; };
export const fmtDate = ms => { const p = parts(ms); return `${p.mo}/${p.d}(${WD[p.wd]})`; };
export const fmtDateShort = ms => { const p = parts(ms); return `${p.mo}/${p.d}`; };
export const weekdayJa = i => WD[i];

/** 残り時間を「3日4時間」「2時間5分」「4分09秒」で */
export function span(ms, withSec = true) {
  if (ms < 0) ms = 0;
  const d = Math.floor(ms / D), h = Math.floor(ms % D / H), m = Math.floor(ms % H / MIN), s = Math.floor(ms % MIN / 1000);
  if (d > 0) return `${d}日${h}時間`;
  if (h > 0) return `${h}時間${m}分`;
  return withSec ? `${m}分${p2(s)}秒` : `${Math.max(1, m)}分`;
}

/* ---------- リセット類 ---------- */
// 1970/1/1(木) 00:00 UTC からのずらし量で週次の時刻を表す
const nextDailyAt = (n, offsetUtc) => (Math.floor((n - offsetUtc) / D) + 1) * D + offsetUtc;
const nextWeeklyAt = (n, offset) => (Math.floor((n - offset) / W) + 1) * W + offset;
const OFF_WEEKLY = 5 * D + 8 * H;   // 火 08:00 UTC = 火 17:00 JST
const OFF_JUMBO = 2 * D + 12 * H;   // 土 12:00 UTC = 土 21:00 JST(日本DC)
const OFF_FASHION = 1 * D + 8 * H;  // 金 08:00 UTC = 金 17:00 JST

export const nextDaily = n => nextDailyAt(n, 15 * H);       // 毎日 0:00 JST(デイリー)
export const nextGC = n => nextDailyAt(n, 20 * H);          // 毎日 5:00 JST(GC納品)
export const nextWeekly = n => nextWeeklyAt(n, OFF_WEEKLY);  // 火 17:00 JST
export const nextJumbo = n => nextWeeklyAt(n, OFF_JUMBO);    // 土 21:00 JST
/** 「どの日/週のぶんか」を表す番号(チェックリストのリセット判定に使う) */
export const dailyKey = n => Math.floor((n - 15 * H) / D);
export const weeklyKey = n => Math.floor((n - OFF_WEEKLY) / W);

/** ファッションチェック: 金17:00〜火17:00 が採点期間 */
export function fashion(n) {
  const open = nextWeeklyAt(n, OFF_FASHION) - W;  // 直近の金17:00
  const close = open + 4 * D;                     // その次の火17:00
  return n < close ? { judging: true, until: close } : { judging: false, until: open + W };
}

/** エオルゼア時間 {h, m} */
export function eorzea(n) {
  const e = n * (3600 / 175);
  return { h: Math.floor(e / H) % 24, m: Math.floor(e / MIN) % 60 };
}

/* ---------- ハウジング抽選(応募5日+結果発表4日の9日周期) ---------- */
export const HOUSING_ANCHOR = jst(2026, 11, 20);
export function housingAt(n) {
  const i = Math.floor((n - HOUSING_ANCHOR) / D);
  const c = Math.floor(i / 9), k = i - c * 9;
  const cycle = HOUSING_ANCHOR + c * 9 * D;
  return k < 5
    ? { kind: "entry", name: "応募期間", day: k + 1, total: 5, start: cycle, end: cycle + 5 * D, cycle, cycleDay: k }
    : { kind: "result", name: "結果発表期間", day: k - 4, total: 4, start: cycle + 5 * D, end: cycle + 9 * D, cycle, cycleDay: k };
}
export function housingUpcoming(n, count = 3) {
  const out = []; let t = housingAt(n).end;
  for (let i = 0; i < count; i++) { const p = housingAt(t); out.push(p); t = p.end; }
  return out;
}

/* ---------- FC予定(data/fc-events.json)の展開 ---------- */
function parseDate(s) { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s || ""); return m ? [+m[1], +m[2], +m[3]] : null; }
function parseHM(s) { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ""); return m ? [+m[1], +m[2]] : null; }

/** [from, to) の範囲にかかる FC 予定を1回ずつのリストにして返す */
export function expandFcEvents(list, from, to) {
  const out = [];
  for (const ev of list || []) {
    const d = parseDate(ev.date); if (!d || !ev.title) continue;
    const t = parseHM(ev.time) || [0, 0];
    const first = jst(d[0], d[1], d[2], t[0], t[1]);
    const endHM = parseHM(ev.end);
    let dur = endHM ? jst(d[0], d[1], d[2], endHM[0], endHM[1]) - first : 0;
    if (dur < 0) dur += D;
    const step = ev.repeat === "weekly" ? W : ev.repeat === "biweekly" ? 2 * W : 0;
    const u = parseDate(ev.until);
    const until = u ? jst(u[0], u[1], u[2]) + D : Infinity;
    let k = step ? Math.max(0, Math.floor((from - first - dur) / step)) : 0;
    for (let i = 0; i < 400; i++, k++) {
      const s = first + k * step;
      if (s >= to || s >= until) break;
      if (s + dur >= from) out.push({ type: "fc", title: ev.title, start: s, end: dur ? s + dur : null, allDay: !parseHM(ev.time), place: ev.place || "", memo: ev.memo || "", sample: !!ev.sample });
      if (!step) break;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

"use strict";
/* Logic tests for the Pomodoro Timer. Run: node test_pomodoro.js */
const p = require("./script.js");

let passed = 0, failed = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; }
  else { failed++; console.log("FAIL: " + name + " — got " + a + ", expected " + e); }
}
function checkTrue(name, cond) { check(name, !!cond, true); }

const S = p.DEFAULT_SETTINGS;

/* Defaults + presets */
check("default focus 25", S.focusMinutes, 25);
check("default short 5", S.shortMinutes, 5);
check("default long 15", S.longMinutes, 15);
check("default sessions 4", S.sessionsBeforeLong, 4);
check("default auto-start off", S.autoStartNext, false);
check("default sound on", S.soundOn, true);
check("classic preset", p.PRESETS.classic, { focusMinutes: 25, shortMinutes: 5, longMinutes: 15, sessionsBeforeLong: 4 });
check("deep preset", p.PRESETS.deep, { focusMinutes: 50, shortMinutes: 10, longMinutes: 20, sessionsBeforeLong: 4 });
check("sprint preset", p.PRESETS.sprint, { focusMinutes: 15, shortMinutes: 3, longMinutes: 10, sessionsBeforeLong: 4 });
Object.keys(p.PRESETS).forEach(name => {
  checkTrue("preset " + name + " passes validation", p.validateSettings(p.PRESETS[name]).ok);
});

/* Durations */
check("focus seconds", p.durationSeconds("focus", S), 1500);
check("short seconds", p.durationSeconds("short", S), 300);
check("long seconds", p.durationSeconds("long", S), 900);
check("focus minutes", p.durationMinutes("focus", S), 25);
check("unknown mode falls back to focus length", p.durationSeconds("nope", S), 1500);
checkTrue("isMode focus", p.isMode("focus"));
check("isMode junk", p.isMode("junk"), false);

/* Settings validation */
checkTrue("defaults validate", p.validateSettings(S).ok);
checkTrue("string inputs validate", p.validateSettings({
  focusMinutes: "30", shortMinutes: "5", longMinutes: "15", sessionsBeforeLong: "4"
}).ok);
check("string input becomes number",
  p.validateSettings({ focusMinutes: "30", shortMinutes: "5", longMinutes: "15", sessionsBeforeLong: "4" }).settings.focusMinutes, 30);
check("focus 0 rejected", p.validateSettings({ ...S, focusMinutes: 0 }).ok, false);
check("focus 91 rejected", p.validateSettings({ ...S, focusMinutes: 91 }).ok, false);
checkTrue("focus 1 allowed", p.validateSettings({ ...S, focusMinutes: 1 }).ok);
checkTrue("focus 90 allowed", p.validateSettings({ ...S, focusMinutes: 90 }).ok);
check("short 0 rejected", p.validateSettings({ ...S, shortMinutes: 0 }).ok, false);
check("short 31 rejected", p.validateSettings({ ...S, shortMinutes: 31 }).ok, false);
checkTrue("short 30 allowed", p.validateSettings({ ...S, shortMinutes: 30 }).ok);
check("long 4 rejected", p.validateSettings({ ...S, longMinutes: 4 }).ok, false);
check("long 61 rejected", p.validateSettings({ ...S, longMinutes: 61 }).ok, false);
checkTrue("long 5 allowed", p.validateSettings({ ...S, longMinutes: 5 }).ok);
checkTrue("long 60 allowed", p.validateSettings({ ...S, longMinutes: 60 }).ok);
check("sessions 1 rejected", p.validateSettings({ ...S, sessionsBeforeLong: 1 }).ok, false);
check("sessions 9 rejected", p.validateSettings({ ...S, sessionsBeforeLong: 9 }).ok, false);
checkTrue("sessions 2 allowed", p.validateSettings({ ...S, sessionsBeforeLong: 2 }).ok);
checkTrue("sessions 8 allowed", p.validateSettings({ ...S, sessionsBeforeLong: 8 }).ok);
check("decimal focus rejected", p.validateSettings({ ...S, focusMinutes: 25.5 }).ok, false);
check("empty focus rejected", p.validateSettings({ ...S, focusMinutes: "" }).ok, false);
check("letters rejected", p.validateSettings({ ...S, focusMinutes: "abc" }).ok, false);
check("missing settings rejected", p.validateSettings(null).ok, false);
check("error names the field",
  p.validateSettings({ ...S, focusMinutes: 0 }).errors.focusMinutes,
  "Focus must be between 1 and 90.");
check("two bad fields give two errors",
  Object.keys(p.validateSettings({ ...S, focusMinutes: 0, longMinutes: 1 }).errors).length, 2);
check("auto-start kept", p.validateSettings({ ...S, autoStartNext: true }).settings.autoStartNext, true);
check("sound off kept", p.validateSettings({ ...S, soundOn: false }).settings.soundOn, false);
check("sound defaults on when absent",
  p.validateSettings({ focusMinutes: 25, shortMinutes: 5, longMinutes: 15, sessionsBeforeLong: 4 }).settings.soundOn, true);

/* Cycle rules: finish */
check("1st focus -> short", p.nextModeAfterFinish("focus", 1, S), "short");
check("2nd focus -> short", p.nextModeAfterFinish("focus", 2, S), "short");
check("3rd focus -> short", p.nextModeAfterFinish("focus", 3, S), "short");
check("4th focus -> long", p.nextModeAfterFinish("focus", 4, S), "long");
check("5th focus -> long (never past)", p.nextModeAfterFinish("focus", 5, S), "long");
check("short -> focus", p.nextModeAfterFinish("short", 2, S), "focus");
check("long -> focus", p.nextModeAfterFinish("long", 4, S), "focus");
check("2-session cycle: 2nd focus -> long",
  p.nextModeAfterFinish("focus", 2, { ...S, sessionsBeforeLong: 2 }), "long");
check("8-session cycle: 7th focus -> short",
  p.nextModeAfterFinish("focus", 7, { ...S, sessionsBeforeLong: 8 }), "short");

/* Cycle rules: skip (never counts, never earns the long break) */
check("skip focus -> short", p.nextModeAfterSkip("focus"), "short");
check("skip short -> focus", p.nextModeAfterSkip("short"), "focus");
check("skip long -> focus", p.nextModeAfterSkip("long"), "focus");
check("skip long resets cycle", p.cycleAfterSkip("long", 4), 0);
check("skip focus keeps cycle", p.cycleAfterSkip("focus", 2), 2);
check("skip short keeps cycle", p.cycleAfterSkip("short", 3), 3);

/* Full classic cycle simulation through applyCompletion */
let state = p.freshState("2026-12-27");
state.task = "Operating Systems notes";
const sequence = [];
for (let i = 0; i < 4; i++) {
  let r = p.applyCompletion(state, "focus", 25, "8:25 PM");
  state = r.state; sequence.push(r.nextMode);
  if (r.nextMode === "short") {
    r = p.applyCompletion(state, "short", 5, "8:30 PM");
    state = r.state; sequence.push(r.nextMode);
  }
}
check("classic cycle sequence", sequence,
  ["short", "focus", "short", "focus", "short", "focus", "long"]);
check("4 focus sessions counted", state.completedFocusToday, 4);
check("100 focus minutes", state.focusMinutesToday, 100);
check("1 cycle completed", state.cyclesCompletedToday, 1);
check("cycle position full during long break", state.focusInCurrentCycle, 4);
check("history has 7 entries", state.history.length, 7);
check("focus history keeps the task", state.history[0].task, "Operating Systems notes");
check("break history has no task", state.history[1].task, "");
let afterLong = p.applyCompletion(state, "long", 15, "9:00 PM");
check("long break -> focus", afterLong.nextMode, "focus");
check("long break resets cycle position", afterLong.state.focusInCurrentCycle, 0);
check("long break does not add focus minutes", afterLong.state.focusMinutesToday, 100);
check("original state not mutated", state.focusInCurrentCycle, 4);

/* Clock formatting + display rounding */
check("25:00", p.formatClock(1500), "25:00");
check("05:00", p.formatClock(300), "05:00");
check("00:09", p.formatClock(9), "00:09");
check("00:00", p.formatClock(0), "00:00");
check("negative clamps", p.formatClock(-30), "00:00");
check("90 minutes stays 90:00", p.formatClock(5400), "90:00");
check("fractional seconds floor", p.formatClock(61.9), "01:01");
check("full time shows full", p.displaySeconds(1500 * 1000), 1500);
check("1ms in still shows 25:00", p.displaySeconds(1500 * 1000 - 1), 1500);
check("last partial second shows 1", p.displaySeconds(400), 1);
check("zero shows 0", p.displaySeconds(0), 0);
check("negative shows 0", p.displaySeconds(-500), 0);

/* Progress + timestamp maths */
check("0% at start", p.progressPercent(1500, 1500 * 1000), 0);
check("50% halfway", p.progressPercent(1500, 750 * 1000), 50);
check("99% near end", p.progressPercent(1500, 15 * 1000), 99);
check("100% at end", p.progressPercent(1500, 0), 100);
check("over-run clamps to 100", p.progressPercent(1500, -1000), 100);
check("remaining from end", p.remainingFromEnd(100000, 40000), 60000);
check("remaining never negative", p.remainingFromEnd(100000, 140000), 0);

/* Focus total formatting */
check("0 min", p.formatFocusTotal(0), "0 min");
check("25 min", p.formatFocusTotal(25), "25 min");
check("59 min", p.formatFocusTotal(59), "59 min");
check("1 h", p.formatFocusTotal(60), "1 h");
check("1 h 5 min", p.formatFocusTotal(65), "1 h 5 min");
check("2 h 30 min", p.formatFocusTotal(150), "2 h 30 min");
check("negative clamps", p.formatFocusTotal(-10), "0 min");

/* Date key */
check("date key pads", p.dateKey(new Date(2026, 0, 5)), "2026-01-05");
check("date key normal", p.dateKey(new Date(2026, 11, 27)), "2026-12-27");

/* Saved-state clean-up */
const today = "2026-12-27";
check("null state -> fresh", p.sanitiseState(null, today).completedFocusToday, 0);
check("junk state -> defaults", p.sanitiseState("hello", today).settings.focusMinutes, 25);
const saved = {
  settings: { focusMinutes: 50, shortMinutes: 10, longMinutes: 20, sessionsBeforeLong: 4, autoStartNext: true, soundOn: false },
  date: today, completedFocusToday: 3, focusMinutesToday: 75,
  cyclesCompletedToday: 0, focusInCurrentCycle: 3, task: "  ADBMS revision  ",
  history: [{ mode: "focus", minutes: 25, task: "ADBMS revision", finishedAt: "7:25 PM" }]
};
const restored = p.sanitiseState(saved, today);
check("settings restored", restored.settings.focusMinutes, 50);
check("auto-start restored", restored.settings.autoStartNext, true);
check("sessions restored", restored.completedFocusToday, 3);
check("task trimmed", restored.task, "ADBMS revision");
check("history restored", restored.history.length, 1);

const nextDay = p.sanitiseState(saved, "2026-12-28");
check("new day keeps settings", nextDay.settings.focusMinutes, 50);
check("new day keeps task", nextDay.task, "ADBMS revision");
check("new day resets sessions", nextDay.completedFocusToday, 0);
check("new day resets focus minutes", nextDay.focusMinutesToday, 0);
check("new day resets cycle", nextDay.focusInCurrentCycle, 0);
check("new day clears history", nextDay.history.length, 0);

const damaged = p.sanitiseState({
  settings: { focusMinutes: 9999, shortMinutes: 5, longMinutes: 15, sessionsBeforeLong: 4 },
  date: today, completedFocusToday: -4, focusMinutesToday: "lots",
  cyclesCompletedToday: 2.9, focusInCurrentCycle: 99, task: 42,
  history: [
    { mode: "focus", minutes: 25, task: "ok", finishedAt: "8:00 PM" },
    { mode: "party", minutes: 25 },
    { mode: "short", minutes: -5 },
    { mode: "long", minutes: 500 },
    null,
    { mode: "short", minutes: 5 }
  ]
}, today);
check("bad settings fall back to defaults", damaged.settings.focusMinutes, 25);
check("negative sessions clamp to 0", damaged.completedFocusToday, 0);
check("non-number minutes clamp to 0", damaged.focusMinutesToday, 0);
check("fractional cycles floor", damaged.cyclesCompletedToday, 2);
check("cycle position capped at sessions", damaged.focusInCurrentCycle, 4);
check("non-string task cleared", damaged.task, "");
check("only valid history kept", damaged.history.length, 2);
check("history order kept", damaged.history.map(h => h.mode), ["focus", "short"]);

/* History cap */
let capped = p.freshState(today);
for (let i = 0; i < 60; i++) capped = p.applyCompletion(capped, "short", 5, "").state;
check("history capped at 50", capped.history.length, p.MAX_HISTORY);

/* Task cleaning */
check("task trimmed", p.cleanTask("  hello  "), "hello");
check("task capped at 80 chars", p.cleanTask("x".repeat(200)).length, 80);
check("non-string task", p.cleanTask(null), "");

console.log(passed + "/" + (passed + failed) + " checks pass");
if (failed > 0) process.exit(1);

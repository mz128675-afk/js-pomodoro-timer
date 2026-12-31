"use strict";
/*
 * Pomodoro Timer — plain HTML/CSS/JavaScript, no libraries, no API.
 *
 * The pure logic (settings validation, cycle rules, formatting, saved-state
 * clean-up) is kept separate from the browser code at the bottom, so it can
 * be tested in Node:  node test_pomodoro.js
 *
 * Cycle rule: focus -> short break, repeated; after the set number of focus
 * sessions (default 4) the break is a long one, then a fresh cycle starts.
 * Skipping a focus session never counts it as completed.
 */

/* ------------------------------------------------------------------ */
/* Pure logic                                                          */
/* ------------------------------------------------------------------ */

var MODES = ["focus", "short", "long"];

var MODE_LABELS = {
  focus: "Focus session",
  short: "Short break",
  long: "Long break"
};

var DEFAULT_SETTINGS = {
  focusMinutes: 25,
  shortMinutes: 5,
  longMinutes: 15,
  sessionsBeforeLong: 4,
  autoStartNext: false,
  soundOn: true
};

var LIMITS = {
  focusMinutes: { min: 1, max: 90, label: "Focus" },
  shortMinutes: { min: 1, max: 30, label: "Short break" },
  longMinutes: { min: 5, max: 60, label: "Long break" },
  sessionsBeforeLong: { min: 2, max: 8, label: "Sessions before long break" }
};

var PRESETS = {
  classic: { focusMinutes: 25, shortMinutes: 5, longMinutes: 15, sessionsBeforeLong: 4 },
  deep: { focusMinutes: 50, shortMinutes: 10, longMinutes: 20, sessionsBeforeLong: 4 },
  sprint: { focusMinutes: 15, shortMinutes: 3, longMinutes: 10, sessionsBeforeLong: 4 }
};

var MAX_HISTORY = 50;
var MAX_TASK_LENGTH = 80;

function isMode(value) {
  return MODES.indexOf(value) !== -1;
}

/* Validate raw settings (numbers or numeric strings from form inputs).
   Returns { ok, errors: {field: message}, settings } — settings is only
   trustworthy when ok is true. */
function validateSettings(input) {
  input = input || {};
  var errors = {};
  var settings = {
    autoStartNext: !!input.autoStartNext,
    soundOn: input.soundOn === undefined ? true : !!input.soundOn
  };
  Object.keys(LIMITS).forEach(function (field) {
    var limit = LIMITS[field];
    var raw = input[field];
    var value = typeof raw === "string" ? Number(raw.trim()) : Number(raw);
    if (raw === "" || raw === null || raw === undefined || !isFinite(value)) {
      errors[field] = limit.label + " must be a number.";
    } else if (!Number.isInteger(value)) {
      errors[field] = limit.label + " must be a whole number.";
    } else if (value < limit.min || value > limit.max) {
      errors[field] = limit.label + " must be between " + limit.min + " and " + limit.max + ".";
    } else {
      settings[field] = value;
    }
  });
  return { ok: Object.keys(errors).length === 0, errors: errors, settings: settings };
}

function durationSeconds(mode, settings) {
  if (mode === "short") return settings.shortMinutes * 60;
  if (mode === "long") return settings.longMinutes * 60;
  return settings.focusMinutes * 60;
}

function durationMinutes(mode, settings) {
  return durationSeconds(mode, settings) / 60;
}

/* Which mode comes after `mode` finishes naturally?
   focusDoneInCycle = focus sessions completed in this cycle AFTER counting
   the one that just finished (so 4 with the default settings earns the
   long break). Any break is followed by a focus session. */
function nextModeAfterFinish(mode, focusDoneInCycle, settings) {
  if (mode !== "focus") return "focus";
  return focusDoneInCycle >= settings.sessionsBeforeLong ? "long" : "short";
}

/* Skipping is not finishing: a skipped focus session earns only a short
   break and is never counted; skipping a break goes back to focus. */
function nextModeAfterSkip(mode) {
  return mode === "focus" ? "short" : "focus";
}

/* Seconds -> "MM:SS" (minutes may pass 59 for a 90-minute focus). */
function formatClock(totalSeconds) {
  var s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  var m = Math.floor(s / 60);
  var r = s % 60;
  return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
}

/* Milliseconds left -> whole seconds to display, rounding UP so the clock
   shows 25:00 until a full second has really passed, and 00:01 for the
   last partial second. */
function displaySeconds(remainingMs) {
  if (!(remainingMs > 0)) return 0;
  return Math.ceil(remainingMs / 1000);
}

function progressPercent(totalSeconds, remainingMs) {
  if (!(totalSeconds > 0)) return 100;
  var done = 1 - Math.max(0, remainingMs) / (totalSeconds * 1000);
  var pct = Math.floor(done * 100);
  if (pct < 0) return 0;
  if (pct > 100) return 100;
  return pct;
}

/* Remaining time is always derived from the end timestamp, never counted
   down tick by tick, so a busy tab or a sleeping laptop cannot drift it. */
function remainingFromEnd(endAtMs, nowMs) {
  return Math.max(0, endAtMs - nowMs);
}

/* Total focus minutes -> "0 min", "25 min", "1 h", "1 h 5 min". */
function formatFocusTotal(minutes) {
  var m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m < 60) return m + " min";
  var h = Math.floor(m / 60);
  var r = m % 60;
  return r === 0 ? h + " h" : h + " h " + r + " min";
}

/* Local calendar day as "YYYY-MM-DD" — today's totals reset on a new day. */
function dateKey(date) {
  var d = date instanceof Date ? date : new Date(date);
  var month = d.getMonth() + 1;
  var day = d.getDate();
  return d.getFullYear() + "-" + (month < 10 ? "0" : "") + month + "-" + (day < 10 ? "0" : "") + day;
}

function cleanTask(value) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, MAX_TASK_LENGTH);
}

function cleanCount(value, max) {
  var n = Math.floor(Number(value));
  if (!isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}

function sanitiseHistory(raw) {
  if (!Array.isArray(raw)) return [];
  var clean = [];
  raw.forEach(function (entry) {
    if (!entry || !isMode(entry.mode)) return;
    var minutes = Number(entry.minutes);
    if (!isFinite(minutes) || minutes <= 0 || minutes > 90) return;
    clean.push({
      mode: entry.mode,
      minutes: minutes,
      task: cleanTask(entry.task),
      finishedAt: typeof entry.finishedAt === "string" ? entry.finishedAt.slice(0, 20) : ""
    });
  });
  return clean.slice(-MAX_HISTORY);
}

function freshState(todayKey) {
  return {
    settings: {
      focusMinutes: DEFAULT_SETTINGS.focusMinutes,
      shortMinutes: DEFAULT_SETTINGS.shortMinutes,
      longMinutes: DEFAULT_SETTINGS.longMinutes,
      sessionsBeforeLong: DEFAULT_SETTINGS.sessionsBeforeLong,
      autoStartNext: DEFAULT_SETTINGS.autoStartNext,
      soundOn: DEFAULT_SETTINGS.soundOn
    },
    date: todayKey,
    completedFocusToday: 0,
    focusMinutesToday: 0,
    cyclesCompletedToday: 0,
    focusInCurrentCycle: 0,
    task: "",
    history: []
  };
}

/* Clean up whatever was in localStorage. Settings and the task survive a
   new day; today's totals, cycle position and history do not. Anything
   damaged or hand-edited falls back to safe defaults instead of breaking. */
function sanitiseState(raw, todayKey) {
  var state = freshState(todayKey);
  if (!raw || typeof raw !== "object") return state;

  var checked = validateSettings(raw.settings || {});
  if (checked.ok) state.settings = checked.settings;
  state.task = cleanTask(raw.task);

  if (raw.date !== todayKey) return state; // a new day: totals start again

  state.completedFocusToday = cleanCount(raw.completedFocusToday, 500);
  state.focusMinutesToday = cleanCount(raw.focusMinutesToday, 500 * 90);
  state.cyclesCompletedToday = cleanCount(raw.cyclesCompletedToday, 500);
  state.focusInCurrentCycle = Math.min(
    cleanCount(raw.focusInCurrentCycle, 100),
    state.settings.sessionsBeforeLong
  );
  state.history = sanitiseHistory(raw.history);
  return state;
}

/* Record a naturally finished session. Returns a NEW state plus the next
   mode, so the rule can be tested without touching the DOM:
   { state, nextMode }
   - focus: counts toward today + the cycle; the 4th (per settings) is
     followed by the long break and completes a cycle.
   - long break finishing resets the cycle position to 0. */
function applyCompletion(state, mode, minutes, finishedAtLabel) {
  var next = {
    settings: state.settings,
    date: state.date,
    completedFocusToday: state.completedFocusToday,
    focusMinutesToday: state.focusMinutesToday,
    cyclesCompletedToday: state.cyclesCompletedToday,
    focusInCurrentCycle: state.focusInCurrentCycle,
    task: state.task,
    history: state.history.slice()
  };
  next.history.push({
    mode: mode,
    minutes: minutes,
    task: mode === "focus" ? state.task : "",
    finishedAt: finishedAtLabel || ""
  });
  next.history = next.history.slice(-MAX_HISTORY);

  if (mode === "focus") {
    next.completedFocusToday += 1;
    next.focusMinutesToday += minutes;
    next.focusInCurrentCycle += 1;
    if (next.focusInCurrentCycle >= state.settings.sessionsBeforeLong) {
      next.cyclesCompletedToday += 1;
    }
  } else if (mode === "long") {
    next.focusInCurrentCycle = 0;
  }

  return {
    state: next,
    nextMode: nextModeAfterFinish(mode, next.focusInCurrentCycle, state.settings)
  };
}

/* Skipping the long break also starts a fresh cycle; skipping anything
   else leaves the cycle position exactly where it was. */
function cycleAfterSkip(mode, focusInCurrentCycle) {
  return mode === "long" ? 0 : focusInCurrentCycle;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    MODES: MODES,
    MODE_LABELS: MODE_LABELS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    LIMITS: LIMITS,
    PRESETS: PRESETS,
    MAX_HISTORY: MAX_HISTORY,
    isMode: isMode,
    validateSettings: validateSettings,
    durationSeconds: durationSeconds,
    durationMinutes: durationMinutes,
    nextModeAfterFinish: nextModeAfterFinish,
    nextModeAfterSkip: nextModeAfterSkip,
    formatClock: formatClock,
    displaySeconds: displaySeconds,
    progressPercent: progressPercent,
    remainingFromEnd: remainingFromEnd,
    formatFocusTotal: formatFocusTotal,
    dateKey: dateKey,
    cleanTask: cleanTask,
    sanitiseHistory: sanitiseHistory,
    freshState: freshState,
    sanitiseState: sanitiseState,
    applyCompletion: applyCompletion,
    cycleAfterSkip: cycleAfterSkip
  };
}

/* ------------------------------------------------------------------ */
/* Browser code (skipped when this file is required from Node tests)   */
/* ------------------------------------------------------------------ */

if (typeof document !== "undefined") {
  (function () {
    var STORAGE_KEY = "pomodoro-timer-v1";
    var RING_CIRCUMFERENCE = 2 * Math.PI * 118;

    var cardEl = document.getElementById("timer-card");
    var clockEl = document.getElementById("clock");
    var modeLabelEl = document.getElementById("mode-label");
    var percentEl = document.getElementById("percent");
    var pillEl = document.getElementById("status-pill");
    var ringEl = document.getElementById("ring-progress");
    var cycleTextEl = document.getElementById("cycle-text");
    var cycleDotsEl = document.getElementById("cycle-dots");
    var taskInput = document.getElementById("task-input");
    var startPauseBtn = document.getElementById("start-pause-btn");
    var resetBtn = document.getElementById("reset-btn");
    var skipBtn = document.getElementById("skip-btn");
    var statusEl = document.getElementById("status");
    var statSessions = document.getElementById("stat-sessions");
    var statFocusTime = document.getElementById("stat-focus-time");
    var statCycles = document.getElementById("stat-cycles");
    var statNext = document.getElementById("stat-next");
    var historyList = document.getElementById("history-list");
    var historyEmpty = document.getElementById("history-empty");
    var clearHistoryBtn = document.getElementById("clear-history-btn");
    var settingsError = document.getElementById("settings-error");
    var fields = {
      focusMinutes: document.getElementById("set-focus"),
      shortMinutes: document.getElementById("set-short"),
      longMinutes: document.getElementById("set-long"),
      sessionsBeforeLong: document.getElementById("set-sessions")
    };
    var autoCheckbox = document.getElementById("set-auto");
    var soundCheckbox = document.getElementById("set-sound");
    var tabs = {
      focus: document.getElementById("tab-focus"),
      short: document.getElementById("tab-short"),
      long: document.getElementById("tab-long")
    };

    function loadState() {
      var raw = null;
      try {
        var text = window.localStorage.getItem(STORAGE_KEY);
        if (text) raw = JSON.parse(text);
      } catch (err) {
        raw = null; // corrupt JSON or storage unavailable: start fresh
      }
      return sanitiseState(raw, dateKey(new Date()));
    }

    var state = loadState();
    var mode = "focus";
    var status = "ready"; // ready | running | paused
    var totalSeconds = durationSeconds(mode, state.settings);
    var remainingMs = totalSeconds * 1000;
    var endAt = 0;
    var ticker = null;
    var clearArmed = false;

    function save() {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err) {
        /* storage full/blocked: the timer still works for this visit */
      }
    }

    /* If midnight passes while the page is open, today's totals roll over
       (settings and task are kept) the next time anything is saved. */
    function rollOverDayIfNeeded() {
      var today = dateKey(new Date());
      if (state.date !== today) {
        state = sanitiseState(state, today);
        save();
      }
    }

    function beep() {
      if (!state.settings.soundOn) return;
      try {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        var ctx = beep.ctx || (beep.ctx = new AudioCtx());
        if (ctx.state === "suspended") ctx.resume();
        [0, 0.28, 0.56].forEach(function (offset) {
          var osc = ctx.createOscillator();
          var gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.value = 880;
          gain.gain.setValueAtTime(0.0001, ctx.currentTime + offset);
          gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + offset + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + offset + 0.24);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime + offset);
          osc.stop(ctx.currentTime + offset + 0.26);
        });
      } catch (err) {
        /* sound is a bonus; never let it break the timer */
      }
    }

    function timeLabel(date) {
      var h = date.getHours();
      var m = date.getMinutes();
      var suffix = h >= 12 ? "PM" : "AM";
      var hour12 = h % 12 === 0 ? 12 : h % 12;
      return hour12 + ":" + (m < 10 ? "0" : "") + m + " " + suffix;
    }

    function nextUpLabel() {
      var next = nextModeAfterFinish(
        mode,
        mode === "focus" ? state.focusInCurrentCycle + 1 : state.focusInCurrentCycle,
        state.settings
      );
      return MODE_LABELS[next];
    }

    function render() {
      var seconds = displaySeconds(remainingMs);
      clockEl.textContent = formatClock(seconds);
      modeLabelEl.textContent = MODE_LABELS[mode];
      percentEl.textContent = progressPercent(totalSeconds, remainingMs) + "% done";
      document.title = formatClock(seconds) + " · " + MODE_LABELS[mode] + " — Pomodoro Timer";

      var fraction = totalSeconds > 0 ? Math.max(0, remainingMs) / (totalSeconds * 1000) : 0;
      ringEl.style.strokeDasharray = RING_CIRCUMFERENCE.toFixed(2);
      ringEl.style.strokeDashoffset = (RING_CIRCUMFERENCE * (1 - fraction)).toFixed(2);

      cardEl.className = "card timer-card" + (mode === "focus" ? "" : " mode-" + mode);
      MODES.forEach(function (m) {
        tabs[m].classList.toggle("active", m === mode);
        tabs[m].textContent =
          (m === "focus" ? "Focus" : m === "short" ? "Short break" : "Long break") +
          " · " + durationMinutes(m, state.settings) + "m";
      });

      pillEl.textContent = status === "running" ? "Running" : status === "paused" ? "Paused" : "Ready";
      pillEl.className = "status-pill" + (status === "ready" ? "" : " " + status);

      startPauseBtn.textContent =
        status === "running" ? "Pause" :
        status === "paused" ? "Resume" :
        mode === "focus" ? "Start focus" : "Start break";
      skipBtn.textContent = mode === "focus" ? "Skip to break" : "Skip to focus";

      var perCycle = state.settings.sessionsBeforeLong;
      var inCycle = Math.min(state.focusInCurrentCycle, perCycle);
      cycleTextEl.textContent =
        mode === "long"
          ? "Cycle complete — enjoy the long break"
          : "Session " + Math.min(inCycle + 1, perCycle) + " of " + perCycle + " in this cycle";
      cycleDotsEl.innerHTML = "";
      for (var i = 0; i < perCycle; i++) {
        var dot = document.createElement("span");
        dot.className = "dot" + (i < inCycle ? " done" : i === inCycle && mode === "focus" ? " current" : "");
        cycleDotsEl.appendChild(dot);
      }

      statSessions.textContent = state.completedFocusToday;
      statFocusTime.textContent = formatFocusTotal(state.focusMinutesToday);
      statCycles.textContent = state.cyclesCompletedToday;
      statNext.textContent = nextUpLabel();

      renderHistory();
    }

    function renderHistory() {
      historyList.innerHTML = "";
      historyEmpty.style.display = state.history.length === 0 ? "" : "none";
      clearHistoryBtn.disabled = state.history.length === 0 && state.completedFocusToday === 0;
      if (!clearArmed) clearHistoryBtn.textContent = "Clear today's history";
      clearHistoryBtn.classList.toggle("confirm", clearArmed);

      // Newest first on screen; stored oldest first.
      state.history.slice().reverse().forEach(function (entry) {
        var li = document.createElement("li");
        var tag = document.createElement("span");
        tag.className = "tag tag-" + entry.mode;
        tag.textContent = MODE_LABELS[entry.mode];
        var what = document.createElement("span");
        what.className = "what";
        what.textContent = entry.minutes + " min" + (entry.task ? " — " + entry.task : "");
        var when = document.createElement("span");
        when.className = "when";
        when.textContent = entry.finishedAt ? "finished " + entry.finishedAt : "";
        li.appendChild(tag);
        li.appendChild(what);
        li.appendChild(when);
        historyList.appendChild(li);
      });
    }

    function setMode(nextMode, message) {
      mode = nextMode;
      status = "ready";
      totalSeconds = durationSeconds(mode, state.settings);
      remainingMs = totalSeconds * 1000;
      stopTicker();
      if (message) statusEl.textContent = message;
      render();
    }

    function stopTicker() {
      if (ticker !== null) {
        window.clearInterval(ticker);
        ticker = null;
      }
    }

    function tick() {
      remainingMs = remainingFromEnd(endAt, Date.now());
      if (remainingMs <= 0) {
        finishSession();
        return;
      }
      render();
    }

    function start() {
      if (status === "running") return;
      rollOverDayIfNeeded();
      endAt = Date.now() + remainingMs;
      status = "running";
      stopTicker();
      ticker = window.setInterval(tick, 200);
      statusEl.textContent =
        mode === "focus"
          ? "Focusing" + (state.task ? " on: " + state.task : "") + ". One thing at a time."
          : "Break time — step away from the screen.";
      render();
    }

    function pause() {
      if (status !== "running") return;
      remainingMs = remainingFromEnd(endAt, Date.now());
      status = "paused";
      stopTicker();
      statusEl.textContent = "Paused with " + formatClock(displaySeconds(remainingMs)) + " left. Press Resume when you are back.";
      render();
    }

    function finishSession() {
      stopTicker();
      rollOverDayIfNeeded();
      var finishedMode = mode;
      var minutes = durationMinutes(finishedMode, state.settings);
      var result = applyCompletion(state, finishedMode, minutes, timeLabel(new Date()));
      state = result.state;
      save();
      beep();

      var message;
      if (finishedMode === "focus" && result.nextMode === "long") {
        message = "Focus session complete — that finishes the cycle. Time for the long break.";
      } else if (finishedMode === "focus") {
        message = "Focus session complete. Take your short break.";
      } else if (finishedMode === "long") {
        message = "Long break over — a fresh cycle starts now.";
      } else {
        message = "Break over — back to focus.";
      }
      setMode(result.nextMode, message);
      if (state.settings.autoStartNext) start();
    }

    function skip() {
      rollOverDayIfNeeded();
      var skipped = mode;
      state.focusInCurrentCycle = cycleAfterSkip(skipped, state.focusInCurrentCycle);
      save();
      var next = nextModeAfterSkip(skipped);
      setMode(
        next,
        skipped === "focus"
          ? "Focus session skipped — it is not counted as completed."
          : "Break skipped — back to focus."
      );
    }

    function reset() {
      setMode(mode, MODE_LABELS[mode] + " reset to " + formatClock(totalSeconds) + ".");
    }

    /* ---- controls ---- */
    startPauseBtn.addEventListener("click", function () {
      if (status === "running") pause();
      else start();
    });
    resetBtn.addEventListener("click", reset);
    skipBtn.addEventListener("click", skip);
    MODES.forEach(function (m) {
      tabs[m].addEventListener("click", function () {
        if (m === mode && status === "ready") return;
        setMode(m, MODE_LABELS[m] + " selected — " + durationMinutes(m, state.settings) + " minutes. Press Start when ready.");
      });
    });

    taskInput.value = state.task;
    taskInput.addEventListener("input", function () {
      state.task = cleanTask(taskInput.value);
      save();
    });

    /* ---- settings ---- */
    function fillSettingsForm() {
      fields.focusMinutes.value = state.settings.focusMinutes;
      fields.shortMinutes.value = state.settings.shortMinutes;
      fields.longMinutes.value = state.settings.longMinutes;
      fields.sessionsBeforeLong.value = state.settings.sessionsBeforeLong;
      autoCheckbox.checked = state.settings.autoStartNext;
      soundCheckbox.checked = state.settings.soundOn;
    }

    function applySettings(raw) {
      var checked = validateSettings(raw);
      Object.keys(fields).forEach(function (field) {
        fields[field].classList.toggle("invalid", !!checked.errors[field]);
      });
      if (!checked.ok) {
        settingsError.textContent = Object.keys(checked.errors)
          .map(function (field) { return checked.errors[field]; })
          .join(" ");
        return false;
      }
      settingsError.textContent = "";
      state.settings = checked.settings;
      if (state.focusInCurrentCycle > state.settings.sessionsBeforeLong) {
        state.focusInCurrentCycle = state.settings.sessionsBeforeLong;
      }
      save();
      fillSettingsForm();
      setMode(mode, "Settings applied — " + MODE_LABELS[mode].toLowerCase() + " is now " +
        durationMinutes(mode, state.settings) + " minutes.");
      return true;
    }

    document.getElementById("settings-form").addEventListener("submit", function (event) {
      event.preventDefault();
      applySettings({
        focusMinutes: fields.focusMinutes.value,
        shortMinutes: fields.shortMinutes.value,
        longMinutes: fields.longMinutes.value,
        sessionsBeforeLong: fields.sessionsBeforeLong.value,
        autoStartNext: autoCheckbox.checked,
        soundOn: soundCheckbox.checked
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll(".preset"), function (btn) {
      btn.addEventListener("click", function () {
        var preset = PRESETS[btn.getAttribute("data-preset")];
        if (!preset) return;
        applySettings({
          focusMinutes: preset.focusMinutes,
          shortMinutes: preset.shortMinutes,
          longMinutes: preset.longMinutes,
          sessionsBeforeLong: preset.sessionsBeforeLong,
          autoStartNext: autoCheckbox.checked,
          soundOn: soundCheckbox.checked
        });
      });
    });

    document.getElementById("test-sound-btn").addEventListener("click", function () {
      var wasOn = state.settings.soundOn;
      state.settings.soundOn = true;
      beep();
      state.settings.soundOn = wasOn;
      statusEl.textContent = "That is the sound you will hear when a session ends" +
        (soundCheckbox.checked ? "." : " — but sound is currently switched off in settings.");
    });

    /* ---- clear today (two-step confirm, no pop-up) ---- */
    clearHistoryBtn.addEventListener("click", function () {
      if (!clearArmed) {
        clearArmed = true;
        clearHistoryBtn.textContent = "Tap again to clear today";
        renderHistory();
        window.setTimeout(function () {
          clearArmed = false;
          renderHistory();
        }, 4000);
        return;
      }
      clearArmed = false;
      state.completedFocusToday = 0;
      state.focusMinutesToday = 0;
      state.cyclesCompletedToday = 0;
      state.focusInCurrentCycle = 0;
      state.history = [];
      save();
      statusEl.textContent = "Today's history and totals cleared. Settings and your task were kept.";
      render();
    });

    /* ---- keyboard: Space / R / S, ignored while typing ---- */
    document.addEventListener("keydown", function (event) {
      var tag = (event.target && event.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.key === " " && tag !== "BUTTON") {
        event.preventDefault();
        if (status === "running") pause();
        else start();
      } else if (event.key === "r" || event.key === "R") {
        reset();
      } else if (event.key === "s" || event.key === "S") {
        skip();
      }
    });

    /* Coming back to a hidden tab: recompute from the clock immediately
       (and finish on the spot if the session ended while away). */
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && status === "running") tick();
    });

    fillSettingsForm();
    render();
  })();
}

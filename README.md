# Pomodoro Timer

A Pomodoro focus timer built with plain **HTML, CSS and JavaScript** — no libraries and no API. Focus for 25 minutes, rest for 5, and take a 15-minute long break after 4 focus sessions.

**Live demo:** https://mz128675-afk.github.io/js-pomodoro-timer/ *(works once this repo is uploaded and GitHub Pages is enabled)*

## Features

- **Classic 25/5/15 cycle** — 25-minute focus sessions, 5-minute short breaks, and a 15-minute long break after every 4 focus sessions, then a fresh cycle starts. Session dots show where you are in the cycle, and each mode has its own colour (orange focus, teal short break, navy long break).
- **Progress ring + live clock** — a big MM:SS countdown inside an SVG ring that empties as time passes, with a Ready/Running/Paused status pill, percent done, and the browser tab title showing the remaining time.
- **No timer drift** — remaining time is always worked out from the real clock (an end timestamp), never counted down tick by tick, so pausing, switching tabs or a sleeping laptop cannot make the timer wrong. Coming back to the tab finishes the session on the spot if it ended while you were away.
- **Task label** — write what you are focusing on; it is saved and recorded next to each completed focus session in today's history.
- **Custom settings + presets** — focus 1–90 min, short break 1–30, long break 5–60, sessions before the long break 2–8, with Classic (25/5/15), Deep work (50/10/20) and Short sprints (15/3/10) presets. Invalid values are rejected with a clear message and nothing is saved. Optional auto-start of the next session and an end-of-session sound (generated with the Web Audio API — no audio file), with a Test sound button.
- **Today's totals + history** — focus sessions today, total focus time, full cycles completed, what is up next, and a newest-first history of everything finished today with times. Clearing today asks for a second tap to confirm.
- **Honest skipping** — Skip moves to the next session, but a skipped focus session is never counted as completed and never earns the long break.
- **Saved in your browser** — settings, task, today's totals, cycle position and history are kept in `localStorage` and restored on refresh; totals reset on a new day, and damaged or hand-edited saved data is cleaned up safely instead of breaking the timer.
- **Keyboard + responsive** — Space starts/pauses, R resets, S skips (ignored while typing); the layout shrinks gracefully on phones and respects reduced-motion settings.

## How to use

1. Write what you are focusing on, then press **Start focus**.
2. Work until the timer ends, then take the break it offers.
3. After 4 focus sessions you get the long break — the dots fill up as you go.
4. Change the lengths in **Settings** (or tap a preset) if 25/5 does not suit you.

## How to run locally

No build step and no dependencies — just open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Tests

The pure timer logic (settings validation, cycle rules, clock/progress maths, saved-state clean-up) is separated from the browser code and covered by a Node test file:

```bash
node test_pomodoro.js
# 126/126 checks pass
```

## Tech used

- HTML5 (semantic markup, ARIA live status)
- CSS3 (custom properties per mode, SVG progress ring, flexbox/grid, media queries)
- JavaScript (timestamp-based countdown, Web Audio beeps, keyboard events, `localStorage`)

## Author

**Mirza Zubair** — BSCS student at GIMS, Gujrat. Part of a daily GitHub portfolio series built with the languages I know: HTML, CSS, JavaScript, Bootstrap, React, Python, PHP, MySQL and SQL.

// Codeforces Tracker
// Fetches a profile from the public Codeforces API (user.info, user.rating, user.status),
// works out the numbers in the browser, and draws every section by hand in SVG and CSS.

/** The profile shown when the page opens without ?handle=… */
const DEFAULT_HANDLE = 'Gurjeet_Singh1002'

const API = 'https://codeforces.com/api/'
const $ = (id) => document.getElementById(id)
const full = new Intl.NumberFormat('en')
const DAY = 86400000

/* ---------- Ranks and their colours (brightened for a dark page) ---------- */
const RANKS = [
  { min: -Infinity, max: 1199, name: 'newbie', color: '#a3a3a3' },
  { min: 1200, max: 1399, name: 'pupil', color: '#4cc46a' },
  { min: 1400, max: 1599, name: 'specialist', color: '#2fd3c5' },
  { min: 1600, max: 1899, name: 'expert', color: '#7b93ff' },
  { min: 1900, max: 2099, name: 'candidate master', color: '#d07bff' },
  { min: 2100, max: 2299, name: 'master', color: '#ffb347' },
  { min: 2300, max: 2399, name: 'international master', color: '#ff9a2e' },
  { min: 2400, max: 2599, name: 'grandmaster', color: '#ff5a5a' },
  { min: 2600, max: 2999, name: 'international grandmaster', color: '#ff3b3b' },
  { min: 3000, max: Infinity, name: 'legendary grandmaster', color: '#ff2020' },
]
const rankOf = (rating) => RANKS.find((r) => rating >= r.min && rating <= r.max) ?? RANKS[0]

/** Common topics: the ones with nothing solved yet show up as "Next to learn" */
const CORE_TAGS = [
  'implementation', 'math', 'greedy', 'brute force', 'constructive algorithms', 'sortings', 'strings',
  'number theory', 'binary search', 'two pointers', 'dp', 'data structures', 'graphs', 'dfs and similar',
  'trees', 'bitmasks', 'combinatorics', 'dsu', 'shortest paths', 'games', 'geometry', 'hashing',
]

const VERDICTS = {
  OK: ['Accepted', '#ff5b1f'],
  WRONG_ANSWER: ['Wrong answer', '#f2f2f0'],
  TIME_LIMIT_EXCEEDED: ['Time limit', '#9b9b98'],
  RUNTIME_ERROR: ['Runtime error', '#ffc3a8'],
  COMPILATION_ERROR: ['Compile error', '#5c5c5a'],
  MEMORY_LIMIT_EXCEEDED: ['Memory limit', '#d4d4d1'],
  SKIPPED: ['Skipped', '#7a7a78'],
  CHALLENGED: ['Hacked', '#b0503a'],
}

/* ---------- Fetching ---------- */
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// Codeforces allows about one call every 2 seconds, so calls go one at a time and retry if refused.
async function api(method, params, tries = 3) {
  const url = `${API}${method}?${new URLSearchParams(params)}`
  const res = await fetch(url)
  const body = await res.json().catch(() => ({ status: 'FAILED', comment: `HTTP ${res.status}` }))
  if (body.status === 'OK') return body.result
  if (/limit exceeded/i.test(body.comment ?? '') && tries > 1) {
    await wait(1200)
    return api(method, params, tries - 1)
  }
  throw new Error(body.comment || 'Codeforces did not answer')
}

async function load(handle) {
  const status = $('status')
  status.className = 'status mono'
  status.innerHTML = `<span class="spin">◌</span> fetching @${escapeHtml(handle)} from codeforces.com…`
  $('handle-input').value = handle
  try {
    const [user] = await api('user.info', { handles: handle })
    await wait(350)
    const contests = await api('user.rating', { handle })
    await wait(350)
    const subs = await api('user.status', { handle })
    status.textContent = `✓ ${full.format(subs.length)} submission${subs.length === 1 ? '' : 's'} and ${contests.length} contest${contests.length === 1 ? '' : 's'} loaded`
    render(user, contests, subs)
    const url = new URL(location.href)
    url.searchParams.set('handle', user.handle)
    history.replaceState(null, '', url)
  } catch (err) {
    status.className = 'status mono error'
    status.textContent = /not found/i.test(err.message)
      ? `✗ No Codeforces user called “${handle}”. Check the spelling.`
      : `✗ ${err.message}. Try again in a few seconds.`
  }
}

$('handle-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const h = $('handle-input').value.trim()
  if (h) load(h)
})

/* ---------- Working out the numbers ---------- */
const problemKey = (p) => `${p.contestId ?? p.problemsetName}-${p.index}`
// A day as yyyy-mm-dd in the visitor's own time zone
const dayKey = (t) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// The day before a yyyy-mm-dd (local), as yyyy-mm-dd
const dayBefore = (k) => {
  const [y, m, d] = k.split('-').map(Number)
  return dayKey(new Date(y, m - 1, d - 1))
}

function analyse(subs) {
  const solved = new Map() // key → { problem, time of first accept }
  const tried = new Map() // key → problem
  const perDay = new Map() // yyyy-mm-dd → { subs, solved }
  const verdicts = {}
  const langs = {}

  // oldest first, so "first accepted" is right
  for (const s of [...subs].reverse()) {
    const key = problemKey(s.problem)
    tried.set(key, s.problem)
    const v = s.verdict ?? 'TESTING'
    verdicts[v] = (verdicts[v] ?? 0) + 1
    const lang = s.programmingLanguage.replace(/\s*\(.*\)$/, '').replace(/\s+\d+(\.\d+)*$/, '')
    langs[lang] = (langs[lang] ?? 0) + 1
    const d = dayKey(s.creationTimeSeconds * 1000)
    const day = perDay.get(d) ?? { subs: 0, solved: 0 }
    day.subs++
    if (v === 'OK' && !solved.has(key)) {
      solved.set(key, { problem: s.problem, time: s.creationTimeSeconds * 1000, lang })
      day.solved++
    }
    perDay.set(d, day)
  }

  // Streaks: days in a row with at least one submission
  const days = [...perDay.keys()].sort()
  let best = 0
  let run = 0
  let prev = null
  for (const d of days) {
    run = prev && dayBefore(d) === prev ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  const today = dayKey(Date.now())
  const yesterday = dayKey(Date.now() - DAY)
  let current = 0
  // a streak still counts if today has no submission yet but yesterday did
  let k = perDay.has(today) ? today : yesterday
  while (perDay.has(k)) {
    current++
    k = dayBefore(k)
  }

  // Topics: solved per tag, and the share of tried problems that got accepted
  const tagSolved = {}
  const tagTried = {}
  for (const [key, p] of tried) {
    for (const t of p.tags ?? []) {
      tagTried[t] = (tagTried[t] ?? 0) + 1
      if (solved.has(key)) tagSolved[t] = (tagSolved[t] ?? 0) + 1
    }
  }

  return { solved, tried, perDay, verdicts, langs, best, current, tagSolved, tagTried, activeDays: perDay.size }
}

/* ---------- Drawing ---------- */
function render(user, contests, subs) {
  const a = analyse(subs)
  renderProfile(user, contests)
  renderStats(subs, contests, a)
  renderHeatmap(a)
  renderRating(contests, a, user)
  renderDifficulty(a)
  renderTopics(a)
  renderVerdicts(a)
  renderRecent(a)
  $('dashboard').hidden = false
}

function renderProfile(user, contests) {
  const rated = user.rating != null
  const rank = rated ? rankOf(user.rating) : null
  const el = $('profile')
  el.hidden = false
  el.style.setProperty('--rank', rank?.color ?? 'var(--muted)')
  // restart the entrance animation
  el.style.animation = 'none'
  void el.offsetWidth
  el.style.animation = ''
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ')
  const where = [user.organization, user.country].filter(Boolean).join(' · ')
  el.innerHTML = `
    <img src="${user.titlePhoto}" alt="${escapeHtml(user.handle)}'s avatar" />
    <div class="who">
      <div class="rank-name mono">${rated ? user.rank : 'unrated'}</div>
      <a class="handle" href="https://codeforces.com/profile/${encodeURIComponent(user.handle)}" target="_blank" rel="noreferrer">${escapeHtml(user.handle)}</a>
      <div class="meta">${escapeHtml([name, where].filter(Boolean).join(' — ')) || 'Codeforces member'} · joined ${new Date(user.registrationTimeSeconds * 1000).getFullYear()}</div>
    </div>
    <div class="ratings">
      <div><div class="v" style="color:${rank?.color ?? 'inherit'}">${rated ? user.rating : '—'}</div><div class="k">Rating</div></div>
      <div><div class="v" style="color:${rated ? rankOf(user.maxRating).color : 'inherit'}">${rated ? user.maxRating : '—'}</div><div class="k">Max</div></div>
      <div><div class="v">${contests.length}</div><div class="k">Contests</div></div>
    </div>`
}

function renderStats(subs, contests, a) {
  const ok = a.verdicts.OK ?? 0
  const items = [
    ['Problems solved', full.format(a.solved.size), `of ${full.format(a.tried.size)} tried`, true],
    ['Submissions', full.format(subs.length), `${full.format(ok)} accepted`],
    ['Acceptance', subs.length ? `${Math.round((ok / subs.length) * 100)}%` : '—', 'of all submissions'],
    ['Active days', full.format(a.activeDays), 'with a submission'],
    ['Current streak', `${a.current}d`, a.current ? 'keep it going' : 'submit today to start one'],
    ['Best streak', `${a.best}d`, 'days in a row'],
  ]
  $('stats').innerHTML = items
    .map(
      ([label, value, sub, hot]) =>
        `<div class="stat ${hot ? 'hot' : ''}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`,
    )
    .join('')
}

// A year of days, a column per week (Sunday at the top), shaded by submissions
function renderHeatmap(a) {
  const end = new Date()
  end.setHours(0, 0, 0, 0)
  const start = new Date(end.getTime() - 364 * DAY)
  start.setDate(start.getDate() - start.getDay()) // back to a Sunday
  const level = (n) => (n === 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : n <= 9 ? 3 : 4)

  let cells = ''
  let months = ''
  let lastMonth = -1
  let yearSubs = 0
  let yearSolved = 0
  let col = 0
  for (let t = start.getTime(), i = 0; t <= end.getTime(); t += DAY, i++) {
    const d = new Date(t)
    if (d.getDay() === 0) {
      if (d.getMonth() !== lastMonth) {
        months += `<span data-col="${col}">${d.toLocaleString('en', { month: 'short' })}</span>`
        lastMonth = d.getMonth()
      }
      col++
    }
    const day = a.perDay.get(dayKey(t)) ?? { subs: 0, solved: 0 }
    yearSubs += day.subs
    yearSolved += day.solved
    const label = `${d.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}`
    cells += `<div class="d l${level(day.subs)}" style="animation-delay:${Math.min(i * 1.5, 500)}ms" data-tip="<b>${day.subs} submission${day.subs === 1 ? '' : 's'}</b>, ${day.solved} solved<br>${label}"></div>`
  }
  $('heatmap').innerHTML = cells
  $('heatmap-months').innerHTML = months
  // month labels sit over their week's column, whatever the width
  $('heatmap-months').querySelectorAll('span').forEach((s) => (s.style.left = `${(s.dataset.col / col) * 100}%`))
  $('activity-note').textContent = `${full.format(yearSubs)} submissions and ${full.format(yearSolved)} new solves in the last year`
}

/* ---------- 03 The rating chart: interactive ---------- */
// One chart, several layers you can switch on and off:
//   - contests: the rating after each contest (a line once there are two or more)
//   - solved: every solved problem, placed at the day it was solved and its difficulty
//   - average: the average difficulty of the last 10 solves, so the trend shows
//   - goal: a dashed line at the next rank, with how many points are left
// Hover anywhere for a crosshair and the nearest point; click a point to open it on Codeforces.
// Zoom with the range buttons. Pick a goal rank with the goal buttons.
const rating = {
  data: null,
  layers: { contests: true, solved: true, average: true, goal: true },
  range: 'all',
  goal: 0,
}

function renderRating(contests, a, user) {
  const solves = [...a.solved.values()]
    .filter((s) => s.problem.rating)
    .sort((x, y) => x.time - y.time)
    .map((s, i, arr) => {
      // average difficulty of this solve and the 9 before it
      const win = arr.slice(Math.max(0, i - 9), i + 1)
      return { ...s, avg: win.reduce((t, w) => t + w.problem.rating, 0) / win.length }
    })
  const now = Date.now()
  const current = user.rating ?? 0
  // the next three ranks above the current rating are the goals on offer
  const goals = RANKS.filter((r) => r.min > current && r.min !== Infinity).slice(0, 3)
  rating.data = { contests, solves, now, current, goals, user }
  rating.goal = 0
  drawRating()
}

function drawRating() {
  const box = $('rating-chart')
  const { contests, solves, now, current, goals } = rating.data
  const L = rating.layers
  if (!contests.length && !solves.length) {
    box.innerHTML = '<div class="empty">No contests or rated solves yet. The chart fills in after the first one.</div>'
    $('rating-note').textContent = ''
    return
  }

  // ----- what's in view
  const span = { all: Infinity, '1y': 365, '6m': 182, '3m': 91, '1m': 30 }[rating.range] * DAY
  const first = Math.min(contests[0]?.ratingUpdateTimeSeconds * 1000 || Infinity, solves[0]?.time ?? Infinity)
  const t0 = Math.max(first - 3 * DAY, now - span)
  const t1 = now + 2 * DAY
  const cs = contests.filter((c) => c.ratingUpdateTimeSeconds * 1000 >= t0)
  const ss = solves.filter((s) => s.time >= t0)
  const goal = L.goal ? goals[rating.goal] : null

  const vals = [
    ...(L.contests ? cs.map((c) => c.newRating) : []),
    ...(L.solved ? ss.map((s) => s.problem.rating) : []),
    ...(L.average ? ss.map((s) => s.avg) : []),
    ...(goal ? [goal.min] : []),
    current || 800,
  ]
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 120) / 100) * 100)
  const hi = Math.ceil((Math.max(...vals) + 120) / 100) * 100

  const W = 1000
  const H = 380
  const pad = { l: 46, r: 16, t: 26, b: 30 }
  const x = (t) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r)
  const y = (r) => H - pad.b - ((r - lo) / (hi - lo)) * (H - pad.t - pad.b)
  const fmtDate = (t) => new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })

  // ----- the drawing
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="rchart">`
  svg += `<defs><clipPath id="plot"><rect x="${pad.l}" y="${pad.t}" width="${W - pad.l - pad.r}" height="${H - pad.t - pad.b}"/></clipPath>
    <linearGradient id="avgfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ff5b1f" stop-opacity=".28"/><stop offset="1" stop-color="#ff5b1f" stop-opacity="0"/></linearGradient></defs>`
  // rank bands
  for (const r of RANKS) {
    const top = Math.min(hi, r.max + 1)
    const bot = Math.max(lo, r.min)
    if (top <= bot) continue
    svg += `<rect x="${pad.l}" y="${y(top)}" width="${W - pad.l - pad.r}" height="${y(bot) - y(top)}" fill="${r.color}" opacity="0.1"/>`
    if (y(bot) - y(top) > 16) svg += `<text class="band-label" x="${pad.l + 8}" y="${y(top) + 13}">${r.name}</text>`
  }
  // rating ticks
  const step = hi - lo > 1600 ? 400 : hi - lo > 700 ? 200 : 100
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    svg += `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${pad.l - 8}" y="${y(v) + 3}" text-anchor="end">${v}</text>`
  }
  // time ticks: months for a short span, years for a long one
  const days = (t1 - t0) / DAY
  const d = new Date(t0)
  d.setDate(1)
  d.setHours(0, 0, 0, 0)
  const monthStep = days > 1100 ? 12 : days > 400 ? 3 : 1
  if (monthStep === 12) d.setMonth(0)
  for (d.setMonth(d.getMonth() + monthStep); d.getTime() < t1; d.setMonth(d.getMonth() + monthStep)) {
    const label = monthStep === 12 ? d.getFullYear() : d.toLocaleString('en', { month: 'short' }) + (d.getMonth() === 0 ? ` ${d.getFullYear()}` : '')
    svg += `<line class="grid v" x1="${x(d.getTime())}" x2="${x(d.getTime())}" y1="${pad.t}" y2="${H - pad.b}"/><text class="tick" x="${x(d.getTime())}" y="${H - 10}" text-anchor="middle">${label}</text>`
  }

  svg += '<g clip-path="url(#plot)">'
  // goal line
  if (goal) {
    svg += `<line class="goal" x1="${pad.l}" x2="${W - pad.r}" y1="${y(goal.min)}" y2="${y(goal.min)}" style="stroke:${goal.color}"/>
      <text class="goal-label" x="${W - pad.r - 8}" y="${y(goal.min) - 7}" text-anchor="end" style="fill:${goal.color}">${goal.name} · ${goal.min}</text>`
  }
  // average difficulty: a soft area with a line on top
  if (L.average && ss.length > 1) {
    const pts = ss.map((s) => [x(s.time), y(s.avg)])
    const line = pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ')
    svg += `<polygon class="avg-area" points="${pts[0][0]},${H - pad.b} ${line} ${pts[pts.length - 1][0]},${H - pad.b}" fill="url(#avgfill)"/>`
    svg += `<polyline class="avg" points="${line}" pathLength="1"/>`
  }
  // solved problems: a dot each, in the colour of its difficulty, spread a little so same-day solves don't hide each other
  if (L.solved) {
    // smaller dots when there are many
    const dotR = ss.length > 800 ? 2.2 : ss.length > 300 ? 3 : 4.2
    ss.forEach((s, i) => {
      const jx = ((i * 37) % 11) - 5
      const jy = ((i * 53) % 9) - 4
      svg += `<circle class="solve-dot" cx="${(x(s.time) + jx).toFixed(1)}" cy="${(y(s.problem.rating) + jy).toFixed(1)}" r="${dotR}" fill="${rankOf(s.problem.rating).color}" style="animation-delay:${Math.min(i * 12, 900)}ms"/>`
    })
  }
  // contests: the rating line and its points
  if (L.contests && cs.length) {
    if (cs.length > 1) {
      const pts = cs.map((c) => `${x(c.ratingUpdateTimeSeconds * 1000).toFixed(1)},${y(c.newRating).toFixed(1)}`).join(' ')
      svg += `<polyline class="line" points="${pts}" pathLength="1"/>`
    }
    const few = cs.length <= 8
    cs.forEach((c, i) => {
      const cx = x(c.ratingUpdateTimeSeconds * 1000)
      const cy = y(c.newRating)
      svg += `<circle class="pt" cx="${cx}" cy="${cy}" r="${cs.length > 80 ? 3 : few ? 7 : 4.5}" style="animation-delay:${0.3 + (i / cs.length) * 1.2}s"/>`
      if (few) {
        const dlt = c.newRating - c.oldRating
        svg += `<text class="pt-label" x="${cx}" y="${cy - 15}" text-anchor="middle">${c.newRating}<tspan class="${dlt >= 0 ? 'up' : 'down'}" dx="6">${dlt >= 0 ? '+' : ''}${dlt}</tspan></text>`
      }
    })
  }
  svg += '</g>'
  if (!cs.length && !ss.length) {
    svg += `<text class="no-data" x="${W / 2}" y="${H / 2}" text-anchor="middle">No contests or solves in this range. Try a longer one.</text>`
  }
  // the crosshair, the highlight ring and the hover surface (filled in on mouse move)
  svg += `<g class="cross" visibility="hidden"><line class="cross-v" y1="${pad.t}" y2="${H - pad.b}"/><line class="cross-h" x1="${pad.l}" x2="${W - pad.r}"/>
    <rect class="cross-date-bg" y="${pad.t - 22}" height="18" rx="4"/><text class="cross-date" y="${pad.t - 9}" text-anchor="middle"></text>
    <rect class="cross-val-bg" x="2" height="18" width="${pad.l - 6}" rx="4"/><text class="cross-val" x="${pad.l - 8}" text-anchor="end"></text></g>
    <circle class="ring" r="11" visibility="hidden"/>
    <rect class="hover" x="${pad.l}" y="${pad.t}" width="${W - pad.l - pad.r}" height="${H - pad.t - pad.b}"/>`
  svg += '</svg>'

  // ----- controls, the chart, the progress to the goal, the latest contests
  const chip = (key, label, sw) =>
    `<button class="layer ${L[key] ? 'on' : ''}" data-layer="${key}"><span class="sw ${sw}"></span>${label}</button>`
  const controls = `<div class="rc-controls">
      <div class="rc-layers">${chip('contests', 'Contest rating', 'sw-contest')}${chip('solved', `Solved problems · ${ss.length}`, 'sw-solved')}${chip('average', 'Avg difficulty (last 10)', 'sw-avg')}${goals.length ? chip('goal', 'Goal', 'sw-goal') : ''}</div>
      <div class="rc-range">${['all', '1y', '6m', '3m', '1m'].map((r) => `<button data-range="${r}" class="${rating.range === r ? 'on' : ''}">${r === 'all' ? 'All' : r.toUpperCase()}</button>`).join('')}</div>
    </div>`

  let progress = ''
  if (goals.length) {
    const g = goals[rating.goal]
    const from = rankOf(current)
    const start = Math.max(0, from.min === -Infinity ? 0 : from.min)
    const pct = Math.max(2, Math.min(100, ((current - start) / (g.min - start)) * 100))
    progress = `<div class="goal-box">
      <div class="goal-pick"><span class="muted small">Next goal</span>${goals.map((r, i) => `<button data-goal="${i}" class="${i === rating.goal ? 'on' : ''}" style="--c:${r.color}">${r.name}</button>`).join('')}</div>
      <div class="goal-bar"><div class="goal-fill" style="width:${pct}%;background:linear-gradient(90deg, ${from.color}, ${g.color})"></div></div>
      <div class="goal-text mono"><span class="rk" style="color:${from.color}">${current} · ${current ? from.name : 'unrated'}</span><span><b>${g.min - current}</b> points to go</span><span class="rk" style="color:${g.color}">${g.min} · ${g.name}</span></div>
    </div>`
  }

  const list = contests.length
    ? `<p class="contests-title mono">Recent contests</p><div class="contests">${[...contests]
        .reverse()
        .slice(0, 5)
        .map((c) => {
          const dl = c.newRating - c.oldRating
          return `<a class="contest" href="https://codeforces.com/contest/${c.contestId}" target="_blank" rel="noreferrer">
          <span class="cname">${escapeHtml(c.contestName)}</span>
          <span class="crank mono">rank ${full.format(c.rank)}</span>
          <span class="cdelta mono ${dl >= 0 ? 'up' : 'down'}">${dl >= 0 ? '+' : ''}${dl}</span></a>`
        })
        .join('')}</div>`
    : ''

  box.innerHTML = controls + svg + progress + list

  // ----- hovering: crosshair, nearest point, tooltip; click opens it
  const el = box.querySelector('svg')
  const cross = el.querySelector('.cross')
  const ring = el.querySelector('.ring')
  // every point you can land on, in chart units
  const targets = [
    ...(L.contests
      ? cs.map((c) => ({
          px: x(c.ratingUpdateTimeSeconds * 1000),
          py: y(c.newRating),
          time: c.ratingUpdateTimeSeconds * 1000,
          value: c.newRating,
          color: '#f2f2f0',
          href: `https://codeforces.com/contest/${c.contestId}`,
          tip: `<b>${escapeHtml(c.contestName)}</b><br>rank ${full.format(c.rank)} · ${c.oldRating} → ${c.newRating} (${c.newRating - c.oldRating >= 0 ? '+' : ''}${c.newRating - c.oldRating})<br>${fmtDate(c.ratingUpdateTimeSeconds * 1000)}`,
        }))
      : []),
    ...(L.solved
      ? ss.map((s, i) => ({
          px: x(s.time) + (((i * 37) % 11) - 5),
          py: y(s.problem.rating) + (((i * 53) % 9) - 4),
          time: s.time,
          value: s.problem.rating,
          color: rankOf(s.problem.rating).color,
          href: problemUrl(s.problem),
          tip: `<b>${s.problem.contestId ?? ''}${s.problem.index} · ${escapeHtml(s.problem.name)}</b><br>rated ${s.problem.rating} · solved ${fmtDate(s.time)}<br>${(s.problem.tags ?? []).slice(0, 3).map(escapeHtml).join(', ')}`,
        }))
      : []),
  ]
  let hit = null
  const toChart = (e) => {
    const p = el.createSVGPoint()
    p.x = e.clientX
    p.y = e.clientY
    return p.matrixTransform(el.getScreenCTM().inverse())
  }
  el.addEventListener('pointermove', (e) => {
    const p = toChart(e)
    if (p.x < pad.l || p.x > W - pad.r) return
    // nearest point within reach (contest points win a tie)
    hit = null
    let best = 26 * 26
    for (const t of targets) {
      const dd = (t.px - p.x) ** 2 + (t.py - p.y) ** 2
      if (dd < best) {
        best = dd
        hit = t
      }
    }
    const cx = hit ? hit.px : p.x
    const cy = hit ? hit.py : p.y
    // on a point: its own date and value (dots are nudged a little so same-day solves don't overlap)
    const t = hit ? hit.time : t0 + ((cx - pad.l) / (W - pad.l - pad.r)) * (t1 - t0)
    const r = hit ? hit.value : lo + ((H - pad.b - cy) / (H - pad.t - pad.b)) * (hi - lo)
    cross.setAttribute('visibility', 'visible')
    cross.querySelector('.cross-v').setAttribute('x1', cx)
    cross.querySelector('.cross-v').setAttribute('x2', cx)
    cross.querySelector('.cross-h').setAttribute('y1', cy)
    cross.querySelector('.cross-h').setAttribute('y2', cy)
    const dateText = cross.querySelector('.cross-date')
    dateText.textContent = fmtDate(t)
    dateText.setAttribute('x', cx)
    cross.querySelector('.cross-date-bg').setAttribute('x', cx - 50)
    cross.querySelector('.cross-date-bg').setAttribute('width', 100)
    const valText = cross.querySelector('.cross-val')
    valText.textContent = Math.round(r)
    valText.setAttribute('y', cy + 4)
    cross.querySelector('.cross-val-bg').setAttribute('y', cy - 9)
    if (hit) {
      ring.setAttribute('visibility', 'visible')
      ring.setAttribute('cx', hit.px)
      ring.setAttribute('cy', hit.py)
      ring.style.stroke = hit.color
      el.style.cursor = 'pointer'
      showTip(e, hit.tip + '<br><span class="tip-hint">click to open ↗</span>')
    } else {
      ring.setAttribute('visibility', 'hidden')
      el.style.cursor = 'crosshair'
      showTip(e, `<b>${fmtDate(t)}</b><br>rating ${Math.round(r)} · ${rankOf(r).name}`)
    }
  })
  el.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden')
    ring.setAttribute('visibility', 'hidden')
    hit = null
    tooltip.classList.remove('show')
  })
  el.addEventListener('click', () => hit && window.open(hit.href, '_blank', 'noopener'))

  const best = contests.length ? contests.reduce((m, c) => (c.rank < m.rank ? c : m), contests[0]) : null
  $('rating-note').textContent = best ? `best rank: ${full.format(best.rank)} in ${best.contestName}` : 'no rated contests yet'
}

// Layer chips, range buttons and goal buttons redraw the chart
$('rating-chart').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.layer) {
    const k = b.dataset.layer
    rating.layers[k] = !rating.layers[k]
    // keep at least one layer of points on
    if (!rating.layers.contests && !rating.layers.solved) rating.layers[k === 'contests' ? 'solved' : 'contests'] = true
  }
  if (b.dataset.range) rating.range = b.dataset.range
  if (b.dataset.goal) {
    rating.goal = Number(b.dataset.goal)
    rating.layers.goal = true
  }
  drawRating()
})

function problemUrl(p) {
  if (!p.contestId) return 'https://codeforces.com/problemset'
  return p.contestId >= 100000 ? `https://codeforces.com/gym/${p.contestId}/problem/${p.index}` : `https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`
}

// How many problems solved at each rating, each bar in the colour of that rank
function renderDifficulty(a) {
  const counts = {}
  let unrated = 0
  for (const { problem } of a.solved.values()) {
    if (problem.rating) counts[problem.rating] = (counts[problem.rating] ?? 0) + 1
    else unrated++
  }
  const keys = Object.keys(counts).map(Number)
  if (!keys.length) {
    $('difficulty-chart').innerHTML = '<div class="empty" style="flex:1">No rated problems solved yet.</div>'
    $('difficulty-note').textContent = ''
    return
  }
  const lo = 800
  const hi = Math.max(...keys)
  const max = Math.max(...Object.values(counts))
  let html = ''
  for (let r = lo; r <= hi; r += 100) {
    const n = counts[r] ?? 0
    html += `<div class="diff-col" data-tip="<b>${n} problem${n === 1 ? '' : 's'}</b> rated ${r}">
      <span class="count">${n || ''}</span>
      <div class="bar-area"><div class="bar ${n ? 'some' : ''}" data-h="${(n / max) * 100}" style="background:${rankOf(r).color}"></div></div>
      <span class="r">${r}</span>
    </div>`
  }
  const box = $('difficulty-chart')
  box.innerHTML = html
  requestAnimationFrame(() => box.querySelectorAll('.bar').forEach((b) => (b.style.height = `${b.dataset.h}%`)))
  const hardest = Math.max(...keys)
  $('difficulty-note').textContent = `hardest solved: ${hardest}${unrated ? ` · ${unrated} unrated` : ''}`
}

function bars(el, entries, total) {
  const max = Math.max(...entries.map(([, n]) => n), 1)
  el.innerHTML = entries
    .map(
      ([name, n]) => `<div class="tag-row" data-tip="<b>${escapeHtml(name)}</b><br>${n}${total ? ` · ${Math.round((n / total) * 100)}%` : ''}">
        <span class="name">${escapeHtml(name)}</span>
        <div class="track"><div class="fill" data-w="${(n / max) * 100}"></div></div>
        <span class="n">${full.format(n)}</span>
      </div>`,
    )
    .join('')
  requestAnimationFrame(() => el.querySelectorAll('.fill').forEach((f) => (f.style.width = `${f.dataset.w}%`)))
}

function renderTopics(a) {
  const top = Object.entries(a.tagSolved).sort((x, y) => y[1] - x[1]).slice(0, 12)
  if (top.length) bars($('tags'), top)
  else $('tags').innerHTML = '<div class="empty">No solved problems with tags yet.</div>'

  const weak = Object.entries(a.tagTried)
    .filter(([, n]) => n >= 2)
    .map(([t, n]) => [t, (a.tagSolved[t] ?? 0) / n, a.tagSolved[t] ?? 0, n])
    .filter(([, rate]) => rate < 1) // everything tried got solved: not weak
    .sort((x, y) => x[1] - y[1] || y[3] - x[3])
    .slice(0, 5)
  $('weak').innerHTML = weak.length
    ? weak.map(([t, r, s, n]) => `<div class="weak-row"><span>${escapeHtml(t)}</span><span class="pct">${s}/${n} · ${Math.round(r * 100)}%</span></div>`).join('')
    : '<p class="muted small">No weak spots: every topic tried twice or more has been fully solved.</p>'

  const next = CORE_TAGS.filter((t) => !a.tagSolved[t])
  $('next').innerHTML = next.length
    ? next.map((t) => `<span class="chip">${t}</span>`).join('')
    : '<p class="muted small">Every common topic has at least one solve.</p>'
}

function renderVerdicts(a) {
  const total = Object.values(a.verdicts).reduce((s, n) => s + n, 0)
  const groups = {}
  for (const [v, n] of Object.entries(a.verdicts)) {
    const k = VERDICTS[v] ? v : 'OTHER'
    groups[k] = (groups[k] ?? 0) + n
  }
  const rows = Object.entries(groups).sort((x, y) => y[1] - x[1])
  const R = 90
  const r = 58
  let a0 = -Math.PI / 2
  const pt = (rad, ang) => [100 + Math.cos(ang) * rad, 100 + Math.sin(ang) * rad]
  let svg = ''
  for (const [v, n] of rows) {
    const a1 = a0 + (n / total) * Math.PI * 2 - (rows.length > 1 ? 0.012 : 0.0001)
    const large = a1 - a0 > Math.PI ? 1 : 0
    const [x0, y0] = pt(R, a0)
    const [x1, y1] = pt(R, a1)
    const [x2, y2] = pt(r, a1)
    const [x3, y3] = pt(r, a0)
    const [label, color] = VERDICTS[v] ?? ['Other', '#3a3a38']
    svg += `<path fill="${color}" d="M${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${r},${r} 0 ${large} 0 ${x3},${y3} Z" data-tip="<b>${label}</b><br>${full.format(n)} · ${((n / total) * 100).toFixed(1)}%"/>`
    a0 = a1 + (rows.length > 1 ? 0.012 : 0)
  }
  const ok = a.verdicts.OK ?? 0
  svg += `<text x="100" y="98" text-anchor="middle" fill="#f2f2f0" font-size="24" font-weight="700">${total ? Math.round((ok / total) * 100) : 0}%</text>
          <text x="100" y="116" text-anchor="middle" fill="rgba(242,242,240,.55)" font-size="10">accepted</text>`
  $('verdict-donut').innerHTML = svg
  $('verdict-legend').innerHTML = rows
    .map(([v, n]) => {
      const [label, color] = VERDICTS[v] ?? ['Other', '#3a3a38']
      return `<li><span><span class="sw" style="background:${color}"></span>${label}</span><span class="mono">${full.format(n)}</span></li>`
    })
    .join('')

  const langs = Object.entries(a.langs).sort((x, y) => y[1] - x[1]).slice(0, 6)
  bars($('langs'), langs, total)
}

function renderRecent(a) {
  const list = [...a.solved.values()].sort((x, y) => y.time - x.time).slice(0, 9)
  $('recent-list').innerHTML = list.length
    ? list
        .map(({ problem: p, time, lang }) => {
          const gym = p.contestId >= 100000
          const href = p.contestId
            ? `https://codeforces.com/${gym ? 'gym' : 'problemset/problem'}/${p.contestId}${gym ? '/problem' : ''}/${p.index}`
            : 'https://codeforces.com/problemset'
          const color = p.rating ? rankOf(p.rating).color : 'var(--muted)'
          return `<a class="solve" href="${href}" target="_blank" rel="noreferrer">
            <div class="id mono">${p.contestId ?? ''}${p.index}</div>
            <div class="title">${escapeHtml(p.name)}</div>
            <div class="row"><span class="rt" style="color:${color}">${p.rating ?? 'unrated'}</span><span>${escapeHtml(lang)} · ${timeAgo(time)}</span></div>
          </a>`
        })
        .join('')
    : '<div class="empty">Nothing solved yet.</div>'
}

/* ---------- Small helpers ---------- */
function timeAgo(t) {
  const s = (Date.now() - t) / 1000
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  if (s < 86400 * 60) return `${Math.round(s / 86400)}d ago`
  if (s < 86400 * 730) return `${Math.round(s / (86400 * 30))}mo ago`
  return `${Math.round(s / (86400 * 365))}y ago`
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}
function escapeAttr(s) {
  return s.replace(/"/g, '&quot;')
}

// One tooltip for everything with data-tip
const tooltip = $('tooltip')
function showTip(e, html) {
  tooltip.innerHTML = html
  const x = Math.min(e.clientX + 16, innerWidth - tooltip.offsetWidth - 10)
  tooltip.style.left = `${x}px`
  tooltip.style.top = `${e.clientY + 16}px`
  tooltip.classList.add('show')
}
document.addEventListener('mousemove', (e) => {
  if (e.target.closest?.('.rchart')) return // the rating chart runs its own
  const el = e.target.closest?.('[data-tip]')
  if (!el) return tooltip.classList.remove('show')
  showTip(e, el.dataset.tip)
})

// Start: the handle in the address (?handle=…), or the default
load(new URLSearchParams(location.search).get('handle') || DEFAULT_HANDLE)

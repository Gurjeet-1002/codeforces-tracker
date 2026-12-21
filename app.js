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
  renderRating(contests)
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

// Rating line over the coloured rank bands, one dot per contest
function renderRating(contests) {
  const box = $('rating-chart')
  if (!contests.length) {
    box.innerHTML = '<div class="empty">No rated contests yet. The graph appears after the first one.</div>'
    $('rating-note').textContent = ''
    return
  }
  const W = 1000
  const H = contests.length <= 2 ? 200 : 320
  const pad = { l: 46, r: 16, t: 12, b: 28 }
  const ratings = contests.map((c) => c.newRating)
  const lo = Math.max(0, Math.floor((Math.min(...ratings) - 150) / 100) * 100)
  const hi = Math.ceil((Math.max(...ratings) + 150) / 100) * 100
  const t0 = contests[0].ratingUpdateTimeSeconds
  const t1 = contests[contests.length - 1].ratingUpdateTimeSeconds
  const x = (t) => pad.l + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (W - pad.l - pad.r)
  const y = (r) => H - pad.b - ((r - lo) / (hi - lo)) * (H - pad.t - pad.b)

  let svg = `<svg viewBox="0 0 ${W} ${H}">`
  // bands
  for (const r of RANKS) {
    const top = Math.min(hi, r.max + 1)
    const bot = Math.max(lo, r.min)
    if (top <= bot) continue
    svg += `<rect x="${pad.l}" y="${y(top)}" width="${W - pad.l - pad.r}" height="${y(bot) - y(top)}" fill="${r.color}" opacity="0.13"/>`
    if (y(bot) - y(top) > 14) svg += `<text class="band-label" x="${W - pad.r - 6}" y="${y(top) + 12}" text-anchor="end">${r.name}</text>`
  }
  // rating ticks
  const step = hi - lo > 1200 ? 400 : hi - lo > 600 ? 200 : 100
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    svg += `<text class="tick" x="${pad.l - 8}" y="${y(v) + 3}" text-anchor="end">${v}</text>`
  }
  // year ticks
  const y0 = new Date(t0 * 1000).getFullYear()
  const y1 = new Date(t1 * 1000).getFullYear()
  for (let yr = y0 + 1; yr <= y1; yr++) {
    const t = Date.UTC(yr, 0, 1) / 1000
    svg += `<text class="tick" x="${x(t)}" y="${H - 8}" text-anchor="middle">${yr}</text>`
  }
  const pts = contests.map((c) => `${x(c.ratingUpdateTimeSeconds).toFixed(1)},${y(c.newRating).toFixed(1)}`)
  svg += `<polyline class="line" points="${pts.join(' ')}" pathLength="1" style="stroke-dasharray:1;stroke-dashoffset:1;animation:draw 1.6s ease forwards"/>`
  contests.forEach((c, i) => {
    const delta = c.newRating - c.oldRating
    const tip = `<b>${escapeHtml(c.contestName)}</b><br>rank ${c.rank} · ${c.oldRating} → ${c.newRating} (${delta >= 0 ? '+' : ''}${delta})<br>${new Date(c.ratingUpdateTimeSeconds * 1000).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}`
    const few = contests.length <= 6
    svg += `<circle class="pt" cx="${x(c.ratingUpdateTimeSeconds)}" cy="${y(c.newRating)}" r="${contests.length > 80 ? 2.5 : few ? 6 : 4}" data-tip="${escapeAttr(tip)}" style="opacity:0;animation:fadein .3s ease ${0.3 + (i / contests.length) * 1.3}s forwards"/>`
    // with only a few contests, each point is labelled with its rating
    if (few) svg += `<text class="pt-label" x="${x(c.ratingUpdateTimeSeconds)}" y="${y(c.newRating) - 14}" text-anchor="middle">${c.newRating}</text>`
  })
  svg += '</svg>'
  // the latest contests, newest first
  const list = [...contests]
    .reverse()
    .slice(0, 5)
    .map((c) => {
      const d = c.newRating - c.oldRating
      return `<a class="contest" href="https://codeforces.com/contest/${c.contestId}" target="_blank" rel="noreferrer">
        <span class="cname">${escapeHtml(c.contestName)}</span>
        <span class="crank mono">rank ${full.format(c.rank)}</span>
        <span class="cdelta mono ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</span>
      </a>`
    })
    .join('')
  box.innerHTML = `${svg}<p class="contests-title mono">Recent contests</p><div class="contests">${list}</div>`
  const best = contests.reduce((m, c) => (c.rank < m.rank ? c : m), contests[0])
  $('rating-note').textContent = `best rank: ${best.rank} in ${best.contestName}`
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
document.addEventListener('mousemove', (e) => {
  const el = e.target.closest?.('[data-tip]')
  if (!el) return tooltip.classList.remove('show')
  tooltip.innerHTML = el.dataset.tip
  const x = Math.min(e.clientX + 14, innerWidth - tooltip.offsetWidth - 10)
  tooltip.style.left = `${x}px`
  tooltip.style.top = `${e.clientY + 14}px`
  tooltip.classList.add('show')
})

// Start: the handle in the address (?handle=…), or the default
load(new URLSearchParams(location.search).get('handle') || DEFAULT_HANDLE)

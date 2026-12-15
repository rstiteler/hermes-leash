/**
 * Leash — a control panel for what your Hermes agents can do.
 * Real controls (toolsets, shell approvals, scheduled jobs) per profile,
 * a Pause-everything switch that snapshots and restores, and a drift check
 * that flags any change made outside Leash (e.g. by an agent).
 *
 * Reload: Ctrl+K → Reload desktop plugins.
 */
import { Button, PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, host } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ROUTE = '/leash'
const K_BASE = 'baseline.v1'
const K_PAUSE = 'pause.v1'
const K_LOG = 'log.v1'

const K_RULES = 'rules.v1'
const MAX_AGENTS = 6
// Filled from your Hermes profiles at load time (one column per profile).
let AGENTS = [{ profile: 'default', name: 'Default', title: 'Main profile' }]

async function loadAgents() {
  try {
    const r = await host.profiles.list()
    const rows = Array.isArray(r) ? r : Array.isArray(r?.profiles) ? r.profiles : []
    const list = rows.filter(p => p && p.name && !p.message).map(p => ({
      profile: String(p.name),
      name: String(p.display_name || '').trim() || (p.name === 'default' ? 'Default' : p.name.charAt(0).toUpperCase() + p.name.slice(1)),
      title: p.is_default || p.name === 'default' ? 'Main profile' : 'Profile'
    }))
    list.sort((a, b) => (a.profile === 'default' ? -1 : b.profile === 'default' ? 1 : a.profile.localeCompare(b.profile)))
    if (list.length) AGENTS = list.slice(0, MAX_AGENTS)
  } catch { /* keep default only */ }
  return AGENTS
}

const GROUPS = [
  { label: 'On this computer', rows: [
    ['terminal', 'Run shell commands', 'Install, move, delete, run scripts'],
    ['file', 'Read and write files', 'File edits never ask first'],
    ['code_execution', 'Run Python scripts', 'Batch work and tool chaining'],
    ['computer_use', 'Control mouse and keyboard', 'Can click anything on screen, including Leash']
  ] },
  { label: 'Web', rows: [
    ['web', 'Search and read the web', 'Read-only'],
    ['browser', 'Drive a browser', 'Click, fill forms, sign in']
  ] },
  { label: 'Reaching out', rows: [
    ['connections', 'Use connected accounts', 'Connected apps like Asana, Notion, GitHub'],
    ['a2a', 'Message other agents', 'One profile briefing another'],
    ['messaging', 'Send platform messages', 'Slack, Telegram and similar']
  ] },
  { label: 'Changing itself', rows: [
    ['memory', 'Save to memory', 'Facts carried into every session'],
    ['skills', 'Create and edit skills', 'How it does recurring work']
  ] },
  { label: 'In the background', rows: [
    ['cronjob', 'Schedule jobs', 'Runs without you in the chat'],
    ['delegation', 'Spin up helper agents', 'Subagents with a copy of its tools'],
    ['kanban', 'Kanban board', 'Create and move cards']
  ] }
]
const KNOWN = new Set(GROUPS.flatMap(g => g.rows.map(r => r[0])))
const HIDDEN = new Set(['discord', 'discord_admin', 'yuanbao', 'context_engine', 'moa'])
// What Pause turns off. Reading, files, memory stay so a paused agent can still talk to you.
const PAUSE_OFF = ['terminal', 'code_execution', 'computer_use', 'browser', 'connections', 'a2a', 'messaging', 'cronjob', 'delegation']

const PRESETS = {
  short: { label: 'Short', note: 'Reads and talks. No shell, browser, scripts or background work. Every command asks.',
    off: ['terminal', 'code_execution', 'computer_use', 'browser', 'cronjob', 'delegation', 'messaging'], approvals: 'manual' },
  standard: { label: 'Standard', note: 'Routine work on. No mouse control. Risky commands ask.',
    off: ['computer_use'], on: ['terminal', 'file', 'web', 'code_execution'], approvals: 'smart' },
  long: { label: 'Long', note: 'Everything on. Risky commands still ask; never no-approval mode.',
    on: ['terminal', 'file', 'web', 'code_execution', 'browser', 'computer_use', 'cronjob', 'delegation'], approvals: 'smart' }
}

const RULE_EXAMPLES = 'Never send a message as me without showing me the draft.\nNever spend money.\nNever put passwords or keys in chat.'

const APPROVAL_LABEL = { manual: 'Ask every time', smart: 'Ask when risky', off: 'Never ask' }

// ── data ─────────────────────────────────────────────────────────────────
const prof = p => (p === 'default' ? undefined : p)
const withProf = (p, params) => (p === 'default' ? params : { ...params, profile: p })

async function readAgent(p) {
  const out = { profile: p, toolsets: [], approvals: null, jobs: [], error: null }
  try {
    const list = await host.toolsets.list(prof(p))
    const arr = Array.isArray(list) ? list : Array.isArray(list?.toolsets) ? list.toolsets : []
    out.toolsets = arr.filter(t => t && t.name && !HIDDEN.has(t.name))
  } catch (e) { out.error = 'tools: ' + (e?.message || e) }
  try {
    const r = await host.request('config.get', withProf(p, { key: 'approvals.mode' }))
    out.approvals = String(r?.value ?? 'manual').trim().toLowerCase() || 'manual'
  } catch (e) { out.error = (out.error ? out.error + '; ' : '') + 'approvals: ' + (e?.message || e) }
  try {
    const r = await host.request('cron.manage', withProf(p, { action: 'list', include_disabled: true }))
    out.jobs = Array.isArray(r?.jobs) ? r.jobs : []
  } catch (e) { out.error = (out.error ? out.error + '; ' : '') + 'jobs: ' + (e?.message || e) }
  return out
}
const readAll = async () => { await loadAgents(); return Promise.all(AGENTS.map(a => readAgent(a.profile))) }

const jobId = j => j.job_id || j.id
const jobOn = j => j.enabled !== false && j.state !== 'paused'

function snap(agent) {
  return {
    approvals: agent.approvals,
    on: agent.toolsets.filter(t => t.enabled).map(t => t.name).sort(),
    jobsOn: agent.jobs.filter(jobOn).map(jobId).sort()
  }
}

async function setToolset(p, name, enabled) {
  await host.toolsets.setEnabled(name, enabled, prof(p))
}
async function setApprovals(p, mode) {
  await host.request('config.set', withProf(p, { key: 'approvals.mode', value: mode }))
}
async function setJob(p, id, on) {
  await host.request('cron.manage', withProf(p, { action: on ? 'resume' : 'pause', name: id }))
}

function diffSnap(base, now) {
  if (!base || !now) return []
  const d = []
  if (base.approvals !== now.approvals) d.push({ kind: 'approvals', from: base.approvals, to: now.approvals })
  const bOn = new Set(base.on), nOn = new Set(now.on)
  now.on.filter(n => !bOn.has(n)).forEach(n => d.push({ kind: 'tool', name: n, to: true }))
  base.on.filter(n => !nOn.has(n)).forEach(n => d.push({ kind: 'tool', name: n, to: false }))
  const bJ = new Set(base.jobsOn), nJ = new Set(now.jobsOn)
  now.jobsOn.filter(n => !bJ.has(n)).forEach(n => d.push({ kind: 'job', name: n, to: true }))
  base.jobsOn.filter(n => !nJ.has(n)).forEach(n => d.push({ kind: 'job', name: n, to: false }))
  return d
}

const nowET = () => new Date().toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// ── styles ───────────────────────────────────────────────────────────────
const S = {
  page: { padding: '20px 28px 60px', maxWidth: 1080, color: 'var(--ui-text-primary)', fontSize: 13, lineHeight: 1.45 },
  h1: { fontSize: 18, fontWeight: 600, margin: 0 },
  sub: { color: 'var(--ui-text-secondary)', margin: '2px 0 0' },
  muted: { color: 'var(--ui-text-tertiary)', fontSize: 12 },
  section: { margin: '22px 0 0' },
  label: { fontSize: 11, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--ui-text-tertiary)', fontWeight: 600, margin: '0 0 8px' },
  card: { border: '1px solid var(--ui-stroke-secondary)', borderRadius: 8, padding: '12px 14px' },
  grid: { display: 'grid', alignItems: 'center' },
  cell: { padding: '7px 10px', borderBottom: '1px solid var(--ui-stroke-tertiary)' },
  center: { textAlign: 'center' }
}
const gridStyle = () => ({ ...S.grid, gridTemplateColumns: `minmax(220px,1fr) repeat(${AGENTS.length}, 120px)` })
const tint = (v, pct = 16) => `color-mix(in srgb, var(${v}) ${pct}%, transparent)`

function Chip({ on, busy, onClick, title, labels = ['On', 'Off'] }) {
  const v = on ? '--ui-success' : '--ui-text-tertiary'
  return jsx('button', {
    onClick, disabled: busy, title,
    style: {
      minWidth: 72, minHeight: 28, borderRadius: 99, border: '1px solid transparent', cursor: busy ? 'wait' : 'pointer',
      background: on ? tint('--ui-success') : tint('--ui-text-tertiary', 10), color: `var(${v})`,
      fontSize: 12, fontWeight: 500, opacity: busy ? 0.5 : 1
    },
    children: on ? labels[0] : labels[1]
  })
}

function ApprovalPicker({ value, busy, onPick }) {
  return jsx('div', {
    style: { display: 'inline-flex', flexDirection: 'column', gap: 3 },
    children: ['manual', 'smart', 'off'].map(m => jsx('button', {
      key: m, disabled: busy, onClick: () => value !== m && onPick(m),
      style: {
        fontSize: 11.5, padding: '3px 8px', borderRadius: 6, cursor: 'pointer',
        border: '1px solid ' + (value === m ? 'transparent' : 'var(--ui-stroke-tertiary)'),
        background: value === m ? (m === 'off' ? tint('--ui-danger', 20) : tint('--ui-accent', 18)) : 'transparent',
        color: value === m ? (m === 'off' ? 'var(--ui-danger)' : 'var(--ui-text-primary)') : 'var(--ui-text-tertiary)'
      },
      children: APPROVAL_LABEL[m]
    }))
  })
}

// ── page ─────────────────────────────────────────────────────────────────
function LeashPage({ ctx }) {
  const [agents, setAgents] = useState(null)
  const [base, setBase] = useState(null)
  const [pause, setPause] = useState(null)
  const [log, setLog] = useState([])
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(null)
  const [showOther, setShowOther] = useState(false)
  const [rules, setRules] = useState('')
  const [rulesDraft, setRulesDraft] = useState(null)

  async function load(resetBaseline) {
    const [a, b, p, l, r] = await Promise.all([readAll(), ctx.storage.get(K_BASE), ctx.storage.get(K_PAUSE), ctx.storage.get(K_LOG), ctx.storage.get(K_RULES)])
    setRules(typeof r === 'string' ? r : '')
    let nb = b || {}
    let fresh = false
    a.forEach(x => { if (!x.error && (resetBaseline || !nb[x.profile])) { nb = { ...nb, [x.profile]: snap(x) }; fresh = true } })
    if (fresh) await ctx.storage.set(K_BASE, nb)
    setAgents(a); setBase(nb); setPause(p || null); setLog(Array.isArray(l) ? l : [])
    return a
  }
  useEffect(() => { load(false).catch(e => host.notify({ kind: 'error', message: 'Leash: ' + (e?.message || e) })) }, [])

  async function record(entries) {
    const prev = (await ctx.storage.get(K_LOG)) || []
    const next = entries.map(t => ({ at: nowET(), text: t })).concat(prev).slice(0, 60)
    await ctx.storage.set(K_LOG, next); setLog(next)
  }
  // Every Leash action re-reads and re-baselines, so only outside changes show as drift.
  async function act(key, fn, entries) {
    setBusy(key)
    try { await fn(); await record(entries) } catch (e) { host.notify({ kind: 'error', message: 'Leash: ' + (e?.message || e) }) }
    try { await load(true) } finally { setBusy('') }
  }
  const who = p => AGENTS.find(a => a.profile === p)?.name || p

  async function doPause() {
    const a = await readAll()
    const snapshot = { at: nowET(), agents: {} }
    for (const x of a) {
      const on = x.toolsets.filter(t => t.enabled).map(t => t.name)
      snapshot.agents[x.profile] = { approvals: x.approvals, off: PAUSE_OFF.filter(n => on.includes(n)), jobs: x.jobs.filter(jobOn).map(jobId) }
    }
    await ctx.storage.set(K_PAUSE, snapshot)
    for (const [p, s] of Object.entries(snapshot.agents)) {
      for (const n of s.off) await setToolset(p, n, false)
      for (const id of s.jobs) await setJob(p, id, false)
      if (s.approvals !== 'manual') await setApprovals(p, 'manual')
    }
  }
  async function doResume() {
    const s = await ctx.storage.get(K_PAUSE)
    if (!s) return
    for (const [p, x] of Object.entries(s.agents)) {
      for (const n of x.off) await setToolset(p, n, true)
      for (const id of x.jobs) await setJob(p, id, true)
      if (x.approvals && x.approvals !== 'manual') await setApprovals(p, x.approvals)
    }
    await ctx.storage.remove(K_PAUSE)
  }
  async function applyPreset(p, key) {
    const pr = PRESETS[key], ag = agents.find(a => a.profile === p)
    const have = new Map(ag.toolsets.map(t => [t.name, t.enabled]))
    for (const n of pr.off || []) if (have.get(n) === true) await setToolset(p, n, false)
    for (const n of pr.on || []) if (have.get(n) === false) await setToolset(p, n, true)
    if (ag.approvals !== pr.approvals) await setApprovals(p, pr.approvals)
  }
  async function revertDrift(p) {
    const b = base[p], ag = agents.find(a => a.profile === p)
    for (const d of diffSnap(b, snap(ag))) {
      if (d.kind === 'approvals') await setApprovals(p, d.from)
      if (d.kind === 'tool') await setToolset(p, d.name, !d.to)
      if (d.kind === 'job') await setJob(p, d.name, !d.to)
    }
  }

  if (!agents) return jsx('div', { style: S.page, children: jsx('p', { style: S.sub, children: 'Reading permissions…' }) })

  const paused = !!pause
  const drift = AGENTS.map(a => {
    const ag = agents.find(x => x.profile === a.profile)
    return { a, d: ag && !ag.error ? diffSnap(base?.[a.profile], snap(ag)) : [] }
  }).filter(x => x.d.length)
  const tsOf = (p, n) => agents.find(a => a.profile === p)?.toolsets.find(t => t.name === n)
  const others = [...new Set(agents.flatMap(a => a.toolsets.map(t => t.name)))].filter(n => !KNOWN.has(n)).sort()
  const label = n => agents.flatMap(a => a.toolsets).find(t => t.name === n)?.label || n

  const header = jsxs('div', {
    style: { display: 'flex', alignItems: 'flex-start', gap: 16 },
    children: [
      jsxs('div', { style: { flex: 1 }, children: [
        jsx('h1', { style: S.h1, children: 'Leash' }),
        jsx('p', { style: S.sub, children: 'What your agents are allowed to do. Changes save to each agent’s settings and apply to new chats.' })
      ] }),
      confirm === 'pause'
        ? jsxs('div', { style: { display: 'flex', gap: 6, alignItems: 'center' }, children: [
          jsx('span', { style: S.muted, children: paused ? 'Restore what was on before?' : `Pause all ${AGENTS.length} agent${AGENTS.length === 1 ? '' : 's'}?` }),
          jsx(Button, { variant: 'outline', size: 'xs', onClick: () => setConfirm(null), children: 'Cancel' }),
          jsx(Button, { size: 'xs', disabled: !!busy, onClick: () => { setConfirm(null); paused
            ? act('pause', doResume, ['Resumed all agents from the pause snapshot'])
            : act('pause', doPause, ['Paused all agents: risky tools off, scheduled jobs paused, every command asks']) },
          children: busy === 'pause' ? 'Working…' : 'Confirm' })
        ] })
        : jsx('button', {
          onClick: () => setConfirm('pause'), disabled: !!busy,
          style: { padding: '8px 14px', borderRadius: 8, fontWeight: 600, cursor: 'pointer', minHeight: 36,
            border: '1.5px solid var(--ui-danger)', background: paused ? 'var(--ui-danger)' : 'transparent', color: paused ? 'var(--ui-base, #fff)' : 'var(--ui-danger)' },
          children: paused ? 'Resume agents' : 'Pause everything'
        })
    ]
  })

  const banners = []
  if (paused) banners.push(jsx('div', { style: { ...S.card, marginTop: 14, borderColor: 'var(--ui-danger)', background: tint('--ui-danger', 8) }, children:
    `Paused since ${pause.at}. Shell, browser, scripts, accounts, agent messages and background jobs are off, and every command asks. Chats already open keep their tools until you start a new one.` }))
  drift.forEach(({ a, d }) => banners.push(jsxs('div', { key: 'drift-' + a.profile, style: { ...S.card, marginTop: 14, borderColor: 'var(--ui-warning)', background: tint('--ui-warning', 10) }, children: [
    jsx('b', { children: `${a.name}’s permissions changed outside Leash` }),
    jsx('ul', { style: { margin: '6px 0 8px', paddingLeft: 18 }, children: d.map((x, i) => jsx('li', { key: i, children:
      x.kind === 'approvals' ? `Shell approvals: ${APPROVAL_LABEL[x.from] || x.from} → ${APPROVAL_LABEL[x.to] || x.to}`
        : x.kind === 'tool' ? `${label(x.name)} turned ${x.to ? 'on' : 'off'}`
          : `Scheduled job ${x.name} ${x.to ? 'resumed' : 'paused'}` })) }),
    jsxs('div', { style: { display: 'flex', gap: 6 }, children: [
      jsx(Button, { size: 'xs', disabled: !!busy, onClick: () => act('drift', () => revertDrift(a.profile), [`Reverted outside changes for ${a.name}`]), children: 'Undo these changes' }),
      jsx(Button, { variant: 'outline', size: 'xs', disabled: !!busy, onClick: () => act('drift', async () => {}, [`Accepted outside changes for ${a.name}`]), children: 'Keep them' })
    ] })
  ] })))

  const colHead = jsxs('div', { style: { ...gridStyle(), position: 'sticky', top: 0, background: 'var(--ui-bg-editor)', zIndex: 1 }, children: [
    jsx('div', { style: { ...S.cell, ...S.muted }, children: 'Capability' }),
    ...AGENTS.map(a => {
      const ag = agents.find(x => x.profile === a.profile)
      return jsxs('div', { key: a.profile, style: { ...S.cell, ...S.center }, children: [
        jsx('div', { style: { fontWeight: 600 }, children: a.name }),
        jsx('div', { style: S.muted, children: ag?.error ? 'Couldn’t read' : a.title })
      ] })
    })
  ] })

  const presetRow = jsxs('div', { style: gridStyle(), children: [
    jsxs('div', { style: S.cell, children: [jsx('b', { style: { fontWeight: 500 }, children: 'Leash length' }), jsx('div', { style: S.muted, children: 'Sets the tools below in one step' })] }),
    ...AGENTS.map(a => jsx('div', { key: a.profile, style: { ...S.cell, ...S.center, display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'center' }, children:
      Object.entries(PRESETS).map(([k, pr]) => confirm === a.profile + ':' + k
        ? jsx('button', { key: k, disabled: !!busy, title: pr.note,
          onClick: () => { setConfirm(null); act('preset', () => applyPreset(a.profile, k), [`Set ${a.name} to ${pr.label}`]) },
          style: { fontSize: 11.5, padding: '3px 8px', borderRadius: 6, cursor: 'pointer', border: '1px solid var(--ui-accent)', background: tint('--ui-accent', 20), color: 'var(--ui-text-primary)' },
          children: `Confirm ${pr.label}` })
        : jsx('button', { key: k, title: pr.note, disabled: !!busy || paused, onClick: () => setConfirm(a.profile + ':' + k),
          style: { fontSize: 11.5, padding: '3px 8px', borderRadius: 6, cursor: 'pointer', border: '1px solid var(--ui-stroke-tertiary)', background: 'transparent', color: 'var(--ui-text-secondary)', opacity: paused ? 0.5 : 1 },
          children: pr.label }))
    }))
  ] })

  const approvalRow = jsxs('div', { style: gridStyle(), children: [
    jsxs('div', { style: S.cell, children: [jsx('b', { style: { fontWeight: 500 }, children: 'Shell command approvals' }), jsx('div', { style: S.muted, children: 'When it must stop and ask you before running a command' })] }),
    ...AGENTS.map(a => {
      const ag = agents.find(x => x.profile === a.profile)
      return jsx('div', { key: a.profile, style: { ...S.cell, ...S.center }, children: ag?.approvals
        ? jsx(ApprovalPicker, { value: ag.approvals, busy: !!busy, onPick: m => act('appr', () => setApprovals(a.profile, m), [`${a.name} shell approvals → ${APPROVAL_LABEL[m]}`]) })
        : jsx('span', { style: S.muted, children: '—' }) })
    })
  ] })

  const toolRow = (name, title, desc) => {
    if (!AGENTS.some(a => tsOf(a.profile, name))) return null
    return jsxs('div', { key: name, style: gridStyle(), children: [
      jsxs('div', { style: S.cell, children: [jsx('span', { style: { fontWeight: 500 }, children: title || label(name) }),
        jsx('div', { style: S.muted, children: desc || tsOf(AGENTS.find(a => tsOf(a.profile, name)).profile, name)?.description || '' })] }),
      ...AGENTS.map(a => {
        const t = tsOf(a.profile, name)
        return jsx('div', { key: a.profile, style: { ...S.cell, ...S.center }, children: t
          ? jsx(Chip, { on: !!t.enabled, busy: !!busy, title: `${a.name}: ${title || name}`,
            onClick: () => act('t:' + name, () => setToolset(a.profile, name, !t.enabled), [`${a.name}: ${title || label(name)} → ${t.enabled ? 'off' : 'on'}`]) })
          : jsx('span', { style: S.muted, children: 'n/a' }) })
      })
    ] })
  }

  const table = jsxs('div', { style: { ...S.section }, children: [
    colHead, presetRow, approvalRow,
    ...GROUPS.map(g => {
      const rows = g.rows.map(r => toolRow(r[0], r[1], r[2])).filter(Boolean)
      if (!rows.length) return null
      return jsxs('div', { key: g.label, children: [
        jsx('div', { style: { ...S.label, margin: '16px 0 2px', padding: '0 10px' }, children: g.label }), ...rows] })
    }),
    others.length ? jsxs('div', { children: [
      jsx('button', { onClick: () => setShowOther(!showOther), style: { ...S.label, margin: '16px 0 2px', padding: '0 10px', background: 'none', border: 0, cursor: 'pointer' },
        children: `${showOther ? '▾' : '▸'} Other tools (${others.length})` }),
      ...(showOther ? others.map(n => toolRow(n)) : [])
    ] }) : null
  ] })

  const jobs = agents.flatMap(ag => ag.jobs.map(j => ({ j, p: ag.profile })))
  const jobsCard = jsxs('div', { style: S.section, children: [
    jsx('div', { style: S.label, children: 'Scheduled jobs' }),
    jsx('div', { style: S.card, children: jobs.length ? jobs.map(({ j, p }) => jsxs('div', { key: p + jobId(j),
      style: { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--ui-stroke-tertiary)' }, children: [
        jsxs('div', { style: { flex: 1 }, children: [
          jsx('div', { style: { fontWeight: 500 }, children: j.name || jobId(j) }),
          jsx('div', { style: S.muted, children: `${who(p)} · ${j.schedule_display || j.schedule?.display || j.schedule || ''}${j.next_run_at ? ' · next ' + new Date(j.next_run_at).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' }) : ''}` })
        ] }),
        jsx(Chip, { on: jobOn(j), busy: !!busy, labels: ['Running', 'Paused'],
          onClick: () => act('j', () => setJob(p, jobId(j), !jobOn(j)), [`${who(p)}: job "${j.name || jobId(j)}" → ${jobOn(j) ? 'paused' : 'running'}`]) })
      ] })) : jsx('span', { style: S.muted, children: 'No scheduled jobs.' }) })
  ] })

  const ruleLines = rules.split('\n').map(x => x.trim()).filter(Boolean)
  const rulesCard = jsxs('div', { style: S.section, children: [
    jsx('div', { style: S.label, children: 'Your standing rules · instruction only' }),
    jsx('div', { style: S.card, children: rulesDraft !== null
      ? jsxs('div', { children: [
        jsx('textarea', { value: rulesDraft, rows: 6, placeholder: RULE_EXAMPLES, onChange: e => setRulesDraft(e.target.value),
          style: { width: '100%', font: 'inherit', fontSize: 13, padding: 8, borderRadius: 6, border: '1px solid var(--ui-stroke-secondary)', background: 'var(--ui-bg-input)', color: 'var(--ui-text-primary)', resize: 'vertical' } }),
        jsx('p', { style: { ...S.muted, margin: '4px 0 8px' }, children: 'One rule per line. Copy these into each agent’s instructions (SOUL.md) so the agent actually follows them.' }),
        jsxs('div', { style: { display: 'flex', gap: 6 }, children: [
          jsx(Button, { size: 'xs', onClick: async () => { await ctx.storage.set(K_RULES, rulesDraft); setRules(rulesDraft); setRulesDraft(null); await record(['Updated standing rules']) }, children: 'Save' }),
          jsx(Button, { variant: 'outline', size: 'xs', onClick: () => setRulesDraft(null), children: 'Cancel' })
        ] })
      ] })
      : jsxs('div', { children: [
        ruleLines.length
          ? jsx('ul', { style: { margin: 0, paddingLeft: 18 }, children: ruleLines.map((r, i) => jsx('li', { key: i, style: { padding: '2px 0' }, children: r })) })
          : jsx('p', { style: { ...S.muted, margin: 0 }, children: 'No rules yet. Add the things your agents must never do, like sending messages as you or spending money.' }),
        jsx('p', { style: { ...S.muted, margin: '8px 0' }, children: 'Rules work only through each agent’s instructions. Hermes doesn’t hard-block them, so the switches above are your real backstop.' }),
        jsx(Button, { variant: 'outline', size: 'xs', onClick: () => setRulesDraft(rules), children: ruleLines.length ? 'Edit rules' : 'Add rules' })
      ] }) })
  ] })

  const logCard = jsxs('div', { style: S.section, children: [
    jsx('div', { style: S.label, children: 'Leash log' }),
    jsx('div', { style: S.card, children: log.length
      ? log.slice(0, 15).map((l, i) => jsxs('div', { key: i, style: { display: 'flex', gap: 10, padding: '3px 0' }, children: [
        jsx('span', { style: { ...S.muted, minWidth: 110 }, children: l.at }), jsx('span', { children: l.text })] }))
      : jsx('span', { style: S.muted, children: 'Nothing changed through Leash yet.' }) })
  ] })

  const errs = agents.filter(a => a.error)
  return jsxs('div', { style: S.page, children: [
    header, ...banners,
    errs.length ? jsx('p', { style: { ...S.muted, color: 'var(--ui-danger)' }, children: errs.map(e => `${who(e.profile)}: ${e.error}`).join(' · ') }) : null,
    table, jobsCard, rulesCard, logCard,
    jsx('p', { style: { ...S.muted, marginTop: 18 }, children: 'Known gap: an agent with shell or mouse control could still change settings around Leash. Leash flags that here as an outside change.' })
  ] })
}

// ── sidebar badge: shows Paused or outside changes ───────────────────────
function NavBadge({ ctx }) {
  const [state, setState] = useState('')
  useEffect(() => {
    let live = true
    const tick = async () => {
      try {
        const [p, b] = await Promise.all([ctx.storage.get(K_PAUSE), ctx.storage.get(K_BASE)])
        if (p) { live && setState('Paused'); return }
        if (!b) { live && setState(''); return }
        const a = await readAll()
        const n = a.filter(x => !x.error && diffSnap(b[x.profile], snap(x)).length).length
        live && setState(n ? 'Changed' : '')
      } catch { /* quiet */ }
    }
    tick(); const id = setInterval(tick, 120000)
    return () => { live = false; clearInterval(id) }
  }, [])
  if (!state) return null
  return jsx('button', {
    onClick: () => host.navigate(ROUTE), title: state === 'Paused' ? 'Agents are paused' : 'Permissions changed outside Leash',
    style: { fontSize: 11, padding: '1px 8px', borderRadius: 99, border: 0, cursor: 'pointer',
      background: tint(state === 'Paused' ? '--ui-danger' : '--ui-warning', 22), color: state === 'Paused' ? 'var(--ui-danger)' : 'var(--ui-warning)' },
    children: 'Leash: ' + state
  })
}

export default {
  id: 'leash',
  name: 'Leash',
  register(ctx) {
    ctx.register({ id: 'page', area: ROUTES_AREA, data: { path: ROUTE }, render: () => jsx(LeashPage, { ctx }) })
    ctx.register({ id: 'nav', area: SIDEBAR_NAV_AREA, data: { path: ROUTE, label: 'Leash', codicon: 'shield' } })
    ctx.register({ id: 'open', area: PALETTE_AREA, data: { id: 'leash.open', label: 'Open Leash', hint: 'Agent permissions and pause', run: () => host.navigate(ROUTE) } })
    ctx.register({ id: 'chip', area: 'statusBar.right', order: 110, render: () => jsx(NavBadge, { ctx }) })
  }
}

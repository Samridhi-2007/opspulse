import { useCallback, useEffect, useState } from 'react'
import './App.css'
import { acknowledgeIncident, apiError, checkService, createService, deleteService, getChecks, getDashboard, getIncidents, updateService, initializeCsrf, getCurrentUser, login, register, logout } from './api'

const navItems = [
  { label: 'Overview', icon: '◉', href: '#overview' },
  { label: 'Monitored Services', icon: '◈', href: '#services' },
  { label: 'Incidents', icon: '△', href: '#incidents' },
  { label: 'Infrastructure', icon: '▤', href: '#infrastructure' },
  { label: 'Monitoring History', icon: '◷', href: '#history' },
]
const formatTime = (date) => date ? new Date(date).toLocaleString() : 'Never checked'
const relativeTime = (date) => {
  if (!date) return 'Unknown time'
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hr ago`
  return `${Math.floor(hours / 24)} days ago`
}

function ServiceForm({ service, onSave, onCancel, busy }) {
  const [form, setForm] = useState({ name: service?.name || '', url: service?.url || '', checkIntervalSeconds: service?.checkIntervalSeconds || 60, timeoutMs: service?.timeoutMs || 5000, isActive: service?.isActive ?? true })
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  return <form className="service-form" onSubmit={(event) => { event.preventDefault(); onSave({ ...form, checkIntervalSeconds: Number(form.checkIntervalSeconds), timeoutMs: Number(form.timeoutMs) }) }}>
    <label>Service name<input required maxLength="100" value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Public API" /></label>
    <label>HTTP or HTTPS URL<input required type="url" value={form.url} onChange={(event) => set('url', event.target.value)} placeholder="https://example.com/health" /></label>
    <div className="form-row"><label>Check interval (seconds)<input type="number" min="10" max="86400" value={form.checkIntervalSeconds} onChange={(event) => set('checkIntervalSeconds', event.target.value)} /></label><label>Timeout (ms)<input type="number" min="1000" max="120000" value={form.timeoutMs} onChange={(event) => set('timeoutMs', event.target.value)} /></label></div>
    <label className="checkbox-label"><input type="checkbox" checked={form.isActive} onChange={(event) => set('isActive', event.target.checked)} /> Active monitoring</label>
    <div className="form-actions"><button className="secondary-button" type="button" onClick={onCancel}>Cancel</button><button className="primary-button" type="submit" disabled={busy}>{busy ? 'Saving…' : service ? 'Save changes' : 'Add service'}</button></div>
  </form>
}

function AuthScreen({ onAuthenticated, initialError }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError || '')
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await initializeCsrf()
      const response = await (mode === 'login' ? login({ email, password }) : register({ email, password }))
      onAuthenticated(response.data)
    } catch (requestError) {
      setError(apiError(requestError))
    }
    finally { setBusy(false) }
  }
  return <main className="auth-shell"><section className="auth-card"><a className="brand auth-brand" href="#"><span className="brand-icon">⌁</span><span className="brand-name">Ops<span>Pulse</span></span></a><p className="auth-eyebrow">SECURE MONITORING WORKSPACE</p><h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1><p className="auth-description">{mode === 'login' ? 'Sign in to view your service health and incidents.' : 'New accounts are created with read-only Viewer access.'}</p>
    {error && <div className="api-alert" role="alert">{error}</div>}
    <form className="auth-form" onSubmit={submit}><label>Email address<input type="email" autoComplete="email" required maxLength="254" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Password<input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength="12" maxLength="72" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{mode === 'register' && <small>Use at least 12 characters. Registration cannot grant administrator access.</small>}<button className="primary-button" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create Viewer account'}</button></form>
    <p className="auth-switch">{mode === 'login' ? 'New to OpsPulse?' : 'Already have an account?'} <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>{mode === 'login' ? 'Create account' : 'Sign in'}</button></p></section></main>
}

function App() {
  const [currentUser, setCurrentUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [authError, setAuthError] = useState('')
  const [dashboard, setDashboard] = useState({ stats: {}, services: [], recentIncidents: [], recentChecks: [] })
  const [lastUpdated, setLastUpdated] = useState(null)
  const [incidents, setIncidents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [formService, setFormService] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState('')
  const [historyService, setHistoryService] = useState(null)
  const [history, setHistory] = useState([])

  useEffect(() => {
    let active = true
    ;(async () => {
      try { await initializeCsrf(); const response = await getCurrentUser(); if (active) setCurrentUser(response.data) }
      catch (requestError) { if (active && requestError.response?.status !== 401) setAuthError(apiError(requestError)) }
      finally { if (active) setAuthReady(true) }
    })()
    return () => { active = false }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const [dashboardResponse, incidentResponse] = await Promise.all([getDashboard(), getIncidents()])
      setDashboard(dashboardResponse.data)
      setIncidents(incidentResponse.data)
      setLastUpdated(new Date())
      setError('')
    } catch (requestError) {
      if (requestError.response?.status === 401) setCurrentUser(null)
      else setError(apiError(requestError))
    }
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (!authReady || !currentUser) return undefined
    const initialRefresh = window.setTimeout(() => refresh(), 0)
    const timer = window.setInterval(() => refresh(), 15000)
    return () => { window.clearTimeout(initialRefresh); window.clearInterval(timer) }
  }, [authReady, currentUser, refresh])

  const signOut = async () => {
    try { await logout(); setCurrentUser(null) }
    catch (requestError) {
      if (requestError.response?.status === 401) setCurrentUser(null)
      else setError(apiError(requestError))
    }
  }

  if (!authReady) return <main className="auth-shell"><section className="auth-card">Loading secure session…</section></main>
  if (!currentUser) return <AuthScreen initialError={authError} onAuthenticated={(user) => { setAuthError(''); setCurrentUser(user) }} />

  const saveService = async (payload) => {
    setBusy(true); setError(''); setNotice('')
    try {
      if (formService?._id) await updateService(formService._id, payload)
      else await createService(payload)
      setShowForm(false); setFormService(null); setNotice(formService ? 'Service configuration updated.' : 'Service registered. Its first check has started.')
      await refresh()
    } catch (requestError) { setError(apiError(requestError)) }
    finally { setBusy(false) }
  }

  const removeService = async (service) => {
    if (!window.confirm(`Delete “${service.name}” and its monitoring history?`)) return
    try { await deleteService(service._id); setNotice('Service and its history deleted.'); await refresh() }
    catch (requestError) { setError(apiError(requestError)) }
  }

  const loadHistory = async (service) => {
    setHistoryService(service)
    try { const response = await getChecks(service._id); setHistory(response.data); setError('') }
    catch (requestError) { setError(apiError(requestError)); setHistory([]) }
  }

  const runCheck = async (service) => {
    setChecking(service._id); setError('')
    try {
      const result = await checkService(service._id)
      setNotice(`Check completed: ${result.data.status}${result.data.httpStatus ? ` (HTTP ${result.data.httpStatus})` : ''}.`)
      await refresh()
      if (historyService?._id === service._id) await loadHistory(service)
    } catch (requestError) { setError(apiError(requestError)) }
    finally { setChecking('') }
  }

  const acknowledge = async (incident) => {
    try { await acknowledgeIncident(incident._id); setNotice('Incident acknowledged.'); await refresh() }
    catch (requestError) { setError(apiError(requestError)) }
  }

  const stats = dashboard.stats || {}
  const services = dashboard.services || []
  const closeForm = () => { setShowForm(false); setFormService(null) }

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#overview" aria-label="OpsPulse overview"><span className="brand-icon" aria-hidden="true"><span>⌁</span></span><span className="brand-name">Ops<span>Pulse</span></span></a>
      <div className="workspace-switcher"><span className="workspace-avatar">O</span><span className="workspace-copy"><strong>OpsPulse workspace</strong><small>HTTP monitoring</small></span><span className="switcher-chevron">⌄</span></div>
      <p className="nav-caption">WORKSPACE</p><nav className="primary-nav" aria-label="Main navigation">{navItems.map((item, index) => <a key={item.label} className={`nav-link${index === 0 ? ' active' : ''}`} href={item.href}><span className="nav-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span>{index === 1 && <span className="nav-count">{services.length}</span>}{index === 2 && <span className="nav-count">{incidents.filter((incident) => incident.status !== 'RESOLVED').length}</span>}</a>)}</nav>
      <div className="sidebar-bottom"><div className="profile-card"><span className="profile-avatar">{currentUser.email.slice(0, 1).toUpperCase()}</span><span className="profile-copy"><strong>{currentUser.email}</strong><small>{currentUser.role}</small></span><button className="signout-button" type="button" onClick={signOut}>Sign out</button></div></div>
    </aside>

    <main className="main-content" id="overview">
      <header className="topbar"><div className="page-heading"><div className="breadcrumb"><span>Workspace</span><span className="crumb-divider">/</span><span>Overview</span></div><h1>Infrastructure Overview</h1><p>Monitor your HTTP services and track their availability.</p></div><div className="topbar-actions"><div className="demo-badge live-badge"><span className="demo-dot" /><span><strong>{currentUser.role} session</strong><small>Live API data</small></span></div>{currentUser.role === 'Admin' && <button className="primary-button" type="button" onClick={() => { setFormService(null); setShowForm(true) }}>+ Add service</button>}<button className="secondary-button top-signout" type="button" onClick={signOut}>Sign out</button></div></header>

      {error && <div className="api-alert" role="alert"><span>{error}</span><button type="button" onClick={() => refresh()}>Retry</button></div>}
      {notice && <div className="success-alert" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice('')}>×</button></div>}
      {showForm && <section className="panel form-panel"><div className="panel-header"><div><h2>{formService ? 'Edit service' : 'Register a service'}</h2><p>Only public HTTP/HTTPS endpoints can be monitored.</p></div></div><ServiceForm key={formService?._id || 'new'} service={formService} onSave={saveService} onCancel={closeForm} busy={busy} /></section>}

      <section className="overview-section" aria-label="Service overview"><div className="section-title-row"><div><h2>At a glance</h2><p>Your current service availability</p></div><span className="updated-label">{loading ? 'Loading…' : lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : 'Not available'}</span></div>
        <div className="metric-grid">
          <article className="metric-card"><div className="metric-top"><span>Total Services</span><span className="metric-icon metric-icon--blue">◈</span></div><div className="metric-value">{loading ? '—' : stats.totalServices ?? 0}</div><div className="metric-foot">Registered endpoints</div></article>
          <article className="metric-card"><div className="metric-top"><span>Operational Services</span><span className="metric-icon metric-icon--green">✓</span></div><div className="metric-value">{loading ? '—' : stats.upServices ?? 0} <span className="metric-context">of {stats.totalServices ?? 0} services</span></div><div className="metric-foot"><span className="metric-status-dot status-up" />Currently reporting UP</div></article>
          <article className="metric-card"><div className="metric-top"><span>Down Services</span><span className="metric-icon metric-icon--red">!</span></div><div className="metric-value">{loading ? '—' : stats.downServices ?? 0}</div><div className="metric-foot"><span className="metric-status-dot status-down" />Currently reporting DOWN</div></article>
          <article className="metric-card"><div className="metric-top"><span>Active Incidents</span><span className="metric-icon metric-icon--amber">△</span></div><div className="metric-value">{loading ? '—' : stats.activeIncidents ?? 0}</div><div className="metric-foot">Average response: {stats.averageResponseTimeMs == null ? '—' : `${stats.averageResponseTimeMs} ms`}</div></article>
        </div>
      </section>

      <section className="panel infrastructure-card" id="infrastructure" aria-label="Host infrastructure monitoring">
        <div className="infrastructure-copy"><span className="infrastructure-icon">▤</span><div><p className="infrastructure-eyebrow">HOST INFRASTRUCTURE</p><h2>Infrastructure monitoring</h2><p>These live CPU, memory, disk, uptime, and network metrics represent {import.meta.env.VITE_INFRASTRUCTURE_HOST_LABEL || 'the machine running the OpsPulse backend'}. They are collected by {import.meta.env.VITE_INFRASTRUCTURE_EXPORTER || 'the configured host exporter'} and stored in Prometheus.</p><small>Separate from HTTP service availability checks and incident history above.</small></div></div>
        <a className="primary-button infrastructure-link" href={import.meta.env.VITE_INFRASTRUCTURE_GRAFANA_URL || 'http://localhost:3000/d/opspulse-windows-host/windows-host'} target="_blank" rel="noopener noreferrer">Open Grafana dashboard <span aria-hidden="true">↗</span></a>
      </section>

      <div className="dashboard-grid">
        <section className="panel services-panel" id="services"><div className="panel-header"><div><div className="panel-title-line"><h2>Monitored services</h2><span className="count-pill">{services.length}</span></div><p>Health and availability across your endpoints</p></div>{currentUser.role === 'Admin' && <button className="text-button" type="button" onClick={() => { setFormService(null); setShowForm(true) }}>Add service <span>→</span></button>}</div>
          {loading ? <div className="empty-state">Loading services…</div> : services.length === 0 ? <div className="empty-state">No services registered yet. Add an endpoint to start monitoring.</div> : <div className="service-table-wrap"><table className="service-table"><thead><tr><th>Service</th><th>Status</th><th>Response time</th><th>Last checked</th><th>Actions</th></tr></thead><tbody>{services.map((service) => <tr key={service._id}><td><div className="service-name-cell"><span className={`service-avatar service-avatar--${service.currentStatus?.toLowerCase() || 'unknown'}`}>{service.name?.slice(0, 1)}</span><span className="service-copy"><strong>{service.name}</strong><small title={service.url}>{service.url}</small></span></div></td><td><span className={`status-pill status-pill--${service.currentStatus?.toLowerCase() || 'unknown'}`}><i />{service.currentStatus || 'UNKNOWN'}</span>{!service.isActive && <span className="inactive-label">PAUSED</span>}</td><td><span className={service.lastResponseTimeMs == null ? 'muted-value' : 'response-value'}>{service.lastResponseTimeMs == null ? '—' : `${service.lastResponseTimeMs} ms`}</span></td><td title={formatTime(service.lastCheckedAt)}><span className="checked-value">{relativeTime(service.lastCheckedAt)}</span></td><td><div className="row-actions">{currentUser.role === 'Admin' && <button className="mini-action" type="button" disabled={checking === service._id} onClick={() => runCheck(service)}>{checking === service._id ? 'Checking…' : 'Check now'}</button>}<button className="mini-action" type="button" onClick={() => loadHistory(service)}>History</button>{currentUser.role === 'Admin' && <><button className="row-menu" type="button" aria-label={`Edit ${service.name}`} onClick={() => { setFormService(service); setShowForm(true) }}>Edit</button><button className="row-menu danger-text" type="button" aria-label={`Delete ${service.name}`} onClick={() => removeService(service)}>Delete</button></>}</div></td></tr>)}</tbody></table></div>}
          <div className="table-footer"><span><span className="sample-indicator" />Live monitoring data</span><a href="#history">Monitoring history <span>→</span></a></div>
        </section>

        <section className="panel incidents-panel" id="incidents"><div className="panel-header"><div><div className="panel-title-line"><h2>Recent incidents</h2><span className="count-pill count-pill--alert">{incidents.filter((item) => item.status !== 'RESOLVED').length}</span></div><p>Latest endpoint availability events</p></div></div>
          {incidents.length === 0 ? <div className="empty-state">No incidents recorded.</div> : <div className="incident-list">{incidents.slice(0, 8).map((incident) => { const status = incident.status?.toLowerCase() || 'open'; const tone = status === 'resolved' ? 'resolved' : status === 'acknowledged' ? 'warning' : 'critical'; return <article className="incident-item" key={incident._id}><span className={`incident-mark incident-mark--${tone}`}>{status === 'resolved' ? '✓' : '!'}</span><div className="incident-content"><div className="incident-title-row"><h3>{incident.latestError || 'Endpoint unavailable'}</h3><span className={`severity-label severity-label--${tone}`}>{incident.status}</span></div><p className="incident-service">{incident.serviceId?.name || 'Deleted service'}</p><div className="incident-meta"><span>{relativeTime(incident.startedAt)}</span>{incident.status === 'OPEN' && currentUser.role === 'Admin' ? <button className="mini-action" type="button" onClick={() => acknowledge(incident)}>Acknowledge</button> : <span className="incident-state">{incident.status === 'RESOLVED' ? formatTime(incident.resolvedAt) : incident.status === 'OPEN' ? 'Open' : 'Acknowledged'}</span>}</div></div></article>})}</div>}
          <div className="incident-footer"><span>Database incident history</span><a href="#incidents">Incident history <span>→</span></a></div>
        </section>
      </div>

      <section className="panel history-panel" id="history"><div className="panel-header"><div><h2>Monitoring history</h2><p>{historyService ? `Recent checks for ${historyService.name}` : 'Select a service in the table to inspect its latest checks'}</p></div>{historyService && <button className="text-button" type="button" onClick={() => { setHistoryService(null); setHistory([]) }}>Close</button>}</div>
        {historyService ? history.length === 0 ? <div className="empty-state">No checks recorded for this service yet.</div> : <div className="history-list">{history.map((check) => <div className="history-row" key={check._id}><span className={`status-pill status-pill--${check.status.toLowerCase()}`}><i />{check.status}</span><span>HTTP {check.httpStatus ?? '—'}</span><span>{check.responseTimeMs == null ? '—' : `${check.responseTimeMs} ms`}</span><time title={formatTime(check.checkedAt)}>{formatTime(check.checkedAt)}</time><span className="history-error">{check.error || '—'}</span></div>)}</div> : <div className="activity-list">{(dashboard.recentChecks || []).length === 0 ? <div className="empty-state">No monitoring activity recorded yet.</div> : dashboard.recentChecks.slice(0, 8).map((check) => <div className="activity-item" key={check._id}><span className={`activity-dot activity-dot--${check.status.toLowerCase()}`} /><span><strong>{check.serviceId?.name || 'Service'}</strong> check returned <b>{check.status}</b>{check.httpStatus ? ` (HTTP ${check.httpStatus})` : ''}</span><small>{relativeTime(check.checkedAt)}{check.responseTimeMs != null ? ` · ${check.responseTimeMs} ms` : ''}</small></div>)}</div>}
      </section>

      <footer className="page-footer"><span>OpsPulse <span className="footer-separator">·</span> HTTP availability monitoring</span><span>Refreshes every 15 seconds <span className="footer-separator">·</span> No infrastructure metrics</span></footer>
    </main>
  </div>
}

export default App

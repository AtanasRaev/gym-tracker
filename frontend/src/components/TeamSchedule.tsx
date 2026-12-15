import { useLiveUpdates } from '../live'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fetchTeamTimes, proposeTeamTime, setTeamAttendance, type TeamTime } from '../api/teams'
import { useAuth } from '../auth/AuthContext'

const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
const weekLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function firstDay(today: Date, initialTime: string | null) {
  const time = initialTime ? Date.parse(initialTime) : NaN
  if (!Number.isFinite(time) || time < addDays(today, 7).getTime()) return today
  const day = new Date(time)
  return addDays(day, -((day.getDay() - today.getDay() + 7) % 7))
}

export default function TeamSchedule({ teamId, initialTime }: { teamId: string; initialTime: string | null }) {
  const { user } = useAuth()
  const schedule = useRef<HTMLElement>(null)
  const [today, setToday] = useState(() => addDays(new Date(), 0))
  const [start, setStart] = useState(() => firstDay(today, initialTime))
  const week = start < today ? today : start

  useEffect(() => {
    function updateDate() {
      const now = addDays(new Date(), 0)
      setToday((current) => current.getTime() === now.getTime() ? current : now)
    }
    const timer = window.setTimeout(updateDate, addDays(today, 1).getTime() - Date.now())
    document.addEventListener('visibilitychange', updateDate)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', updateDate)
    }
  }, [today])

  const [times, setTimes] = useState<TeamTime[] | null>(null)
  const [selection, setSelection] = useState(() => {
    const time = initialTime ? Date.parse(initialTime) : NaN
    return Number.isFinite(time) ? addDays(new Date(time), 0) : week
  })
  const selected = selection < week ? week : selection
  const [proposalDate, setProposalDate] = useState<Date | null>(null)
  const editing = proposalDate?.getTime() === selected.getTime()
  const [hour, setHour] = useState('')
  const [reason, setReason] = useState('')
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (initialTime && Number.isFinite(Date.parse(initialTime))) schedule.current?.scrollIntoView()
  }, [initialTime])

  const { revision: live } = useLiveUpdates(['teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchTeamTimes(teamId, week, addDays(week, 7), controller.signal).then((items) => {
      setTimes(items)
      setLoadError('')
    }).catch((err: Error) => {
      if (!controller.signal.aborted) setLoadError(err.message)
    })
    return () => controller.abort()
  }, [live, teamId, week, revision])

  function refresh() {
    setLoadError('')
    setRevision((value) => value + 1)
  }

  function editProposal(date: Date | null) {
    setProposalDate(date)
    setHour('')
    setReason('')
    setSaveError('')
  }

  function changeWeek(change: number) {
    setTimes(null)
    setLoadError('')
    editProposal(null)
    const next = addDays(week, change)
    setStart(next)
    setSelection(next)
  }

  async function save(change: () => Promise<void>, afterSave?: () => void) {
    setSaveError('')
    setBusy(true)
    try {
      await change()
      afterSave?.()
      refresh()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function changeAttendance(slot: TeamTime, going: boolean) {
    if (!user || busy) return
    void save(() => setTeamAttendance(teamId, slot.id, going), () => {
      // A live update can arrive before the save response.
      setTimes((current) => current?.map((item) => {
        if (item.id !== slot.id) return item
        const others = item.attendees.filter((person) => person.id !== user.id)
        return { ...item, attendees: going ? [...others, { id: user.id, username: user.username }] : others }
      }) ?? null)
    })
  }

  function handlePropose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing || !hour || busy) return
    const proposed = new Date(selected)
    const [hours, minutes] = hour.split(':').map(Number)
    proposed.setHours(hours, minutes)
    if (proposed.getHours() !== hours || proposed.getMinutes() !== minutes) {
      setSaveError('This time does not exist in your time zone. Choose another time.')
      return
    }
    void save(() => proposeTeamTime(teamId, proposed, reason), () => editProposal(null))
  }

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(week, index)
    const next = addDays(date, 1)
    const sessions = times?.filter((time) => {
      const startsAt = new Date(time.startsAt)
      return startsAt >= date && startsAt < next
    }) ?? []
    return { date, sessions }
  })
  const options = days.find(({ date }) => date.getTime() === selected.getTime())?.sessions ?? []
  const label = dayLabel.format(selected)

  return (
    <section ref={schedule} className="panel team-schedule" aria-labelledby="team-schedule">
      <div className="team-section-header">
        <h2 id="team-schedule"><CalendarDays size={21} /> Gym schedule</h2>
        <button type="button" className="icon-button" disabled={busy} aria-label="Refresh schedule" onClick={refresh}><RefreshCw size={16} /></button>
      </div>
      <div className="team-week-picker">
        <button type="button" className="icon-button" disabled={busy || week <= today} aria-label="Previous week" onClick={() => changeWeek(-7)}>
          <ChevronLeft size={18} />
        </button>
        <span aria-live="polite">{weekLabel.formatRange(week, addDays(week, 6))}</span>
        <button type="button" className="icon-button" disabled={busy} aria-label="Next week" onClick={() => changeWeek(7)}>
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="team-dates" role="group" aria-label="Select a day">
        {days.map(({ date, sessions }) => {
          const active = date.getTime() === selected.getTime()
          const isToday = date.getTime() === today.getTime()
          return (
            <button type="button" key={date.getTime()} aria-pressed={active} disabled={busy}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${isToday ? 'Today, ' : ''}${dayLabel.format(date)}, ${sessions.length} sessions`}
              onClick={() => {
                if (active) return
                editProposal(null)
                setSelection(date)
              }}>
              {date.toLocaleDateString(undefined, { weekday: 'short' })}
              <strong>{date.getDate()}</strong>
              <span className={sessions.length ? 'has-sessions' : ''} />
            </button>
          )
        })}
      </div>
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {!times && !loadError && <p role="status">Loading schedule…</p>}
      {times && (
        <section className="team-agenda" aria-label={label}>
          <div className="team-section-header">
            <div>
              <h3>{selected.getTime() === today.getTime() ? 'Today' : label}</h3>
              <p className="muted">Local time</p>
            </div>
            {!editing && (
              <button type="button" className="button button--ghost" disabled={busy}
                onClick={() => editProposal(selected)}>
                <Plus size={16} /> Propose time
              </button>
            )}
          </div>
          {editing && (
            <form className="team-time-form" onSubmit={handlePropose} aria-label={`Propose a time for ${label}`}>
              <label className="field">
                Time
                <input type="time" value={hour} onChange={(event) => setHour(event.target.value)} required />
              </label>
              <label className="field">
                Reason (optional)
                <textarea rows={2} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
              {saveError && <p className="error" role="alert">{saveError}</p>}
              <div className="panel-footer">
                <button className="button button--primary button--small" disabled={busy || !hour}>Propose time</button>
                <button type="button" className="button button--ghost button--small" disabled={busy}
                  onClick={() => editProposal(null)}>Cancel</button>
              </div>
            </form>
          )}
          {!editing && !options.length && <p className="team-no-times">No times proposed for this day.</p>}
          {options.map((time) => {
            const label = timeLabel.format(new Date(time.startsAt))
            const coming = time.attendees.some((person) => person.id === user?.id)
            return (
              <div className={`team-time${coming ? ' is-going' : ''}`} key={time.id}>
                <div className="team-section-header">
                  <time dateTime={time.startsAt}>{label}</time>
                  <span role="status">{coming && <><Check size={16} /> You’re going</>}</span>
                </div>
                <p className="muted">Proposed by {time.proposedBy}</p>
                {time.reason && <p>{time.reason}</p>}
                <div className="team-response">
                  <div className="team-attendees">
                    <span className="muted">{time.attendees.length} going</span>
                    {time.attendees.map((person) => <span key={person.id}>{person.username}</span>)}
                  </div>
                  <button type="button" className={`button button--small ${coming ? 'button--ghost' : 'button--primary'}`}
                    disabled={busy || !user} aria-label={`${coming ? 'Cancel attendance' : 'Join session'} at ${label}`}
                    onClick={() => changeAttendance(time, !coming)}>
                    {coming ? 'Cancel attendance' : 'Join session'}
                  </button>
                </div>
              </div>
            )
          })}
        </section>
      )}
      {!editing && saveError && <p className="error" role="alert">{saveError}</p>}
    </section>
  )
}

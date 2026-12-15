import { useLiveUpdates } from '../live'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fetchTeamTimes, proposeTeamTime, setTeamAttendance, type TeamTime } from '../api/teams'
import { useAuth } from '../auth/AuthContext'

const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
const weekLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function startOfWeek(initialTime: string | null) {
  const time = initialTime ? Date.parse(initialTime) : NaN
  const day = Number.isFinite(time) ? new Date(time) : new Date()
  return addDays(day, -((day.getDay() + 6) % 7))
}

export default function TeamSchedule({ teamId, initialTime }: { teamId: string; initialTime: string | null }) {
  const { user } = useAuth()
  const schedule = useRef<HTMLElement>(null)
  const [week, setWeek] = useState(() => startOfWeek(initialTime))
  const [times, setTimes] = useState<TeamTime[] | null>(null)
  const [day, setDay] = useState<number | null>(null)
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
    fetchTeamTimes(teamId, week, addDays(week, 7), controller.signal).then(setTimes).catch((err: Error) => {
      if (!controller.signal.aborted) setLoadError(err.message)
    })
    return () => controller.abort()
  }, [live, teamId, week, revision])

  function refresh() {
    setLoadError('')
    setRevision((value) => value + 1)
  }

  function selectDay(index: number | null) {
    setDay(index)
    setHour('')
    setReason('')
    setSaveError('')
  }

  function changeWeek(change: number) {
    setTimes(null)
    setLoadError('')
    selectDay(null)
    setWeek((current) => addDays(current, change))
  }

  async function save(change: () => Promise<void>, afterSave?: () => void) {
    setSaveError('')
    setBusy(true)
    try {
      await change()
      afterSave?.()
      setTimes(null)
      refresh()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function handlePropose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (day === null || !hour || busy) return
    const proposed = addDays(week, day)
    const [hours, minutes] = hour.split(':').map(Number)
    proposed.setHours(hours, minutes)
    if (proposed.getHours() !== hours || proposed.getMinutes() !== minutes) {
      setSaveError('This time does not exist in your time zone. Choose another time.')
      return
    }
    void save(() => proposeTeamTime(teamId, proposed, reason), () => selectDay(null))
  }

  return (
    <section ref={schedule} className="panel team-schedule" aria-labelledby="team-schedule">
      <div className="team-section-header">
        <h2 id="team-schedule">Gym schedule</h2>
        <button type="button" className="link-button" disabled={busy} onClick={refresh}>Refresh</button>
      </div>
      <p className="muted">Select Coming at a time that works for you. Times are shown in your time zone.</p>
      <div className="team-week-picker">
        <button type="button" className="icon-button" disabled={busy} aria-label="Previous week" onClick={() => changeWeek(-7)}>
          <ChevronLeft size={18} />
        </button>
        <span aria-live="polite">{weekLabel.formatRange(week, addDays(week, 6))}</span>
        <button type="button" className="icon-button" disabled={busy} aria-label="Next week" onClick={() => changeWeek(7)}>
          <ChevronRight size={18} />
        </button>
      </div>
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {!times && !loadError && <p role="status">Loading schedule…</p>}
      {times && Array.from({ length: 7 }, (_, index) => {
        const date = addDays(week, index)
        const next = addDays(week, index + 1)
        const options = times.filter((time) => {
          const startsAt = new Date(time.startsAt)
          return startsAt >= date && startsAt < next
        })
        const label = dayLabel.format(date)
        return (
          <section className="team-schedule-day" key={index} aria-label={label}>
            <div className="team-section-header">
              <h3>{label}</h3>
              <button type="button" className="button button--small button--ghost" disabled={busy}
                aria-label={`Propose a time for ${label}`} aria-expanded={day === index}
                onClick={() => selectDay(day === index ? null : index)}>
                <Plus size={16} /> Propose time
              </button>
            </div>
            {options.map((time) => {
              const label = timeLabel.format(new Date(time.startsAt))
              const coming = time.attendees.some((person) => person.id === user?.id)
              return (
                <div className="team-time" key={time.id}>
                  <div className="team-section-header">
                    <strong><time dateTime={time.startsAt}>{label}</time></strong>
                    <button type="button" className={`button button--small${coming ? ' button--primary' : ''}`}
                      disabled={busy} aria-pressed={coming} aria-label={`Coming at ${label}`}
                      onClick={() => void save(() => setTeamAttendance(teamId, time.id, !coming))}>
                      Coming
                    </button>
                  </div>
                  <p className="muted">Proposed by {time.proposedBy}</p>
                  {time.reason && <p>{time.reason}</p>}
                  <p>{time.attendees.length ? time.attendees.map((person) => person.username).join(', ') : 'No one has selected this time.'}</p>
                </div>
              )
            })}
            {day === index && (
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
                    onClick={() => selectDay(null)}>Cancel</button>
                </div>
              </form>
            )}
          </section>
        )
      })}
      {day === null && saveError && <p className="error" role="alert">{saveError}</p>}
    </section>
  )
}

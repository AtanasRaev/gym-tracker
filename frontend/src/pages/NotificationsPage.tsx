import TeamNotifications from '../components/TeamNotifications'
import { useRestTimer } from '../components/useRestTimer'

export default function NotificationsPage() {
  const { notifications } = useRestTimer()
  const { access, enabled, requesting, setEnabled } = notifications

  return (
    <main className="container container--narrow">
      <header className="page-header">
        <div>
          <h1>Notifications</h1>
          <p className="muted">Choose which notifications to receive on this device.</p>
        </div>
      </header>
      <section className="panel" aria-labelledby="rest-notifications">
        <label id="rest-notifications" className="notification-switch">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            disabled={requesting || (!enabled && (access === 'insecure' || access === 'unsupported'))}
            aria-describedby="rest-notification-details"
            onChange={(event) => void setEnabled(event.target.checked)}
          />
          Rest timer
        </label>
        <p id="rest-notification-details" className="muted">Get a notification when your rest timer ends. Keep the workout tab open.</p>
        {access === 'denied' && <p className="muted" role="status">Allow notifications in your browser settings.</p>}
        {access === 'insecure' && <p className="muted">Open Gym Tracker over HTTPS to use rest notifications.</p>}
        {access === 'unsupported' && <p className="muted">Rest notifications are unavailable in this browser.</p>}
      </section>
      <TeamNotifications />
    </main>
  )
}

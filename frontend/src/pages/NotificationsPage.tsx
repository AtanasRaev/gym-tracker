import TeamNotifications from '../components/TeamNotifications'
import { useRestTimer } from '../components/useRestTimer'

export default function NotificationsPage() {
  const { notifications } = useRestTimer()
  const { access, enabled, requesting, requestAccess, setEnabled, backgroundAvailable } = notifications

  return (
    <main className="container container--narrow">
      <header className="page-header">
        <div>
          <h1>Notifications</h1>
          {access === 'granted' && <p className="muted">Choose which notifications to receive on this device.</p>}
        </div>
      </header>
      {access === 'granted' ? (
        <>
          <section className="panel" aria-labelledby="rest-notifications">
            <label id="rest-notifications" className="notification-switch">
              <input
                type="checkbox"
                role="switch"
                checked={enabled}
                disabled={requesting}
                aria-describedby="rest-notification-details"
                onChange={(event) => void setEnabled(event.target.checked)}
              />
              Rest timer
            </label>
            <p id="rest-notification-details" className="muted">
              Get a notification when your rest timer ends.
              {backgroundAvailable === false && ' Keep the workout tab open.'}
              {backgroundAvailable === true && ' Alerts can arrive when the app is closed.'}
            </p>
          </section>
          <TeamNotifications />
        </>
      ) : (
        <section className="panel" aria-label="Browser notification permission">
          {access === 'default' && (
            <div className="panel-footer">
              <button type="button" className="button button--primary" disabled={requesting} onClick={() => void requestAccess()}>
                {requesting ? 'Waiting for browser…' : 'Allow notifications'}
              </button>
            </div>
          )}
          {access === 'denied' && <p className="muted" role="status">Allow notifications in your browser settings.</p>}
          {access === 'insecure' && <p className="muted">Open Gym Tracker over HTTPS to use notifications.</p>}
          {access === 'unsupported' && (
            <p className="muted">Notifications are unavailable in this browser. On iPhone or iPad, add Gym Tracker to your Home Screen and open it there.</p>
          )}
        </section>
      )}
    </main>
  )
}

# Auto-deploy on the server

The server polls GitHub every minute. When `master` has new commits, it
fast-forwards the checkout and rebuilds only what changed:

| Changed paths                          | Rebuilt / restarted |
|----------------------------------------|---------------------|
| `backend/**`                           | backend             |
| `frontend/**`                          | frontend            |
| `docker-compose.yml`, `.env.example`   | everything          |
| anything else (docs, `deploy/`)        | nothing             |

The new image is built before the old container is replaced, so a failing build
leaves the running version untouched. A failed commit is not retried; the next
push retries it together with whatever it changed. Logs go to the journal.

## One-time setup (Raspberry Pi 5, 64-bit OS)

```sh
git clone https://github.com/AtanasRaev/gym-tracker.git ~/gym-tracker
cd ~/gym-tracker
cp .env.example .env            # fill in real values
sudo usermod -aG docker "$USER" # then log out and back in

mkdir -p ~/.config/systemd/user
cp deploy/gym-tracker-deploy.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now gym-tracker-deploy.timer
sudo loginctl enable-linger "$USER"  # keep the timer running without a login session
```

The first run builds and starts everything; on a Pi 5 the backend build takes a
few minutes.

## Access

The app listens only on `127.0.0.1:${APP_PORT}` (default 3004) on the server.
Before the first start, check the port is free: `sudo ss -lntp 'sport = :3004'`.

- **SSH tunnel:** `ssh -N -L 13004:127.0.0.1:3004 atanas@homeserver.local`, then
  open http://localhost:13004. Browsers treat `localhost` as secure, so login
  works despite the `secure` session cookie.
- **Tailscale Serve:** `sudo tailscale serve --bg --https=<port> http://127.0.0.1:3004`.
  Pick a port that doesn't replace an existing route (`sudo tailscale serve status`).
  It serves HTTPS, so login works.
- **Plain HTTP on your network** (for example `http://home.pi.home.arpa` or
  `http://<server-ip>`): Chrome and other browsers do not send a `secure` cookie over
  plain HTTP, so sign in and sign up fail with `403`. To allow it, set
  `SESSION_COOKIE_SECURE=false` in `.env` and run `docker compose up -d`. Anyone who
  can watch your network traffic can then copy a session cookie, so use this only on a
  network you trust.

## Rest alerts

Use the HTTPS address from Tailscale Serve or the localhost address from the SSH tunnel.
An HTTP address on the Pi supports only the alert in the app.

1. Open a workout.
2. Enter the rest time in seconds.
3. Select **Start rest**.
4. Select **Enable notifications** if the button appears.
5. Give the browser permission to show notifications.

Keep the tab open. If the device suspends the tab, the alert can be late.
The timer uses the end time to calculate the remaining time when the tab opens again.
If you denied permission, change the notification setting for this site in your browser.

## Day to day

```sh
journalctl --user -u gym-tracker-deploy -f          # watch deploys
systemctl --user start gym-tracker-deploy.service   # deploy now
rm .deploy/failed                                   # retry a failed commit
```

Changing `.env` on the server is not a git change; apply it with
`docker compose up -d`.

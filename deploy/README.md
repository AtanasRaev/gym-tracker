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

Use the HTTPS address from Cloudflare Tunnel or Tailscale Serve. You can also use
the localhost address from the SSH tunnel.
An HTTP address on the Pi supports only the alert in the app.

1. Select the **Notifications** bell in the header.
2. Turn on **Rest timer**.
3. Give the browser permission to show notifications.
4. Open a workout and select **Start rest**.

The sound and in-app rest alert also work with the **Rest timer** switch off.
Configure the Web Push keys in the next section to receive rest notifications when
the app is closed. On iPhone or iPad, open Gym Tracker from the Home Screen.
Start a rest timer, lock the device, and check that the notification arrives when the timer ends.
If Web Push is unavailable, keep the workout tab open.
If you denied permission, change the notification setting for this site in your browser.

## Web Push setup and team notifications

Run this once in the Pi checkout after you deploy the notification update. It
adds a Web Push key pair to `.env`. Use your public HTTPS address for
`WEB_PUSH_SUBJECT`.

```bash
(
  set -euo pipefail
  if grep -q '^WEB_PUSH_PRIVATE_KEY=.' .env; then
    printf '%s\n' 'A Web Push key pair is already configured.'
    exit 1
  fi
  chmod 600 .env
  key_file=$(mktemp)
  trap 'rm -f -- "$key_file"' EXIT
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out "$key_file"
  public_key=$(openssl pkey -in "$key_file" -pubout -outform DER | openssl base64 -A | tr '+/' '-_' | tr -d '=')
  private_key=$(openssl pkcs8 -topk8 -nocrypt -in "$key_file" -outform DER | openssl base64 -A | tr '+/' '-_' | tr -d '=')
  sed -i '/^WEB_PUSH_\(SUBJECT\|PUBLIC_KEY\|PRIVATE_KEY\)=/d' .env
  printf '\nWEB_PUSH_SUBJECT=https://gym.devaxis.dev\nWEB_PUSH_PUBLIC_KEY=%s\nWEB_PUSH_PRIVATE_KEY=%s\n' "$public_key" "$private_key" >> .env
)
docker compose up -d backend
```

Keep the same key pair when you redeploy. Keep `.env` private.

1. Open Gym Tracker over HTTPS and sign in.
2. On iPhone or iPad, add Gym Tracker to the Home Screen and open it there.
3. Select the **Notifications** bell in the header. Turn on **Team training times**.
4. Give your browser permission to show notifications.
5. Close the app and ask another member of your team to propose a training time.
6. Tap the notification and check that it opens the correct week in the team schedule.

Turn off **Team training times** to stop these alerts on this browser. The
**Rest timer** switch controls rest notifications separately. Sign out to remove
the browser from the account's push subscriptions.

## Day to day

```sh
journalctl --user -u gym-tracker-deploy -f          # watch deploys
systemctl --user start gym-tracker-deploy.service   # deploy now
rm .deploy/failed                                   # retry a failed commit
```

Changing `.env` on the server is not a git change; apply it with
`docker compose up -d`.

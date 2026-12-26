# Put Album Wall online with Cloudflare

Album Wall runs on your own computer. Cloudflare Tunnel makes it reachable at your domain without opening your router, and Cloudflare sends the password reset emails. The domain must be in your Cloudflare account.

## 1. Settings file

Copy `.env.example` to `.env`. Fill in `SITE_DOMAIN`, for example `albums.example.com`, and a new `DJANGO_SECRET_KEY`. The file has the command that prints one. Git ignores `.env`.

With `SITE_DOMAIN` set, debug pages are off. For development, remove it or set `DJANGO_DEBUG=1`.

## 2. Tunnel

1. Download and install cloudflared. [Cloudflare's guide](https://developers.cloudflare.com/tunnel/get-started/) links to it.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com/), go to **Networking** > **Tunnels** and select **Create Tunnel**.
3. Copy the long value after `service install` or `--token` from the commands shown there. Put it in `CLOUDFLARE_TUNNEL_TOKEN`. Don't run those commands, because Album Wall starts the tunnel itself.
4. Open the tunnel, then select **Add route** > **Published application**. Enter the hostname from `SITE_DOMAIN`, and `http://localhost:8000` as the service URL.

The dashboard shows the tunnel as healthy only after step 4 below.

## 3. Email

1. Go to **Compute** > **Email Service** > **Email Sending**, select **Onboard Domain** and choose the domain.
2. On the free Workers plan, only addresses that you verified get emails. Sending to anyone else needs the Workers Paid plan.
3. Create an API token with only the permission **Email Sending: Edit**, and put it in `EMAIL_PASSWORD`.
4. Set `EMAIL_FROM` to an address on that domain, such as `Album Wall <noreply@example.com>`.

## 4. Start

```powershell
uv sync
uv run python manage.py serve_public --check
uv run python manage.py serve_public --test-email you@example.com
uv run python manage.py serve_public
```

The first command after `uv sync` lists what is missing. The last one updates the database, then runs the site and the tunnel until you press Ctrl+C. If cloudflared already runs as a Windows service, add `--no-tunnel`.

Links to walls show a picture of the wall in chats. The site draws it with the Edge or Chrome on this computer, without opening a window. If neither is found, `--check` says so, and you can set `WALL_BROWSER` in `.env`.

The site is online only while this runs, so the computer has to stay awake. Everything that can't be replaced is in `db.sqlite3`, so back that file up. The scans in `media/` are downloaded again when they are missing.

# Deploying AgriLink online

AgriLink is one Node process plus a PostgreSQL database. It needs a host that keeps the process running all the time, because M-Pesa callbacks and the background job cannot wait for a sleeping server. There is no Docker requirement.

This guide gives two routes. Choose one.

| Route | Best for | Effort | Control |
|---|---|---|---|
| **A. Managed platform** (a host that builds from your Git repository and offers a managed database, such as Render, Railway, Fly.io or DigitalOcean App Platform) | Getting online quickly with the least that can go wrong | Low | Medium |
| **B. Your own Linux server** (a small virtual server running Ubuntu) | Lower running cost and full control, if you are comfortable with a terminal | Higher | High |

Plans and prices change often and I cannot see current ones, so compare them yourself. Whatever you pick, it must be **always on** (not a plan that sleeps when idle), have **HTTPS**, and offer **PostgreSQL**. Choose the region nearest Kenya that the provider offers.

## 0. Before you start

1. **Put the project in a private Git repository** (GitHub, GitLab or similar). `.env` is already ignored by Git, so your secrets stay out of it.
   ```powershell
   git init
   git add .
   git commit -m "AgriLink"
   git remote add origin https://github.com/YOUR-NAME/agrilink.git
   git push -u origin main
   ```
2. **Make the secrets.** You need a different value for each:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```
   Run it three times, for `JWT_SECRET`, `MPESA_CALLBACK_SECRET` and (if you use USSD) `USSD_SECRET`.
3. **Have these ready:** a Daraja developer account, your Buy Goods store number and till number, and (for later) your domain name.

## 1. Two stages: staging first, then production

Do not point real money at a site you have never tested online. Deploy twice, with the same code and different settings.

| Setting | Staging (testing) | Production (real) |
|---|---|---|
| `NODE_ENV` | `staging` | `production` |
| Search engines | Blocked. The site tells every crawler to stay away | Allowed |
| `SITE_URL` | The temporary address your host gives you | Your domain |
| M-Pesa | Safaricom sandbox (`MPESA_ENV=sandbox`) | Live (`MPESA_ENV=production`) |
| Database | Its own, throwaway database | Its own database, with backups |

Staging and production enforce the same security rules. Staging only differs in that it may use the sandbox and is hidden from Google.

## 2. Settings the server needs

Set these in the host's environment settings (Route A) or in `api/.env` (Route B). The full list with explanations is in `api/.env.example`.

**Always**

```
NODE_ENV=staging            (or production)
DATABASE_URL=<given by your database provider>
JWT_SECRET=<48+ random characters>
SITE_URL=https://<address of the site, no slash at the end>
TRUST_PROXY=true
```

**For payments**

```
MPESA_ENV=sandbox           (or production)
MPESA_CONSUMER_KEY=...
MPESA_CONSUMER_SECRET=...
MPESA_SHORTCODE=<store number>
MPESA_TILL=<till number>
MPESA_PASSKEY=...
MPESA_CALLBACK_BASE_URL=https://<same as SITE_URL>
MPESA_CALLBACK_SECRET=<24+ random characters>
```

**Sometimes**

```
DATABASE_SSL=require        Most hosted databases reached over a public address need this.
                            Leave it out for a database on the same machine or a private network.
MPESA_TRANSACTION_TYPE=CustomerPayBillOnline
                            Staging only, and only if Safaricom's sandbox test shortcode will not
                            accept Buy Goods. In that case also set MPESA_TILL to the same value
                            as MPESA_SHORTCODE. Production must stay on Buy Goods.
USSD_SECRET=<24+ random characters>
```

`DATABASE_SSL` has three values: `disable` (plain), `require` (encrypted, certificate not checked, which suits most hosts) and `verify` (encrypted and checked, if your provider gives you a certificate your system trusts).

## 3. Route A: a managed platform

The screens differ between providers, so use these as a map, not as exact clicks.

1. **Create a PostgreSQL database** on the provider, in the region nearest Kenya. Copy its connection address.
2. **Create a web service from your Git repository** and set:

   | Field | Value |
   |---|---|
   | Runtime | Node 20 or newer (the project asks for it in `package.json`) |
   | Build command | `npm run setup && npm run build` |
   | Release or pre-deploy command | `npm run migrate` (runs before each new version starts) |
   | Start command | `npm start` |
   | Health check path | `/api/v1/health` |
   | Instances | 1, always on |

   If the provider has no pre-deploy command, run `npm run migrate` once from the provider's shell after the first deploy, and again whenever a release adds a migration.
3. **Add the settings** from section 2.
4. **Deploy.** The build compiles the website and the server. It needs more memory than the running app does, which is normal.
5. **Open the temporary address** the provider gives you. You should see the landing page. Open `/api/v1/health`: it should say `{"status":"ok"}`.
6. **Create your administrator** from the provider's shell or a one-off job:
   ```
   npm run create-admin -- "Your Name" 0712345678 "a password of at least 12 characters"
   ```
7. **Add your custom domain** in the provider's settings and follow its DNS instructions. The provider issues the HTTPS certificate. Then update `SITE_URL` and `MPESA_CALLBACK_BASE_URL` to the domain and redeploy.

## 4. Route B: your own Ubuntu server

These commands assume Ubuntu 22.04 or 24.04 and a fresh server you can reach over SSH. Replace `yourdomain.co.ke` and the passwords.

**4.1 Basic safety**

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install ufw git curl
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw --force enable
```

Use SSH keys instead of passwords, and turn off password login in `/etc/ssh/sshd_config` (`PasswordAuthentication no`). PostgreSQL listens on this machine only by default. Leave it that way.

**4.2 Node and PostgreSQL**

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs postgresql
sudo npm install -g pm2
sudo -u postgres psql -c "CREATE USER agrilink WITH PASSWORD 'CHOOSE-A-STRONG-PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE agrilink OWNER agrilink;"
```

**4.3 The application, under its own user**

```bash
sudo adduser --disabled-password --gecos "" agrilink
sudo -iu agrilink
git clone https://github.com/YOUR-NAME/agrilink.git app
cd app
cp api/.env.example api/.env
nano api/.env          # fill in the settings from section 2
chmod 600 api/.env
npm run setup
npm run build
npm run migrate
npm run create-admin -- "Your Name" 0712345678 "a password of at least 12 characters"
pm2 start "npm start" --name agrilink
pm2 save
exit
```

In `api/.env` use `DATABASE_URL=postgresql://agrilink:YOUR-PASSWORD@localhost:5432/agrilink` and `PORT=3000`.

Start it at boot (run as your normal sudo user, and run the command that `pm2 startup` prints):

```bash
sudo -iu agrilink pm2 startup systemd -u agrilink --hp /home/agrilink
```

**4.4 HTTPS with Caddy**

Point your domain's DNS `A` record at the server first. Then:

```bash
sudo apt -y install debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt -y install caddy
```

Edit `/etc/caddy/Caddyfile`:

```
yourdomain.co.ke {
    encode gzip
    reverse_proxy localhost:3000
}

www.yourdomain.co.ke {
    redir https://yourdomain.co.ke{uri} permanent
}
```

```bash
sudo systemctl reload caddy
```

Caddy gets and renews the certificate by itself.

**4.5 Releasing an update**

```bash
sudo -iu agrilink
cd app
git pull
npm run setup && npm run build && npm run migrate
pm2 restart agrilink
```

## 5. Testing M-Pesa online (staging)

1. In the Daraja developer portal, create an app and copy the sandbox consumer key, secret, shortcode and passkey.
2. Set the staging settings. `MPESA_CALLBACK_BASE_URL` must be the public HTTPS address of your staging site.
3. Place an order through the website and pay. Watch the order move to Paid, and open Admin, then Books, to see the ledger entry.
4. Try the unhappy cases too: cancel the prompt, let it time out, and pay twice quickly.
5. If the sandbox rejects a Buy Goods request, set `MPESA_TRANSACTION_TYPE=CustomerPayBillOnline` and `MPESA_TILL` equal to `MPESA_SHORTCODE` for staging only. Check Safaricom's current Daraja documentation for what the sandbox accepts, because it changes.

A sandbox proves the connection and your code. It does not prove your own till works. That needs the next step.

## 6. Going live

1. Complete Safaricom's go-live process for your Buy Goods till and get your production credentials.
2. Create a **separate production deployment** (or switch this one) with `NODE_ENV=production`, `MPESA_ENV=production`, your real store number, till number and passkey, and your domain as `SITE_URL` and `MPESA_CALLBACK_BASE_URL`. Production will refuse to start if any of these is missing.
3. Register the production callback address with Safaricom.
4. Make one real order of a small amount with your own phone. Confirm Paid, the ledger entry, dispatch, delivery, confirmation and your own payout and refund through Admin.
5. Only then invite real users.
6. Follow the Search Console steps in [seo-and-launch.md](seo-and-launch.md).

## 7. After every deployment

| Check | Expected |
|---|---|
| `/api/v1/health` | `{"status":"ok"}` |
| `/` | The landing page |
| `/market` | The marketplace |
| `/robots.txt` | Production: allows the site and lists the sitemaps. Staging: `Disallow: /` |
| Sign in as admin | Works. Admin shows the red counts |
| The server log | No `ERROR` lines at start-up |

Set up an outside uptime check on `/api/v1/health` so you hear about an outage before a customer does.

## 8. Backups

Take a nightly `pg_dump`, keep copies away from the server, and practise restoring one. The commands are in [operations.md](operations.md). Managed databases usually offer automatic backups: switch them on, and still keep your own copy of the ledger.

## 9. If something goes wrong

| Symptom | Likely cause and fix |
|---|---|
| Build fails or is killed | The build ran out of memory. Use a build plan or server with more memory, or build elsewhere |
| `Invalid environment: ...` at start | A setting is missing or wrong. The message names it |
| `SSL required`, `no pg_hba.conf entry` or `self-signed certificate` | Set `DATABASE_SSL=require` |
| The site loads but sign-in fails | Check `DATABASE_URL`, that migrations ran, and that you created an administrator |
| Callback never arrives | `MPESA_CALLBACK_BASE_URL` is not your public HTTPS address, the callback is not registered with Daraja, or the callback secret differs from the one in the registered address |
| Callback address returns 404 | The secret in the address does not match `MPESA_CALLBACK_SECRET`, or `MPESA_CALLBACK_IPS` is set and the proxy setting is wrong (`TRUST_PROXY=true`) |
| 502 or 503 from the proxy | The Node process is not running. Check `pm2 logs agrilink` or the platform logs |
| Landing page photographs missing | Your visitors' browsers could not reach Unsplash. Host your own photos |
| The site is indexed on the temporary address | Staging should be blocked. Check `NODE_ENV=staging` and then ask Google to remove the old address in Search Console |

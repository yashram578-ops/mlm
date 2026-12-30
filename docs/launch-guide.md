# Almighty MLM Portal: Launch Guide

Date: 25 December 2026 · Status: Draft

This guide is for the person who puts the website on the real server. It also says what the client must try before launch, and what to do when something goes wrong.

Based on: [system-design.md](system-design.md), [coding-plan.md](coding-plan.md) and [speed-plan.md](speed-plan.md)

---

## 1. The idea

Think of opening a shop. First the building, then the locks, then the goods, then a trial day with friends, and only then the opening.

| Step | What | Who |
|---|---|---|
| 1 | Get the server, domain and accounts | Client |
| 2 | Install the programs | Developer |
| 3 | Make the database with two logins | Developer |
| 4 | Put the website there | Developer |
| 5 | Fill in the details | Client's staff |
| 6 | Run the launch check until nothing says MUST | Developer |
| 7 | Trial with a few real people | Client |
| 8 | Open | Both |

**Not possible yet:** only 3 pages (frontend) are made: admin login, dashboard and set your own password. Steps 5 and 7 need them, so launch comes after the pages.

---

## 2. What to buy

| Thing | Suggestion for the start | Why |
|---|---|---|
| Web server | 4 processor cores, 8 GB memory, Ubuntu LTS, in India | Website and worker |
| Database server | 4 cores, 16 GB memory, fast disk, PostgreSQL 18, in India | Money records are apart from the website |
| Second place for backups | A file storage service of another company or another city | A fire or theft cannot take everything |
| Domain and certificate | The certificate is free (Let's Encrypt) | The lock sign in the browser |
| Monitoring service | Any service that opens an address every minute and calls or sends an SMS | We hear about a problem before the members do |

These sizes are a guide. Measure again on the real server (section 9).

---

## 3. Two logins for the database

Think of a bank. The cashier can take in and give out money, but cannot change the walls of the strong room.

| Login | Can do | Used by |
|---|---|---|
| **almighty_owner** | Everything with the tables | Only when installing or updating |
| **almighty_site** | Read and save. It can **not** change tables, turn off a rule, empty a table, or change the money book and the activity log | Website, worker, backup |

So if someone breaks into the website, the money book still cannot be changed.

On the database server, as the user `postgres`, open `psql` and type. Choose long passwords with only letters and numbers.

```sql
CREATE ROLE almighty_owner LOGIN PASSWORD 'first-long-password';
CREATE ROLE almighty_site LOGIN PASSWORD 'second-long-password';
CREATE DATABASE almighty OWNER almighty_owner;
```

In `postgresql.conf`, for 16 GB memory: `shared_buffers = 4GB`, `effective_cache_size = 12GB`, `work_mem = 16MB`, `maintenance_work_mem = 1GB`, `max_wal_size = 8GB`, `max_connections = 100`. Never turn off `fsync`. The database must answer only to the web server, never to the whole internet.

---

## 4. Install on the web server

You need Node.js 26, nginx, certbot and the PostgreSQL 18 client programs (`pg_dump` must not be older than the database).

```bash
sudo useradd --system --create-home --home-dir /srv/almighty --shell /usr/sbin/nologin almighty
sudo mkdir -p /srv/almighty/releases /srv/almighty/files /mnt/backup /var/cache/nginx/almighty
sudo chown -R almighty: /srv/almighty /mnt/backup
```

1. Put the project in a new folder, for example `/srv/almighty/releases/2027-01-15`. Do not copy `.env`, `node_modules`, `.next` or `storage` from your own computer.
2. In that folder run `npm ci`, then `npm run build`.
3. Make the link: `ln -sfn /srv/almighty/releases/2027-01-15 /srv/almighty/current`

### The settings file

Copy `.env.example` to `/srv/almighty/.env`, fill it in, and link it into the release: `ln -s /srv/almighty/.env .env`

| Setting | What |
|---|---|
| `DATABASE_URL` | With the login **almighty_site**. For a database on another server, add `?sslmode=verify-full` |
| `DATA_KEY` | Make a new one: `openssl rand -hex 32`. **If it is lost, PAN, Aadhaar and bank details can never be read again** |
| `BACKUP_KEY` | Another one, made in the same way. Without it no backup can be opened |
| `FILES_DIR` | `/srv/almighty/files` |
| `BACKUP_DIR` | `/mnt/backup`, on another disk |
| `SITE_URL` | `https://your-website` |
| `RAZORPAY_…` | The three live keys. They can stay empty if the shop starts with bank transfer only: turn it on in "Payment and delivery" and add a bank account that buyers can see |
| `UV_THREADPOOL_SIZE` | The number of processor cores |
| `DATABASE_POOL` | `20` with 3 website processes. All processes and the worker together must stay below `max_connections` |

The owner login goes into a **separate** file, `/srv/almighty/.env.owner`, which the website cannot read:

```bash
sudo chown almighty: /srv/almighty/.env && sudo chmod 600 /srv/almighty/.env
sudo chown root: /srv/almighty/.env.owner && sudo chmod 600 /srv/almighty/.env.owner
```

**Write `DATA_KEY` and `BACKUP_KEY` on paper too,** and keep it in the company's safe. Never send any key in chat or email.

### Tables, programs and https

1. Tables: link `.env.owner` into the release folder in the same way, then run `sudo npm run db:live` there. It can be run again at any time. It only does what is new, and if one part fails, nothing is changed.
2. Copy the files of `deploy/` : the `almighty-…` files to `/etc/systemd/system/`, and `nginx.conf` to `/etc/nginx/sites-available/almighty`. Write your own address in it.
3. Get the certificate with certbot.
4. Start everything:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now almighty-web@3001 almighty-web@3002 almighty-web@3003 almighty-worker almighty-backup.timer
```

   Each website process uses one processor core. With 4 cores, 3 processes and the worker fit well. For more visitors, use more cores or a second web server, and add the new lines in `nginx.conf`.

5. Make the first super admin: `npm run admin:create -- "Full Name" email mobile`. Log in and set an own password.
6. Make the first member, at the top of the tree: `npm run member:create-first`

---

## 5. The launch check

```bash
npm run launch:check
```

It only looks and changes nothing. It checks about 35 points: keys, folders, the limited login, two people for payouts, income settings, delivery charges, products, the pincode list, pages, backup, worker and https.

| Word | Meaning |
|---|---|
| **ok** | Ready |
| **MUST** | Do not open before this is done |
| **look** | Can wait, but read it |

---

## 6. Watching the website

The address `/api/health?check=all` answers "ok", or it says what is wrong. Give this address to the monitoring service, to be opened every minute.

| It says | Meaning | What to do |
|---|---|---|
| no answer | The website or server is off | `systemctl status almighty-web@3001 nginx` |
| `database_down` | The database does not answer | Look at the database server. The website works again by itself when the database is back |
| `worker_stopped` | No sign of the worker for 3 minutes | `journalctl -u almighty-worker -n 100` |
| `worker_job_failing` | One job failed 3 times one after another | The same log says which one and why |
| `work_waiting` | Messages wait for more than an hour | The same log |
| `backup_old` | No good backup in the last 26 hours | `journalctl -u almighty-backup -n 50` |
| `files_missing` | Photos are in the database but not in the folder | The same log names one. Bring it back from an older backup |
| `disk_almost_full` | Less than 10% is free | Make the disk bigger |

No member details are shown there, only these words.

---

## 7. Backup and restore

**Every night at 2:30** the system saves the whole database and the new photos. Every file is locked with `BACKUP_KEY` and then checked. It keeps the last 14 days, and the first backup of each month for a year.

Turn on the second copy, in another place, in `almighty-backup.service`. A backup on the same server does not help when that server is lost.

**What can be lost:** if the database server breaks, everything since the last night. That is too much for payments. So also turn on "point in time recovery" of the managed database, which loses at most some minutes.

**To restore,** always into a new, empty place. The program never overwrites anything:

1. On a new database server, first make the two logins (part 3 of this guide). Then make an empty database: `CREATE DATABASE almighty_back OWNER almighty_owner;`
2. In `.env.owner` set `RESTORE_DATABASE_URL` (that database) and `RESTORE_FILES_DIR` (a new, empty folder).
3. Run `sudo npm run restore -- /mnt/backup/database/almighty-….dump.locked`
4. It must say "The money book balances", "DATA_KEY is right" and "The restore is complete".
5. Only then change `DATABASE_URL` and `FILES_DIR` in `.env` to the new places. Give the folder to the website with `chown`, run `npm run db:live`, and restart the website and the worker.
6. Payments that came after the backup are not in the copy. Compare the orders with the Razorpay dashboard and the bank statement before opening again.

**How long it takes:** with 10 lakh members, 10 lakh orders and 10 lakh payouts, on one laptop, a backup took 27 seconds (184 MB) and a restore a little over 2 minutes. Photos were not part of this measurement. They need extra time, depending on how many there are.

**Practise this once before launch, and then every 3 months.** A backup that was never tried is only a hope.

---

## 8. A new version later

1. Try it first on the trial copy, never on the real one.
2. Start a backup: `sudo systemctl start almighty-backup`
3. Put the new version in a **new** folder and build it there. Link both settings files.
4. A change of the tables is a new file in `db/changes/`, such as `0001-new-column.sql`. Make the same change in `db/schema.sql`. Run `sudo npm run db:live`. Changes must also work with the old version, because it is still running.
5. Change the link `current` to the new folder.
6. Restart one after another, so people notice nothing: `almighty-web@3001`, then `3002`, then `3003`, then `almighty-worker`. Do not restart the worker while a payout is being saved.
7. If something is wrong, change the link back to the old folder and restart.

---

## 9. Tests before launch

| Test | Command | Where |
|---|---|---|
| All API tests | `npm run test:api` | Developer's computer |
| Launch rehearsal: limited login, backup, restore, database stops | `npm run test:launch` | Developer's computer |
| Many people together | `npm run test:load`, then `npm run test:together` | A test server as large as the real one. On a laptop everything shares one processor |
| A payout with 10 lakh members | `npm run test:load`, then `npm run test:income-speed` | The same test server |

**Never run these on the real server.** They empty the test database first. They refuse every database that is not the local `almighty_test`.

---

## 10. Trial by the client

On a trial copy with Razorpay **test** keys. Every line needs a yes from the client.

| Who | Try this | Right when |
|---|---|---|
| Super admin | Make an admin who can see only Retail Orders | Nothing else opens |
| Staff | Add a product with 2 flavours and 2 sizes | The shop shows one card |
| Customer | Register, buy, pay | Order and invoice are right |
| Customer and accounts staff | Buy by bank transfer, then confirm it with the bank's reference number | The order is confirmed, and the activity log shows who did it |
| Member | Add a new person on the left side | The person is in that place, as Red |
| New person | Pay ₹8,990 | Becomes Green, and the sponsor sees ₹500 after the week is approved |
| Member | Send KYC with photos from a phone | Staff see it and approve |
| Two admins | Check and approve one weekly payout | The amounts are the same as on paper |
| Super admin | Send a message to all | Every member sees it |
| **3 to 5 real members, not computer experts** | Add a person and find their earnings, **without help** | They manage it alone |

---

## 11. On the opening day

1. The lawyer, the accountant and the client have said yes in writing.
2. Run a backup, then `npm run launch:check`. Nothing says MUST.
3. Make one real order with a small amount, and give the money back in Razorpay.
4. Turn on the monitoring service. Two phone numbers get its alarm.
5. Open for a small group first, then for everybody.
6. Check the first weekly payout by hand for 10 members before approving it.
7. The old system stays as it is until the client says that it can be closed.

# Almighty MLM Portal: System Design

Date: 24 December 2026 · Status: Draft, awaiting review

Based on: [feature-list.md](feature-list.md), [income-rules.md](income-rules.md) and [screen-flows.md](screen-flows.md)

**Planning size (assumption, please confirm):** 10 lakh members, each buying twice a month, with room to grow to 1 crore.

---

## 1. The big picture

```text
   Customer            Member              Admin
      │                  │                   │
  Store website     Member panel        Admin panel
      └──────────────────┼───────────────────┘
                         ↓
               ┌───────────────────┐        ┌──────────────┐
               │  Web application  │ ←───── │  Razorpay    │
               │  (Next.js)        │        │  payments    │
               └─────────┬─────────┘        └──────────────┘
                         ↓
               ┌───────────────────┐        ┌──────────────┐
               │    PostgreSQL     │ ←────→ │   Worker     │
               │    (all data)     │        │ income, jobs │
               └───────────────────┘        └──────┬───────┘
                                                   ↓
               ┌───────────────────┐        ┌──────────────┐
               │   File storage    │        │ SMS / email  │
               │ photos, KYC, PDFs │        └──────────────┘
               └───────────────────┘
```

| Part | What it does |
|---|---|
| **Web application** | Shows all screens and saves what people do. One codebase for the store, member panel and admin panel |
| **PostgreSQL** | The only place where members, orders and money are stored |
| **Worker** | A separate program for slow work: team counts, payouts, statements, messages. A big payout run never slows the website |
| **File storage** | Product photos (public) and KYC photos (private, opened only by their owner or by staff with permission, and logged). During coding, files are kept in a folder on this computer. Before launch they must move to the file service |

**Why one application and not many small services?** A payment, a status change and an income record must be saved together or not at all. That is simple in one application with one database, and difficult when spread over many. The code is still split into clear modules, so a part can be separated later if needed.

---

## 2. Technology

| Need | Choice | Reason |
|---|---|---|
| Website and server | Next.js with TypeScript | As in the PDF |
| Database | PostgreSQL | Decided. Strong for money and reports |
| Background jobs | Worker in TypeScript, with its job list kept in PostgreSQL | No extra system to run. A job is saved together with the data that caused it |
| Payments | Razorpay, including UPI QR | As in the PDF. Razorpay tells us when a payment is complete |
| Files | Object storage in India | Cheap and safe for large numbers of photos |
| Cache (Redis) | Not at the start | Added only when there are several web servers (section 9) |

The member panel is a website designed for phones. A member can add it to the phone's home screen. **Decided: website only, no Play Store app.**

---

## 3. The team tree

### How a place is stored

A **place** in the tree and the **member** in it are stored separately.

- Each place knows the place above it and its side, left or right.
- The database allows only one place for each side of a parent. If two sponsors tap the same empty place together, one succeeds and the other sees "This place was just taken."
- When a Red member's time runs out, the place is kept and becomes empty for a new person.
- Every new place gets a higher number than the place above it. The team count below depends on this.

The PDF suggests storing the full path to the top for each member. We do not do that, because in a very deep tree those paths become too long to store and search well.

### How teams are counted

The simple way is to update every person above a new Green immediately. With many members this fails: **every joining changes the same people at the top**, so all joinings wait in one line.

Our way:

1. When someone becomes Green, one small record is saved. Joining stays fast.
2. The worker adds up new records every minute and updates the counts.
3. For a payout, the worker counts the whole tree again from the bottom to the top in one pass.

**Test result** (counting only, in memory, without database reading and saving):

| Members | Tree shape | Time |
|---|---|---|
| 10 lakh | Normal, 43 levels | 0.07 seconds |
| 10 lakh | One single line, about 10 lakh levels | 0.03 seconds |
| 1 crore | Normal, 51 levels | 0.63 seconds |

On a test tree of 3,000 members, the result matched a slower member-by-member count exactly. The speed of real database requests is in [speed-plan.md](speed-plan.md).

**What members see:** team counts can be up to about one minute old. The screen shows "Updated 1 minute ago". Payouts always use a full, exact count.

---

## 4. From payment to status

```text
Member pays → Razorpay confirms → in ONE database step:
                                    1. order marked paid
                                    2. Red → Orange or Green, if the amount is reached
                                    3. records saved for pairs, sponsor and purchases
                                    4. message added to the job list
```

- If any part fails, nothing is saved, and it is tried again.
- Razorpay may send the same confirmation twice. Its number is saved once, so the second is ignored.
- For a bank transfer, a person confirms the payment instead of Razorpay. The same one step runs. Razorpay is never asked about it.
- If a confirmation never arrives, a job asks Razorpay about unpaid orders every few minutes.
- Stock is reserved when payment starts and released after 30 minutes without payment, or after the days for a bank transfer.
- The payment confirmation time, in Indian time, decides which week and month an order belongs to.

---

## 5. Money

### Rules for every rupee

1. Amounts are stored as whole paise, never as decimals, so there are no rounding surprises.
2. All money movements go into a **ledger**. A record is never changed or deleted. A mistake is corrected with a new record.
3. Every ledger entry has two sides that must be equal. The database refuses it otherwise.
4. Each income has a unique key, for example "pair income, account ALM1234567, week 1". The same key cannot be saved twice, so **running a payout again never pays twice**.

### Weekly payout

| Step | What happens |
|---|---|
| 1. Close the week | No new records can be added to that week. A late payment goes into the next week |
| 2. Count | Left and right Greens for every account |
| 3. Calculate | Carry forward, tail status, Orange time limit (30 days, then the matched pairs are flushed), ₹1,30,000 limit, sponsor income |
| 4. Deduct | TDS, admin charge and nano card |
| 5. Hold | Accounts without approved KYC, and blocked accounts |
| 6. Compare | Totals are checked against the ledger. A difference stops the payout |
| 7. Check and approve | Two different admins |
| 8. Pay | Bank file, then results marked Paid or Failed |

The monthly run is the same, with purchase amounts instead of Green counts, plus bonuses.

### Settings

Every setting is saved with a start date, and old values are kept. Each payout remembers which values it used. Changing ₹1,000 to ₹1,200 today never changes last month's income.

---

## 6. Safety and privacy

| Risk | Protection |
|---|---|
| Someone sees passwords | Passwords are stored scrambled (hashed). Nobody can read them, including admins |
| Password guessing | Locked after 5 wrong tries, and a limit on tries from one connection |
| An admin opens a module without access | Every request is checked on the server, not only hidden in the menu |
| A member looks at someone else's team | The server checks that the person is in the member's own team before showing anything |
| PAN, Aadhaar and bank details leak | Encrypted in the database and shown partly hidden, such as XXXXXX234X |
| The secret key for PAN and bank details is lost | It is kept only in the server's settings. A safe copy must be kept in another place, because without it those details can never be read again |
| Someone makes many false joinings with a link | At most 300 joinings an hour for one member's links, and 100 an hour from one internet connection (suggested) |
| More than 7 accounts on one PAN | Checked and saved in one locked step, so two people joining at the same moment cannot go past 7 |
| Account sold to another person | Members cannot edit their profile. Admin corrections are logged with old and new values |
| Switch login is misused | Separate permission, always logged, and a clear banner on screen. While switched, an admin can view but not buy or change anything (suggested) |
| Someone hides what they did | The audit log can only be added to, never changed |
| Someone breaks into the website itself | The website uses a limited database login. It cannot change tables, turn off a rule, or change the money book and the audit log after saving |
| Someone steals a backup | Every backup file is locked with a key that is not on the backup disk |

**Known weak point:** there are no login codes for members or admins. The system is designed so codes can be turned on later. We recommend turning them on for admins before launch.

---

## 7. When something breaks

| Problem | What happens |
|---|---|
| The web server stops | It restarts by itself. No data is lost, because data is only in PostgreSQL |
| The worker stops during a payout | Nothing is paid. The run starts again safely |
| Razorpay is down | Members see "Payment is not available now". Everything else works |
| The database server fails | A new one is started from backup. With continuous backup, at most a few minutes are lost |
| Someone deletes data by mistake | The database can be restored to a chosen minute |

- Full backup every day plus continuous backup of changes, stored in a different place from the server.
- A restore is tested before launch and then every 3 months. A backup that was never tested cannot be trusted.
- `/api/health` tells the monitoring service when the site or database is down, the worker has stopped, a job such as a payout keeps failing, messages wait too long, the disk is almost full, or the last backup is old. See [launch-guide.md](launch-guide.md).

---

## 8. Three separate copies of the system

| Copy | Used for |
|---|---|
| **Development** | Developers build here with sample data |
| **Testing** | The client tries new features here with test payments |
| **Live** | Real members and real money |

Real member data is never copied to Development or Testing.

---

## 9. Growing step by step

At 10 lakh members with 2 purchases each per month, there is **less than 1 order per second** on average, and about 15 per second at a peak 20 times higher. PostgreSQL can handle this on one good server. The difficult part is the tree, and section 3 solves it.

| Stage | When | Setup |
|---|---|---|
| **1. Launch** | Up to about 1 lakh members | 1 server for web and worker, 1 separate managed PostgreSQL with backups |
| **2. Growth** | About 1 to 10 lakh | 2 or more web servers behind a load balancer, separate worker server, a read copy of the database for reports, Redis |
| **3. Large** | Above 10 lakh | A bigger database server, large tables split by month, more workers |

The member numbers are planning guides. We move to the next stage when real measurements show the need, not by member count alone. The application code does not need to be rebuilt between stages.

**One change from the PDF:** the PDF puts the application and database on the same VPS. We suggest a separate managed database from the first day, so a problem on the web server cannot damage the money records. Everything stays in India.

---

## 10. Code modules

| Module | Responsible for |
|---|---|
| Accounts | Login, member IDs, admins, roles, 7-account limits |
| Tree | Places, sides, teams, counts |
| Store | Products, cart, orders, stock |
| Payments | Razorpay, UPI QR, confirmations |
| Income engine | All rules in income-rules.md. No screen can calculate income |
| Payouts | Runs, approval, ledger, bank file, statements |
| KYC and files | Documents, approval, private files |
| Content and support | CMS, news, blog, newsletter, photo and video gallery, tickets, notifications. A message to all members is saved once and shown to everybody, so lakhs of copies are not needed |
| Settings and audit | Master settings with dates, audit log |

Every example in income-rules.md becomes an automatic test. The income engine cannot go live if one of them fails.

---

## 11. Points to confirm

| # | Question | Used in this design |
|---|---|---|
| 1 | Is a phone-friendly website enough, or is a Play Store app also needed? | **Decided:** website is enough |
| 2 | How many members are expected in the first year? | Built for 10 lakh, starting at stage 1 |
| 3 | Is a separate managed database acceptable instead of one VPS? | Yes |

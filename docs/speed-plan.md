# Almighty MLM Portal: Speed Plan

Date: 25 December 2026 · Status: Draft

This document says how fast each API must be, what can make a big system slow, and what we do about it.

Based on: [api-list.md](api-list.md), [system-design.md](system-design.md) and [database-design.md](database-design.md)

---

## 1. Speed limits for every API

Time is counted on the server. The person's own internet adds a little more. At least 95 of every 100 requests must be inside the limit.

| Kind of API | Examples | Limit |
|---|---|---|
| Open something small | Home, my tree, one order | 0.3 seconds |
| Lists and search | Team list, products, member search | 0.5 seconds |
| Save something | Add member, cart, address | 0.8 seconds |
| Log in | All logins | 1 second |
| Start a payment | Place an order (Razorpay also takes time) | 3 seconds |
| Dashboard and small reports | Admin dashboard | 1 second |
| Reports | One page of a report with its totals | 1 second |
| Very big work | Payout preparation | Runs in the background |
| Download for Excel | A report with lakhs of lines | Starts at once and is sent part by part while it is made |

If an API is slower than its limit, that part is not finished.

---

## 2. What we tested

We filled a test database with **10 lakh members, 10 lakh orders, 10 lakh income records and about 10 lakh payouts** (made-up data), and measured the heaviest database requests.

| Request | Before | After the fix |
|---|---|---|
| **Team list of a leader with 5 lakh people** | **10.6 seconds** | **0.001 seconds** |
| Team list, only Red members, page 100 | 9.8 seconds | 0.002 seconds |
| Admin searches a member by name | 0.59 seconds | 0.005 seconds |
| Sales total of the month | 0.16 seconds | 0.05 seconds |
| Count of all members by type | 0.18 seconds | 0.19 seconds (saved and reused for 1 minute) |
| Log in: find the account | under 0.001 seconds | no fix needed |
| My tree, 3 levels with counts | 0.001 seconds | no fix needed |
| My orders, my payouts, my income | under 0.001 seconds | no fix needed |

**What was wrong:** to show 50 people, the database first collected all 5 lakh.

**The fix:** every place now gets a number in team order, like seat numbers in a cinema. A leader's whole team sits in one row of seats, so the database goes directly to the first 50.

### Many people at the same time

| People sending requests without a pause | Requests per second | Usual time | 95 of 100 were under | Errors |
|---|---|---|---|---|
| 50 | about 6,800 | 0.006 seconds | 0.016 seconds | 0 |
| 200 | about 6,800 | 0.027 seconds | 0.043 seconds | 0 |
| 1,000 | about 6,800 | 0.14 seconds | 0.19 seconds | 0 |

**Is that enough?** Suppose 1 lakh members open the panel in the same hour, and each one makes 20 requests. That is about 560 requests per second. The test handled about 12 times more.

### What these tests do not prove

- They measured the **database part only**. The APIs of parts 1, 2 and 3 have been measured completely (below).
- They ran on a laptop, with the test program on the same machine. The real server will give different numbers.
- The many-people test was only for **viewing**, not for saving or payments. Joining was measured later (below).
- A full payout run was timed later, in parts 5 and 6 below.

### Part 1 APIs, measured completely

With 2 lakh saved logins and 3 lakh activity log entries, 50 people at once without a pause:

| API | 95 of 100 were under | Limit |
|---|---|---|
| Who is logged in | 0.07 seconds | 0.3 seconds |
| List of admins | 0.06 seconds | 0.5 seconds |
| Income settings | 0.07 seconds | 0.3 seconds |
| Activity log | 0.05 seconds | 0.5 seconds |
| Log in | 0.95 seconds | 1 second |

### Part 2 APIs, measured completely with 10 lakh members

50 people at once without a pause, on this laptop:

| API | 95 of 100 were under | Limit |
|---|---|---|
| My profile | 0.2 seconds | 0.3 seconds |
| My tree, and a person deep in a huge team | 0.1 seconds | 0.5 seconds |
| Next empty place | 0.07 seconds | 0.3 seconds |
| Team list of a leader with 10 lakh people | 0.09 seconds | 0.5 seconds |
| Search in a team by name or member ID | 0.1 seconds | 0.5 seconds |
| Admin member list, search, details and tree | 0.1 seconds | 0.3 to 0.5 seconds |
| **Join, 25 people at once** | 0.45 seconds | 0.8 seconds |
| **Join, 50 people at once** | **1.03 seconds, over the limit** | 0.8 seconds |

- **Joining** handled about 80 new people per second, with no errors. That is about 2.8 lakh people in an hour. Most of the time is the safe locking of the one-time password, so a server with more processor cores is faster. Measure it again on the real server.
- **A slow search was found and fixed.** Searching a common name in a small team took 0.8 seconds, and more than 4 seconds with 50 people. Now it takes 0.004 and 0.05 seconds.
- **Measured again after the API list was made shorter,** with 10 lakh members. The joined APIs are still inside their limits. The team list of a leader with 10 lakh people took 0.07 seconds, and the team search about 0.1 seconds.
- **A second slow search was found and fixed.** When 50 admins searched a very common name (50,000 people have it), it took 1.15 seconds. Now the newest 5,000 people are checked first, and it takes 0.08 seconds. The results are exactly the same.

### Part 3 APIs, measured completely with 50,000 products and 3 lakh customers

50 people at once without a pause, on this laptop. There were no errors.

| API | 95 of 100 were under | Limit |
|---|---|---|
| Shop home | 0.06 seconds | 0.3 seconds |
| Product list, search, filters and sorting | 0.09 seconds | 0.5 seconds |
| One product | 0.06 seconds | 0.3 seconds |
| Small product photo | 0.05 seconds | 0.3 seconds |
| Cart and addresses | 0.06 seconds | 0.3 seconds |
| Put in cart | 0.12 seconds | 0.8 seconds |
| Save in wishlist | 0.09 seconds | 0.8 seconds |
| Admin: product list, search and low stock | 0.15 seconds | 0.5 seconds |
| Admin: customer list and search | 0.08 seconds | 0.3 to 0.5 seconds |
| Admin: change stock | 0.1 seconds | 0.8 seconds |

Sending one large photo and making it small took about 0.14 seconds. Many photos sent at the same moment were not measured.

**Measured again with flavours and sizes (25 December 2026).** 10,000 of the 50,000 products were sizes of 2,000 products, with 50 people at once:

| API | 95 of 100 were under | Limit |
|---|---|---|
| Shop home | 0.12 seconds | 0.3 seconds |
| Product list, search, filters and sorting | 0.21 seconds | 0.5 seconds |
| One product, with or without sizes | 0.11 seconds | 0.3 seconds |
| Cart | 0.08 seconds | 0.3 seconds |
| Put in cart | 0.13 seconds | 0.5 seconds |
| Admin: product list, search and low stock | 0.19 seconds | 0.5 seconds |

Showing one card for each product made one search slow at first: a common word with the cheapest first took 0.49 seconds. It now takes 0.12 seconds or less.

### Part 4 result: orders and payment

10 lakh members and 10 lakh orders, 50 people at once without a pause, on this laptop. There were no errors.

| API | 95 of 100 were under | Limit |
|---|---|---|
| My orders | 0.07 seconds | 0.5 seconds |
| One order | 0.09 seconds | 0.3 seconds |
| Checkout summary | 0.1 seconds | 0.3 seconds |
| Staff: order lists, filters and searches | 0.14 seconds | 0.5 seconds |
| Staff: one order | 0.08 seconds | 0.3 seconds |
| Invoice list | 0.14 seconds | 0.5 seconds |
| Invoice to print | 0.08 seconds | 0.5 seconds |
| Return and refund lists | 0.06 seconds | 0.5 seconds |
| Place an order | 0.24 seconds | 3 seconds, because Razorpay is asked |
| Payment arrives, different products | 0.26 seconds | 0.8 seconds |
| 500 Red members pay for the **same product** together | 0.52 seconds | 0.8 seconds |

In the last test all 500 became Green, and the stock was exact. The slowest single payment took 3.2 seconds. The buyer's money is safe in such a case, because Razorpay sends its message again if we do not answer.

- Two staff lists were slow at first: "not paid" and "all joining orders" took about 3 seconds. Two small indexes fixed them, to about 0.07 seconds.
- The list of newest member orders took 0.52 seconds when lakhs of retail orders stood together in the test data. With both kinds mixed, as in real life, it takes 0.08 seconds.
- These times are with a **pretend Razorpay** on the same computer. The real one is on the internet, so placing an order will take longer.

### Part 5 result: income calculation

10 lakh members on this laptop. There were no errors.

| Work in the background | Time |
|---|---|
| A week with 50,000 new Greens | 22 seconds |
| A month with 10 lakh purchases, and saving the approved week | 71 seconds |
| Saving levels and carry forward after approval | 10 seconds |
| Counting all teams for the pages, with this month's purchases | 7 seconds |

The website stays usable during the calculation: 95 of 100 Home pages opened in 0.06 seconds, and the slowest took 0.6 seconds. The month used about 670 MB of memory.

| API, 50 people at once | 95 of 100 were under | Limit |
|---|---|---|
| Home | 0.16 seconds | 0.3 seconds |
| My earnings, one month | 0.07 seconds | 0.3 seconds |
| Every entry of one income | 0.06 seconds | 0.5 seconds |

### Part 6 result: KYC and payouts

10 lakh members on this laptop. The largest payout list had 4.7 lakh people. There were no errors.

| Work in the background | Time |
|---|---|
| A week with 50,000 new Greens, with its payout list of 74,599 people | 30 seconds |
| Saving that week, then a month with 10 lakh purchases and a payout list of 4.7 lakh people | 161 seconds |
| Saving the approved month in the money book | 79 seconds |

These times replace the first three of part 5, because the payout list and the money book are now included. During this work, 95 of 100 Home pages still opened in 0.05 seconds, and the slowest took 0.5 seconds. The month used about 710 MB of memory.

**Measured again after the client update (25 December 2026).** Orange sponsors now get the ₹500 too, so the week paid 87,790 people instead of 74,599:

| Work in the background | Time |
|---|---|
| The week with its payout list | 33 seconds |
| Saving that week, then the month with its payout list | 180 seconds |
| Saving the approved month in the money book | 80 seconds |

With 50 people at once, 95 of 100 Home pages took 0.16 seconds, and the earnings pages 0.07 seconds or less. When other programs were working on the same laptop, Home took 0.29 seconds, which is just inside the limit of 0.3. So it must be measured again on the real server.

| Work of staff | Time | Limit |
|---|---|---|
| Make a bank file for 10,000 people | 1.0 seconds | 5 seconds |
| Mark a whole file of 10,000 as paid | 1.6 seconds | 5 seconds |
| 500 people, each with their own result | 0.3 seconds | 1.5 seconds |

| API, many people at once | 95 of 100 were under | Limit |
|---|---|---|
| My payouts | 0.15 seconds | 0.3 seconds |
| My KYC | 0.08 seconds | 0.3 seconds |
| Monthly statement | 0.16 seconds | 0.5 seconds |
| One payout list with totals (5 staff at once) | 0.47 seconds | 1 second |
| Other staff lists and search | 0.02 seconds | 0.5 seconds |

**The test found one real problem.** Saving a very large approved payout did not finish, because the database chose a slow way to read lakhs of new rows. Now it gets the exact list of rows, and it finishes.

### Part 7 result: content, support and reports

10 lakh members and 10 lakh orders on this laptop. There were no errors. Run it again with `npm run test:report-speed` (after `npm run test:load`).

| Work of staff | Time | Limit |
|---|---|---|
| Dashboard, counted again (once in a minute) | 0.7 seconds | 1 second |
| Sales report of a whole year, 10 lakh orders | 0.65 seconds | 1 second |
| GST report of 100 days, first page with totals | 0.2 seconds | 1 second |
| All other reports, first page | under 0.1 seconds | 1 second |
| Download 10 lakh members for Excel (117 MB) | 25 seconds | 60 seconds |
| Download the GST report, 4.3 lakh lines | 5 seconds | 60 seconds |

The next APIs were measured while somebody downloaded the list of 10 lakh members.

| API, many people at once | 95 of 100 were under | Limit |
|---|---|---|
| My messages | 0.24 seconds | 0.3 seconds |
| My tickets | 0.11 seconds | 0.3 seconds |
| Company contact, pages and news | 0.12 seconds | 0.3 seconds |
| Staff: tickets, dashboard, next page of a report | 0.06 seconds | 0.5 to 1 second |

| Work in the background | Time |
|---|---|
| One message, from the change until the member can see it | about 0.5 seconds |
| Payout messages for 96,000 people | 13 seconds |
| Checking all 10 lakh members for the purchase reminder | 9 seconds |

The first measurement of the yearly sales report was 1.05 seconds, a little over the limit. The day of each order is now worked out in a simpler way.

Excel opens at most about 10.4 lakh lines in one sheet. For a longer list, choose fewer days.

### Part 8 result: many people doing different things together

10 lakh members on this laptop. Each person taps, waits 3 to 7 seconds as a real person does, and taps again: home, tree, shop, cart, order, payment, log in, join, and staff lists. The worker counted all teams at the same time.

| People at the same moment | Taps each second | Usual time | 95 of 100 were under | Errors |
|---|---|---|---|---|
| 1,000 | 174 | 0.01 seconds | **0.1 seconds or less, for every API** | 0 |
| 2,000 | 319 | 0.02 to 0.1 seconds | 0.1 to 0.8 seconds in most seconds, but **up to 2.4 seconds while the worker counts** | 0 |

**What this means:** 1,000 people at the same moment is about 6 lakh taps in one hour. That works very well. With 2,000 the laptop is full, because the website, the database, the worker and the 2,000 pretend people all share it. On the real servers they do not. The time then goes to the web framework, not to one slow request, so the answer is more website processes. This must be measured again on the real server.

**Nothing was lost or counted twice.** 1,039 orders were paid while 296 people joined, and every payment message was sent twice. The result: 1,039 invoices, 1,039 pieces taken from the stock, and no place in the tree used twice.

**Two things were made better because of this test:**

- The team count uses only one processor core of the database now. It takes 9 seconds instead of 5, but the worst moment for visitors went from 1.6 to 0.9 seconds.
- The check "who is logged in", which every request needs, is prepared once and used again.

**Backup and restore with 10 lakh members, 10 lakh orders and 10 lakh payouts, without photos:**

| Work | Time | Size |
|---|---|---|
| Backup, locked and checked | 27 seconds | 184 MB (the database is 3.7 GB) |
| Restore into an empty database, with the money book check | 129 seconds | |

The pretend members have no real PAN, so the last check (is `DATA_KEY` right?) can only be tested with the smaller rehearsal, `npm run test:launch`. It passes there.

---

## 3. What can make a big system slow, and our answer

| Problem | Our answer |
|---|---|
| Asking for lakhs of rows | Lists always come 50 at a time |
| Searching without an index | Every list and search is tested with 10 lakh members |
| Counting the team again and again | Counts are saved every minute and read from there |
| Everyone joining updates the same leader | Joining only saves one small record. The worker counts later |
| Big reports block other people | A download reads 5,000 lines at a time and holds nothing between the parts |
| Payout day: payout work and visitors together | The worker is separate from the website |
| Payout day: thousands log in together | See below |
| One slow request holds everything | A database request is stopped after 5 seconds |
| Razorpay or SMS is slow | We do not hold the database while waiting. SMS is sent by the worker |
| Same settings read every time | Income settings, categories and page text are kept in memory for a short time |
| Someone sends thousands of requests | Too many tries from one person are slowed down |
| Heavy product photos | Small photo sizes, sent from a separate file service close to the user |

### Login needs special care

Checking a password safely is slow on purpose, so a thief cannot try millions of passwords. We use Argon2id, a method recommended for passwords. One check takes about 0.03 seconds.

On this laptop the real login API handled **about 90 logins per second**. With 50 people logging in again and again without a pause, 95 of 100 logins finished in 0.95 seconds. That is only just inside the 1-second limit, so logins must be measured again on the real server.

If 1 lakh members log in within one hour, that is about 28 logins per second.

- Members stay logged in, so they do not log in on every visit.
- Password checks run beside other work and do not stop it.
- Before a big payout day, more web servers can be added.

---

## 4. Team list: how fresh is it?

| Page | Fresh? |
|---|---|
| My tree | A new person shows immediately. The counts can be about 1 minute old |
| My direct members | Immediately |
| Full team list | Up to about 10 minutes old for new people, or about 20 minutes with 10 lakh members. The page shows the time of the last update |

With 10 lakh members, counting the teams took about 9 seconds, and counting with renumbering took about 20 seconds. Both run in the background. After a long job the worker rests longer, so the website is not slowed down. Permission to see someone is always checked live, never from this list.

---

## 5. How we keep it fast

1. **After each part of coding,** its APIs are tested with 10 lakh members against the limits above.
2. **Before launch,** a full test on a server like the real one: viewing, logins, joinings and orders together, during a payout run.
3. **After launch,** every API's time is recorded. We get an alert when one goes above its limit.
4. **Servers are added when the measurements show the need.** The stages are in system-design.md, section 9.

---

## 6. Run the speed test again

It uses only the local test database, and empties it first.

```powershell
npm run test:load
```

```powershell
npm run test:speed
```

The shop test makes its own data, so it needs nothing before it:

```powershell
npm run test:shop-speed
```

The order test needs the 10 lakh members, so run `npm run test:load` before it:

```powershell
npm run test:order-speed
```

The income test needs them too. Run `npm run test:load` again, then:

```powershell
npm run test:income-speed
```

The payout test uses the week and month that the income test made, so run it straight after:

```powershell
npm run test:payout-speed
```

The test with many people together needs the 10 lakh members too. Run `npm run test:load` again, then:

```powershell
npm run test:together
```

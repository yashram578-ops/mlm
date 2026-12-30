# Almighty MLM Portal: Coding Plan

Date: 25 December 2026 · Status: Draft

This document shows what is built first, what comes next, and how you check each part.

Test results from A to Z: [test-report.md](test-report.md)

Based on: [feature-list.md](feature-list.md), [income-rules.md](income-rules.md), [screen-flows.md](screen-flows.md), [system-design.md](system-design.md) and [database-design.md](database-design.md)

---

## 1. The idea

Think of building a house: first the foundation, then the walls, then the rooms. Painting comes last.

**Decided: all APIs (backend) are made first, part by part. The pages (frontend) come after that.** Until the pages exist, each part is checked by automatic tests on the real server. The first three pages are made now, see [frontend-structure.md](frontend-structure.md).

We build in **8 parts**. After each part you see the test results. When its pages are ready, you open the website, try it, and say yes or no. The next part starts only after your yes, so a mistake is found early.

**Screen designs come before the pages (Requested).** First the words of all 133 pages are written: [content-1-pages.md](content-1-pages.md). After your yes, the design is made in Figma from them. Then the pages are coded from the design.

---

## 2. The 8 parts

| Part | What is built | How you check it |
|---|---|---|
| **1. Base** | Project setup, database, login, admins with limited access, settings, activity log | Create an admin who can see only Retail Orders. Log in as that admin. Nothing else should open |
| **2. Members and tree** | Add a member, left and right tree, Red status, 7-account limit, team list | Add 10 people. Try to add an 8th account on one PAN. It should be refused |
| **3. Products and store** | Products with MRP and DP, stock, shop pages, cart, customer accounts | Add a product and find it in the shop. A customer should see MRP only |
| **4. Orders and payment** | Checkout, Razorpay and UPI QR, separate retail and member orders, delivery status, invoices, retail returns | Make a test payment. A Red member who pays ₹8,990 should become Green |
| **5. Income calculation** | Sponsor, pairs, weekly limit, repurchase, levels, nano card, bonuses | Every example in income-rules.md must give the same answer |
| **6. KYC and payouts** | KYC approval, payout lists, two-admin approval, TDS, bank file, statements | Run a sample week. One admin checks and a different admin approves |
| **7. Website content, support and reports** | CMS, tickets, notifications, SMS and email, reports, dashboard | Change a banner, answer a ticket, download a report |
| **8. Testing and launch** | Many-people test, security check, backup test, client trial, going live | The client uses it with sample data and signs off |

---

### Progress

| Part | APIs | Pages |
|---|---|---|
| 1. Base | Done: 21 of 21, 21 tests pass | Not started |
| 2. Members and tree | Done: 17 of 17, 21 tests pass | Not started |
| 3. Products and store | Done: 27 of 27, 15 tests pass | Not started |
| 4. Orders and payment | Done: 18 of 18, 23 tests pass | Not started |
| 5. Income calculation | Done: 2 of 2, 11 tests pass | Not started |
| 6. KYC and payouts | Done: 13 of 13, 11 tests pass | Not started |
| 7. Content, support and reports | Done: 17 of 17, 22 tests pass | Not started |
| 8. Testing and launch | Done: 1 of 1, 12 tests pass. The client trial and going live come after the pages | Not started |

The API list was made shorter: from 160 to 114 APIs, with no feature removed. The client update added 1, and confirming a bank payment added 1, so there are now 116.

### Client update of 25 December 2026

| Client's point | What was done | Part |
|---|---|---|
| Orange sponsor gets ₹500 | The rule was changed. Before, the money was held until the sponsor became Green | 5 |
| Orange pairs: 30 days, then flushed | The rule was changed. Before, the earlier people were removed, and new ones waited | 5 |
| Newsletter and blog | Added | 7 |
| Super admin message to all members | Added | 7 |
| Welcome letter | It was there. Now it also says it is a proof of membership | 6 |
| Payout receipt | Added | 6 |
| Photo and video gallery | Added | 7 |
| Flavours and sizes | Added in products, shop, cart, orders and invoices | 3 |

### Old admin panel, 29 December 2026

Six items that the old panel had were added: income details report, bank payment confirmed by hand, the company's bank accounts, admin charge, net amount and growth on the dashboard, and slogan, browser icon and Google map. They have their own tests in `tests/part9.test.ts`.

Part 4 was tested with a **pretend Razorpay** on this computer. It must be tried again with the client's Razorpay test account.

Part 2 also made the background **worker** (`npm run worker`). It counts the teams every minute, updates the team list every 10 minutes, and blocks Red members whose days are over. Part 4 added two more jobs: cancel orders that are not paid, and ask Razorpay about waiting payments. Part 5 added the income calculation of every week and month.

Part 6 added the payout list to the same job: the ₹500 nano card deduction, TDS, and holding money until KYC. Part 7 added the messages and reminders. They run beside the other jobs, so an order message does not wait for a long income calculation.

Part 8 made everything for a safe launch, except the parts that need the pages, the client or the real server:

| Ready | Still to do |
|---|---|
| Health API, and a security test of every API | Client trial, with the pages |
| Backup, restore, and a test that both are exactly the same | Practise the restore once on the real server |
| Limited database login, live setup, and changes later | Many-people test and payout on a server like the real one |
| Launch check (`npm run launch:check`) and [launch guide](launch-guide.md) | Values and accounts from the client |
| Files for nginx and the services in `deploy/` | They were not tried yet, because there is no server |

Part 7 was tested with a **pretend SMS and email company** on this computer. The real one must be chosen by the client, connected and tried.

---

## 3. Why this order

- **Tree before orders:** a payment changes a member's status, so the member must exist first.
- **Orders before income:** income is calculated from paid orders.
- **Income before payouts:** we first prove the amounts are right, then build the pages that pay them.
- **Reports near the end:** reports need orders, income and payouts to show.

---

## 4. What we need from the client, and when

Coding can start without these. Each one is needed by the time its part begins. Until then we use sample values, marked clearly as samples.

| Before part | Needed |
|---|---|
| **2** | Days a Red place is kept; whose name the first account at the top of the tree will have |
| **3** | Product list with photos, MRP, DP and GST; logo |
| **4** | Razorpay account (test mode is enough at first), delivery charges, Orange minimum amount, the pincode list of India (fills city, state and area) |
| **5** | Weekly closing day, monthly minimum for each level, Crown Diamond %, bonus amounts and conditions, team rating bands |
| **6** | TDS rate from the accountant, the bank's file format |
| **7** | SMS and email service, page text, Hindi and Gujarati translations checked by a person |
| **8** | Domain name, server and database accounts |

**Ask for these three now, and have the answers before part 5:** the lawyer's review, the accountant's cost check, and written approval of the rules. An answer such as "members must be allowed to return products" would change the income calculation, and that is much cheaper to change before it is built.

Passwords and secret keys must not be sent in chat. They are typed directly into the server's settings.

---

## 5. Rules while coding

1. **The live old system is never touched.** No old data is used.
2. **Only made-up names and test payments** are used until launch.
3. **Every income example becomes an automatic test.** If one fails, the income part cannot go live.
4. **Every change is saved in history (Git),** so we can go back.
5. **Three separate copies:** one for building, one for the client to try, and one real.
6. **You approve each part** before the next one starts.

---

## 6. Tests that must pass before launch

- Two people take the same empty place at the same moment: only one gets it.
- Accounts 7 and 8 on one PAN are created together: only one is saved.
- The same payment message arrives twice: the order is counted once.
- A payout stops halfway and is run again: nobody is paid twice.
- The website's login of the database is refused when it tries to change the money book or turn off a rule.
- Every API is refused for every kind of person who may not use it.
- A full weekly payout is run with 10 lakh sample members on a server like the real one.
- Every API is inside its limit in [speed-plan.md](speed-plan.md), with 10 lakh members and many people at once.
- A backup is restored, and the money book still balances.
- The main pages are tried on a cheap Android phone with slow internet.
- A few real members, not computer experts, try to add a person and check their earnings without help.

---

## 7. Time and cost

The PDF's 500 hours and 60 days covered only the PDF's features, and 80 of those hours were for design. The list now has more features. Agree the extra time and cost with the client before work starts.

---

## 8. Which feature is in which part

All 174 features are placed in one part.

| Part | Features |
|---|---|
| **1** | A2.1–A2.7, A5.6, A13.1–A13.11, A17.1–A17.3, B1.1–B1.3 |
| **2** | A5.1–A5.5, A5.7, B2.4, B4.1–B4.4, B5.1–B5.3, B6.1–B6.6, B10.1, D3.2 |
| **3** | A3.1–A3.3, A8.1–A8.6, C1.1, C2.1–C2.2, C3.1, C3.3, C4.1, C6.1–C6.3 |
| **4** | A4.1–A4.4, A6.1–A6.4, A10.1–A10.2, A10.4, A11.1, A14.1–A14.5, B3.1–B3.4, B9.2–B9.3, C4.2, C5.1–C5.4, C7.1, C7.3 |
| **5** | B2.1–B2.3, B7.1–B7.6, B9.1, B9.4, D1.1–D1.5 |
| **6** | A7.1–A7.5, A9.1–A9.8, A11.2–A11.3, B8.1–B8.4, B10.2–B10.5, D3.1 |
| **7** | A1.1–A1.5, A12.1–A12.6, A15.1–A15.11, A16.1–A16.3, B2.5, B11.1, B12.1–B12.3, C1.2–C1.5, C3.2, D2.1–D2.3 |
| **8** | D3.3 |

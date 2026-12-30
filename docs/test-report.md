# Almighty MLM Portal: Test Report, A to Z

Date: 29 December 2026 · Status: All APIs tested. The first 3 admin pages are made and tested in the browser: 45 page tests in the Excel file, sheet "Page tests".

This report shows what we made, in which order, what we tested, what failed, how it was fixed, and how long it took. The test names, results and times in part 4, and the checks in part 5, come from a fresh run of today.

---

## 1. The result on one page

| What | Number |
|---|---|
| Features | 174 |
| Main flows | 7 |
| Screens planned | 50 |
| Database tables | 71 |
| APIs | 116 |
| Background jobs | 11 |
| **API test cases** | **153: 153 pass, 0 fail** |
| **Database checks** | **77: 77 pass, 0 fail** |
| **Flows, from the first click to the end** | **115: 115 pass, 0 fail** |
| Time for the API tests and database checks, with backup and restore | 94 seconds |

One test case often checks many things. For example, test 8.10 sends strange details to almost every API.

### Update of 29 December 2026: six items of the old admin panel

Everything was run again. **153 of 153 API test cases, 115 of 115 flows (318 steps) and 77 of 77 database checks pass**, also with backup and restore. The large tree test has 9,63,792 right and 0 wrong. All 116 APIs were used in the flows.

| New item | What was tried |
|---|---|
| Bank payment confirmed by hand | Two or three taps at the same moment count once. Refused: wrong password, no permission, wrong amount, a bank number that was used before. Also: money that comes too late, a blocked member, and a shop without Razorpay |
| Company bank accounts | Wrong number or IFSC, the same account twice, turned off, shown to buyers or not |
| Admin charge | 5% of ₹4,000 is ₹200. Nothing is taken from held money. Receipt, statement, reports and the money book agree |
| Income details | Every income once, the same total as the income report, filters, and the file for Excel |
| Net amount and growth | The same numbers as counted straight from the database |
| Slogan, icon, map | Only real Google Maps links are accepted |

| Speed with 2 lakh members and 17.6 lakh incomes | Time | Limit |
|---|---|---|
| Income details, first page with the total | 0.03 seconds | 1 second |
| Income details of one member | 0.01 seconds | 1 second |
| Dashboard, counted again | 0.46 seconds | 1 second |
| File with 1.2 lakh lines | 1.4 seconds | 30 seconds |

**Found and fixed on this day:**

- One filter of the new report was slow (1.5 seconds). It now takes 0.05 seconds.
- One older income test failed only because of the date of that day. The test was corrected. The income calculation itself was right.

The change of the tables is in `db/changes/0002-old-admin-items.sql`. It was tried on the old tables: the result is the same as a new database.

### Update of 28 December 2026

Four small gaps were closed, with no new API. Everything was run again: **139 of 139 API test cases and 77 of 77 database checks pass**, also with backup and restore. The large tree test has 9,63,386 right and 0 wrong. The numbers in the rest of this report are from 25 December.

| Change | New or changed test |
|---|---|
| Nobody is added without the tick "I agree". The time and who ticked it are saved | New: nobody is added without the tick "I agree", and it is saved who ticked it |
| Staff can correct the name, mobile number and email of a shop customer | New: staff correct the name, mobile number and email of a customer |
| The customer gets a message when a return is approved or rejected | New: a customer hears when a return is approved or rejected |
| A banner can have a second line | Added to test 7.2 |

The change of the tables is in `db/changes/0001-agreement-returns-banners.sql`. It was tried on the old tables: the result is the same as a new database.

### All flows, 28 December 2026

**109 of 109 flows passed, with 291 steps. All 115 APIs were used.** The list with every step is in [almighty-flows-test.xlsx](almighty-flows-test.xlsx).

| Section | Flows | Steps |
|---|---|---|
| Online store | 20 | 51 |
| Member portal | 30 | 78 |
| Super admin | 46 | 137 |
| Background jobs | 13 | 25 |

One small thing was added: `GET /api/member/home` now also gives the list of all 11 levels, because the page "My level" shows them. After that the 139 API test cases, the 77 database checks, backup and restore, and the large tree test passed again.

Run it again with `npm run test:flows`. It takes about one minute and empties the test database first.

---

## 2. What we did, step by step

| Step | What we did | Result |
|---|---|---|
| A | Read the client's PDF | We knew what the client wants |
| B | Wrote the feature list | 174 features now |
| C | Decided the income rules, with examples | Every example became a test |
| D | Made the screen flows | 7 flows |
| E | System design | How the parts work together |
| F | Database design | 71 tables now, with 77 checks |
| G | Installed PostgreSQL | The database runs on this computer |
| H | Tried the database with 10 lakh made-up members | One very slow request found and fixed, before coding |
| I | Made the API list | From 160 down to 116, with no feature removed |
| J | Coded and tested the APIs in 8 parts | See the next table |
| K | Added the client's changes of 25 December | Rules, tables, APIs and tests changed |
| L | Security, many people, backup and restore | See parts 7 and 8 |

### Step J in detail

"Time" is from your message until my report. It includes coding, testing, fixing and the documents.

| Part | APIs | Test cases | First count | After fixing | Time |
|---|---|---|---|---|---|
| 1. Base | 21 | 21 | 0 of 21 passed | All pass | 10 minutes |
| 2. Members and tree | 17 | 21 | 31 of 42 passed | All pass | 19 minutes |
| 3. Products and store | 27 | 15 | All passed | All pass | 16 minutes |
| 4. Orders and payment | 17 | 23 | 21 of 23 passed | All pass | 24 minutes |
| 5. Income calculation | 2 | 11 | 8 of 10 passed | All pass | 22 minutes |
| 6. KYC and payouts | 13 | 11 | 10 of 11 passed | All pass | 39 minutes |
| 7. Content, support, reports | 17 | 22 | 12 of 17 passed | All pass | 29 minutes |
| Client's changes | in the parts above | in the parts above | 14 of 15, and 43 of 44 | All pass | 47 minutes |
| 8. Testing and launch | 1 | 12 | 0 of 12 passed | All pass | 44 minutes |
| **Total** | **115** | **136** | | **136 of 136 pass** | **about 4 hours 10 minutes** |

- "First count" is the first complete count that was saved. In part 2 the tests of part 1 ran too, so it says 42.
- The numbers of APIs and test cases are today's numbers. Some tests were added later by the client's changes.
- **This is not the time of the whole project.** Pages, the client's trial, the real server and real payments are still to come.

---

## 3. Which flow is tested by which test

| Flow | Test cases (see part 4) |
|---|---|
| 1. A new person joins | 2.2, 2.4, 2.6, 2.8, 2.9, 2.12, 4.7 |
| 2. A member buys products | 3.7, 3.11, 4.2, 4.8, 4.10, 4.12, 4.14, 4.15 |
| 3. A member adds a new person | 2.5, 2.6, 2.7, 2.10, 4.9 |
| 4. A member checks earnings and gets paid | 5.8, 5.9, 5.10, 6.2, 6.9 |
| 5. Staff handle orders | 4.17, 4.18, 4.19, 4.20 |
| 6. The weekly payout | 5.5, 5.6, 5.7, 6.3, 6.4, 6.5, 6.6, 6.7, 6.10 |
| 7. The super admin creates a new admin | 1.5, 1.7, 1.8, 1.9, 8.6 |

The flows were tested through the APIs. Nobody has tapped through them on a screen yet, because there are no pages.

---

## 4. All 136 API test cases

"Failed earlier?" says if this test failed at least once in the saved runs while we were building. **70 of 136 did.** Most of them failed together for one shared reason, so this does not mean 70 faults. Part 6 of this report shows the real faults.

### Part 1. Base: login, admins, settings (21 test cases)

| No. | Test case | Now | Time | Failed earlier? |
|---|---|---|---|---|
| 1.1 | A one-time password opens nothing until a new one is set | Pass | 0.22 s | Yes, now fixed |
| 1.2 | Weak passwords are refused | Pass | 0.13 s | Yes, now fixed |
| 1.3 | Set own password, then the old one stops working | Pass | 0.14 s | Yes, now fixed |
| 1.4 | Nobody gets in without logging in | Pass | 0.05 s | Yes, now fixed |
| 1.5 | An admin sees only the allowed modules | Pass | 0.30 s | Yes, now fixed |
| 1.6 | An admin who can view admins still cannot change them | Pass | 0.27 s | Yes, now fixed |
| 1.7 | Creating an admin: own password, correct details, no duplicates | Pass | 0.28 s | Yes, now fixed |
| 1.8 | Changed access works on the next click | Pass | 0.28 s | Yes, now fixed |
| 1.9 | A switched-off admin is logged out at once | Pass | 0.26 s | Yes, now fixed |
| 1.10 | Changing the email changes the login | Pass | 0.28 s | Yes, now fixed |
| 1.11 | Super admin protections | Pass | 1.33 s | Yes, now fixed |
| 1.12 | A new one-time password logs the admin out and expires | Pass | 0.34 s | Yes, now fixed |
| 1.13 | Login locks after 5 wrong passwords, even with 40 tries at once | Pass | 1.00 s | Yes, now fixed |
| 1.14 | Changing a password needs the old one and logs out other devices | Pass | 0.45 s | Yes, now fixed |
| 1.15 | Logging out ends the login, and an idle admin is logged out | Pass | 0.22 s | Yes, now fixed |
| 1.16 | Language is saved | Pass | 0.01 s | Yes, now fixed |
| 1.17 | Other websites and broken requests are refused | Pass | 0.03 s | Yes, now fixed |
| 1.18 | Roles can be added, changed and deleted | Pass | 0.03 s | Yes, now fixed |
| 1.19 | All 17 modules are listed, and ready-made roles use only real permissions | Pass | 0.01 s | Yes, now fixed |
| 1.20 | Income settings: fill the draft, activate, then only a new version can change them | Pass | 0.49 s | Yes, now fixed |
| 1.21 | The activity log shows who did what, and never a password | Pass | 0.02 s | Yes, now fixed |

### Part 2. Members and tree (21 test cases)

| No. | Test case | Now | Time | Failed earlier? |
|---|---|---|---|---|
| 2.1 | Members see only their own profile, with the PAN hidden | Pass | 1.15 s | No |
| 2.2 | A new person starts as Red with an own ID and a one-time password | Pass | 0.27 s | No |
| 2.3 | The PAN is saved only in locked form | Pass | 0.00 s | No |
| 2.4 | Wrong details are refused | Pass | 0.09 s | No |
| 2.5 | A double tap makes only one member and gives the same password | Pass | 0.30 s | Yes, now fixed |
| 2.6 | Two people cannot take the same place, and the nearest place is offered | Pass | 0.09 s | Yes, now fixed |
| 2.7 | A member sees and changes nothing outside their own team | Pass | 0.60 s | No |
| 2.8 | Joining with a link: 40 people at once each get their own place | Pass | 1.33 s | Yes, now fixed |
| 2.9 | 7 accounts for each PAN and mobile, even when 12 are tried at once | Pass | 0.87 s | Yes, now fixed |
| 2.10 | Another account for myself uses my saved details | Pass | 0.20 s | Yes, now fixed |
| 2.11 | Counts, team list and search match a slow count of the tree | Pass | 0.18 s | Yes, now fixed |
| 2.12 | A Red person who does not pay in time is blocked, and the place can be used again | Pass | 0.60 s | Yes, now fixed |
| 2.13 | Each admin permission opens only its own work | Pass | 0.99 s | No |
| 2.14 | Admin member list: search, filters and pages | Pass | 0.06 s | Yes, now fixed |
| 2.15 | Blocking logs the member out and is written down; the team below stays | Pass | 0.34 s | Yes, now fixed |
| 2.16 | Switch login is view only, is written down, and brings the admin back | Pass | 0.42 s | Yes, now fixed |
| 2.17 | Staff give a member a one-time password after checking who it is | Pass | 0.54 s | Yes, now fixed |
| 2.18 | A profile is corrected only with a reason and an own proof | Pass | 0.39 s | Yes, now fixed |
| 2.19 | A pincode gives the city, state and areas | Pass | 0.01 s | No |
| 2.20 | Too many joinings from one connection are slowed down | Pass | 0.24 s | No |
| 2.21 | The activity log and answers never hold a PAN or password | Pass | 0.00 s | No |

### Part 3. Products and store (15 test cases)

| No. | Test case | Now | Time | Failed earlier? |
|---|---|---|---|---|
| 3.1 | A product photo becomes small, loses hidden details, and opens for everyone | Pass | 0.25 s | No |
| 3.2 | Files that are not photos are refused | Pass | 0.07 s | No |
| 3.3 | Each kind of file is only for the right people | Pass | 0.44 s | No |
| 3.4 | Categories and brands | Pass | 0.14 s | No |
| 3.5 | A product is sold only when everything is filled | Pass | 0.32 s | No |
| 3.6 | Stock: double taps count once, and many changes at once add up | Pass | 0.18 s | No |
| 3.7 | DP is shown only to members who can use it | Pass | 0.16 s | No |
| 3.8 | The shop: search in three languages, filters, sorting and pages | Pass | 0.67 s | No |
| 3.9 | Flavours and sizes: typed once, sold one by one, and shown as one card | Pass | 0.42 s | Yes, now fixed |
| 3.10 | Turning off a product, category or brand hides it everywhere | Pass | 0.17 s | No |
| 3.11 | The cart follows today's price and stock | Pass | 0.32 s | No |
| 3.12 | Addresses are private, have one default, and take the city from the pincode | Pass | 0.20 s | No |
| 3.13 | The wishlist belongs to one customer | Pass | 0.10 s | No |
| 3.14 | A customer registers, logs in, and gets help from staff | Pass | 0.65 s | No |
| 3.15 | A customer can join as a member, and both accounts are linked | Pass | 0.09 s | No |

### Part 4. Orders and payment (23 test cases)

| No. | Test case | Now | Time | Failed earlier? |
|---|---|---|---|---|
| 4.1 | Shop settings: only for the right staff, checked, and without secret keys | Pass | 0.48 s | No |
| 4.2 | The summary shows the right price, delivery charge and problems | Pass | 0.10 s | No |
| 4.3 | A customer orders, pays, and the order is confirmed once | Pass | 0.40 s | Yes, now fixed |
| 4.4 | Orders and invoices are private | Pass | 0.36 s | No |
| 4.5 | A name with code in it cannot harm the invoice | Pass | 0.08 s | No |
| 4.6 | GST is taken out of the price to the exact paise | Pass | 0.00 s | No |
| 4.7 | Red pays the minimum and becomes Orange, or ₹8,990 and becomes Green | Pass | 0.25 s | No |
| 4.8 | Orange chooses MRP or DP each time, exactly as in the example | Pass | 0.24 s | Yes, now fixed |
| 4.9 | A sponsor can buy for the new Red person | Pass | 0.21 s | No |
| 4.10 | The last pieces are sold only once, even when many people buy together | Pass | 0.34 s | No |
| 4.11 | A new order replaces the unpaid one, but never one that is already paid | Pass | 0.11 s | No |
| 4.12 | Late, double and lost payments | Pass | 0.32 s | No |
| 4.13 | The worker finds a payment whose message never came | Pass | 0.07 s | No |
| 4.14 | UPI QR, and changing the way to pay | Pass | 0.09 s | No |
| 4.15 | When Razorpay is down, the order is kept and can be paid later | Pass | 0.08 s | No |
| 4.16 | A blocked member's payment goes to the refund list, and a paying Red person is not removed | Pass | 0.18 s | No |
| 4.17 | Staff see only their own list, and can filter and search it | Pass | 0.38 s | No |
| 4.18 | An order moves from Confirmed to Delivered | Pass | 0.26 s | No |
| 4.19 | A paid retail order can be cancelled before it is sent, a member order cannot | Pass | 0.17 s | No |
| 4.20 | Returns: recorded, decided, back to stock, and refunded | Pass | 0.37 s | No |
| 4.21 | Many payments together: invoice numbers have no gap and the stock is exact | Pass | 0.83 s | Yes, now fixed |
| 4.22 | After everything, all counts still agree | Pass | 0.01 s | No |
| 4.23 | Weeks and months | Pass | 0.09 s | No |

### Part 5. Income calculation (11 test cases)

| No. | Test case | Now | Time | Failed earlier? |
|---|---|---|---|---|
| 5.1 | Rules: pairs, carry forward and tail status | Pass | 0.33 s | No |
| 5.2 | Rules: weekly limit, repurchase, monthly minimum, levels, nano card and rating | Pass | 0.00 s | No |
| 5.3 | The reason in simple words, in three languages | Pass | 0.01 s | No |
| 5.4 | Everybody joins | Pass | 2.61 s | No |
| 5.5 | A week waits until it is over, and the next one until the last one is approved | Pass | 0.95 s | Yes, now fixed |
| 5.6 | Every example gives the amounts in the rules | Pass | 0.02 s | Yes, now fixed |
| 5.7 | All results agree with a slow and simple calculation, person by person | Pass | 0.29 s | Yes, now fixed |
| 5.8 | Earnings: totals of a month, every entry with its reason, and nothing before approval | Pass | 0.44 s | Yes, now fixed |
| 5.9 | Home: this month, required purchase, level, tail status, nano card and what is waiting | Pass | 0.17 s | Yes, now fixed |
| 5.10 | Payout receipt: every income with its reason and both sides of the match | Pass | 0.21 s | No |
| 5.11 | Settings: the rating bands are checked, and a bonus without rules is refused | Pass | 0.00 s | No |

### Part 6. KYC and payouts (11 test cases)

| No. | Test case | Now | Time | Failed earlier? |
|---|---|---|---|---|
| 6.1 | Aadhaar numbers: the check digit finds typing mistakes | Pass | 0.38 s | No |
| 6.2 | KYC: send, look, reject one part, correct it, approve, locked | Pass | 0.40 s | No |
| 6.3 | A week: everybody gets the right amount | Pass | 1.10 s | No |
| 6.4 | Two different admins, a password, and a rejected list is made again | Pass | 0.28 s | No |
| 6.5 | Bank file: right details, nobody twice, and the same file again | Pass | 0.04 s | No |
| 6.6 | Results: paid, failed, again, and returned by the bank | Pass | 0.12 s | No |
| 6.7 | Held money: safe for weeks, then added to the next weekly payout | Pass | 0.22 s | Yes, now fixed |
| 6.8 | Nano card: paid for, sent once, with the address | Pass | 0.06 s | Yes, now fixed |
| 6.9 | Statement and welcome letter, in three languages | Pass | 0.10 s | Yes, now fixed |
| 6.10 | The money book: every amount agrees, for every member | Pass | 0.01 s | Yes, now fixed |
| 6.11 | Only members and the right staff | Pass | 0.02 s | Yes, now fixed |

### Part 7. Content, support and reports (22 test cases)

| No. | Test case | Now | Time | Failed earlier? |
|---|---|---|---|---|
| 7.1 | Content: pages, news and FAQs in three languages, and only what is published | Pass | 0.25 s | No |
| 7.2 | Content: banners and company details | Pass | 0.10 s | Yes, now fixed |
| 7.3 | Content: blog and newsletters, each with its own address, in three languages | Pass | 0.19 s | No |
| 7.4 | Content: photo and video gallery | Pass | 0.10 s | No |
| 7.5 | Newsletter: ask for it, get it once by email, and stop it | Pass | 0.27 s | No |
| 7.6 | A message to all members: only from the super admin, once, and new for everyone | Pass | 0.29 s | No |
| 7.7 | Content: every list has its own permission | Pass | 0.38 s | Yes, now fixed |
| 7.8 | Reviews: only my own product that has arrived, and only after staff say yes | Pass | 0.24 s | Yes, now fixed |
| 7.9 | Tickets: ask, answer, message, close and ask again | Pass | 0.26 s | Yes, now fixed |
| 7.10 | Messages: everything that the earlier tests saved for the worker can be sent | Pass | 0.00 s | No |
| 7.11 | Messages: once for each change, in my language, and read by me | Pass | 0.07 s | Yes, now fixed |
| 7.12 | Messages: staff can change the words, but not with a wrong field | Pass | 0.07 s | No |
| 7.13 | Messages: a payout list tells everybody once, also when it is very long | Pass | 4.52 s | Yes, now fixed |
| 7.14 | Reminders: planned once a day after 9, for the right people | Pass | 0.09 s | Yes, now fixed |
| 7.15 | SMS and email: sent once, tried again when the company is busy, and shown to staff | Pass | 0.09 s | Yes, now fixed |
| 7.16 | Messages: a job with a problem waits and does not stop the others; old messages are deleted | Pass | 0.02 s | Yes, now fixed |
| 7.17 | Sales and money reports: Indian days, both kinds, refunds and pages | Pass | 0.07 s | No |
| 7.18 | Reports: every page follows the last one without a gap | Pass | 0.21 s | Yes, now fixed |
| 7.19 | GST and TDS reports: the same tax as on the invoice, and the full PAN only in the download | Pass | 0.16 s | No |
| 7.20 | Downloads: safe for Excel, with permission, and written down | Pass | 0.17 s | No |
| 7.21 | Member report: one team in team order | Pass | 0.12 s | No |
| 7.22 | Dashboard: right numbers, and only the parts I may open | Pass | 0.21 s | Yes, now fixed |

### Part 8. Security and health (12 test cases)

| No. | Test case | Now | Time | Failed earlier? |
|---|---|---|---|---|
| 8.1 | The API list and the code have the same APIs | Pass | 0.10 s | Yes, now fixed |
| 8.2 | Without logging in, only the open APIs answer | Pass | 0.58 s | Yes, now fixed |
| 8.3 | Customers and members open no staff API | Pass | 0.63 s | Yes, now fixed |
| 8.4 | Members, customers and staff do not open the APIs of each other | Pass | 0.08 s | Yes, now fixed |
| 8.5 | An admin without access opens nothing, and only the super admin opens the most important ones | Pass | 0.17 s | Yes, now fixed |
| 8.6 | Every permission opens its own APIs, and nothing else does | Pass | 0.96 s | Yes, now fixed |
| 8.7 | With a one-time password nothing opens, for every API | Pass | 0.22 s | Yes, now fixed |
| 8.8 | An admin in a member's panel changes nothing, for every API | Pass | 0.18 s | Yes, now fixed |
| 8.9 | Another website can change nothing, for every API | Pass | 0.18 s | Yes, now fixed |
| 8.10 | Strange details never break an API | Pass | 3.94 s | Yes, now fixed |
| 8.11 | Every answer has the safety headers | Pass | 0.01 s | Yes, now fixed |
| 8.12 | Health: says what is wrong, and is well when the worker runs and the backup is new | Pass | 3.73 s | Yes, now fixed |

---

## 5. All 77 database checks

These rules are inside the database itself. Even if a page or an API has a mistake, the database refuses. All 77 pass now, and no saved run had a failed check. We started with 44 checks and added more with each part.

| No. | Check |
|---|---|
| 1 | Plan with missing values cannot be activated |
| 2 | Active plan cannot be edited |
| 3 | Active plan levels cannot be edited |
| 4 | Same place cannot be taken twice |
| 5 | Nobody below a Red member |
| 6 | Red cannot sponsor |
| 7 | Only one top place |
| 8 | 8th account on one PAN refused |
| 9 | 8th account on one mobile refused |
| 10 | Expired Red frees the place for a new person |
| 11 | Green cannot go back to Orange |
| 12 | Sponsor cannot be changed |
| 13 | Is_in_team true for own team |
| 14 | Is_in_team false for others |
| 15 | Nearest empty place is right after 250 random joinings, payments and expiries |
| 16 | Nearest empty place is right after joinings at the same moment |
| 17 | Member login cannot be used for a customer |
| 18 | Retail order at DP refused |
| 19 | Joining at DP refused |
| 20 | Retail order cannot be placed by a sponsor |
| 21 | Unpaid order cannot be confirmed |
| 22 | Shipping needs a tracking number |
| 23 | Paid member order cannot be cancelled |
| 24 | Last super admin cannot be turned off |
| 25 | Member order cannot be returned |
| 26 | Retail order can be returned |
| 27 | One order cannot be paid twice |
| 28 | Product without prices cannot be published |
| 29 | Cannot reserve more than stock |
| 30 | Same Green counted once |
| 31 | Closed week accepts nothing new |
| 32 | One week cannot have two runs |
| 33 | Same admin cannot check and approve |
| 34 | 510/500 example: ₹3,70,000 lost |
| 35 | Payout above the weekly limit refused |
| 36 | Wrong carry forward refused |
| 37 | Flushed pairs must come off both sides |
| 38 | Orange after the limit, 5 and 3: 3 pairs flushed, 2 stay |
| 39 | ₹5,000/₹12,000 example |
| 40 | Missed month: commission 0, missed ₹500 |
| 41 | Commission without monthly purchase refused |
| 42 | Same income cannot be saved twice |
| 43 | Rejected run can be prepared again |
| 44 | Levels cannot be saved before approval |
| 45 | No payout without KYC |
| 46 | Payout amounts cannot be changed |
| 47 | Money cannot be sent before the list is approved |
| 48 | Payout cannot be sent without a bank file |
| 49 | Money added to a later payout cannot be paid again |
| 50 | One member cannot have two approved KYC |
| 51 | Balanced ledger entry saved |
| 52 | Unbalanced ledger entry refused |
| 53 | Empty ledger entry refused |
| 54 | Ledger cannot be edited |
| 55 | Audit log cannot be deleted |
| 56 | 36 states and union territories loaded |
| 57 | Pincode with an unknown state refused |
| 58 | Product with a GST rate not in the list refused |
| 59 | Product without HSN code cannot be published |
| 60 | Product with a flavour saved |
| 61 | The same flavour twice refused |
| 62 | Group without a flavour refused |
| 63 | Gallery photo without a picture refused |
| 64 | Blog post cannot be sent as a newsletter |
| 65 | Email without a receiver refused |
| 66 | Two delivery charges for the same order value refused |
| 67 | Invoice with both kinds of GST refused |
| 68 | Same-state invoice saved |
| 69 | Returned product recorded |
| 70 | Product from another order cannot be returned |
| 71 | SMS without an approval number cannot be switched on |
| 72 | Switch login is its own permission |
| 73 | Unknown permission refused |
| 74 | 4 ready-made roles loaded |
| 75 | Same place taken by two people together: one saved |
| 76 | Accounts 7 and 8 on one PAN together: one saved |
| 77 | Same payment message together: one saved |

---

## 6. What failed, and how it was fixed

### Mistakes in the tests, not in the system

Many failures came from the test itself: a wrong date, sample names used twice, or something missing in the preparation. Examples:

| Where | What happened |
|---|---|
| Part 5 | The test joined people in a week that was already closed. The system was right to refuse |
| Part 7 | Two tests used the same mobile numbers and member IDs |
| Part 8 | All 12 failed three times, because the sample settings, member ID and permission were not prepared correctly |

### Real mistakes in our code (11)

| No. | Part | What was wrong | After the fix |
|---|---|---|---|
| 1 | 1 | Every API without a number in its address stopped, so the first login failed and all 21 tests with it | Works |
| 2 | 2 | Tapping "Add" twice could show an error, although the person was added | The second tap shows the same person |
| 3 | 5 | The income calculation started from old, empty weeks | It starts at the right week |
| 4 | 6 | A shared print helper was in the wrong place, so the tests of part 4 could not start | Moved |
| 5 | 7 | The company details were handled like a normal content list | Handled separately |
| 6 | 7 | An approved review did not appear at once (found while reading the code) | Appears at once |
| 7 | 3 | The numbers of product photos came back as text, so saving the form again would fail | Come back as numbers |
| 8 | 8 | A hidden, unreadable character in a search gave a server error | Refused politely |
| 9 | 8 | A backup with a wrong key waited forever | Stops at once with a clear message |
| 10 | 8 | One lost photo made every later backup count as failed | The backup is kept, with a warning |
| 11 | 8 | A restore could stop near the end when the website's database login was missing | Checked before it starts |

### Things that were too slow (9)

| No. | What | Before | After |
|---|---|---|---|
| 1 | Team list of a leader with 5 lakh people (database only) | 10.6 seconds | 0.001 seconds |
| 2 | Admin searches a member by name (database only) | 0.59 seconds | 0.005 seconds |
| 3 | Searching a common name in a small team | 0.8 seconds | 0.004 seconds |
| 4 | 50 admins search a very common name | 1.15 seconds | 0.08 seconds |
| 5 | Two staff order lists | about 3 seconds | about 0.07 seconds |
| 6 | Saving a very large approved payout | Did not finish | 80 seconds, in the background |
| 7 | Sales report of a whole year | 1.05 seconds | 0.65 seconds |
| 8 | Shop: a common word, cheapest first | 0.49 seconds | 0.12 seconds |
| 9 | Worst moment for visitors while teams are counted | 1.6 seconds | 0.9 seconds |

These are the main ones found in the saved history.

---

## 7. Speed and many people

Measured earlier today on this laptop, with 10 lakh made-up members. These were not run again for this report. All numbers are in [speed-plan.md](speed-plan.md).

| Test | Result |
|---|---|
| 1,000 people at the same moment | 95 of 100 taps took 0.1 seconds or less, 0 errors |
| 2,000 people at the same moment | 0 errors, but some taps took up to 2.4 seconds. This laptop was full |
| 500 people pay for the same product together | All 500 became Green, and the stock was exact. The slowest took 3.2 seconds |
| Payout of one week, 87,790 people | 33 seconds |
| Payout of one month, with 10 lakh purchases | 180 seconds |
| 25 people join at the same moment | 0.45 seconds. The limit is 0.8 |
| **50 people join at the same moment** | **1.03 seconds. Over the limit of 0.8, not solved yet** |

Joining is slow on purpose in one step: the safe locking of the one-time password. A stronger server is faster, so measure it again there.

---

## 8. Security, backup and restore

| Test | Result |
|---|---|
| Who may use each API: guest, customer, member, admin with and without permission | Right for all 116 |
| Dangerous actions with the website's database login | All 13 refused |
| Known security problems in the packages we use | 0 |
| Backup, then restore | Every value and every photo was the same |
| Damaged backup, wrong key, or a database that is not empty | Refused |
| Database stops suddenly | Noticed after 0.6 seconds. The website worked again by itself |
| Backup of 10 lakh members | 27 seconds |
| Restore of 10 lakh members | 129 seconds |

The tree and the pair income were tested again on 26 December 2026, with 1,68,520 made-up people and up to 50,000 pairs for one member: see `tree-test-results.md`.

---

## 9. Not tested yet

| What | Why |
|---|---|
| The other pages, on phone and computer | They are not made yet. Admin login, dashboard and set your own password are tested |
| A real bank transfer | A person must look in the real bank |
| Real Razorpay payments | We used a pretend Razorpay. The client's account is needed |
| Real SMS and email | The client must choose the company |
| The real server and its setup files | There is no server yet |
| Speed on the real server | The laptop numbers will be different |
| The client's trial with real users | Comes after the pages |
| Hindi and Gujarati words | A person must read and check them |

---

## 10. How to run the tests again

| What | Command | Time |
|---|---|---|
| Everything in parts 4, 5 and 8, except the backup of 10 lakh members and the check of the packages | `npm run test:launch` | about 95 seconds |
| Only the API tests | `npm run test:api` | about 1 minute |
| All flows | `npm run test:flows` | about 1 minute |
| The tree and pair income with 1.7 lakh people | `npm run test:tree` | about 4 minutes |

`test:launch` makes its own temporary database and deletes it at the end. `test:api` empties the test database `almighty_test` first, so the 10 lakh sample members must be loaded again after it. Never run them on the real server.

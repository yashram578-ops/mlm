# Almighty MLM Portal: Database Design

**Database:** PostgreSQL
**Status:** Draft, tested with sample data only. Running on the local PostgreSQL 18.7 as `almighty_dev`
**Files:** `db/schema.sql` (all 71 tables and rules), `db/seed.sql` (starting data), `db/tests/` (the rule and speed tests)

The other documents say what the rules are. This one explains where the data is kept and how the database protects it.

---

## 1. The idea in one story

Think of the database as an office with 70 registers, and a strict clerk at the door.

An admin tries to save an 8th account on the same PAN. Even if the screen has a mistake and allows it, **the clerk refuses to write it**. The most important rules are checked twice: once by the application and once by the database.

---

## 2. The registers

| Group | Tables | What they keep |
|---|---|---|
| **Settings** | plan_versions, plan_levels, company_settings, company_bank_accounts | Income amounts, limits, 11 levels. Each version has a start date |
| **Login and admins** | logins, admins, sessions, modules, roles, role_permissions, admin_permissions, audit_log, request_counts | Who can log in, what each admin can do, who changed what |
| **People and tree** | customers, tree_places, members, addresses, kyc_requests, files | Retail customers, members, the left/right tree, KYC |
| **Master lists** | states, pincodes, gst_rates, delivery_rates, couriers, number_series, message_templates | Fixed lists that other pages pick from |
| **Products** | categories, brands, product_groups, products, product_images, cart_items, wishlist_items | Items with MRP, DP and stock. Each flavour or size is its own item, and a group joins them |
| **Orders** | orders, order_items, order_status_history, payments, payment_messages, invoices, returns, return_items, stock_changes | Every order, payment and stock change |
| **Team counting** | periods, team_events, team_counts, team_order | Weeks and months, new Greens, repurchases, team totals |
| **Income and payout** | payout_runs, member_carry, weekly_results, monthly_results, incomes, payouts, bank_files | The full calculation for each member, and what was paid |
| **Money book** | ledger_accounts, ledger_journals, ledger_entries | Every rupee, written on two sides so it must balance |
| **Content and support** | pages, banners, news, articles, newsletter_subscribers, gallery, announcements, faqs, product_reviews, ticket_sections, tickets, ticket_messages, notifications, sent_messages, jobs | Website text, blog, newsletter, photos and videos, support, messages, background work |

---

### All master tables

A master table is a list that is filled once and then picked from, so nobody types the same thing in different ways.

| Master | Table | Filled now? |
|---|---|---|
| Income amounts and limits | plan_versions | Draft. Some client values are missing |
| 11 levels and their % | plan_levels | Yes, except Crown Diamond % and monthly minimums |
| Company details, payment settings, the company's bank accounts | company_settings, company_bank_accounts | No. Client gives the details |
| Admin modules | modules | Yes, 17 |
| Ready-made admin roles | roles, role_permissions | Yes, 4 suggested roles |
| States | states | Yes, 36 with GST codes |
| Pincode, area and city | pincodes | No. The India pincode list must be loaded |
| GST rates | gst_rates | Yes. The accountant must confirm them |
| Delivery charges | delivery_rates | No. Client gives the charges |
| Courier companies | couriers | No. Client gives the names |
| Categories and brands | categories, brands | No. Comes with the product list |
| Ticket topics | ticket_sections | No |
| SMS, email and app messages | message_templates | No |
| Invoice, order and ticket numbers | number_series | Starts by itself |

Payment secret keys are never kept in these tables. They stay in the server's settings. Product tags and attributes are kept inside each product, so they have no separate master table.

---

## 3. How the main parts connect

```mermaid
flowchart TD
  L[logins] --> M[members]
  L --> C[customers]
  L --> A[admins]
  T[tree_places] --> M
  M -->|sponsor| M
  M --> O[orders]
  C --> O
  O --> P[payments]
  O --> E[team_events]
  E --> R[payout_runs]
  R --> W[weekly and monthly results]
  W --> I[incomes]
  I --> Y[payouts]
  Y --> G[money book]
```

**Example:** Ravi pays ₹8,990.

1. The **order** and **payment** are saved.
2. Ravi's **member** record becomes Green.
3. One **team event** is saved: "Ravi became Green this week."
4. When the week closes, a **payout run** calculates pairs for everyone above Ravi.
5. Each person's **income** is saved, then their **payout**, then the **money book** entry.

---

## 4. Choices worth knowing

| Choice | Reason |
|---|---|
| **The place and the person are separate** | When a Red member's time runs out, the place becomes empty and a new person can take it. The team below or above does not move |
| **Money is stored in paise, as whole numbers** | ₹500 is saved as 50000. There are no rounding mistakes |
| **Retail and member orders are marked separately** | One order can never belong to both. Screens and permissions stay separate |
| **Settings have versions** | A changed amount applies from its start date. Old payouts keep the old amount |
| **The full calculation is saved, not only the total** | If a member asks "Why did I get this amount?", support can show each number |
| **Every place remembers how far down its nearest empty place is** | The next empty place is found by walking down one path, even in a team of lakhs. It is updated by itself when someone joins, pays or runs out of days |
| **PAN is encrypted** | Staff screens show only the last 4 characters. A coded copy is used to count accounts per PAN |
| **Passwords are never readable** | Only a one-way code is saved, so nobody can view a password |

---

## 5. Rules the database itself refuses to break

We tried to break these on purpose. **All 77 checks passed on PostgreSQL 18.7** (run them again with `npm run test:db`). Most tried something wrong and were refused; the others confirmed that correct data is accepted.

**Two people at the same moment**
- Two sponsors take the same empty place: only one is saved.
- Accounts 7 and 8 on one PAN are created together: only one is saved.
- The same payment message arrives twice together: it is saved once.

**Tree and members**
- Two people cannot take the same place.
- Nobody can be placed below a Red member, and a Red member cannot add anyone.
- An 8th account on one PAN or one mobile number is refused.
- An expired Red member's place can be given to a new person.
- The nearest empty place is always right: it was compared with a slow full search after 250 random changes, and after 60 people joined at the same moment.
- Green cannot go back to Orange. A sponsor cannot be changed.

**Orders**
- A retail order cannot use DP. A joining order cannot use DP.
- An unpaid order cannot be confirmed, and one order cannot be paid twice.
- A paid member order cannot be cancelled. Returns are only for retail orders.
- A product without prices cannot be published.
- Two items of one product cannot have the same flavour and size.
- Only a member order can be placed by another person (the sponsor).

**GST and returns**
- A product without an HSN code, or with a GST rate that is not in the list, cannot be published.
- An invoice cannot have both kinds of GST (same state and other state).
- Only a product from that order can be returned.

**Income and payout**
- The same Green or the same income cannot be counted twice.
- A closed week accepts nothing new, and one week cannot have two active payout runs.
- Weekly pair payout cannot go above ₹1,30,000.
- A missed monthly purchase gives no repurchase commission for that month.
- Levels and carry forward cannot be saved before the payout is approved.
- An SMS text cannot be turned on without its approval number (DLT).
- One admin cannot both check and approve a payout.
- No payout is sent without approved KYC, without a bank file, or before two admins approved the list.
- The amounts of a payout never change after it is made.
- Held money that was added to a later payout cannot be paid again.

**Safety**
- The money book must balance, and it cannot be edited.
- The admin activity log cannot be deleted by the application.
- The last super admin cannot be turned off.
- An active income plan cannot be edited. A new version is needed.

---

## 6. Speed test with 10 lakh places

Measured on the local PostgreSQL 18.7 with made-up data:

| Work | Time |
|---|---|
| Read the whole tree | About 0.6 seconds |
| Work out the team order | About 0.2 seconds |
| Save the team order for 10 lakh places | About 5 seconds |

All 10 lakh team sizes matched a separate count. The speed of each request, the many-people test and their limits are in [speed-plan.md](speed-plan.md).

Two people acting together was tested. A large number of people **saving** at once was not. This must be done on the real server before launch.

---

## 7. Rules the application must handle

The database cannot check everything. These will be written in the income engine, and each example in `income-rules.md` will become an automatic test:

- Who gets the ₹500 sponsor income. A Green or Orange sponsor gets it.
- The first-pair rule (one more Green is needed).
- Bringing the correct carry forward from the previous week or month.
- Paying an Orange member's earlier pairs when the member becomes Green in time, and flushing them when not.
- Moving a member to the next level.

---

## 8. Still needed from the client

The starting plan is saved as a **draft**. The database does not let it become active until the required values are filled:

- Orange minimum amount
- Days a Red place is kept
- Weekly closing day
- TDS rate, confirmed by the accountant

Also needed, although the database does not block the plan without them: monthly minimum for each level, Crown Diamond %, level and performance bonus amounts and conditions, and team rating bands.

The draft plan's start date, 1 January 2027, is only a placeholder.

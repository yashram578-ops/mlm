# Almighty MLM Portal: Module and Feature List

Date: 25 December 2026 · Status: Draft, awaiting client approval

**Where each feature comes from**

- **PDF**: written in the project proposal
- **Old system**: present in the old CRM or member panel, so kept
- **Requested**: asked for in our discussion
- **Client update**: sent by the client on 25 December 2026
- **Suggested**: our recommendation, needs approval

**Decided:** no data is migrated from the old system. Old members and old income stay there, and the new system starts empty (confirmed on 29 December 2026). The database is PostgreSQL (the PDF says MySQL).

**Decided on 29 December 2026:** Razorpay is not connected for now. We build and test with the pretend payment company. While the Razorpay keys are missing, nobody can pay online, also not by UPI QR, because the QR code comes from Razorpay. Until then the company can sell by bank transfer (A14.4).

**Added on 29 December 2026:** seven features that the old admin panel had and the PDF did not mention: A1.5, A12.6, A13.11, A14.4, A14.5, A15.11 and C5.4. The table "Old admin panel: what is not added" near the end shows the rest.

**Member types (decided):** there are only three. The old system's "Generation" type is not used.

- **Green**: buys products worth ₹8,990 and earns every type of income
- **Orange**: buys a small amount and earns repurchase income and sponsor income. Pair income waits for 30 days
- **Red**: added to the tree but has not paid yet. Nobody chooses Red; it is the status until payment

**Payouts (decided):** the company pays members directly to their bank account after admin approval. There are no withdrawal requests and no member wallet.

**Languages (decided):** the member panel and store support English, Hindi and Gujarati. The admin panel is in English.

**Income rules (decided):**

- **Sponsor income**: a Green or Orange sponsor gets ₹500 when the person they brought in becomes Green. It is paid once per person, in the weekly payout. Nothing is paid while the person is Red or Orange.
- **Pairs of an Orange member**: they wait for 30 days (a master setting). If the member becomes Green in that time, they are paid. If not, the matched pairs are flushed, which means used up without money.
- **Pair carry forward**: extra Green members without a partner on the other side are saved for the next week.
- **Weekly payout limit**: at most ₹1,30,000 of pair income is paid per account per week, even when one PAN has several accounts. Other incomes are paid on top. This is a limit on money, not on pairs. The amount above it is lost and does not carry forward. Example: 500 pairs earn ₹5,00,000, of which ₹1,30,000 is paid and ₹3,70,000 is lost. All 500 pairs count towards the level.
- **Red member limits**: a Red member cannot add anyone until they become Orange or Green, and nobody else can be placed below a Red member. So a Red member never has a team. When their days run out, they are blocked and the place becomes empty for a new person.
- **Orange to Green**: an Orange member's purchases at MRP add up over time. They become Green when the total reaches ₹8,990. Purchases at DP do not count towards Green.
- **Missed monthly minimum**: a member who does not buy the monthly minimum gets no repurchase commission for that month. Other income is not affected. The member is reminded before the month ends and told afterwards if the commission was missed.
- **Repurchase % by level**: the percentage goes down as the level goes up, as in the PDF. Higher levels have much bigger teams, so they still earn more in total.

Full rules with worked examples: [income-rules.md](income-rules.md)

**Account rules (decided):**

- **One PAN, at most 7 accounts**: the same PAN card can be used for up to 7 member accounts. The 8th is refused. The number is a master setting.
- **One mobile number, at most 7 accounts**: each account has its own unique member ID and password.
- **Members cannot edit their own profile**: this stops a member from selling the account by changing its details to another person. Name, mobile, email, PAN, Aadhaar and bank details are locked once submitted. Corrections are made only by an admin with that permission, with a reason and proof, and every change is logged.
- **Members can still change** (suggested): password, app language and delivery address.

---

## A. Super Admin (17 modules)

### A1. Dashboard
| ID | Feature | Source |
|---|---|---|
| A1.1 | Total members: Green, Orange, Red, Blocked | PDF |
| A1.2 | Retail and member sales shown separately | Requested |
| A1.3 | This week's and this month's payout, by income type | PDF |
| A1.4 | Pending work: KYC, payout approvals, returns, tickets, bank payments to confirm | Suggested |
| A1.5 | Net amount (sales minus payouts) for 12 months, and growth against the same days of last month. This is not the profit, because product cost is not saved | Old system |

### A2. Admins and Roles
| ID | Feature | Source |
|---|---|---|
| A2.1 | Super admin can create new admins | Requested |
| A2.2 | Each admin gets access to selected modules only | Requested |
| A2.3 | Separate rights per module: View, Create, Edit, Delete, Approve, Export | Requested |
| A2.4 | Ready-made roles: Order staff, Accounts, Product manager, Support | Suggested |
| A2.5 | Disable an admin and end their session immediately | Suggested |
| A2.6 | Admin login with email and password, locked after 5 wrong tries | Requested |
| A2.7 | The last super admin cannot be deleted or blocked | Suggested |

### A3. Retail Customers
| ID | Feature | Source |
|---|---|---|
| A3.1 | Customer list, search and filters | Requested |
| A3.2 | Customer details: addresses, order history | Requested |
| A3.3 | Block and unblock a customer | Suggested |

### A4. Retail Orders
| ID | Feature | Source |
|---|---|---|
| A4.1 | Orders from regular customers only, at MRP | Requested |
| A4.2 | Status: Pending, Confirmed, Processing, Shipped, Out for Delivery, Delivered, Cancelled | Old system |
| A4.3 | Filters: date, status, payment | Old system |
| A4.4 | Courier name and tracking number | Suggested |

### A5. MLM Members
| ID | Feature | Source |
|---|---|---|
| A5.1 | Member list, search, Green/Orange/Red filter | PDF |
| A5.2 | Member details: sponsor, tree position, level, income, orders | PDF |
| A5.3 | Status: Pending, Active, Blocked | PDF |
| A5.4 | View any member's binary tree | Old system |
| A5.5 | One-click switch login: separate permission, logged every time | PDF |
| A5.6 | Passwords are never shown; staff with permission can give a one-time password after checking who the member is, and it is logged | Suggested |
| A5.7 | Correct a member's profile: separate permission, reason and proof required, old and new values logged | Requested |

### A6. Member Orders
| ID | Feature | Source |
|---|---|---|
| A6.1 | Orders from MLM members only, separate from retail | Requested |
| A6.2 | Shows DP or MRP, and joining or repurchase | PDF |
| A6.3 | Shows which week or month's income the order counted towards | Suggested |
| A6.4 | Delivery status and filters, same as retail | Old system |

### A7. KYC Approval
| ID | Feature | Source |
|---|---|---|
| A7.1 | KYC request list: Pending, Approved, Rejected | Old system |
| A7.2 | View Aadhaar, PAN, bank details and passbook photo | Old system |
| A7.3 | Rejection reason is shown to the member | Suggested |
| A7.4 | Aadhaar, PAN and bank numbers masked on screen and stored encrypted | Suggested |
| A7.5 | At most 7 accounts per PAN: the 8th is refused, and admin can see all accounts on the same PAN | Requested |

### A8. Products and Stock
| ID | Feature | Source |
|---|---|---|
| A8.1 | Product: name, photos, details, code, MRP, DP, GST | PDF |
| A8.2 | Categories, brands, tags, attributes | Old system |
| A8.3 | Stock and low-stock alerts | PDF |
| A8.4 | Turn a product on or off | Old system |
| A8.5 | A product cannot be published without MRP and DP | Suggested |
| A8.6 | Variants: flavours and sizes of one product, each with its own code, price, stock and photos | Client update |

### A9. Payouts
| ID | Feature | Source |
|---|---|---|
| A9.1 | Sponsor income payout | PDF |
| A9.2 | Weekly binary payout with a ₹1,30,000 payout limit per member | PDF |
| A9.3 | Monthly repurchase payout | PDF |
| A9.4 | Monthly bonus payout: nano card, level, performance | PDF |
| A9.5 | Preview, then approve, then mark as paid | PDF |
| A9.6 | The person who prepares a payout cannot approve it | Suggested |
| A9.7 | Shows deductions: ₹500 nano card and TDS | PDF |
| A9.8 | CSV export for bank transfer | PDF |

### A10. Returns and Refunds (retail orders only)
| ID | Feature | Source |
|---|---|---|
| A10.1 | Staff record a return when a retail customer calls; approve or reject it | Suggested |
| A10.2 | Refund records | Suggested |
| A10.4 | Add returned goods back to stock | Suggested |

### A11. Invoices, GST and TDS
| ID | Feature | Source |
|---|---|---|
| A11.1 | GST invoice for every order, print and PDF | Old system |
| A11.2 | TDS calculation on member income | Old system |
| A11.3 | GST and TDS report export | Suggested |

### A12. Reports
| ID | Feature | Source |
|---|---|---|
| A12.1 | Sales report: retail and member separately | PDF |
| A12.2 | Income report: by type and total | PDF |
| A12.3 | Member and downline report | Old system |
| A12.4 | Transaction report | Old system |
| A12.5 | Excel/CSV export | PDF |
| A12.6 | Income details: every income entry with member, amount, date and reason | Old system |

### A13. Master Settings
| ID | Feature | Source |
|---|---|---|
| A13.1 | Joining amounts: Green ₹8,990 and the Orange partial amount | PDF |
| A13.2 | Sponsor ₹500, pair ₹1,000, weekly payout limit ₹1,30,000, cut-off day | PDF |
| A13.3 | 11 levels: pair range, repurchase %, monthly minimum | PDF |
| A13.4 | Nano card amount, bonus and conditions | PDF |
| A13.5 | Level bonus and performance bonus amounts and conditions | PDF |
| A13.6 | Number of days a Red member stays valid | PDF |
| A13.9 | Number of days an Orange member has to become Green and keep earlier pairs: 30 | Requested, Client update |
| A13.10 | Maximum accounts per PAN (7) and per mobile number (7) | Requested |
| A13.11 | Admin charge: a percentage kept from every payout. It is 0% until the super admin sets it | Old system |
| A13.7 | Team rating bands: Poor, Good, Excellent | PDF |
| A13.8 | Changes take effect from a set date and never alter past income | Suggested |

### A14. Payment and Delivery Settings
| ID | Feature | Source |
|---|---|---|
| A14.1 | Razorpay settings | PDF |
| A14.2 | UPI QR settings | PDF |
| A14.3 | Taxes and delivery charges | Old system |
| A14.4 | Staff confirm a bank payment by hand, with the bank's reference number. The order is paid and the member becomes Orange or Green. It has its own permission and is always in the activity log | Old system |
| A14.5 | List of the company's bank accounts: bank, holder, number, IFSC, opening balance, on or off | Old system |

### A15. Website CMS
| ID | Feature | Source |
|---|---|---|
| A15.1 | Create and edit pages | PDF |
| A15.2 | Home page banners, brands and icon boxes | Old system |
| A15.3 | News and events | Old system |
| A15.4 | FAQs | Old system |
| A15.5 | Approve product reviews | Old system |
| A15.6 | Company details: logo, address, contact, social links | Old system |
| A15.11 | Slogan, browser icon and Google map | Old system |
| A15.7 | Blog: write, publish and remove articles | Client update |
| A15.8 | Newsletter: write and publish, send by email, and see the list of readers | Client update |
| A15.9 | Photo and video gallery | Client update |
| A15.10 | Message to all members, or only to Green, Orange or Red. Super admin only | Client update |

### A16. Support
| ID | Feature | Source |
|---|---|---|
| A16.1 | Ticket list: Open, Under Process, Closed | Old system |
| A16.2 | Reply to tickets | Old system |
| A16.3 | Ticket topics (sections) | Old system |

### A17. Audit Log
| ID | Feature | Source |
|---|---|---|
| A17.1 | Who changed what, and when | PDF |
| A17.2 | Full record of payouts, setting changes and switch logins | PDF |
| A17.3 | Records cannot be edited or deleted | Suggested |

---

## B. Member Panel (12 modules)

Five bottom buttons: **Home · Shop · My Team · My Earnings · My Account**

### B1. Login
| ID | Feature | Source |
|---|---|---|
| B1.1 | Login with unique member ID and password | Requested |
| B1.2 | Forgot password: support gives a one-time password | PDF |
| B1.3 | Choose a language before login: English, Hindi or Gujarati | Requested |

### B2. Home
| ID | Feature | Source |
|---|---|---|
| B2.1 | This month's total earnings at the top | Suggested |
| B2.2 | This month's required purchase: pending or complete | Old system |
| B2.3 | Team repurchase rating: Poor, Good, Excellent | PDF |
| B2.4 | Green/Orange/Red theme, always with an icon and a word | PDF |
| B2.5 | News and events | Old system |

### B3. Shopping and Orders
| ID | Feature | Source |
|---|---|---|
| B3.1 | DP pricing for Green and Orange members | PDF |
| B3.2 | Ask Orange members on every purchase: MRP (towards Green) or DP (keep earning) | PDF |
| B3.3 | Order history and delivery status | PDF |
| B3.4 | Invoice download | Old system |

### B4. Team Tree
| ID | Feature | Source |
|---|---|---|
| B4.1 | Shows me, my left and my right; tap to go deeper | PDF |
| B4.2 | Green, Orange and Red icons, with a dot for nano card achievers | PDF |
| B4.3 | Left and right counts | PDF |
| B4.4 | Search by member ID or name, within own team only | Old system |

### B5. Member List
| ID | Feature | Source |
|---|---|---|
| B5.1 | Full team list with Green/Orange/Red filter | PDF |
| B5.2 | My direct members | Old system |
| B5.3 | Member details | PDF |

### B6. Add Member
| ID | Feature | Source |
|---|---|---|
| B6.1 | Sponsor creates the account on the same screen, one short step at a time; known details are filled in automatically | Requested |
| B6.2 | Add directly from an empty place in the tree | Old system |
| B6.3 | Referral link for the left or right side: choose the side, then copy or share on WhatsApp | Requested |
| B6.4 | Everyone starts as Red; the payment makes them Orange or Green, or they can pay later | Requested |
| B6.6 | The system creates a unique member ID for every new account | Requested |
| B6.5 | Red members cannot add anyone; the app shows how to become Orange or Green instead | Requested |

### B7. My Earnings
| ID | Feature | Source |
|---|---|---|
| B7.1 | Sponsor income | PDF |
| B7.2 | Binary (pair) income | PDF |
| B7.3 | Repurchase income: left, right, matched, carried forward | PDF |
| B7.4 | Bonuses: nano card, level, performance | PDF |
| B7.5 | Plain-language reason for every earning | Suggested |
| B7.6 | Tail status: Pending or Completed | PDF |

### B8. Payouts and Statements
| ID | Feature | Source |
|---|---|---|
| B8.1 | Payout history and status | PDF |
| B8.2 | Monthly payout statement as PDF | Old system |
| B8.3 | Deduction details: TDS, nano card | Old system |
| B8.4 | Receipt for every payout: number, date, pairs, sponsor, repurchase and bonus details | Client update |

### B9. Level, Journey and Nano Card
| ID | Feature | Source |
|---|---|---|
| B9.1 | Current level and progress bar to the next level | PDF |
| B9.2 | Orange to Green: purchase amount remaining | PDF |
| B9.3 | Red to Orange: what to do and days remaining | PDF |
| B9.4 | Nano card status: Pending or Completed | PDF |

### B10. Profile and KYC
| ID | Feature | Source |
|---|---|---|
| B10.1 | View profile only; the member cannot edit it and is shown how to ask for a correction | Requested |
| B10.2 | Step-by-step KYC using photos | Old system |
| B10.3 | Bank details: entered once with KYC, then locked | Requested |
| B10.4 | Welcome letter: proof of joining, can be printed at any time | Old system, Client update |
| B10.5 | Nominee name and relation, asked with KYC | Old system |

### B11. Understand the Plan
| ID | Feature | Source |
|---|---|---|
| B11.1 | Plan explained with pictures and examples | Old system |

### B12. Help and Notifications
| ID | Feature | Source |
|---|---|---|
| B12.1 | Call and WhatsApp buttons | Suggested |
| B12.2 | Create a ticket and see replies | Old system |
| B12.3 | In-app notifications | Suggested |

---

## C. E-commerce Store (7 modules)

### C1. Home and Pages
| ID | Feature | Source |
|---|---|---|
| C1.1 | Home: banners, categories, new products | PDF |
| C1.2 | About, contact, policy and FAQ pages | PDF |
| C1.3 | Blog | Client update |
| C1.4 | Newsletter: read it, and sign up to get it by email | Client update |
| C1.5 | Photo and video gallery | Client update |

### C2. Catalogue and Search
| ID | Feature | Source |
|---|---|---|
| C2.1 | Categories and product list | PDF |
| C2.2 | Search, filter and sort | PDF |

### C3. Product Page
| ID | Feature | Source |
|---|---|---|
| C3.1 | Photos, details, price, stock | PDF |
| C3.2 | Reviews and ratings | Old system |
| C3.3 | Choose the flavour or size | Client update |

### C4. Cart and Checkout
| ID | Feature | Source |
|---|---|---|
| C4.1 | Cart | PDF |
| C4.2 | Simple checkout: address, delivery, payment | PDF |

### C5. Payment
| ID | Feature | Source |
|---|---|---|
| C5.1 | Razorpay: UPI, card, net banking | PDF |
| C5.2 | Direct UPI QR | PDF |
| C5.3 | Order is confirmed only after payment is confirmed | PDF |
| C5.4 | Bank transfer: the buyer sees the company's account, the amount and the order number to write. The products are kept for 1 to 7 days (set by the super admin) | Old system |

### C6. Customer Account
| ID | Feature | Source |
|---|---|---|
| C6.1 | Register and log in | PDF |
| C6.2 | Order history, wishlist, addresses | PDF |
| C6.3 | Customer can become an MLM member. They get a separate member ID and password, linked to their customer account | Suggested |

### C7. Tracking and Invoices
| ID | Feature | Source |
|---|---|---|
| C7.1 | Track order status | Old system |
| C7.3 | Invoice download | Suggested |

---

## D. Background System (3 modules)

### D1. Income Engine
| ID | Feature | Source |
|---|---|---|
| D1.1 | Left/right Green counts and pair matching | PDF |
| D1.2 | Repurchase: % on the weaker side, remainder carries to next month | PDF |
| D1.3 | Rules for level, tail status and nano card | PDF |
| D1.4 | Permanent ledger for all money; re-running never pays twice | PDF |
| D1.5 | Automated tests with worked examples | PDF |

### D2. Notifications
| ID | Feature | Source |
|---|---|---|
| D2.1 | SMS and email: orders, payouts | PDF |
| D2.2 | Reminders before the deadline: monthly purchase, Red member validity | Requested |
| D2.3 | Notify a member who missed the monthly minimum, with the commission amount not paid | Requested |

### D3. Scheduled Jobs
| ID | Feature | Source |
|---|---|---|
| D3.1 | Prepare weekly and monthly payouts | PDF |
| D3.2 | Free the position when a Red member's validity ends | PDF |
| D3.3 | Daily database backup | Suggested |

---

## Removed for now

These are out of the current scope and can be added later. Their IDs are not reused.

- B11.2: Short audio or video explaining the plan
- C7.2: Customer can cancel an order or request a return
- Returns on member orders, and A10.3: taking back income already paid on a returned order. Retail orders earn no member income, so retail returns do not need it.
- OTP and login codes, for both members and admins. The PDF asks for two-factor login, so the client should approve this change. The system is designed so it can be turned on later.
- Pending: Pot Income and Team Performance Bonus (old system incomes, not in the PDF). Rules are needed before they can be built.

### Old admin panel: what is not added

| Old item | Why |
|---|---|
| Pot Income, Team Performance Bonus, Performance Bonus | Waiting for the client's rules |
| Chat, Cheque page | We must look at the old pages first |
| Withdrawal types | Not needed. The company pays members directly to the bank |

---

## Open questions

The questions on scope and income rules are closed. Points to confirm at sign-off and values still needed are listed in [income-rules.md](income-rules.md).

## Please note

- The PDF's estimate of 500 hours and 60 days covers only the **PDF** features. The **Old system**, **Requested**, **Client update** and **Suggested** features add time and cost.
- A lawyer should review the "₹500 for each referral" rule before launch.

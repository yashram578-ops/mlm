# Almighty MLM Portal: API List

Date: 29 December 2026 · Status: Draft. All 8 parts are coded and tested

Based on: [feature-list.md](feature-list.md), [screen-flows.md](screen-flows.md) and [database-design.md](database-design.md)

---

## 1. What is an API?

Think of a restaurant. The customer does not walk into the kitchen. They tell the **waiter**, and the waiter brings the food.

An API is that waiter. The page (frontend) asks, the API checks if it is allowed, and then brings the answer from the database (backend).

| Word | Meaning | Example |
|---|---|---|
| **GET** | Show me | Show my orders |
| **POST** | Add or do something | Add a member |
| **PATCH / PUT** | Change | Change an address |
| **DELETE** | Remove | Remove a product from the cart |

---

## 2. How many are needed

| Part | What | APIs |
|---|---|---|
| 1 | Base: login, admins, settings | 21 |
| 2 | Members and tree | 17 |
| 3 | Products and store | 27 |
| 4 | Orders and payment | 18 |
| 5 | Income calculation | 2 |
| 6 | KYC and payouts | 13 |
| 7 | Content, support and reports | 17 |
| 8 | Testing and launch | 1 |
| | **Total** | **116** |

The first list had 160. We joined APIs that did nearly the same work, and **no feature was removed**. The client update of 25 December 2026 added 10 features with only **1 new API**; the others use APIs that were already there. The 6 items of the old admin panel (29 December 2026) also needed only **1 new API**: confirming a bank payment. The aim is one call for one screen. APIs stay separate only when the permission or the risk is different, such as checking and approving a payout.

There are also **11 background jobs** that run by themselves (section 5). The numbers may change a little during coding.

We do not write all of them together. Each part's APIs are made when we build that part.

---

## 3. Rules for every API

1. **Check who is asking.** The server checks the login every time. Hiding a button is not enough.
2. **Check what they can open.** An admin needs the right permission. A member sees only their own data and their own team.
3. **Check what was typed.** Wrong or missing details are refused with a simple message.
4. **Never trust an amount from the browser.** The server works out every price, total and income itself.
5. **Doing it twice is safe.** If someone taps "Pay" two times, only one order is made.
6. **Long lists come in pages,** for example 50 at a time.
7. **Too many tries are slowed down,** especially for login.
8. **Private details stay hidden.** Passwords are never sent. PAN, Aadhaar and bank numbers show only the last 4 characters. Only the KYC document pages, the bank file and the TDS download show more, and opening them is logged.
9. **Important changes are written to the activity log.**
10. **Every API has a speed limit.** See [speed-plan.md](speed-plan.md).

---

## 4. The full list

In "Who can use it", `members:view` means an admin who has the **View** permission in the **Members** module. The super admin can use all admin APIs.

### Part 1. Base: login, admins, settings (21)

| Type | Address | What it does | Who can use it | Features |
|---|---|---|---|---|
| POST | `/api/auth/login` | Log in as a member, customer or admin | Everyone | A2.6, B1.1 |
| POST | `/api/auth/logout` | Log out | Logged in | - |
| GET | `/api/auth/me` | Who is logged in, what they can open, and the number of new messages | Logged in | - |
| POST | `/api/auth/password` | Set a new password, also after a one-time password | Logged in | B1.2 |
| POST | `/api/auth/language` | Save English, Hindi or Gujarati | Everyone | B1.3 |
| GET | `/api/admin/admins` | List of admins | `admins:view` | A2.1 |
| POST | `/api/admin/admins` | Create an admin | Super admin | A2.1 |
| GET | `/api/admin/admins/:id` | One admin and their access | `admins:view` | A2.2 |
| PATCH | `/api/admin/admins/:id` | Change details, turn on or off | Super admin | A2.5, A2.7 |
| PUT | `/api/admin/admins/:id/access` | Choose what the admin can open and do | Super admin | A2.2, A2.3 |
| POST | `/api/admin/admins/:id/one-time-password` | Give an admin a new one-time password | Super admin | A2.1 |
| GET | `/api/admin/roles` | Ready-made roles, and all modules with their possible permissions | `admins:view` | A2.3, A2.4 |
| POST | `/api/admin/roles` | Add a role | Super admin | A2.4 |
| PATCH | `/api/admin/roles/:id` | Change a role | Super admin | A2.4 |
| DELETE | `/api/admin/roles/:id` | Delete a role | Super admin | A2.4 |
| GET | `/api/admin/plans` | All versions of the income settings | `settings:view` | A13.8 |
| GET | `/api/admin/plans/:id` | One version with its 11 levels | `settings:view` | A13.1, A13.2, A13.3, A13.4, A13.5, A13.6, A13.7, A13.9, A13.10, A13.11 |
| POST | `/api/admin/plans` | Make a new draft from the current settings | `settings:create` | A13.8 |
| PATCH | `/api/admin/plans/:id` | Change a draft | `settings:edit` | A13.1, A13.2, A13.3, A13.4, A13.5, A13.6, A13.7, A13.9, A13.10, A13.11 |
| POST | `/api/admin/plans/:id/activate` | Make a draft active from its date | `settings:approve` | A13.8 |
| GET | `/api/admin/audit-log` | Who changed what, and when | `audit:view` | A17.1, A17.2, A17.3 |

### Part 2. Members and tree (17)

| Type | Address | What it does | Who can use it | Features |
|---|---|---|---|---|
| GET | `/api/pincodes/:pincode` | City, state and areas for a pincode | Everyone | B6.1 |
| GET | `/api/join/:code` | Check a referral link and show who invited | Everyone | B6.3 |
| POST | `/api/join` | Join using a referral link. The tick "I agree" is needed and saved. A logged-in customer can link it to their shop account | Everyone | B6.3, B6.4, B6.6, C6.3 |
| GET | `/api/member/profile` | My profile and status, how much more to buy, and days left. View only | Member | B10.1, B2.4, B9.2, B9.3 |
| GET | `/api/member/tree` | A person with their left and right, and counts | Member | B4.1, B4.2, B4.3 |
| GET | `/api/member/team` | Team list with search and filters, and my direct members | Member | B4.4, B5.1, B5.2 |
| GET | `/api/member/team/:id` | Details of one person in my team | Member | B5.3 |
| POST | `/api/member/team/check` | Check the 7-account limit before the next step | Green, Orange | B6.1 |
| POST | `/api/member/team` | Add a new member in the chosen place. The tick "agrees" is needed and saved | Green, Orange | B6.1, B6.2, B6.4, B6.5, B6.6 |
| GET | `/api/admin/members` | Member list, search and filters | `members:view` | A5.1 |
| GET | `/api/admin/members/:id` | Full details of one member | `members:view` | A5.2 |
| PATCH | `/api/admin/members/:id/status` | Block or unblock, or note that the nano card was sent | `members:edit` | A5.3, B9.4 |
| GET | `/api/admin/members/:id/tree` | Any member's tree | `members:view` | A5.4 |
| POST | `/api/admin/members/:id/switch-login` | Open the member's panel, logged | `members:switch_login` | A5.5 |
| POST | `/api/admin/members/:id/one-time-password` | Give a one-time password, logged | `members:reset_password` | A5.6 |
| PATCH | `/api/admin/members/:id/profile` | Correct a profile with reason and proof | `members:correct_profile` | A5.7 |
| GET | `/api/member/add-options` | For the left or right side: my link and the nearest empty place | Green, Orange | B6.2, B6.3, B6.5 |

**How part 2 works**

- A person added on the sponsor's screen gets the exact place that was tapped. A person using a link gets the nearest empty place on that side. If two places are equally near, the left one is filled first.
- If everyone at the end of a side is still Red, there is no empty place there, and the app says so.
- Tapping "Add" twice makes only one member, and shows the same one-time password.
- In the team list, a member's mobile number is shown only to their sponsor.
- While an admin is in a member's panel, everything is view only. Logging out there brings the admin back.
- To correct a profile, staff must send a reason and a proof. The proof is uploaded with `POST /api/files`.
- To give a member a one-time password, staff type their own password and write how they checked who the member is.
- The first member, at the top of the tree, is made once on the server with `npm run member:create-first`.

### Part 3. Products and store (27)

| Type | Address | What it does | Who can use it | Features |
|---|---|---|---|---|
| GET | `/api/store/home` | Banners, categories, brands and new products. Used for the home page, the menu and the filters | Everyone | C1.1, C2.1 |
| GET | `/api/store/products` | Product list with search, filter and sort. A product with flavours or sizes is one card | Everyone | C2.1, C2.2 |
| GET | `/api/store/products/:slug` | One product with photos, price, stock, reviews, and all its flavours and sizes | Everyone | C3.1, C3.3 |
| POST | `/api/store/register` | Create a customer account and log in | Everyone | C6.1 |
| GET | `/api/cart` | My cart with prices and stock problems | Customer, Member | C4.1 |
| PUT | `/api/cart/items/:productId` | Set the quantity of a product. 0 removes it | Customer, Member | C4.1 |
| GET | `/api/addresses` | My addresses | Customer, Member | C6.2 |
| POST | `/api/addresses` | Add an address | Customer, Member | C6.2 |
| PATCH | `/api/addresses/:id` | Change an address | Customer, Member | C6.2 |
| DELETE | `/api/addresses/:id` | Delete an address | Customer, Member | C6.2 |
| GET | `/api/store/wishlist` | My wishlist | Customer | C6.2 |
| PUT | `/api/store/wishlist/:productId` | Add to or remove from the wishlist | Customer | C6.2 |
| POST | `/api/files` | Upload a photo or document. Photos are made small automatically | Logged in, by purpose | A8.1 |
| GET | `/api/files/:id` | Show a product photo, or open a private file if allowed | Everyone for product photos | A8.1, C3.1 |
| GET | `/api/admin/products` | Product list, search and low-stock alerts | `products:view` | A8.1, A8.3 |
| POST | `/api/admin/products` | Add a product, or a flavour or size of one | `products:create` | A8.1, A8.2, A8.6 |
| GET | `/api/admin/products/:id` | One product | `products:view` | A8.1 |
| PATCH | `/api/admin/products/:id` | Change a product, turn on or off, join it to or take it out of a group | `products:edit` | A8.1, A8.2, A8.4, A8.5, A8.6 |
| GET | `/api/admin/products/:id/stock` | Stock history | `products:view` | A8.3 |
| POST | `/api/admin/products/:id/stock` | Add or correct stock | `products:edit` | A8.3 |
| GET | `/api/admin/catalogue` | All categories, brands and GST rates, for the product form | `products:view` | A8.2 |
| POST | `/api/admin/catalogue/:kind` | Add a category or brand | `products:create` | A8.2 |
| PATCH | `/api/admin/catalogue/:kind/:id` | Change a category or brand | `products:edit` | A8.2 |
| GET | `/api/admin/customers` | Retail customer list | `retail_customers:view` | A3.1 |
| GET | `/api/admin/customers/:id` | One customer with addresses and orders | `retail_customers:view` | A3.2 |
| PATCH | `/api/admin/customers/:id` | Block or unblock, or correct the name, mobile number or email, with a reason | `retail_customers:edit` | A3.3 |
| POST | `/api/admin/customers/:id/one-time-password` | Give a one-time password, logged | `retail_customers:reset_password` | C6.1 |

**How part 3 works**

- **DP stays private.** Guests, customers and Red members get only MRP. Green members get DP too. Orange members get both, because they choose at checkout.
- A product can be sold only when MRP, DP, GST rate and HSN code are filled. Until then it is a draft, and the admin sees what is missing.
- **Flavours and sizes.** Example: Whey Zest in Mango 1 kg, Mango 2 kg and Chocolate 1 kg.
  - Each choice is its own item, with its own code, MRP, DP, stock and photos. So the cart, the order and the invoice always show the exact item: "Whey Zest (Mango, 1 kg)".
  - Staff add the first item, then send `variantOf` with the next ones. What they do not type is copied from the first.
  - Name, details, category, brand and tags are common. Changing them on one item changes them on all.
  - The shop shows one card with the lowest price. The reviews are common for all choices.
  - One product can have up to 3 kinds of choices and 100 items.
- Turning off a product, category or brand hides it in the shop. If it is already in someone's cart, the cart says it is not sold now.
- The cart always uses today's price and stock. It keeps no old price. A cart can have 50 products, and 99 of each.
- Tapping "Add stock" twice counts once. A stock correction needs a note. Stock cannot go below what is already ordered.
- Search works in English, Hindi and Gujarati, and also by brand, code and tag.
- Product photos are made small and hidden details, such as the place where the photo was taken, are removed.
- Private files (KYC and proof) open only for their owner or for staff with permission. When staff open one, it is logged.
- A person can save 10 addresses. The pincode fills the city and state.
- The shop menu is kept in memory for 1 minute. With several web servers, a change to a category or brand can take up to 1 minute to show everywhere.

### Part 4. Orders and payment (18)

| Type | Address | What it does | Who can use it | Features |
|---|---|---|---|---|
| POST | `/api/checkout/preview` | Total, delivery charge, and MRP or DP choice for Orange. Also for a Red person I just added | Customer, Member | C4.2, B3.1, B3.2 |
| POST | `/api/orders` | Place the order and start payment: Razorpay, UPI QR or bank transfer. Also for a Red person I just added | Customer, Member | C4.2, C5.1, C5.2, C5.4, B3.1, B3.2 |
| GET | `/api/orders` | My orders | Customer, Member | C6.2, B3.3 |
| GET | `/api/orders/:id` | One order with payment and delivery status | Customer, Member | C5.3, C7.1, B3.3 |
| POST | `/api/orders/:id/payment` | Try the payment again, choose another way to pay, or check if it arrived | Customer, Member | C5.1, C5.2, C5.4 |
| GET | `/api/orders/:id/invoice` | Invoice to print or download | Customer, Member, `invoices:view` | C7.3, B3.4, A11.1 |
| POST | `/api/webhooks/razorpay` | Razorpay tells us the payment result | Razorpay | C5.3 |
| GET | `/api/admin/orders/:kind` | Order list with filters. Kind is retail or member, and each kind has its own permission | `retail_orders:view` or `member_orders:view` | A4.1, A4.3, A6.1, A6.2, A6.4 |
| GET | `/api/admin/orders/:kind/:id` | One order. A member order also shows the income period it counted in | `retail_orders:view` or `member_orders:view` | A4.1, A6.2, A6.3 |
| PATCH | `/api/admin/orders/:kind/:id` | Change status, courier and tracking | `retail_orders:edit` or `member_orders:edit` | A4.2, A4.4, A6.4 |
| POST | `/api/admin/orders/:kind/:id/payment` | Confirm a bank transfer: the staff member saw the money in the company's bank account. It asks for the own password, the amount and the bank's reference number | `retail_orders:confirm_payment` or `member_orders:confirm_payment` | A14.4 |
| GET | `/api/admin/returns` | Two lists on one screen: returns, and all money that must be given back | `returns:view` | A10.1, A10.2 |
| POST | `/api/admin/returns` | Record a return | `returns:create` | A10.1 |
| PATCH | `/api/admin/returns/:id` | Approve or reject, and return items to stock. The customer gets a message | `returns:approve` | A10.1, A10.4 |
| POST | `/api/admin/refunds/:kind/:id` | Save that the money was given back. Kind is return or payment | `returns:approve` | A10.2 |
| GET | `/api/admin/invoices` | Invoice list | `invoices:view` | A11.1 |
| GET | `/api/admin/shop-settings` | GST rates, delivery charges, couriers, ways to pay and the company's bank accounts, without secret keys | `payment_settings:view` | A14.1, A14.2, A14.3, A14.5 |
| PUT | `/api/admin/shop-settings` | Change them | `payment_settings:edit` | A14.1, A14.2, A14.3, A14.5 |

**How part 4 works**

*Placing an order*

- The server works out every price. If a price changed while the person was looking, they are told and must check the new total.
- Tapping "Pay" twice makes only one order.
- The stock is held for 30 minutes. If nobody pays, the order is cancelled and the stock is free again.
- A person has one unpaid order at a time. A new order replaces the old one, after we ask Razorpay that the old one was not paid.
- A sponsor can place and pay the first order for a Red person they added. Their own cart is not touched.
- The delivery charge of a state is used first, then the all-India charge. If there is no charge, the order is refused.

*Payment*

- An order is paid only when **Razorpay** says so. The browser and the staff cannot mark it as paid.
- "Try again" and "Check my payment" are the same API. It first asks Razorpay if the money already came.
- When the money comes, everything is saved in one step: order confirmed, stock reduced, Red becomes Orange or Green, the income week or month is noted, and the invoice is made. If one part fails, nothing is saved.
- Money that cannot be used goes to the refund list. Examples: it was paid twice, or it came late and the stock is finished.

*Staff work*

- Shipped needs a courier and tracking number. Two staff members cannot overwrite each other's change.
- A paid retail order can be cancelled before it is sent. The money then goes to the refund list. A paid member order cannot be cancelled.
- The refund API sends **no money**. Staff give the refund in Razorpay, then save its number here.

*Invoice*

- GST is already inside the price. The invoice shows CGST and SGST, or IGST for another state.
- Invoice numbers have no gaps. The invoice opens as a page that can be printed or saved as PDF from the browser.
- No credit note is made for a return or a cancelled order yet. The accountant must decide this, and also how GST on delivery is charged.

*Before the first real order*

- Fill the seller's name, address and GSTIN, and the delivery charges, in shop settings. The page shows what is missing.
- Put the three Razorpay keys in the server's settings. They are never saved in the database.
- In Razorpay, turn on automatic capture. Add the webhook `/api/webhooks/razorpay` for `order.paid`, `payment.captured` and `qr_code.credited`.
- Ask Razorpay Support to turn on QR codes, if we want to show a UPI QR directly.

### Part 5. Income calculation (2)

| Type | Address | What it does | Who can use it | Features |
|---|---|---|---|---|
| GET | `/api/member/home` | This month's earnings, required purchase, team rating, level and progress, the list of all levels, tail status, nano card | Member | B2.1, B2.2, B2.3, B7.6, B9.1, B9.2, B9.4 |
| GET | `/api/member/earnings` | One month with the total of each income. With `?kind=` every entry of one income, with its reason in simple words | Member | B7.1, B7.2, B7.3, B7.4, B7.5 |

**How part 5 works**

*The calculation has no button and no address.* The worker does it by itself, so nobody can start it or change an amount.

1. The week or month ends. Ten minutes after midnight it is closed. A later payment goes into the next one.
2. The whole tree is counted once, from the bottom to the top.
3. Pairs, sponsor income, repurchase commission and bonuses are calculated and saved in one step. If it stops halfway, nothing is saved.
4. Two admins check and approve it (part 6).
5. Only then are the member's level, pairs and carry forward changed.

*Rules of the order*

- Weeks and months are done **one by one**, in the order they end. The next one waits until the last one is approved. So if one payout is not approved, the later ones wait too. Nothing is lost.
- A rejected payout leaves nothing behind. It is calculated again, and nobody is paid twice.
- New settings apply from the first full week or month after their start date.
- A week belongs to the month in which it ends.

*What a member sees*

- Amounts appear only **after approval**. Before that, the page says that the week is being checked.
- Weeks without money are shown too, with the reason. Example: "Your first pair is ready. It is paid when one more person in your team becomes Green."
- An Orange member gets the ₹500 sponsor income like a Green member.
- An Orange member sees which pairs are waiting: "₹4,000 is waiting for you. Become Green in 20 days to get it."
- After the 30 days the matched pairs are flushed. The page says how many pairs were lost and why.
- The reasons are in English, Hindi and Gujarati. A person who speaks Hindi and Gujarati must read them once before launch.

*Our reading of points that the client must confirm*

- **Flush:** only matched pairs are lost, the extra people of the bigger side stay, and flushed pairs do not count for the level.
- **Nano card:** all Greens in the team count, also those who joined while the member was Orange for too long.
- **Level bonus:** paid once for each level reached. The amounts are empty now, so nothing is paid.
- **Performance bonus:** not built, because its conditions are not decided. The settings page refuses it until then.
- **Team rating:** uses the smaller side of the team in this month. The amounts for Good and Excellent are empty now.

### Part 6. KYC and payouts (13)

| Type | Address | What it does | Who can use it | Features |
|---|---|---|---|---|
| GET | `/api/member/kyc` | My KYC status, reject reason, and what must be corrected | Member | A7.3, B10.2 |
| POST | `/api/member/kyc` | Send KYC, bank and nominee details. After a rejection, only the wrong part | Member | B10.2, B10.3, B10.5 |
| GET | `/api/member/payouts` | My payouts with receipt number, deductions and status, and the money that is held | Member | B8.1, B8.3 |
| GET | `/api/member/papers/:paper` | A page to print or save as PDF: `welcome-letter`, `receipt-123` for one payout, or a month such as `2027-01` for the statement | Member | B8.2, B8.4, B10.4 |
| GET | `/api/admin/kyc` | KYC list. The person who has waited longest comes first | `kyc:view` | A7.1 |
| GET | `/api/admin/kyc/:id` | One request with full numbers, accounts on the same PAN, and other people with the same bank account | `kyc:view` | A7.2, A7.4, A7.5 |
| POST | `/api/admin/kyc/:id/decide` | Approve, or reject with a reason and the wrong parts | `kyc:approve` | A7.1, A7.3 |
| GET | `/api/admin/payouts` | All payout lists | `payouts:view` | A9.1, A9.2, A9.3, A9.4 |
| GET | `/api/admin/payouts/:id` | One list: totals, warnings, last week, bank files, and the amount of each member | `payouts:view` | A9.5, A9.7 |
| POST | `/api/admin/payouts/:id/check` | Admin 1 marks it checked | `payouts:check` | A9.5, A9.6 |
| POST | `/api/admin/payouts/:id/approve` | Admin 2 approves with password, or rejects with a reason | `payouts:approve` | A9.5, A9.6 |
| POST | `/api/admin/payouts/:id/bank-file` | Make the next bank file (CSV, up to 10,000 people), or download one again | `payouts:export` | A9.8 |
| POST | `/api/admin/payouts/:id/results` | Paid, failed, or send again: for a whole file, or for up to 500 people | `payouts:edit` | A9.5 |

*Joined, so 2 fewer:* the statement and the welcome letter are both "a paper to print". "Nano card sent" is now part of the member status API of part 2 (`{"nanoCardSent": true}`), and the waiting list is `/api/admin/members?nanoCard=waiting`.

*How a payout works*

1. The worker makes the list: one row for each member, with earned, held before, TDS, nano card and final amount. Before anybody sees it, the total is compared with the incomes and with the money book.
2. Admin 1 checks. Admin 2, a different person, approves with a password. A rejected list is made again.
3. The worker writes every amount in the money book. This takes a short time, so the bank file is ready about a minute after approval.
4. The bank file marks its people as sent. **A person can be in only one file at a time, so nobody is paid twice.**
5. Staff enter the results. If the bank sends money back later, "paid" can become "failed", and the money book is corrected.

*Rules in the code*

- **Held money:** without approved KYC, or while a member is blocked, the money waits. It is added to the next **weekly** list after that, also when the member earned nothing new.
- **Blocked or KYC rejected after approval:** the person is left out of the bank file and waits in the list.
- **Nano card:** ₹500 is taken only when something is left to pay after TDS. So a payout of exactly ₹500 is paid in full, and the card is taken from the next one.
- **KYC numbers** are saved encrypted. Members see the last 4 digits. Staff with `kyc:view` see full numbers to compare them with the photos, and every opening is logged.
- **A wrong Aadhaar number** is mostly found while typing, because its last digit is a check number.
- **After KYC approval** the details are locked. For a correction, staff reject that part and the member sends it again. Staff never type a bank account.
- **A week in which nobody earns money** finishes without approval.
- **Every payout has a receipt** with its own number, such as PAY-0000123. It shows the date, every income with its reason, both sides of the pairs, TDS, nano card, final amount and bank reference.

*Our reading of points that must be confirmed*

- **TDS (accountant):** calculated on the full amount when it is paid, not while it is held, without a yearly minimum. Paise are rounded down.
- **Bank file (client's bank):** the columns are name, account number, IFSC, amount, reference and member ID. Each bank has its own format, so this may change.
- **Aadhaar (lawyer):** how the number and photos may be kept, and for how long.
- **Welcome letter (client):** it can be printed at any time and says it is a proof of membership. The text is a sample.

### Part 7. Content, support and reports (17)

| Type | Address | What it does | Who can use it | Features |
|---|---|---|---|---|
| GET | `/api/store/content/:type` | `pages`, `news`, `blogs`, `newsletters`, `gallery`, `faqs` or `company` (slogan, logo, browser icon, contact, map, WhatsApp number, social links) | Everyone | C1.2, C1.3, C1.4, C1.5, B2.5, B11.1, B12.1 |
| POST | `/api/store/newsletter` | Get the newsletter by email, or stop it with the link in the email | Everyone | C1.4 |
| POST | `/api/store/reviews` | Review a product I bought | Customer, Member | C3.2 |
| GET | `/api/member/tickets` | My tickets, and the topics to choose from | Member | A16.3, B12.2 |
| POST | `/api/member/tickets` | A new ticket, or a reply to an old one | Member | B12.2 |
| GET | `/api/member/tickets/:id` | One ticket with its messages | Member | B12.2 |
| GET | `/api/notifications` | My messages in my language, together with the messages to all members | Logged in | B12.3 |
| POST | `/api/notifications` | Mark as read | Logged in | B12.3 |
| GET | `/api/admin/dashboard` | Members (with the amount that makes a member Green), sales, payouts, pending work, and sales minus payouts for 12 months | `dashboard:view` | A1.1, A1.2, A1.3, A1.4, A1.5 |
| GET | `/api/admin/reports/:name` | `sales`, `income`, `income-details`, `members`, `transactions`, `gst` or `tds`. With `?format=csv` it is a file for Excel | `reports:view` to look and `reports:export` to download (`invoices:view` and `invoices:export` for GST and TDS) | A11.2, A11.3, A12.1, A12.2, A12.3, A12.4, A12.5, A12.6 |
| GET | `/api/admin/content/:type` | List of `pages`, `banners`, `news`, `blogs`, `newsletters`, `subscribers`, `gallery`, `announcements`, `faqs`, `topics`, `reviews`, `company`, `messages` or `sent-messages` | `cms:view` (`support:view` for topics, super admin for `announcements`) | A15.1, A15.2, A15.3, A15.4, A15.5, A15.6, A15.7, A15.8, A15.9, A15.10, A16.3, D2.1 |
| POST | `/api/admin/content/:type` | Add one, or send a message to all members | `cms:create` (`support:edit` for topics, super admin for `announcements`) | A15.1, A15.2, A15.3, A15.4, A15.7, A15.8, A15.9, A15.10 |
| PATCH | `/api/admin/content/:type/:id` | Change one, or show a review | `cms:edit` (`cms:approve` for reviews, `support:edit` for topics, super admin for `announcements`) | A15.1, A15.2, A15.3, A15.4, A15.5, A15.6, A16.3, D2.1 |
| DELETE | `/api/admin/content/:type/:id` | Delete one | `cms:delete` (super admin for `announcements`) | A15.1, A15.2, A15.3, A15.4, A15.7, A15.8, A15.9, A15.10 |
| GET | `/api/admin/tickets` | Ticket list. The person who has waited longest comes first | `support:view` | A16.1 |
| GET | `/api/admin/tickets/:id` | One ticket | `support:view` | A16.2 |
| POST | `/api/admin/tickets/:id/replies` | Reply, change the status, or both | `support:edit` | A16.1, A16.2 |

*Joined, so 3 fewer:* looking at a report and downloading it are one API. A new ticket and a reply are one API. The sent SMS and emails are one more list in the content API.

*Three older APIs now also show:* the number of new messages (`/api/auth/me`), the reviews of a product, and my own stars in my order.

*How messages work*

1. An order, a KYC decision or a payout saves a small note for the worker **in the same step**. So no message is lost, and none is sent twice.
2. The worker makes the app message a few seconds later. It also makes an SMS or email, if staff turned that one on.
3. If the SMS or email company is busy, the worker tries again, up to 5 times. Staff see every failed one in the list.
4. Messages for one person go before long lists, so an order message does not wait for a payout message to lakhs of people.

Members get these messages: order confirmed, packed, sent, out for delivery, delivered and cancelled; became Orange or Green; KYC approved or rejected; payout approved, held, paid or failed; support answered.

*Message to all members*

- Only the super admin can send it: to all, or only to Green, Orange or Red.
- It is saved **once** and shown to everybody at once. Nothing is copied for lakhs of people.
- Tapping "Send" twice sends it once. Deleting it takes it back from everybody.
- A person who joins later does not see old messages.

*Blog, newsletter and gallery*

- All three can be written in English, Hindi and Gujarati. A date in the future publishes a blog or newsletter on that day.
- Videos are YouTube links. So a video never makes our own server slow.
- A newsletter is emailed only if staff choose it, and only once. Every email has a link to stop it.
- Emails need an email company and the website address in the server's settings. Until then the newsletter is only on the website.

*Reminders, every day after 9 in the morning*

| Who | When |
|---|---|
| Red member | 3 days before the last day, and on the last day |
| Orange member | 7 days before the last day to become Green, and on that day |
| Orange or Green member who has not finished the monthly purchase | 5 days before the month ends, with the missing amount |
| Member who missed the purchase | When the income of that month is calculated, with the amount that was lost |

The days are our suggestion. The client can choose others.

*Rules in the code*

- **Staff can change the words of every message.** A wrong field such as `{amonut}` is refused, so nobody receives a broken message.
- **A review** is possible only for a product from my own order that has arrived. Staff read it first. They can show or delete it, but never change its words.
- **Members never see the name of an admin** in a ticket, only "support". A reply to a closed ticket opens it again.
- **Reports use Indian days.** Refunds are counted on the day the money was sent back. A second payment by mistake is not counted as a sale.
- **The full PAN** is only in the TDS download. On the screen the last 4 characters are shown.
- **Every download is written in the activity log,** with the name of the admin and the dates.
- **Longest time in one report:** 366 days for sales and income, 100 days for payments, GST and TDS.
- **The dashboard** shows each admin only the parts that they may also open.

*Our reading of points that must be confirmed*

- **GST and TDS (accountant):** the columns, and how a returned product changes the GST. Invoices of cancelled orders are in the list and marked "yes".
- **SMS and email (client):** the company is not chosen, so both are off. App messages work. An SMS in India also needs an approved text (DLT number).

### Part 8. Testing and launch (1)

| Type | Address | What it does | Who can use it | Features |
|---|---|---|---|---|
| GET | `/api/health` | Is the website and database working? With `?check=all` also the worker, waiting work, the last backup and the disk | Monitoring | D3.3 |

**How part 8 works**

- A monitoring service opens this address every minute. It gets "ok", or 503 and a short word such as `worker_stopped`. The meaning of each word is in [launch-guide.md](launch-guide.md).
- The worker writes "I am alive" every 30 seconds. When it stops, we hear about it after 3 minutes.
- No names, amounts or reasons are shown there, only these words.
- **Every API is tried by the computer with every kind of person:** not logged in, customer, Red, Green, an admin with every single permission and without it, a one-time password, an admin in a member's panel, and another website. The test reads who may use it from this document.

---

## 5. Background jobs

These have no button and no address. The system runs them by itself.

| Job | When | Features |
|---|---|---|
| Count the teams | Every minute | D1.1 |
| Calculate the income of the week | Ten minutes after the week ends | A9.1, A9.2, D1.1, D1.3, D1.4, D1.5, D3.1 |
| Calculate the income of the month | Ten minutes after the month ends | A9.3, A9.4, D1.2, D1.3, D1.4, D3.1 |
| Block expired Red members and free their place | Every 10 minutes | D3.2 |
| Cancel orders not paid in 30 minutes | Every 2 minutes | C5.3 |
| Check late payments with Razorpay | Every 3 minutes | C5.3 |
| Make app messages, and send SMS and email | All the time | D2.1 |
| Email a new newsletter to its readers | Every 5 minutes | A15.8 |
| Remind Red and Orange members and those with a missing monthly purchase | Every day after 9 in the morning | D2.2, D2.3 |
| Delete app messages after 6 months | Every day | - |
| Back up the database | Every day | D3.3 |

Nobody can start or change an income calculation from the browser.

The first super admin has no API, because nobody is logged in yet to allow it. It is created once with a command on the server.

---

## 6. Which screen uses which API

This covers all 50 screens in [screen-flows.md](screen-flows.md). Every screen also uses `GET /api/auth/me` when someone is logged in.

| Screen | APIs |
|---|---|
| J01 Language | `POST /api/auth/language` |
| J02 Welcome | `GET /api/join/:code` |
| J03 Mobile | `POST /api/member/team/check`, `GET /api/join/:code` |
| J05 Details | `POST /api/member/team`, `POST /api/join` |
| J06 Added as Red | `POST /api/member/team`, `POST /api/join` |
| J07 Choose products | `GET /api/store/products`, `PUT /api/cart/items/:productId` |
| J08 Address and summary | `GET /api/pincodes/:pincode`, `POST /api/addresses`, `POST /api/checkout/preview` |
| J09 Payment | `POST /api/orders`, `POST /api/orders/:id/payment` |
| J10 Done | `GET /api/orders/:id` |
| L01 Member ID and password | `POST /api/auth/login` |
| L02 Set your own password | `POST /api/auth/password` |
| M01 Home | `GET /api/member/home` |
| M02 Products | `GET /api/store/home`, `GET /api/store/products` |
| M03 Product | `GET /api/store/products/:slug`, `PUT /api/cart/items/:productId` |
| M04 Cart | `GET /api/cart`, `PUT /api/cart/items/:productId` |
| M05 MRP or DP choice | `POST /api/checkout/preview` |
| M06 Address and summary | `GET /api/addresses`, `POST /api/checkout/preview` |
| M07 Payment | `POST /api/orders`, `POST /api/orders/:id/payment` |
| M08 Order placed | `GET /api/orders/:id` |
| M10 My Team | `GET /api/member/tree`, `GET /api/member/team` |
| M11 Add member | `GET /api/member/add-options` |
| M12 Member added | `POST /api/member/team` |
| M20 My Earnings | `GET /api/member/earnings` |
| M21 Income details | `GET /api/member/earnings` |
| M22 Payouts | `GET /api/member/payouts` |
| M23 Monthly statement | `GET /api/member/papers/:month` |
| M24 Payout receipt | `GET /api/member/papers/receipt-:id` |
| M30 Start KYC | `GET /api/member/kyc` |
| M31 PAN photo | `POST /api/files` |
| M32 Aadhaar photos | `POST /api/files` |
| M33 Bank details | `POST /api/files` |
| M34 Check details | `POST /api/member/kyc` |
| M35 KYC status | `GET /api/member/kyc` |
| M36 My Profile | `GET /api/member/profile` |
| M37 Nominee | `POST /api/member/kyc` |
| A01 Login | `POST /api/auth/login` |
| A02 Dashboard | `GET /api/admin/dashboard` |
| A10 Retail Orders | `GET /api/admin/orders/retail` |
| A11 Retail order details | `GET /api/admin/orders/retail/:id`, `PATCH /api/admin/orders/retail/:id`, `POST /api/admin/orders/retail/:id/payment`, `POST /api/admin/returns`, `GET /api/orders/:id/invoice` |
| A12 Member Orders | `GET /api/admin/orders/member` |
| A13 Member order details | `GET /api/admin/orders/member/:id`, `PATCH /api/admin/orders/member/:id`, `POST /api/admin/orders/member/:id/payment` |
| A20 Payout list | `GET /api/admin/payouts` |
| A21 Check | `GET /api/admin/payouts/:id`, `POST /api/admin/payouts/:id/check` |
| A22 Approve | `POST /api/admin/payouts/:id/approve` |
| A23 Bank file | `POST /api/admin/payouts/:id/bank-file` |
| A24 Mark result | `POST /api/admin/payouts/:id/results` |
| A30 Admins | `GET /api/admin/admins` |
| A31 Admin details | `POST /api/admin/admins` |
| A32 Choose access | `GET /api/admin/roles` |
| A33 Confirm | `PUT /api/admin/admins/:id/access` |

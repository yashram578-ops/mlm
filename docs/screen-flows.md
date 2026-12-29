# Almighty MLM Portal: Screen Flows

Date: 24 December 2026 · Status: Draft, awaiting review

This document shows which screen comes first, what the person does, and what happens next. It does not cover colours or design.

Based on: [feature-list.md](feature-list.md) and [income-rules.md](income-rules.md)

**How to read it**

- Codes such as `M05` are screens. All screens are listed at the end.
- All questions about these flows are answered.

## Rules for every member screen

1. One screen, one job, one big button.
2. Large text, simple words, in English, Hindi or Gujarati.
3. Every status has an icon, a colour and a word.
4. Every error says what happened and what to do next.
5. A Help button (call or WhatsApp) is on every screen.
6. If the person leaves in the middle, they continue from the same step.

---

## Flow 1: A new person joins

**Who:** a new person, either added on the sponsor's screen (Flow 3) or using a referral link

**Main rule (Decided):** nobody chooses Red. Every new person is Red from the moment they are added until they pay. The amount they pay then makes them Orange or Green.

```text
J01 Choose language     (referral link only)
      ↓
J02 Welcome             (referral link only) "Ramesh invited you"
      ↓
J03 Mobile number       shown again in large digits: "Is this correct?"
      ↓
J05 Details             name, date of birth, PAN
      ↓
J06 Added               the place in the tree is taken, status: 🔴 Red
      ↓
   ┌──┴───────────────────────────┐
"Buy products now"             "Pay later"
   ↓                              ↓
J07 Choose products            stays 🔴 Red, and the app shows
   ↓                           how many days are left to pay
J08 Address and order summary
   ↓
J09 Payment
   ↓
J10 Done                now 🟠 Orange or 🟢 Green

J06 also shows the new member ID and a one-time password for the first login
```

**How the status changes**

| Payment | Status |
|---|---|
| Not paid | Red |
| Paid at least the Orange minimum, but less than ₹8,990 | Orange |
| Paid ₹8,990 or more | Green |

**Details**

- The sponsor chose the side in the tree (Decided). With a referral link, the new person takes the next empty place on that side and cannot change it.
- J07 shows a bar with two marks, Orange and Green, so the person sees what they will become before paying.
- Joining products are sold at MRP. An Orange joining purchase also counts towards the ₹8,990 for Green (Decided).
- The status changes only when the payment is confirmed.
- PAN is asked before payment, so nobody pays and is then refused by the 7-account rule.
- The Red days start on the day the person is added. If they do not pay in time, they are blocked and the place becomes empty.

**If something goes wrong**

| Problem | What happens |
|---|---|
| The PAN already has 7 accounts | J05 stops: "This PAN already has 7 accounts." The person is not added |
| Wrong mobile number was saved | The member cannot change it. An admin with permission corrects it |
| Payment fails | The person stays Red and keeps the place. Button: Try again |
| Payment is confirmed late | The status changes as soon as it is confirmed. The place was never lost |
| A product goes out of stock | The person is asked to choose another one before payment |
| The referral link is wrong, or its owner is blocked or Red | The person is asked to get a new link |

---

## Flow 2: A member buys products

**Who:** Green, Orange and Red members

```text
M01 Home → tap Shop
      ↓
M02 Products → M03 Product → M04 Cart
      ↓
   ┌──┴──────────────┬──────────────────┐
 Green             Orange              Red
   ↓                 ↓                  ↓
 DP price     M05 "What do you     goes to J07, to become
   ↓           want to do?"         Orange or Green
   ↓           A. Move towards Green (MRP)
   ↓           B. Keep my earnings on (DP)
   └────────┬────────┘
            ↓
M06 Address and summary → M07 Payment → M08 Order placed
```

**Details**

- A product with flavours or sizes is one card in M02. In M03 the person taps the flavour and the size, and sees the price and stock of that choice (Client update).
- Green always pays DP.
- M05 appears on every Orange purchase and shows real numbers:
  - **A:** "Pay ₹3,000 at MRP. After this you need ₹2,990 more for Green. Your ₹1,000 purchase for this month is also complete."
  - **B:** "Pay ₹2,200 at DP. Your ₹1,000 purchase for this month is complete. This does not move you towards Green."
- An MRP purchase counts towards Green **and** the monthly minimum. A DP purchase counts only towards the monthly minimum (Decided).
- When an Orange member's MRP total reaches ₹8,990, M08 says "You are now Green" and the theme changes.
- M08 shows clearly whether this month's required purchase is complete.
- Member orders cannot be returned for now. M06 says this before payment.

**If something goes wrong**

| Problem | What happens |
|---|---|
| Payment fails | The cart is saved. Button: Try again |
| Money was taken but not confirmed yet | "We are checking your payment." The member gets a message when it is confirmed. They are asked not to pay again |
| The price changed while the product was in the cart | The new price is shown and must be accepted before payment |

---

## Flow 3: A member adds a new person

**Who:** Green and Orange members only

```text
M10 My Team             shows me, my left and my right
      ↓ tap an empty place on the LEFT or RIGHT
M11 Add member          shows "Adding on your LEFT"
                        main button: "Fill it here"
                        small link: "Send a link instead"
      ↓
   ┌──┴───────────────────────┐
Fill it here              Send a link
   ↓                          ↓
The sponsor creates the   WhatsApp message with the link.
account on this same      The new person does Flow 1 on
screen: J03 to J10        their own phone
      ↓
M12 "Suresh is now in your team"
```

**Details**

- The sponsor always picks left or right in the tree first (Decided). A link cannot be created without choosing a side.
- With "Fill it here", the person gets the exact place that was tapped. With a link, they get the next empty place on that side, because the tapped place may be filled by the time they join.
- There is no OTP for now (Decided). The app asks the sponsor to confirm the mobile number, because a wrong number is not detected.
- The member who adds the person becomes the sponsor.
- The system creates a **unique member ID** for every account (Decided). J06 shows the ID and a one-time password, with a button to share the member ID on WhatsApp.
- At the first login the new person must set their own password, and the one-time password stops working.
- One mobile number can be used for up to 7 accounts (Decided). Each account has its own member ID and password. An 8th account on the same number is refused at J03.
- Empty places below a Red member are not shown.

### Add member form: what is asked

The old form shows 19 fields on one long page. The new form is split into short steps, and the sponsor types only what the system cannot know.

| Old field | New form |
|---|---|
| Sponsor ID | Filled automatically: the logged-in member |
| Left or right | Filled automatically: the place that was tapped |
| Mobile | **Typed**, then confirmed on screen |
| First, middle and last name | **Typed** in one box: full name as on the PAN card |
| Date of birth | **Typed**; must be 18 or older |
| PAN | **Typed** |
| Pincode | **Typed** |
| City, state, country | Filled automatically from the pincode |
| Area | Picked from a short list for that pincode |
| House and street | **Typed** |
| Aadhaar | Not asked here. Asked later in KYC |
| Nominee name and relation | Not asked here. Asked later in KYC |
| Email | Not asked here. Optional in KYC |
| Password | Not typed by the sponsor. The app gives a one-time password, and the new person sets their own at first login |

- The form does not ask for a member type. The payment decides it.
- The address is asked only when the person buys products, so "Pay later" skips it.
- If the sponsor is opening another account **for themselves**, their own saved name, date of birth, PAN and address are filled in.
- For anyone else, saved details are **not** filled in or shown. Without an OTP, anyone could type a mobile number and see that person's details.
- The sponsor can stop and continue later from the same step.

**If something goes wrong**

| Problem | What happens |
|---|---|
| The member is Red | No Add button. The app shows "Become Orange or Green to add people" |
| Someone else takes the place first | "This place was just taken." The nearest empty place on the same side is offered |
| The new person does not pay | They stay Red and keep the place until their days run out |

---

## Flow 4: A member checks earnings and gets paid

**Who:** all members

```text
M01 Home                "This month: ₹4,500"
      ↓ tap My Earnings
M20 My Earnings         total, then one line for each income
      ↓ tap one income
M21 Income details      date, amount and reason in plain words
      ↓
M22 Payouts             Waiting / Approved / Sent to bank
      ↓
M24 Payout receipt      number, date and details of one payout, to print
      ↓
M23 Monthly statement   view or download PDF
```

**What M21 says**

- Sponsor: "₹500, because Suresh became Green on 10 January."
- Pair: "₹3,000 for 3 pairs. 2 people on your left are saved for next week."
- Weekly limit reached: "You earned ₹5,00,000. The weekly limit is ₹1,30,000, so ₹3,70,000 is not paid."
- Commission missed: "₹800 was not paid, because the January purchase was not made."
- Orange member with pairs waiting: "You have 2 pairs worth ₹2,000. Become Green in 10 days to get it."
- Orange member after the last day: "2 pairs were lost, because you were not Green by your last day."

**What M24 shows (Client update):** receipt number, date, period, every income with its reason (sponsor, pairs with both sides, repurchase, bonus), deductions, final amount, bank reference.

### First payment: KYC

```text
M30 "Add your details to get paid"
      ↓
M31 PAN photo → M32 Aadhaar number and photos → M33 Bank details and passbook photo
      ↓
M37 Nominee name and relation
      ↓
M34 Check everything    "You cannot change this later"
      ↓
M35 Sent for checking → approved or rejected by staff
```

- Earnings are held safely until KYC is approved. They are then added to the next weekly payout (Decided).
- After approval, details are locked. M36 My Profile is view only.

**If something goes wrong**

| Problem | What happens |
|---|---|
| KYC is rejected | The member sees the reason and corrects only that part |
| A detail is wrong after approval | The member contacts support. Staff reject that part, and the member sends it again. Staff never type a bank account |
| The bank transfer fails | The payout shows "Bank problem" and the member is asked to contact support |

---

## Flow 5: Staff handle orders

**Who:** staff with access to Retail Orders, Member Orders, or both

```text
A01 Admin login → A02 Dashboard
      ↓
   ┌──┴──────────────────┐
A10 Retail Orders     A12 Member Orders     two separate lists
   ↓                     ↓
A11 Retail order      A13 Member order      also shows member type, DP or MRP,
      details               details         joining or repurchase
   └──────────┬──────────┘
              ↓
Pending → Confirmed → Processing → Shipped → Out for Delivery → Delivered
```

**Details**

- An order becomes Confirmed only when payment is confirmed. Razorpay and UPI QR do this by themselves.
- For a bank transfer, staff with the permission "Confirm payment" look in the company's bank account, then type the amount, the bank's reference number and their own password. The amount must be the exact total, one reference number works for only one order, and it is written in the activity log.
- An order that waits for a bank transfer is kept for 2 days (1 to 7, set by the super admin), not 30 minutes.
- Shipped needs a courier name and tracking number. The buyer then gets a message.
- Staff see only the lists they have access to.
- A retail return is recorded on A11 when the customer calls. Member orders have no return button.
- A paid member order cannot be cancelled by staff, because income may already depend on it.

**If something goes wrong**

| Problem | What happens |
|---|---|
| Payment is not confirmed in 30 minutes | The order is cancelled and the stock is released |
| Payment arrives after the order was cancelled | The order opens again if stock is available. If not, it goes to a list for refund |
| Wrong status chosen | Only an admin with Edit rights can move it back, and it is logged |

---

## Flow 6: The weekly payout

**Who:** the system, then two different admins

```text
Week closes on the cut-off day
      ↓
System prepares the list      pair + sponsor income, for every account
      ↓
A20 Payout list               status: Prepared
      ↓
A21 Check                     Admin 1 looks at totals, warnings and any member
      ↓
A22 Approve                   Admin 2 enters their password. Amounts are now locked
      ↓
A23 Download the bank file    CSV
      ↓
A24 Mark result               Paid, or Failed with a reason
      ↓
Members get a message and their statement is updated
```

**What A21 shows**

- Total to pay, number of members, and the difference from last week
- Earned, limit applied, nano card, TDS, admin charge and final amount for each account
- Separate lists: held for KYC, blocked members, and accounts that reached the ₹1,30,000 limit
- Accounts that share one PAN, grouped together

**Details**

- The admin who checks cannot approve the same payout.
- Nobody can type or change an amount. If something is wrong, the payout is rejected, the cause is fixed, and the system prepares it again.
- The monthly payout, for repurchase commission and bonuses, uses the same steps.

**If something goes wrong**

| Problem | What happens |
|---|---|
| The calculation stops halfway | Nothing is payable. It can be run again safely, and nobody is paid twice |
| Admin 2 rejects | The system makes the list again. The new list shows the reason of the old one |
| Some bank transfers fail | Only those are sent again, after the details are corrected |

---

## Flow 7: The super admin creates a new admin

**Who:** super admin only

```text
A30 Admins → tap Add admin
      ↓
A31 Name, mobile, email
      ↓
A32 Choose access       pick a ready role, or tick modules one by one
      ↓                 View / Create / Edit / Delete / Approve / Export
A33 Check and confirm   "This person can see: Retail Orders, Products"
      ↓                 super admin enters their password
The one-time password is shown once → the super admin gives it to the new admin → they log in and set their own password
```

**Details**

- The new admin sees only the allowed modules. The server also blocks everything else.
- Turning an admin off logs them out immediately.
- The last super admin cannot be turned off.
- Every change of access is written to the audit log.

**If something goes wrong**

| Problem | What happens |
|---|---|
| The one-time password is not used in 24 hours | It stops working. The super admin gives a new one |
| The email or mobile is already used by an admin | "This person already has an admin account" |
| Payout Check and Approve are both given to one person | Allowed, but that person still cannot approve a payout they checked |

---

## Login for members

```text
L01 Member ID + password → M01 Home

First login only:
L01 Member ID + one-time password → L02 Set your own password → M01 Home
```

- Members log in with their member ID and password. There is no OTP for now (Decided). The system is designed so it can be turned on later.
- Every account has its own unique member ID, for example ALM1234567. An ID is never changed or used again (format suggested).
- Someone with several accounts logs in to each one with its own member ID.
- The phone can remember the member ID, so only the password is typed next time.
- After 5 wrong passwords, login is locked for 15 minutes.
- Very easy passwords, such as 12345678 or the member's own ID, are refused.
- Forgot member ID or password: the member contacts support. Staff check who they are, and can give a one-time password. This is logged.

## Login for admins

- Email and password only, with no code (Decided).
- After 5 wrong passwords, login is locked for 15 minutes.
- An admin is logged out after 30 minutes without activity (suggested).
- Approving a payout or changing access asks for the admin's password again (suggested).
- Every login is recorded with time and device.

---

## Screen list

| Group | Screens |
|---|---|
| **Joining (9)** | J01 Language, J02 Welcome, J03 Mobile, J05 Details, J06 Added as Red, J07 Choose products, J08 Address and summary, J09 Payment, J10 Done |
| **Login (2)** | L01 Member ID and password, L02 Set your own password |
| **Member: home and shop (8)** | M01 Home, M02 Products, M03 Product, M04 Cart, M05 MRP or DP choice, M06 Address and summary, M07 Payment, M08 Order placed |
| **Member: team (3)** | M10 My Team, M11 Add member, M12 Member added |
| **Member: earnings (5)** | M20 My Earnings, M21 Income details, M22 Payouts, M23 Monthly statement, M24 Payout receipt |
| **Member: KYC and profile (8)** | M30 Start KYC, M31 PAN photo, M32 Aadhaar photos, M33 Bank details, M34 Check details, M35 KYC status, M36 My Profile, M37 Nominee |
| **Admin: login and orders (6)** | A01 Login, A02 Dashboard, A10 Retail Orders, A11 Retail order details, A12 Member Orders, A13 Member order details |
| **Admin: payouts (5)** | A20 Payout list, A21 Check, A22 Approve, A23 Bank file, A24 Mark result |
| **Admin: admins (4)** | A30 Admins, A31 Admin details, A32 Choose access, A33 Confirm |

These are the 50 screens of the 7 main flows. The full list of all 133 pages, with the words of each page, is in [content-1-pages.md](content-1-pages.md).

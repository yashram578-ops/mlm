# Content 3: Super Admin Panel

Date: 28 December 2026 · Status: Draft, awaiting review

**This file is only the short version.** The full words of every page, section by section, are in the online document: [Almighty super admin content](https://claude.ai/artifact/SCwU7rfNuFX3g5YcmmURWS). When the two are different, the online document is right.

The words of every page for the super admin and the staff. First read [content-1-pages.md](content-1-pages.md).

- **In English only** (decided).
- Made for a computer screen: a menu on the left, lists as tables, details on their own page.
- The super admin sees everything. Other admins see only the menu items they have access to.
- Names, dates and amounts are examples.

---

## On every admin page

| Part | Words |
|---|---|
| Menu, in groups | **Work:** Dashboard · Retail Orders · Member Orders · Returns and Refunds · KYC Approval · Payouts · Support |
| | **People:** MLM Members · Retail Customers |
| | **Shop:** Products · Categories and Brands · Invoices · Payment and Delivery |
| | **Website:** Pages · Banners · News · Blog · Newsletter · Gallery · FAQs · Reviews · Company Details · Message to All · Message Words · Sent SMS and Email |
| | **Control:** Reports · Income Settings · Admins and Roles · Activity Log |
| Top right | Name of the admin. My password · Log out |
| Lists | Search · Filters · Show 50 more |
| Empty list | Nothing here yet. |
| Nothing found | Nothing found. Change the search or the filters. |
| Saved | Saved. |
| No access | You do not have access to this. |
| Leaving a form | You have not saved your changes. *Button:* Keep editing. *Button:* Leave without saving |
| Someone was faster | Someone else has changed this. Please open it again. |
| Asking the password again | **Type your password to continue.** *Field:* Your password. *Button:* Continue |

**Words for the status, the same on every page**

| Of | Words |
|---|---|
| Member type | Green · Orange · Red |
| Member status | Pending (not paid yet) · Active · Blocked |
| Order | Pending · Confirmed · Processing · Shipped · Out for Delivery · Delivered · Cancelled |
| KYC | Not sent · Pending · Approved · Rejected |
| Payout list | Prepared · Checked · Approved · Completed · Rejected |
| One payout | Held · Ready · Sent · Paid · Failed · Moved |
| Return | Recorded · Approved · Rejected · Refunded |
| Ticket | Open · Under Process · Closed |

---

# 1. Login and dashboard

### A01 Admin login

| Part | Words |
|---|---|
| Title | Staff login |
| Fields | Email · Password |
| Button | Log in |
| Forgot | Forgot your password? Ask the super admin for a one-time password. |
| Wrong | The ID or password is not correct. |
| Locked | Too many wrong passwords. Try again in 15 minutes. |
| After 30 quiet minutes | You were logged out, because you did nothing for 30 minutes. Please log in again. |

### A03 Set your password

Used at the first login, and later from "My password".

| Part | Words |
|---|---|
| Title | Set your own password |
| Fields | Your password now *(only later)* · New password · Type it again |
| Help | Use at least 10 letters or numbers. |
| Button | Save password |

### A02 Dashboard

| Part | Words |
|---|---|
| Title | Dashboard |
| Note | Counted at 4:15 PM |
| **Work that is waiting** | KYC to check **12** · Payout lists to check **1** · Payout lists to approve **1** · Bank payments to confirm: retail **2**, members **6** · Retail orders to send **8** · Member orders to send **34** · Returns to decide **2** · Money to give back **3** · Open tickets **5** · Nano cards to send **4** · Reviews to read **6** · Products with low stock **3** |
| **Members** | Green 4,120 · Orange 1,830 · Red 312 · Blocked 95 · Total 6,357. Joined today 14 · Joined this month 286 |
| **Sales** | Retail: today ₹42,300 (18 orders), this month ₹9,80,000 (412 orders) · Members: today ₹1,24,000 (31 orders), this month ₹28,40,000 (690 orders) |
| **Latest payouts** | Week 4 to 10 January: Checked, ₹12,40,000 for 842 members · Month December: Completed. By type: sponsor, pair, repurchase, bonuses |
| **Sales minus payouts** | This month: Sales ₹38,20,000 · Payouts ₹14,60,000 · **Left ₹23,60,000**. Growth: **▲ 12.4%** than on the same days of last month. A chart shows 12 months |
| Note under it | This is not the profit. The cost of the products is not counted here. |
| No sales last month | Growth is shown when last month has sales. |
| Nothing waiting | No work is waiting. |

---

# 2. Orders

### A10 Retail Orders · A12 Member Orders

Two separate pages with the same form.

| Part | Retail Orders | Member Orders |
|---|---|---|
| Search | Order number or mobile number | Order number, mobile number or member ID |
| Filters | From · To · Status · Payment: Paid, Not paid, Waiting for bank transfer | The same, and Kind: Joining, Repurchase |
| Columns | Order · Date · Name · Mobile · City · Total · Paid · Status · Tracking | The same, and Member ID · Type · Price (MRP or DP) · Kind |

### A11 Retail order · A13 Member order

| Part | Words |
|---|---|
| Title | Order M270110-482913 · **Confirmed** |
| Buyer | Name, mobile, address. *Link:* Open customer / Open member |
| Products | Product · Quantity · Price · Total. Delivery · **Total** |
| Payment | Paid on 10 January, 3:42 PM · Razorpay number. For a bank transfer: Bank reference · Confirmed by Meena Shah |
| Only member orders | Price: DP · Kind: Repurchase · Counted in: January 2027 · Placed by: Ramesh Patel |
| History | Status · Time · Who · Note |
| Main button, by status | Start packing · Mark as shipped · Out for delivery · Mark as delivered |
| Box "Mark as shipped" | *Fields:* Courier · Tracking number. *Button:* Mark as shipped. "The buyer gets a message." |
| Button, not paid yet | Confirm a bank payment *(only with the permission "Confirm payment")* |
| Box "Confirm a bank payment" | **Did you see ₹2,260 in the company's bank account?** Look in the bank first. Never confirm from a photo or a message. *Fields:* Amount in the bank · Reference number from the bank · Your password. *Button:* Yes, the money is there. *Link:* Not now |
| After it | The order is confirmed. Suresh Kumar is Green now. |
| Money came too late | The money is saved, but this order cannot be used any more. It is now in "Money to give back". |
| Moving back | **Go back to Processing?** *Field:* Write why. *Button:* Go back |
| Cancel (retail only) | **Cancel this order?** The money goes to the list "Money to give back". *Field:* Write why. *Button:* Cancel the order. *Link:* Keep the order |
| Record a return (retail only) | *Fields:* Which products and how many · Why. *Button:* Record the return |
| Other button | Open the invoice |

| When | Words |
|---|---|
| Not paid | This order is not paid yet. It is confirmed automatically when the money arrives. |
| Waiting for bank transfer | The buyer chose bank transfer. Pay before 12 January, 4:00 PM. Look for M270110-482913 in the bank. |
| Wrong amount | The amount is not the total of this order. Please check the bank again. |
| Number used before | This reference number is already used for another order. Please check the bank again. |
| Paid already | This order is already paid. |
| No tracking | Choose the courier and type the tracking number first. |
| Already sent | The parcel is already sent. Record a return instead. |
| Member order | A paid member order cannot be cancelled, because income may depend on it. |

### A14 Returns and refunds

| Part | Words |
|---|---|
| Two tabs | **Returns** · **Money to give back** |
| Returns, columns | Order · Name · Mobile · Why · Amount · Recorded by · Date · Status |
| Decide on a return | *Tick:* Put these products back in stock. *Button:* Approve. *Button:* Reject *(asks: Write why)*. The customer gets a message, with the reason when it is rejected |
| Money, columns | Order · Name · Mobile · Amount · Since · Why · Payment number |
| Save a refund | **This page sends no money.** First give the money back, in Razorpay or from the bank. Then type the refund number here. *Field:* Refund number. *Button:* Save the refund |

### A15 Invoices

| Part | Words |
|---|---|
| Search | Invoice or order number |
| Filters | From · To · Retail, Member |
| Columns | Invoice · Date · Order · Name · Total |
| Button on a line | Open and print |

---

# 3. Payouts

### A20 Payout lists

| Part | Words |
|---|---|
| Title | Payouts |
| Text | The system makes the lists by itself. Nobody can type or change an amount. |
| Filters | Week, Month · Status |
| Columns | Week or month · Members · Total to pay · Status · Checked by · Approved by |
| Empty | No list yet. The first one is made ten minutes after the week ends. |

### A21 Check a list

| Part | Words |
|---|---|
| Title | Week 4 to 10 January · **Prepared** |
| Numbers | To pay **₹12,40,000** · Members **842** · Last week ₹11,85,000 for 810 members |
| By type | Sponsor · Pair · Repurchase · Nano card bonus · Level bonus |
| Taken off | TDS · Admin charge · Nano card |
| Look at these | Waiting for KYC (61) · Blocked (3) · Above the weekly limit (2) · Same PAN (14) |
| Columns | Member ID · Name · PAN · Accounts on this PAN · Earned · Not paid (limit) · Held before · Nano card · TDS · Admin charge · **To pay** · Status |
| Search | Member ID or mobile number |
| Button | I checked this list |
| Check box | **Did you look at the totals and the marked members?** After this, another admin must approve. *Button:* Yes, I checked it |
| Rejected before | An earlier list was rejected by Meena Shah: "The limit was wrong." |

### A22 Approve

| Part | Words |
|---|---|
| Title | Approve the week 4 to 10 January |
| Text | Checked by Meena Shah on 11 January. You approve **₹12,40,000** for **842 members**. After this, the amounts cannot be changed. |
| Field | Your password |
| Button | Approve the payout |
| Second button | Reject |
| Reject box | **Reject this list?** The system makes it again. *Field:* Write why. *Button:* Reject the list |
| Same person | You checked this list, so a different admin must approve it. |

### A23 Bank file

| Part | Words |
|---|---|
| Title | Bank files |
| Text | One file has up to 10,000 people. A person can be in only one file at a time. |
| Button | Make the next bank file |
| Columns | File 1 · People · Total · Made by · Time · Sent, Paid, Failed. *Link:* Download again |
| Warning | This file has full bank account numbers. Do not send it by email or WhatsApp. |
| Still working | The approved amounts are being saved. Please try again in a minute. |
| All done | There is nothing to send to the bank now. |

### A24 Enter the result

| Part | Words |
|---|---|
| Title | What did the bank do? |
| Choice 1 | **The whole file is paid.** *Field:* Bank reference. *Button:* Mark all as paid |
| Choice 2 | **Only some people.** Tick them, then: Paid · Failed · Send again |
| Failed | *Field:* What did the bank say? "The member sees these words." |
| Check | **Mark 842 people as paid?** Each of them gets a message. *Button:* Mark as paid |
| Not possible | Some payouts cannot get this result. Nothing was saved. |

---

# 4. Admins and roles (super admin)

### A30 Admins

| Part | Words |
|---|---|
| Title | Admins |
| Columns | Name · Email · Mobile · Can open · Last login · On or off |
| Button | Add an admin |
| Link | Roles |

### A31 Admin details

| Part | Words |
|---|---|
| Step | Step 1 of 3 |
| Fields | Full name · Mobile · Email (used to log in) |
| Button | Next: choose access |
| Used | This person already has an admin account. |

### A32 Choose access

| Part | Words |
|---|---|
| Step | Step 2 of 3 |
| Title | What can Meena do? |
| Quick choice | **Use a role:** Order staff · Accounts · Product manager · Support |
| Table | One line for each of the 17 modules. Ticks: View · Create · Edit · Delete · Approve · Export |
| Special ticks | Members: Open the member's panel · Give a one-time password · Correct a profile. Customers: Give a one-time password. Payouts: Check |
| Note | Only possible ticks are shown. Any tick also turns on View. |
| Full access | **Super admin.** Can open and change everything. |

### A33 Check and confirm

| Part | Words |
|---|---|
| Step | Step 3 of 3 |
| Title | Is this right? |
| Text | **Meena Shah** can: look at and change Retail Orders · look at Products. Meena cannot open anything else. |
| Field | Your password |
| Button | Create the admin |
| Done | **The one-time password of Meena is K7M2P9XQ4R.** It is shown only now and works for 24 hours. Give it to Meena yourself. *Button:* Copy. *Button:* Done |

**On the page of one admin**

| Button | Check |
|---|---|
| Change access | Asks for your password |
| Give a one-time password | The old password stops working at once. Asks for your password |
| Turn off | **Turn off Meena Shah?** Meena is logged out at once and cannot log in again. *Button:* Turn off |
| Last super admin | The last super admin cannot be turned off. |

### A34 Roles

| Part | Words |
|---|---|
| Text | A role is a ready set of ticks. Changing a role does not change admins who already have access. |
| Button | Add a role |
| Fields | Name of the role · The same ticks as A32 |
| Delete | **Delete the role "Order staff"?** Admins keep their access. *Button:* Delete the role |

---

# 5. Members and customers

### A40 MLM Members

| Part | Words |
|---|---|
| Search | Member ID, mobile number or name (3 letters or more) |
| Filters | Green, Orange, Red · Pending, Active, Blocked · Nano card to send |
| Columns | Member ID · Name · Type · Status · Mobile · Joined · Sponsor |

### A41 One member

| Part | Words |
|---|---|
| Top | Ramesh Patel · ALM1234567 · 🟢 Green · Active · KYC approved |
| Person | Mobile · Email · Date of birth · PAN (last 4) · Address · Language · Last login |
| Place | Sponsor · Below whom · Left or right · Left team, right team |
| Money | Level and pairs · Bought at MRP so far · Income by type · Last 10 orders |
| Same person | Other accounts with this PAN: 2 |
| Nano card | Reached · Amount taken · Card sent. *Button:* The card was sent |

| Button | The box that opens |
|---|---|
| See the tree | Opens A42 |
| Open the member's panel | **You will see the panel as Ramesh sees it.** You can only look. This is written in the activity log. *Button:* Open the panel |
| Give a one-time password | *Fields:* How did you check who this is? · Your password. *Button:* Make the password. Then: "It is shown only now and works for 24 hours." |
| Correct the profile | Opens A43 |
| Block | **Block Ramesh Patel?** Ramesh is logged out and cannot log in. The team below stays. Payouts wait. *Field:* Write why. *Button:* Block |
| Unblock | *Field:* Write why. *Button:* Unblock |

### A42 Tree of a member

| Part | Words |
|---|---|
| Title | Tree of Ramesh Patel |
| Text | Tap a person to go deeper. *Link:* One step up · Back to Ramesh |
| Each person | Name · Member ID · Type · Left count, right count |

### A43 Correct a profile

| Part | Words |
|---|---|
| Title | Correct the profile of Ramesh Patel |
| Text | Change only what is wrong. The old and the new value are both written in the activity log. |
| Fields | Full name · Date of birth · Mobile · Email · PAN |
| Needed | Why? · Photo of the proof |
| Button | Save the correction |
| No proof | Upload a photo or document that proves the change. |
| Note | Bank and Aadhaar details are not changed here. Reject that part in KYC. The member then sends it again. |

### A44 Retail Customers · A45 One customer

| Part | Words |
|---|---|
| Search | Mobile number or name |
| Columns | Name · Mobile · Email · Joined · Blocked |
| One customer | Details · Addresses · Last 20 orders |
| Buttons | Correct the details · Block · Unblock · Give a one-time password *(the same boxes as A41)* |
| Correct the details | *Fields:* Full name · Mobile · Email · Why. A new mobile number is the new login, and the customer is logged out |

### A46 KYC Approval

| Part | Words |
|---|---|
| Tabs | Pending · Approved · Rejected |
| Text | The person who has waited longest is first. |
| Columns | Sent on · Member ID · Name · Mobile · Type |
| Empty | No KYC is waiting. |

### A47 One KYC request

| Part | Words |
|---|---|
| Left side | Photos: PAN · Aadhaar front · Aadhaar back · Passbook. *Button:* Make bigger |
| Right side | Name · Date of birth · PAN · Aadhaar · Name in the bank · Bank · Account number · IFSC · Nominee and relation |
| Text | Compare every number with the photo. |
| Look at this | Other accounts with this PAN: 2 · **This bank account is also used by another person** · ₹4,500 waits for this member |
| Button 1 | Approve |
| Button 2 | Reject |
| Reject box | **What is wrong?** PAN · Aadhaar · Bank · Nominee. *Field:* Tell the member what to do. "The member sees these words." Example: "The photo is dark. Please take it again in good light." *Button:* Reject and tell the member |
| Note | Opening this page is written in the activity log. |

---

# 6. Products

### A50 Products

| Part | Words |
|---|---|
| Search | Name or code |
| Filters | Category · Brand · In the shop, Not in the shop · Low stock |
| Columns | Photo · Name · Code · MRP · DP · Stock · In the shop |
| Button | Add a product |

### A51 Product form

| Part | Words |
|---|---|
| Part 1 | **Name** in English, Hindi, Gujarati · **About the product** in three languages · Photos (at most 10, the first one is the main photo) |
| Part 2 | Code · Category · Brand · Tags · Details, such as "Weight: 1 kg" |
| Part 3, money | MRP · DP · GST % · HSN code |
| Part 4, stock | Tell me when fewer than {10} are left |
| Part 5, flavours and sizes | *Button:* Add a flavour or size. Each one has its own code, price, stock and photos |
| Switch | Show in the shop |
| Cannot be shown yet | **Fill these first:** DP, HSN code. |
| Button | Save |
| DP too high | DP cannot be more than MRP. |
| Code used | Another product already has this code. |

### A52 Stock

| Part | Words |
|---|---|
| Title | Stock of Whey Zest (Mango, 1 kg) |
| Numbers | In the store room 120 · In orders 14 · **Free 106** |
| Button 1 | Add stock. *Field:* How many came? |
| Button 2 | Correct the stock. *Fields:* More or fewer · Write why |
| History | Date · Change · Left · Why · Who |

### A53 Categories and brands

| Part | Words |
|---|---|
| Tabs | Categories · Brands |
| Fields | Name in three languages *(brand: one name)* · Photo · Inside which category · Order · Show in the shop |
| Turning off | All its products are hidden in the shop too. |

---

# 7. Settings

### A60 Income settings

| Part | Words |
|---|---|
| Title | Income settings |
| Text | Active settings are never changed. To change something, make a draft with a new start date. Past income stays the same. |
| Columns | Start date · Active or Draft · Made on |
| Button | Make a new draft |
| Draft exists | There is already a draft. Change that one. |

### A61 Change a draft

| Part | Fields |
|---|---|
| Start | Start date. Help: "It counts from the first full week or month after this day." |
| Joining | Green amount ₹8,990 · Orange minimum · Days a Red place is kept · Days for Orange to become Green: 30 |
| Weekly income | Sponsor ₹500 · Pair ₹1,000 · Weekly limit ₹1,30,000 · Week closes on |
| Monthly income | Orange monthly purchase ₹1,000 · **11 levels:** Name · Pairs from · Commission % · Monthly purchase · Level bonus |
| Nano card | Greens on each side 10 · Card amount ₹500 · Nano members on each side for the bonus 10 · Bonus ₹10,000 |
| Team rating | Good from ₹… · Excellent from ₹… |
| Limits and tax | Accounts on one PAN 7 · Accounts on one mobile 7 · TDS % · Admin charge %. Help: "The company keeps this part of every payout. 0 means nothing is kept." |
| Performance bonus | This bonus cannot be set yet, because its conditions are not decided. |
| Buttons | Save the draft · Activate |

| When | Words |
|---|---|
| Something is empty | **Fill these first:** Orange minimum amount, Weekly closing day, TDS rate. |
| Activate box | **Activate these settings from 1 February 2027?** They cannot be changed after that. A list shows every change: "Orange minimum: empty → ₹500". *Button:* Activate |

### A62 Payment and delivery

| Part | Words |
|---|---|
| Company on the invoice | Name · Address · State · GSTIN |
| Ways to pay | Razorpay: on, off · UPI QR: on, off · Bank transfer: on, off, and keep the order for 2 days (1 to 7). "The secret keys are only in the server. They are never shown here." |
| Razorpay mode | Off · Test · Live |
| Company bank accounts | Bank · Account holder · Account number · IFSC · Type: Current, Savings, Other · Phone of the bank · Opening balance · Note · Buyers can see it · Used or not. *Button:* Add a bank account |
| Note under it | An account is never deleted. Turn it off when it is not used any more. |
| Same account again | This bank account is already in the list. |
| Delivery charges | State, or all of India · Orders from ₹… · Charge ₹…. *Button:* Add a line |
| Couriers | Name · Tracking link · Used or not. *Button:* Add a courier |
| GST rates | Rate · Used or not |
| Not ready | **Before the first order, fill:** Company name, address and GSTIN · Delivery charges · A bank account that buyers can see *(when bank transfer is on)*. |

---

# 8. Website

**How all these pages work:** a list, and a form to add or change one item. The forms have three boxes: English, Hindi and Gujarati. English is needed first.

| Button | Words |
|---|---|
| Add | Add a page / Add a banner / Add news … |
| Save | Save |
| Delete | **Delete "Summer offer"?** This cannot be undone. *Button:* Delete. *Link:* Keep it |
| Language missing | Hindi is empty. People who read Hindi see the English words. |

| Page | Fields | Extra words |
|---|---|---|
| **A70 Pages** | Address of the page · Title · Text · Show on the website | About us, Contact, Privacy, Terms, Delivery, Returns |
| **A71 Banners** | Banner or small box · Title · Second line · Photo · Link · Order · Show | Wide photo for banners, small square picture for boxes |
| **A72 News** | Title · Text · Show from (date) | A date in the future shows it on that day. Empty: it is not shown. |
| **A73 FAQs** | Group · Question · Answer · Order | |
| **A76 Blog** | Address · Title · Short text · Text · Photo · Show from | The same as news |
| **A77 Newsletters** | The same as blog, and: Send it by email | **It is emailed only once.** After that, changes are only on the website. |
| **A79 Gallery** | Photo or video · Album · Title · Photo, or YouTube link · Order · Show | Wrong link: Copy the link of a YouTube video. |

### A74 Reviews

| Part | Words |
|---|---|
| Tabs | To read · Shown |
| Columns | Stars · Words · Product · Name · Order · Date |
| Buttons | Show in the shop · Hide · Delete |
| Note | You cannot change the words of a buyer. |

### A75 Company details

| Part | Words |
|---|---|
| Fields | Logo · Slogan · Browser icon · Phone · WhatsApp · Email · Address · Office hours · Google map · Facebook · Instagram · YouTube · X |
| Help | Browser icon: a small square picture. It is shown on the tab of the browser. Google map: open your place in Google Maps, tap Share, and copy the link. |
| Wrong map link | Copy the link from Google Maps. |
| Note | These are shown on the website and on the Help page of members. |

### A78 Newsletter readers

| Part | Words |
|---|---|
| Columns | Email · Language · Since |
| Button | Delete |
| Empty | Nobody has asked for the newsletter yet. |

### A80 Message to all members (super admin only)

| Part | Words |
|---|---|
| Title | Message to all members |
| Fields | **To whom:** All members · Green · Orange · Red. **Title** and **Text** in three languages |
| Preview | This is how members see it |
| Button | Send the message |
| Check | **Send this to 4,120 Green members?** They see it at once. *Button:* Send. *Link:* Not yet |
| Done | The message is sent. |
| Sent list | Date · To whom · Title. *Button:* Take it back |
| Take back | **Take this message back?** It disappears for everybody. People who already read it have seen it. |

### A81 Message words

| Part | Words |
|---|---|
| Text | Change the words of app messages, SMS and emails. Keep the parts in { }. The system fills them. |
| Columns | Message · App, SMS or Email · On or off |
| Fields | Title · Text in three languages · Approval number (DLT), only for SMS |
| Example | "Your payout of {amount} is approved." → "Your payout of ₹4,275 is approved." |
| No approval number | An SMS needs its approval number before it can be turned on. |

### A82 Sent SMS and email

| Part | Words |
|---|---|
| Filters | Waiting · Sent · Failed |
| Columns | Time · To (partly hidden) · Message · SMS or email · Tries · Result |
| Empty | No SMS or email was sent yet. |

---

# 9. Support

### A85 Tickets

| Part | Words |
|---|---|
| Tabs | Open · Under Process · Closed |
| Filters | Topic |
| Search | Ticket number or member ID |
| Columns | Ticket · Member · Topic · About · Waiting since |
| Empty | No ticket is open. |

### A86 One ticket

| Part | Words |
|---|---|
| Top | T100123 · "My payout did not come" · Earnings and payouts |
| Side | Member: name, ID, type, mobile, **language**. *Link:* Open the member |
| Messages | Member · Support (with your name, only for staff) |
| Field | Write an answer. "The member sees 'Support', not your name." |
| Buttons | Send · Send and close · Change the status |

### A87 Ticket topics

| Part | Words |
|---|---|
| Fields | Name in three languages · Order · Used or not |

---

# 10. Reports and activity log

### A55 Reports

| Card | What it shows |
|---|---|
| **Sales** | Retail and member sales, by day or by month |
| **Income** | What members earned, for every approved week and month |
| **Income details** | Every income: which member, how much, when and why |
| **Members** | All members, or the team of one member |
| **Payments** | Money received, money given back, and money paid to members |
| **GST** | Every product on every invoice, with its tax |
| **TDS** | Tax taken from every payout |

### A56 One report

| Part | Words |
|---|---|
| Fields | From · To, and for some reports: By day or month · Received, Given back, Paid to members · Kind of income · Member ID · Type · Status · Team of (member ID) |
| Button | Show |
| Second button | Download for Excel |
| Totals | At the top of the table |
| Note | Every download is written in the activity log. |
| Too many days | Choose 100 days or less. *(366 for sales and income)* |
| Empty | Nothing in these days. |

**Columns**

| Report | Columns |
|---|---|
| Sales | Date · Retail orders · Retail sales · Retail delivery · Retail refunds · Joining orders · Joining sales · Repurchase orders · Repurchase sales · Member delivery · Total received |
| Income | Week or month · From · To · Members · Sponsor · Pair · Repurchase · Nano bonus · Level bonus · Performance bonus · Total income · TDS · Admin charge · Nano card · To pay · Waiting for KYC · Above the weekly limit |
| Income details | Week or month · From · To · Member ID · Name · Income · Why · Amount · Approved. *Example of Why:* Suresh Kumar (ALM0000012) became Green |
| Members | Member ID · Name · Type · Status · Mobile · Joined · Green since · Sponsor ID · Sponsor · Level · Pairs · Left team · Right team |
| Payments | Time · Order or payout · Member ID · Name · Method · Reference · Amount |
| GST | Invoice · Date · Order · Buyer · State code · Place of supply · Order cancelled · Product · HSN · Quantity · GST % · Before tax · CGST · SGST/UTGST · IGST · Total |
| TDS | Member ID · Name · PAN · From · To · Approved · Income · TDS · Admin charge · Nano card · To the bank |

### A90 Activity log

| Part | Words |
|---|---|
| Title | Activity log |
| Text | Everything that staff changed. Nobody can change or delete this list. |
| Filters | Admin · What · From · To |
| Columns | Time · Admin · What was done · Where · Old value · New value · Reason |

# Content 1: All Pages

Date: 25 December 2026 · Status: Draft, awaiting review

This is the start for the Figma design. It shows **how many pages there are, what each page is for, and the rules for the words**. The words themselves are in the other three files.

| File | What is in it |
|---|---|
| [content-2-member.md](content-2-member.md) | Member panel |
| [content-3-admin.md](content-3-admin.md) | Super admin and staff |
| [content-4-store.md](content-4-store.md) | Online shop |

---

**Documents to share** (same words, one tab for each page):

| Document | Pages |
|---|---|
| [Member portal](https://claude.ai/artifact/2vYdWbGXx5pbSTJ1gbY3hV) | 52 |
| [Super admin](https://claude.ai/artifact/SCwU7rfNuFX3g5YcmmURWS) | 53 |
| [Online store](https://claude.ai/artifact/HZQe8rsAKJpBvjRamXRSp7) | 28 |

When the words are changed in a document, the documents are right and these files must follow.

---

## 1. How many pages

| Part | For whom | Pages |
|---|---|---|
| Member panel | Members, mostly on a phone | **52** |
| Super admin panel | Super admin and staff, on a computer | **53** |
| Store | Everybody, on a phone and a computer | **28** |
| **Total** | | **133** |

The earlier list had 50 pages. Those were only the pages of the 7 main flows. This list has all of them.

**Not every page needs its own design.** Many pages have the same form. For example, most of the 13 website pages of the admin are "a list and a form". See part 5.

---

## 2. Rules for the words

1. **One page, one job, one big button.**
2. **Short.** Usually at most 15 words in a sentence. A button has 1 to 4 words and says what happens: "Pay ₹2,260", not "Submit".
3. **Simple words.** "Papers" next to KYC, "Sent" and not "Dispatched".
4. **The same thing always has the same name.** See the list below.
5. **An error says what happened and what to do next.** It never blames the person.
6. **Colour is never alone.** Always colour, icon and word: 🟢 Green member.
7. **Amounts** like ₹1,30,000. **Dates** like 10 January 2027. Never 10/01/27.
8. **Be honest about money.** Say clearly what is not paid and why. Never promise an income.
9. **Never use "he" or "she".** Use the name, or "you".

**Our words**

| We say | We do not say | Meaning |
|---|---|---|
| Member ID | User ID, username | ALM1234567 |
| Left, right | Leg, team A, team B | The two sides of the tree |
| Brought in by | Referrer, upline | The sponsor |
| My team | Downline, network | Everybody below me |
| Pair | Binary match | One Green on the left and one on the right |
| This month's purchase | Repurchase minimum | What a member must buy every month |
| Payout | Withdrawal, wallet | Money the company sends to the bank |
| One-time password | OTP, temporary login | Given by the sponsor or support, works 24 hours |
| Papers (KYC) | Documents, verification | PAN, Aadhaar, bank and nominee |
| Safe with us | On hold, blocked amount | Money that waits for KYC |

---

## 3. Languages

| Where | Languages |
|---|---|
| Member panel and store | English, Hindi, Gujarati |
| Admin panel | English only |

First you approve the English. Then Hindi and Gujarati are written, and a person who speaks them must read them. **For the designer:** leave about 30% more room, because Hindi and Gujarati words can be longer. Try every design once with Hindi.

---

## 4. The list of all pages

Numbers such as A1.1 are the features in [feature-list.md](feature-list.md).

### Member panel (52 pages)

| Code | Page | Its job | Features |
|---|---|---|---|
| L01 | Log in | Enter with member ID and password | B1.1, B1.2, B1.3 |
| L02 | Set your own password | Replace the one-time password | B1.2 |
| J01 | Choose your language | Only with a link | B1.3 |
| J02 | Welcome | Shows who invited the person | B6.3 |
| J03 | Mobile number | Type it and check it | B6.1 |
| J05 | Your details | Name, date of birth, PAN | B6.1 |
| J06 | You are added | Member ID, one-time password, days left | B6.4, B6.6 |
| J07 | Choose products | Shows if the person becomes Orange or Green | B6.4, B9.3 |
| J08 | Address and summary | Check before paying | B6.4 |
| J09 | Payment | Pay | B6.4 |
| J10 | Done | Now Orange or Green | B6.4, B2.4 |
| M01 | Home | This month's money, and what to do now | B2.1, B2.2, B2.3, B2.4, B2.5 |
| M02 | Products | Find a product | B3.1 |
| M03 | Product | Choose flavour and size | B3.1 |
| M04 | Cart | Check the products | B3.1 |
| M05 | MRP or DP | Only Orange: towards Green, or pay less | B3.2 |
| M06 | Address and summary | Check before paying | B3.1 |
| M07 | Payment | Pay | B3.1, C5.4 |
| M08 | Order placed | Confirmed, and is the month complete | B2.2, B9.2 |
| M09 | My orders | All orders | B3.3 |
| M13 | Order details | Where is it, invoice, review | B3.3, B3.4 |
| M10 | My Team | The tree | B4.1, B4.2, B4.3, B4.4, B6.5 |
| M14 | Team list | Everybody, with filters | B5.1, B5.2 |
| M15 | One person in my team | Details | B5.3 |
| M11 | Add a person | Fill it here, or send a link | B6.2, B6.3 |
| M12 | Person added | Done | B6.1 |
| M20 | My Earnings | One month, by kind | B7.1, B7.2, B7.3, B7.4 |
| M21 | Income details | Every amount with its reason | B7.5, B7.6 |
| M22 | Payouts | Safe, on the way, paid | B8.1, B8.3 |
| M23 | Monthly statement | Paper to print | B8.2 |
| M24 | Payout receipt | Paper to print | B8.3, B8.4 |
| M25 | My level and journey | Level, nano card, way to Green | B9.1, B9.2, B9.3, B9.4 |
| M30 | Start KYC | What is needed | B10.2 |
| M31 | PAN card | Photo | B10.2 |
| M32 | Aadhaar card | Number and photos | B10.2 |
| M33 | Bank account | Where the money goes | B10.3 |
| M37 | Nominee | Name and relation | B10.5 |
| M34 | Check everything | Last look | B10.2 |
| M35 | KYC status | Being checked, approved, or correct it | B10.2 |
| M40 | My Account | Menu | B10.1 |
| M36 | My profile | Look only | B10.1 |
| M41 | Change password | New password | B1.2 |
| M42 | Language | Change it | B1.3 |
| M43 | My addresses | Add and change | B3.1 |
| M44 | Welcome letter | Paper to print | B10.4 |
| M50 | Help | Call, WhatsApp, write | B12.1 |
| M51 | My questions | List | B12.2 |
| M52 | Ask a question | Form | B12.2 |
| M53 | One question | Messages with support | B12.2 |
| M54 | Messages | From the company | B12.3 |
| M55 | Understand the plan | Seven picture cards | B11.1 |
| M56 | News | List and text | B2.5 |

### Super admin panel (53 pages)

Some numbers are not used, such as A04 to A09. They are free for later pages, so nothing is missing.

| Code | Page | Its job | Features |
|---|---|---|---|
| A01 | Admin login | Enter with email | A2.6 |
| A03 | Set your password | First login, or change | A2.6 |
| A02 | Dashboard | What must be done today, and sales minus payouts | A1.1, A1.2, A1.3, A1.4, A1.5 |
| A10 | Retail Orders | List | A4.1, A4.3 |
| A11 | Retail order | Pack, send, cancel, return | A4.2, A4.4, A10.1, A14.4 |
| A12 | Member Orders | List | A6.1, A6.4 |
| A13 | Member order | Pack and send | A6.2, A6.3, A6.4, A14.4 |
| A14 | Returns and refunds | Decide, and save the refund | A10.1, A10.2, A10.4 |
| A15 | Invoices | List and print | A11.1 |
| A20 | Payout lists | All weeks and months | A9.1, A9.2, A9.3, A9.4 |
| A21 | Check a list | Admin 1 | A9.5, A9.6, A9.7 |
| A22 | Approve | Admin 2 with password | A9.5, A9.6 |
| A23 | Bank file | Make and download | A9.8 |
| A24 | Enter the result | Paid or failed | A9.5 |
| A30 | Admins | List | A2.1, A2.5, A2.7 |
| A31 | Admin details | Name, mobile, email | A2.1 |
| A32 | Choose access | Ticks for each module | A2.2, A2.3 |
| A33 | Check and confirm | Password, one-time password | A2.1 |
| A34 | Roles | Ready sets of ticks | A2.4 |
| A40 | MLM Members | List | A5.1, A5.3 |
| A41 | One member | Everything about one member | A5.2, A5.3, A5.5, A5.6 |
| A42 | Tree of a member | Look at the tree | A5.4 |
| A43 | Correct a profile | With reason and proof | A5.7 |
| A44 | Retail Customers | List | A3.1 |
| A45 | One customer | Details, block | A3.2, A3.3 |
| A46 | KYC Approval | List | A7.1 |
| A47 | One KYC request | Compare and decide | A7.2, A7.3, A7.4, A7.5 |
| A50 | Products | List | A8.1, A8.3, A8.4 |
| A51 | Product form | Add and change | A8.1, A8.5, A8.6 |
| A52 | Stock | Add and correct | A8.3 |
| A53 | Categories and brands | Lists | A8.2 |
| A60 | Income settings | All versions | A13.8 |
| A61 | Change a draft | All amounts and levels | A13.1, A13.2, A13.3, A13.4, A13.5, A13.6, A13.7, A13.9, A13.10, A13.11 |
| A62 | Payment and delivery | Razorpay, QR, bank transfer, the company's bank accounts, charges, couriers | A14.1, A14.2, A14.3, A14.5 |
| A70 | Pages | About, privacy and others | A15.1 |
| A71 | Banners | Home page of the shop | A15.2 |
| A72 | News | Write news | A15.3 |
| A73 | FAQs | Questions and answers | A15.4 |
| A74 | Reviews | Show or delete | A15.5 |
| A75 | Company details | Logo, slogan, browser icon, phone, map, links | A15.6, A15.11 |
| A76 | Blog | Write articles | A15.7 |
| A77 | Newsletters | Write and email | A15.8 |
| A78 | Newsletter readers | List | A15.8 |
| A79 | Gallery | Photos and videos | A15.9 |
| A80 | Message to all members | Super admin only | A15.10 |
| A81 | Message words | App, SMS, email | D2.1 |
| A82 | Sent SMS and email | What failed | D2.1 |
| A85 | Tickets | List | A16.1 |
| A86 | One ticket | Answer | A16.2 |
| A87 | Ticket topics | List | A16.3 |
| A55 | Reports | Choose one | A12.1, A12.2, A12.3, A12.4, A12.6 |
| A56 | One report | Look and download | A12.5, A11.2, A11.3 |
| A90 | Activity log | Who did what | A17.1, A17.2, A17.3 |

### Store (28 pages)

| Code | Page | Its job | Features |
|---|---|---|---|
| S01 | Home | Banners, categories, new products | C1.1 |
| S02 | Products | Search and filter | C2.1, C2.2 |
| S03 | Product | Price, choices, reviews | C3.1, C3.2, C3.3 |
| S04 | Cart | Check the products | C4.1 |
| S07 | Address and summary | Check before paying | C4.2 |
| S08 | Payment | Pay | C5.1, C5.2, C5.3, C5.4 |
| S09 | Order placed | Done | C5.3 |
| S05 | Log in | With mobile number | C6.1 |
| S06 | Create an account | Form | C6.1 |
| S10 | My account | Menu | C6.2 |
| S11 | My orders | List | C6.2 |
| S12 | Order details | Where is it, invoice, review | C7.1, C7.3, C3.2 |
| S13 | Saved products | Wishlist | C6.2 |
| S14 | My addresses | Add and change | C6.2 |
| S15 | Change password | New password | C6.1 |
| S16 | Become a member | How to join | C6.3 |
| S27 | Messages | About orders | D2.1 |
| S17 | Blog | List | C1.3 |
| S18 | One article | Read | C1.3 |
| S19 | Newsletters | List and sign up | C1.4 |
| S20 | One newsletter | Read | C1.4 |
| S28 | Newsletter stopped | After the link in the email | C1.4 |
| S21 | Gallery | Photos and videos | C1.5 |
| S22 | Text pages | About, privacy, terms, delivery, returns | C1.2 |
| S23 | Questions and answers | FAQ | C1.2 |
| S24 | Contact | Phone and address | C1.2 |
| S25 | News | List and text | C1.2 |
| S26 | Page not found | Way back | C1.1 |

---

## 5. What to design first in Figma

Do not draw every page one by one. First make the parts, then the page types, then only the special pages.

| Step | Design | Used for |
|---|---|---|
| 1 | Colours, letters, buttons, fields, status marks, messages, empty and error boxes | Every page |
| 2 | Three frames: member panel on a phone, admin on a computer, store on both | Every page |
| 3 | Page types: list · details · form · step-by-step form · done · paper to print · text page | Most of the pages |
| 4 | Special member pages: **M01 Home, M10 My Team, M20 My Earnings, M05 MRP or DP, J07 Choose products** | These need the most care |
| 5 | Special admin pages: **A02 Dashboard, A21 Check a list, A47 KYC request, A32 Choose access, A61 Income settings** | These too |
| 6 | Special store pages: **S01 Home, S03 Product** | |

For each page, design also: nothing there yet, an error, and (on M01, M02 and M10) Green, Orange and Red.

---

## 6. Needed from the client

| What | Where |
|---|---|
| Company name, slogan, logo, browser icon, address, Google map, phone, WhatsApp, office hours | Everywhere, M50, S24 |
| Product photos and texts | S01, S03, M03 |
| Banners and their titles | S01 |
| About us: facts about the company | S22 |
| Final text of the welcome letter | M44 |
| Orange minimum, Red days, team rating amounts, weekly closing day | J07, J06, M01 |
| Delivery and return days | S22 |
| Privacy, terms, returns and nominee: checked by a lawyer | S22, M37 |

---

## 7. The list of all levels (done)

M25 shows all 11 levels. `GET /api/member/home` gives them since 28 December 2026: `level.all`, with name, pairs needed and commission. No new API was needed.

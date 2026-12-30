# How the pages (frontend) are built

Status, 29 December 2026: **A01 Login, A02 Dashboard and A03 Set your own password are made in React** and use the real APIs.

## The folders

| Folder | What is in it | Example |
|---|---|---|
| `src/app/admin/` | Only the addresses. Each file is a few lines and opens one page | `/admin/login` |
| `src/features/admin/` | The pages, one folder for each part | `auth`, `dashboard` |
| `src/features/admin/shell/` | What is around every admin page: menu, top line, my password | `menu.ts` |
| `src/features/admin/work/` | The lists of waiting work in the side panel, with their buttons | `lists/kyc.tsx` |
| `src/components/` | Small parts that every page can use | Button, Field, Drawer |
| `src/lib/` | The connection to the APIs, and how money and dates are written | `api.ts`, `format.ts` |
| `src/styles/` | Colors and the font, in one place | `admin.css` |
| `src/server/` | The backend, as before. `page.ts` checks who may open a page | `page.ts` |

Every part has its own style file beside it. For example: `Button.tsx` and `Button.module.css`.

## To add the next admin page

1. Make a folder in `src/features/admin/`, for example `retail-orders`.
2. Make the address: `src/app/admin/(panel)/retail-orders/page.tsx`.
3. Give the menu item its `href` in `src/features/admin/shell/menu.ts`.

The menu, the top line, the login check and the access check are then already there.

## Rules

- Pages never read the database. They only use the APIs.
- Each API checks the access again. A hidden button is only for a clean page, not for safety.
- The main colors come from `src/styles/admin.css`. Only a shade that is used in one place stays in the style file of that part.
- Every page must look right on a phone (375), a small computer (1024) and a big screen (1600).

## Open it on this computer

`npm run dev`, then open `http://localhost:3000/admin`. The first super admin is made with `npm run admin:create`.

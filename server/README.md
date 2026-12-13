# LawSaathi Advocate API

Server for the advocate diary in `../advocate/`. It runs on Cloudflare Workers with a D1 database, so there is no machine to look after, and the free plan is enough for a chamber or a small firm.

What it does:

- **Sign-in with WhatsApp**: a 6-digit code goes to the advocate's WhatsApp number. Set `ALLOWED_PHONES` to limit sign-in to your own numbers.
- **Sync**: the app sends its matters to the server and gets them back, so they survive a lost phone and match across devices.
- **Order checks by CNR**: every 30 minutes from 8 am to midnight IST, matters whose hearing date has come with no order on file are looked up, each at most once every 3 hours. New orders and next dates are written into the matter's status log, marked "from eCourts".
- **WhatsApp alerts** (all IST, each sent once):
  - evening digest of the next day's board, at the advocate's chosen time (default 7:30 pm)
  - new order and next date, as soon as they are found
  - 9 am reminder of matters whose date passed with no update
  - client update with the order and next date: from the app's "Send client update" button, or automatically for clients who agreed to it
- **Delivery receipts**: Meta's webhook marks each message sent, delivered, read or failed; the app shows the last few.

## Where orders come from

There is no public eCourts API, and the eCourts sites are behind a captcha, so this server does not scrape them. `ECOURTS_PROVIDER` picks the source:

| Value | Source |
|---|---|
| `mock` | Test data: every passed hearing gets an "adjourned" order and a new date. The default, for trying the server. |
| `http` | A licensed case-status data provider, or your own service in front of one. |
| `off` | No checks. Alerts still work from what advocates record in the app. |

With `http`, the server calls `GET {ECOURTS_API_URL}/cases/{CNR}` with `Authorization: Bearer {ECOURTS_API_KEY}` and expects:

```json
{
  "status": "Pending",
  "next_hearing_date": "2027-01-12",
  "stage": "Arguments",
  "orders": [{ "date": "2026-12-10", "url": "https://...", "summary": "Adjourned at request of respondent" }]
}
```

A provider that answers in another shape needs one change: `normalize()` in `src/ecourts.js`.

## Try it on your computer

```sh
cd server
npm install
cp .dev.vars.example .dev.vars        # DEV_MODE=1, WhatsApp in dry-run
npm run db:local
npm run dev                           # http://localhost:8787
```

In the app, open **Alerts → WhatsApp alerts server**, enter `http://localhost:8787` and any mobile number. In development the login code appears on screen, and messages are recorded in the `outbox` table instead of being sent.

Tests: `npm test` (unit) and `npm run e2e` (starts the Worker locally and runs sign-in, sync, an order check, every alert, and repeat-alert protection).

## Put it online

1. **Cloudflare**
   ```sh
   npx wrangler login
   npx wrangler d1 create lawsaathi-advocate     # paste the database_id into wrangler.toml
   npm run db:remote
   npm run deploy                                # prints https://lawsaathi-advocate-api.<you>.workers.dev
   ```
   In `wrangler.toml`, set `ALLOWED_ORIGINS` to where the app is served (the GitHub Pages address is already there) and, for a private server, `ALLOWED_PHONES`.

2. **WhatsApp Business Cloud API** (Meta)
   1. At developers.facebook.com, create an app of type Business and add the WhatsApp product.
   2. Add a business phone number (one not used in the WhatsApp app) and note its **Phone number ID**.
   3. In Business Settings, create a system user, give it the app and the WhatsApp account, and generate a permanent token with `whatsapp_business_messaging` and `whatsapp_business_management`.
   4. Create the five templates below in WhatsApp Manager, language English (`en`), and wait for approval.
   5. Store the secrets:
      ```sh
      npx wrangler secret put WHATSAPP_TOKEN
      npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
      npx wrangler secret put WHATSAPP_APP_SECRET      # App settings → Basic → App secret
      npx wrangler secret put WHATSAPP_VERIFY_TOKEN    # any long random text you choose
      ```
   6. Webhook: callback URL `https://<your worker>/webhooks/whatsapp`, the same verify token, and subscribe to the `messages` field.
   7. Set `WHATSAPP_DRY_RUN = "0"` in `wrangler.toml` and deploy again.

   Meta charges for each template message sent; see Meta's current WhatsApp pricing for India. Clients should agree to receive updates before you tick "Client agreed to receive updates on WhatsApp" on their matter: WhatsApp requires opt-in for business messages.

3. **Order source**: when you have a case-status provider, set `ECOURTS_PROVIDER = "http"` and `ECOURTS_API_URL`, then `npx wrangler secret put ECOURTS_API_KEY`.

### WhatsApp templates

Names must match exactly. Each `{{n}}` is filled by the server in this order.

| Name | Category | Text |
|---|---|---|
| `hearing_digest` | Utility | LawSaathi diary: your board for {{1}} has {{2}} matters. {{3}}. Open the app for VC links and files. |
| `order_update` | Utility | LawSaathi diary: a new order in {{1}} ({{2}}) dated {{3}}: {{4}}. Next date of hearing: {{5}}. |
| `missing_update` | Utility | LawSaathi diary: {{1}} matters listed up to {{2}} still have no update: {{3}}. Please record the order and next date. |
| `client_update` | Utility | Dear {{1}}, update in your matter {{2}} before {{3}}: {{4}}. Next date of hearing: {{5}}. Regards, {{6}} |
| `login_code` | Authentication | Use Meta's standard authentication template with a "Copy code" button. |

Examples to give Meta when creating them: `Mon 14 Dec 2026`, `3`, `1) Singh v. UoI (WP 9021/2026), Delhi HC Court 12, item 33`, `Kapoor v. State`, `Bail Appln. 2214/2026`, `Adjourned; reply in 2 weeks`, `Tue 12 Jan 2027`, `Adv. R. Mehra`.

## API

All `/api` routes except health and login take `Authorization: Bearer <token>`.

| Route | |
|---|---|
| `GET /api/health` | WhatsApp mode and order source |
| `POST /api/login/start` `{phone}` | sends the login code |
| `POST /api/login/verify` `{phone, code, name}` | returns `{token, user}` |
| `POST /api/logout` | |
| `GET`, `PUT /api/me` `{name, email, prefs}` | prefs: `eve`, `order`, `miss`, `judg`, `autoClient`, `time` |
| `GET /api/state` | the advocate's matters |
| `PUT /api/state` `{cases}` | replaces them; eCourts findings are kept |
| `POST /api/cases/:id/check` | look this matter up now (once per 5 minutes) |
| `POST /api/cases/:id/notify-client` | send the client update |
| `POST /api/test-message` | send yourself tomorrow's digest |
| `GET /api/outbox` | last 30 messages and their delivery status |
| `GET`, `POST /webhooks/whatsapp` | Meta's webhook |

## Security

- Login codes and session tokens are stored only as SHA-256 hashes. Codes last 10 minutes, allow 5 tries and one request a minute.
- Webhook posts must carry Meta's `X-Hub-Signature-256`.
- Login codes are never written to the outbox.
- `DEV_MODE=1` shows login codes in the API response: use it only on your own computer.
- Client names, numbers and case details are personal data: keep the server's Cloudflare account to the people in your chambers who need it.

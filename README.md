# LawSaathi Marriage Registration

Website for LawSaathi's marriage registration and court marriage help service in Delhi.

Live site (after GitHub Pages is switched on): https://mukesh32narayan-lgtm.github.io/lawsaathi-marriage/

- `index.html`: the whole site (styles and script included)
- WhatsApp number for enquiries: set in `CONFIG` near the bottom of `index.html`
- `sitemap.xml`: for Google Search Console

## LawSaathi Advocate diary (`advocate/`)

A case-diary web app for advocates. Open `advocate/index.html` (or `/advocate/` on GitHub Pages).

- **Today**: the day's board sorted by item number, one-tap Join VC, record what happened, the order and the next date; tomorrow's digest for WhatsApp
- **Cases**: register with court, room, item, CNR, client and a dated status log; filters for today, next 7 days, update pending, disposed
- **VC links**: Supreme Court, all 25 High Courts and the 7 Delhi district court complexes, with links to each court's official site and eCourts status; save your own courtroom VC links
- **Alerts**: listed today or tomorrow, hearings left without an update, orders recorded with next date, each with a "send to client" WhatsApp message; notification preferences
- **Templates**: adjournment, exemption (BNSS 228/355), regular bail (BNSS 483), vakalatnama, Section 138 NI Act notice, client update; fill from a case, copy, print, WhatsApp or email; add your own with `{{fields}}`
- **Judgments**: starter set of landmark SC and HC rulings with holdings; add recent ones and share them

Data stays in the browser (localStorage) until you connect the server.

## Server (`server/`)

A Cloudflare Worker with a D1 database: sign-in by WhatsApp code, sync of matters, order and next-date checks by CNR through a case-status provider, and WhatsApp Business alerts (evening digest, new order, missing update, client update). Setup in `server/README.md`.

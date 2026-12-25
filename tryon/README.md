# Try it on

A virtual fitting room. Add a photo of yourself and a photo of a cloth, and see it on you.

| | Quick preview | Realistic photo |
|---|---|---|
| How it works | Finds the body, cuts out the cloth and places it on top. You can move, stretch and erase. | An AI model redraws the photo with the cloth worn. |
| Cost | Free | About $0.075 a picture (FASHN credits, minimum purchase $7.50; check current prices) |
| Photos | Stay on the visitor's device | Sent to FASHN, an outside service |
| Needs | Any web host | This Worker and a FASHN API key |

The realistic button stays hidden until a key is set.

## Run it

```sh
npm run dev      # opens on http://localhost:8787
npm test
```

## Put it online (Cloudflare)

```sh
npx wrangler@4 login
npm run deploy
npx wrangler@4 secret put FASHN_API_KEY   # optional: switches on realistic photos
```

Get a key at https://app.fashn.ai. To test it locally, put `FASHN_API_KEY=...` in `.dev.vars` (ignored by git). Never put the key in `public/`.

For the quick preview alone, any static host can serve the `public/` folder.

## Good to know

- Best results: one person, facing the camera, arms slightly away from the body; the cloth laid flat on a plain, contrasting background.
- People must confirm that the photo is of a consenting adult. The Worker checks this too, and asks FASHN to refuse underwear, swimwear and revealing clothes.
- Each visitor is limited to 5 realistic photos a minute (`wrangler.toml`). There is no daily cap, so your FASHN credit balance is the spending limit.

## Files

- `public/fit.js`: cut-out, measuring and fitting
- `public/app.js`: the page
- `worker.js`: serves the page and calls FASHN
- `public/vendor/pose`: Google MediaPipe Pose (Apache 2.0), which finds the body in the browser

# LawSaathi Marriage Registration

Website for LawSaathi's marriage registration and court marriage help service in Delhi.

Live site (after GitHub Pages is switched on): https://mukesh32narayan-lgtm.github.io/lawsaathi-marriage/

- `index.html`: the whole site (styles and script included)
- WhatsApp number for enquiries: set in `CONFIG` near the bottom of `index.html`
- `sitemap.xml`: for Google Search Console

## Face pulse check (`pulse/`)

A separate web app that estimates heart rate from the front camera. It is not linked from the LawSaathi site.

- `pulse/index.html`: the app. It needs an `https://` address (or `localhost`) for the camera to work
- `pulse/pulse.mjs`: the heart-rate calculation. Test with `node --test pulse/pulse.test.mjs`
- `pulse/face.tflite`: Google MediaPipe BlazeFace face-finding model (Apache 2.0). Its runtime loads from jsDelivr
- Body temperature is typed in from a thermometer, because an ordinary camera cannot measure it
- Try it locally: `python3 -m http.server`, then open `http://localhost:8000/pulse/`

It gives estimates only and is not a medical device.

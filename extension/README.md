# AzkarV1 Chrome Extension

AzkarV1 is a Manifest V3 Chrome extension that provides:

- A randomized Azkar popup (IDs 52-128 only)
- A compact floating prayer reminder widget
- GPS-first prayer times with city/country fallback
- Daily prayer-time caching through Aladhan API
- User settings saved in `chrome.storage.local`

## Features

1. Azkar popup appears on a user-configurable timer (default 1 minute)
2. Popup auto-hides after a short duration and does not overlap itself
3. Popup text is selected randomly from `azkar.json` with strict ID range `52-128`
4. Compact widget shows next prayer + live countdown
5. At 15 minutes before prayer: widget turns red + one-time beep alert
6. Location flow:
   - Primary: `navigator.geolocation`
   - Fallback: manual city/country input

## File Structure

```text
extension/
  manifest.json
  background.js
  content.js
  popup.html
  popup.js
  styles.css
  azkar.json
  sample-api-response.json
  sounds/
    beep.mp3
```

## API Configuration (Aladhan)

- Method used: `method=3`
- GPS URL:
  - `https://api.aladhan.com/v1/timings/{date}?latitude={lat}&longitude={lng}&method=3`
- City URL:
  - `https://api.aladhan.com/v1/timingsByCity?city={city}&country={country}&method=3`

Prayer times are fetched once per date and cached in `chrome.storage.local`.

## Load Extension in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select: `C:\Users\PC\OneDrive\Documents\New project\extension`.

## Notes

- `sounds/beep.mp3` is a placeholder; the extension falls back to Web Audio if needed.
- Settings panel includes required controls:
  - Enable/disable popup
  - Change popup interval
  - Enable/disable sound
  - Reset widget position

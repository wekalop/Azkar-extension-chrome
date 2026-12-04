# AzkarV1 — أذكار ومواقيت الصلاة

A Manifest V3 Chrome extension: gentle azkar reminders and a live prayer-time countdown.

## Features

- **Popup dashboard**: Hijri date, next prayer hero with live countdown and progress since the
  previous prayer, today's timetable (past / next / soon states), and a zikr card with shuffle & copy.
- **Settings tab**: switches, segmented intervals (5–60 min), category filters, alert lead time,
  sound preview, widget reset, GPS or city/country location, and calculation method.
- **On-page prayer widget**: draggable, click to collapse into a pill, hover × to hide on that page.
  Turns amber when the prayer is near. Rendered in a closed Shadow DOM, so page CSS can't break it
  and it can't break the page.
- **Zikr notifications**: shown only in the visible tab, one at a time across all tabs. On-screen time
  scales with text length, and hovering pauses it (Esc closes). Quranic duas are shown in ﴿ ﴾ with
  their surah and ayah reference.
- **Prayer alerts**: a "prayer is near" notice and an "it's time for prayer now" notice, each with a
  soft generated chime (optional).
- **Light & dark mode**, RTL-first layout, keyboard and screen-reader support, reduced-motion support.

## Location & privacy

Location is set from the popup only (GPS or city/country), never per website, so sites never
trigger location prompts. City input is checked against the API before it replaces a working
location. Times come from [Aladhan](https://aladhan.com) and are cached locally for yesterday,
today and tomorrow.

## Files

```text
extension/
  manifest.json
  shared.js      helpers shared by all contexts (time math, formatting, azkar filtering, chime)
  background.js  fetching, caching, location validation
  content.js     widget + notifications (Shadow DOM)
  content.css    styles injected into the shadow root
  popup.html / popup.css / popup.js   dashboard + settings (also used as the options page)
  azkar.json
```

## Load in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick this `extension` folder (or **Reload** if it's already loaded).

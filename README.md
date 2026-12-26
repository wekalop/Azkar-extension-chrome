# 🕌 Azkar Chrome Extension

Gentle azkar reminders and a live prayer-time countdown, right in your browser.

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/dfgallpiiognljchphiapbmoaifflmkg)**

![Overview](store/screenshots/01-overview.png)

---

## ✨ Features

- 🕌 **Popup dashboard**
  Hijri date, next-prayer card with a live countdown and progress bar, today's timetable, and a zikr card with shuffle and copy.

- 📿 **Azkar notifications**
  A calm card that appears while you browse, only in the tab you're looking at and one at a time across tabs. Hover to pause, Esc to close. Quranic duas are shown in ﴿ ﴾ with their surah and ayah.

- ⏱️ **On-page prayer widget**
  Draggable, collapsible to a small pill, and turns amber as the prayer gets close. Rendered in a closed Shadow DOM, so page styles never break it and it never breaks the page.

- ⏰ **Prayer alerts**
  A "prayer is near" notice (5–30 minutes before, your choice) and an "it's time now" notice, with an optional soft chime.

- 📍 **Location & calculation methods**
  GPS or city/country, validated before saving. Choose from 14 calculation methods (Egyptian General Authority, Umm al-Qura, MWL, and more).

- 🎛️ **Settings**
  Interval (5 min – 1 hour), azkar categories, alert lead time, sound preview, widget reset.

- 🌙 Light and dark mode, RTL-first layout, keyboard and screen-reader support, reduced-motion support.

| Zikr notification | Prayer alert |
| --- | --- |
| ![Zikr](store/screenshots/02-zikr.png) | ![Alert](store/screenshots/03-alert.png) |

| Settings | Dark mode |
| --- | --- |
| ![Settings](store/screenshots/04-settings.png) | ![Dark](store/screenshots/05-dark.png) |

---

## 🛠️ Tech Stack

- JavaScript (vanilla), Chrome Extension Manifest V3
- [Aladhan Prayer Times API](https://aladhan.com)
- HTML / CSS, Web Audio, Shadow DOM

## 🔒 Privacy

Your location is set only from the extension's own popup (never per website) and is stored locally with your settings. It is sent only to the Aladhan API to calculate prayer times. There are no analytics or accounts.

---

## 📦 Installation (Manual)

1. Clone the repository:
   ```bash
   git clone https://github.com/wekalop/Azkar-extension-chrome.git
   ```
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the repository folder.

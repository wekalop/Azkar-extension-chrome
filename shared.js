// Shared helpers used by the background worker, popup and content script.
// Exposed as a single global so it works with importScripts, <script> and content scripts.
(function (root) {
  const PRAYER_ORDER = ["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"];

  const PRAYER_NAME_AR = {
    Fajr: "الفجر",
    Sunrise: "الشروق",
    Dhuhr: "الظهر",
    Asr: "العصر",
    Maghrib: "المغرب",
    Isha: "العشاء"
  };

  const DEFAULT_SETTINGS = {
    azkarEnabled: true,
    azkarIntervalMinutes: 10,
    azkarCategories: [],
    widgetEnabled: true,
    widgetCollapsed: false,
    prayerSoundEnabled: true,
    prayerAlertMinutes: 15,
    calcMethod: 5
  };

  const CALC_METHODS = [
    { id: 5, label: "الهيئة المصرية العامة للمساحة" },
    { id: 4, label: "أم القرى - مكة المكرمة" },
    { id: 3, label: "رابطة العالم الإسلامي" },
    { id: 2, label: "الجمعية الإسلامية لأمريكا الشمالية" },
    { id: 1, label: "جامعة العلوم الإسلامية - كراتشي" },
    { id: 8, label: "منطقة الخليج" },
    { id: 9, label: "الكويت" },
    { id: 10, label: "قطر" },
    { id: 16, label: "دبي" },
    { id: 13, label: "رئاسة الشؤون الدينية - تركيا" },
    { id: 21, label: "المغرب" },
    { id: 19, label: "الجزائر" },
    { id: 18, label: "تونس" },
    { id: 23, label: "الأردن" }
  ];

  const AZKAR_ID_RANGE = { min: 52, max: 128 };

  function getDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function addDays(date, days) {
    const copy = new Date(date.getTime());
    copy.setDate(copy.getDate() + days);
    return copy;
  }

  function combineTime(dateKey, hhmm) {
    const [y, mo, d] = dateKey.split("-").map(Number);
    const [h, mi] = String(hhmm || "00:00").split(":").map((v) => Number(v) || 0);
    return new Date(y, mo - 1, d, h, mi, 0, 0);
  }

  // Returns { previous, next } where each is { name, time, dateKey } or null.
  function getPrayerWindow(now, cache) {
    const todayKey = getDateKey(now);
    const yesterdayKey = getDateKey(addDays(now, -1));
    const tomorrowKey = getDateKey(addDays(now, 1));
    const today = cache?.[todayKey];
    if (!today?.timings) {
      return { previous: null, next: null, needsTomorrow: false };
    }

    const list = PRAYER_ORDER.map((name) => ({
      name,
      dateKey: todayKey,
      time: combineTime(todayKey, today.timings[name])
    }));

    const nextIndex = list.findIndex((p) => p.time.getTime() > now.getTime());
    if (nextIndex > 0) {
      return { previous: list[nextIndex - 1], next: list[nextIndex], needsTomorrow: false };
    }

    if (nextIndex === 0) {
      const yIsha = cache?.[yesterdayKey]?.timings?.Isha || today.timings.Isha;
      return {
        previous: { name: "Isha", dateKey: yesterdayKey, time: combineTime(yesterdayKey, yIsha) },
        next: list[0],
        needsTomorrow: false
      };
    }

    const tomorrow = cache?.[tomorrowKey];
    const fajr = tomorrow?.timings?.Fajr || today.timings.Fajr;
    return {
      previous: list[list.length - 1],
      next: { name: "Fajr", dateKey: tomorrowKey, time: combineTime(tomorrowKey, fajr) },
      needsTomorrow: !tomorrow
    };
  }

  function formatCountdown(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(s).padStart(2, "0");
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function formatCountdownShort(ms) {
    const totalMin = Math.max(1, Math.round(ms / 60000));
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h === 0) return `${m} د`;
    if (m === 0) return `${h} س`;
    return `${h} س ${m} د`;
  }

  function formatTime12(hhmm) {
    const [hRaw, mRaw] = String(hhmm || "00:00").split(":");
    const h = Number(hRaw) || 0;
    const m = String(Number(mRaw) || 0).padStart(2, "0");
    const suffix = h < 12 ? "ص" : "م";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${m} ${suffix}`;
  }

  function formatTimeFromDate(date) {
    return formatTime12(`${date.getHours()}:${date.getMinutes()}`);
  }

  function normalizeText(input) {
    return String(input || "")
      .replace(/\\[nrt]/g, " ")
      .replace(/'\s*,\s*'/g, " ")
      .replace(/\\/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function filterAzkar(list, categories) {
    const wanted = Array.isArray(categories) && categories.length > 0 ? new Set(categories) : null;
    return (Array.isArray(list) ? list : [])
      .filter((item) => {
        const id = Number(item?.id);
        return Number.isInteger(id) && id >= AZKAR_ID_RANGE.min && id <= AZKAR_ID_RANGE.max;
      })
      .map((item) => {
        let text = normalizeText(item.text);
        let reference = "";
        // Quranic duas end with a reference like: "…". [البقرة - 201]
        const ref = text.match(/\s*\[([^\]]+)\]\.?\s*$/);
        if (ref) {
          reference = ref[1].replace(/\s*-\s*/, " · ").trim();
          text = text.slice(0, ref.index);
        }
        text = text.replace(/^["“«\s]+|["”»\s.]+$/g, "").trim();
        if (reference) text = `﴿${text}﴾`;
        else if (!/[.!؟]$/.test(text)) text += ".";
        return {
          id: item.id,
          text,
          reference,
          source: normalizeText(item.source),
          category: normalizeText(item.category || item.source),
          count: Number(item.count) || 1
        };
      })
      .filter((item) => item.text.length > 0)
      .filter((item) => !wanted || wanted.has(item.category));
  }

  function pickRandom(list, excludeId) {
    if (!list.length) return null;
    if (list.length === 1) return list[0];
    let item;
    do {
      item = list[Math.floor(Math.random() * list.length)];
    } while (item.id === excludeId);
    return item;
  }

  function formatCount(count) {
    if (count <= 1) return "";
    if (count === 2) return "مرتان";
    if (count <= 10) return `${count} مرات`;
    return `${count} مرة`;
  }

  // A soft two-note chime generated with Web Audio (no asset needed).
  function playChime(volume = 0.35) {
    try {
      const Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const notes = [
        { freq: 659.25, at: 0 },
        { freq: 880, at: 0.22 },
        { freq: 1318.5, at: 0.44 }
      ];
      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = note.freq;
        const start = ctx.currentTime + note.at;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.1);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 1.2);
      }
      setTimeout(() => ctx.close().catch(() => {}), 2000);
    } catch (_error) {
      // Audio is best effort.
    }
  }

  root.AzkarShared = {
    PRAYER_ORDER,
    PRAYER_NAME_AR,
    DEFAULT_SETTINGS,
    CALC_METHODS,
    AZKAR_ID_RANGE,
    getDateKey,
    addDays,
    combineTime,
    getPrayerWindow,
    formatCountdown,
    formatCountdownShort,
    formatTime12,
    formatTimeFromDate,
    normalizeText,
    filterAzkar,
    pickRandom,
    formatCount,
    playChime
  };
})(typeof self !== "undefined" ? self : window);

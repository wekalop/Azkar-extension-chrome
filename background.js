importScripts("shared.js");

const { DEFAULT_SETTINGS, PRAYER_ORDER, getDateKey, addDays } = self.AzkarShared;

const DAILY_ALARM_NAME = "azkarv1-daily-prayer-sync";
const activeFetches = new Map();

chrome.runtime.onInstalled.addListener(async (details) => {
  await initializeDefaults();
  await ensureAlarm();
  await syncPrayerTimes().catch(() => {});

  // First run: open the settings page so the user can set their location right away.
  if (details.reason === "install") {
    chrome.runtime.openOptionsPage().catch(() => {});
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
  await syncPrayerTimes().catch(() => {});
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== DAILY_ALARM_NAME) return;
  await syncPrayerTimes().catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.calcMethod || changes.locationData || changes.locationMode) {
    // Cached days carry their method + location signature, so stale entries refetch on their own.
    syncPrayerTimes(false).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((payload) => sendResponse({ ok: true, ...payload }))
    .catch((error) => sendResponse({ ok: false, error: error.message || "UNKNOWN_ERROR" }));
  return true;
});

async function handleMessage(message) {
  switch (message?.type) {
    case "GET_PRAYER_TIMES": {
      const dateKey = message.dateKey || getDateKey(new Date());
      const data = await ensurePrayerTimesForDate(dateKey, Boolean(message.force));
      return { data };
    }
    case "FORCE_REFRESH_PRAYER_TIMES": {
      const data = await syncPrayerTimes(true);
      return { data };
    }
    case "SET_LOCATION": {
      // Validate the location against the API first, then commit it — so a typo never
      // replaces a working location.
      const { mode, data: locationData } = message;
      if (!mode || !locationData) throw new Error("INVALID_LOCATION_PAYLOAD");
      const { calcMethod } = await chrome.storage.local.get(["calcMethod"]);
      const method = Number(calcMethod) || DEFAULT_SETTINGS.calcMethod;
      const todayKey = getDateKey(new Date());
      const result = await fetchPrayerTimes(todayKey, mode, locationData, method);
      result.locationSig = locationSignature(mode, locationData);
      const { prayerTimesCache = {} } = await chrome.storage.local.get(["prayerTimesCache"]);
      prayerTimesCache[todayKey] = result;
      await chrome.storage.local.set({
        locationMode: mode,
        locationData,
        locationSetupDone: true,
        prayerTimesCache
      });
      return { data: result };
    }
    case "OPEN_SETTINGS": {
      try {
        await chrome.action.openPopup();
      } catch (_error) {
        await chrome.runtime.openOptionsPage();
      }
      return {};
    }
    default:
      throw new Error("UNSUPPORTED_MESSAGE_TYPE");
  }
}

async function initializeDefaults() {
  const stored = await chrome.storage.local.get([...Object.keys(DEFAULT_SETTINGS), "prayerTimesCache"]);
  const updates = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (typeof stored[key] === "undefined") updates[key] = value;
  }
  if (!stored.prayerTimesCache) updates.prayerTimesCache = {};
  if (Object.keys(updates).length > 0) await chrome.storage.local.set(updates);
}

async function ensureAlarm() {
  const existing = await chrome.alarms.get(DAILY_ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(DAILY_ALARM_NAME, { delayInMinutes: 1, periodInMinutes: 60 });
  }
}

// Fetches today + tomorrow (so the "after Isha" countdown is accurate) and prunes old days.
async function syncPrayerTimes(force = false) {
  const now = new Date();
  const todayKey = getDateKey(now);
  const today = await ensurePrayerTimesForDate(todayKey, force);
  await ensurePrayerTimesForDate(getDateKey(addDays(now, 1)), force).catch(() => {});
  await pruneCache(getDateKey(addDays(now, -1)));
  return today;
}

async function pruneCache(oldestKeptKey) {
  const { prayerTimesCache = {} } = await chrome.storage.local.get(["prayerTimesCache"]);
  let changed = false;
  for (const key of Object.keys(prayerTimesCache)) {
    if (key < oldestKeptKey) {
      delete prayerTimesCache[key];
      changed = true;
    }
  }
  if (changed) await chrome.storage.local.set({ prayerTimesCache });
}

function locationSignature(mode, data) {
  if (mode === "gps") return `gps:${data?.latitude},${data?.longitude}`;
  return `city:${data?.city}|${data?.country}`.toLowerCase();
}

async function ensurePrayerTimesForDate(dateKey, force = false) {
  const storage = await chrome.storage.local.get(["prayerTimesCache", "locationMode", "locationData", "calcMethod"]);
  if (!storage.locationMode || !storage.locationData) {
    throw new Error("LOCATION_REQUIRED");
  }

  const method = Number(storage.calcMethod) || DEFAULT_SETTINGS.calcMethod;
  const signature = locationSignature(storage.locationMode, storage.locationData);
  const cached = storage.prayerTimesCache?.[dateKey];

  // Re-use the cached day only if it was fetched with the same location and method.
  if (!force && cached?.timings && cached.method === method && cached.locationSig === signature) {
    return cached;
  }

  const fetchKey = `${dateKey}|${method}|${signature}`;
  if (activeFetches.has(fetchKey)) return activeFetches.get(fetchKey);

  const promise = fetchPrayerTimes(dateKey, storage.locationMode, storage.locationData, method)
    .then(async (result) => {
      result.locationSig = signature;
      const { prayerTimesCache = {} } = await chrome.storage.local.get(["prayerTimesCache"]);
      prayerTimesCache[dateKey] = result;
      await chrome.storage.local.set({ prayerTimesCache });
      return result;
    })
    .finally(() => activeFetches.delete(fetchKey));

  activeFetches.set(fetchKey, promise);
  return promise;
}

async function fetchPrayerTimes(dateKey, mode, data, method) {
  const [y, m, d] = dateKey.split("-");
  const dateParam = `${d}-${m}-${y}`;
  let url;

  if (mode === "gps") {
    const { latitude, longitude } = data;
    if (typeof latitude !== "number" || typeof longitude !== "number") {
      throw new Error("INVALID_GPS_COORDINATES");
    }
    url = `https://api.aladhan.com/v1/timings/${dateParam}?latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}&method=${method}`;
  } else {
    const { city, country } = data;
    if (!city || !country) throw new Error("INVALID_CITY_LOCATION");
    url = `https://api.aladhan.com/v1/timingsByCity/${dateParam}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${method}`;
  }

  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`API_REQUEST_FAILED_${response.status}`);

  const body = await response.json();
  if (body.code !== 200 || !body?.data?.timings) throw new Error("API_INVALID_RESPONSE");

  const timings = {};
  for (const key of [...PRAYER_ORDER, "Sunrise"]) {
    timings[key] = String(body.data.timings[key] || "00:00").split(" ")[0];
  }

  const hijri = body.data.date?.hijri;
  return {
    dateKey,
    timings,
    method,
    fetchedAt: Date.now(),
    source: mode,
    timezone: body.data.meta?.timezone || "",
    hijri: hijri
      ? {
          day: Number(hijri.day),
          month: hijri.month?.ar || "",
          year: hijri.year,
          weekday: hijri.weekday?.ar || ""
        }
      : null
  };
}

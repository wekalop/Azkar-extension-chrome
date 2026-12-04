const S = window.AzkarShared;

const INTERVAL_OPTIONS = [5, 10, 15, 30, 60];
const ALERT_OPTIONS = [5, 10, 15, 30];

const $ = (id) => document.getElementById(id);
const els = {
  dateLine: $("dateLine"),
  tabs: [$("tab-today"), $("tab-settings")],
  panels: { "tab-today": $("panel-today"), "tab-settings": $("panel-settings") },
  onboarding: $("onboarding"),
  hero: $("hero"),
  loadingCard: $("loadingCard"),
  errorCard: $("errorCard"),
  errorText: $("errorText"),
  locationChip: $("locationChip"),
  nextName: $("nextName"),
  nextTime: $("nextTime"),
  countdown: $("countdown"),
  progressBar: $("progressBar"),
  prevLabel: $("prevLabel"),
  soonLabel: $("soonLabel"),
  prayerList: $("prayerList"),
  zikrText: $("zikrText"),
  zikrCategory: $("zikrCategory"),
  zikrCount: $("zikrCount"),
  azkarEnabled: $("azkarEnabled"),
  widgetEnabled: $("widgetEnabled"),
  prayerSoundEnabled: $("prayerSoundEnabled"),
  intervalChips: $("intervalChips"),
  alertChips: $("alertChips"),
  categoryChips: $("categoryChips"),
  calcMethod: $("calcMethod"),
  locationInfo: $("locationInfo"),
  cityForm: $("cityForm"),
  manualCity: $("manualCity"),
  manualCountry: $("manualCountry"),
  toast: $("toast")
};

const state = {
  settings: { ...S.DEFAULT_SETTINGS },
  cache: {},
  locationMode: null,
  locationData: null,
  azkar: [],
  currentZikr: null,
  loadError: null,
  listSignature: ""
};

init();

async function init() {
  const stored = await chrome.storage.local.get([
    ...Object.keys(S.DEFAULT_SETTINGS),
    "prayerTimesCache",
    "locationMode",
    "locationData"
  ]);

  for (const key of Object.keys(S.DEFAULT_SETTINGS)) {
    if (typeof stored[key] !== "undefined") state.settings[key] = stored[key];
  }
  state.cache = stored.prayerTimesCache || {};
  state.locationMode = stored.locationMode || null;
  state.locationData = stored.locationData || null;

  renderDateLine();
  renderSettings();
  renderLocation();
  bindEvents();
  await loadAzkar();
  showNextZikr();

  tick();
  setInterval(tick, 1000);

  chrome.storage.onChanged.addListener(onStorageChanged);
  ensureTodayLoaded();
}

/* ---------------- Data ---------------- */

async function ensureTodayLoaded() {
  if (!hasLocation()) return;
  const todayKey = S.getDateKey(new Date());
  if (state.cache[todayKey]?.timings) return;

  state.loadError = null;
  tick();
  const response = await send({ type: "FORCE_REFRESH_PRAYER_TIMES" });
  if (!response?.ok) {
    state.loadError = friendlyError(response?.error);
    tick();
  }
}

async function loadAzkar() {
  try {
    const res = await fetch(chrome.runtime.getURL("azkar.json"));
    state.azkar = S.filterAzkar(await res.json(), []);
  } catch (_error) {
    state.azkar = [];
  }
  renderCategoryChips();
}

function onStorageChanged(changes, area) {
  if (area !== "local") return;
  if (changes.prayerTimesCache) {
    state.cache = changes.prayerTimesCache.newValue || {};
    state.loadError = null;
    state.listSignature = "";
    renderDateLine();
    renderLocation();
  }
  if (changes.locationMode || changes.locationData) {
    state.locationMode = changes.locationMode?.newValue ?? state.locationMode;
    state.locationData = changes.locationData?.newValue ?? state.locationData;
    renderLocation();
  }
}

function hasLocation() {
  return Boolean(state.locationMode && state.locationData);
}

function send(message) {
  return chrome.runtime.sendMessage(message).catch((error) => ({ ok: false, error: error.message }));
}

function friendlyError(code = "") {
  if (code.startsWith("API_REQUEST_FAILED_") || code === "API_INVALID_RESPONSE") {
    return "تعذر إيجاد المواقيت لهذا الموقع. تأكد من الاسم بالإنجليزية أو حاول لاحقًا.";
  }
  if (code === "LOCATION_REQUIRED") return "حدد موقعك أولًا.";
  return "تعذر الاتصال بخدمة المواقيت. تحقق من الإنترنت.";
}

/* ---------------- Today view ---------------- */

function tick() {
  const now = new Date();
  const todayKey = S.getDateKey(now);
  const today = state.cache[todayKey];
  const located = hasLocation();

  els.onboarding.hidden = located;
  els.errorCard.hidden = !(located && state.loadError);
  els.loadingCard.hidden = !(located && !state.loadError && !today?.timings);
  els.hero.hidden = !(located && today?.timings);
  els.prayerList.hidden = els.hero.hidden;
  if (state.loadError) els.errorText.textContent = state.loadError;
  if (els.hero.hidden) return;

  const { previous, next } = S.getPrayerWindow(now, state.cache);
  if (!next) return;

  const remaining = next.time.getTime() - now.getTime();
  const soon = remaining <= (Number(state.settings.prayerAlertMinutes) || 15) * 60000;

  els.nextName.textContent = S.PRAYER_NAME_AR[next.name];
  els.nextTime.textContent = S.formatTimeFromDate(next.time);
  els.countdown.textContent = S.formatCountdown(remaining);
  els.countdown.setAttribute("aria-label", `متبقي ${S.formatCountdownShort(remaining)}`);
  els.hero.classList.toggle("is-soon", soon);
  els.soonLabel.hidden = !soon;

  if (previous) {
    const span = next.time - previous.time;
    const pct = Math.min(100, Math.max(0, ((now - previous.time) / span) * 100));
    els.progressBar.style.width = `${pct}%`;
    els.prevLabel.textContent = `مضى ${S.formatCountdownShort(now - previous.time)} على ${S.PRAYER_NAME_AR[previous.name]}`;
  }

  renderPrayerList(today, next, soon);
}

function renderPrayerList(today, next, soon) {
  const signature = `${today.dateKey}|${next.name}|${next.dateKey}|${soon}`;
  if (signature === state.listSignature) return;
  state.listSignature = signature;

  const now = Date.now();
  const rows = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"]
    .filter((name) => today.timings[name])
    .map((name) => {
      const time = S.combineTime(today.dateKey, today.timings[name]);
      const isNext = name === next.name && next.dateKey === today.dateKey;
      const classes = [
        name === "Sunrise" ? "is-sunrise" : "",
        time.getTime() <= now && !isNext ? "is-past" : "",
        isNext ? "is-next" : "",
        isNext && soon ? "is-soon" : ""
      ].filter(Boolean).join(" ");
      return `<li class="${classes}"${isNext ? ' aria-current="true"' : ""}>
        <span class="dot"></span>
        <span class="name">${S.PRAYER_NAME_AR[name]}</span>
        <span class="time">${S.formatTime12(today.timings[name])}</span>
      </li>`;
    });
  els.prayerList.innerHTML = rows.join("");
}

function renderDateLine() {
  const now = new Date();
  const today = state.cache[S.getDateKey(now)];
  const weekday = new Intl.DateTimeFormat("ar", { weekday: "long" }).format(now);
  let hijri;
  if (today?.hijri?.month) {
    hijri = `${today.hijri.day} ${today.hijri.month} ${today.hijri.year} هـ`;
  } else {
    try {
      hijri = new Intl.DateTimeFormat("ar-u-ca-islamic-umalqura-nu-latn", {
        day: "numeric",
        month: "long",
        year: "numeric"
      }).format(now);
    } catch (_error) {
      hijri = "";
    }
  }
  els.dateLine.textContent = [weekday, hijri].filter(Boolean).join(" · ");
}

function renderLocation() {
  let label = "غير محدد";
  if (state.locationMode === "gps" && state.locationData) {
    const tz = state.cache[S.getDateKey(new Date())]?.timezone;
    label = tz ? tz.split("/").pop().replace(/_/g, " ") : "موقعي الحالي";
    els.locationInfo.textContent = `تحديد تلقائي${tz ? ` · ${tz}` : ""}`;
  } else if (state.locationMode === "city" && state.locationData) {
    label = state.locationData.city;
    els.locationInfo.textContent = `${state.locationData.city}، ${state.locationData.country}`;
    if (!els.manualCity.value) els.manualCity.value = state.locationData.city;
    if (!els.manualCountry.value) els.manualCountry.value = state.locationData.country;
  } else {
    els.locationInfo.textContent = label;
  }
  els.locationChip.textContent = label;
  tick();
}

/* ---------------- Zikr card ---------------- */

function showNextZikr() {
  const list = state.azkar.filter(
    (z) => !state.settings.azkarCategories?.length || state.settings.azkarCategories.includes(z.category)
  );
  const item = S.pickRandom(list.length ? list : state.azkar, state.currentZikr?.id);
  if (!item) {
    els.zikrText.textContent = "سبحان الله وبحمده، سبحان الله العظيم.";
    return;
  }
  state.currentZikr = item;

  const apply = () => {
    els.zikrText.textContent = item.text;
    els.zikrText.scrollTop = 0;
    els.zikrCategory.textContent = [shortCategory(item.category) || "ذكر", item.reference].filter(Boolean).join(" — ");
    const countLabel = S.formatCount(item.count);
    els.zikrCount.hidden = !countLabel;
    els.zikrCount.textContent = countLabel;
    els.zikrText.classList.remove("is-swapping");
  };

  if (els.zikrText.textContent === "…") {
    apply();
  } else {
    els.zikrText.classList.add("is-swapping");
    setTimeout(apply, 180);
  }
}

/* ---------------- Settings ---------------- */

function renderSettings() {
  els.azkarEnabled.checked = Boolean(state.settings.azkarEnabled);
  els.widgetEnabled.checked = Boolean(state.settings.widgetEnabled);
  els.prayerSoundEnabled.checked = Boolean(state.settings.prayerSoundEnabled);

  const intervals = [...INTERVAL_OPTIONS];
  const currentInterval = Number(state.settings.azkarIntervalMinutes);
  if (!intervals.includes(currentInterval)) intervals.unshift(currentInterval);
  renderSegmented(els.intervalChips, intervals, currentInterval, (v) => (v === 60 ? "ساعة" : `${v} د`), (v) => {
    saveSetting("azkarIntervalMinutes", v);
  });

  renderSegmented(els.alertChips, ALERT_OPTIONS, Number(state.settings.prayerAlertMinutes), (v) => `${v} د`, (v) => {
    saveSetting("prayerAlertMinutes", v);
    state.listSignature = "";
    tick();
  });

  els.calcMethod.innerHTML = S.CALC_METHODS.map(
    (m) => `<option value="${m.id}">${m.label}</option>`
  ).join("");
  els.calcMethod.value = String(state.settings.calcMethod);

  syncDependents();
}

function renderSegmented(container, values, selected, format, onPick) {
  container.innerHTML = "";
  for (const value of values) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(value === selected));
    btn.textContent = format(value);
    btn.addEventListener("click", () => {
      for (const b of container.children) b.setAttribute("aria-checked", "false");
      btn.setAttribute("aria-checked", "true");
      onPick(value);
    });
    container.appendChild(btn);
  }
}

function renderCategoryChips() {
  const categories = [...new Set(state.azkar.map((z) => z.category))];
  const selected = new Set(state.settings.azkarCategories || []);
  els.categoryChips.innerHTML = "";
  for (const category of categories) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = shortCategory(category);
    btn.title = category;
    btn.setAttribute("aria-pressed", String(selected.has(category)));
    btn.addEventListener("click", () => {
      if (selected.has(category)) selected.delete(category);
      else selected.add(category);
      btn.setAttribute("aria-pressed", String(selected.has(category)));
      saveSetting("azkarCategories", [...selected]);
    });
    els.categoryChips.appendChild(btn);
  }
}

function shortCategory(category = "") {
  return category.replace("أذكار بعد السلام من الصلاة المفروضة", "أذكار بعد الصلاة");
}

function syncDependents() {
  document.querySelectorAll("[data-depends]").forEach((row) => {
    const source = els[row.dataset.depends];
    row.classList.toggle("is-disabled", !source.checked);
  });
}

async function saveSetting(key, value) {
  state.settings[key] = value;
  await chrome.storage.local.set({ [key]: value });
}

/* ---------------- Events ---------------- */

function bindEvents() {
  els.tabs.forEach((tab) => {
    tab.addEventListener("click", () => selectTab(tab.id));
    tab.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const other = els.tabs.find((t) => t !== tab);
        selectTab(other.id);
        other.focus();
      }
    });
  });

  for (const key of ["azkarEnabled", "widgetEnabled", "prayerSoundEnabled"]) {
    els[key].addEventListener("change", () => {
      saveSetting(key, els[key].checked);
      syncDependents();
    });
  }

  els.calcMethod.addEventListener("change", async () => {
    const method = Number(els.calcMethod.value);
    await saveSetting("calcMethod", method);
    if (!hasLocation()) return;
    const response = await send({ type: "FORCE_REFRESH_PRAYER_TIMES" });
    toast(response?.ok ? "تم تحديث المواقيت بالطريقة الجديدة" : friendlyError(response?.error), !response?.ok);
  });

  els.cityForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveCity(event.submitter);
  });

  for (const input of [els.manualCity, els.manualCountry]) {
    input.addEventListener("input", () => input.classList.remove("is-invalid"));
  }

  document.addEventListener("click", (event) => {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const actions = {
      gps: () => useGps(target),
      "go-location": goToLocation,
      retry: () => ensureTodayLoaded(),
      shuffle: showNextZikr,
      copy: () => copyZikr(target),
      "test-sound": () => S.playChime(),
      "reset-widget": resetWidget
    };
    actions[target.dataset.action]?.();
  });
}

function selectTab(id) {
  els.tabs.forEach((tab) => {
    const active = tab.id === id;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    els.panels[tab.id].hidden = !active;
  });
  document.querySelector("main").scrollTop = 0;
}

function goToLocation() {
  selectTab("tab-settings");
  requestAnimationFrame(() => {
    $("locationSection").scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => els.manualCity.focus({ preventScroll: true }), 350);
  });
}

async function useGps(button) {
  setBusy(button, true);
  try {
    const coords = await getPosition();
    const response = await send({ type: "SET_LOCATION", mode: "gps", data: coords });
    if (!response?.ok) throw new Error(response?.error);
    state.loadError = null;
    toast("تم تحديد موقعك بنجاح");
    selectTab("tab-today");
  } catch (error) {
    const denied = error?.code === 1;
    toast(denied ? "لم يُسمح بالوصول للموقع. أدخل المدينة يدويًا." : friendlyError(error?.message), true);
    if (denied || error?.code) goToLocation();
  } finally {
    setBusy(button, false);
  }
}

async function saveCity(button) {
  const city = els.manualCity.value.trim();
  const country = els.manualCountry.value.trim();
  els.manualCity.classList.toggle("is-invalid", !city);
  els.manualCountry.classList.toggle("is-invalid", !country);
  if (!city || !country) {
    (city ? els.manualCountry : els.manualCity).focus();
    toast("أدخل اسم المدينة والدولة", true);
    return;
  }

  setBusy(button, true, "جارٍ التحقق…");
  const response = await send({ type: "SET_LOCATION", mode: "city", data: { city, country } });
  setBusy(button, false);

  if (!response?.ok) {
    toast(friendlyError(response?.error), true);
    return;
  }
  state.loadError = null;
  toast(`تم حفظ ${city} بنجاح`);
  selectTab("tab-today");
}

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("NO_GEOLOCATION"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: Number(pos.coords.latitude.toFixed(4)),
          longitude: Number(pos.coords.longitude.toFixed(4))
        }),
      reject,
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 }
    );
  });
}

async function copyZikr(button) {
  if (!state.currentZikr) return;
  try {
    await navigator.clipboard.writeText(state.currentZikr.text);
    const use = button.querySelector("use");
    use.setAttribute("href", "#i-check");
    toast("تم نسخ الذكر");
    setTimeout(() => use.setAttribute("href", "#i-copy"), 1500);
  } catch (_error) {
    toast("تعذر النسخ", true);
  }
}

async function resetWidget() {
  await chrome.storage.local.set({ resetWidgetPositionToken: Date.now() });
  await chrome.storage.local.remove("widgetPosition");
  toast("أُعيد الودجت إلى مكانه الافتراضي");
}

function setBusy(button, busy, label) {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.innerHTML;
    button.disabled = true;
    button.classList.add("is-loading");
    if (label) button.textContent = label;
  } else {
    button.disabled = false;
    button.classList.remove("is-loading");
    if (button.dataset.label) button.innerHTML = button.dataset.label;
  }
}

let toastTimer;
function toast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle("is-error", isError);
  els.toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("is-visible"), 2600);
}

(() => {
  if (window.__AZKAR_V1_LOADED__ || window.top !== window) return;
  window.__AZKAR_V1_LOADED__ = true;

  const S = globalThis.AzkarShared;
  const SETTINGS_KEYS = Object.keys(S.DEFAULT_SETTINGS);
  const SCHEDULER_TICK_MS = 15 * 1000;
  const PRAYER_NOW_WINDOW_MS = 3 * 60 * 1000;
  const MOON_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/></svg>';

  class AzkarApp {
    constructor() {
      this.settings = { ...S.DEFAULT_SETTINGS };
      this.cache = {};
      this.hasLocation = false;
      this.allAzkar = [];
      this.lastAzkarShownAt = 0;
      this.alertKeys = { soon: "", now: "" };
      this.hiddenOnThisPage = false;
      this.timers = [];
      this.toast = null;
      this.dead = false;
    }

    /* ---------------- Lifecycle ---------------- */

    async init() {
      const stored = await chrome.storage.local.get([
        ...SETTINGS_KEYS,
        "prayerTimesCache",
        "locationMode",
        "locationData",
        "widgetPosition",
        "lastAzkarShownAt",
        "lastPrayerAlertKey",
        "lastPrayerNowKey"
      ]);

      for (const key of SETTINGS_KEYS) {
        if (typeof stored[key] !== "undefined") this.settings[key] = stored[key];
      }
      this.cache = stored.prayerTimesCache || {};
      this.hasLocation = Boolean(stored.locationMode && stored.locationData);
      this.alertKeys = { soon: stored.lastPrayerAlertKey || "", now: stored.lastPrayerNowKey || "" };

      // Don't greet every freshly opened page with a popup: start the clock instead.
      this.lastAzkarShownAt = Number(stored.lastAzkarShownAt) || 0;
      if (!this.lastAzkarShownAt) {
        this.lastAzkarShownAt = Date.now();
        await this.safeSet({ lastAzkarShownAt: this.lastAzkarShownAt });
      }

      await this.mount();
      this.buildWidget(stored.widgetPosition);
      this.applyWidgetVisibility();
      this.updateWidget();

      chrome.storage.onChanged.addListener(this.onStorageChanged);
      window.addEventListener("resize", this.onResize, { passive: true });
      document.addEventListener("visibilitychange", this.onVisibility);

      this.timers.push(setInterval(() => this.updateWidget(), 1000));
      this.timers.push(setInterval(() => this.maybeShowAzkar(), SCHEDULER_TICK_MS));

      if (this.hasLocation && !this.cache[S.getDateKey(new Date())]?.timings) {
        this.send({ type: "GET_PRAYER_TIMES" });
      }
    }

    async mount() {
      this.host = document.createElement("azkarv1-root");
      this.root = this.host.attachShadow({ mode: "closed" });

      const style = document.createElement("style");
      try {
        style.textContent = await (await fetch(chrome.runtime.getURL("content.css"))).text();
      } catch (error) {
        this.guard(error);
      }

      this.layer = document.createElement("div");
      this.layer.className = "layer";
      this.root.append(style, this.layer);
      document.documentElement.appendChild(this.host);
    }

    shutdown() {
      if (this.dead) return;
      this.dead = true;
      this.timers.forEach(clearInterval);
      try {
        chrome.storage.onChanged.removeListener(this.onStorageChanged);
      } catch (_error) {
        // Context already gone.
      }
      window.removeEventListener("resize", this.onResize);
      document.removeEventListener("visibilitychange", this.onVisibility);
      this.host?.remove();
    }

    guard(error) {
      const message = String(error?.message || error || "").toLowerCase();
      let alive = false;
      try {
        alive = Boolean(chrome?.runtime?.id);
      } catch (_error) {
        alive = false;
      }
      if (!alive || message.includes("extension context invalidated")) {
        this.shutdown();
        return true;
      }
      return false;
    }

    async safeSet(values) {
      try {
        await chrome.storage.local.set(values);
      } catch (error) {
        this.guard(error);
      }
    }

    async send(message) {
      try {
        return await chrome.runtime.sendMessage(message);
      } catch (error) {
        this.guard(error);
        return null;
      }
    }

    onStorageChanged = (changes, area) => {
      if (area !== "local" || this.dead) return;

      for (const key of SETTINGS_KEYS) {
        if (changes[key]) this.settings[key] = changes[key].newValue;
      }
      if (changes.prayerTimesCache) this.cache = changes.prayerTimesCache.newValue || {};
      if (changes.locationData) this.hasLocation = Boolean(changes.locationData.newValue);
      if (changes.lastAzkarShownAt) this.lastAzkarShownAt = Number(changes.lastAzkarShownAt.newValue) || 0;
      if (changes.lastPrayerAlertKey) this.alertKeys.soon = changes.lastPrayerAlertKey.newValue || "";
      if (changes.lastPrayerNowKey) this.alertKeys.now = changes.lastPrayerNowKey.newValue || "";
      if (changes.widgetPosition) this.applyPosition(changes.widgetPosition.newValue);
      if (changes.resetWidgetPositionToken) {
        this.hiddenOnThisPage = false;
        this.applyPosition(null);
      }
      if (changes.widgetEnabled || changes.resetWidgetPositionToken) this.applyWidgetVisibility();
      if (changes.widgetCollapsed) this.widget.classList.toggle("is-collapsed", Boolean(this.settings.widgetCollapsed));
      if (changes.azkarEnabled && !this.settings.azkarEnabled && this.toast?.kind === "zikr") this.dismissToast();

      this.updateWidget();
    };

    onResize = () => {
      if (this.position) this.applyPosition(this.position);
    };

    onVisibility = () => {
      if (!document.hidden) this.updateWidget();
    };

    /* ---------------- Widget ---------------- */

    buildWidget(savedPosition) {
      const widget = document.createElement("div");
      widget.className = "widget";
      widget.setAttribute("role", "button");
      widget.setAttribute("tabindex", "0");
      widget.innerHTML = `
        <button class="w-hide" type="button" title="إخفاء في هذه الصفحة" aria-label="إخفاء الودجت في هذه الصفحة">×</button>
        <div class="w-expanded">
          <div class="w-row">
            <span class="w-dot"></span>
            <span class="w-label">القادمة</span>
            <span class="w-name"></span>
            <span class="w-time"></span>
          </div>
          <span class="w-count"></span>
        </div>
        <div class="w-compact">
          <span class="w-dot"></span>
          <span class="w-name"></span>
          <span class="w-count-short"></span>
        </div>
      `;

      this.widget = widget;
      this.w = {
        names: widget.querySelectorAll(".w-name"),
        time: widget.querySelector(".w-time"),
        count: widget.querySelector(".w-count"),
        countShort: widget.querySelector(".w-count-short"),
        label: widget.querySelector(".w-label")
      };

      widget.classList.toggle("is-collapsed", Boolean(this.settings.widgetCollapsed));
      this.layer.appendChild(widget);
      this.applyPosition(savedPosition);
      this.enableDrag(widget);

      widget.querySelector(".w-hide").addEventListener("click", (event) => {
        event.stopPropagation();
        this.hiddenOnThisPage = true;
        this.applyWidgetVisibility();
      });

      widget.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          this.onWidgetActivate();
        }
      });

      requestAnimationFrame(() => requestAnimationFrame(() => widget.classList.add("is-ready")));
    }

    applyWidgetVisibility() {
      this.widget.hidden = !this.settings.widgetEnabled || this.hiddenOnThisPage;
    }

    onWidgetActivate() {
      if (!this.hasLocation) {
        this.send({ type: "OPEN_SETTINGS" });
        return;
      }
      const collapsed = !this.widget.classList.contains("is-collapsed");
      this.widget.classList.toggle("is-collapsed", collapsed);
      this.settings.widgetCollapsed = collapsed;
      this.safeSet({ widgetCollapsed: collapsed });
      if (this.position) requestAnimationFrame(() => this.applyPosition(this.position));
    }

    applyPosition(position) {
      const el = this.widget;
      if (!position || typeof position.left !== "number" || typeof position.top !== "number") {
        this.position = null;
        el.style.left = "";
        el.style.top = "";
        el.style.bottom = "";
        return;
      }
      const maxLeft = Math.max(8, window.innerWidth - el.offsetWidth - 8);
      const maxTop = Math.max(8, window.innerHeight - el.offsetHeight - 8);
      this.position = position;
      el.style.left = `${Math.min(Math.max(8, position.left), maxLeft)}px`;
      el.style.top = `${Math.min(Math.max(8, position.top), maxTop)}px`;
      el.style.bottom = "auto";
    }

    enableDrag(el) {
      let start = null;
      let moved = false;

      el.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || event.target.closest(".w-hide")) return;
        const rect = el.getBoundingClientRect();
        start = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
        moved = false;
        el.setPointerCapture(event.pointerId);
      });

      el.addEventListener("pointermove", (event) => {
        if (!start) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        if (!moved) {
          moved = true;
          el.classList.add("is-dragging");
        }
        const left = Math.min(Math.max(8, start.left + dx), window.innerWidth - el.offsetWidth - 8);
        const top = Math.min(Math.max(8, start.top + dy), window.innerHeight - el.offsetHeight - 8);
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;
        el.style.bottom = "auto";
      });

      const end = () => {
        if (!start) return;
        start = null;
        el.classList.remove("is-dragging");
        if (moved) {
          const rect = el.getBoundingClientRect();
          this.position = { left: Math.round(rect.left), top: Math.round(rect.top) };
          this.safeSet({ widgetPosition: this.position });
        } else {
          this.onWidgetActivate();
        }
      };

      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", () => {
        start = null;
        el.classList.remove("is-dragging");
      });
    }

    updateWidget() {
      if (this.dead || !this.widget) return;
      const now = new Date();
      const { previous, next, needsTomorrow } = S.getPrayerWindow(now, this.cache);

      if (!needsTomorrow) this.tomorrowRequested = false;
      if (needsTomorrow && !this.tomorrowRequested) {
        this.tomorrowRequested = true;
        this.send({ type: "GET_PRAYER_TIMES", dateKey: S.getDateKey(S.addDays(now, 1)) });
      }

      if (!next) {
        this.widget.classList.add("is-empty");
        this.widget.classList.remove("is-soon");
        this.w.label.textContent = "";
        this.setNames(this.hasLocation ? "جارٍ التحميل…" : "حدد موقعك لعرض المواقيت");
        this.w.countShort.textContent = "";
        this.widget.setAttribute("aria-label", "حدد موقعك لعرض مواقيت الصلاة");
        return;
      }

      const remaining = next.time.getTime() - now.getTime();
      const alertMs = (Number(this.settings.prayerAlertMinutes) || 15) * 60000;
      const soon = remaining > 0 && remaining <= alertMs;
      const name = S.PRAYER_NAME_AR[next.name];

      this.widget.classList.remove("is-empty");
      this.widget.classList.toggle("is-soon", soon);
      this.w.label.textContent = soon ? "قريبًا" : "القادمة";
      this.setNames(name);
      this.w.time.textContent = S.formatTimeFromDate(next.time);
      this.w.count.textContent = S.formatCountdown(remaining);
      this.w.countShort.textContent = remaining < 3600000 ? S.formatCountdown(remaining) : S.formatCountdownShort(remaining);
      this.widget.setAttribute("aria-label", `صلاة ${name} بعد ${S.formatCountdownShort(remaining)}. اضغط للتصغير أو التكبير`);

      this.checkPrayerAlerts(previous, next, remaining, soon, now);
    }

    setNames(text) {
      this.w.names.forEach((n) => {
        if (n.textContent !== text) n.textContent = text;
      });
    }

    /* ---------------- Alerts ---------------- */

    checkPrayerAlerts(previous, next, remaining, soon, now) {
      if (document.hidden) return;

      if (soon) {
        const key = `${next.dateKey}-${next.name}`;
        if (key !== this.alertKeys.soon) {
          this.alertKeys.soon = key;
          this.safeSet({ lastPrayerAlertKey: key });
          this.showPrayerToast({
            soon: true,
            title: `اقترب موعد صلاة ${S.PRAYER_NAME_AR[next.name]}`,
            sub: `بعد ${S.formatCountdownShort(remaining)} · ${S.formatTimeFromDate(next.time)}`
          });
        }
      }

      if (previous && now - previous.time >= 0 && now - previous.time < PRAYER_NOW_WINDOW_MS) {
        const key = `${previous.dateKey}-${previous.name}`;
        if (key !== this.alertKeys.now) {
          this.alertKeys.now = key;
          this.safeSet({ lastPrayerNowKey: key });
          this.showPrayerToast({
            soon: false,
            title: `حان الآن موعد صلاة ${S.PRAYER_NAME_AR[previous.name]}`,
            sub: "أقِم صلاتك، تقبّل الله منك"
          });
        }
      }
    }

    /* ---------------- Azkar ---------------- */

    async loadAzkar() {
      if (this.allAzkar.length) return;
      try {
        const res = await fetch(chrome.runtime.getURL("azkar.json"));
        this.allAzkar = S.filterAzkar(await res.json(), []);
      } catch (error) {
        this.guard(error);
      }
    }

    async maybeShowAzkar() {
      if (this.dead || !this.settings.azkarEnabled || document.hidden || this.toast) return;
      if (document.fullscreenElement) return;

      const intervalMs = Math.max(1, Number(this.settings.azkarIntervalMinutes) || 10) * 60000;
      if (Date.now() - this.lastAzkarShownAt < intervalMs) return;

      // Claim the slot first so other open tabs don't show one too.
      this.lastAzkarShownAt = Date.now();
      await this.safeSet({ lastAzkarShownAt: this.lastAzkarShownAt });

      await this.loadAzkar();
      const wanted = this.settings.azkarCategories || [];
      const pool = wanted.length ? this.allAzkar.filter((z) => wanted.includes(z.category)) : this.allAzkar;
      const item = S.pickRandom(pool.length ? pool : this.allAzkar, this.lastZikrId);
      if (!item) return;
      this.lastZikrId = item.id;
      this.showZikrToast(item);
    }

    showZikrToast(item) {
      // Longer azkar stay on screen longer: ~1s per 14 characters, 12–45s.
      const seconds = Math.min(45, Math.max(12, Math.round(item.text.length / 14)));
      const count = S.formatCount(item.count);
      const toast = this.createToast("zikr", seconds, `
        <div class="t-inner">
          <div class="t-head">
            <span class="t-orn" aria-hidden="true">۞</span>
            <span class="t-cat"></span>
            <button class="t-close" type="button" aria-label="إغلاق">×</button>
          </div>
          <p class="t-text"></p>
          <div class="t-foot">
            ${count ? `<span class="t-count">${count}</span>` : ""}
            <span class="t-ref"></span>
          </div>
        </div>
        <div class="t-progress"><span></span></div>
      `);
      toast.querySelector(".t-cat").textContent =
        (item.category || "ذكر").replace("أذكار بعد السلام من الصلاة المفروضة", "أذكار بعد الصلاة");
      toast.querySelector(".t-ref").textContent = item.reference || "";
      toast.querySelector(".t-text").textContent = item.text;
    }

    showPrayerToast({ soon, title, sub }) {
      if (this.settings.prayerSoundEnabled) S.playChime();
      const toast = this.createToast(soon ? "soon" : "now", soon ? 14 : 30, `
        <div class="t-inner">
          <span class="t-icon">${MOON_SVG}</span>
          <div class="t-body">
            <p class="t-title"></p>
            <p class="t-sub"></p>
          </div>
          <button class="t-close" type="button" aria-label="إغلاق">×</button>
        </div>
        <div class="t-progress"><span></span></div>
      `);
      toast.classList.add("is-prayer");
      toast.classList.toggle("is-soon", soon);
      toast.querySelector(".t-title").textContent = title;
      toast.querySelector(".t-sub").textContent = sub;
    }

    createToast(kind, seconds, html) {
      this.dismissToast(true);

      const toast = document.createElement("div");
      toast.className = "toast";
      toast.setAttribute("role", kind === "zikr" ? "status" : "alert");
      toast.style.setProperty("--duration", `${seconds}s`);
      toast.innerHTML = html;
      this.layer.appendChild(toast);
      this.toast = { el: toast, kind };

      toast.querySelector(".t-close").addEventListener("click", () => this.dismissToast());
      toast.querySelector(".t-progress span").addEventListener("animationend", () => {
        if (this.toast?.el === toast) this.dismissToast();
      });
      toast.addEventListener("keydown", (event) => {
        if (event.key === "Escape") this.dismissToast();
      });

      requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add("is-visible")));
      return toast;
    }

    dismissToast(immediate = false) {
      if (!this.toast) return;
      const { el } = this.toast;
      this.toast = null;
      if (immediate) {
        el.remove();
        return;
      }
      el.classList.add("is-leaving");
      setTimeout(() => el.remove(), 240);
    }
  }

  const app = new AzkarApp();
  app.init().catch((error) => {
    if (!app.guard(error)) console.error("AzkarV1 failed to start", error);
  });
})();

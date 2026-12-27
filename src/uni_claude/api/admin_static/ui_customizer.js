(() => {
  "use strict";

  const STORAGE_KEY = "uc.ui.prefs";
  const DEFAULTS = Object.freeze({
    theme: "obsidian",
    accent: "emerald",
    density: "comfortable",
    fontScale: "100",
    codeScale: "13",
    sidebarCollapsed: false,
    motion: "auto",
  });

  const THEMES = [
    { id: "studio", label: "Studio Neutral", description: "Native Geist monochrome dark", swatch: "#0c0c0f" },
    { id: "obsidian", label: "Obsidian", description: "Deep neutral dark", swatch: "#090b10" },
    { id: "graphite", label: "Graphite", description: "Signature charcoal & violet", swatch: "#111018" },
    { id: "midnight", label: "Midnight", description: "Cool slate indigo", swatch: "#0b1222" },
    { id: "carbon", label: "Carbon", description: "High-contrast dark", swatch: "#070709" },
    { id: "ivory", label: "Ivory", description: "Crisp minimal light", swatch: "#f6f8fb" },
    { id: "arctic", label: "Arctic", description: "Soft Nordic slate light", swatch: "#edf2f7" },
  ];

  const ACCENTS = [
    { id: "emerald", label: "Emerald", swatch: "#10b981" },
    { id: "cyan", label: "Cyan", swatch: "#38bdf8" },
    { id: "amber", label: "Amber", swatch: "#f59e0b" },
    { id: "violet", label: "Violet", swatch: "#8b5cf6" },
    { id: "rose", label: "Rose", swatch: "#f43f5e" },
    { id: "mono", label: "Monochrome", swatch: "#94a3b8" },
  ];

  const DENSITIES = [
    { id: "compact", label: "Compact" },
    { id: "comfortable", label: "Comfortable" },
    { id: "spacious", label: "Spacious" },
  ];

  function loadPrefs() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULTS };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return { ...DEFAULTS };
      return {
        theme: THEMES.some((t) => t.id === parsed.theme) ? parsed.theme : DEFAULTS.theme,
        accent: ACCENTS.some((a) => a.id === parsed.accent) ? parsed.accent : DEFAULTS.accent,
        density: DENSITIES.some((d) => d.id === parsed.density) ? parsed.density : DEFAULTS.density,
        fontScale: ["95", "100", "108"].includes(String(parsed.fontScale)) ? String(parsed.fontScale) : DEFAULTS.fontScale,
        codeScale: ["12", "13", "14"].includes(String(parsed.codeScale)) ? String(parsed.codeScale) : DEFAULTS.codeScale,
        sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
        motion: ["auto", "reduce"].includes(parsed.motion) ? parsed.motion : DEFAULTS.motion,
      };
    } catch {
      return { ...DEFAULTS };
    }
  }

  function savePrefs(prefs) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      /* Storage denial must never block UI preferences in-memory. */
    }
  }

  function applyPrefs(prefs) {
    const root = document.documentElement;
    root.dataset.theme = prefs.theme;
    root.dataset.accent = prefs.accent;
    root.dataset.density = prefs.density;
    root.dataset.motion = prefs.motion;
    root.style.setProperty("--ui-scale", `${Number(prefs.fontScale) / 100}`);
    root.style.setProperty("--code-font-size", `${prefs.codeScale}px`);
    root.classList.toggle("sidebar-collapsed", Boolean(prefs.sidebarCollapsed));
  }

  let currentPrefs = loadPrefs();
  applyPrefs(currentPrefs);

  function updatePrefs(patch) {
    currentPrefs = { ...currentPrefs, ...patch };
    applyPrefs(currentPrefs);
    savePrefs(currentPrefs);
    window.dispatchEvent(new CustomEvent("uc:prefs-changed", { detail: { ...currentPrefs } }));
    return currentPrefs;
  }

  function resetPrefs() {
    return updatePrefs({ ...DEFAULTS });
  }

  window.UcCustomizer = {
    THEMES,
    ACCENTS,
    DENSITIES,
    DEFAULTS,
    get() {
      return { ...currentPrefs };
    },
    update: updatePrefs,
    reset: resetPrefs,
  };
})();

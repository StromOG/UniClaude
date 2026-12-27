const adminAssetBase = new URL(".", document.currentScript.src);

const state = {
  config: null,
  applying: false,
  restart: null,
  fields: new Map(),
  modelOptions: [],
  modelComboboxes: new Set(),
  authPollers: new Map(),
  authStatuses: new Map(),
  providerChecks: new Map(),
  providerId: null,
  customProvider: null,
  configRefreshRequired: false,
  modelLabels: new Map(),
  localStatusRequest: null,
  startup: null,
  startupRequest: null,
  startupTimer: null,
  startupAgain: false,
  configRequest: 0,
  modelOptionsRequest: 0,
  activeView: viewFromLocation(),
  providerQuery: "",
  providerFilter: "all",
  providerSort: "default",
  modelConfigCategory: "all",
  messagingCategory: "all",
  harnessesData: null,
  integrationTab: "harnesses",
  harnessFilter: "all",
  clientFilter: "all",
  clientEasyMode: false,
  providerModalTab: "all",
  autostartTab: "daemon",
  freeHubTab: "pool",
  freeTierData: null,
  banditData: null,
  penaltiesData: null,
  cacheData: null,
  forecastData: null,
  snippetShell: "pwsh",
  overviewTab: "summary",
  quotaTab: "all",
  diagnosticsTab: "telemetry",
  appearanceTab: "all",
  doctorOutput: "",
  commandRunnerOutput: "",
  routingHealth: null,
  quotaData: null,
  ecosystem: null,
  claudeCmdInfo: null,
  autostartInfo: null,
  paletteCommandOutput: "",
  diagnostics: null,
  logs: null,
  logsLevel: "",
  logsCategory: "all",
  logsQuery: "",
  logsLines: 200,
  logsAutoRefresh: false,
  logsTimer: null,
};

const MASKED_SECRET = "********";
const NULL_VALUE = "__FCC_NULL__";
const VIEW_GROUPS = [
  {
    id: "providers",
    label: "Providers",
    title: "Providers",
    group: "Routing & Keys",
    sections: ["runtime"],
    containerId: "providersSections",
    icon: '<path d="M4 7h16M4 12h16M4 17h10" stroke-linecap="round"/>',
  },
  {
    id: "free_hub",
    label: "Free Hub",
    title: "Free Hub — Token Pool, Cache & Bandit Routing",
    group: "Routing & Keys",
    sections: [],
    containerId: "freeHubRoot",
    icon: '<path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" stroke-linejoin="round"/>',
  },
  {
    id: "overview",
    label: "Overview",
    title: "Overview",
    group: "Workspace",
    sections: [],
    containerId: "overviewRoot",
    icon: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
  },
  {
    id: "quota",
    label: "Quota & Usage",
    title: "Quota & Usage",
    group: "Workspace",
    sections: [],
    containerId: "quotaRoot",
    icon: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6.5 3.5" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    id: "model_config",
    label: "Model Config",
    title: "Model Config",
    group: "Routing & Keys",
    sections: ["models", "web_tools"],
    containerId: "modelConfigSections",
    icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  },
  {
    id: "messaging",
    label: "Messaging",
    title: "Messaging",
    group: "Routing & Keys",
    sections: ["messaging", "voice"],
    containerId: "messagingSections",
    icon: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" stroke-linejoin="round"/>',
  },
  {
    id: "integrations",
    label: "Integrations",
    title: "Integrations",
    group: "Workspace",
    sections: [],
    containerId: "view-integrations",
    icon: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  },
  {
    id: "code",
    label: "Code sessions",
    title: "Code sessions",
    group: "Workspace",
    sections: [],
    containerId: "codeRoot",
    icon: '<path d="M16 18l6-6-6-6M8 6l-6 6 6 6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    id: "autostart",
    label: "Auto-Start",
    title: "Auto-Start & Background",
    group: "Operations",
    sections: [],
    containerId: "autostartRoot",
    icon: '<polygon points="6 4 20 12 6 20 6 4" stroke-linejoin="round"/>',
  },
  {
    id: "diagnostics",
    label: "Diagnostics",
    title: "Diagnostics",
    group: "Operations",
    sections: ["diagnostics", "smoke"],
    containerId: "diagnosticsSections",
    icon: '<path d="M3 12h4l3-8 4 16 3-8h4" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    id: "logs",
    label: "Logs",
    title: "Logs",
    group: "Operations",
    sections: [],
    containerId: "logsRoot",
    icon: '<path d="M4 6h16M4 10h16M4 14h10M4 18h7" stroke-linecap="round"/>',
  },
  {
    id: "appearance",
    label: "Appearance",
    title: "Appearance",
    group: "Operations",
    sections: [],
    containerId: "appearanceRoot",
    icon: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" stroke-linecap="round"/>',
  },
];

function viewFromLocation() {
  return window.location.pathname.split("/")[2] || "providers";
}

const byId = (id) => document.getElementById(id);

function sourceLabel(source) {
  const labels = {
    default: "default",
    managed_env: "",
    process: "process env",
  };
  return Object.prototype.hasOwnProperty.call(labels, source) ? labels[source] : source;
}

function sourceText(field) {
  const parts = [];
  const label = sourceLabel(field.source);
  if (label) {
    parts.push(label);
  }
  if (field.locked) {
    parts.push("locked");
  }
  return parts.join(" ");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
    cache: "no-store",
  });
  if (!response.ok) {
    let detail = "";
    try {
      const payload = await response.json();
      detail = typeof payload.detail === "string" ? payload.detail : "";
    } catch {
      // The status remains useful when an upstream proxy returns a non-JSON page.
    }
    const error = new Error(detail || `${response.status} ${response.statusText}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function startupButton(button, loading) {
  if (button.dataset.operationBusy) return;
  button.disabled = loading;
  button.classList.toggle("startup-busy", loading);
  button.setAttribute("aria-busy", String(loading));
}

function renderStartup() {
  const startup = state.startup?.startup;
  const message = byId("startupMessage");
  if (message) {
    const messaging = startup?.messaging;
    const visible = state.activeView === "messaging" && (["starting", "failed"].includes(messaging?.state) || Boolean(messaging?.warning));
    message.hidden = !visible;
    message.classList.toggle("startup-spinner", visible && messaging.state === "starting");
    message.classList.toggle("error", messaging?.state === "failed");
    message.textContent = messaging?.state === "failed" ? messaging.message || "Messaging could not start." : messaging?.warning || "";
    message.setAttribute("aria-label", messaging?.state === "starting" ? "Messaging is starting" : "Messaging status");
  }
  if (!startup) return;
  if (state.config) {
    const modelField = state.fields?.get("MODEL");
    const activeName = modelField?.value || state.ecosystem?.active_model || "";
    const topBtnText = byId("topbarActiveModelText");
    if (topBtnText && activeName) {
      topBtnText.textContent = String(activeName);
    }
  }
  const pill = byId("sidebarStatusPill");
  if (pill) {
    const running = state.startup?.status === "running";
    pill.classList.toggle("ok", running);
    pill.classList.toggle("error", !running && state.startup?.status === "stopping");
    const pillText = pill.querySelector(".sidebar-status-text");
    if (pillText) {
      pillText.textContent = running
        ? `Online · :${state.startup?.port || ""}`
        : "Stopping…";
    }
  }
  document.querySelectorAll("[data-startup-provider]").forEach((button) => {
    startupButton(button, startup.providers?.[button.dataset.startupProvider] === "starting");
  });
  document.querySelectorAll("[data-startup-catalog]").forEach((button) => {
    startupButton(button, Object.values(startup.providers || {}).includes("starting"));
  });
  state.config.provider_status.forEach((provider) => {
    renderProviderCheckResult(provider.provider_id);
  });
  renderClaudeIntegration();
  renderVSCodeChatIntegration();
  renderJetBrainsIntegration();
  renderCodexIntegration();
  renderClaudeDesktopIntegration();
  renderDshDesktopIntegration();
}

async function refreshStartup() {
  if (!state.config || document.hidden || state.restart) return;
  if (state.startupRequest) { state.startupAgain = true; return; }
  clearTimeout(state.startupTimer);
  state.startupTimer = null;
  const request = { controller: new AbortController(), config: state.config };
  state.startupRequest = request;
  let pending = false;
  try {
    const result = await api("/admin/api/status", { signal: request.controller.signal });
    if (state.startupRequest !== request || state.config !== request.config) return;
    const previous = state.startup;
    const current = result.startup;
    if (!current) return;
    if (previous?.instance_id === result.instance_id && (
      current.generation_id < previous.startup.generation_id ||
      (current.generation_id === previous.startup.generation_id &&
       current.catalog_revision < previous.startup.catalog_revision)
    )) return;
    state.startup = result;
    renderStartup();
    refreshIntegrationUpdates(
      previous?.instance_id === result.instance_id ? previous.startup.integrations : null,
      current.integrations,
    );
    const changed = !previous || previous.instance_id !== result.instance_id ||
      JSON.stringify(previous.startup) !== JSON.stringify(current);
    if (changed) void hydrateModelOptions();
    if (changed) void window.CodeSessions?.refresh(result);
    pending = current.catalog === "starting" || current.catalog_file === "starting" ||
      current.code?.state === "starting" || current.messaging?.state === "starting" ||
      Object.values(current.integrations || {}).some((update) => update.state === "starting") ||
      Object.values(current.providers || {}).includes("starting");
  } catch (error) {
    if (error.name !== "AbortError") pending = true;
  } finally {
    if (state.startupRequest === request) {
      state.startupRequest = null;
      if ((pending || state.startupAgain) && !document.hidden) state.startupTimer = setTimeout(refreshStartup, 500);
      state.startupAgain = false;
    }
  }
}

document.addEventListener("visibilitychange", () => {
  clearTimeout(state.startupTimer);
  if (document.hidden) {
    state.startupRequest?.controller.abort();
    state.startupRequest = null;
  } else {
    void refreshStartup();
  }
});
window.addEventListener("pagehide", () => {
  clearTimeout(state.startupTimer);
  state.startupRequest?.controller.abort();
  state.startupRequest = null;
});

async function load({ providersOnly = false } = {}) {
  const request = ++state.configRequest;
  state.localStatusRequest = null;
  state.startupRequest?.controller.abort();
  state.startupRequest = null;
  showMessage("Loading admin config");
  const config = await api("/admin/api/config");
  if (request !== state.configRequest) return;
  config.custom_providers ||= [];
  config.provider_status.push(...config.custom_providers.map((provider) => ({ ...provider, kind: "custom", status: "configured", settings_keys: [], missing_configuration_keys: [] })));
  state.config = config;
  state.configRefreshRequired = false;
  window.CodeSessions.setProviderNames(config.custom_providers);
  state.startup = null;
  state.fields = new Map(config.fields.map((field) => [field.key, field]));
  if (!providersOnly) renderNav();
  state.providerChecks.clear();
  renderProviders(config.provider_status);
  if (!providersOnly) renderSections(config.sections, config.fields);
  document.querySelectorAll(".model-list-editor").forEach((element) => element.modelListEditor.refreshKeyOptions());
  byId("configPath").textContent = config.paths.managed;
  void refreshLocalStatus(config);
  void refreshStartup();
  void refreshConnectedAccounts();
  void hydrateModelOptions();
  if (providersOnly) void window.CodeSessions.refresh();
  else window.CodeSessions.initialize(api);
  if (state.config !== config) return;
  updateDirtyState();
  showMessage("");
}

function renderNav() {
  const nav = byId("sectionNav");
  nav.innerHTML = "";
  const navGroups = ["Workspace", "Routing & Keys", "Operations"];
  const byGroup = new Map(navGroups.map((g) => [g, []]));
  VIEW_GROUPS.forEach((view) => {
    const bucket = byGroup.get(view.group) || byGroup.get("Operations");
    bucket.push(view);
  });
  navGroups.forEach((groupName) => {
    const groupViews = byGroup.get(groupName) || [];
    if (!groupViews.length) return;
    const heading = document.createElement("div");
    heading.className = "nav-group-label";
    heading.textContent = groupName;
    nav.appendChild(heading);
    groupViews.forEach((view) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `nav-link${view.id === state.activeView ? " active" : ""}`;
      button.dataset.view = view.id;
      button.title = view.label;
      button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${view.icon}</svg><span class="nav-link-label"></span>`;
      button.querySelector(".nav-link-label").textContent = view.label;
      if (view.id === state.activeView) {
        button.setAttribute("aria-current", "page");
      }
      button.addEventListener("click", () => {
        navigateToView(view.id);
      });
      nav.appendChild(button);
    });
  });
  setActiveView(state.activeView, { scroll: false });
}

function setActiveView(viewId, { scroll = false } = {}) {
  const activeView =
    VIEW_GROUPS.find((view) => view.id === viewId) || VIEW_GROUPS[0];
  state.activeView = activeView.id;
  byId("pageTitle").textContent = activeView.title;
  renderStartup();
  if (activeView.id === "code") void window.CodeSessions.refresh();
  void refreshStartup();
  const sessionActive = activeView.id === "code";
  document.querySelector(".app-shell").classList.toggle("session-active", sessionActive);
  document.querySelector(".main").classList.toggle("session-main", sessionActive);
  document.querySelector(".topbar").hidden = sessionActive;
  document.querySelector(".action-bar").hidden = !activeView.sections.length;

  document.querySelectorAll(".nav-link").forEach((link) => {
    const selected = link.dataset.view === activeView.id;
    link.classList.toggle("active", selected);
    if (selected) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });

  document.querySelectorAll(".admin-view").forEach((view) => {
    const selected = view.dataset.view === activeView.id;
    view.classList.toggle("active", selected);
    view.hidden = !selected;
  });

  if (scroll) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  if (activeView.id === "code") window.CodeSessions.activate(window.location.pathname);
  else window.CodeSessions.deactivate();
  if (activeView.id !== "logs") stopLogsAutoRefresh();
  if (activeView.id === "overview") void refreshOverview();
  if (activeView.id === "quota") void refreshQuotaView();
  if (activeView.id === "free_hub") void refreshFreeHubView();
  if (activeView.id === "autostart") void refreshAutostartView();
  if (activeView.id === "diagnostics") void refreshDiagnosticsView();
  if (activeView.id === "logs") void refreshLogsView();
  if (activeView.id === "appearance") renderAppearanceView();
  if (activeView.id === "integrations") {
    refreshClaudeIntegration();
    refreshClaudeOnboarding();
    refreshVSCodeChatIntegration();
    refreshJetBrainsIntegration();
    refreshCodexIntegration();
    refreshClaudeDesktopIntegration();
    refreshDshDesktopIntegration();
    void refreshIntegrationsExtras();
  }
}

function navigateToView(viewId) {
  const target = viewId === "providers" ? "/admin" : `/admin/${viewId}`;
  if (window.location.pathname + window.location.search !== target) {
    window.history.pushState({}, "", target);
  }
  setActiveView(viewId, { scroll: true });
}

function renderProviders(providerStatus) {
  const container = byId("providerGroups");
  container.replaceChildren();
  [
    ["oauth", "OAuth providers"],
    ["cloud", "Cloud providers"],
    ["local", "Local providers"],
  ].forEach(([kind, label]) => {
    const group = document.createElement("section");
    group.className = "provider-strip";
    group.dataset.providerGroup = kind;
    const heading = document.createElement("h3");
    heading.textContent = label;
    group.appendChild(heading);
    const subgroups = [
      ["configured", kind === "oauth" ? "Connected" : "Configured"],
      ["unconfigured", kind === "oauth" ? "Not connected" : "Not configured"],
    ];
    if (kind === "oauth") subgroups.unshift(["loading", "Checking account status"]);
    subgroups.forEach(([subgroupId, subgroupLabel]) => {
      const subgroup = document.createElement("div");
      subgroup.dataset.providerSubgroup = subgroupId;
      subgroup.hidden = true;
      const title = document.createElement("h4");
      title.textContent = subgroupLabel;
      title.hidden = subgroupId === "loading";
      const grid = document.createElement("div");
      grid.className = "provider-grid";
      grid.id = `providers-${kind}-${subgroupId}`;
      subgroup.append(title, grid);
      group.appendChild(subgroup);
    });
    container.appendChild(group);
  });
  const custom = document.createElement("section");
  custom.className = "provider-strip";
  custom.dataset.providerGroup = "custom";
  const heading = document.createElement("h3");
  heading.textContent = "Custom providers";
  const add = authButton("Add provider", () => openCustomProviderDialog(), "primary-button");
  add.id = "addCustomProvider";
  add.disabled = !!state.config.custom_providers_locked;
  const empty = document.createElement("p");
  empty.textContent = "No custom providers yet.";
  empty.hidden = state.config.custom_providers.length > 0;
  const grid = document.createElement("div");
  grid.className = "provider-grid";
  grid.id = "providers-custom";
  const header = document.createElement("div");
  header.className = "strip-header";
  header.append(heading, add);
  custom.append(header, empty, grid);
  container.appendChild(custom);
  providerStatus.forEach(updateProviderCard);
  initProviderToolbar();
  applyProviderFilters();
}

function updateProviderCard(provider) {
  const oauth = provider.kind === "connected_account";
  const status = state.authStatuses.get(provider.provider_id);
  const kind = oauth ? "oauth" : provider.kind === "local" ? "local" : "cloud";
  const configured = oauth ? status?.connected : provider.status === "configured";
  const subgroup = oauth && configured == null ? "loading" : configured ? "configured" : "unconfigured";
  const grid = byId(provider.kind === "custom" ? "providers-custom" : `providers-${kind}-${subgroup}`);
  let card = document.querySelector(`[data-provider="${provider.provider_id}"]`);
  if (!card) {
    card = document.createElement("article");
    card.className = "provider-card";
    card.dataset.provider = provider.provider_id;
  }
  const focused = card.contains(document.activeElement);
  const focusedLabel = focused ? document.activeElement.textContent : null;
  const title = document.createElement("span");
  title.className = "provider-title";
  const name = document.createElement("strong");
  name.textContent = connectedAccountName(provider);
  const website = document.createElement("a");
  website.href = provider.website_url;
  website.target = "_blank";
  website.rel = "noopener noreferrer";
  const logo = document.createElement("img");
  logo.className = "provider-logo";
  if (provider.logo_filename) logo.src = new URL(`providers/${provider.logo_filename}`, adminAssetBase);
  logo.alt = "";
  logo.width = 20;
  logo.height = 20;
  website.append(name, logo);
  title.appendChild(provider.kind === "custom" ? name : website);
  const meta = document.createElement("span");
  meta.className = "provider-meta";
  meta.hidden = !oauth;
  const result = document.createElement("span");
  result.className = "provider-check-result";
  result.dataset.providerCheckResult = provider.provider_id;
  result.hidden = true;
  const availability = document.createElement("span");
  availability.className = "provider-availability-result";
  availability.dataset.providerAvailabilityResult = provider.provider_id;
  availability.hidden = true;
  const actions = document.createElement("div");
  actions.className = "provider-actions";
  if (oauth) populateConnectedAccountActions(provider, status, actions);
  if (provider.kind === "custom" || provider.settings_keys?.length) {
    const edit = oauth || configured;
    const settings = authButton(edit ? "Edit" : "Configure", () => openProviderDialog(provider.provider_id), edit ? "secondary-button" : "primary-button");
    settings.dataset.providerSettings = "true";
    settings.setAttribute("aria-haspopup", "dialog");
    settings.setAttribute("aria-controls", "providerDialog");
    actions.appendChild(settings);
  }
  const keyCount = !oauth ? providerKeyCount(provider) : 0;
  if (keyCount > 0) {
    const keyPill = document.createElement("span");
    keyPill.className = "provider-key-badge";
    keyPill.textContent = `${keyCount} key${keyCount === 1 ? "" : "s"}`;
    actions.appendChild(keyPill);
  }
  card.replaceChildren(title, meta, result, availability, actions);
  const next = [...grid.children].find((other) => other !== card &&
    connectedAccountName(provider).localeCompare(providerDisplayName(other.dataset.provider), "en", { sensitivity: "base" }) < 0);
  if (card.parentElement !== grid || card.nextElementSibling !== (next || null)) grid.insertBefore(card, next || null);
  document.querySelectorAll("[data-provider-subgroup]").forEach((section) => {
    section.hidden = section.querySelector(".provider-grid").childElementCount === 0;
  });
  if (focused) {
    const controls = [...card.querySelectorAll("a[href], button:not(:disabled)")];
    (controls.find((control) => control.textContent === focusedLabel) || actions.querySelector("button:not(:disabled)"))?.focus({ preventScroll: true });
  }
  renderProviderCheckResult(provider.provider_id);
  applyProviderFilters();
}

async function refreshProviderConfig() {
  if (!state.configRefreshRequired) return true;
  try { await load({ providersOnly: true }); return true; }
  catch (error) { showMessage(`Could not reload settings: ${error.message}`, "error"); return false; }
}

function applyProviderModalTab(tab) {
  state.providerModalTab = tab;
  const bar = byId("providerDialogModeTabs");
  if (bar) {
    bar.querySelectorAll("[data-provider-tab]").forEach((btn) => {
      const selected = btn.dataset.providerTab === tab;
      btn.classList.toggle("active", selected);
      btn.setAttribute("aria-selected", selected ? "true" : "false");
    });
  }
  const fields = byId("providerFields");
  if (!fields) return;
  [...fields.children].forEach((node) => {
    const tier = node.dataset.fieldTier || "easy";
    if (tab === "all") node.hidden = false;
    else if (tab === "easy") node.hidden = tier === "advanced";
    else node.hidden = tier !== "advanced";
  });
}

async function openProviderDialog(providerId) {
  if (!await refreshProviderConfig()) return;
  if (connectedAccountDescriptor(providerId)?.kind === "custom") return openCustomProviderDialog(providerId);
  state.customProvider = null;
  state.providerId = providerId;
  const provider = connectedAccountDescriptor(providerId);
  byId("providerDialogTitle").textContent = connectedAccountName(provider);
  byId("providerMessage").textContent = "";
  const tabsBar = byId("providerDialogModeTabs");
  if (tabsBar) tabsBar.hidden = (provider.settings_keys || []).length <= 1;
  const fields = byId("providerFields");
  fields.replaceChildren();
  (provider.settings_keys || []).forEach((key) => {
    const field = state.fields.get(key);
    const wrapper = renderField(field);
    wrapper.dataset.fieldTier = field?.advanced ? "advanced" : "easy";
    const shared = state.config.provider_status.filter((other) =>
      other.provider_id !== providerId && other.settings_keys?.includes(key),
    );
    if (shared.length) {
      const note = document.createElement("div");
      note.className = "field-description";
      note.textContent = `Shared with ${shared.map(connectedAccountName).join(", ")}.`;
      wrapper.appendChild(note);
    }
    fields.appendChild(wrapper);
  });
  applyProviderModalTab("all");
  renderProviderDialogActions(provider);
  updateDirtyState();
  if (!byId("providerDialog").open) byId("providerDialog").showModal();
  const missing = provider.missing_configuration_keys?.[0];
  const target = missing ? byId(`field-${missing}`) : null;
  const first = target?.dataset.fieldType === "api_key_list"
    ? target.closest(".api-key-editor").querySelector("input:not([type=hidden]):not(:disabled), button:not(:disabled)")
    : target || fields.querySelector("input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)");
  first?.focus();
}

const CUSTOM_LABELS = {
  provider_default: "Provider default", openai_effort: "OpenAI effort", limited_effort: "Limited effort (low / medium / high)",
  reasoning_object: "Reasoning object", thinking: "Thinking on/off", chat_template: "Chat-template thinking",
  native_responses: "Native reasoning", messages_manual: "Token-budget thinking", messages_adaptive: "Adaptive thinking",
};

async function openCustomProviderDialog(providerId = null) {
  if (!await refreshProviderConfig()) return;
  const provider = state.config.custom_providers.find((item) => item.provider_id === providerId) || {
    display_name: "", base_url: "", api_keys: { revision: null, entries: [] }, api_format: "openai_chat", reasoning_format: "provider_default", reasoning_history_format: "reasoning_content", model_ids: [],
  };
  state.providerId = providerId || "__custom_new__";
  state.customProvider = provider;
  const tabsBar = byId("providerDialogModeTabs");
  if (tabsBar) tabsBar.hidden = true;
  byId("providerDialogTitle").textContent = providerId ? provider.display_name : "Add provider";
  byId("providerMessage").textContent = "";
  byId("providerDialogCheck").hidden = true;
  renderProviderCheckMessage(byId("providerDialogAvailability"), null);
  const fields = byId("providerFields");
  fields.replaceChildren();
  const formats = (state.config.custom_reasoning_formats || {})[provider.api_format] || ["provider_default"];
  const definitions = [
    ["display_name", "Name", "string", [], ""],
    ["base_url", "Base URL", "string", [], "Include the API path, for example https://gateway.example/v1."],
    ["api_keys", "API keys", "api_key_list", [], "Key 1 is used. Leave the list empty for endpoints that do not require a key."],
    ["api_format", "API format", "select", [["openai_chat", "Chat Completions"], ["openai_responses", "Responses"], ["anthropic_messages", "Anthropic Messages"]], "Select the API exposed by your endpoint."],
    ["reasoning_format", "Reasoning format", "select", formats.map((value) => [value, CUSTOM_LABELS[value]]), "How Uni-Claude sends reasoning controls. Provider default leaves computation to the upstream."],
    ["reasoning_history_format", "Reasoning history format", "select", [["reasoning_content", "reasoning_content"], ["reasoning", "reasoning"]], "How previous reasoning is sent to a Chat Completions endpoint."],
    ["model_ids", "Model IDs", "textarea", [], "Optional, one upstream model ID per line. Leave empty to discover models automatically."],
  ];
  for (const [key, label, type, options, description] of definitions) {
    fields.appendChild(renderField({ key, label, type, options: options.map(([value, label]) => ({value, label})), description,
      value: key === "model_ids" ? provider.model_ids.join("\n") : key === "reasoning_history_format" && provider.api_format !== "openai_chat" ? "reasoning_content" : provider[key], nullable: key === "api_keys", secret: key === "api_keys",
      configured: key === "api_keys" && !!provider.api_keys?.entries.length, locked: !!state.config.custom_providers_locked, source: state.config.custom_providers_locked ? "process" : "managed_env" }));
  }
  const format = byId("field-api_format");
  const reasoning = byId("field-reasoning_format");
  const history = byId("field-reasoning_history_format");
  history.closest(".field").hidden = format.value !== "openai_chat";
  format.addEventListener("change", () => {
    const allowed = state.config.custom_reasoning_formats[format.value];
    const previous = reasoning.value;
    reasoning.replaceChildren(...allowed.map((value) => option(value, CUSTOM_LABELS[value])));
    reasoning.value = allowed.includes(previous) ? previous : "provider_default";
    history.closest(".field").hidden = format.value !== "openai_chat";
    updateDirtyState();
  });
  const actions = byId("providerDialogActions");
  actions.replaceChildren();
  if (providerId && !state.config.custom_providers_locked) {
    if (!provider.model_ids.length) actions.appendChild(authButton("Refresh models", (button) => testProvider(providerId, button), "secondary-button"));
    actions.appendChild(authButton("Remove provider", () => apply(providerId, "delete"), "danger-button"));
    const modelConfig = document.createElement("a");
    modelConfig.href = "/admin/model_config";
    modelConfig.textContent = "Model Config";
    modelConfig.addEventListener("click", (event) => { event.preventDefault(); byId("providerDialog").close(); navigateToView("model_config"); });
    actions.appendChild(modelConfig);
  }
  byId("saveProvider").hidden = false;
  updateDirtyState();
  if (!byId("providerDialog").open) byId("providerDialog").showModal();
  byId("field-display_name").focus();
}

function renderProviderDialogActions(provider) {
  if (state.customProvider) return;
  if (state.providerId !== provider.provider_id) return;
  const actions = byId("providerDialogActions");
  actions.replaceChildren();
  const oauth = provider.kind === "connected_account";
  if (!oauth && !provider.missing_configuration_keys.length) {
    const button = authButton(provider.kind === "local" ? "Test" : "Refresh models", (target) => testProvider(provider.provider_id, target), "secondary-button");
    button.dataset.startupProvider = provider.provider_id;
    if (state.providerChecks.get(provider.provider_id)?.status === "checking") {
      button.dataset.operationBusy = "true";
      button.disabled = true;
      button.textContent = "Checking...";
    }
    actions.appendChild(button);

    const providerModels = (state.modelOptions || []).filter((ref) =>
      String(ref).startsWith(`${provider.provider_id}/`),
    );
    if (providerModels.length) {
      actions.appendChild(
        authButton(`Use ${providerModels[0].split("/").slice(1).join("/")}`, async () => {
          try {
            await api("/admin/api/config/apply", {
              method: "POST",
              body: JSON.stringify({ values: { MODEL: providerModels[0] } }),
            });
            await load({ providersOnly: true });
            showMessage(`Active default model switched to ${providerModels[0]}.`, "ok");
          } catch (error) {
            showMessage(`Could not switch model: ${error.message}`, "error");
          }
        }, "secondary-button"),
      );
    }
  }
  const check = oauth ? null : providerCheckResult(provider.provider_id);
  renderProviderCheckMessage(byId("providerDialogCheck"), check);
  renderProviderCheckMessage(byId("providerDialogAvailability"), check?.availability);
  byId("saveProvider").hidden = !provider.settings_keys?.length;
  renderStartup();
}

function connectedAccountName(provider) {
  return provider.display_name || provider.provider_id;
}

function connectedAccountMeta(provider, status) {
  if (!status) return "Checking account status…";
  const providerName = connectedAccountName(provider);
  if (status.state === "connecting") {
    if (status.mode === "device" && status.user_code && status.verification_url) {
      return `Enter code ${status.user_code} at ${status.verification_url}`;
    }
    return status.message || "Finish signing in, then return to this page.";
  }
  if (status.connected) {
    return providerCheckResult(provider.provider_id)?.message || "Checking models…";
  }
  return status.message || `Connect your ${providerName} account to discover models.`;
}

function populateConnectedAccountActions(provider, status, actions) {
  const providerId = provider.provider_id;
  if (!status) {
    const loading = authButton("Loading…", () => {}, "secondary-button startup-busy");
    loading.disabled = true;
    loading.setAttribute("aria-busy", "true");
    actions.appendChild(loading);
    return;
  }
  if (status.state === "connecting") {
    const target = status.authorization_url || status.verification_url;
    if (target) {
      actions.appendChild(authButton("Open sign-in", () => window.open(target, "_blank", "noopener")));
    }
    if (status.mode === "device" && status.user_code) {
      actions.appendChild(
        authButton("Copy code", () => copyDeviceCode(status.user_code), "secondary-button"),
      );
    }
    actions.appendChild(
      authButton("Cancel sign-in", () => cancelConnectedAccountLogin(providerId), "secondary-button"),
    );
    return;
  }
  if (status.connected) {
    actions.appendChild(authButton("Disconnect", () => disconnectConnectedAccount(providerId), "danger-button"));
    return;
  }
  const modes = Array.isArray(status.supported_login_modes) ? status.supported_login_modes : [];
  const defaultMode = status.default_login_mode;
  if (!["browser", "device"].includes(defaultMode) || !modes.includes(defaultMode)) {
    actions.appendChild(authButton("Retry", () => refreshConnectedAccount(provider)));
    return;
  }
  actions.appendChild(
    authButton(
      "Connect",
      (button) => startConnectedAccountLogin(providerId, defaultMode, button),
    ),
  );
}

function authButton(label, action, className = "primary-button") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", () => action(button));
  return button;
}

async function refreshConnectedAccounts() {
  const providers = (state.config?.provider_status || []).filter(
    (provider) => provider.kind === "connected_account",
  );
  await Promise.all(providers.map(refreshConnectedAccount));
}

async function refreshConnectedAccount(provider) {
  const config = state.config;
  clearConnectedAccountPoll(provider.provider_id);
  updateConnectedAccountCard(provider, null);
  try {
    const status = await api(`/admin/api/providers/${provider.provider_id}/auth`);
    if (config !== state.config) return;
    updateConnectedAccountCard(provider, status);
    if (status.state === "connecting") pollConnectedAccount(provider);
  } catch (error) {
    if (config !== state.config) return;
    updateConnectedAccountCard(provider, {
      state: "error",
      connected: null,
      message: error.message,
    });
  }
}

function updateConnectedAccountCard(provider, status) {
  if (status) void refreshStartup();
  if (JSON.stringify(state.authStatuses.get(provider.provider_id)) === JSON.stringify(status)) return;
  state.authStatuses.set(provider.provider_id, status);
  updateProviderCard(provider);
  renderProviderDialogActions(provider);
}

async function startConnectedAccountLogin(providerId, mode, button) {
  const buttons = button.closest(".provider-actions").querySelectorAll("button");
  buttons.forEach((action) => { action.disabled = true; });
  clearConnectedAccountPoll(providerId);
  const popup = mode === "browser" ? window.open("about:blank", "_blank") : null;
  if (popup) popup.opener = null;
  try {
    const status = await api(`/admin/api/providers/${providerId}/auth/login`, {
      method: "POST",
      body: JSON.stringify({ mode }),
    });
    const provider = connectedAccountDescriptor(providerId);
    updateConnectedAccountCard(provider, status);
    const target = status.authorization_url || status.verification_url;
    if (mode === "browser") {
      if (target && popup) {
        popup.location.replace(target);
      } else if (target) {
        window.open(target, "_blank", "noopener");
      } else if (popup) {
        popup.close();
      }
    }
    if (status.state === "connecting") pollConnectedAccount(provider);
    else if (status.connected) await hydrateModelOptions();
  } catch (error) {
    if (popup) popup.close();
    showMessage(error.message, true);
    buttons.forEach((action) => { action.disabled = false; });
  }
}

async function cancelConnectedAccountLogin(providerId) {
  clearConnectedAccountPoll(providerId);
  const provider = connectedAccountDescriptor(providerId);
  try {
    const status = await api(`/admin/api/providers/${providerId}/auth/cancel`, {
      method: "POST",
    });
    updateConnectedAccountCard(provider, status);
  } catch (error) {
    showMessage(error.message, true);
    pollConnectedAccount(provider);
  }
}

async function disconnectConnectedAccount(providerId) {
  const provider = connectedAccountDescriptor(providerId);
  if (!window.confirm(`Disconnect this ${connectedAccountName(provider)} account from Uni-Claude?`)) return;
  clearConnectedAccountPoll(providerId);
  try {
    const status = await api(`/admin/api/providers/${providerId}/auth`, { method: "DELETE" });
    updateConnectedAccountCard(provider, status);
    await hydrateModelOptions();
  } catch (error) {
    showMessage(error.message, true);
  }
}

function pollConnectedAccount(provider) {
  const providerId = provider.provider_id;
  clearConnectedAccountPoll(providerId);
  const poller = { timer: null };
  state.authPollers.set(providerId, poller);
  const poll = async () => {
    try {
      const status = await api(`/admin/api/providers/${providerId}/auth`);
      if (state.authPollers.get(providerId) !== poller) return;
      updateConnectedAccountCard(provider, status);
      if (status.state === "connecting") {
        poller.timer = window.setTimeout(poll, 1000);
      } else {
        state.authPollers.delete(providerId);
        if (status.connected) await hydrateModelOptions();
      }
    } catch (error) {
      if (state.authPollers.get(providerId) !== poller) return;
      state.authPollers.delete(providerId);
      showMessage(error.message, true);
    }
  };
  poller.timer = window.setTimeout(poll, 1000);
}

function clearConnectedAccountPoll(providerId) {
  const poller = state.authPollers.get(providerId);
  if (poller?.timer) window.clearTimeout(poller.timer);
  state.authPollers.delete(providerId);
}

function connectedAccountDescriptor(providerId) {
  return state.config.provider_status.find(
    (provider) => provider.provider_id === providerId,
  );
}

async function copyDeviceCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    showMessage("Device code copied.");
  } catch {
    showMessage(`Copy this device code: ${code}`);
  }
}

function modelCountMessage(count) {
  return `${count} model${count === 1 ? "" : "s"} available`;
}

function providerCheckResult(providerId) {
  const check = state.providerChecks.get(providerId);
  // An explicit check takes precedence over background discovery and reachability.
  if (check?.source === "manual") return check;
  const discovery = state.startup?.startup?.providers?.[providerId];
  let result;
  if (discovery === "starting") {
    result = { status: "checking", message: "Checking models…" };
  } else if (discovery === "failed") {
    result = { status: "error", message: state.startup.startup.provider_errors?.[providerId] || "Could not load models. Check the provider's settings and retry." };
  } else if (discovery === "ready") {
    result = { status: "ok", message: modelCountMessage(state.startup.cached_models[providerId]?.length || 0) };
  } else if (discovery === "unavailable") {
    return {
      status: "",
      message: "Local server unavailable",
      availability: check ? { ...check, status: "" } : undefined,
    };
  }
  // Model discovery and endpoint reachability are separate observations.
  return result ? { ...result, availability: check } : check;
}

function updateProviderCheckResult(providerId, status, message, source = "manual") {
  state.providerChecks.set(providerId, { status, message, source });
  renderProviderCheckResult(providerId);
}

function renderProviderCheckMessage(element, check) {
  for (const status of ["ok", "error", "checking"]) {
    element.classList.toggle(status, check?.status === status);
  }
  element.textContent = check?.message || "";
  element.hidden = !check?.message;
}

function renderProviderCheckResult(providerId) {
  const check = providerCheckResult(providerId);
  const { status = "" } = check || {};
  const card = document.querySelector(`[data-provider="${providerId}"]`);
  if (!card) return;
  const provider = connectedAccountDescriptor(providerId);
  if (provider.kind === "connected_account") {
    const account = state.authStatuses.get(providerId);
    const meta = card.querySelector(".provider-meta");
    meta.textContent = connectedAccountMeta(provider, account);
    meta.className = "provider-meta";
    if (account?.connected && account.state !== "connecting") {
      meta.classList.add("provider-check-result", status || "checking");
    }
    if (account?.state === "error") meta.classList.add("error");
    return;
  }
  renderProviderCheckMessage(card.querySelector(".provider-check-result"), check);
  renderProviderCheckMessage(card.querySelector(".provider-availability-result"), check?.availability);
  if (state.providerId === providerId) {
    renderProviderCheckMessage(byId("providerDialogCheck"), check);
    renderProviderCheckMessage(byId("providerDialogAvailability"), check?.availability);
  }
}

function providerKeyCount(provider) {
  if (provider.kind === "custom") {
    return Array.isArray(provider.api_keys?.entries) ? provider.api_keys.entries.length : 0;
  }
  const keys = provider.settings_keys || [];
  let total = 0;
  keys.forEach((k) => {
    const field = state.fields.get(k);
    if (field?.type === "api_key_list" && Array.isArray(field.value?.entries)) {
      total += field.value.entries.length;
    } else if (field?.type === "string" && field?.secret && field?.configured) {
      total += 1;
    }
  });
  return total;
}

function renderSubCategoryTabs(containerId, tabs, activeId, onSelect) {
  const host = byId(containerId);
  if (!host) return;
  host.replaceChildren();
  tabs.forEach(([id, label]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "tab";
    btn.className = `subnav-tab${activeId === id ? " active" : ""}`;
    btn.setAttribute("aria-selected", activeId === id ? "true" : "false");
    btn.dataset.subcat = id;
    btn.textContent = label;
    btn.addEventListener("click", () => {
      onSelect(id);
      host.querySelectorAll(".subnav-tab").forEach((el) => {
        const selected = el.dataset.subcat === id;
        el.classList.toggle("active", selected);
        el.setAttribute("aria-selected", selected ? "true" : "false");
      });
    });
    host.appendChild(btn);
  });
}

function applyModelConfigCategory(category = state.modelConfigCategory) {
  state.modelConfigCategory = category;
  const modelsSec = byId("section-models");
  const webSec = byId("section-web_tools");
  if (modelsSec) {
    modelsSec.hidden = category === "web_tools";
    const rowsAndFields = modelsSec.querySelectorAll(".model-route-row, .field-grid > .field");
    rowsAndFields.forEach((el) => {
      if (category === "all") {
        delete el.dataset.subcatHidden;
        return;
      }
      const key = el.dataset?.key || "";
      const isRouteRow = el.classList.contains("model-route-row");
      const isRouting =
        key === "MODEL_FALLBACKS" ||
        key.startsWith("SMART_") ||
        key.includes("ROUTING") ||
        key.includes("FAILOVER") ||
        key.includes("COOLDOWN") ||
        key.includes("RELIABILITY");
      const show =
        category === "tiers"
          ? isRouteRow || (!isRouting && key !== "")
          : category === "smart_routing"
            ? isRouting
            : true;
      if (show) delete el.dataset.subcatHidden;
      else el.dataset.subcatHidden = "true";
    });
    if (category === "smart_routing") {
      modelsSec.classList.add("show-advanced");
    }
  }
  if (webSec) {
    webSec.hidden = category === "tiers" || category === "smart_routing";
  }
}

function applyMessagingCategory(category = state.messagingCategory) {
  state.messagingCategory = category;
  const msgSec = byId("section-messaging");
  const voiceSec = byId("section-voice");
  if (msgSec) msgSec.hidden = category === "voice";
  if (voiceSec) voiceSec.hidden = category === "messaging";
}

function renderSections(sections, fields) {
  state.modelComboboxes.clear();
  VIEW_GROUPS.filter((view) => view.sections.length).forEach((view) => {
    byId(view.containerId).innerHTML = "";
  });

  const sectionById = new Map(sections.map((section) => [section.id, section]));
  const bySection = new Map();
  sections.forEach((section) => bySection.set(section.id, []));
  fields.forEach((field) => {
    if (!bySection.has(field.section)) bySection.set(field.section, []);
    bySection.get(field.section).push(field);
  });

  VIEW_GROUPS.forEach((view) => {
    const container = byId(view.containerId);
    view.sections.forEach((sectionId) => {
      const section = sectionById.get(sectionId);
      const sectionFields = bySection.get(sectionId) || [];
      if (!section || sectionFields.length === 0) return;

      const sectionEl = document.createElement("section");
      sectionEl.className = "settings-section";
      sectionEl.id = `section-${section.id}`;

      const heading = document.createElement("div");
      heading.className = "section-heading";
      heading.innerHTML = `<div><h3>${section.label}</h3><p>${section.description}</p></div>`;
      if (section.id === "models") {
        const refreshButton = document.createElement("button");
        refreshButton.type = "button";
        refreshButton.className = "secondary-button";
        refreshButton.textContent = "Refresh models";
        refreshButton.dataset.startupCatalog = "true";
        refreshButton.addEventListener("click", () => refreshModelOptions(refreshButton));
        heading.appendChild(refreshButton);
      }
      sectionEl.appendChild(heading);

      const grid = document.createElement("div");
      grid.className = "field-grid";
      if (section.id === "models") {
        renderModelRoutes(grid, sectionFields);
      } else {
        sectionFields.forEach((field) => grid.appendChild(renderField(field)));
      }
      sectionEl.appendChild(grid);

      if (sectionFields.some((field) => field.advanced)) {
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "ghost-button advanced-toggle";
        toggle.textContent = "Show advanced";
        toggle.addEventListener("click", () => {
          const showing = sectionEl.classList.toggle("show-advanced");
          toggle.textContent = showing ? "Hide advanced" : "Show advanced";
        });
        sectionEl.appendChild(toggle);
      }

      container.appendChild(sectionEl);
    });
  });

  renderSubCategoryTabs(
    "modelConfigSubnav",
    [
      ["all", "All Settings"],
      ["tiers", "Models & Tiers"],
      ["smart_routing", "Smart Routing & Fallbacks"],
      ["web_tools", "Web Tools"],
    ],
    state.modelConfigCategory,
    (cat) => applyModelConfigCategory(cat),
  );
  applyModelConfigCategory(state.modelConfigCategory);

  renderSubCategoryTabs(
    "messagingSubnav",
    [
      ["all", "All"],
      ["messaging", "Chat Platforms"],
      ["voice", "Voice & Audio"],
    ],
    state.messagingCategory,
    (cat) => applyMessagingCategory(cat),
  );
  applyMessagingCategory(state.messagingCategory);
}

function renderModelRoutes(grid, fields) {
  const fieldsByKey = new Map(fields.map((field) => [field.key, field]));
  const routes = [
    ["Default", "MODEL", "REASONING_POLICY"],
    ["Fable", "MODEL_FABLE", "REASONING_FABLE"],
    ["Opus", "MODEL_OPUS", "REASONING_OPUS"],
    ["Sonnet", "MODEL_SONNET", "REASONING_SONNET"],
    ["Haiku", "MODEL_HAIKU", "REASONING_HAIKU"],
  ];
  for (const [name, modelKey, effortKey] of routes) {
    const row = document.createElement("div");
    row.className = "model-route-row";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", `${name} model and effort`);
    row.append(renderField(fieldsByKey.get(modelKey)), renderField(fieldsByKey.get(effortKey)));
    grid.appendChild(row);
    fieldsByKey.delete(modelKey);
    fieldsByKey.delete(effortKey);
  }
  fieldsByKey.forEach((field) => grid.appendChild(renderField(field)));
}

function renderField(field) {
  const wrapper = document.createElement("div");
  wrapper.className = `field${field.advanced ? " advanced-field" : ""}`;
  wrapper.dataset.key = field.key;

  const label = document.createElement("label");
  label.htmlFor = `field-${field.key}`;
  const labelText = document.createElement("span");
  labelText.textContent = field.label;
  label.appendChild(labelText);

  const source = sourceText(field);
  if (source) {
    const sourceEl = document.createElement("span");
    sourceEl.className = "field-source";
    sourceEl.textContent = source;
    label.appendChild(sourceEl);
  }

  if (field.type === "api_key_list") {
    label.id = `field-${field.key}-label`;
    label.removeAttribute("for");
    const editor = new window.UcApiKeyEditor(field, updateDirtyState);
    wrapper.append(label, editor.element);
    if (field.description) {
      const description = document.createElement("div");
      description.className = "field-description";
      description.textContent = field.description;
      wrapper.appendChild(description);
    }
    return wrapper;
  }

  const input = window.UcFormControls.configure(inputForField(field));
  input.id = `field-${field.key}`;
  input.dataset.key = field.key;
  input.dataset.original = comparableValue(field.value);
  input.dataset.secret = field.secret ? "true" : "false";
  input.dataset.configured = field.configured ? "true" : "false";
  input.dataset.nullable = field.nullable ? "true" : "false";
  input.dataset.remove = "false";
  input.dataset.fieldType = field.type;
  input.disabled = field.locked;
  input.addEventListener("input", updateDirtyState);
  input.addEventListener("change", updateDirtyState);
  input.addEventListener("input", () => {
    input.dataset.remove = "false";
    clearCredentialError(input);
    if (state.providerId) credentialEditors().forEach((editor) => editor.clearResults());
  });
  if (field.type === "optional_model") {
    input.addEventListener("blur", () => {
      if (!input.value.trim() || input.value.trim().toLowerCase() === "none") {
        input.value = "None";
        updateDirtyState();
      }
    });
  }

  let control = input;
  if (field.type === "model" || field.type === "optional_model") {
    control = createModelCombobox(input, field).element;
  } else if (field.type === "model_list") {
    const editor = new ModelListEditor(input, field);
    label.htmlFor = editor.inputId;
    control = editor.element;
  }
  wrapper.append(label, control);
  if (field.secret && field.nullable && field.configured && !field.locked) {
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "ghost-button secret-remove";
    removeButton.textContent = "Remove";
    removeButton.addEventListener("click", () => {
      const removing = input.dataset.remove !== "true";
      input.dataset.remove = removing ? "true" : "false";
      input.readOnly = removing;
      removeButton.textContent = removing ? "Undo removal" : "Remove";
      clearCredentialError(input);
      updateDirtyState();
    });
    wrapper.appendChild(removeButton);
  }
  if (field.description) {
    const description = document.createElement("div");
    description.className = "field-description";
    description.textContent = field.description;
    wrapper.appendChild(description);
  }
  return wrapper;
}

function inputForField(field) {
  if (field.type === "textarea") { const input = document.createElement("textarea"); input.rows = 3; input.value = field.value || ""; return input; }
  if (field.type === "boolean") {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = String(field.value).toLowerCase() === "true";
    input.dataset.original = input.checked ? "true" : "false";
    return input;
  }

  if (field.type === "select") {
    const select = document.createElement("select");
    field.options.forEach((item) =>
      select.appendChild(option(item.value, item.label)),
    );
    select.value = field.value || field.options[0]?.value || "";
    return select;
  }

  if (field.type === "textarea") {
    const textarea = document.createElement("textarea");
    textarea.value = field.value || "";
    return textarea;
  }

  if (field.type === "model" || field.type === "optional_model") {
    const input = document.createElement("input");
    input.type = "text";
    input.value = field.value || (field.type === "optional_model" ? "None" : "");
    input.autocomplete = "off";
    return input;
  }

  if (field.type === "model_list") {
    const input = document.createElement("input");
    input.type = "hidden";
    input.value = field.value || "";
    return input;
  }

  const input = document.createElement("input");
  input.type = field.type === "number" ? "number" : "text";
  if (field.type === "secret") {
    input.setAttribute("autocapitalize", "none");
    input.spellcheck = false;
    input.setAttribute("autocorrect", "off");
    input.placeholder = field.configured
      ? "Configured - enter a new value to replace"
      : "Not configured";
    input.value = "";
    input.autocomplete = "off";
  } else {
    input.value = field.value || "";
  }
  return input;
}

function createModelCombobox(input, field) {
  return new window.UcModelCombobox(input, {
    listboxId: `model-options-${field.key}`,
    label: field.label,
    displayValue: (value) => state.modelLabels.get(value) || value,
    values: () =>
      field.type === "optional_model"
        ? ["None", ...state.modelOptions]
        : state.modelOptions,
    emptyMessage: () =>
      state.modelOptions.length
        ? "No matching models. You can still enter a custom slug."
        : "No discovered models. Refresh models or enter a custom slug.",
    registry: state.modelComboboxes,
  });
}

class ModelListEditor {
  constructor(input, field) {
    this.input = input;
    this.field = field;
    this.values = input.value ? JSON.parse(input.value) : [];
    this.inputId = `field-${field.key}-add`;
    this.rowComboboxes = [];
    this.rowKeys = [];
    this.draggedEntry = null;

    this.element = document.createElement("div");
    this.element.className = "model-list-editor";
    this.element.modelListEditor = this;

    const addRow = document.createElement("div");
    addRow.className = "model-list-add";
    const addCombobox = this.modelCombobox("", "add", "New fallback model");
    this.addInput = addCombobox.input;
    this.addEffort = this.effortSelect("inherit", "Fallback reasoning effort");
    this.addEffort.id = `field-${field.key}-effort`;
    this.addKey = this.keySelect("", 1, "Fallback API key");
    this.addProviderId = "";
    const updateAddModel = () => {
      const providerId = this.providerId(this.addInput.value);
      this.updateKeySelect(this.addKey, this.addInput.value, providerId === this.addProviderId ? Number(this.addKey.value) : 1);
      this.addProviderId = providerId;
    };
    this.addInput.addEventListener("input", updateAddModel);
    this.addInput.addEventListener("change", updateAddModel);

    this.addButton = this.actionButton("", "Add fallback", () => this.add());
    this.addButton.className = "secondary-button model-list-action";
    this.addButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 6v12M6 12h12" stroke-linecap="round"/></svg>';
    addRow.append(addCombobox.element, this.addEffort, this.addKey, this.addButton);

    this.rows = document.createElement("div");
    this.rows.className = "model-list-rows";
    this.rows.addEventListener("dragover", (event) => {
      if (!this.draggedEntry || this.field.locked) return;
      event.preventDefault();
      this.clearDropIndicators();
      const insertion = this.dropInsertion(event);
      if (this.dropDestination(insertion) === this.values.indexOf(this.draggedEntry)) {
        event.dataTransfer.dropEffect = "none";
        return;
      }
      event.dataTransfer.dropEffect = "move";
      const next = this.rows.children[insertion];
      const marker = next || this.rows.lastElementChild;
      marker.dataset.dropPosition = next ? "before" : "after";
    });
    this.rows.addEventListener("dragleave", (event) => {
      if (!this.rows.contains(event.relatedTarget)) this.clearDropIndicators();
    });
    this.rows.addEventListener("drop", (event) => {
      if (!this.draggedEntry || this.field.locked) return;
      event.preventDefault();
      const moved = this.draggedEntry;
      const destination = this.dropDestination(this.dropInsertion(event));
      this.clearDrag();
      this.move(moved, destination);
    });
    this.element.append(input, this.rows, addRow);
    this.renderRows();
  }

  add() {
    const value = this.addInput.value.trim();
    if (!value) {
      showMessage("Enter a full provider/model fallback.", "error");
      return;
    }
    const apiKeyNumber = Number(this.addKey.value);
    if (this.values.some((entry) => entry.model === value && (entry.api_key_number ?? 1) === apiKeyNumber)) {
      showMessage("That model and API key are already in the fallback list.", "error");
      return;
    }
    this.values.push({ model: value, reasoning: this.addEffort.value, api_key_number: apiKeyNumber });
    this.addInput.value = "";
    this.addEffort.value = "inherit";
    this.addProviderId = "";
    this.updateKeySelect(this.addKey, "", 1);
    showMessage("");
    this.sync();
    this.renderRows();
  }

  move(entry, destination) {
    const index = this.values.indexOf(entry);
    if (this.field.locked || destination < 0 || destination >= this.values.length || index === destination) return;
    this.values.splice(index, 1);
    this.values.splice(destination, 0, entry);
    this.sync();
    this.renderRows();
  }

  remove(index) {
    this.values.splice(index, 1);
    this.sync();
    this.renderRows();
  }

  sync() {
    this.input.value = this.values.length ? JSON.stringify(this.values) : "";
    this.input.dataset.remove = "false";
    this.input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  renderRows() {
    this.rowComboboxes.forEach((combobox) => {
      combobox.close();
      state.modelComboboxes.delete(combobox);
    });
    this.rowComboboxes = [];
    this.rowKeys = [];
    this.rows.replaceChildren();

    this.values.forEach((entry, index) => {
      const row = document.createElement("div");
      row.className = "model-list-row";

      const combobox = this.modelCombobox(entry.model, `row-${index}`, `Fallback model ${index + 1}`);
      this.rowComboboxes.push(combobox);
      const effort = this.effortSelect(entry.reasoning, `Reasoning effort for ${entry.model}`);
      effort.addEventListener("change", () => {
        entry.reasoning = effort.value;
        this.sync();
      });
      const key = this.keySelect(entry.model, entry.api_key_number ?? 1, `API key for ${entry.model}`);
      this.rowKeys.push({ entry, select: key });
      key.addEventListener("change", () => {
        entry.api_key_number = Number(key.value);
        this.sync();
      });

      const handle = this.actionButton("⠿", `Move ${entry.model}`);
      handle.classList.add("model-list-drag");
      handle.draggable = !this.field.locked;
      handle.title = "Drag to reorder, or use the up and down arrow keys.";
      handle.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        this.move(entry, this.values.indexOf(entry) + (event.key === "ArrowUp" ? -1 : 1));
        this.rows.children[this.values.indexOf(entry)].querySelector(".model-list-drag").focus();
      });
      handle.addEventListener("dragstart", (event) => {
        this.draggedEntry = entry;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", entry.model);
        row.classList.add("dragging");
      });
      handle.addEventListener("dragend", () => this.clearDrag());

      const remove = this.actionButton("", `Remove ${entry.model}`, () => this.remove(index));
      remove.className = "danger-button model-list-action";
      remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      const updateModel = () => {
        const previousProvider = this.providerId(entry.model);
        entry.model = combobox.input.value.trim();
        if (this.providerId(entry.model) !== previousProvider) entry.api_key_number = 1;
        this.updateKeySelect(key, entry.model, entry.api_key_number ?? 1);
        key.setAttribute("aria-label", `API key for ${entry.model}`);
        effort.setAttribute("aria-label", `Reasoning effort for ${entry.model}`);
        handle.setAttribute("aria-label", `Move ${entry.model}`);
        remove.setAttribute("aria-label", `Remove ${entry.model}`);
        this.sync();
      };
      combobox.input.addEventListener("input", updateModel);
      combobox.input.addEventListener("change", updateModel);

      row.append(handle, combobox.element, effort, key, remove);
      this.rows.appendChild(row);
    });
  }

  modelCombobox(value, suffix, label) {
    const input = window.UcFormControls.configure(document.createElement("input"));
    input.id = `field-${this.field.key}-${suffix}`;
    input.type = "text";
    input.autocomplete = "off";
    input.placeholder = "provider/model";
    input.disabled = this.field.locked;
    input.value = value;
    input.setAttribute("aria-label", label);
    return createModelCombobox(input, { ...this.field, key: `${this.field.key}-${suffix}`, label, type: "model" });
  }

  dropInsertion(event) {
    const index = Array.from(this.rows.children).findIndex((row) => {
      const bounds = row.getBoundingClientRect();
      return event.clientY < bounds.top + bounds.height / 2;
    });
    return index === -1 ? this.values.length : index;
  }

  dropDestination(insertion) {
    const source = this.values.indexOf(this.draggedEntry);
    return insertion - (source < insertion ? 1 : 0);
  }

  clearDropIndicators() {
    this.rows.querySelectorAll("[data-drop-position]").forEach((row) => delete row.dataset.dropPosition);
  }

  clearDrag() {
    this.draggedEntry = null;
    this.clearDropIndicators();
    this.rows.querySelectorAll(".dragging").forEach((row) => row.classList.remove("dragging"));
  }

  effortSelect(value, label) {
    const select = window.UcFormControls.configure(document.createElement("select"));
    this.field.options.forEach((item) => select.appendChild(option(item.value, item.label)));
    select.value = value;
    select.disabled = this.field.locked;
    select.setAttribute("aria-label", label);
    return select;
  }

  providerId(model) {
    return model.includes("/") ? model.trim().split("/", 1)[0] : "";
  }

  keyCount(model) {
    const providerId = this.providerId(model);
    const custom = state.config.custom_providers.find((provider) => provider.provider_id === providerId);
    if (custom) return custom.api_keys.entries.length;
    const provider = state.config.provider_status.find((item) => item.provider_id === providerId);
    const credential = provider?.settings_keys.map((key) => state.fields.get(key)).find((field) => field?.type === "api_key_list");
    return credential ? credential.value.entries.length : null;
  }

  keySelect(model, value, label) {
    const select = window.UcFormControls.configure(document.createElement("select"));
    select.setAttribute("aria-label", label);
    this.updateKeySelect(select, model, value);
    return select;
  }

  updateKeySelect(select, model, value) {
    const count = this.keyCount(model);
    select.replaceChildren();
    if (count === null) {
      select.appendChild(option(1, this.providerId(model) ? "Default authentication" : "Key 1"));
    } else {
      for (let number = 1; number <= Math.max(1, count); number++) select.appendChild(option(number, `Key ${number}`));
    }
    if (value > Math.max(1, count ?? 1)) {
      const unavailable = option(value, `Key ${value} (unavailable)`);
      unavailable.disabled = true;
      select.appendChild(unavailable);
    }
    select.value = String(value);
    select.disabled = this.field.locked || count === null || (count === 0 && value === 1);
  }

  refreshKeyOptions() {
    this.updateKeySelect(this.addKey, this.addInput.value, Number(this.addKey.value));
    this.rowKeys.forEach(({ entry, select }) => this.updateKeySelect(select, entry.model, entry.api_key_number ?? 1));
  }

  actionButton(text, label, action = null) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ghost-button model-list-action";
    button.textContent = text;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.disabled = this.field.locked;
    if (action) button.addEventListener("click", action);
    return button;
  }
}

function option(value, label) {
  const optionEl = document.createElement("option");
  optionEl.value = value;
  optionEl.textContent = label;
  return optionEl;
}

function readFieldValue(input) {
  if (input.dataset.fieldType === "api_key_list") return JSON.parse(input.value);
  if (input.type === "checkbox") return input.checked ? "true" : "false";
  if (input.dataset.remove === "true") return null;
  if (
    input.dataset.fieldType === "optional_model" &&
    input.value.trim().toLowerCase() === "none"
  ) {
    return null;
  }
  if (input.dataset.secret === "true" && input.dataset.configured === "true") {
    return input.value ? input.value : MASKED_SECRET;
  }
  if (input.dataset.nullable === "true" && !input.value.trim()) return null;
  return input.value;
}

function comparableValue(value) {
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return value === null ? NULL_VALUE : String(value);
}

function changedValues(root = byId("adminViews")) {
  const values = {};
  root.querySelectorAll("[data-key]").forEach((input) => {
    if (input.disabled || !input.matches("input, select, textarea")) return;
    const value = readFieldValue(input);
    if (comparableValue(value) !== input.dataset.original) {
      values[input.dataset.key] = value;
    }
  });
  return values;
}

function updateDirtyState() {
  const count = Object.keys(changedValues()).length;
  byId("dirtyState").textContent =
    state.restart ? "Changes saved" : count === 0 ? "No changes" : `${count} unsaved change${count === 1 ? "" : "s"}`;
  byId("applyButton").disabled = state.applying || (!state.restart && count === 0);
  byId("saveProvider").disabled = state.applying || !!state.restart || state.configRefreshRequired || !Object.keys(changedValues(byId("providerFields"))).length;
}

function clearCredentialError(input) {
  byId(`${input.id}-error`)?.remove();
  input.removeAttribute("aria-invalid");
  input.removeAttribute("aria-describedby");
}

function credentialEditors() {
  return [...byId("providerFields").querySelectorAll(".api-key-editor")].map((element) => element.apiKeyEditor);
}

function showCredentialErrors(checks, rowErrors = []) {
  let first = null;
  [...rowErrors.map((error) => ({ ...error, status: "rejected" })), ...checks].forEach((check) => {
    const editor = credentialEditors().find((editor) => editor.field.key === check.key);
    if (editor) {
      if (check.status === "rejected" || check.status === "unverified") {
        const input = editor.showResult(check.index, check.message, check.status === "rejected");
        if (check.status === "rejected") first ||= input;
      }
      return;
    }
    const input = byId(`field-${check.key}`);
    if (!input) return;
    clearCredentialError(input);
    if (check.status !== "rejected") return;
    const error = document.createElement("div");
    error.id = `${input.id}-error`;
    error.className = "field-error";
    error.textContent = check.message;
    input.closest(".field").appendChild(error);
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", error.id);
    first ||= input;
  });
  return first;
}

function setApplying(applying) {
  state.applying = applying;
  VIEW_GROUPS.filter((view) => view.id !== "code").forEach((view) => {
    byId(`view-${view.id}`).inert = applying || !!state.restart;
  });
  if (applying) state.modelComboboxes.forEach((combobox) => combobox.close());
  byId("providerDialogBody").inert = applying || !!state.restart;
  byId("closeProviderDialog").disabled = applying;
  byId("cancelProviderDialog").disabled = applying;
  byId("saveProvider").textContent = applying ? "Saving…" : "Save";
  byId("saveProvider").classList.toggle("startup-busy", applying);
  byId("saveProvider").setAttribute("aria-busy", String(applying));
  byId("applyButton").textContent = state.restart
    ? applying ? "Reconnecting…" : "Reconnect"
    : applying ? "Applying…" : "Apply";
  updateDirtyState();
}

async function waitForRestart(restart, target) {
  const deadline = performance.now() + 30_000;
  const statusUrl = new URL("/admin/api/status", target);
  while (performance.now() < deadline) {
    try {
      const response = await fetch(statusUrl, {
        cache: "no-store",
        credentials: "omit",
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) {
        const status = await response.json();
        if (status.status === "running" && typeof status.instance_id === "string"
          && status.instance_id !== restart.instance_id) return;
      }
    } catch {
      // Closing listeners and unfinished startup are expected during a restart.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The server has not reconnected yet.");
}

function appendAdminLink(target) {
  const link = document.createElement("a");
  link.href = target.href;
  link.textContent = "Open Admin";
  byId("messageArea").append(document.createElement("br"), link);
}

async function reconnectAfterRestart() {
  clearTimeout(state.startupTimer);
  state.startupTimer = null;
  state.startupRequest?.controller.abort();
  state.startupRequest = null;
  state.startupAgain = false;
  const { restart, warnings, providersOnly, providerId, checks } = state.restart;
  const target = new URL(restart.admin_url || "/admin", window.location.href);
  setApplying(true);
  showMessage(["Applied. Reconnecting to the server…", ...warnings].join("\n"), warnings.length ? "warn" : "ok");
  try {
    await waitForRestart(restart, target);
    if (target.origin !== window.location.origin) {
      // Carry only the safe warning text across an address change, never edits.
      target.hash = new URLSearchParams({ "uc-applied": JSON.stringify(warnings), ...(providerId ? { "uc-provider": providerId, "uc-checks": JSON.stringify(checks) } : {}) }).toString();
      window.location.replace(target.href);
      return;
    }
    await load({ providersOnly });
    state.restart = null;
    void refreshStartup();
    showMessage(["Applied", ...warnings].join("\n"), warnings.length ? "warn" : "ok");
    if (providerId) await restoreSavedProvider(providerId, checks);
  } catch (error) {
    state.configRefreshRequired = true;
    showMessage([`Settings were saved. ${error.message} Use Reconnect to try again.`, ...warnings].join("\n"), "warn");
    appendAdminLink(target);
  } finally {
    setApplying(false);
  }
}

async function showRestartNotice() {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const notice = fragment.get("uc-applied");
  if (notice === null) return;
  fragment.delete("uc-applied");
  const providerId = fragment.get("uc-provider");
  const checks = fragment.get("uc-checks");
  fragment.delete("uc-provider");
  fragment.delete("uc-checks");
  url.hash = fragment.toString();
  window.history.replaceState(window.history.state, "", url);
  try {
    const warnings = JSON.parse(notice);
    if (Array.isArray(warnings) && warnings.every((warning) => typeof warning === "string")) {
      showMessage(["Applied", ...warnings].join("\n"), warnings.length ? "warn" : "ok");
      if (providerId && checks) {
        const parsed = JSON.parse(checks);
        if (Array.isArray(parsed) && parsed.every((check) => check && typeof check.key === "string" && Number.isInteger(check.index) && typeof check.message === "string" && check.status === "unverified")) await restoreSavedProvider(providerId, parsed);
      }
    }
  } catch {
    // A malformed navigation notice must not prevent normal Admin use.
  }
}

async function restoreSavedProvider(providerId, checks) {
  if (!connectedAccountDescriptor(providerId)) return;
  await openProviderDialog(providerId);
  showCredentialErrors(checks.map((check) => ({ ...check, message: `Key saved. ${check.message}` })));
  byId("providerMessage").textContent = "Saved. Some keys could not be verified.";
  byId("providerMessage").className = "message-area warn";
}

async function apply(providerId = null, customAction = null) {
  if (state.applying) return;
  if (state.restart) {
    await reconnectAfterRestart();
    return;
  }
  if (providerId && state.configRefreshRequired) return;
  const values = changedValues(providerId ? byId("providerFields") : byId("adminViews"));
  const custom = providerId && state.customProvider;
  const action = customAction || (custom?.provider_id ? "update" : "create");
  if (!Object.keys(values).length && !(custom && action === "delete")) return;
  if (providerId && action !== "delete") {
    let invalid = null;
    for (const editor of credentialEditors()) {
      const input = editor.validate();
      invalid ||= input;
      values[editor.field.key] = editor.payload();
    }
    if (invalid) {
      showMessage("Check the highlighted API key rows.", "error");
      invalid.focus();
      return;
    }
  }
  let mutation = null;
  if (custom) {
    const selectedFormat = values.api_format || custom.api_format;
    if (selectedFormat !== "openai_chat") values.reasoning_history_format = "disabled";
    else if ("api_format" in values) values.reasoning_history_format = byId("field-reasoning_history_format").value;
    if ("model_ids" in values) values.model_ids = values.model_ids.split(/\r?\n/).map((id) => id.trim()).filter(Boolean);
    mutation = { action, values: action === "delete" ? {} : values };
    if (custom.provider_id) mutation.provider_id = custom.provider_id;
  }
  const checkingKeys = credentialEditors().some((editor) => values[editor.field.key]?.entries.length);
  let rejectedField = null;
  let applied = false;
  setApplying(true);
  showMessage(checkingKeys ? "Checking API keys…" : "Applying…");
  try {
    const result = await api("/admin/api/config/apply", {
      method: "POST",
      body: JSON.stringify(mutation ? { custom_provider: mutation } : { values }),
    });
    const checks = result.credential_checks || [];
    if (!result.applied) {
      rejectedField = showCredentialErrors(checks, result.credential_row_errors || []);
      showMessage(rejectedField ? "Not applied. Check the highlighted API keys." : (result.errors || []).join("; "), "error");
      return;
    }
    applied = true;
    const warningChecks = checks.filter((check) => check.status === "unverified");
    const warnings = warningChecks.map((check) =>
      `${state.fields.get(check.key)?.label || "API keys"}, Key ${check.index + 1}: Key saved. ${check.message}`
    );
    const savedProviderId = warnings.length && providerId && mutation?.action !== "delete" ? result.custom_provider_id || providerId : null;
    if (providerId && !savedProviderId) byId("providerDialog").close();
    const restart = result.restart || {};
    if (restart.required && restart.automatic) {
      if (providerId) byId("providerDialog").close();
      state.restart = { restart, warnings, providersOnly: !!providerId, providerId: savedProviderId, checks: warningChecks };
      await reconnectAfterRestart();
      return;
    }
    const pending = restart.required ? restart.fields || [] : result.pending_fields || [];
    await load({ providersOnly: !!providerId });
    if (savedProviderId) await restoreSavedProvider(savedProviderId, warningChecks);
    const message = pending.length
      ? `Applied. Restart uc-server to use: ${pending.join(", ")}`
      : "Applied";
    showMessage([message, ...warnings].join("\n"), warnings.length ? "warn" : "ok");
    if (savedProviderId) {
      byId("providerMessage").textContent = `Saved${pending.length ? ". Restart required" : ""}. Some keys could not be verified.`;
      byId("providerMessage").className = "message-area warn";
    }
  } catch (error) {
    if (providerId && (applied || error.status === 409 || !error.status || error.status >= 500)) state.configRefreshRequired = true;
    showMessage(applied ? `Applied, but could not reload settings: ${error.message}` : `Could not apply settings: ${error.message}`, "error");
    if (providerId && state.configRefreshRequired) byId("providerMessage").append(" Close and reopen this modal to load saved settings before saving again.");
  } finally {
    setApplying(false);
    if (rejectedField) {
      if (!providerId) navigateToView("providers");
      rejectedField.closest(".settings-section")?.classList.add("show-advanced");
      rejectedField.scrollIntoView({ block: "center", behavior: "instant" });
      rejectedField.focus();
    } else if (providerId && applied && !byId("providerDialog").open) {
      const focus = mutation && mutation.action !== "update"
        ? byId("addCustomProvider")
        : document.querySelector(`[data-provider="${providerId}"] [data-provider-settings]`);
      focus?.focus({ preventScroll: true });
    }
  }
}

async function refreshLocalStatus(config) {
  const request = {
    providerIds: new Set(config.provider_status.filter((provider) =>
      provider.kind === "local" && provider.status === "configured",
    ).map((provider) => provider.provider_id)),
  };
  state.localStatusRequest = request;
  try {
    await Promise.all([...request.providerIds].map(async (providerId) => {
      try {
        const provider = await api(`/admin/api/providers/${providerId}/local-status`);
        if (state.localStatusRequest !== request || !request.providerIds.has(providerId)) return;
        if (provider.status === "missing_url") return;
        const diagnostics = [];
        if (provider.probe_path) diagnostics.push(`GET ${provider.probe_path}`);
        if (typeof provider.latency_ms === "number" && Number.isFinite(provider.latency_ms)) {
          diagnostics.push(`${provider.latency_ms} ms`);
        }
        const suffix = diagnostics.length ? ` (${diagnostics.join(", ")})` : "";
        if (provider.status === "reachable") {
          updateProviderCheckResult(providerId, "ok", `Reachable: ${provider.base_url}${suffix}`, "availability");
          return;
        }
        const detail = provider.message
          ? provider.message
          : provider.status_code
            ? `${provider.base_url} returned HTTP ${provider.status_code}`
            : "The local provider did not respond.";
        updateProviderCheckResult(providerId, "error", `Unavailable: ${detail}${suffix}`, "availability");
      } catch {
        if (state.localStatusRequest !== request || !request.providerIds.has(providerId)) return;
        updateProviderCheckResult(providerId, "error", "Availability check failed. Use Test to retry.", "availability");
      }
    }));
  } finally {
    if (state.localStatusRequest === request) state.localStatusRequest = null;
  }
}

async function testProvider(providerId, button) {
  const config = state.config;
  state.localStatusRequest?.providerIds.delete(providerId);
  const original = button.textContent;
  button.dataset.operationBusy = "true";
  button.disabled = true;
  button.textContent = "Checking...";
  updateProviderCheckResult(providerId, "checking", "Checking...");
  try {
    const result = await api(`/admin/api/providers/${providerId}/test`, {
      method: "POST",
      body: "{}",
    });
    if (config !== state.config) return;
    if (result.ok) {
      updateProviderCheckResult(
        providerId,
        "ok",
        modelCountMessage(result.models.length),
      );
      void hydrateModelOptions();
    } else {
      updateProviderCheckResult(
        providerId,
        "error",
        `Unavailable: ${result.message || "Provider check failed."}`,
      );
    }
  } catch {
    if (config !== state.config) return;
    updateProviderCheckResult(
      providerId,
      "error",
      "Provider check could not be completed.",
    );
  } finally {
    delete button.dataset.operationBusy;
    button.disabled = false;
    button.textContent = original;
    if (config === state.config) renderProviderDialogActions(connectedAccountDescriptor(providerId));
    void refreshStartup();
    renderStartup();
  }
}

async function hydrateModelOptions() {
  try {
    await loadModelOptions();
  } catch {
    // Model fields remain editable when optional catalog hydration is unavailable.
  }
}

async function loadModelOptions(refresh = false) {
  const request = ++state.modelOptionsRequest;
  const config = state.config;
  const result = await api("/admin/api/models" + (refresh ? "/refresh" : ""), {
    method: refresh ? "POST" : "GET",
  });
  if (request === state.modelOptionsRequest && config === state.config) { state.modelLabels = new Map(Object.entries(result.model_labels || {})); setModelOptions(result.models); }
  if (refresh && window.CodeSessions) void window.CodeSessions.refresh();
  return result;
}

async function refreshModelOptions(button) {
  const original = button.textContent;
  button.dataset.operationBusy = "true";
  button.disabled = true;
  button.textContent = "Refreshing";
  try {
    const result = await loadModelOptions(true);
    const failedProviders = result.failed_providers || [];
    if (failedProviders.length) {
      const labels = failedProviders.map(providerDisplayName).join(", ");
      showMessage(
        `${state.modelOptions.length} models available; could not refresh ${labels}`,
        "warn",
      );
    } else {
      showMessage(`${state.modelOptions.length} models available`, "ok");
    }
  } catch (error) {
    showMessage(`Could not refresh models: ${error.message}`, "error");
  } finally {
    delete button.dataset.operationBusy;
    button.disabled = false;
    button.textContent = original;
    void refreshStartup();
    renderStartup();
  }
}

function providerDisplayName(providerId) {
  const provider = state.config?.provider_status?.find(
    (candidate) => candidate.provider_id === providerId,
  );
  return provider?.display_name || providerId;
}

function setModelOptions(models) {
  state.modelOptions = Array.from(
    new Set(models.filter((model) => typeof model === "string" && model.trim())),
  );
  state.modelComboboxes.forEach((combobox) => {
    if (combobox.isOpen) combobox.render(combobox.query);
  });
}

function showToast(message, kind = "ok") {
  const container = byId("ucToastContainer");
  if (!container || !message) return;
  const toast = document.createElement("div");
  toast.className = `uc-toast ${kind}`;
  const icon = document.createElement("span");
  icon.className = "uc-toast-icon";
  icon.innerHTML =
    kind === "error"
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6" stroke-linecap="round"/></svg>'
      : kind === "warn"
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 9v4M12 17h.01" stroke-linecap="round"/><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 6L9 17l-5-5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const text = document.createElement("span");
  text.className = "uc-toast-text";
  text.textContent = message.split("\n")[0];
  toast.append(icon, text);
  container.appendChild(toast);
  while (container.childElementCount > 3) {
    container.firstElementChild?.remove();
  }
  window.setTimeout(() => {
    toast.classList.add("leaving");
    window.setTimeout(() => toast.remove(), 220);
  }, kind === "error" ? 4200 : 2800);
}

function showMessage(message, kind = "") {
  const area = byId("messageArea");
  area.textContent = message;
  area.className = `message-area ${kind}`.trim();
  if (byId("providerDialog").open) {
    byId("providerMessage").textContent = message;
    byId("providerMessage").className = area.className;
  }
  if (message && ["ok", "warn", "error"].includes(kind) && !byId("providerDialog").open) {
    showToast(message, kind);
  }
}

byId("providerDialogModeTabs")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-provider-tab]");
  if (btn) applyProviderModalTab(btn.dataset.providerTab);
});
byId("applyButton").addEventListener("click", () => apply());
byId("saveProvider").addEventListener("click", () => apply(state.providerId));
byId("closeProviderDialog").addEventListener("click", () => byId("providerDialog").close());
byId("cancelProviderDialog").addEventListener("click", () => byId("providerDialog").close());
byId("providerDialog").addEventListener("cancel", (event) => {
  if (state.applying) event.preventDefault();
});
byId("providerDialog").addEventListener("click", (event) => {
  if (event.target !== event.currentTarget || state.applying) return;
  const rect = event.currentTarget.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) event.currentTarget.close();
});
byId("providerDialog").addEventListener("close", () => {
  if (byId("providerDialog").open) return;
  const providerId = state.providerId;
  const wasCustom = !!state.customProvider;
  state.customProvider = null;
  state.providerId = null;
  byId("providerFields").replaceChildren();
  updateDirtyState();
  document.querySelector(`[data-provider="${providerId}"] [data-provider-settings]`)?.focus({ preventScroll: true });
});
document.addEventListener("pointerdown", (event) => {
  state.modelComboboxes.forEach((combobox) => {
    if (combobox.isOpen && !combobox.element.contains(event.target)) combobox.close();
  });
});

window.addEventListener("popstate", () => {
  const viewId = viewFromLocation();
  setActiveView(viewId, { scroll: false });
});

try {
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith("uc.chat.draft.")) sessionStorage.removeItem(key);
  }
} catch {
  console.warn("Chat draft cleanup deferred until the next page load: storage unavailable");
}

const claudeIntegrationDialog = byId("claudeIntegrationDialog");
const claudeIntegration = { connected: null, busy: false, paths: null, update: null };
const claudeIntegrationPath = "/admin/api/integrations/claude-vscode";
const claudeOnboardingDialog = byId("claudeOnboardingDialog");
const claudeOnboarding = { completed: null, busy: false, paths: null, refreshAfterSave: false };
const claudeOnboardingPath = "/admin/api/integrations/claude-onboarding";

function renderClaudeOnboarding() {
  const { completed, busy, paths, checkRequest } = claudeOnboarding;
  const button = byId("openClaudeOnboarding");
  button.textContent = busy ? checkRequest ? "Loading…" : "Saving…" : completed === null ? "Retry" : completed ? "Completed" : "Complete onboarding";
  button.disabled = busy || completed === true;
  button.setAttribute("aria-busy", String(busy));
  const action = byId("confirmClaudeOnboarding");
  action.textContent = busy ? "Saving…" : "Complete onboarding";
  action.disabled = busy || completed !== false;
  const files = byId("claudeOnboardingFiles");
  files.replaceChildren();
  if (paths) {
    const item = document.createElement("li");
    const code = document.createElement("code");
    code.textContent = paths.claude_state;
    item.appendChild(code);
    files.appendChild(item);
  }
}

async function refreshClaudeOnboarding({ replaceCheck = false } = {}) {
  if (claudeOnboarding.busy && !claudeOnboarding.checkRequest) {
    claudeOnboarding.refreshAfterSave = true;
    return;
  }
  if (replaceCheck && claudeOnboarding.checkRequest) {
    claudeOnboarding.checkRequest = null;
    claudeOnboarding.busy = false;
  }
  const request = beginIntegrationCheck(claudeOnboarding);
  if (!request) return;
  renderClaudeOnboarding();
  try {
    const result = await api(claudeOnboardingPath);
    if (!currentIntegrationCheck(claudeOnboarding, request)) return;
    claudeOnboarding.completed = result.completed;
    claudeOnboarding.paths = result.paths;
    integrationMessage("claudeOnboardingMessage", "");
  } catch (error) {
    if (!currentIntegrationCheck(claudeOnboarding, request)) return;
    claudeOnboarding.completed = null;
    integrationMessage("claudeOnboardingMessage", error.message, true);
  } finally {
    finishIntegrationCheck(claudeOnboarding, request, renderClaudeOnboarding);
  }
}

byId("openClaudeOnboarding").addEventListener("click", () => {
  if (claudeOnboarding.completed === null) {
    void refreshClaudeOnboarding();
    return;
  }
  integrationMessage("claudeOnboardingDialogMessage", "");
  claudeOnboardingDialog.showModal();
});
byId("confirmClaudeOnboarding").addEventListener("click", async () => {
  if (byId("confirmClaudeOnboarding").disabled) return;
  claudeOnboarding.busy = true;
  renderClaudeOnboarding();
  integrationMessage("claudeOnboardingDialogMessage", "");
  integrationMessage("claudeOnboardingMessage", "");
  try {
    const result = await api(`${claudeOnboardingPath}/complete`, { method: "POST" });
    claudeOnboarding.completed = result.completed;
    claudeOnboardingDialog.close();
    integrationMessage("claudeOnboardingMessage", "Claude onboarding completed.");
  } catch (error) {
    integrationMessage("claudeOnboardingDialogMessage", error.message, true);
    integrationMessage("claudeOnboardingMessage", error.message, true);
  } finally {
    claudeOnboarding.busy = false;
    renderClaudeOnboarding();
    if (claudeOnboarding.refreshAfterSave) {
      claudeOnboarding.refreshAfterSave = false;
      void refreshClaudeOnboarding();
    }
  }
});
byId("closeClaudeOnboarding").addEventListener("click", () => claudeOnboardingDialog.close());
claudeOnboardingDialog.addEventListener("click", (event) => {
  if (event.target !== claudeOnboardingDialog) return;
  const bounds = claudeOnboardingDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    claudeOnboardingDialog.close();
  }
});

function integrationMessage(id, message, error = false) {
  const element = byId(id);
  element.textContent = message;
  element.hidden = !message;
  element.classList.toggle("error", error);
}

function integrationUpdating(integration, id) {
  return integration.update?.state === "starting" ||
    state.startup?.startup?.integrations?.[id]?.state === "starting";
}

function beginIntegrationCheck(integration) {
  if (integration.busy && (!integration.checkRequest || integration.checkRequest.config === state.config)) return null;
  const request = { config: state.config };
  integration.checkRequest = request;
  integration.busy = true;
  return request;
}

function currentIntegrationCheck(integration, request) {
  return integration.checkRequest === request && request.config === state.config;
}

function finishIntegrationCheck(integration, request, render) {
  if (integration.checkRequest !== request) return;
  integration.checkRequest = null;
  integration.busy = false;
  render();
  if (request.config === state.config && integration.update?.state === "starting") void refreshStartup();
}

function refreshIntegrationUpdates(previous, current) {
  if (state.activeView !== "integrations") return;
  for (const [id, integration, refresh, messageId, message] of [
    ["vscode-chat", vscodeChatIntegration, refreshVSCodeChatIntegration, "vscodeChatIntegrationMessage", "Models updated in VS Code."],
    ["claude-vscode", claudeIntegration, refreshClaudeIntegration, "claudeIntegrationMessage", "Settings updated. Reload VS Code."],
    ["jetbrains-acp", jetBrainsIntegration, refreshJetBrainsIntegration, "jetBrainsIntegrationMessage", "Settings updated. Reopen JetBrains and start a new chat."],
    ["codex", codexIntegration, refreshCodexIntegration, "codexIntegrationMessage", "Settings updated. Restart Codex."],
    ["claude-desktop", claudeDesktopIntegration, refreshClaudeDesktopIntegration, "claudeDesktopIntegrationMessage", "Settings updated. Reopen Claude Desktop."],
    ["dsh-desktop", dshDesktopIntegration, refreshDshDesktopIntegration, "dshDesktopIntegrationMessage", "DSH Desktop configuration updated."],
  ]) {
    const phase = current?.[id]?.state;
    // Successful actions clear update metadata, not the last observed state.
    const observedPhase = integration.update?.state ?? previous?.[id]?.state;
    // Polling can miss a short update. Reconcile state independently of notices.
    if (phase && phase !== "starting" && (
      previous?.[id]?.state === "starting" || observedPhase !== phase
    )) {
      if (integration.busy) state.startupAgain = true;
      else void refresh(false, { background: true });
    }
    if (previous?.[id]?.state === "starting" && phase === "ready" && current[id].changed === true) {
      integrationMessage(messageId, message);
    }
  }
}

function renderClaudeIntegration() {
  const { connected, paths } = claudeIntegration;
  const busy = claudeIntegration.busy || integrationUpdating(claudeIntegration, "claude-vscode");
  const action = connected ? "Disconnect" : "Connect";
  byId("openClaudeIntegration").textContent = busy ? "Loading…" : connected === null ? "Retry" : action;
  byId("openClaudeIntegration").disabled = busy;
  byId("openClaudeIntegration").setAttribute("aria-busy", String(busy));
  byId("confirmClaudeIntegration").textContent = busy ? "Saving…" : action;
  byId("confirmClaudeIntegration").disabled = busy || connected === null;
  byId("openClaudeIntegration").className = connected && !busy ? "danger-button" : "primary-button";
  byId("confirmClaudeIntegration").className = connected ? "danger-button" : "primary-button";
  byId("claudeIntegrationDescription").textContent = connected
    ? "Remove Uni-Claude's VS Code settings."
    : "Will set Uni-Claude's URL and token, enable model discovery, skip VS Code login, and complete Claude onboarding.";
  const files = byId("claudeIntegrationFiles");
  files.replaceChildren();
  if (paths) {
    const targets = connected ? [paths.vscode_settings] : [paths.vscode_settings, paths.claude_state];
    targets.forEach((path) => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = path;
      item.appendChild(code);
      files.appendChild(item);
    });
  }
}

async function refreshClaudeIntegration(retry = false, { background = false } = {}) {
  if (!background) integrationMessage("claudeIntegrationMessage", "");
  const request = beginIntegrationCheck(claudeIntegration);
  if (!request) return;
  renderClaudeIntegration();
  try {
    if (retry) await api(`${claudeIntegrationPath}/refresh`, { method: "POST" });
    const result = await api(claudeIntegrationPath);
    if (!currentIntegrationCheck(claudeIntegration, request)) return;
    claudeIntegration.connected = result.connected;
    claudeIntegration.paths = result.paths;
    claudeIntegration.update = result.update;
    if (result.update?.state === "failed") integrationMessage("claudeIntegrationMessage", result.update.message, true);
    else if (byId("claudeIntegrationMessage").classList.contains("error")) integrationMessage("claudeIntegrationMessage", "");
  } catch (error) {
    if (!currentIntegrationCheck(claudeIntegration, request)) return;
    claudeIntegration.connected = null;
    claudeIntegration.update = null;
    integrationMessage("claudeIntegrationMessage", error.message, true);
  } finally {
    finishIntegrationCheck(claudeIntegration, request, renderClaudeIntegration);
  }
}

byId("openClaudeIntegration").addEventListener("click", () => {
  if (claudeIntegration.connected === null) {
    refreshClaudeIntegration(claudeIntegration.update?.state === "failed");
    return;
  }
  integrationMessage("claudeIntegrationDialogMessage", "");
  claudeIntegrationDialog.showModal();
});
byId("confirmClaudeIntegration").addEventListener("click", async () => {
  if (byId("confirmClaudeIntegration").disabled) return;
  const disconnect = claudeIntegration.connected;
  claudeIntegration.busy = true;
  renderClaudeIntegration();
  integrationMessage("claudeIntegrationDialogMessage", "");
  integrationMessage("claudeIntegrationMessage", "");
  try {
    const result = await api(`${claudeIntegrationPath}/${disconnect ? "disconnect" : "connect"}`, { method: "POST" });
    claudeIntegration.connected = result.connected;
    claudeIntegration.update = null;
    claudeIntegrationDialog.close();
    integrationMessage("claudeIntegrationMessage", disconnect
      ? "Settings removed. Reload VS Code to disconnect."
      : "Settings saved. Reload VS Code to connect.");
  } catch (error) {
    integrationMessage("claudeIntegrationDialogMessage", error.message, true);
    integrationMessage("claudeIntegrationMessage", error.message, true);
  } finally {
    claudeIntegration.busy = false;
    renderClaudeIntegration();
    if (!disconnect) void refreshClaudeOnboarding({ replaceCheck: true });
  }
});
byId("closeClaudeIntegration").addEventListener("click", () => claudeIntegrationDialog.close());
claudeIntegrationDialog.addEventListener("click", (event) => {
  if (event.target !== claudeIntegrationDialog) return;
  const bounds = claudeIntegrationDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    claudeIntegrationDialog.close();
  }
});

const vscodeChatIntegrationDialog = byId("vscodeChatIntegrationDialog");
const vscodeChatIntegration = { connected: null, busy: false, paths: null, update: null };
const vscodeChatIntegrationPath = "/admin/api/integrations/vscode-chat";

function renderVSCodeChatIntegration() {
  const { connected, paths } = vscodeChatIntegration;
  const busy = vscodeChatIntegration.busy || integrationUpdating(vscodeChatIntegration, "vscode-chat");
  byId("retryVSCodeChatIntegration").hidden = connected === null || vscodeChatIntegration.update?.state !== "failed";
  byId("retryVSCodeChatIntegration").disabled = busy;
  const action = connected ? "Disconnect" : "Connect";
  byId("openVSCodeChatIntegration").textContent = busy ? "Loading…" : connected === null ? "Retry" : action;
  byId("openVSCodeChatIntegration").disabled = busy;
  byId("openVSCodeChatIntegration").setAttribute("aria-busy", String(busy));
  byId("confirmVSCodeChatIntegration").textContent = busy ? "Saving…" : action;
  byId("confirmVSCodeChatIntegration").disabled = busy || connected === null;
  byId("openVSCodeChatIntegration").className = connected && !busy ? "danger-button" : "primary-button";
  byId("confirmVSCodeChatIntegration").className = connected ? "danger-button" : "primary-button";
  byId("vscodeChatIntegrationDescription").textContent = connected
    ? "Remove Uni-Claude's model group from VS Code Chat."
    : "Add Uni-Claude models to VS Code Chat. Your selected models stay unchanged.";
  const files = byId("vscodeChatIntegrationFiles");
  files.replaceChildren();
  if (paths) {
    const targets = [paths.vscode_models];
    targets.forEach((path) => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = path;
      item.appendChild(code);
      files.appendChild(item);
    });
  }
}

async function refreshVSCodeChatIntegration(retry = false, { background = false } = {}) {
  if (!background) integrationMessage("vscodeChatIntegrationMessage", "");
  const request = beginIntegrationCheck(vscodeChatIntegration);
  if (!request) return;
  renderVSCodeChatIntegration();
  try {
    if (retry) await api(`${vscodeChatIntegrationPath}/refresh`, { method: "POST" });
    const result = await api(vscodeChatIntegrationPath);
    if (!currentIntegrationCheck(vscodeChatIntegration, request)) return;
    vscodeChatIntegration.connected = result.connected;
    vscodeChatIntegration.paths = result.paths;
    vscodeChatIntegration.update = result.update;
    if (result.update?.state === "failed") integrationMessage("vscodeChatIntegrationMessage", result.update.message, true);
    else if (byId("vscodeChatIntegrationMessage").classList.contains("error")) integrationMessage("vscodeChatIntegrationMessage", "");
  } catch (error) {
    if (!currentIntegrationCheck(vscodeChatIntegration, request)) return;
    vscodeChatIntegration.connected = null;
    vscodeChatIntegration.update = null;
    integrationMessage("vscodeChatIntegrationMessage", error.message, true);
  } finally {
    finishIntegrationCheck(vscodeChatIntegration, request, renderVSCodeChatIntegration);
  }
}

byId("openVSCodeChatIntegration").addEventListener("click", () => {
  if (vscodeChatIntegration.connected === null) {
    refreshVSCodeChatIntegration(true);
    return;
  }
  integrationMessage("vscodeChatIntegrationDialogMessage", "");
  vscodeChatIntegrationDialog.showModal();
});
byId("retryVSCodeChatIntegration").addEventListener("click", () => refreshVSCodeChatIntegration(true));
byId("confirmVSCodeChatIntegration").addEventListener("click", async () => {
  if (byId("confirmVSCodeChatIntegration").disabled) return;
  const disconnect = vscodeChatIntegration.connected;
  vscodeChatIntegration.busy = true;
  renderVSCodeChatIntegration();
  integrationMessage("vscodeChatIntegrationDialogMessage", "");
  integrationMessage("vscodeChatIntegrationMessage", "");
  try {
    const result = await api(`${vscodeChatIntegrationPath}/${disconnect ? "disconnect" : "connect"}`, { method: "POST" });
    vscodeChatIntegration.connected = result.connected;
    vscodeChatIntegration.update = null;
    vscodeChatIntegrationDialog.close();
    integrationMessage("vscodeChatIntegrationMessage", disconnect
      ? "Settings removed. Reload VS Code to disconnect."
      : "Models saved. Select an Uni-Claude model in VS Code Chat. Reload VS Code if needed.");
  } catch (error) {
    integrationMessage("vscodeChatIntegrationDialogMessage", error.message, true);
    integrationMessage("vscodeChatIntegrationMessage", error.message, true);
  } finally {
    vscodeChatIntegration.busy = false;
    renderVSCodeChatIntegration();
  }
});
byId("closeVSCodeChatIntegration").addEventListener("click", () => vscodeChatIntegrationDialog.close());
vscodeChatIntegrationDialog.addEventListener("click", (event) => {
  if (event.target !== vscodeChatIntegrationDialog) return;
  const bounds = vscodeChatIntegrationDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    vscodeChatIntegrationDialog.close();
  }
});

const codexIntegrationDialog = byId("codexIntegrationDialog");
const codexIntegration = { connected: null, busy: false, paths: null, update: null };
const codexIntegrationPath = "/admin/api/integrations/codex";

function renderCodexIntegration() {
  const { connected, paths } = codexIntegration;
  const initializing = connected === false && state.startup?.startup?.catalog_file === "starting";
  const unavailable = connected === false && state.startup?.startup?.catalog_file === "failed";
  const busy = codexIntegration.busy || initializing || integrationUpdating(codexIntegration, "codex");
  const catalogError = "Could not prepare the Codex model catalog. Refresh models to retry.";
  if (unavailable) integrationMessage("codexIntegrationMessage", catalogError, true);
  else if (byId("codexIntegrationMessage").textContent === catalogError) integrationMessage("codexIntegrationMessage", "");
  const action = connected ? "Disconnect" : "Connect";
  byId("openCodexIntegration").textContent = busy ? "Loading…" : connected === null ? "Retry" : action;
  byId("openCodexIntegration").disabled = busy;
  byId("openCodexIntegration").setAttribute("aria-busy", String(busy));
  byId("confirmCodexIntegration").textContent = busy ? "Saving…" : action;
  byId("confirmCodexIntegration").disabled = busy || connected === null || unavailable;
  byId("openCodexIntegration").className = connected && !busy ? "danger-button" : "primary-button";
  byId("confirmCodexIntegration").className = connected ? "danger-button" : "primary-button";
  byId("codexIntegrationDescription").textContent = connected
    ? "Remove Uni-Claude's Codex configuration. Other settings stay unchanged."
    : "Configure Codex to use Uni-Claude. Your selected model stays unchanged.";
  const files = byId("codexIntegrationFiles");
  files.replaceChildren();
  if (paths) {
    const targets = [paths.codex_config];
    targets.forEach((path) => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = path;
      item.appendChild(code);
      files.appendChild(item);
    });
  }
}

async function refreshCodexIntegration(retry = false, { background = false } = {}) {
  if (!background) integrationMessage("codexIntegrationMessage", "");
  const request = beginIntegrationCheck(codexIntegration);
  if (!request) return;
  renderCodexIntegration();
  try {
    if (retry) await api(`${codexIntegrationPath}/refresh`, { method: "POST" });
    const result = await api(codexIntegrationPath);
    if (!currentIntegrationCheck(codexIntegration, request)) return;
    codexIntegration.connected = result.connected;
    codexIntegration.paths = result.paths;
    codexIntegration.update = result.update;
    if (result.update?.state === "failed") integrationMessage("codexIntegrationMessage", result.update.message, true);
    else if (byId("codexIntegrationMessage").classList.contains("error")) integrationMessage("codexIntegrationMessage", "");
  } catch (error) {
    if (!currentIntegrationCheck(codexIntegration, request)) return;
    codexIntegration.connected = null;
    codexIntegration.update = null;
    integrationMessage("codexIntegrationMessage", error.message, true);
  } finally {
    finishIntegrationCheck(codexIntegration, request, renderCodexIntegration);
  }
}

byId("openCodexIntegration").addEventListener("click", () => {
  if (codexIntegration.connected === null) {
    refreshCodexIntegration(codexIntegration.update?.state === "failed");
    return;
  }
  integrationMessage("codexIntegrationDialogMessage", "");
  codexIntegrationDialog.showModal();
});
byId("confirmCodexIntegration").addEventListener("click", async () => {
  if (byId("confirmCodexIntegration").disabled) return;
  const disconnect = codexIntegration.connected;
  codexIntegration.busy = true;
  renderCodexIntegration();
  integrationMessage("codexIntegrationDialogMessage", "");
  integrationMessage("codexIntegrationMessage", "");
  try {
    const result = await api(`${codexIntegrationPath}/${disconnect ? "disconnect" : "connect"}`, { method: "POST" });
    codexIntegration.connected = result.connected;
    codexIntegration.paths = result.paths;
    codexIntegration.update = null;
    codexIntegrationDialog.close();
    integrationMessage("codexIntegrationMessage", disconnect
      ? "Settings removed. Restart Codex to disconnect."
      : "Settings saved. Restart Codex and select an Uni-Claude model.");
  } catch (error) {
    integrationMessage("codexIntegrationDialogMessage", error.message, true);
    integrationMessage("codexIntegrationMessage", error.message, true);
  } finally {
    codexIntegration.busy = false;
    renderCodexIntegration();
  }
});
byId("closeCodexIntegration").addEventListener("click", () => codexIntegrationDialog.close());
codexIntegrationDialog.addEventListener("click", (event) => {
  if (event.target !== codexIntegrationDialog) return;
  const bounds = codexIntegrationDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    codexIntegrationDialog.close();
  }
});

const jetBrainsIntegrationDialog = byId("jetBrainsIntegrationDialog");
const jetBrainsIntegration = { connected: null, busy: false, paths: null, update: null };
const jetBrainsIntegrationPath = "/admin/api/integrations/jetbrains-acp";

function renderJetBrainsIntegration() {
  const { connected, paths } = jetBrainsIntegration;
  const busy = jetBrainsIntegration.busy || integrationUpdating(jetBrainsIntegration, "jetbrains-acp");
  const action = connected ? "Disconnect" : "Connect";
  byId("openJetBrainsIntegration").textContent = busy ? "Loading…" : connected === null ? "Retry" : action;
  byId("openJetBrainsIntegration").disabled = busy;
  byId("openJetBrainsIntegration").setAttribute("aria-busy", String(busy));
  byId("confirmJetBrainsIntegration").textContent = busy ? "Saving…" : action;
  byId("confirmJetBrainsIntegration").disabled = busy || connected === null;
  byId("openJetBrainsIntegration").className = connected && !busy ? "danger-button" : "primary-button";
  byId("confirmJetBrainsIntegration").className = connected ? "danger-button" : "primary-button";
  byId("jetBrainsIntegrationDescription").textContent = connected
    ? "Remove the Claude Code (Uni-Claude) agent, including its custom settings. Finish any configuration edits first."
    : "Add Claude Code (Uni-Claude) using JetBrains' installed Claude Agent. Start that agent once before connecting, and finish any configuration edits.";
  const files = byId("jetBrainsIntegrationFiles");
  files.replaceChildren();
  if (paths) {
    const targets = [paths.acp_config];
    targets.forEach((path) => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = path;
      item.appendChild(code);
      files.appendChild(item);
    });
  }
}

async function refreshJetBrainsIntegration(retry = false, { background = false } = {}) {
  if (!background) integrationMessage("jetBrainsIntegrationMessage", "");
  const request = beginIntegrationCheck(jetBrainsIntegration);
  if (!request) return;
  renderJetBrainsIntegration();
  try {
    if (retry) await api(`${jetBrainsIntegrationPath}/refresh`, { method: "POST" });
    const result = await api(jetBrainsIntegrationPath);
    if (!currentIntegrationCheck(jetBrainsIntegration, request)) return;
    jetBrainsIntegration.connected = result.connected;
    jetBrainsIntegration.paths = result.paths;
    jetBrainsIntegration.update = result.update;
    if (result.update?.state === "failed") integrationMessage("jetBrainsIntegrationMessage", result.update.message, true);
    else if (byId("jetBrainsIntegrationMessage").classList.contains("error")) integrationMessage("jetBrainsIntegrationMessage", "");
  } catch (error) {
    if (!currentIntegrationCheck(jetBrainsIntegration, request)) return;
    jetBrainsIntegration.connected = null;
    jetBrainsIntegration.update = null;
    integrationMessage("jetBrainsIntegrationMessage", error.message, true);
  } finally {
    finishIntegrationCheck(jetBrainsIntegration, request, renderJetBrainsIntegration);
  }
}

byId("openJetBrainsIntegration").addEventListener("click", () => {
  if (jetBrainsIntegration.connected === null) {
    refreshJetBrainsIntegration(jetBrainsIntegration.update?.state === "failed");
    return;
  }
  integrationMessage("jetBrainsIntegrationDialogMessage", "");
  jetBrainsIntegrationDialog.showModal();
});
byId("confirmJetBrainsIntegration").addEventListener("click", async () => {
  if (byId("confirmJetBrainsIntegration").disabled) return;
  const disconnect = jetBrainsIntegration.connected;
  jetBrainsIntegration.busy = true;
  renderJetBrainsIntegration();
  integrationMessage("jetBrainsIntegrationDialogMessage", "");
  integrationMessage("jetBrainsIntegrationMessage", "");
  try {
    const result = await api(`${jetBrainsIntegrationPath}/${disconnect ? "disconnect" : "connect"}`, { method: "POST" });
    jetBrainsIntegration.connected = result.connected;
    jetBrainsIntegration.update = null;
    jetBrainsIntegrationDialog.close();
    integrationMessage("jetBrainsIntegrationMessage", disconnect
      ? "Agent removed. Reopen JetBrains to disconnect."
      : "Settings saved. Reopen JetBrains, select Claude Code (Uni-Claude), and start a new chat.");
  } catch (error) {
    integrationMessage("jetBrainsIntegrationDialogMessage", error.message, true);
    integrationMessage("jetBrainsIntegrationMessage", error.message, true);
  } finally {
    jetBrainsIntegration.busy = false;
    renderJetBrainsIntegration();
  }
});
byId("closeJetBrainsIntegration").addEventListener("click", () => jetBrainsIntegrationDialog.close());
jetBrainsIntegrationDialog.addEventListener("click", (event) => {
  if (event.target !== jetBrainsIntegrationDialog) return;
  const bounds = jetBrainsIntegrationDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    jetBrainsIntegrationDialog.close();
  }
});

const claudeDesktopIntegrationDialog = byId("claudeDesktopIntegrationDialog");
const claudeDesktopIntegration = { connected: null, disconnectPending: false, busy: false, paths: null, update: null };
const claudeDesktopIntegrationPath = "/admin/api/integrations/claude-desktop";

function renderClaudeDesktopIntegration() {
  const { connected, paths, disconnectPending } = claudeDesktopIntegration;
  const busy = claudeDesktopIntegration.busy || integrationUpdating(claudeDesktopIntegration, "claude-desktop");
  const disconnect = disconnectPending || connected;
  const action = disconnectPending ? "Retry disconnect" : connected ? "Disconnect" : "Connect";
  byId("openClaudeDesktopIntegration").textContent = busy ? "Loading…" : connected === null && !disconnectPending ? "Retry" : action;
  byId("openClaudeDesktopIntegration").disabled = busy;
  byId("openClaudeDesktopIntegration").setAttribute("aria-busy", String(busy));
  byId("confirmClaudeDesktopIntegration").textContent = busy ? "Saving…" : action;
  byId("confirmClaudeDesktopIntegration").disabled = busy || (connected === null && !disconnectPending);
  byId("openClaudeDesktopIntegration").className = disconnect && !busy ? "danger-button" : "primary-button";
  byId("confirmClaudeDesktopIntegration").className = disconnect ? "danger-button" : "primary-button";
  byId("claudeDesktopIntegrationDescription").textContent = disconnectPending
    ? "Finish removing Uni-Claude's configuration. Fully quit Claude Desktop before retrying, then reopen it."
    : connected
    ? "Remove Uni-Claude's configuration and return to normal Claude sign-in. Fully quit Claude Desktop first, then reopen it."
    : "Set Uni-Claude as Claude Desktop's gateway. Fully quit Claude Desktop before connecting, then reopen it.";
  const files = byId("claudeDesktopIntegrationFiles");
  files.replaceChildren();
  if (paths) {
    const targets = Object.values(paths);
    targets.forEach((path) => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = path;
      item.appendChild(code);
      files.appendChild(item);
    });
  }
}

async function refreshClaudeDesktopIntegration(retry = false, { background = false } = {}) {
  if (!background) integrationMessage("claudeDesktopIntegrationMessage", "");
  const request = beginIntegrationCheck(claudeDesktopIntegration);
  if (!request) return;
  renderClaudeDesktopIntegration();
  try {
    if (retry) await api(`${claudeDesktopIntegrationPath}/refresh`, { method: "POST" });
    const result = await api(claudeDesktopIntegrationPath);
    if (!currentIntegrationCheck(claudeDesktopIntegration, request)) return;
    claudeDesktopIntegration.connected = result.connected;
    claudeDesktopIntegration.disconnectPending = result.disconnect_pending;
    claudeDesktopIntegration.paths = result.paths;
    claudeDesktopIntegration.update = result.update;
    if (result.update?.state === "failed") integrationMessage("claudeDesktopIntegrationMessage", result.update.message, true);
    else if (byId("claudeDesktopIntegrationMessage").classList.contains("error")) integrationMessage("claudeDesktopIntegrationMessage", "");
  } catch (error) {
    if (!currentIntegrationCheck(claudeDesktopIntegration, request)) return;
    claudeDesktopIntegration.connected = null;
    claudeDesktopIntegration.disconnectPending = false;
    claudeDesktopIntegration.update = null;
    integrationMessage("claudeDesktopIntegrationMessage", error.message, true);
  } finally {
    finishIntegrationCheck(claudeDesktopIntegration, request, renderClaudeDesktopIntegration);
  }
}

byId("openClaudeDesktopIntegration").addEventListener("click", () => {
  if (claudeDesktopIntegration.connected === null && !claudeDesktopIntegration.disconnectPending) {
    refreshClaudeDesktopIntegration(claudeDesktopIntegration.update?.state === "failed");
    return;
  }
  integrationMessage("claudeDesktopIntegrationDialogMessage", "");
  claudeDesktopIntegrationDialog.showModal();
});
byId("confirmClaudeDesktopIntegration").addEventListener("click", async () => {
  if (byId("confirmClaudeDesktopIntegration").disabled) return;
  const disconnect = claudeDesktopIntegration.disconnectPending || claudeDesktopIntegration.connected;
  claudeDesktopIntegration.busy = true;
  renderClaudeDesktopIntegration();
  integrationMessage("claudeDesktopIntegrationDialogMessage", "");
  integrationMessage("claudeDesktopIntegrationMessage", "");
  try {
    const result = await api(`${claudeDesktopIntegrationPath}/${disconnect ? "disconnect" : "connect"}`, { method: "POST" });
    claudeDesktopIntegration.connected = result.connected;
    claudeDesktopIntegration.disconnectPending = result.disconnect_pending;
    claudeDesktopIntegration.paths = result.paths;
    claudeDesktopIntegration.update = null;
    claudeDesktopIntegrationDialog.close();
    integrationMessage("claudeDesktopIntegrationMessage", disconnect
      ? "Settings removed. Reopen Claude Desktop to disconnect."
      : "Settings saved. Reopen Claude Desktop to connect.");
  } catch (error) {
    if (disconnect) {
      try {
        const result = await api(claudeDesktopIntegrationPath);
        claudeDesktopIntegration.connected = result.connected;
        claudeDesktopIntegration.disconnectPending = result.disconnect_pending;
        claudeDesktopIntegration.paths = result.paths;
        claudeDesktopIntegration.update = result.update;
      } catch {
        // Keep the user's disconnect action available if status is unreadable too.
      }
    }
    integrationMessage("claudeDesktopIntegrationDialogMessage", error.message, true);
    integrationMessage("claudeDesktopIntegrationMessage", error.message, true);
  } finally {
    claudeDesktopIntegration.busy = false;
    renderClaudeDesktopIntegration();
  }
});
byId("closeClaudeDesktopIntegration").addEventListener("click", () => claudeDesktopIntegrationDialog.close());
claudeDesktopIntegrationDialog.addEventListener("click", (event) => {
  if (event.target !== claudeDesktopIntegrationDialog) return;
  const bounds = claudeDesktopIntegrationDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    claudeDesktopIntegrationDialog.close();
  }
});

const dshDesktopIntegrationDialog = byId("dshDesktopIntegrationDialog");
const dshDesktopIntegration = { connected: null, actionRevision: 0, busy: false, paths: null, update: null };
const dshDesktopIntegrationPath = "/admin/api/integrations/dsh-desktop";

function applyDshDesktopStatus(result) {
  dshDesktopIntegration.connected = result.connected;
  dshDesktopIntegration.paths = result.paths ?? dshDesktopIntegration.paths;
  dshDesktopIntegration.update = result.update ?? null;
}

function renderDshDesktopIntegration() {
  const { connected, paths } = dshDesktopIntegration;
  const updating = integrationUpdating(dshDesktopIntegration, "dsh-desktop");
  const busy = dshDesktopIntegration.busy || (updating && !connected);
  byId("retryDshDesktopIntegration").hidden = dshDesktopIntegration.update?.state !== "failed";
  byId("retryDshDesktopIntegration").disabled = busy || updating;
  const action = connected === null ? "Retry" : connected ? "Disconnect" : "Connect";
  byId("openDshDesktopIntegration").textContent = busy ? "Loading…" : action;
  byId("openDshDesktopIntegration").disabled = busy;
  byId("openDshDesktopIntegration").setAttribute("aria-busy", String(busy));
  byId("confirmDshDesktopIntegration").textContent = busy ? "Saving…" : action;
  byId("confirmDshDesktopIntegration").disabled = busy || connected === null;
  byId("openDshDesktopIntegration").className = connected && !busy ? "danger-button" : "primary-button";
  byId("confirmDshDesktopIntegration").className = connected ? "danger-button" : "primary-button";
  byId("dshDesktopIntegrationDescription").textContent = connected
    ? "Remove Uni-Claude's Desktop connection. Existing Uni-Claude sessions need another model selected to continue."
    : "Install and open DSH Desktop once, then connect Uni-Claude as the default for new sessions.";
  const files = byId("dshDesktopIntegrationFiles");
  files.replaceChildren();
  if (paths) {
    const targets = Object.values(paths);
    targets.forEach((path) => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = path;
      item.appendChild(code);
      files.appendChild(item);
    });
  }
}

async function refreshDshDesktopIntegration(retry = false, { background = false } = {}) {
  if (!background) integrationMessage("dshDesktopIntegrationMessage", "");
  const request = beginIntegrationCheck(dshDesktopIntegration);
  if (!request) return;
  renderDshDesktopIntegration();
  try {
    if (retry) await api(`${dshDesktopIntegrationPath}/refresh`, { method: "POST" });
    const result = await api(dshDesktopIntegrationPath);
    if (!currentIntegrationCheck(dshDesktopIntegration, request)) return;
    applyDshDesktopStatus(result);
    if (result.update?.state === "failed") integrationMessage("dshDesktopIntegrationMessage", result.update.message, true);
    else if (byId("dshDesktopIntegrationMessage").classList.contains("error")) integrationMessage("dshDesktopIntegrationMessage", "");
  } catch (error) {
    if (!currentIntegrationCheck(dshDesktopIntegration, request)) return;
    integrationMessage("dshDesktopIntegrationMessage", error.message, true);
  } finally {
    finishIntegrationCheck(dshDesktopIntegration, request, renderDshDesktopIntegration);
  }
}

byId("openDshDesktopIntegration").addEventListener("click", () => {
  if (dshDesktopIntegration.connected === null) {
    refreshDshDesktopIntegration(dshDesktopIntegration.update?.state === "failed");
    return;
  }
  integrationMessage("dshDesktopIntegrationDialogMessage", "");
  dshDesktopIntegrationDialog.showModal();
});
byId("confirmDshDesktopIntegration").addEventListener("click", async () => {
  if (byId("confirmDshDesktopIntegration").disabled) return;
  const disconnect = dshDesktopIntegration.connected === true;
  const config = state.config;
  const actionRevision = ++dshDesktopIntegration.actionRevision;
  const current = () => config === state.config && actionRevision === dshDesktopIntegration.actionRevision;
  dshDesktopIntegration.checkRequest = null;
  dshDesktopIntegration.busy = true;
  renderDshDesktopIntegration();
  integrationMessage("dshDesktopIntegrationDialogMessage", "");
  integrationMessage("dshDesktopIntegrationMessage", "");
  try {
    const result = await api(`${dshDesktopIntegrationPath}/${disconnect ? "disconnect" : "connect"}`, { method: "POST" });
    if (!current()) return;
    applyDshDesktopStatus(result);
    dshDesktopIntegrationDialog.close();
    integrationMessage("dshDesktopIntegrationMessage", result.connected
      ? "Connected. New DSH sessions use Uni-Claude. Reopen DSH if it does not reload the changes."
      : "DSH Desktop is disconnected. Select another model in existing DSH sessions.");
  } catch (error) {
    if (!current()) return;
    try {
      const result = await api(dshDesktopIntegrationPath);
      if (!current()) return;
      applyDshDesktopStatus(result);
    } catch {
      // Keep the last known status if the follow-up read also fails.
    }
    if (!current()) return;
    integrationMessage("dshDesktopIntegrationDialogMessage", error.message, true);
    integrationMessage("dshDesktopIntegrationMessage", error.message, true);
  } finally {
    if (actionRevision !== dshDesktopIntegration.actionRevision) return;
    dshDesktopIntegration.busy = false;
    renderDshDesktopIntegration();
    if (config !== state.config) void refreshDshDesktopIntegration();
  }
});
byId("retryDshDesktopIntegration").addEventListener("click", () => refreshDshDesktopIntegration(true));
byId("closeDshDesktopIntegration").addEventListener("click", () => dshDesktopIntegrationDialog.close());
dshDesktopIntegrationDialog.addEventListener("click", (event) => {
  if (event.target !== dshDesktopIntegrationDialog) return;
  const bounds = dshDesktopIntegrationDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    dshDesktopIntegrationDialog.close();
  }
});

  // Keep footer clearance exact when messages wrap or a view hides the bar.
new ResizeObserver(([entry]) => {
  document.documentElement.style.setProperty(
    "--action-bar-height",
    `${entry.target.getBoundingClientRect().height}px`,
  );
}).observe(document.querySelector(".action-bar"), { box: "border-box" });

/* ==================== Provider Search & Filter ==================== */
const PROVIDER_FILTER_CHIPS = [
  ["all", "All"],
  ["configured", "Configured"],
  ["unconfigured", "Needs setup"],
  ["oauth", "OAuth"],
  ["local", "Local"],
  ["custom", "Custom"],
];

let providerToolbarInitialized = false;
function initProviderToolbar() {
  if (providerToolbarInitialized) return;
  providerToolbarInitialized = true;
  const searchInput = byId("providerSearchInput");
  const chips = byId("providerFilterChips");
  const sortSelect = byId("providerSortSelect");
  if (!searchInput || !chips) return;

  searchInput.addEventListener("input", () => {
    state.providerQuery = searchInput.value;
    applyProviderFilters();
  });

  if (sortSelect) {
    sortSelect.value = state.providerSort;
    sortSelect.addEventListener("change", () => {
      state.providerSort = sortSelect.value;
      applyProviderFilters();
    });
  }

  chips.replaceChildren();
  PROVIDER_FILTER_CHIPS.forEach(([id, label]) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `filter-chip${state.providerFilter === id ? " active" : ""}`;
    chip.dataset.filter = id;
    chip.textContent = label;
    chip.addEventListener("click", () => {
      state.providerFilter = id;
      chips.querySelectorAll(".filter-chip").forEach((el) => {
        el.classList.toggle("active", el.dataset.filter === id);
      });
      applyProviderFilters();
    });
    chips.appendChild(chip);
  });
}

function applyProviderFilters() {
  const container = byId("providerGroups");
  if (!container) return;
  const query = state.providerQuery.trim().toLocaleLowerCase();
  const filter = state.providerFilter;
  const sortMode = state.providerSort || "default";
  const unfiltered = !query && filter === "all";
  let visibleCount = 0;
  let totalCount = 0;

  container.querySelectorAll("[data-provider-group]").forEach((group) => {
    const groupKind = group.dataset.providerGroup;
    if (sortMode !== "default") {
      group.querySelectorAll(".provider-grid").forEach((grid) => {
        const sorted = [...grid.children].sort((a, b) => {
          const pa = connectedAccountDescriptor(a.dataset.provider || "");
          const pb = connectedAccountDescriptor(b.dataset.provider || "");
          const na = pa ? connectedAccountName(pa) : a.dataset.provider || "";
          const nb = pb ? connectedAccountName(pb) : b.dataset.provider || "";
          if (sortMode === "configured") {
            const ka = pa ? providerKeyCount(pa) : 0;
            const kb = pb ? providerKeyCount(pb) : 0;
            if (ka !== kb) return kb - ka;
          }
          return na.localeCompare(nb, "en", { sensitivity: "base" });
        });
        sorted.forEach((node) => grid.appendChild(node));
      });
    }

    const cards = group.querySelectorAll(".provider-card");
    let groupVisible = 0;
    cards.forEach((card) => {
      totalCount += 1;
      const providerId = card.dataset.provider || "";
      const provider = connectedAccountDescriptor(providerId);
      const name = provider ? connectedAccountName(provider) : providerId;
      const subgroup = card.closest("[data-provider-subgroup]")?.dataset.providerSubgroup;
      const isConfigured = groupKind === "custom" || subgroup === "configured";

      let matchesFilter = true;
      if (filter === "configured") matchesFilter = isConfigured;
      else if (filter === "unconfigured") matchesFilter = !isConfigured;
      else if (filter === "oauth") matchesFilter = groupKind === "oauth";
      else if (filter === "local") matchesFilter = groupKind === "local";
      else if (filter === "custom") matchesFilter = groupKind === "custom";

      const matchesQuery =
        !query ||
        name.toLocaleLowerCase().includes(query) ||
        providerId.toLocaleLowerCase().includes(query);

      const show = unfiltered || (matchesFilter && matchesQuery);
      card.hidden = !show;
      if (show) {
        visibleCount += 1;
        groupVisible += 1;
      }
    });

    group.querySelectorAll("[data-provider-subgroup]").forEach((sub) => {
      const grid = sub.querySelector(".provider-grid");
      const anyVisible = [...grid.children].some((child) => !child.hidden);
      sub.hidden = unfiltered ? grid.childElementCount === 0 : !anyVisible;
    });

    group.hidden = !unfiltered && groupVisible === 0;
  });

  const countEl = byId("providerMatchCount");
  if (countEl) {
    countEl.textContent = unfiltered
      ? `${totalCount} providers`
      : `${visibleCount} of ${totalCount} shown`;
  }
}

/* ==================== Helpers ==================== */
function formatUptime(seconds) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return "—";
  const total = Math.max(0, Math.floor(seconds));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

async function copyTextWithNotice(text, notice, button = null) {
  try {
    await navigator.clipboard.writeText(text);
    showMessage(notice, "ok");
    if (button) {
      const orig = button.dataset.origLabel || button.textContent;
      button.dataset.origLabel = orig;
      button.textContent = "Copied";
      button.classList.add("is-copied");
      window.setTimeout(() => {
        button.textContent = orig;
        button.classList.remove("is-copied");
      }, 1400);
    }
  } catch {
    showMessage("Clipboard access unavailable in this browser.", "warn");
  }
}

/* ==================== CLI Harnesses & SDK Integration Hub ==================== */
async function refreshIntegrationsExtras() {
  const host = byId("integrationExtras");
  if (!host) return;
  try {
    const [harnesses, claudeCmds, autostart] = await Promise.all([
      api("/admin/api/integrations/harnesses"),
      api("/admin/api/integrations/claude-commands").catch(() => null),
      api("/admin/api/autostart").catch(() => null),
    ]);
    state.harnessesData = harnesses;
    if (claudeCmds) state.claudeCmdInfo = claudeCmds;
    if (autostart) state.autostartInfo = autostart;
  } catch (error) {
    if (!state.harnessesData) {
      host.replaceChildren();
      const errCard = document.createElement("div");
      errCard.className = "panel-card";
      errCard.textContent = `Could not scan CLI harnesses: ${error.message}`;
      host.appendChild(errCard);
      return;
    }
  }
  renderIntegrationsExtras();
}

function renderIntegrationsExtras() {
  const host = byId("integrationExtras");
  if (!host) return;
  host.replaceChildren();
  const data = state.harnessesData;

  const hub = document.createElement("section");
  hub.className = "panel-card integration-hub-card";

  const head = document.createElement("div");
  head.className = "panel-card-header";
  const headLeft = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = "CLI Harnesses & Developer Gateway";
  const subtitle = document.createElement("p");
  subtitle.className = "field-description";
  subtitle.textContent = "Launch any supported coding CLI pre-wired to Uni-Claude, or copy live SDK environment snippets.";
  headLeft.append(title, subtitle);

  const headActions = document.createElement("div");
  headActions.className = "button-row";
  const tabs = document.createElement("div");
  tabs.className = "view-subnav compact";
  tabs.setAttribute("role", "tablist");
  [
    ["harnesses", `CLI Harnesses (${data?.harnesses?.length || 11})`],
    ["clients", "Editors & Clients (10)"],
    ["snippets", "SDK & IDE Snippets"],
    ["automation", "Slash Commands & MCP"],
  ].forEach(([tabId, label]) => {
    const t = document.createElement("button");
    t.type = "button";
    t.role = "tab";
    t.className = `subnav-tab${state.integrationTab === tabId ? " active" : ""}`;
    t.setAttribute("aria-selected", state.integrationTab === tabId ? "true" : "false");
    t.textContent = label;
    t.addEventListener("click", () => {
      state.integrationTab = tabId;
      renderIntegrationsExtras();
    });
    tabs.appendChild(t);
  });
  const rescanBtn = authButton("Rescan CLIs", () => void refreshIntegrationsExtras(), "secondary-button");
  headActions.append(tabs, rescanBtn);
  head.append(headLeft, headActions);
  hub.appendChild(head);

  if (state.integrationTab === "harnesses") {
    const filterRow = document.createElement("div");
    filterRow.className = "filter-chips";
    const items = Array.isArray(data?.harnesses) ? data.harnesses : [];
    const availableCount = items.filter((h) => h.installed).length;
    const editorIds = new Set(["vscode", "jetbrains", "cline", "opencode", "aider"]);
    [
      ["all", `All Harnesses (${items.length})`],
      ["available", `Installed (${availableCount})`],
      ["agents", "Agent CLIs"],
      ["editors", "Editors & Terminal"],
    ].forEach(([fid, flabel]) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-chip${state.harnessFilter === fid ? " active" : ""}`;
      chip.textContent = flabel;
      chip.addEventListener("click", () => {
        state.harnessFilter = fid;
        renderIntegrationsExtras();
      });
      filterRow.appendChild(chip);
    });
    hub.appendChild(filterRow);

    const grid = document.createElement("div");
    grid.className = "harness-grid";
    const visible = items.filter((h) => {
      if (state.harnessFilter === "available") return h.installed;
      if (state.harnessFilter === "agents") return !editorIds.has(h.id);
      if (state.harnessFilter === "editors") return editorIds.has(h.id);
      return true;
    });
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "field-description";
      empty.textContent = items.length ? "No installed harnesses matched this filter." : "Scanning CLI harnesses…";
      hub.appendChild(empty);
    } else {
      visible.forEach((h) => {
        const card = document.createElement("div");
        card.className = `harness-card${h.installed ? " installed" : ""}`;
        card.dataset.harness = h.id;

        const top = document.createElement("div");
        top.className = "harness-card-top";
        const nameWrap = document.createElement("div");
        const nameEl = document.createElement("strong");
        nameEl.textContent = h.display_name;
        const summaryEl = document.createElement("span");
        summaryEl.className = "field-description";
        summaryEl.textContent = h.summary;
        nameWrap.append(nameEl, summaryEl);

        const badge = document.createElement("span");
        badge.className = `harness-badge ${h.status === "available" ? "ready" : h.installed ? "warn" : "muted"}`;
        badge.textContent =
          h.status === "available"
            ? (h.version ? `v${h.version}` : "Ready")
            : h.installed
              ? h.status
              : "Not installed";
        top.append(nameWrap, badge);

        const cmdRow = document.createElement("div");
        cmdRow.className = "harness-cmd-row";
        const cmdCode = document.createElement("code");
        cmdCode.textContent = h.launch_command;
        const copyBtn = authButton("Copy", (btn) => void copyTextWithNotice(h.launch_command, `Copied ${h.launch_command}`, btn), "ghost-button harness-copy-btn");
        const altBtn = authButton("uni", (btn) => void copyTextWithNotice(h.alt_command, `Copied ${h.alt_command}`, btn), "ghost-button harness-copy-btn");
        altBtn.title = `Copy alternate command: ${h.alt_command}`;
        cmdRow.append(cmdCode, copyBtn, altBtn);

        card.append(top, cmdRow);
        grid.appendChild(card);
      });
      hub.appendChild(grid);
    }
  } else if (state.integrationTab === "clients") {
    const proxyRoot = data?.proxy_url || window.location.origin;
    const defaultModel = data?.default_model || "gemini/gemini-3.1-pro-preview";
    const tokenHint = data?.proxy_auth_enabled ? "<YOUR_PROXY_AUTH_TOKEN>" : "uc-local-proxy";
    const clients = [
      {
        name: "Cursor / Windsurf",
        category: "ide",
        badge: "IDE",
        desc: "Settings -> Models -> Override OpenAI Base URL with Uni-Claude's smart router.",
        easy: `Base URL: ${proxyRoot}/v1\nAPI Key:  ${tokenHint}\nModel:    ${defaultModel}`,
        config: `Base URL: ${proxyRoot}/v1\nAPI Key:  ${tokenHint}\nModel:    ${defaultModel}`,
      },
      {
        name: "Continue.dev",
        category: "ide",
        badge: "config.yaml",
        desc: "Add Uni-Claude as your primary chat & autocomplete provider in ~/.continue/config.yaml.",
        easy: `Provider: openai\napiBase:  ${proxyRoot}/v1\napiKey:   ${tokenHint}\nModel:    ${defaultModel}`,
        config: `models:\n  - name: Uni-Claude Router\n    provider: openai\n    model: ${defaultModel}\n    apiBase: ${proxyRoot}/v1\n    apiKey: ${tokenHint}`,
      },
      {
        name: "Zed Assistant",
        category: "ide",
        badge: "settings.json",
        desc: "Configure Zed's OpenAI-compatible provider block to route through Uni-Claude.",
        easy: `api_url: ${proxyRoot}/v1\nmodel:   ${defaultModel}`,
        config: `"language_models": {\n  "openai": {\n    "api_url": "${proxyRoot}/v1",\n    "available_models": [{ "name": "${defaultModel}", "max_tokens": 128000 }]\n  }\n}`,
      },
      {
        name: "Cline / Roo Code",
        category: "ide",
        badge: "VS Code",
        desc: "Select API Provider: OpenAI Compatible (or Anthropic) and point directly to Uni-Claude.",
        easy: `API Provider: OpenAI Compatible\nBase URL:     ${proxyRoot}/v1\nAPI Key:      ${tokenHint}\nModel ID:     ${defaultModel}`,
        config: `API Provider: OpenAI Compatible\nBase URL: ${proxyRoot}/v1\nAPI Key: ${tokenHint}\nModel ID: ${defaultModel}`,
      },
      {
        name: "Kilo Code",
        category: "ide",
        badge: "VS Code / CLI",
        desc: "Use Uni-Claude as custom OpenAI-compatible gateway inside Kilo Code settings.",
        easy: `Base URL: ${proxyRoot}/v1\nAPI Key:  ${tokenHint}\nModel:    ${defaultModel}`,
        config: `Provider: OpenAI Compatible\nBase URL: ${proxyRoot}/v1\nAPI Key:  ${tokenHint}\nModel:    ${defaultModel}`,
      },
      {
        name: "OpenCode",
        category: "terminal",
        badge: "opencode.json",
        desc: "Wire OpenCode CLI via `uc-opencode` or add the custom provider in ~/.config/opencode/opencode.json.",
        easy: `uc-opencode\nBase URL: ${proxyRoot}/v1\nAPI Key:  ${tokenHint}`,
        config: `"provider": {\n  "uni-claude": {\n    "npm": "@ai-sdk/openai-compatible",\n    "options": { "baseURL": "${proxyRoot}/v1", "apiKey": "${tokenHint}" },\n    "models": { "${defaultModel}": {} }\n  }\n}`,
      },
      {
        name: "Goose CLI",
        category: "terminal",
        badge: "Block Goose",
        desc: "Run Block's Goose agent backed by Uni-Claude's smart router & key failover.",
        easy: `OPENAI_HOST=${proxyRoot}/v1\nOPENAI_API_KEY=${tokenHint}\nGOOSE_MODEL=${defaultModel}`,
        config: `OPENAI_HOST="${proxyRoot}/v1"\nOPENAI_API_KEY="${tokenHint}"\nGOOSE_PROVIDER="openai"\nGOOSE_MODEL="${defaultModel}"\ngoose session`,
      },
      {
        name: "Aider CLI",
        category: "terminal",
        badge: "Terminal",
        desc: "Launch Aider wired to Uni-Claude with zero extra flags using our CLI launcher.",
        easy: `uc-aider --model openai/${defaultModel}`,
        config: `uc-aider --model openai/${defaultModel}\n# Or manual env:\nOPENAI_API_BASE=${proxyRoot}/v1 OPENAI_API_KEY=${tokenHint} aider`,
      },
      {
        name: "OpenWebUI / LibreChat",
        category: "web",
        badge: "Web UI",
        desc: "Connect self-hosted chat UIs to Uni-Claude's OpenAI /v1 endpoint for pooled keys.",
        easy: `OpenAI Base URL: ${proxyRoot}/v1\nAPI Key:         ${tokenHint}`,
        config: `OPENAI_API_BASE_URLS=${proxyRoot}/v1\nOPENAI_API_KEYS=${tokenHint}\n# Auto-discovers /v1/models dynamically`,
      },
      {
        name: "MCP Client (HTTP/SSE)",
        category: "web",
        badge: "MCP Server",
        desc: "Attach Uni-Claude's native /mcp endpoint to any MCP-compatible desktop or IDE agent.",
        easy: `MCP URL: ${proxyRoot}/mcp`,
        config: `"mcpServers": {\n  "uni-claude": {\n    "url": "${proxyRoot}/mcp"\n  }\n}`,
      },
    ];

    const filterBar = document.createElement("div");
    filterBar.className = "filter-chips";
    [
      ["all", `All Clients (${clients.length})`],
      ["ide", "IDEs & Extensions (5)"],
      ["terminal", "Terminal Agents (3)"],
      ["web", "Web & MCP (2)"],
    ].forEach(([fid, flabel]) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-chip${state.clientFilter === fid ? " active" : ""}`;
      chip.textContent = flabel;
      chip.addEventListener("click", () => {
        state.clientFilter = fid;
        renderIntegrationsExtras();
      });
      filterBar.appendChild(chip);
    });
    filterBar.appendChild(
      authButton(
        state.clientEasyMode ? "Format: Easy Credentials" : "Format: Full Config",
        () => {
          state.clientEasyMode = !state.clientEasyMode;
          renderIntegrationsExtras();
        },
        state.clientEasyMode ? "primary-button smart-chip-btn" : "secondary-button smart-chip-btn",
      ),
    );
    hub.appendChild(filterBar);

    const visibleClients = state.clientFilter === "all"
      ? clients
      : clients.filter((c) => c.category === state.clientFilter);
    const clientGrid = document.createElement("div");
    clientGrid.className = "client-guide-grid";
    visibleClients.forEach((c) => {
      const card = document.createElement("div");
      card.className = "client-guide-card";
      const top = document.createElement("div");
      top.className = "snippet-card-head";
      const info = document.createElement("div");
      const titleEl = document.createElement("strong");
      titleEl.textContent = c.name;
      const descEl = document.createElement("p");
      descEl.className = "field-description";
      descEl.textContent = c.desc;
      info.append(titleEl, descEl);
      const badge = document.createElement("span");
      badge.className = "harness-badge ready";
      badge.textContent = c.badge;
      top.append(info, badge);
      const shownText = state.clientEasyMode ? c.easy : c.config;
      const pre = document.createElement("pre");
      pre.className = "snippet-pre";
      pre.textContent = shownText;
      const copyBtn = authButton("Copy Config", (btn) => void copyTextWithNotice(shownText, `Copied ${c.name} config`, btn), "secondary-button");
      card.append(top, pre, copyBtn);
      clientGrid.appendChild(card);
    });
    hub.appendChild(clientGrid);
  } else if (state.integrationTab === "snippets") {
    const proxyRoot = data?.proxy_url || window.location.origin;
    const defaultModel = data?.default_model || "nvidia_nim/moonshotai/kimi-k2-instruct";
    const tokenHint = data?.proxy_auth_enabled ? "<YOUR_PROXY_AUTH_TOKEN>" : "uc-local-proxy";

    const shellRow = document.createElement("div");
    shellRow.className = "filter-chips";
    [
      ["pwsh", "PowerShell (Windows)"],
      ["bash", "Bash / Zsh (macOS / Linux)"],
    ].forEach(([sid, slabel]) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-chip${state.snippetShell === sid ? " active" : ""}`;
      chip.textContent = slabel;
      chip.addEventListener("click", () => {
        state.snippetShell = sid;
        renderIntegrationsExtras();
      });
      shellRow.appendChild(chip);
    });
    hub.appendChild(shellRow);

    const snippets = [
      {
        title: "Anthropic Messages API & Claude SDK",
        desc: "Route any Anthropic SDK or CLI script directly through Uni-Claude.",
        code:
          state.snippetShell === "pwsh"
            ? `$env:ANTHROPIC_BASE_URL = "${proxyRoot}"\n$env:ANTHROPIC_API_KEY = "${tokenHint}"`
            : `export ANTHROPIC_BASE_URL="${proxyRoot}"\nexport ANTHROPIC_API_KEY="${tokenHint}"`,
      },
      {
        title: "OpenAI SDK, Codex & Aider",
        desc: "Connect OpenAI-compatible clients to Uni-Claude's smart router.",
        code:
          state.snippetShell === "pwsh"
            ? `$env:OPENAI_BASE_URL = "${proxyRoot}/v1"\n$env:OPENAI_API_KEY = "${tokenHint}"\n$env:OPENAI_MODEL = "${defaultModel}"`
            : `export OPENAI_BASE_URL="${proxyRoot}/v1"\nexport OPENAI_API_KEY="${tokenHint}"\nexport OPENAI_MODEL="${defaultModel}"`,
      },
      {
        title: "Cline / Roo Code / Cursor / Continue",
        desc: "Paste into OpenAI-Compatible provider settings in your IDE extension.",
        code: `Base URL: ${proxyRoot}/v1\nAPI Key:  ${tokenHint}\nModel ID: ${defaultModel}`,
      },
      {
        title: "Google Gemini Native SDK",
        desc: "Forward Google GenAI client traffic with header fallback support.",
        code:
          state.snippetShell === "pwsh"
            ? `$env:GOOGLE_GEMINI_BASE_URL = "${proxyRoot}/gemini"\n$env:GEMINI_API_KEY = "${tokenHint}"`
            : `export GOOGLE_GEMINI_BASE_URL="${proxyRoot}/gemini"\nexport GEMINI_API_KEY="${tokenHint}"`,
      },
    ];

    const snippetGrid = document.createElement("div");
    snippetGrid.className = "snippet-grid";
    snippets.forEach((s) => {
      const box = document.createElement("div");
      box.className = "snippet-card";
      const boxHead = document.createElement("div");
      boxHead.className = "snippet-card-head";
      const meta = document.createElement("div");
      const h = document.createElement("strong");
      h.textContent = s.title;
      const p = document.createElement("p");
      p.className = "field-description";
      p.textContent = s.desc;
      meta.append(h, p);
      const copyBtn = authButton("Copy snippet", (btn) => void copyTextWithNotice(s.code, `Copied ${s.title}`, btn), "secondary-button");
      boxHead.append(meta, copyBtn);
      const pre = document.createElement("pre");
      pre.className = "snippet-pre";
      pre.textContent = s.code;
      box.append(boxHead, pre);
      snippetGrid.appendChild(box);
    });
    hub.appendChild(snippetGrid);
  } else {
    const cmdInfo = state.claudeCmdInfo || {};

    const cmdCard = document.createElement("div");
    cmdCard.className = "snippet-card";
    const cmdHead = document.createElement("div");
    cmdHead.className = "snippet-card-head";
    const cmdMeta = document.createElement("div");
    const cmdTitle = document.createElement("strong");
    cmdTitle.textContent = "Native Claude Slash Commands & MCP Server";
    const cmdDesc = document.createElement("p");
    cmdDesc.className = "field-description";
    cmdDesc.textContent = cmdInfo.commands_installed
      ? `Installed ${cmdInfo.installed_count}/${cmdInfo.total_count} commands (/uni-model, /um, /uq, /us, /uh) + MCP (${cmdInfo.claude_code_mcp_connected ? "Claude Code" : "ready"}).`
      : "Install /uni-model, /um, /uq, /us, /uni-alias, /uni-quota directly inside Claude Code & register Uni-Claude MCP tools.";
    cmdMeta.append(cmdTitle, cmdDesc);
    const cmdBtns = document.createElement("div");
    cmdBtns.className = "button-row";
    cmdBtns.append(
      authButton(cmdInfo.commands_installed ? "Reinstall Commands & MCP" : "Install Commands & MCP", async () => {
        try {
          await api("/admin/api/integrations/claude-commands/install", { method: "POST", body: "{}" });
          await refreshIntegrationsExtras();
          showMessage("Installed Claude slash commands and MCP registration.", "ok");
        } catch (error) {
          showMessage(`Install failed: ${error.message}`, "error");
        }
      }, "primary-button"),
      authButton("Uninstall", async () => {
        try {
          await api("/admin/api/integrations/claude-commands/uninstall", { method: "POST", body: "{}" });
          await refreshIntegrationsExtras();
          showMessage("Removed Uni-Claude slash command files and MCP hook.", "ok");
        } catch (error) {
          showMessage(`Uninstall failed: ${error.message}`, "error");
        }
      }, "secondary-button"),
      authButton("Open Auto-Start & Background →", () => navigateToView("autostart"), "secondary-button"),
    );
    cmdHead.append(cmdMeta, cmdBtns);
    cmdCard.appendChild(cmdHead);
    hub.appendChild(cmdCard);
  }

  host.appendChild(hub);
}

/* ==================== Free Hub (Token Pool, Bandit Weights, Cache, Forecast) ==================== */
async function refreshFreeHubView() {
  const root = byId("freeHubRoot");
  if (!root) return;
  try {
    const [freeTier, bandit, penalties, cache, forecast] = await Promise.all([
      api("/admin/api/free-tier"),
      api("/admin/api/routing/weights"),
      api("/admin/api/routing/penalties"),
      api("/admin/api/cache/stats"),
      api("/admin/api/quota/forecast"),
    ]);
    state.freeTierData = freeTier;
    state.banditData = bandit;
    state.penaltiesData = penalties;
    state.cacheData = cache;
    state.forecastData = forecast;
  } catch (error) {
    root.replaceChildren();
    const err = document.createElement("div");
    err.className = "panel-card";
    err.textContent = `Could not load Free Hub: ${error.message}`;
    root.appendChild(err);
    return;
  }
  renderFreeHubView();
}

function renderFreeHubView() {
  const root = byId("freeHubRoot");
  if (!root) return;
  root.replaceChildren();

  const pool = state.freeTierData || {};
  const bandit = state.banditData || {};
  const penalties = state.penaltiesData || {};
  const cache = state.cacheData || {};
  const forecast = state.forecastData || {};

  const topTabs = document.createElement("div");
  topTabs.className = "view-subnav";
  topTabs.setAttribute("role", "tablist");
  topTabs.setAttribute("aria-label", "Free Hub sections");
  [
    ["pool", `Token Pool (~${pool.active_monthly_tokens_millions || 0}M/mo)`],
    ["bandit", "Bandit Weights & Inspector"],
    ["cache", `Response Cache (${cache.enabled ? "ON" : "OFF"})`],
    ["forecast", `Quota Forecast (${forecast.low_balance_count || 0} Low)`],
    ["fusion", "Fusion Playground"],
  ].forEach(([tid, label]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "tab";
    btn.className = `subnav-tab${state.freeHubTab === tid ? " active" : ""}`;
    btn.setAttribute("aria-selected", state.freeHubTab === tid ? "true" : "false");
    btn.textContent = label;
    btn.addEventListener("click", () => {
      state.freeHubTab = tid;
      renderFreeHubView();
    });
    topTabs.appendChild(btn);
  });
  root.appendChild(topTabs);

  const metrics = document.createElement("div");
  metrics.className = "metric-grid";
  [
    {
      label: "Active Free Budget",
      value: `~${pool.active_monthly_tokens_millions || 0}M`,
      sub: `${pool.configured_free_providers || 0} / ${pool.total_catalog_providers || 0} providers active`,
      tone: "ok",
    },
    {
      label: "Catalog Free Capacity",
      value: `~${pool.total_catalog_monthly_tokens_millions || 0}M`,
      sub: `${pool.keyless_count || 0} keyless / unlimited local options`,
      tone: "muted",
    },
    {
      label: "Cache Hit Rate",
      value: `${cache.hit_rate_pct || 0}%`,
      sub: `${cache.tokens_saved || 0} tokens saved · ${cache.entries || 0} cached`,
      tone: cache.enabled ? "ok" : "muted",
    },
    {
      label: "Bandit Preset",
      value: String(bandit.preset || "balanced").toUpperCase(),
      sub: `Key policy: ${bandit.key_selection_policy || "auto"}`,
      tone: "ok",
    },
  ].forEach((m) => {
    const card = document.createElement("div");
    card.className = `metric-card tone-${m.tone}`;
    card.innerHTML = `<div class="metric-label">${m.label}</div><div class="metric-value">${m.value}</div><div class="metric-sub">${m.sub}</div>`;
    metrics.appendChild(card);
  });
  root.appendChild(metrics);

  if (state.freeHubTab === "pool") {
    const panel = document.createElement("section");
    panel.className = "panel-card";
    const head = document.createElement("div");
    head.className = "panel-card-header";
    head.innerHTML = "<div><h3>Stacked Free-Tier Token Pool</h3><p class='field-description'>Stack free tiers from multiple providers behind one endpoint. Uni-Claude rotates keys and fails over automatically when caps hit.</p></div>";
    head.appendChild(authButton("Add Key Wizard", () => openSmartKeyModal(""), "primary-button"));
    panel.appendChild(head);

    const grid = document.createElement("div");
    grid.className = "client-guide-grid";
    (pool.providers || []).forEach((p) => {
      const card = document.createElement("div");
      card.className = "client-guide-card";
      const top = document.createElement("div");
      top.className = "snippet-card-head";
      const info = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = p.display_name;
      const desc = document.createElement("p");
      desc.className = "field-description";
      desc.textContent = p.highlights;
      info.append(name, desc);
      const badge = document.createElement("span");
      badge.className = `harness-badge ${p.configured ? "ready" : "muted"}`;
      badge.textContent = p.configured ? "Active" : (p.keyless ? "Keyless" : `~${p.monthly_tokens_millions}M/mo`);
      top.append(info, badge);

      const meta = document.createElement("div");
      meta.className = "field-description";
      meta.textContent = `${p.rpm_hint}${p.monthly_tokens_millions > 0 ? ` · ~${p.monthly_tokens_millions}M tok/mo` : " · Unlimited local"}`;

      const row = document.createElement("div");
      row.className = "button-row";
      row.append(
        authButton(p.configured ? "Manage" : "Configure", () => void openProviderDialog(p.provider_id), p.configured ? "secondary-button smart-chip-btn" : "primary-button smart-chip-btn"),
      );
      if (p.signup_url) {
        const link = document.createElement("a");
        link.href = p.signup_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "ghost-button smart-chip-btn";
        link.textContent = "Get Free Key →";
        row.appendChild(link);
      }
      card.append(top, meta, row);
      grid.appendChild(card);
    });
    panel.appendChild(grid);
    root.appendChild(panel);
  } else if (state.freeHubTab === "bandit") {
    const card = document.createElement("section");
    card.className = "panel-card";
    card.innerHTML = "<div class='panel-card-header'><div><h3>Convex Bandit Routing Weights</h3><p class='field-description'>Tune how Uni-Claude balances reliability, speed, and intelligence across your active keys and models.</p></div></div>";

    const presetRow = document.createElement("div");
    presetRow.className = "filter-chips";
    ["balanced", "smartest", "fastest", "reliable"].forEach((pid) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-chip${bandit.preset === pid ? " active" : ""}`;
      btn.textContent = pid.toUpperCase();
      btn.addEventListener("click", async () => {
        state.banditData = await api("/admin/api/routing/weights", {
          method: "POST",
          body: JSON.stringify({ values: { preset: pid } }),
        });
        state.penaltiesData = await api("/admin/api/routing/penalties");
        renderFreeHubView();
        showMessage(`Bandit preset set to ${pid}.`, "ok");
      });
      presetRow.appendChild(btn);
    });
    card.appendChild(presetRow);

    const w = bandit.weights || { reliability: 0.5, speed: 0.25, intelligence: 0.25 };
    const sliders = document.createElement("div");
    sliders.className = "smart-key-options-grid";
    const relInput = document.createElement("input");
    const spdInput = document.createElement("input");
    const intInput = document.createElement("input");
    [
      ["Reliability Weight", relInput, w.reliability],
      ["Speed Weight", spdInput, w.speed],
      ["Intelligence Weight", intInput, w.intelligence],
    ].forEach(([lbl, inp, val]) => {
      const wrap = document.createElement("div");
      wrap.className = "field";
      const labelEl = document.createElement("label");
      labelEl.textContent = `${lbl} (${Math.round(val * 100)}%)`;
      inp.type = "range";
      inp.min = "0";
      inp.max = "100";
      inp.value = String(Math.round(val * 100));
      inp.addEventListener("input", () => { labelEl.textContent = `${lbl} (${inp.value}%)`; });
      wrap.append(labelEl, inp);
      sliders.appendChild(wrap);
    });
    card.appendChild(sliders);

    const policyRow = document.createElement("div");
    policyRow.className = "button-row";
    ["auto", "least-remaining", "round-robin"].forEach((kp) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-chip${bandit.key_selection_policy === kp ? " active" : ""}`;
      chip.textContent = `Key Policy: ${kp}`;
      chip.addEventListener("click", async () => {
        state.banditData = await api("/admin/api/routing/weights", {
          method: "POST",
          body: JSON.stringify({ values: { key_selection_policy: kp } }),
        });
        renderFreeHubView();
        showMessage(`Key selection policy set to ${kp}.`, "ok");
      });
      policyRow.appendChild(chip);
    });
    policyRow.append(
      authButton("Save Custom Weights", async () => {
        state.banditData = await api("/admin/api/routing/weights", {
          method: "POST",
          body: JSON.stringify({
            values: {
              weights: {
                reliability: Number(relInput.value) / 100,
                speed: Number(spdInput.value) / 100,
                intelligence: Number(intInput.value) / 100,
              },
            },
          }),
        });
        state.penaltiesData = await api("/admin/api/routing/penalties");
        renderFreeHubView();
        showMessage("Saved custom bandit weights.", "ok");
      }, "primary-button smart-chip-btn"),
      authButton(
        bandit.peak_hours?.enabled ? "Peak-Hours Shift: ON" : "Peak-Hours Shift: OFF",
        async () => {
          const next = !bandit.peak_hours?.enabled;
          state.banditData = await api("/admin/api/routing/weights", {
            method: "POST",
            body: JSON.stringify({ values: { peak_hours: { enabled: next, start_hour: 18, end_hour: 6 } } }),
          });
          renderFreeHubView();
          showMessage(`Peak-hours reliability shift ${next ? "enabled" : "disabled"}.`, "ok");
        },
        bandit.peak_hours?.enabled ? "secondary-button smart-chip-btn" : "ghost-button smart-chip-btn",
      ),
    );
    card.appendChild(policyRow);
    root.appendChild(card);

    const insp = document.createElement("section");
    insp.className = "panel-card";
    insp.innerHTML = "<div class='panel-card-header'><div><h3>Live Penalty Inspector</h3><p class='field-description'>Effective score = base convex weight × headroom factor × rate-limit factor.</p></div></div>";
    const rows = penalties.candidates || [];
    if (!rows.length) {
      const p = document.createElement("p");
      p.className = "field-description";
      p.textContent = "Add one or more API keys to inspect live bandit scores.";
      insp.appendChild(p);
    } else {
      const tbl = document.createElement("table");
      tbl.className = "data-table";
      tbl.innerHTML = "<thead><tr><th>Provider</th><th>Key</th><th>Effective</th><th>Base</th><th>Headroom</th><th>Rate Factor</th></tr></thead>";
      const tb = document.createElement("tbody");
      rows.forEach((r) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td><code>${r.provider_id}</code></td><td>#${r.api_key_number}</td><td><strong>${r.effective}</strong></td><td>${r.base}</td><td>${r.headroom_factor}</td><td>${r.rate_limit_factor}</td>`;
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
      insp.appendChild(tbl);
    }
    root.appendChild(insp);
  } else if (state.freeHubTab === "cache") {
    const card = document.createElement("section");
    card.className = "panel-card";
    const head = document.createElement("div");
    head.className = "panel-card-header";
    head.innerHTML = "<div><h3>Exact-Match Response Cache</h3><p class='field-description'>Zero-token SHA-256 LRU cache for identical prompts. Ideal for retries and repeated agent checks.</p></div>";
    const btns = document.createElement("div");
    btns.className = "button-row";
    btns.append(
      authButton(cache.enabled ? "Disable Cache" : "Enable Cache", async () => {
        state.cacheData = await api("/admin/api/cache/configure", {
          method: "POST",
          body: JSON.stringify({ values: { enabled: !cache.enabled } }),
        });
        renderFreeHubView();
        showMessage(`Response cache ${state.cacheData.enabled ? "enabled" : "disabled"}.`, "ok");
      }, cache.enabled ? "secondary-button" : "primary-button"),
      authButton("Flush Cache", async () => {
        const res = await api("/admin/api/cache/clear", { method: "POST", body: "{}" });
        state.cacheData = res.stats || state.cacheData;
        renderFreeHubView();
        showMessage(`Cleared ${res.cleared_entries || 0} cached entries.`, "ok");
      }, "danger-button"),
    );
    head.appendChild(btns);
    card.appendChild(head);

    const details = document.createElement("pre");
    details.className = "doctor-pre";
    details.textContent = JSON.stringify(cache, null, 2);
    card.appendChild(details);
    root.appendChild(card);
  } else if (state.freeHubTab === "forecast") {
    const card = document.createElement("section");
    card.className = "panel-card";
    card.innerHTML = "<div class='panel-card-header'><div><h3>Daily Quota Exhaustion Forecast</h3><p class='field-description'>Predicts low-balance pools (&lt;10% remaining) and estimated exhaustion timestamps before requests hit 429.</p></div></div>";
    const rows = forecast.providers || [];
    if (!rows.length) {
      const p = document.createElement("p");
      p.className = "field-description";
      p.textContent = "No provider quota observations recorded yet. Send traffic or sync quotas in Quota & Usage.";
      card.appendChild(p);
    } else {
      const tbl = document.createElement("table");
      tbl.className = "data-table";
      tbl.innerHTML = "<thead><tr><th>Provider</th><th>Status</th><th>Remaining</th><th>Limit</th><th>Rate/min</th><th>Est. Exhaustion</th></tr></thead>";
      const tb = document.createElement("tbody");
      rows.forEach((f) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td><code>${f.provider_id}</code></td><td>${f.low_balance ? "LOW" : "OK"}</td><td>${f.remaining ?? "n/a"}</td><td>${f.limit ?? "n/a"}</td><td>${f.rate_per_min ?? "—"}</td><td>${f.estimated_exhaustion_at ?? "—"}</td>`;
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
      card.appendChild(tbl);
    }
    root.appendChild(card);
  } else {
    const card = document.createElement("section");
    card.className = "panel-card";
    card.innerHTML = "<div class='panel-card-header'><div><h3>Multi-Model Fusion Synthesis</h3><p class='field-description'>Fan one prompt out to multiple configured models in parallel, compare drafts, and synthesize one best answer.</p></div></div>";
    const promptInput = document.createElement("textarea");
    promptInput.rows = 3;
    promptInput.className = "toolbar-input";
    promptInput.style.width = "100%";
    promptInput.placeholder = "Ask something complex to compare and synthesize across your configured models…";
    promptInput.value = state.fusionPrompt || "";
    const bar = document.createElement("div");
    bar.className = "button-row";
    const countSel = document.createElement("select");
    countSel.className = "toolbar-select";
    [2, 3, 4].forEach((n) => {
      const o = document.createElement("option");
      o.value = String(n);
      o.textContent = `${n} Models`;
      if ((state.fusionCount || 3) === n) o.selected = true;
      countSel.appendChild(o);
    });
    const outWrap = document.createElement("div");
    outWrap.style.display = "grid";
    outWrap.style.gap = "12px";
    const runBtn = authButton("Run Fusion Synthesis", async (btn) => {
      const text = promptInput.value.trim();
      if (!text) { showMessage("Enter a prompt first.", "warn"); return; }
      state.fusionPrompt = text;
      state.fusionCount = Number(countSel.value);
      btn.disabled = true;
      const orig = btn.textContent;
      btn.textContent = "Synthesizing…";
      try {
        const res = await api("/admin/api/fusion", {
          method: "POST",
          body: JSON.stringify({ prompt: text, max_models: Number(countSel.value) }),
        });
        outWrap.replaceChildren();
        const synth = document.createElement("div");
        synth.className = "snippet-card";
        const sHead = document.createElement("strong");
        sHead.textContent = res.ok ? `Synthesized Answer (${res.succeeded_count}/${res.panel_count} models · Judge: ${res.judge_model})` : (res.error || "Fusion failed");
        const sBody = document.createElement("pre");
        sBody.className = "doctor-pre";
        sBody.textContent = res.synthesized || res.error || "";
        synth.append(sHead, sBody);
        outWrap.appendChild(synth);
        const grid = document.createElement("div");
        grid.className = "client-guide-grid";
        (res.drafts || []).forEach((d) => {
          const dc = document.createElement("div");
          dc.className = "client-guide-card";
          const top = document.createElement("strong");
          top.textContent = `${d.model} · ${d.latency_ms}ms · ${d.ok ? "OK" : "ERR"}`;
          const pre = document.createElement("pre");
          pre.className = "snippet-pre";
          pre.textContent = d.ok ? d.text : (d.error || "Failed");
          dc.append(top, pre);
          grid.appendChild(dc);
        });
        outWrap.appendChild(grid);
      } catch (err) {
        showMessage(`Fusion failed: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }, "primary-button");
    bar.append(countSel, runBtn);
    card.append(promptInput, bar, outWrap);
    root.appendChild(card);
  }
}

/* ==================== Dedicated Auto-Start & Background View ==================== */
async function refreshAutostartView() {
  const root = byId("autostartRoot");
  if (!root) return;
  try {
    const [autostart, claudeCmds] = await Promise.all([
      api("/admin/api/autostart"),
      api("/admin/api/integrations/claude-commands").catch(() => null),
    ]);
    state.autostartInfo = autostart;
    if (claudeCmds) state.claudeCmdInfo = claudeCmds;
  } catch (error) {
    root.replaceChildren();
    const err = document.createElement("div");
    err.className = "panel-card";
    err.textContent = `Could not load Auto-Start status: ${error.message}`;
    root.appendChild(err);
    return;
  }
  renderAutostartView();
}

function renderAutostartView() {
  const root = byId("autostartRoot");
  if (!root) return;
  root.replaceChildren();

  const info = state.autostartInfo || {};
  const cmdInfo = state.claudeCmdInfo || {};

  const topTabs = document.createElement("div");
  topTabs.className = "view-subnav";
  topTabs.setAttribute("role", "tablist");
  topTabs.setAttribute("aria-label", "Auto-Start categories");
  [
    ["daemon", "Daemon & Login Startup"],
    ["shims", `PATH & Harness Shims (${(info.installed_shims || []).length})`],
    ["commands", "Slash Commands & MCP"],
  ].forEach(([tid, label]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "tab";
    btn.className = `subnav-tab${state.autostartTab === tid ? " active" : ""}`;
    btn.setAttribute("aria-selected", state.autostartTab === tid ? "true" : "false");
    btn.textContent = label;
    btn.addEventListener("click", () => {
      state.autostartTab = tid;
      renderAutostartView();
    });
    topTabs.appendChild(btn);
  });
  root.appendChild(topTabs);

  const metrics = document.createElement("div");
  metrics.className = "metric-grid";
  [
    {
      label: "Daemon Status",
      value: info.server_running ? `Running · PID ${info.server_pid || "live"}` : "Offline",
      sub: info.server_url || window.location.origin,
      tone: info.server_running ? "ok" : "warn",
    },
    {
      label: "OS Login Auto-Start",
      value: info.login_entry_configured ? "Registered & Active" : (info.autostart_on_login ? "Enabled" : "Off"),
      sub: info.login_target || "Start automatically on Windows login without a console window",
      tone: info.login_entry_configured ? "ok" : "muted",
    },
    {
      label: "User PATH Shims",
      value: info.shims_in_user_path ? "In User PATH" : (info.shims_in_path ? "Process PATH Only" : "Missing from PATH"),
      sub: `${(info.installed_shims || []).length} harnesses auto-start when invoked`,
      tone: info.shims_in_user_path ? "ok" : "warn",
    },
    {
      label: "Silent Engine",
      value: info.pythonw_available ? "pythonw GUI Mode" : "VBS / Detached",
      sub: `Mode: ${(info.background_mode || "silent").toUpperCase()} · Zero flash on login`,
      tone: "ok",
    },
  ].forEach((m) => {
    const card = document.createElement("div");
    card.className = `metric-card tone-${m.tone}`;
    card.innerHTML = `<div class="metric-label">${m.label}</div><div class="metric-value">${m.value}</div><div class="metric-sub">${m.sub}</div>`;
    metrics.appendChild(card);
  });
  root.appendChild(metrics);

  if (state.autostartTab === "daemon") {
    const launchCard = document.createElement("section");
    launchCard.className = "panel-card";
    const launchHead = document.createElement("div");
    launchHead.className = "panel-card-header";
    launchHead.innerHTML = "<div><h3>Background Mode & Instant Controls</h3><p class='field-description'>Choose how Uni-Claude launches automatically at login or when triggered by CLI shims — completely silent or in your system tray.</p></div>";
    const launchBtns = document.createElement("div");
    launchBtns.className = "button-row";
    launchBtns.append(
      authButton("Launch Silent Daemon", async () => {
        try {
          const res = await api("/admin/api/autostart/launch", { method: "POST", body: JSON.stringify({ mode: "silent" }) });
          if (res.status) state.autostartInfo = res.status;
          renderAutostartView();
          showMessage(res.launched ? `Silent background launcher invoked (PID ${res.pid}).` : "Already running.", "ok");
        } catch (error) {
          showMessage(`Launch failed: ${error.message}`, "error");
        }
      }, "secondary-button"),
      authButton("Open System Tray App", async () => {
        try {
          const res = await api("/admin/api/autostart/launch", { method: "POST", body: JSON.stringify({ mode: "tray" }) });
          if (res.status) state.autostartInfo = res.status;
          renderAutostartView();
          showMessage(res.launched ? `System tray launched silently (PID ${res.pid}).` : "Could not launch tray.", "ok");
        } catch (error) {
          showMessage(`Tray launch failed: ${error.message}`, "error");
        }
      }, "primary-button"),
      authButton("Refresh", () => void refreshAutostartView(), "ghost-button"),
    );
    launchHead.appendChild(launchBtns);

    const modeGrid = document.createElement("div");
    modeGrid.className = "autostart-mode-grid";
    [
      {
        id: "silent",
        title: "Silent Background (No Window)",
        desc: "Uses pythonw.exe / hidden VBS so Uni-Claude runs cleanly with zero terminal or taskbar clutter.",
      },
      {
        id: "tray",
        title: "System Tray Companion",
        desc: "Runs the desktop notification tray icon with quick model menu, status, and zero console window.",
      },
      {
        id: "terminal",
        title: "Visible Console Window",
        desc: "Opens an interactive terminal console showing live request logs.",
      },
    ].forEach((m) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `autostart-mode-card${(info.background_mode || "silent") === m.id ? " active" : ""}`;
      const strong = document.createElement("strong");
      strong.textContent = m.title;
      const span = document.createElement("span");
      span.textContent = m.desc;
      card.append(strong, span);
      card.addEventListener("click", async () => {
        try {
          state.autostartInfo = await api("/admin/api/autostart", {
            method: "POST",
            body: JSON.stringify({ values: { background_mode: m.id } }),
          });
          renderAutostartView();
          showMessage(`Background mode switched to ${m.title}.`, "ok");
        } catch (error) {
          showMessage(`Failed: ${error.message}`, "error");
        }
      });
      modeGrid.appendChild(card);
    });

    const toggleRow = document.createElement("div");
    toggleRow.className = "button-row";
    toggleRow.append(
      authButton(
        info.autostart_on_login ? "Login Auto-Start: ON" : "Login Auto-Start: OFF",
        async () => {
          const next = !info.autostart_on_login;
          try {
            state.autostartInfo = await api("/admin/api/autostart", {
              method: "POST",
              body: JSON.stringify({ values: { autostart_on_login: next } }),
            });
            renderAutostartView();
            showMessage(`Login auto-start ${next ? "registered" : "removed"}.`, "ok");
          } catch (error) {
            showMessage(`Failed: ${error.message}`, "error");
          }
        },
        info.autostart_on_login ? "primary-button" : "secondary-button",
      ),
      authButton(
        info.proxy_inline_commands !== false ? "Zero-Token /uni-* Fast-Path: ON" : "Zero-Token /uni-* Fast-Path: OFF",
        async () => {
          const next = info.proxy_inline_commands === false;
          try {
            state.autostartInfo = await api("/admin/api/autostart", {
              method: "POST",
              body: JSON.stringify({ values: { proxy_inline_commands: next } }),
            });
            renderAutostartView();
            showMessage(`Zero-token /uni-* proxy interception ${next ? "enabled" : "disabled"}.`, "ok");
          } catch (error) {
            showMessage(`Failed: ${error.message}`, "error");
          }
        },
        info.proxy_inline_commands !== false ? "secondary-button" : "ghost-button",
      ),
    );
    launchCard.append(launchHead, modeGrid, toggleRow);
    root.appendChild(launchCard);
  } else if (state.autostartTab === "shims") {
    const pathCard = document.createElement("section");
    pathCard.className = "panel-card";
    const pathHead = document.createElement("div");
    pathHead.className = "panel-card-header";
    pathHead.innerHTML = "<div><h3>PATH &amp; Automatic Harness Interception</h3><p class='field-description'>When shims are on your User PATH, running any toggled command (such as <code>claude</code> or <code>codex</code>) automatically starts Uni-Claude silently in the background before forwarding your session.</p></div>";
    pathCard.appendChild(pathHead);

    const pathBanner = document.createElement("div");
    pathBanner.className = `path-banner ${info.shims_in_user_path ? "ready" : "warn"}`;
    const bannerCopy = document.createElement("div");
    const bannerTitle = document.createElement("strong");
    bannerTitle.textContent = info.shims_in_user_path
      ? "Shims directory is registered at the front of your Windows User PATH"
      : "Shims directory is NOT registered in your Windows User PATH yet";
    const bannerSub = document.createElement("p");
    bannerSub.className = "field-description";
    bannerSub.textContent = info.shims_dir || "~/.uni-claude/shims";
    bannerCopy.append(bannerTitle, bannerSub);

    const bannerBtns = document.createElement("div");
    bannerBtns.className = "button-row";
    bannerBtns.append(
      authButton(info.shims_in_user_path ? "Re-sync User PATH" : "Add Shims to User PATH", async () => {
        try {
          state.autostartInfo = await api("/admin/api/autostart", {
            method: "POST",
            body: JSON.stringify({ values: { ensure_path: true } }),
          });
          renderAutostartView();
          showMessage("Added Uni-Claude shims to User PATH. Open a new terminal to use immediately.", "ok");
        } catch (error) {
          showMessage(`Could not update PATH: ${error.message}`, "error");
        }
      }, "primary-button"),
      authButton("Remove from PATH", async () => {
        try {
          state.autostartInfo = await api("/admin/api/autostart", {
            method: "POST",
            body: JSON.stringify({ values: { remove_path: true } }),
          });
          renderAutostartView();
          showMessage("Removed Uni-Claude shims from User PATH.", "ok");
        } catch (error) {
          showMessage(`Could not remove PATH: ${error.message}`, "error");
        }
      }, "secondary-button"),
      authButton("Copy PS Command", (btn) => {
        const snippet = `$env:PATH = "${info.shims_dir || ""};$env:PATH"`;
        void copyTextWithNotice(snippet, "Copied PowerShell PATH snippet.", btn);
      }, "ghost-button"),
    );
    pathBanner.append(bannerCopy, bannerBtns);
    pathCard.appendChild(pathBanner);

    const bulkRow = document.createElement("div");
    bulkRow.className = "button-row";
    const bins = info.harness_bins || {};
    const detectedNames = Object.keys(bins).filter((h) => !!bins[h]);
    bulkRow.append(
      authButton(`Enable Detected Harnesses (${detectedNames.length})`, async () => {
        const patch = {};
        detectedNames.forEach((h) => { patch[h] = true; });
        try {
          state.autostartInfo = await api("/admin/api/autostart", {
            method: "POST",
            body: JSON.stringify({ values: { harnesses: patch, ensure_path: true } }),
          });
          renderAutostartView();
          showMessage(`Enabled targeted auto-start for ${detectedNames.length} detected harnesses.`, "ok");
        } catch (error) {
          showMessage(`Failed: ${error.message}`, "error");
        }
      }, "secondary-button"),
      authButton("Disable All Shims", async () => {
        const patch = {};
        Object.keys(info.harnesses || {}).forEach((h) => { patch[h] = false; });
        try {
          state.autostartInfo = await api("/admin/api/autostart", {
            method: "POST",
            body: JSON.stringify({ values: { harnesses: patch } }),
          });
          renderAutostartView();
          showMessage("Disabled all targeted harness shims.", "ok");
        } catch (error) {
          showMessage(`Failed: ${error.message}`, "error");
        }
      }, "ghost-button"),
    );
    pathCard.appendChild(bulkRow);

    const shimGrid = document.createElement("div");
    shimGrid.className = "harness-shim-grid";
    Object.entries(info.harnesses || {}).forEach(([hid, enabled]) => {
      const card = document.createElement("div");
      card.className = `harness-shim-card${enabled ? " active" : ""}`;
      card.dataset.shimHarness = hid;
      const meta = document.createElement("div");
      meta.className = "harness-shim-meta";
      const name = document.createElement("strong");
      name.textContent = hid;
      const binPath = document.createElement("code");
      binPath.textContent = bins[hid] || "Not detected on PATH";
      binPath.title = bins[hid] || "Not detected on PATH";
      meta.append(name, binPath);
      const toggleBtn = authButton(
        enabled ? "AUTO: ON" : "OFF",
        async () => {
          try {
            state.autostartInfo = await api("/admin/api/autostart", {
              method: "POST",
              body: JSON.stringify({ values: { harnesses: { [hid]: !enabled }, ensure_path: !enabled } }),
            });
            renderAutostartView();
            showMessage(`${hid} targeted auto-start ${!enabled ? "enabled" : "disabled"}.`, "ok");
          } catch (error) {
            showMessage(`Toggle failed: ${error.message}`, "error");
          }
        },
        enabled ? "primary-button smart-chip-btn" : "secondary-button smart-chip-btn",
      );
      card.append(meta, toggleBtn);
      shimGrid.appendChild(card);
    });
    pathCard.appendChild(shimGrid);
    root.appendChild(pathCard);
  } else {
    const cmdCard = document.createElement("section");
    cmdCard.className = "panel-card";
    const cmdHead = document.createElement("div");
    cmdHead.className = "panel-card-header";
    const cmdMeta = document.createElement("div");
    const cmdTitle = document.createElement("h3");
    cmdTitle.textContent = "Native Claude Slash Commands & MCP Server";
    const cmdDesc = document.createElement("p");
    cmdDesc.className = "field-description";
    cmdDesc.textContent = cmdInfo.commands_installed
      ? `Installed ${cmdInfo.installed_count}/${cmdInfo.total_count} commands (/uni-model, /um, /uq, /us, /uh) + MCP (${cmdInfo.claude_code_mcp_connected ? "Claude Code connected" : "ready"}).`
      : "Install /uni-model, /um, /uq, /us, /uni-alias, /uni-quota directly inside Claude Code & register Uni-Claude MCP tools.";
    cmdMeta.append(cmdTitle, cmdDesc);
    const cmdBtns = document.createElement("div");
    cmdBtns.className = "button-row";
    cmdBtns.append(
      authButton(cmdInfo.commands_installed ? "Reinstall Commands & MCP" : "Install Commands & MCP", async () => {
        try {
          await api("/admin/api/integrations/claude-commands/install", { method: "POST", body: "{}" });
          await refreshAutostartView();
          showMessage("Installed Claude slash commands and MCP registration.", "ok");
        } catch (error) {
          showMessage(`Install failed: ${error.message}`, "error");
        }
      }, "primary-button"),
      authButton("Uninstall", async () => {
        try {
          await api("/admin/api/integrations/claude-commands/uninstall", { method: "POST", body: "{}" });
          await refreshAutostartView();
          showMessage("Removed Uni-Claude slash command files and MCP hook.", "ok");
        } catch (error) {
          showMessage(`Uninstall failed: ${error.message}`, "error");
        }
      }, "secondary-button"),
    );
    cmdHead.append(cmdMeta, cmdBtns);
    cmdCard.appendChild(cmdHead);
    root.appendChild(cmdCard);
  }
}

/* ==================== Overview Dashboard ==================== */
async function refreshOverview() {
  const root = byId("overviewRoot");
  if (!root) return;
  try {
    const [diag, routing] = await Promise.all([
      api("/admin/api/diagnostics/summary"),
      api("/admin/api/routing/health").catch(() => null),
    ]);
    state.diagnostics = diag;
    state.routingHealth = routing;
  } catch (error) {
    showMessage(`Could not load overview: ${error.message}`, "error");
  }
  renderOverview();
}

function ucConfirm({
  title = "Confirm Action",
  message = "",
  confirmLabel = "Confirm",
  danger = false,
} = {}) {
  const dlg = byId("ucConfirmDialog");
  if (!dlg) return Promise.resolve(true);
  byId("ucConfirmTitle").textContent = title;
  byId("ucConfirmDescription").textContent = message;
  const accept = byId("ucConfirmAccept");
  const cancel = byId("ucConfirmCancel");
  const close = byId("ucConfirmClose");
  accept.textContent = confirmLabel;
  accept.className = danger ? "danger-button" : "primary-button";
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      dlg.removeEventListener("close", onClose);
      accept.removeEventListener("click", onAccept);
      cancel.removeEventListener("click", onCancel);
      close.removeEventListener("click", onCancel);
      dlg.removeEventListener("click", onBackdrop);
      if (dlg.open) dlg.close();
      resolve(result);
    };
    const onAccept = () => finish(true);
    const onCancel = () => finish(false);
    const onClose = () => finish(false);
    const onBackdrop = (ev) => {
      if (ev.target === dlg) finish(false);
    };
    dlg.addEventListener("close", onClose);
    accept.addEventListener("click", onAccept);
    cancel.addEventListener("click", onCancel);
    close.addEventListener("click", onCancel);
    dlg.addEventListener("click", onBackdrop);
    if (!dlg.open) dlg.showModal();
    cancel.focus();
  });
}

function createSubnavBar(tabs, activeId, onSelect) {
  const bar = document.createElement("div");
  bar.className = "view-subnav";
  bar.setAttribute("role", "tablist");
  tabs.forEach(([id, label]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "tab";
    btn.className = `subnav-tab${activeId === id ? " active" : ""}`;
    btn.setAttribute("aria-selected", activeId === id ? "true" : "false");
    btn.textContent = label;
    btn.addEventListener("click", () => onSelect(id));
    bar.appendChild(btn);
  });
  return bar;
}

function renderOverview() {
  const root = byId("overviewRoot");
  if (!root) return;
  root.replaceChildren();
  const d = state.diagnostics;
  if (!d) {
    const loading = document.createElement("div");
    loading.className = "panel-card";
    loading.textContent = "Loading runtime summary…";
    root.appendChild(loading);
    return;
  }

  root.appendChild(
    createSubnavBar(
      [
        ["summary", "Live Summary"],
        ["commands", "Command Center & Route Check"],
      ],
      state.overviewTab,
      (tabId) => {
        state.overviewTab = tabId;
        renderOverview();
      },
    ),
  );

  if (state.overviewTab === "commands") {
    const cmdCard = document.createElement("section");
    cmdCard.className = "panel-card";
    cmdCard.innerHTML = '<div class="panel-card-header"><div><h3>Uni-Claude Command Center</h3><p class="field-description">Execute real slash commands against your live proxy configuration and inspect outputs instantly.</p></div></div>';
    const quickBar = document.createElement("div");
    quickBar.className = "button-row";
    [
      ["/uni-status", "Status"],
      ["/uni-models", "Models"],
      ["/uni-quota", "Quota"],
      ["/uni-doctor", "Doctor"],
      ["/uni-version", "Version"],
    ].forEach(([cmd, lbl]) => {
      quickBar.appendChild(
        authButton(`${lbl} (${cmd})`, async () => {
          try {
            const res = await api("/admin/api/commands/execute", {
              method: "POST",
              body: JSON.stringify({ command: cmd, interface: "panel" }),
            });
            state.commandRunnerOutput = res.markdown || res.title || "OK";
            renderOverview();
          } catch (error) {
            state.commandRunnerOutput = `Error: ${error.message}`;
            renderOverview();
          }
        }, "secondary-button"),
      );
    });
    const runRow = document.createElement("div");
    runRow.className = "route-tester-bar";
    const cmdInput = window.UcFormControls.configure(document.createElement("input"));
    cmdInput.type = "text";
    cmdInput.placeholder = "/uni-model claude-sonnet-4-5  or  /uni-alias list";
    const runBtn = authButton("Run Command", async () => {
      const cmd = cmdInput.value.trim() || "/uni-status";
      try {
        const res = await api("/admin/api/commands/execute", {
          method: "POST",
          body: JSON.stringify({ command: cmd, interface: "panel" }),
        });
        state.commandRunnerOutput = res.markdown || res.title || "OK";
        if (res.mutated) await load({ providersOnly: true });
        renderOverview();
      } catch (error) {
        state.commandRunnerOutput = `Error: ${error.message}`;
        renderOverview();
      }
    }, "primary-button");
    cmdInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        runBtn.click();
      }
    });
    runRow.append(cmdInput, runBtn);
    const outPre = document.createElement("pre");
    outPre.className = "doctor-pre";
    outPre.textContent = state.commandRunnerOutput || "Pick a quick command above or type any /uni-* command.";
    cmdCard.append(quickBar, runRow, outPre);
    root.appendChild(cmdCard);
    return;
  }

  const metrics = document.createElement("div");
  metrics.className = "metrics-grid";
  const cards = [
    ["Status", d.status === "running" ? "Online" : "Stopping", `v${d.version} · PID ${d.pid}`, '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke-linecap="round"/>'],
    ["Uptime", formatUptime(d.uptime_seconds), `Generation #${d.generation_id ?? 1}`, '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2" stroke-linecap="round"/>'],
    ["Default Model", d.model || "—", `Provider: ${d.provider || "—"}`, '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/>'],
    ["Providers", `${d.providers_configured} / ${d.providers_total}`, `${d.custom_providers} custom · ${d.cached_models_total ?? 0} models`, '<path d="M4 7h16M4 12h16M4 17h10" stroke-linecap="round"/>'],
    ["Active Requests", String(d.active_leases ?? 0), `${(d.active_episodes || []).length} recovery episode(s)`, '<path d="M3 12h4l3-8 4 16 3-8h4" stroke-linecap="round" stroke-linejoin="round"/>'],
  ];
  cards.forEach(([label, value, sub, iconSvg]) => {
    const card = document.createElement("article");
    card.className = "metric-card";
    const top = document.createElement("div");
    top.className = "metric-card-top";
    const l = document.createElement("span");
    l.className = "metric-label";
    l.textContent = label;
    const icon = document.createElement("span");
    icon.className = `metric-icon${label === "Status" && d.status === "running" ? " ok" : ""}`;
    icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${iconSvg}</svg>`;
    top.append(l, icon);
    const v = document.createElement("strong");
    v.className = "metric-value";
    v.textContent = value;
    const s = document.createElement("span");
    s.className = "metric-sub";
    s.textContent = sub;
    card.append(top, v, s);
    metrics.appendChild(card);
  });
  root.appendChild(metrics);

  const connectionCard = document.createElement("section");
  connectionCard.className = "panel-card";
  const connHead = document.createElement("div");
  connHead.className = "panel-card-header";
  const connTitle = document.createElement("h3");
  connTitle.textContent = "Endpoints & Quick Actions";
  connHead.appendChild(connTitle);

  const proxyUrl = window.location.origin;
  const kvList = document.createElement("div");
  kvList.className = "inline-kv-list";
  [
    ["Proxy Base URL", proxyUrl],
    ["Anthropic Messages", `${proxyUrl}/v1/messages`],
    ["OpenAI Responses / Chat", `${proxyUrl}/v1/responses`],
    ["Config File", d.paths?.config || ""],
    ["Database", d.paths?.database || ""],
  ].forEach(([k, val]) => {
    const row = document.createElement("div");
    row.className = "inline-kv-row";
    const left = document.createElement("span");
    left.textContent = k;
    const right = document.createElement("code");
    right.textContent = val;
    const copyBtn = authButton("Copy", (btn) => void copyTextWithNotice(val, `${k} copied.`, btn), "ghost-button");
    row.append(left, right, copyBtn);
    kvList.appendChild(row);
  });

  const actionRow = document.createElement("div");
  actionRow.className = "button-row";
  actionRow.append(
    authButton("Refresh Overview", () => void refreshOverview(), "secondary-button"),
    authButton("Refresh All Models", (btn) => void refreshModelOptions(btn), "secondary-button"),
    authButton("View Logs", () => navigateToView("logs"), "secondary-button"),
    authButton("Restart Server", () => void triggerServerRestart(), "primary-button"),
    authButton("Stop Server", () => void triggerServerStop(), "danger-button"),
  );

  connectionCard.append(connHead, kvList, actionRow);
  root.appendChild(connectionCard);

  const rh = state.routingHealth;
  if (rh) {
    const smartCard = document.createElement("section");
    smartCard.className = "panel-card";
    const smartHead = document.createElement("div");
    smartHead.className = "panel-card-header";
    const smartTitle = document.createElement("h3");
    smartTitle.textContent = "Smart Key & Model Failover Pool";
    const smartBadges = document.createElement("div");
    smartBadges.className = "routing-meta-pills";
    const rotBadge = document.createElement("span");
    rotBadge.className = `badge${rh.auto_key_rotation ? " ok" : ""}`;
    rotBadge.textContent = `Key Rotation: ${rh.auto_key_rotation ? "ON" : "OFF"}`;
    const xBadge = document.createElement("span");
    xBadge.className = `badge${rh.cross_provider_failover ? " ok" : ""}`;
    xBadge.textContent = `Cross-Provider: ${rh.cross_provider_failover ? "ON" : "OFF"}`;
    smartBadges.append(rotBadge, xBadge);
    smartHead.append(smartTitle, smartBadges);
    smartCard.appendChild(smartHead);

    const strategyBar = document.createElement("div");
    strategyBar.className = "filter-chips";
    [
      ["balanced", "Balanced"],
      ["quality_first", "Quality First"],
      ["headroom_first", "Headroom First"],
      ["free_first", "Free First"],
    ].forEach(([sid, slabel]) => {
      const active = (rh.strategy || "balanced") === sid;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-chip${active ? " active" : ""}`;
      chip.dataset.strategy = sid;
      chip.textContent = slabel;
      chip.addEventListener("click", async () => {
        try {
          await api("/admin/api/config/apply", {
            method: "POST",
            body: JSON.stringify({ values: { SMART_ROUTING_STRATEGY: sid } }),
          });
          state.routingHealth = await api("/admin/api/routing/health");
          renderOverview();
          showMessage(`Routing strategy switched to ${slabel}.`, "ok");
        } catch (error) {
          showMessage(`Could not switch strategy: ${error.message}`, "error");
        }
      });
      strategyBar.appendChild(chip);
    });
    smartCard.appendChild(strategyBar);

    const chain = Array.isArray(rh.active_route_chain) ? rh.active_route_chain : [];
    if (chain.length) {
      const chainList = document.createElement("div");
      chainList.className = "routing-chain-list";
      chain.slice(0, 6).forEach((hop) => {
        const row = document.createElement("div");
        row.className = "routing-chain-row";
        const main = document.createElement("div");
        main.className = "routing-chain-main";
        const rank = document.createElement("span");
        rank.className = "routing-rank-badge";
        rank.textContent = `#${hop.rank}`;
        const label = document.createElement("code");
        label.textContent = `${hop.ref} · Key #${hop.api_key_number}`;
        main.append(rank, label);

        const right = document.createElement("div");
        right.className = "routing-chain-right";
        const pct = Math.max(0, Math.min(100, Number(hop.headroom_pct ?? 100)));
        const meter = document.createElement("div");
        meter.className = "headroom-bar";
        meter.title = `${pct}% headroom`;
        const fill = document.createElement("span");
        fill.style.width = `${pct}%`;
        fill.className = pct >= 70 ? "high" : pct >= 35 ? "mid" : "low";
        meter.appendChild(fill);
        const pills = document.createElement("div");
        pills.className = "routing-meta-pills";
        pills.textContent = `${pct}% · Tier ${hop.quality_score}`;
        right.append(meter, pills);
        row.append(main, right);
        chainList.appendChild(row);
      });
      smartCard.appendChild(chainList);
    }

    const smartActions = document.createElement("div");
    smartActions.className = "button-row";
    smartActions.append(
      authButton("Configure Strategy", () => navigateToView("model_config"), "secondary-button"),
      authButton("Reset Cooldowns", async () => {
        try {
          state.routingHealth = await api("/admin/api/routing/reset-health", { method: "POST", body: "{}" });
          renderOverview();
          showMessage("Key cooldowns and circuit breakers cleared.", "ok");
        } catch (error) {
          showMessage(`Could not reset cooldowns: ${error.message}`, "error");
        }
      }, "ghost-button"),
    );
    smartCard.appendChild(smartActions);
    root.appendChild(smartCard);
  }
}

/* ==================== Pooled Quota & Ecosystem Hub ==================== */
function formatTokenShort(num) {
  const n = Number(num || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

async function refreshQuotaView(syncNow = false) {
  const root = byId("quotaRoot");
  if (!root) return;
  try {
    const [quota, eco] = await Promise.all([
      api(syncNow ? "/admin/api/quota/sync" : "/admin/api/quota", { method: syncNow ? "POST" : "GET" }),
      api("/admin/api/ecosystem").catch(() => null),
    ]);
    state.quotaData = quota;
    if (eco) state.ecosystem = eco;
  } catch (error) {
    showMessage(`Could not load quota dashboard: ${error.message}`, "error");
  }
  renderQuotaView();
}

function renderQuotaView() {
  const root = byId("quotaRoot");
  if (!root) return;
  root.replaceChildren();
  const q = state.quotaData;
  const eco = state.ecosystem || {};
  if (!q) {
    const loading = document.createElement("div");
    loading.className = "panel-card";
    loading.textContent = "Loading pooled quota & usage analytics…";
    root.appendChild(loading);
    return;
  }

  root.appendChild(
    createSubnavBar(
      [
        ["all", "All Analytics"],
        ["providers", "Provider Breakdown"],
        ["aliases", "Aliases & Routing Profiles"],
      ],
      state.quotaTab,
      (tabId) => {
        state.quotaTab = tabId;
        renderQuotaView();
      },
    ),
  );
  const showAllQuota = state.quotaTab === "all";

  const s = q.summary || {};
  const pct = Math.max(0, Math.min(100, Number(
    s.total_limit_usd > 0 ? Math.max(0, 100 - (s.quota_usage_pct || 0)) : (s.pooled_headroom_pct ?? 100)
  )));
  const radius = 38;
  const circum = 2 * Math.PI * radius;
  const offset = circum - (pct / 100) * circum;

  const hero = document.createElement("section");
  hero.className = "panel-card quota-hero-card";
  const heroHead = document.createElement("div");
  heroHead.className = "panel-card-header";
  const heroTitle = document.createElement("div");
  heroTitle.innerHTML = '<h3>Unified Pooled Quota & Usage</h3><p class="field-description">Aggregated across configured providers & API keys without double-counting shared accounts.</p>';
  const heroBtns = document.createElement("div");
  heroBtns.className = "button-row";
  heroBtns.append(
    authButton("Refresh", () => void refreshQuotaView(false), "secondary-button"),
    authButton("Sync Official Balances", () => void refreshQuotaView(true), "primary-button"),
  );
  heroHead.append(heroTitle, heroBtns);

  const heroBody = document.createElement("div");
  heroBody.className = "quota-hero-body";
  const ringWrap = document.createElement("div");
  ringWrap.className = "quota-ring-wrap";
  ringWrap.innerHTML = `<svg class="quota-ring-svg" viewBox="0 0 96 96" aria-hidden="true"><circle class="quota-ring-bg" cx="48" cy="48" r="${radius}"/><circle class="quota-ring-fill" cx="48" cy="48" r="${radius}" stroke-dasharray="${circum.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/></svg><div class="quota-ring-label"><strong>${Math.round(pct)}%</strong><span>${s.total_limit_usd > 0 ? "Credits left" : "Headroom"}</span></div>`;

  const statGrid = document.createElement("div");
  statGrid.className = "metrics-grid quota-stat-grid";
  const verifiedBal = s.total_remaining_usd != null
    ? `$${Number(s.total_remaining_usd).toFixed(4)} / $${Number(s.total_limit_usd).toFixed(4)}`
    : "No USD balance API";
  [
    ["Verified Credits", verifiedBal, s.measurable_usd_providers ? `${s.measurable_usd_providers} verified provider(s)` : "Uses live headers + token tracking"],
    ["Requests", String(s.total_requests || 0), `${s.failed_requests || 0} failed`],
    ["Total Tokens", `${formatTokenShort(s.total_input_tokens)} in / ${formatTokenShort(s.total_output_tokens)} out`, `${s.configured_keys_total || 0} configured key(s)`],
    ["Estimated Cost", `$${Number(s.estimated_cost_usd || 0).toFixed(4)}`, "Estimated from token rates"],
  ].forEach(([lbl, val, sub]) => {
    const mc = document.createElement("article");
    mc.className = "metric-card";
    mc.innerHTML = `<span class="metric-label">${lbl}</span><strong class="metric-value">${val}</strong><span class="metric-sub">${sub}</span>`;
    statGrid.appendChild(mc);
  });
  heroBody.append(ringWrap, statGrid);
  hero.append(heroHead, heroBody);
  if (showAllQuota) {
    root.appendChild(hero);
  }

  // Provider breakdown cards
  const provSection = document.createElement("section");
  provSection.className = "panel-card";
  provSection.innerHTML = '<div class="panel-card-header"><h3>Provider Breakdown</h3></div>';
  const provGrid = document.createElement("div");
  provGrid.className = "harness-grid";
  (q.providers || []).forEach((p) => {
    const card = document.createElement("div");
    card.className = "harness-card";
    const hTop = document.createElement("div");
    hTop.className = "harness-card-top";
    const nameEl = document.createElement("div");
    const stTitle = document.createElement("strong");
    stTitle.textContent = providerDisplayName(p.provider_id);
    const subEl = document.createElement("span");
    subEl.className = "field-description";
    subEl.textContent = `${p.configured_keys} key(s) · ${p.requests} req · $${Number(p.estimated_cost_usd || 0).toFixed(4)} est`;
    nameEl.append(stTitle, subEl);
    const badge = document.createElement("span");
    badge.className = `harness-badge ${p.status === "healthy" ? "ready" : p.status === "degraded" ? "warn" : "muted"}`;
    badge.textContent = p.quota_source === "provider_api" && p.remaining_usd != null
      ? `$${Number(p.remaining_usd).toFixed(2)} left`
      : `${p.headroom_pct}% (${p.quota_source === "rate_limit_headers" ? "headers" : "est"})`;
    hTop.append(nameEl, badge);

    const bar = document.createElement("div");
    bar.className = "headroom-bar full";
    const fill = document.createElement("span");
    const hp = Math.max(0, Math.min(100, Number(p.headroom_pct ?? 100)));
    fill.style.width = `${hp}%`;
    fill.className = hp >= 70 ? "high" : hp >= 35 ? "mid" : "low";
    bar.appendChild(fill);
    card.append(hTop, bar);
    provGrid.appendChild(card);
  });
  provSection.appendChild(provGrid);
  if (showAllQuota || state.quotaTab === "providers") {
    root.appendChild(provSection);
  }

  // Daily trend chart + Model Alias & Profile manager side by side
  const daily = Array.isArray(q.daily) ? q.daily.slice(-14) : [];
  if (daily.length && (showAllQuota || state.quotaTab === "providers")) {
    const chartCard = document.createElement("section");
    chartCard.className = "panel-card";
    chartCard.innerHTML = '<div class="panel-card-header"><h3>Daily Request & Token Activity</h3></div>';
    const maxReq = Math.max(1, ...daily.map((d) => Number(d.requests || 0)));
    const barsWrap = document.createElement("div");
    barsWrap.className = "daily-bars";
    daily.forEach((d) => {
      const col = document.createElement("div");
      col.className = "daily-bar-col";
      col.title = `${d.date}: ${d.requests} req, ${formatTokenShort((d.input_tokens || 0) + (d.output_tokens || 0))} tokens`;
      const bar = document.createElement("span");
      bar.className = "daily-bar-fill";
      bar.style.height = `${Math.max(8, Math.round((Number(d.requests || 0) / maxReq) * 100))}%`;
      const lbl = document.createElement("small");
      lbl.textContent = String(d.date || "").slice(5);
      col.append(bar, lbl);
      barsWrap.appendChild(col);
    });
    chartCard.appendChild(barsWrap);
    root.appendChild(chartCard);
  }

  // Model Aliases, Profiles & Intelligent Alerts card
  const aliasCard = document.createElement("section");
  aliasCard.className = "panel-card";
  const aliasHead = document.createElement("div");
  aliasHead.className = "panel-card-header";
  aliasHead.innerHTML = '<h3>Model Aliases, Routing Profile & Alerts</h3>';
  const profRow = document.createElement("div");
  profRow.className = "filter-chips";
  [["fast", "FAST"], ["smart", "SMART"], ["balanced", "BALANCED"], ["economy", "ECONOMY"], ["custom", "CUSTOM"]].forEach(([pid, plbl]) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `filter-chip${(eco.routing_profile || "balanced") === pid ? " active" : ""}`;
    chip.textContent = plbl;
    chip.addEventListener("click", async () => {
      try {
        await api("/admin/api/commands/execute", {
          method: "POST",
          body: JSON.stringify({ command: `/uni-profile ${pid}`, interface: "panel" }),
        });
        await refreshQuotaView(false);
        showMessage(`Routing profile set to ${plbl}.`, "ok");
      } catch (error) {
        showMessage(`Failed: ${error.message}`, "error");
      }
    });
    profRow.appendChild(chip);
  });
  aliasCard.append(aliasHead, profRow);

  const addRow = document.createElement("div");
  addRow.className = "smart-key-row";
  const aNameInput = window.UcFormControls.configure(document.createElement("input"));
  aNameInput.type = "text";
  aNameInput.placeholder = "Alias name (e.g. coding, fast)";
  aNameInput.className = "toolbar-input";
  const aTargetInput = window.UcFormControls.configure(document.createElement("input"));
  aTargetInput.type = "text";
  aTargetInput.placeholder = "Target model (e.g. gemini/gemini-3.1-pro-preview)";
  aTargetInput.className = "toolbar-input";
  const aSaveBtn = authButton("Add Alias", async () => {
    const n = aNameInput.value.trim();
    const t = aTargetInput.value.trim();
    if (!n || !t) { showMessage("Enter both alias name and target model.", "warn"); return; }
    try {
      const res = await api("/admin/api/commands/execute", {
        method: "POST",
        body: JSON.stringify({ command: `/uni-alias add ${n} ${t}`, interface: "panel" }),
      });
      showMessage(res.ok ? `Alias '${n}' saved.` : (res.markdown || "Failed"), res.ok ? "ok" : "error");
      if (res.ok) {
        aNameInput.value = "";
        aTargetInput.value = "";
        await refreshQuotaView(false);
      }
    } catch (error) {
      showMessage(`Failed: ${error.message}`, "error");
    }
  }, "primary-button");
  addRow.append(aNameInput, aTargetInput, aSaveBtn);
  aliasCard.appendChild(addRow);

  const aliasEntries = Object.entries(eco.aliases || {});
  if (aliasEntries.length) {
    const list = document.createElement("div");
    list.className = "inline-kv-list";
    aliasEntries.forEach(([k, v]) => {
      const row = document.createElement("div");
      row.className = "inline-kv-row";
      const left = document.createElement("strong");
      left.textContent = k;
      const mid = document.createElement("code");
      mid.textContent = String(v);
      const btns = document.createElement("div");
      btns.className = "button-row";
      btns.append(
        authButton("Use", async () => {
          await api("/admin/api/commands/execute", { method: "POST", body: JSON.stringify({ command: `/uni-model ${k}`, interface: "panel" }) });
          await load({ providersOnly: true });
          showMessage(`Active model switched via '${k}' -> ${v}`, "ok");
        }, "secondary-button"),
        authButton("Remove", async () => {
          await api("/admin/api/commands/execute", { method: "POST", body: JSON.stringify({ command: `/uni-alias remove ${k}`, interface: "panel" }) });
          await refreshQuotaView(false);
        }, "ghost-button"),
      );
      row.append(left, mid, btns);
      list.appendChild(row);
    });
    aliasCard.appendChild(list);
  }
  if (showAllQuota || state.quotaTab === "aliases") {
    root.appendChild(aliasCard);
  }
}

async function triggerServerRestart() {
  const confirmed = await ucConfirm({
    title: "Restart Uni-Claude Server",
    message: "Restarting reloads configuration and reconnects the Admin UI once ready. In-flight requests will drain briefly.",
    confirmLabel: "Restart Server",
  });
  if (!confirmed) return;
  try {
    const res = await api("/admin/api/server/restart", { method: "POST", body: "{}" });
    if (!res.accepted) {
      showMessage(res.message || "Restart unavailable.", "warn");
      return;
    }
    state.restart = {
      restart: { instance_id: res.instance_id, admin_url: res.admin_url },
      warnings: [],
      providersOnly: false,
      providerId: null,
      checks: [],
    };
    await reconnectAfterRestart();
  } catch (error) {
    showMessage(`Could not restart server: ${error.message}`, "error");
  }
}

async function triggerServerStop() {
  const confirmed = await ucConfirm({
    title: "Stop Uni-Claude Server",
    message: "This will shut down the proxy and Admin UI on this port until started again via uni serve.",
    confirmLabel: "Stop Server",
    danger: true,
  });
  if (!confirmed) return;
  try {
    const res = await api("/admin/api/server/stop", { method: "POST", body: "{}" });
    if (!res.accepted) {
      showMessage(res.message || "Stop unavailable.", "warn");
      return;
    }
    showMessage("Uni-Claude server is shutting down.", "warn");
  } catch (error) {
    showMessage(`Could not stop server: ${error.message}`, "error");
  }
}

/* ==================== Diagnostics View ==================== */
async function refreshDiagnosticsView() {
  try {
    const [diag, routing] = await Promise.all([
      api("/admin/api/diagnostics/summary"),
      api("/admin/api/routing/health").catch(() => null),
    ]);
    state.diagnostics = diag;
    if (routing) state.routingHealth = routing;
  } catch (error) {
    showMessage(`Could not load diagnostics: ${error.message}`, "error");
  }
  renderDiagnosticsPanel();
}

function renderDiagnosticsPanel() {
  const panel = byId("diagnosticsPanel");
  if (!panel) return;
  panel.replaceChildren();

  panel.appendChild(
    createSubnavBar(
      [
        ["telemetry", "Telemetry & Key Pool"],
        ["doctor", "Doctor & Connectivity"],
        ["backup", "Backup & Smoke"],
      ],
      state.diagnosticsTab,
      (tabId) => {
        state.diagnosticsTab = tabId;
        renderDiagnosticsPanel();
      },
    ),
  );

  if (state.diagnosticsTab === "doctor") {
    const docCard = document.createElement("section");
    docCard.className = "panel-card";
    const docHead = document.createElement("div");
    docHead.className = "panel-card-header";
    docHead.innerHTML = '<div><h3>System Doctor & Model Catalog Sync</h3><p class="field-description">Inspect active provider readiness, integration files, key rotation health, and catalog discovery.</p></div>';
    const docActions = document.createElement("div");
    docActions.className = "button-row";
    docActions.append(
      authButton("Run /uni-doctor", async () => {
        try {
          const res = await api("/admin/api/commands/execute", {
            method: "POST",
            body: JSON.stringify({ command: "/uni-doctor", interface: "panel" }),
          });
          state.doctorOutput = res.markdown || "Doctor completed.";
          renderDiagnosticsPanel();
        } catch (error) {
          state.doctorOutput = `Doctor failed: ${error.message}`;
          renderDiagnosticsPanel();
        }
      }, "primary-button"),
      authButton("Refresh Model Catalogs", (btn) => void refreshModelOptions(btn), "secondary-button"),
      authButton("Refresh Summary", () => void refreshDiagnosticsView(), "secondary-button"),
    );
    docHead.appendChild(docActions);
    const pre = document.createElement("pre");
    pre.className = "doctor-pre";
    pre.textContent = state.doctorOutput || "Click 'Run /uni-doctor' to inspect paths, keys, integrations, and runtime readiness.";
    docCard.append(docHead, pre);
    panel.appendChild(docCard);
    return;
  }

  if (state.diagnosticsTab === "backup") {
    const bCard = document.createElement("section");
    bCard.className = "panel-card";
    const bHead = document.createElement("div");
    bHead.className = "panel-card-header";
    bHead.innerHTML = '<div><h3>Configuration Backup & Restore</h3><p class="field-description">Export sanitized config JSON for sharing/backups, or import a saved JSON snapshot cleanly.</p></div>';
    const bBtns = document.createElement("div");
    bBtns.className = "button-row";
    bBtns.append(
      authButton("Export Sanitized JSON", () => void exportAdminConfig(false), "primary-button"),
      authButton("Export With Secrets", () => void exportAdminConfig(true), "secondary-button"),
      authButton("Import JSON", () => promptImportConfig(), "secondary-button"),
    );
    bCard.append(bHead, bBtns);
    panel.appendChild(bCard);
    return;
  }

  const card = document.createElement("section");
  card.className = "panel-card";
  const head = document.createElement("div");
  head.className = "panel-card-header";
  const title = document.createElement("h3");
  title.textContent = "Runtime Health & Backup";
  const actions = document.createElement("div");
  actions.className = "button-row";
  actions.append(
    authButton("Refresh", () => void refreshDiagnosticsView(), "secondary-button"),
    authButton("Export JSON", () => void exportAdminConfig(false), "secondary-button"),
    authButton("Import JSON", () => promptImportConfig(), "secondary-button"),
  );
  head.append(title, actions);
  card.appendChild(head);

  const episodes = state.diagnostics?.active_episodes || [];
  if (!episodes.length) {
    const empty = document.createElement("p");
    empty.className = "field-description";
    empty.textContent = "All provider circuits are healthy. No active retry/cooldown episodes.";
    card.appendChild(empty);
  } else {
    const list = document.createElement("div");
    list.className = "inline-kv-list";
    episodes.forEach((ep) => {
      const row = document.createElement("div");
      row.className = "inline-kv-row";
      const left = document.createElement("strong");
      left.textContent = `${ep.provider} · ${ep.model}`;
      const right = document.createElement("span");
      right.textContent = `${ep.state} · cooldown ${ep.cooldown_remaining_s}s · ${ep.waiters} waiter(s) · ${ep.error_type}`;
      row.append(left, right);
      list.appendChild(row);
    });
    card.appendChild(list);
  }
  panel.appendChild(card);

  const rh = state.routingHealth;
  if (rh) {
    const keyCard = document.createElement("section");
    keyCard.className = "panel-card";
    const keyHead = document.createElement("div");
    keyHead.className = "panel-card-header";
    const keyTitle = document.createElement("h3");
    keyTitle.textContent = "Key Pool & Telemetry Matrix";
    const keyBtns = document.createElement("div");
    keyBtns.className = "button-row";
    keyBtns.appendChild(
      authButton("Reset Key Health", async () => {
        try {
          state.routingHealth = await api("/admin/api/routing/reset-health", { method: "POST", body: "{}" });
          renderDiagnosticsPanel();
          showMessage("Key telemetry & cooldown counters reset.", "ok");
        } catch (error) {
          showMessage(`Reset failed: ${error.message}`, "error");
        }
      }, "secondary-button"),
    );
    keyHead.append(keyTitle, keyBtns);
    keyCard.appendChild(keyHead);

    const keyCounts = rh.configured_key_counts || {};
    const telemetry = Array.isArray(rh.telemetry) ? rh.telemetry : [];
    const chain = Array.isArray(rh.active_route_chain) ? rh.active_route_chain : [];

    if (!chain.length && !Object.keys(keyCounts).length && !telemetry.length) {
      const none = document.createElement("p");
      none.className = "field-description";
      none.textContent = "Configure at least one API key to monitor key-pool headroom and circuit telemetry.";
      keyCard.appendChild(none);
    } else {
      const summaryRow = document.createElement("div");
      summaryRow.className = "health-summary-chips";
      Object.entries(keyCounts).forEach(([pid, count]) => {
        const chip = document.createElement("span");
        chip.className = "badge ok";
        chip.textContent = `${providerDisplayName(pid)}: ${count} key${count === 1 ? "" : "s"}`;
        summaryRow.appendChild(chip);
      });
      if (summaryRow.childElementCount) keyCard.appendChild(summaryRow);

      const matrix = document.createElement("div");
      matrix.className = "routing-chain-list";
      const rowsToShow = telemetry.length ? telemetry : chain;
      rowsToShow.slice(0, 10).forEach((entry) => {
        const row = document.createElement("div");
        row.className = "routing-chain-row";
        const main = document.createElement("div");
        main.className = "routing-chain-main";
        const keyLabel = document.createElement("code");
        keyLabel.textContent = entry.ref
          ? `${entry.ref} · Key #${entry.api_key_number}`
          : `${entry.provider || entry.key_id || "key"} · #${entry.api_key_number || 1}`;
        main.appendChild(keyLabel);

        const right = document.createElement("div");
        right.className = "routing-chain-right";
        const pct = Math.max(0, Math.min(100, Number(entry.headroom_pct ?? 100)));
        const meter = document.createElement("div");
        meter.className = "headroom-bar";
        const fill = document.createElement("span");
        fill.style.width = `${pct}%`;
        fill.className = pct >= 70 ? "high" : pct >= 35 ? "mid" : "low";
        meter.appendChild(fill);
        const stateText = entry.quarantined
          ? "Quarantined"
          : entry.cooldown_remaining_s > 0
            ? `Cooldown ${Math.ceil(entry.cooldown_remaining_s)}s`
            : "Healthy";
        const meta = document.createElement("span");
        meta.className = "routing-meta-pills";
        meta.textContent = `${stateText} · ${pct}% headroom`;
        right.append(meter, meta);
        row.append(main, right);
        matrix.appendChild(row);
      });
      keyCard.appendChild(matrix);
    }
    panel.appendChild(keyCard);
  }
}

async function exportAdminConfig(includeSecrets = false) {
  try {
    const data = await api(`/admin/api/config/export?include_secrets=${includeSecrets ? "true" : "false"}`);
    const blob = new Blob([JSON.stringify({ values: data.values }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "uni-claude-config.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showMessage("Exported sanitized configuration JSON.", "ok");
  } catch (error) {
    showMessage(`Export failed: ${error.message}`, "error");
  }
}

function promptImportConfig() {
  const input = window.UcFormControls.configure(document.createElement("input"));
  input.type = "file";
  input.accept = "application/json,.json";
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const rawValues = parsed?.values && typeof parsed.values === "object" ? parsed.values : parsed;
      const values = {};
      for (const [k, v] of Object.entries(rawValues || {})) {
        if (typeof v === "string" && v !== MASKED_SECRET) values[k] = v;
      }
      const res = await api("/admin/api/config/import", {
        method: "POST",
        body: JSON.stringify({ values }),
      });
      if (!res.applied) {
        showMessage((res.errors || ["Import validation failed."]).join("; "), "error");
        return;
      }
      await load();
      showMessage("Imported configuration successfully.", "ok");
    } catch (error) {
      showMessage(`Import failed: ${error.message}`, "error");
    }
  });
  input.click();
}

/* ==================== Logs View ==================== */
function stopLogsAutoRefresh() {
  clearInterval(state.logsTimer);
  state.logsTimer = null;
}

async function refreshLogsView() {
  const root = byId("logsRoot");
  if (!root) return;
  try {
    const params = new URLSearchParams({ lines: String(state.logsLines) });
    if (state.logsLevel) params.set("level", state.logsLevel);
    if (state.logsQuery.trim()) params.set("query", state.logsQuery.trim());
    state.logs = await api(`/admin/api/logs?${params}`);
  } catch (error) {
    showMessage(`Could not load logs: ${error.message}`, "error");
  }
  renderLogsView();
}

function renderLogsView() {
  const root = byId("logsRoot");
  if (!root) return;
  if (!root.querySelector(".logs-toolbar")) {
    const toolbar = document.createElement("div");
    toolbar.className = "logs-toolbar";

    const search = window.UcFormControls.configure(document.createElement("input"));
    search.type = "search";
    search.id = "logsSearchInput";
    search.placeholder = "Filter log messages…";
    search.value = state.logsQuery;
    search.addEventListener("input", () => {
      state.logsQuery = search.value;
      void refreshLogsView();
    });

    const level = document.createElement("select");
    level.id = "logsLevelSelect";
    [["", "All levels"], ["DEBUG", "Debug+"], ["INFO", "Info+"], ["WARNING", "Warning+"], ["ERROR", "Error+"]].forEach(([v, l]) => {
      level.appendChild(option(v, l));
    });
    level.value = state.logsLevel;
    level.addEventListener("change", () => {
      state.logsLevel = level.value;
      void refreshLogsView();
    });

    const lines = document.createElement("select");
    [100, 200, 500].forEach((n) => lines.appendChild(option(String(n), `${n} lines`)));
    lines.value = String(state.logsLines);
    lines.addEventListener("change", () => {
      state.logsLines = Number(lines.value);
      void refreshLogsView();
    });

    const autoBtn = authButton(state.logsAutoRefresh ? "Live: On" : "Live: Off", () => {
      state.logsAutoRefresh = !state.logsAutoRefresh;
      autoBtn.textContent = state.logsAutoRefresh ? "Live: On" : "Live: Off";
      autoBtn.className = state.logsAutoRefresh ? "primary-button" : "secondary-button";
      stopLogsAutoRefresh();
      if (state.logsAutoRefresh) {
        state.logsTimer = setInterval(() => {
          if (!document.hidden && state.activeView === "logs") void refreshLogsView();
        }, 2500);
      }
    }, state.logsAutoRefresh ? "primary-button" : "secondary-button");

    const refreshBtn = authButton("Refresh", () => void refreshLogsView(), "secondary-button");
    const downloadBtn = authButton("Download", () => {
      const linesText = (state.logs?.entries || [])
        .map((e) => `[${(e.timestamp || "").slice(0, 19)}] ${e.level || "INFO"} ${e.message || ""}`)
        .join("\n");
      if (!linesText) {
        showMessage("No log entries to download.", "warn");
        return;
      }
      const blob = new Blob([linesText], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "uni-claude-server.log";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showMessage("Downloaded visible server logs.", "ok");
    }, "secondary-button");
    const copyLogsBtn = authButton("Copy Logs", (btn) => {
      const linesText = (state.logs?.entries || [])
        .map((e) => `[${(e.timestamp || "").slice(0, 19)}] ${e.level || "INFO"} ${e.message || ""}`)
        .join("\n");
      if (!linesText) {
        showMessage("No log entries to copy.", "warn");
        return;
      }
      void copyTextWithNotice(linesText, "Visible logs copied.", btn);
    }, "secondary-button");
    toolbar.append(search, level, lines, autoBtn, refreshBtn, downloadBtn, copyLogsBtn);

    const catRow = document.createElement("div");
    catRow.className = "filter-chips";
    [
      ["all", "All Categories"],
      ["http", "HTTP & Proxy"],
      ["routing", "Routing & Fallbacks"],
      ["errors", "Failures & Timeouts"],
    ].forEach(([cid, clabel]) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-chip${state.logsCategory === cid ? " active" : ""}`;
      chip.dataset.logCatChip = cid;
      chip.textContent = clabel;
      chip.addEventListener("click", () => {
        state.logsCategory = cid;
        catRow.querySelectorAll(".filter-chip").forEach((el) => {
          el.classList.toggle("active", el.dataset.logCatChip === cid);
        });
        renderLogsView();
      });
      catRow.appendChild(chip);
    });

    const quickLevels = document.createElement("div");
    quickLevels.className = "filter-chips";
    [
      ["", "All"],
      ["DEBUG", "Debug+"],
      ["INFO", "Info+"],
      ["WARNING", "Warning+"],
      ["ERROR", "Errors"],
    ].forEach(([lvlVal, lvlLabel]) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-chip${state.logsLevel === lvlVal ? " active" : ""}`;
      chip.dataset.logLevelChip = lvlVal;
      chip.textContent = lvlLabel;
      chip.addEventListener("click", () => {
        state.logsLevel = lvlVal;
        level.value = lvlVal;
        quickLevels.querySelectorAll(".filter-chip").forEach((el) => {
          el.classList.toggle("active", el.dataset.logLevelChip === lvlVal);
        });
        void refreshLogsView();
      });
      quickLevels.appendChild(chip);
    });

    const stream = document.createElement("div");
    stream.id = "logStream";
    stream.className = "log-stream";
    root.replaceChildren(toolbar, quickLevels, catRow, stream);
  }

  const stream = byId("logStream");
  if (!stream) return;
  stream.replaceChildren();
  const rawEntries = state.logs?.entries || [];
  const entries = rawEntries.filter((entry) => {
    const msg = String(entry.message || "");
    const lvl = String(entry.level || "").toUpperCase();
    if (state.logsCategory === "http") return /HTTP Request:|POST |GET /i.test(msg);
    if (state.logsCategory === "routing") return /fallback|routing|discovery|admission/i.test(msg);
    if (state.logsCategory === "errors") return lvl === "ERROR" || lvl === "WARNING" || /error|timeout|402|404|429/i.test(msg);
    return true;
  });
  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "field-description";
    empty.textContent = state.logs?.exists === false ? "No server.log written yet." : "No log entries match the current filter.";
    stream.appendChild(empty);
    return;
  }
  entries.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "log-entry";
    const ts = document.createElement("span");
    ts.className = "log-ts";
    ts.textContent = (entry.timestamp || "").slice(0, 19);
    const lvl = document.createElement("span");
    const levelName = String(entry.level || "INFO").toUpperCase();
    lvl.className = `log-lvl ${levelName}`;
    lvl.textContent = levelName;
    const msg = document.createElement("span");
    msg.className = "log-msg";
    msg.textContent = entry.message || "";
    row.append(ts, lvl, msg);
    stream.appendChild(row);
  });
}

/* ==================== Appearance View ==================== */
function renderAppearanceView() {
  const root = byId("appearanceRoot");
  if (!root || !window.UcCustomizer) return;
  root.replaceChildren();
  const prefs = window.UcCustomizer.get();

  root.appendChild(
    createSubnavBar(
      [
        ["all", "All Controls"],
        ["themes", "Themes & Accents"],
        ["layout", "Typography & Layout"],
      ],
      state.appearanceTab,
      (tabId) => {
        state.appearanceTab = tabId;
        renderAppearanceView();
      },
    ),
  );
  const showThemes = state.appearanceTab === "all" || state.appearanceTab === "themes";
  const showLayout = state.appearanceTab === "all" || state.appearanceTab === "layout";

  const themeCard = document.createElement("section");
  themeCard.className = "panel-card";
  const themeHead = document.createElement("div");
  themeHead.className = "panel-card-header";
  themeHead.innerHTML = "<h3>Theme</h3>";
  const themeGrid = document.createElement("div");
  themeGrid.className = "swatch-grid";
  window.UcCustomizer.THEMES.forEach((t) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `choice-card theme-preview-card${prefs.theme === t.id ? " active" : ""}`;
    const preview = document.createElement("span");
    preview.className = `theme-mini-preview theme-${t.id}`;
    preview.innerHTML = '<span class="mini-side"></span><span class="mini-body"><span class="mini-bar"></span><span class="mini-card"></span></span>';
    const copy = document.createElement("div");
    copy.innerHTML = `<strong>${t.label}</strong><div class="field-description">${t.description}</div>`;
    btn.append(preview, copy);
    btn.addEventListener("click", () => {
      window.UcCustomizer.update({ theme: t.id });
      renderAppearanceView();
    });
    themeGrid.appendChild(btn);
  });
  themeCard.append(themeHead, themeGrid);

  const accentCard = document.createElement("section");
  accentCard.className = "panel-card";
  accentCard.innerHTML = '<div class="panel-card-header"><h3>Accent Color</h3></div>';
  const accentGrid = document.createElement("div");
  accentGrid.className = "swatch-grid";
  window.UcCustomizer.ACCENTS.forEach((a) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `choice-card${prefs.accent === a.id ? " active" : ""}`;
    const dot = document.createElement("span");
    dot.className = "swatch-dot";
    dot.style.background = a.swatch;
    const name = document.createElement("strong");
    name.textContent = a.label;
    btn.append(dot, name);
    btn.addEventListener("click", () => {
      window.UcCustomizer.update({ accent: a.id });
      renderAppearanceView();
    });
    accentGrid.appendChild(btn);
  });
  accentCard.appendChild(accentGrid);

  const layoutCard = document.createElement("section");
  layoutCard.className = "panel-card";
  const layoutHead = document.createElement("div");
  layoutHead.className = "panel-card-header";
  layoutHead.innerHTML = "<h3>Layout & Typography</h3>";
  layoutHead.appendChild(authButton("Reset defaults", () => {
    window.UcCustomizer.reset();
    renderAppearanceView();
  }, "secondary-button"));

  const controls = document.createElement("div");
  controls.className = "button-row";
  window.UcCustomizer.DENSITIES.forEach((d) => {
    controls.appendChild(authButton(
      `Density: ${d.label}`,
      () => { window.UcCustomizer.update({ density: d.id }); renderAppearanceView(); },
      prefs.density === d.id ? "primary-button" : "secondary-button",
    ));
  });
  [["95", "Text: Small"], ["100", "Text: Default"], ["108", "Text: Large"]].forEach(([scale, label]) => {
    controls.appendChild(authButton(
      label,
      () => { window.UcCustomizer.update({ fontScale: scale }); renderAppearanceView(); },
      prefs.fontScale === scale ? "primary-button" : "secondary-button",
    ));
  });
  [["12", "Code: 12px"], ["13", "Code: 13px"], ["14", "Code: 14px"]].forEach(([cscale, clabel]) => {
    controls.appendChild(authButton(
      clabel,
      () => { window.UcCustomizer.update({ codeScale: cscale }); renderAppearanceView(); },
      prefs.codeScale === cscale ? "primary-button" : "secondary-button",
    ));
  });
  controls.appendChild(authButton(
    prefs.sidebarCollapsed ? "Sidebar: Compact" : "Sidebar: Expanded",
    () => { window.UcCustomizer.update({ sidebarCollapsed: !prefs.sidebarCollapsed }); renderAppearanceView(); },
    "secondary-button",
  ));
  controls.appendChild(authButton(
    prefs.motion === "reduce" ? "Motion: Reduced" : "Motion: Smooth",
    () => { window.UcCustomizer.update({ motion: prefs.motion === "reduce" ? "auto" : "reduce" }); renderAppearanceView(); },
    "secondary-button",
  ));
  layoutCard.append(layoutHead, controls);
  if (showThemes) {
    root.append(themeCard, accentCard);
  }
  if (showLayout) {
    root.append(layoutCard);
  }
}

/* ==================== Command Palette (Ctrl+K) ==================== */
const paletteDialog = byId("commandPaletteDialog");
const paletteInput = byId("commandPaletteInput");
const paletteList = byId("commandPaletteList");
let paletteActiveIndex = 0;

function paletteItems(query) {
  const raw = query.trim();
  const q = raw.toLocaleLowerCase();
  const items = [];
  if (raw.startsWith("/")) {
    items.push({
      group: "Uni Command",
      label: `Run ${raw}`,
      run: async () => {
        try {
          const res = await api("/admin/api/commands/execute", {
            method: "POST",
            body: JSON.stringify({ command: raw, interface: "panel" }),
          });
          showMessage(res.ok ? `${res.title}: ${String(res.markdown || "").split("\n")[0]}` : String(res.markdown || "Command failed"), res.ok ? "ok" : "warn");
          if (res.mutated) await load({ providersOnly: true });
        } catch (error) {
          showMessage(`Command failed: ${error.message}`, "error");
        }
      },
    });
  }
  VIEW_GROUPS.forEach((v) => {
    items.push({ group: "View", label: v.label, run: () => navigateToView(v.id) });
  });
  Object.entries(state.ecosystem?.aliases || {}).forEach(([aliasName, modelRef]) => {
    items.push({
      group: "Alias",
      label: `/um ${aliasName} → ${modelRef}`,
      run: async () => {
        await api("/admin/api/commands/execute", {
          method: "POST",
          body: JSON.stringify({ command: `/uni-model ${aliasName}`, interface: "panel" }),
        });
        await load({ providersOnly: true });
        showMessage(`Switched to ${modelRef}`, "ok");
      },
    });
  });
  items.push(
    { group: "Command", label: "/uni-model auto — Smart auto-select model", run: () => void api("/admin/api/commands/execute", { method: "POST", body: JSON.stringify({ command: "/uni-model auto", interface: "panel" }) }).then(() => load({ providersOnly: true })) },
    { group: "Command", label: "/uni-model previous — Revert to previous model", run: () => void api("/admin/api/commands/execute", { method: "POST", body: JSON.stringify({ command: "/uni-model previous", interface: "panel" }) }).then(() => load({ providersOnly: true })) },
    { group: "Command", label: "/uni-quota sync — Sync official balances & open Quota", run: () => { navigateToView("quota"); void refreshQuotaView(true); } },
    { group: "Action", label: "Refresh all model catalogs", run: () => void loadModelOptions(true) },
    { group: "Action", label: "Cycle color theme", run: () => cycleTheme() },
    { group: "Action", label: "Toggle compact sidebar", run: () => window.UcCustomizer?.update({ sidebarCollapsed: !window.UcCustomizer.get().sidebarCollapsed }) },
    { group: "Action", label: "Export sanitized configuration JSON", run: () => void exportAdminConfig(false) },
    { group: "Action", label: "Restart Uni-Claude server", run: () => void triggerServerRestart() },
  );
  (state.config?.provider_status || []).forEach((p) => {
    items.push({
      group: "Provider",
      label: `${connectedAccountName(p)} (${p.provider_id})`,
      run: () => {
        navigateToView("providers");
        void openProviderDialog(p.provider_id);
      },
    });
  });
  return q ? items.filter((item) => item.group === "Uni Command" || `${item.group} ${item.label}`.toLocaleLowerCase().includes(q)) : items.slice(0, 18);
}

function renderCommandPalette() {
  if (!paletteList || !paletteInput) return;
  const items = paletteItems(paletteInput.value);
  paletteList.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "model-combobox-empty";
    empty.textContent = "No matching views, providers, or actions.";
    paletteList.appendChild(empty);
    paletteActiveIndex = -1;
    return;
  }
  paletteActiveIndex = Math.max(0, Math.min(paletteActiveIndex, items.length - 1));
  items.forEach((item, index) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `command-item${index === paletteActiveIndex ? " active" : ""}`;
    btn.setAttribute("role", "option");
    const left = document.createElement("span");
    left.textContent = item.label;
    const right = document.createElement("span");
    right.className = "command-item-group";
    right.textContent = item.group;
    btn.append(left, right);
    btn.addEventListener("click", () => {
      paletteDialog.close();
      item.run();
    });
    paletteList.appendChild(btn);
  });
}

function openCommandPalette() {
  if (!paletteDialog || !paletteInput) return;
  paletteInput.value = "";
  paletteActiveIndex = 0;
  renderCommandPalette();
  if (!paletteDialog.open) paletteDialog.showModal();
  paletteInput.focus();
}

function cycleTheme() {
  if (!window.UcCustomizer) return;
  const themes = window.UcCustomizer.THEMES;
  const current = window.UcCustomizer.get().theme;
  const idx = themes.findIndex((t) => t.id === current);
  const next = themes[(idx + 1) % themes.length];
  window.UcCustomizer.update({ theme: next.id });
  if (state.activeView === "appearance") renderAppearanceView();
  showMessage(`Theme: ${next.label}`, "ok");
}

byId("sidebarToggle")?.addEventListener("click", () => {
  if (!window.UcCustomizer) return;
  window.UcCustomizer.update({ sidebarCollapsed: !window.UcCustomizer.get().sidebarCollapsed });
});
byId("topbarThemeBtn")?.addEventListener("click", cycleTheme);
byId("topbarQuickSetupBtn")?.addEventListener("click", () => {
  openSmartKeyModal(byId("smartKeyInput")?.value || "");
});
byId("smartKeyWizardBtn")?.addEventListener("click", () => {
  openSmartKeyModal(byId("smartKeyInput")?.value || "");
});
byId("commandPaletteTrigger")?.addEventListener("click", openCommandPalette);
byId("topbarCommandBtn")?.addEventListener("click", openCommandPalette);
byId("topbarActiveModelBtn")?.addEventListener("click", () => {
  openCommandPalette();
  if (paletteInput) {
    paletteInput.value = "/um ";
    paletteActiveIndex = 0;
    renderCommandPalette();
  }
});
byId("closeCommandPalette")?.addEventListener("click", () => paletteDialog?.close());
paletteInput?.addEventListener("input", () => {
  paletteActiveIndex = 0;
  renderCommandPalette();
});
paletteInput?.addEventListener("keydown", (event) => {
  const buttons = [...(paletteList?.querySelectorAll(".command-item") || [])];
  if (!buttons.length) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    paletteActiveIndex = (paletteActiveIndex + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons.forEach((btn, i) => btn.classList.toggle("active", i === paletteActiveIndex));
    buttons[paletteActiveIndex]?.scrollIntoView({ block: "nearest" });
  } else if (event.key === "Enter") {
    event.preventDefault();
    buttons[paletteActiveIndex]?.click();
  }
});
paletteDialog?.addEventListener("click", (event) => {
  if (event.target === paletteDialog) paletteDialog.close();
});
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (paletteDialog?.open) paletteDialog.close();
    else openCommandPalette();
  }
});

/* ==================== One-Paste Smart Key Setup ==================== */
let smartKeyDetectTimer = null;

function renderSmartKeyResult(res) {
  const strip = byId("smartKeyResultStrip");
  if (!strip) return;
  strip.replaceChildren();
  strip.hidden = false;

  const summary = document.createElement("div");
  summary.className = "smart-key-result-summary";
  const badge = document.createElement("span");
  badge.className = res.applied ? "smart-detect-badge" : "badge";
  badge.textContent = res.applied ? (res.verified ? "Verified" : "Saved") : "Check";
  const text = document.createElement("span");
  text.textContent = res.applied
    ? `${res.display_name} (${res.masked_preview}) · Key #${res.key_number}/${res.total_keys}${res.recommended_model ? ` · Top model: ${res.recommended_model}` : ""}`
    : (res.error || "Could not auto-configure key.");
  summary.append(badge, text);

  const actions = document.createElement("div");
  actions.className = "smart-key-result-actions";

  if (res.applied && res.recommended_model && res.default_model !== res.recommended_model) {
    actions.appendChild(
      authButton("Set as Default Model", async () => {
        try {
          await api("/admin/api/config/apply", {
            method: "POST",
            body: JSON.stringify({ values: { MODEL: res.recommended_model } }),
          });
          await load({ providersOnly: true });
          showMessage(`Default model switched to ${res.recommended_model}.`, "ok");
          res.default_model = res.recommended_model;
          renderSmartKeyResult(res);
        } catch (error) {
          showMessage(`Could not set model: ${error.message}`, "error");
        }
      }, "secondary-button smart-chip-btn")
    );
  }

  if (res.applied) {
    const stratSelect = document.createElement("select");
    stratSelect.setAttribute("aria-label", "Smart routing strategy");
    [
      ["balanced", "Balanced"],
      ["quality_first", "Quality First"],
      ["headroom_first", "Headroom First"],
      ["free_first", "Free First"],
    ].forEach(([val, lbl]) => {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = lbl;
      if ((res.strategy || "balanced") === val) opt.selected = true;
      stratSelect.appendChild(opt);
    });
    stratSelect.addEventListener("change", async () => {
      try {
        await api("/admin/api/config/apply", {
          method: "POST",
          body: JSON.stringify({ values: { SMART_ROUTING_STRATEGY: stratSelect.value } }),
        });
        showMessage(`Routing strategy set to ${stratSelect.value}.`, "ok");
      } catch (error) {
        showMessage(`Could not update strategy: ${error.message}`, "error");
      }
    });
    actions.appendChild(stratSelect);

    const xFailBtn = authButton(
      res.smart_cross_provider_failover ? "Cross-Provider: ON" : "Enable Cross-Provider Failover",
      async () => {
        const nextVal = !res.smart_cross_provider_failover;
        try {
          await api("/admin/api/config/apply", {
            method: "POST",
            body: JSON.stringify({ values: { SMART_CROSS_PROVIDER_FAILOVER: nextVal ? "true" : "false" } }),
          });
          res.smart_cross_provider_failover = nextVal;
          await load({ providersOnly: true });
          renderSmartKeyResult(res);
          showMessage(`Smart cross-provider failover ${nextVal ? "enabled" : "disabled"}.`, "ok");
        } catch (error) {
          showMessage(`Could not update failover setting: ${error.message}`, "error");
        }
      },
      res.smart_cross_provider_failover ? "secondary-button smart-chip-btn" : "ghost-button smart-chip-btn"
    );
    actions.appendChild(xFailBtn);
  }

  const dismiss = authButton("Dismiss", () => {
    strip.hidden = true;
    strip.replaceChildren();
  }, "ghost-button smart-chip-btn");
  actions.appendChild(dismiss);
  strip.append(summary, actions);
}

function initSmartKeyBar() {
  const input = byId("smartKeyInput");
  const badge = byId("smartKeyDetectBadge");
  const submit = byId("smartKeySubmitBtn");
  if (!input || !submit || input.dataset.bound === "true") return;
  input.dataset.bound = "true";

  const runDetect = () => {
    const val = input.value.trim();
    if (!val) {
      if (badge) {
        badge.hidden = true;
        badge.textContent = "";
      }
      return;
    }
    if (smartKeyDetectTimer) clearTimeout(smartKeyDetectTimer);
    smartKeyDetectTimer = setTimeout(async () => {
      try {
        const res = await api("/admin/api/keys/smart-detect", {
          method: "POST",
          body: JSON.stringify({ api_key: val }),
        });
        if (!badge) return;
        if (res.recognized && res.display_name) {
          badge.hidden = false;
          badge.textContent = res.ambiguous ? `${res.display_name}?` : res.display_name;
        } else {
          badge.hidden = true;
          badge.textContent = "";
        }
      } catch {
        if (badge) badge.hidden = true;
      }
    }, 120);
  };

  const runSetup = async () => {
    const val = input.value.trim();
    if (!val) {
      showMessage("Paste an API key first.", "warn");
      input.focus();
      return;
    }
    submit.disabled = true;
    const origText = submit.textContent;
    submit.textContent = "Setting up…";
    try {
      const res = await api("/admin/api/keys/smart-setup", {
        method: "POST",
        body: JSON.stringify({ api_key: val, enable_smart_routing: true }),
      });
      if (res.applied) {
        input.value = "";
        if (badge) {
          badge.hidden = true;
          badge.textContent = "";
        }
        await load({ providersOnly: true });
        showMessage(
          `Added ${res.display_name} Key #${res.key_number}. Ready to route seamlessly.`,
          "ok"
        );
      } else {
        showMessage(res.error || "Could not auto-configure key.", "warn");
      }
      renderSmartKeyResult(res);
    } catch (error) {
      showMessage(`Smart setup failed: ${error.message}`, "error");
    } finally {
      submit.disabled = false;
      submit.textContent = origText;
    }
  };

  input.addEventListener("input", runDetect);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void runSetup();
    }
  });
  byId("smartKeyRevealBtn")?.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    const btn = byId("smartKeyRevealBtn");
    if (btn) {
      btn.setAttribute("aria-pressed", show ? "true" : "false");
      btn.classList.toggle("active", show);
    }
  });
  byId("smartKeyPasteBtn")?.addEventListener("click", async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        showMessage("Clipboard is empty.", "warn");
        return;
      }
      input.value = clip;
      runDetect();
      input.focus();
    } catch {
      input.focus();
      showMessage("Paste with Ctrl+V inside the key field.", "warn");
    }
  });
  submit.addEventListener("click", () => void runSetup());
}

initSmartKeyBar();
initSmartKeyModal();

load().then(showRestartNotice).catch((error) => {
  showMessage(error.message, "error");
});

/* ==================== Quick Add API Key Setup Modal (Easy & Advanced) ==================== */
let smartKeyModalTab = "easy";
let smartKeyModalDetectTimer = null;

function switchSmartKeyModalTab(tab) {
  smartKeyModalTab = tab;
  const easyTab = byId("smartKeyTabEasy");
  const advTab = byId("smartKeyTabAdvanced");
  const easyPane = byId("smartKeyEasyPane");
  const advPane = byId("smartKeyAdvancedPane");
  const submitKey = byId("smartKeyModalSubmitBtn");
  const saveAdv = byId("smartKeySaveRoutingBtn");
  if (easyTab && advTab && easyPane && advPane) {
    const isEasy = tab === "easy";
    easyTab.classList.toggle("active", isEasy);
    advTab.classList.toggle("active", !isEasy);
    easyTab.setAttribute("aria-selected", isEasy ? "true" : "false");
    advTab.setAttribute("aria-selected", !isEasy ? "true" : "false");
    easyPane.hidden = !isEasy;
    advPane.hidden = isEasy;
    if (submitKey) submitKey.hidden = !isEasy;
    if (saveAdv) saveAdv.hidden = isEasy;
  }
}

function populateSmartKeyModalOptions() {
  const sel = byId("smartKeyProviderSelect");
  if (sel && state.config?.provider_status) {
    const currentVal = sel.value;
    sel.replaceChildren();
    const autoOpt = document.createElement("option");
    autoOpt.value = "";
    autoOpt.textContent = "Auto-detect from key format";
    sel.appendChild(autoOpt);
    const keyProviders = state.config.provider_status
      .filter((p) => p.kind === "cloud" && p.settings_keys?.some((k) => state.fields.get(k)?.type === "api_key_list"))
      .sort((a, b) => connectedAccountName(a).localeCompare(connectedAccountName(b)));
    keyProviders.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.provider_id;
      opt.textContent = connectedAccountName(p);
      sel.appendChild(opt);
    });
    if (currentVal) sel.value = currentVal;
  }
  const strat = byId("smartKeyStrategySelect");
  const headroom = byId("smartKeyHeadroomInput");
  const maxAtt = byId("smartKeyMaxAttemptsInput");
  const readTimeout = byId("smartKeyReadTimeoutInput");
  const crossFail = byId("smartKeyCrossFailoverChk");
  if (strat && state.fields.has("SMART_ROUTING_STRATEGY")) {
    strat.value = state.fields.get("SMART_ROUTING_STRATEGY")?.value || "balanced";
  }
  if (headroom && state.fields.has("SMART_PREEMPTIVE_HEADROOM_PCT")) {
    headroom.value = state.fields.get("SMART_PREEMPTIVE_HEADROOM_PCT")?.value || "10";
  }
  if (maxAtt && state.fields.has("PROVIDER_MAX_ATTEMPTS")) {
    maxAtt.value = state.fields.get("PROVIDER_MAX_ATTEMPTS")?.value || "4";
  }
  if (readTimeout && state.fields.has("HTTP_READ_TIMEOUT")) {
    readTimeout.value = state.fields.get("HTTP_READ_TIMEOUT")?.value || "120";
  }
  if (crossFail && state.fields.has("SMART_CROSS_PROVIDER_FAILOVER")) {
    crossFail.checked = String(state.fields.get("SMART_CROSS_PROVIDER_FAILOVER")?.value || "true") !== "false";
  }
}

function openSmartKeyModal(prefillKey = "") {
  const dlg = byId("smartKeyDialog");
  if (!dlg) return;
  populateSmartKeyModalOptions();
  switchSmartKeyModalTab("easy");
  const statusEl = byId("smartKeyModalStatus");
  if (statusEl) { statusEl.hidden = true; statusEl.replaceChildren(); }
  const input = byId("smartKeyModalInput");
  if (input) {
    input.value = String(prefillKey || "").trim();
    input.dispatchEvent(new Event("input"));
  }
  if (!dlg.open) dlg.showModal();
  input?.focus();
}

function initSmartKeyModal() {
  const dlg = byId("smartKeyDialog");
  const input = byId("smartKeyModalInput");
  const badge = byId("smartKeyModalBadge");
  const hint = byId("smartKeyModalDetectHint");
  const provSel = byId("smartKeyProviderSelect");
  const statusEl = byId("smartKeyModalStatus");
  const submitBtn = byId("smartKeyModalSubmitBtn");
  const saveAdvBtn = byId("smartKeySaveRoutingBtn");
  if (!dlg || !input) return;

  byId("closeSmartKeyDialog")?.addEventListener("click", () => dlg.close());
  byId("cancelSmartKeyDialog")?.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (event) => {
    if (event.target !== dlg) return;
    const rect = dlg.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dlg.close();
  });

  byId("smartKeyTabEasy")?.addEventListener("click", () => switchSmartKeyModalTab("easy"));
  byId("smartKeyTabAdvanced")?.addEventListener("click", () => switchSmartKeyModalTab("advanced"));

  byId("smartKeyModalRevealBtn")?.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    const btn = byId("smartKeyModalRevealBtn");
    if (btn) btn.setAttribute("aria-pressed", show ? "true" : "false");
  });

  byId("smartKeyModalPasteBtn")?.addEventListener("click", async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        showMessage("Clipboard is empty.", "warn");
        return;
      }
      input.value = clip;
      input.dispatchEvent(new Event("input"));
      input.focus();
    } catch {
      input.focus();
      showMessage("Paste with Ctrl+V into the API key field.", "warn");
    }
  });

  input.addEventListener("input", () => {
    const val = input.value.trim();
    if (!val) {
      if (badge) { badge.hidden = true; badge.textContent = ""; }
      if (hint) hint.textContent = "Auto-detection runs locally on paste — raw keys never leave your host.";
      return;
    }
    if (smartKeyModalDetectTimer) clearTimeout(smartKeyModalDetectTimer);
    smartKeyModalDetectTimer = setTimeout(async () => {
      try {
        const res = await api("/admin/api/keys/smart-detect", {
          method: "POST",
          body: JSON.stringify({ api_key: val }),
        });
        if (badge) {
          if (res.recognized && res.display_name) {
            badge.hidden = false;
            badge.textContent = res.ambiguous ? `${res.display_name}?` : res.display_name;
          } else {
            badge.hidden = true;
            badge.textContent = "";
          }
        }
        if (hint) {
          hint.textContent = res.recognized
            ? `Matched ${res.display_name} (${Math.round((res.confidence || 0.9) * 100)}% confidence · ${res.reason})`
            : "Unrecognized key format — pick a target provider below.";
        }
        if (res.recognized && res.provider_id && provSel && !provSel.value) {
          provSel.value = res.provider_id;
        }
      } catch {
        if (badge) badge.hidden = true;
      }
    }, 100);
  });

  submitBtn?.addEventListener("click", async () => {
    const rawKey = input.value.trim();
    if (!rawKey) {
      showMessage("Paste an API key first.", "warn");
      input.focus();
      return;
    }
    const tierChoice = byId("smartKeyTierSelect")?.value || "auto";
    const payload = {
      api_key: rawKey,
      provider_id: provSel?.value || null,
      set_default_model: tierChoice === "default",
      assign_tier: ["fable", "opus", "sonnet", "haiku", "default"].includes(tierChoice) ? tierChoice : null,
      add_to_fallbacks: !!byId("smartKeyAddFallbackChk")?.checked,
      enable_smart_routing: !!byId("smartKeyEnableRoutingChk")?.checked,
      cross_provider_failover: !!byId("smartKeyCrossFailoverChk")?.checked,
      strategy: byId("smartKeyStrategySelect")?.value || null,
      preemptive_headroom_pct: Number(byId("smartKeyHeadroomInput")?.value || 10),
    };
    submitBtn.disabled = true;
    const orig = submitBtn.textContent;
    submitBtn.textContent = "Verifying & Saving…";
    try {
      const res = await api("/admin/api/keys/smart-setup", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.replaceChildren();
        const span = document.createElement("span");
        span.textContent = res.applied
          ? `${res.verified ? "Verified" : "Saved"} ${res.display_name} (${res.masked_preview}) · Key #${res.key_number}/${res.total_keys}${res.recommended_model ? ` · Recommended: ${res.recommended_model}` : ""}`
          : (res.error || "Could not configure key.");
        statusEl.appendChild(span);
      }
      if (res.applied) {
        input.value = "";
        if (badge) badge.hidden = true;
        if (provSel) provSel.value = "";
        await load({ providersOnly: true });
        showMessage(`Configured ${res.display_name} Key #${res.key_number}.`, "ok");
      } else {
        showMessage(res.error || "Could not auto-configure key.", "warn");
      }
    } catch (error) {
      showMessage(`Key setup failed: ${error.message}`, "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = orig;
    }
  });

  saveAdvBtn?.addEventListener("click", async () => {
    const values = {
      SMART_ROUTING_STRATEGY: byId("smartKeyStrategySelect")?.value || "balanced",
      SMART_CROSS_PROVIDER_FAILOVER: byId("smartKeyCrossFailoverChk")?.checked ? "true" : "false",
      SMART_AUTO_KEY_ROTATION: byId("smartKeyEnableRoutingChk")?.checked ? "true" : "false",
      SMART_PREEMPTIVE_HEADROOM_PCT: String(byId("smartKeyHeadroomInput")?.value || "10"),
      PROVIDER_MAX_ATTEMPTS: String(byId("smartKeyMaxAttemptsInput")?.value || "4"),
      HTTP_READ_TIMEOUT: String(byId("smartKeyReadTimeoutInput")?.value || "120"),
    };
    saveAdvBtn.disabled = true;
    try {
      await api("/admin/api/config/apply", {
        method: "POST",
        body: JSON.stringify({ values }),
      });
      await load({ providersOnly: true });
      showMessage("Smart routing & safety preferences updated.", "ok");
      dlg.close();
    } catch (error) {
      showMessage(`Could not save routing preferences: ${error.message}`, "error");
    } finally {
      saveAdvBtn.disabled = false;
    }
  });
}

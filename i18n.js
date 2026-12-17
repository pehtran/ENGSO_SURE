// Shared translation runtime for both SURE tools (index.html and good.html).
//
// Language is picked from ?lang=, then the visitor's last choice
// (localStorage), otherwise English. The browser language is deliberately
// ignored so first-time visitors always land on English. Interface strings
// live in i18n/ui/{lang}.json; question and action text are overlays keyed
// by Question_ID / action id in i18n/questions/{lang}.json and
// i18n/actions/{lang}.json, laid over the English questions.json /
// actions.json; Good Practice Map case text is an overlay keyed by case id
// in i18n/cases/{lang}.json, laid over map/cases.json. Anything a language file is missing falls back to English,
// so a partly translated language never breaks the page.
//
// Internal identifiers (competency, crisis type, target group and stage
// names such as "SOCIAL SUPPORT") always stay in English: they drive the
// filters, colours, header images and deep links. Only the text shown on
// screen is looked up through label().
(function () {
  const LANGUAGES = {
    en: "English",
    sv: "Svenska",
    de: "Deutsch",
    pt: "Português",
    hr: "Hrvatski",
    sr: "Srpski",
    nl: "Nederlands",
    it: "Italiano",
    fr: "Français",
    hu: "Magyar",
    mk: "Македонски",
  };
  // BCP 47 tags for <html lang>, Intl formatting and locale-aware casing.
  const LOCALES = { sr: "sr-Latn", pt: "pt-PT" };
  const STORAGE_KEY = "sure-lang";
  // Bump when translation files change so browsers don't serve stale JSON.
  const DATA_VERSION = "6";

  function readStored() {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
  }

  function store(lang) {
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch (e) {
      /* private mode / blocked storage: the ?lang= param still carries it */
    }
  }

  function detectLanguage() {
    const fromUrl = (new URLSearchParams(window.location.search).get("lang") || "").toLowerCase();
    if (LANGUAGES[fromUrl]) {
      store(fromUrl);
      return fromUrl;
    }
    const stored = readStored();
    if (stored && LANGUAGES[stored]) return stored;
    return "en";
  }

  const lang = detectLanguage();
  const locale = LOCALES[lang] || lang;
  let ui = {};
  let questionOverlay = {};
  let actionOverlay = {};
  let caseOverlay = {};

  async function getJSON(url) {
    try {
      const response = await fetch(url + "?v=" + DATA_VERSION);
      if (!response.ok) return null;
      return await response.json();
    } catch (e) {
      console.warn("[i18n] could not load", url, e);
      return null;
    }
  }

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  // Objects merge key by key. Lists of objects (guideline groups, case
  // examples) merge item by item, so untranslated fields such as a case's
  // organisation or links survive and items without a translation stay
  // English. Strings and lists of strings replace the English value outright.
  function deepMerge(base, over) {
    if (over === undefined || over === null || over === "") return base;
    if (Array.isArray(base) && Array.isArray(over) && base.some(isPlainObject)) {
      return base.map((item, i) => deepMerge(item, over[i]));
    }
    if (!isPlainObject(base) || !isPlainObject(over)) return over;
    const out = { ...base };
    Object.keys(over).forEach((k) => {
      out[k] = deepMerge(base[k], over[k]);
    });
    return out;
  }

  function lookup(key) {
    return key.split(".").reduce((node, part) => (node == null ? undefined : node[part]), ui);
  }

  function interpolate(str, params) {
    if (!params) return str;
    return str.replace(/\{(\w+)\}/g, (m, name) => (params[name] !== undefined ? params[name] : m));
  }

  function t(key, params) {
    const value = lookup(key);
    if (typeof value !== "string") {
      console.warn("[i18n] missing key", key);
      return key;
    }
    return interpolate(value, params);
  }

  // Plural-aware lookup: picks key.one / key.few / key.many / key.other
  // using the language's own CLDR plural rules.
  function plural(key, n, params) {
    let category = "other";
    try {
      category = new Intl.PluralRules(locale).select(n);
    } catch (e) {
      /* old browser: fall through to "other" */
    }
    const node = lookup(key) || {};
    const str = node[category] || node.other || key;
    return interpolate(str, { n, ...(params || {}) });
  }

  // Display name for an English identifier, e.g. label("competency", "Social Support").
  function label(group, id) {
    if (!id) return "";
    const value = lookup("common." + group + "." + String(id).toUpperCase());
    return typeof value === "string" ? value : id;
  }

  function upper(str) {
    return String(str || "").toLocaleUpperCase(locale);
  }

  function formatList(items) {
    if (!items.length) return "";
    try {
      return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(items);
    } catch (e) {
      return items.join(", ");
    }
  }

  // Adds the current language to a link to the other tool so the visitor
  // stays in their language when moving between them.
  function withLang(href) {
    const [path, hash] = href.split("#");
    const sep = path.includes("?") ? "&" : "?";
    return path + sep + "lang=" + encodeURIComponent(lang) + (hash ? "#" + hash : "");
  }

  function localiseInternalLinks(root) {
    root.querySelectorAll('a[href^="good.html"], a[href^="index.html"], a[href^="map.html"]').forEach((a) => {
      const href = a.getAttribute("href");
      if (!/[?&]lang=/.test(href)) a.setAttribute("href", withLang(href));
    });
  }

  function applyStatic(page) {
    document.documentElement.lang = locale;
    const title = lookup(page + ".page_title");
    if (typeof title === "string") document.title = title;

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-html]").forEach((el) => {
      el.innerHTML = t(el.getAttribute("data-i18n-html"));
    });
    document.querySelectorAll("[data-i18n-alt]").forEach((el) => {
      el.setAttribute("alt", t(el.getAttribute("data-i18n-alt")));
    });
    localiseInternalLinks(document);
  }

  // The #sure-loader overlay is in each page's HTML from the first paint and
  // covers the page until the Vue app has rendered its data in the chosen
  // language, so the raw {{ }} template never shows.
  function showLoader() {
    const el = document.getElementById("sure-loader");
    if (el) el.classList.remove("is-hidden");
  }

  function hideLoader() {
    const el = document.getElementById("sure-loader");
    if (el) el.classList.add("is-hidden");
  }

  // Never leave the page covered if something fails to load.
  setTimeout(hideLoader, 10000);
  // Coming back with the Back button can restore the page from the browser's
  // cache with the overlay still showing from the language switch.
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) hideLoader();
  });

  function renderSwitcher() {
    document.querySelectorAll("[data-lang-switch]").forEach((host) => {
      const select = document.createElement("select");
      select.className = "lang-switch-select";
      select.setAttribute("aria-label", t("common.language"));
      Object.keys(LANGUAGES).forEach((code) => {
        const option = document.createElement("option");
        option.value = code;
        option.textContent = LANGUAGES[code];
        option.lang = LOCALES[code] || code;
        if (code === lang) option.selected = true;
        select.appendChild(option);
      });
      select.addEventListener("change", () => {
        store(select.value);
        showLoader();
        const params = new URLSearchParams(window.location.search);
        params.set("lang", select.value);
        window.location.search = params.toString();
      });
      host.replaceChildren(select);
    });
  }

  // Lays translated question text over questions.json entries.
  function applyQuestions(questions) {
    return questions.map((q) => {
      const text = questionOverlay[q.Question_ID];
      return text ? { ...q, Question_Text: text } : q;
    });
  }

  // Lays translated action text over actions.json entries. Source links keep
  // their URL; only their visible titles are swapped, by position.
  function applyActions(actions) {
    return actions.map((action) => {
      const over = actionOverlay[String(action.id)];
      if (!over) return action;
      const { source_titles, ...rest } = over;
      const merged = deepMerge(action, rest);
      if (Array.isArray(source_titles) && Array.isArray(action.sources_and_resources)) {
        merged.sources_and_resources = action.sources_and_resources.map((src, i) =>
          source_titles[i] ? { ...src, title: source_titles[i] } : src
        );
      }
      return merged;
    });
  }

  // Lays translated case text over map/cases.json entries. Each translated
  // field replaces the English one whole (lists included); names, contacts
  // and links are never in the overlay. Translated cases get _translated.
  function applyCases(cases) {
    return cases.map((c) => {
      const over = caseOverlay[c.id];
      if (!over) return c;
      const merged = { ...c, _translated: true };
      Object.keys(over).forEach((k) => {
        const value = over[k];
        if (Array.isArray(value) ? value.length : value) merged[k] = value;
      });
      return merged;
    });
  }

  // page is "eval" (index.html), "guide" (good.html) or "map" (map.html).
  async function init(page) {
    // The evaluation tool also needs the action overlay: its results link to
    // Guide actions by title.
    const translated = lang !== "en";
    const [en, local, questions, actions, cases] = await Promise.all([
      getJSON("i18n/ui/en.json"),
      translated ? getJSON("i18n/ui/" + lang + ".json") : null,
      translated && page === "eval" ? getJSON("i18n/questions/" + lang + ".json") : null,
      translated && page !== "map" ? getJSON("i18n/actions/" + lang + ".json") : null,
      translated && page === "map" ? getJSON("i18n/cases/" + lang + ".json") : null,
    ]);
    ui = deepMerge(en || {}, local || {});
    questionOverlay = questions || {};
    actionOverlay = actions || {};
    caseOverlay = cases || {};

    applyStatic(page);
    renderSwitcher();
  }

  window.SURE_I18N = {
    lang,
    locale,
    languages: LANGUAGES,
    init,
    t,
    plural,
    label,
    upper,
    formatList,
    withLang,
    showLoader,
    hideLoader,
    localiseInternalLinks,
    applyQuestions,
    applyActions,
    applyCases,
  };
})();

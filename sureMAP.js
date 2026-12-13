// Good Practice Map (map.html).
//
// Cases come from map/cases.json, generated from the D3.1 docx by
// tools/import_map_cases.py (coordinates and filter tags merged in from
// map/case_meta.json). The sidebar filter logic is adapted from the
// highcharts_test prototype: each facet counts how many cases carry a tag once
// the *other* facets and the text search are applied.
//
// Case text is written in English; translated case text from
// i18n/cases/{lang}.json is laid over it (i18n.js applyCases), as is the
// interface around it.
const { createApp } = Vue;
const I18N = window.SURE_I18N;

// The four facet groups, in sidebar order. `labels` is the i18n group used to
// display a tag; country codes are named by the browser (Intl.DisplayNames).
const GROUPS = [
  { key: "country", titleKey: "map.facet_country", field: "country_code" },
  { key: "target", titleKey: "map.facet_target", field: "target", labels: "map_target" },
  { key: "sport", titleKey: "map.facet_sport", field: "sport", labels: "map_sport" },
  { key: "theme", titleKey: "map.facet_theme", field: "theme", labels: "map_theme" },
];

// Key facts shown in the case sidebar, in order.
const FACTS = [
  { key: "fact_lead", field: "lead" },
  { key: "fact_pilot_club", field: "pilot_club" },
  { key: "fact_start", field: "start" },
  { key: "fact_duration", field: "duration" },
  { key: "fact_location", field: "place" },
  { key: "fact_sport", field: "sport_text" },
  { key: "fact_topics", field: "topics" },
];

const COLORS = {
  marker: "#2f5d45",
  land: "#e6e0cb",
  border: "#ffffff",
  sea: "#faf6ec",
};

function tagsOf(item, field) {
  const value = item[field];
  if (Array.isArray(value)) return value.filter(Boolean);
  return value ? [value] : [];
}

function escapeHTML(str) {
  return String(str ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

let regionNames = null;
try {
  regionNames = new Intl.DisplayNames([I18N.locale, "en"], { type: "region" });
} catch (e) {
  /* very old browser: fall back to the codes' English names below */
}
const FALLBACK_COUNTRIES = {
  AT: "Austria", BE: "Belgium", HR: "Croatia", DK: "Denmark", ES: "Spain", FI: "Finland", FR: "France",
  DE: "Germany", HU: "Hungary", IT: "Italy", LU: "Luxembourg", NL: "Netherlands", MK: "North Macedonia",
  PT: "Portugal", RS: "Serbia", GB: "United Kingdom",
};

// Matches the one-column breakpoint in sureMAP.css.
const STACKED_LAYOUT = window.matchMedia("(max-width: 991.98px)").matches;

let topologyPromise = null;
let chart = null;
let modal = null;

// Highcharts sanitises tooltip HTML; keep the case id on the hover card.
Highcharts.AST.allowedAttributes.push("data-case");

// Different locations closer together than this (in degrees) overlap at
// the default zoom, so their pins are set side by side. Cases at exactly
// the same coordinates are not separated: their pins stack.
const NEAR_DEG = 0.5;
const SPREAD_PX = 12;

// Upright "mapmarker" moved dx pixels sideways.
function shiftedMarker(dx) {
  const base = Highcharts.SVGRenderer.prototype.symbols.mapmarker;
  return (x, y, w, h, options) => base(x + dx, y, w, h, options);
}

// Names a shifted symbol for this offset, registering it on first use.
function shiftSymbol(dx) {
  if (!dx) return "mapmarker";
  const name = "mapmarker_" + Math.round(dx);
  if (!Highcharts.SVGRenderer.prototype.symbols[name]) {
    Highcharts.SVGRenderer.prototype.symbols[name] = shiftedMarker(dx);
  }
  return name;
}

// Groups nearby points, then spreads each group's distinct locations
// west to east. Points on the same exact spot share one offset.
function spreadNearby(points) {
  const groups = [];
  points.forEach((p) => {
    const group = groups.find((g) => g.some((q) =>
      Math.abs(q.lat - p.lat) < NEAR_DEG && Math.abs(q.lon - p.lon) < NEAR_DEG));
    if (group) group.push(p);
    else groups.push([p]);
  });
  groups.forEach((group) => {
    const spots = [...new Set(group.map((p) => p.lat + "," + p.lon))]
      .sort((a, b) => Number(a.split(",")[1]) - Number(b.split(",")[1]));
    if (spots.length < 2) return;
    group.forEach((p) => {
      const i = spots.indexOf(p.lat + "," + p.lon);
      p.marker = { symbol: shiftSymbol((i - (spots.length - 1) / 2) * 2 * SPREAD_PX) };
    });
  });
  return points;
}

I18N.init("map").then(() => createApp({
  data() {
    return {
      lang: I18N.lang,
      cases: [],
      filterText: "",
      // Where the filters stack above the map (the one-column layout in
      // sureMAP.css), start them all closed so the map is not pushed far
      // down the page.
      openGroups: STACKED_LAYOUT
        ? { country: false, target: false, sport: false, theme: false }
        : { country: true, target: true, sport: false, theme: false },
      all: { country: [], target: [], sport: [], theme: [] },
      selected: { country: [], target: [], sport: [], theme: [] },
      current: null,
      // True once the map is zoomed or panned away from its starting view.
      viewChanged: false,
    };
  },

  computed: {
    totalCount() {
      return this.cases.length;
    },
    filteredCases() {
      return this.filterItems(null);
    },
    visibleCount() {
      return this.filteredCases.length;
    },
    isFiltered() {
      if (this.filterText.trim()) return true;
      return GROUPS.some((g) => this.selected[g.key].length !== this.all[g.key].length);
    },
    facetGroups() {
      return GROUPS.map((group) => {
        const pool = this.filterItems(group.key);
        const counts = new Map();
        pool.forEach((item) => tagsOf(item, group.field).forEach((tag) => counts.set(tag, (counts.get(tag) || 0) + 1)));

        const selected = this.selected[group.key];
        const options = this.all[group.key]
          .map((value) => ({
            value,
            label: this.tagLabel(group, value),
            count: counts.get(value) || 0,
            selected: selected.includes(value),
          }))
          .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, I18N.locale));

        const present = options.filter((o) => o.count > 0).map((o) => o.count);
        const max = Math.max(...present, 1);
        const flat = present.length > 0 && Math.min(...present) === max;
        options.forEach((o) => (o.share = flat ? 0 : Math.round((o.count / max) * 100)));

        return {
          key: group.key,
          title: this.t(group.titleKey),
          options,
          selectedCount: selected.length,
          total: this.all[group.key].length,
          narrowed: selected.length !== this.all[group.key].length,
        };
      });
    },
  },

  watch: {
    filteredCases(cases) {
      this.scheduleMap(cases);
    },
  },

  methods: {
    t: I18N.t,
    label: I18N.label,

    // Country names come from the translation files (Chrome has no
    // Macedonian region names); the browser's Intl names are a fallback for
    // any code added to the data later.
    countryName(code) {
      if (code === "EU") return this.t("map.multi_country");
      const named = this.label("country", code);
      if (named !== code) return named;
      try {
        if (regionNames) return regionNames.of(code);
      } catch (e) {
        /* fall through */
      }
      return FALLBACK_COUNTRIES[code] || code;
    },

    tagLabel(group, value) {
      return group.labels ? this.label(group.labels, value) : this.countryName(value);
    },

    initials(text) {
      const words = String(text || "").replace(/\(.*?\)/g, "").split(/[\s/–-]+/).filter((w) => /^[A-Za-zÀ-ž]/.test(w));
      const skip = new Set(["of", "the", "and", "for", "with", "in", "on", "de", "la", "des", "und"]);
      const letters = words.filter((w) => !skip.has(w.toLowerCase())).map((w) => w[0].toUpperCase());
      return letters.slice(0, 3).join("") || "•";
    },

    facts(c) {
      return FACTS.map((f) => ({ key: f.key, value: c[f.field] })).filter((f) => f.value);
    },

    // Escapes the contact text, then turns e-mail addresses and URLs into links.
    linkify(text) {
      return escapeHTML(text)
        .replace(/(https?:\/\/[^\s<|]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
        .replace(/([\w.+-]+@[\w-]+\.[\w.-]+)/g, '<a href="mailto:$1">$1</a>');
    },

    searchText(item) {
      const tags = GROUPS.flatMap((g) => tagsOf(item, g.field).map((v) => this.tagLabel(g, v)));
      return [item.title, item.lead, item.summary, item.place, item.topics, item.target_groups, item.sport_text, item.country_label, ...tags]
        .join(" ")
        .toLocaleLowerCase(I18N.locale);
    },

    matchesText(item) {
      const query = this.filterText.trim().toLocaleLowerCase(I18N.locale);
      return !query || item._search.includes(query);
    },

    matchesGroup(item, group) {
      const all = this.all[group.key];
      const selected = this.selected[group.key];
      if (!all.length || selected.length === all.length) return true;
      const tags = tagsOf(item, group.field);
      if (!tags.length) return true;
      return tags.some((tag) => selected.includes(tag));
    },

    // Pass a group key to ignore that group's own constraint (facet counts).
    filterItems(excludeKey) {
      return this.cases.filter(
        (item) => this.matchesText(item) && GROUPS.every((g) => g.key === excludeKey || this.matchesGroup(item, g))
      );
    },

    toggle(key, value) {
      const list = this.selected[key];
      const at = list.indexOf(value);
      if (at === -1) list.push(value);
      else list.splice(at, 1);
    },

    setAll(key, on) {
      this.selected[key] = on ? [...this.all[key]] : [];
    },

    resetFilters() {
      this.filterText = "";
      GROUPS.forEach((g) => (this.selected[g.key] = [...this.all[g.key]]));
    },

    // --- map ---------------------------------------------------------------

    scheduleMap(cases) {
      clearTimeout(this._mapTimer);
      this._mapTimer = setTimeout(() => this.renderMap(cases), 120);
    },

    points(cases) {
      return spreadNearby(cases.map((c) => ({
        id: c.id,
        name: c.title,
        // Azores cases are drawn in an inset off the Portuguese coast; the
        // real coordinates stay in c.lat / c.lon.
        lat: c.map_lat ?? c.lat,
        lon: c.map_lon ?? c.lon,
        country: this.countryName(c.country_code),
        summary: c.summary.length > 170 ? c.summary.slice(0, 167).replace(/\s+\S*$/, "") + "…" : c.summary,
      })));
    },

    async renderMap(cases) {
      if (!topologyPromise) topologyPromise = fetch("map/europe.topo.json").then((r) => r.json());
      const topology = await topologyPromise;
      const data = this.points(cases);

      if (chart) {
        chart.series[2].setData(data, true, false, false);
        return;
      }

      const vm = this;
      // Always frame every case (not just the filtered ones) so the map does
      // not jump around while filtering; the Azores sit at the far west.
      const everyPoint = this.cases.map((c) => [c.map_lon ?? c.lon, c.map_lat ?? c.lat]);
      const insets = [...new Set(this.cases.filter((c) => c.inset).map((c) => c.inset))];

      chart = Highcharts.mapChart("gp-map", {
        chart: {
          map: topology,
          backgroundColor: COLORS.sea,
          style: { fontFamily: '"Barlow", sans-serif' },
          spacing: [8, 8, 8, 8],
        },
        title: { text: "" },
        credits: { style: { color: "rgba(31, 58, 42, 0.35)", fontSize: "10px" } },
        mapView: {
          fitToGeometry: { type: "MultiPoint", coordinates: everyPoint },
          padding: [36, 36, 36, 36],
        },
        mapNavigation: {
          enabled: true,
          buttonOptions: { verticalAlign: "bottom", theme: { fill: "#fff", stroke: "#d8d0b6", r: 6 } },
        },
        legend: { enabled: false },
        accessibility: {
          description: vm.t("map.list_heading"),
        },
        tooltip: {
          useHTML: true,
          outside: true,
          backgroundColor: "none",
          borderWidth: 0,
          shadow: false,
          padding: 0,
          distance: 16,
          // Let the pointer move onto the card so it can be clicked.
          stickOnContact: true,
          hideDelay: 250,
          formatter() {
            const p = this.point;
            return `<div class="map-bubble map-bubble--link" role="button" tabindex="0" data-case="${escapeHTML(p.id)}">
                <div class="map-bubble__subtitle">${escapeHTML(p.country)}</div>
                <div class="map-bubble__title">${escapeHTML(p.name)}</div>
                <p class="map-bubble__desc">${escapeHTML(p.summary)}</p>
                <div class="map-bubble__hint">${escapeHTML(vm.t("map.tooltip_open"))} &rarr;</div>
              </div>`;
          },
        },
        // No marker clustering: it moved markers to the cluster's average
        // position (Zagreb + Graz showed up in Slovenia), and setData([])
        // left the old cluster markers on the map when nothing matched.
        // Every case is drawn at its own coordinates (see spreadNearby).
        series: [
          {
            name: "Europe",
            borderColor: COLORS.border,
            borderWidth: 0.8,
            nullColor: COLORS.land,
            enableMouseTracking: false,
            accessibility: { enabled: false },
          },
          {
            // Labels for inset areas (the Azores, drawn off the Portuguese coast).
            type: "mappoint",
            name: "insets",
            enableMouseTracking: false,
            accessibility: { enabled: false },
            marker: { enabled: false },
            data: insets.map((inset) => ({ name: vm.t("map.inset_" + inset), lat: 40.25, lon: -12.8 })),
            dataLabels: {
              enabled: true,
              format: "{point.name}",
              style: { fontSize: "11px", fontWeight: "600", color: "#5c6f63", textOutline: "none", fontStyle: "italic" },
            },
          },
          {
            type: "mappoint",
            name: vm.t("map.page_title"),
            data,
            color: COLORS.marker,
            cursor: "pointer",
            // Hover the pin under the pointer, not the nearest one, so each
            // pin of a side-by-side pair shows its own card.
            directTouch: true,
            stickyTracking: false,
            marker: { symbol: "mapmarker", radius: 11, lineWidth: 1, lineColor: "#fff" },
            // Map points label themselves with their name by default; the
            // pins stay unlabelled and the name shows in the hover card.
            dataLabels: { enabled: false },
            accessibility: {
              point: { descriptionFormat: "{name}, {country}" },
            },
            point: {
              events: {
                click() {
                  vm.openCase(this.id);
                },
              },
            },
          },
        ],
      });

      // Remember the starting view, and show "Reset view" once it changes.
      // Highcharts refits the map when the chart is resized at the starting
      // view, so the remembered view is refreshed then.
      const mapView = chart.mapView;
      let home = { center: [...mapView.center], zoom: mapView.zoom };
      const atHome = () =>
        Math.abs(mapView.zoom - home.zoom) < 0.01 &&
        Math.abs(mapView.center[0] - home.center[0]) < 0.01 &&
        Math.abs(mapView.center[1] - home.center[1]) < 0.01;
      Highcharts.addEvent(mapView, "afterSetView", () => {
        this.viewChanged = !atHome();
      });
      Highcharts.addEvent(chart, "afterSetChartSize", () => {
        if (!this.viewChanged) home = { center: [...mapView.center], zoom: mapView.zoom };
      });
      this._homeView = () => home;
    },

    resetView() {
      if (!chart) return;
      const { center, zoom } = this._homeView();
      chart.mapView.setView(center, zoom);
      this.viewChanged = false;
    },

    // --- case modal ----------------------------------------------------------

    caseURL(id) {
      const params = new URLSearchParams(window.location.search);
      if (id) params.set("case", id);
      else params.delete("case");
      const query = params.toString();
      return window.location.pathname + (query ? "?" + query : "");
    },

    openCase(id, { push = true } = {}) {
      const found = this.cases.find((c) => c.id === id);
      if (!found) return;
      this.current = found;
      if (push) history.pushState({ case: id }, "", this.caseURL(id));
      this.$nextTick(() => {
        modal.show();
        const scroller = document.querySelector("#caseModal .case-scroll");
        if (scroller) scroller.scrollTop = 0;
      });
    },

    // Closing the modal (button, Esc, backdrop) steps back out of the
    // ?case= history entry, so Back/Forward behave like page navigation.
    onModalHidden() {
      if (history.state && history.state.case) history.back();
      else history.replaceState(null, "", this.caseURL(null));
    },

    onPopState(event) {
      const id = event.state && event.state.case;
      if (id) this.openCase(id, { push: false });
      else if (modal) modal.hide();
    },

    downloadPDF(c) {
      const payload = {
        ...c,
        lang: I18N.lang,
        country_name: this.countryName(c.country_code),
        tag_labels: [
          ...c.target.map((v) => this.label("map_target", v)),
          ...c.sport.map((v) => this.label("map_sport", v)),
          ...c.theme.map((v) => this.label("map_theme", v)),
        ],
        labels: Object.fromEntries(
          ["fact_lead", "fact_pilot_club", "fact_start", "fact_duration", "fact_location", "fact_sport", "fact_topics", "target_groups",
            "summary", "actors", "roles", "barriers", "outcomes", "recommendations", "resources", "website", "contact"]
            .map((k) => [k, this.t("map." + k)])
        ),
      };
      const form = document.createElement("form");
      form.method = "POST";
      form.action = "utilities/case_pdf.php";
      form.target = "_blank";
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "payload";
      input.value = JSON.stringify(payload);
      form.appendChild(input);
      document.body.appendChild(form);
      form.submit();
      document.body.removeChild(form);
    },
  },

  async created() {
    try {
      const response = await fetch("map/cases.json");
      const cases = I18N.applyCases(await response.json());
      this.cases = cases.map((c) => ({ ...c, _search: "" }));
      this.cases.forEach((c) => (c._search = this.searchText(c)));

      GROUPS.forEach((group) => {
        const values = new Set();
        this.cases.forEach((c) => tagsOf(c, group.field).forEach((tag) => values.add(tag)));
        this.all[group.key] = [...values];
        this.selected[group.key] = [...values];
      });
    } catch (error) {
      console.error("Error loading good practices:", error);
    }
    this.$nextTick(I18N.hideLoader);
  },

  mounted() {
    const el = document.getElementById("caseModal");
    modal = bootstrap.Modal.getOrCreateInstance(el);
    el.addEventListener("hidden.bs.modal", () => this.onModalHidden());
    window.addEventListener("popstate", (e) => this.onPopState(e));

    // The hover card is drawn outside the chart, so catch its clicks here.
    document.addEventListener("click", (e) => {
      const card = e.target.closest(".map-bubble[data-case]");
      if (!card) return;
      if (chart && chart.tooltip) chart.tooltip.hide(0);
      this.openCase(card.dataset.case);
    });

    // Wait for the data, then draw the map and honour ?case= deep links.
    const ready = () => {
      if (!this.cases.length) return setTimeout(ready, 50);
      this.scheduleMap(this.filteredCases);
      const id = new URLSearchParams(window.location.search).get("case");
      if (id) {
        history.replaceState({ base: true }, "", this.caseURL(null));
        this.openCase(id);
      }
    };
    ready();
  },
}).mount("#SUREappMAP"));

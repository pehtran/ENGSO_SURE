const { createApp } = Vue;
const I18N = window.SURE_I18N;

// Translations load first so the guide never flashes English text.
I18N.init("guide").then(() => createApp({
  data() {
    return {
      actions: [],
      modal_data: false,
      searchQuery: "",
      // Solid, saturated tag colors — deliberately a different family (dark,
      // vivid) from the pale tan/blue/lavender used by the filter buttons
      // above, so a bubble's category tag is never mistaken for a filter.
      categoryColors: {
        "SOCIAL SUPPORT": "#c2410c",
        COACHING: "#92400e",
        "FINANCIAL STABILITY": "#4d7c0f",
        PARTICIPATION: "#047857",
        FACILITIES: "#0f766e",
        GOVERNANCE: "#be185d",
      },
      categoryHeaderImages: {
        "SOCIAL SUPPORT": "images/headers/social support.png",
        COACHING: "images/headers/coaching.png",
        "FINANCIAL STABILITY": "images/headers/financial stability.png",
        PARTICIPATION: "images/headers/participation.png",
        FACILITIES: "images/headers/facilities.png",
        GOVERNANCE: "images/headers/governance.png",
      },
      dev_areas: {
        "SOCIAL SUPPORT": true,
        COACHING: true,
        GOVERNANCE: true,
        "FINANCIAL STABILITY": true,
        FACILITIES: true,
        PARTICIPATION: true,
      },
      // Whether the action is something to do before a crisis, during/after
      // one, or both. Stored per action in actions.json under "tags".
      crisis_stages: {
        "PREPARATION FOR CRISIS": true,
        "RESPONSE TO CRISIS": true,
      },
      crisis_types: {
        "NATURAL DISASTERS": true,
        CONFLICT: true,
        PANDEMICS: true,
        "ECONOMIC CRISIS": true,
      },
      target_groups: {
        CHILDREN: true,
        WOMEN: true,
        "LOW-INCOME": true,
        "REFUGEES AND MIGRANTS": true,
      },
      selectedDevelopmentAreas: [
        "COACHING",
        "GOVERNANCE",
        "FINANCIAL STABILITY",
        "FACILITIES",
        "PARTICIPATION",
        "SOCIAL SUPPORT",
      ],
      selectedCrisisStages: ["PREPARATION FOR CRISIS", "RESPONSE TO CRISIS"],
      selectedCrises: [
        "NATURAL DISASTERS",
        "CONFLICT",
        "PANDEMICS",
        "ECONOMIC CRISIS",
      ],
      selectedTargetGroups: [
        "CHILDREN",
        "WOMEN",
        "LOW-INCOME",
        "REFUGEES AND MIGRANTS",
      ],
    };
  },
  computed: {
    filteredActionsList() {
      const query = this.searchQuery ? this.searchQuery.toLowerCase().trim() : "";

      return this.actions.filter((action) => {
        const crisisKeys = action.crysis_type.map((t) => t.toUpperCase());
        const targetKeys = action.target_group.map((g) => g.toUpperCase());
        const devAreaKeys = action.development_area.map((a) => a.toUpperCase());
        const stageKeys = (action.tags || []).map((t) => t.toUpperCase());

        const selectedCrisisUpper = this.selectedCrises.map((c) => c.toUpperCase());
        const selectedDevUpper = this.selectedDevelopmentAreas.map((d) => d.toUpperCase());
        const selectedTargetUpper = this.selectedTargetGroups.map((g) => g.toUpperCase());
        const selectedStageUpper = this.selectedCrisisStages.map((s) => s.toUpperCase());

        const crisisMatch = crisisKeys.some((k) => selectedCrisisUpper.includes(k));
        const devMatch = devAreaKeys.some((k) => selectedDevUpper.includes(k));
        const targetMatch = targetKeys.some((k) => selectedTargetUpper.includes(k));
        // An action with no stage recorded yet stays visible rather than
        // silently dropping out of the map.
        const stageMatch =
          stageKeys.length === 0 || stageKeys.some((k) => selectedStageUpper.includes(k));

        const searchFields = [
          action.title,
          action.description,
          action.category,
          this.label("competency", action.category),
          ...(action.tags || []),
        ]
          .join(" ")
          .toLowerCase();
        const searchMatch = query === "" || searchFields.includes(query);

        return stageMatch && crisisMatch && devMatch && targetMatch && searchMatch;
      });
    },
  },
  async created() {
    await this.loadActions();
    this.$nextTick(I18N.hideLoader);
  },
  mounted() {
    const urlParams = new URLSearchParams(window.location.search);
    const category_param = urlParams.get("category");
    if (category_param) {
      this.selectedDevelopmentAreas = [category_param.toUpperCase()];
    }

    this.$nextTick(() => {
      this.initAnimations();
    });
  },
  watch: {
    filteredActionsList() {
      this.$nextTick(() => {
        this.initAnimations();
      });
    },
  },
  methods: {
    t: I18N.t,
    label: I18N.label,
    // Filter pills, category tags and badges are shown in capitals.
    upperLabel(group, id) {
      return I18N.upper(I18N.label(group, id));
    },
    getPillStyle(category) {
      const bg = this.categoryColors[category.toUpperCase()] || "#70cbff";
      return { background: bg };
    },
    getCategoryColor(category) {
      return this.categoryColors[category?.toUpperCase()] || "#6b7280";
    },
    getHeaderImage(category) {
      return this.categoryHeaderImages[category?.toUpperCase()] || null;
    },
    // The case examples of an action that have something to show. An action
    // with none gets the "coming soon" card instead of an empty one.
    caseExamples(list) {
      if (!Array.isArray(list)) return [];
      return list.filter(
        (ce) =>
          ce &&
          (ce.organization ||
            ce.context ||
            ce.quote ||
            ce.outcome ||
            (ce.key_approaches && ce.key_approaches.length))
      );
    },
    async loadActions() {
      try {
        const response = await fetch("./actions.json");
        this.actions = I18N.applyActions(await response.json());
        this.openActionFromURLParam();
      } catch (error) {
        console.error("Error loading actions:", error);
      }
    },
    openActionFromURLParam() {
      const params = new URLSearchParams(window.location.search);
      const actionId = params.get("action");
      if (!actionId) return;

      const action = this.actions.find((a) => String(a.id) === actionId);
      if (!action) return;

      this.modal_data = action;
      this.$nextTick(() => {
        const modalEl = document.getElementById("exampleModal");
        if (modalEl && window.bootstrap) {
          bootstrap.Modal.getOrCreateInstance(modalEl).show();
        }
      });
    },
    modal_data_insert(action) {
      this.modal_data = action;
    },
    // The action text is already translated; tag lists are swapped for their
    // display labels here, while category stays English so the PDF can pick
    // the category colour. Fixed PDF labels come from i18n/ui/{lang}.json.
    downloadActionPDF(action) {
      const labels = (group, list) => (list || []).map((id) => this.label(group, id));
      const payload = {
        ...action,
        lang: I18N.lang,
        category_label: this.label("competency", action.category),
        tags: labels("crisis_stage", action.tags),
        development_area: labels("competency", action.development_area),
        crysis_type: labels("crisis_type", action.crysis_type),
        target_group: labels("target_group", action.target_group),
      };

      const form = document.createElement("form");
      form.method = "POST";
      form.action = "utilities/action_pdf.php";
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
    initAnimations() {
      anime.remove(".bubble-item");
      const bubbles = document.querySelectorAll(".bubble-item");
      if (!bubbles.length) return;

      anime({
        targets: Array.from(bubbles),
        scale: [0, 1],
        opacity: [0, 1],
        duration: 500,
        easing: "easeOutBack",
        delay: anime.stagger(40, { from: "center" }),
        complete: () => {
          bubbles.forEach((bubble) => {
            anime({
              targets: bubble,
              translateX: () => anime.random(-5, 5),
              translateY: () => anime.random(-5, 5),
              duration: 3000 + Math.random() * 2000,
              easing: "easeInOutSine",
              direction: "alternate",
              loop: true,
            });
          });
        },
      });
    },
  },
}).mount("#SUREappGP"));

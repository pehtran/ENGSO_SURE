const { createApp, nextTick } = Vue;
const I18N = window.SURE_I18N;

// Translations load first so the questionnaire never flashes English text.
I18N.init("eval").then(() => createApp({
  data() {
    return {
      questions: [],
      actions: [],
      currentStep: 0,
      maxStepReached: 0,
      reviewReturnStep: null,
    };
  },
  computed: {
    progress() {
      if (!this.questions.length) return 0;
      const reached = Math.min(this.maxStepReached, this.questions.length);
      return (reached / this.questions.length) * 100;
    },
    progressPercentRounded() {
      return Math.round(this.progress);
    },
    trackLabel() {
      if (!this.questions.length) return "";
      if (this.currentStep >= this.questions.length) return this.t("eval.all_answered");
      return this.t("eval.track_label", { n: this.currentStep + 1, total: this.questions.length });
    },
    categoryAverages() {
      if (!this.questions.length) return [];
      const categories = [...new Set(this.questions.map((q) => q.Competency))];
      return categories.map((cat) => {
        const group = this.questions.filter((q) => q.Competency === cat);
        const sum = group.reduce((acc, q) => acc + (q.Result || 0), 0);
        return {
          competency: cat,
          average: parseFloat((sum / group.length).toFixed(1)),
          count: group.length,
          weight: 1,
        };
      });
    },
    // Cooperation isn't its own question set — it's recycled from the
    // partnership question already asked within each of the other six
    // competencies (tagged Secondary_Competency in questions.json), so its
    // answers are entirely shared with those competencies rather than
    // independently gathered.
    cooperationAverage() {
      const group = this.questions.filter((q) => q.Secondary_Competency === "Cooperation");
      if (!group.length) return null;
      const sum = group.reduce((acc, q) => acc + (q.Result || 0), 0);
      return {
        competency: "Cooperation",
        average: parseFloat((sum / group.length).toFixed(1)),
        count: group.length,
        // Because every one of these answers already counts fully toward its
        // home competency, Cooperation only counts as half a competency
        // toward the overall score — otherwise those answers would be
        // double-counted in the headline average.
        weight: 0.5,
      };
    },
    // The full set of competencies shown in the results: the six directly
    // surveyed ones plus the derived Cooperation score.
    allCategoryAverages() {
      return this.cooperationAverage ? [...this.categoryAverages, this.cooperationAverage] : this.categoryAverages;
    },
    overallAverage() {
      if (!this.allCategoryAverages.length) return 0;
      const totalWeight = this.allCategoryAverages.reduce((acc, c) => acc + c.weight, 0);
      const sum = this.allCategoryAverages.reduce((acc, c) => acc + c.average * c.weight, 0);
      return parseFloat((sum / totalWeight).toFixed(1));
    },
    overallPercent() {
      return Math.round((this.overallAverage / 5) * 100);
    },
    overallTier() {
      return this.tierInfo(this.overallAverage);
    },
    // A dynamic overall verdict that names the visitor's own weakest (or, if
    // all strong, still-improvable) competencies, so the headline reads as
    // a response to their specific answers rather than a generic verdict.
    // The sentence templates live in i18n/ui/{lang}.json (eval.verdict).
    overallVerdictText() {
      const tier = this.overallTier;
      const name = (c) => this.label("competency", c.competency);
      const priorityCats = this.allCategoryAverages.filter((c) => c.average < 2.5).map(name);
      const buildingCats = this.allCategoryAverages.filter((c) => c.average >= 2.5 && c.average < 4).map(name);

      if (tier.className === "is-priority") {
        const list = this.formatList(priorityCats.length ? priorityCats : buildingCats);
        return this.t("eval.verdict.priority", { list });
      }
      if (tier.className === "is-building") {
        if (priorityCats.length) {
          return this.t("eval.verdict.building_with_priority", { list: this.formatList(priorityCats) });
        }
        return this.t("eval.verdict.building", { list: this.formatList(buildingCats) });
      }
      const watchList = buildingCats.length ? buildingCats : this.allCategoryAverages.map(name);
      return this.t("eval.verdict.strong", { list: this.formatList(watchList) });
    },
  },
  async created() {
    await Promise.all([this.loadQuestions(), this.loadActions()]);
    this.$nextTick(I18N.hideLoader);
  },
  methods: {
    t: I18N.t,
    label: I18N.label,
    escapeHTML(str) {
      return String(str ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
    },
    async loadActions() {
      try {
        const response = await fetch("./actions.json");
        this.actions = I18N.applyActions(await response.json());
      } catch (error) {
        console.error("Error loading actions:", error);
      }
    },
    // Matches on an action's primary category first. Cooperation has no
    // primary-category actions of its own (it's a derived competency), so it
    // falls back to actions that list "cooperation" among their secondary
    // development_area tags instead.
    actionsForCompetency(competency) {
      const upper = competency.toUpperCase();
      const primary = this.actions.filter((a) => a.category && a.category.toUpperCase() === upper);
      if (primary.length) return primary;
      return this.actions.filter((a) => (a.development_area || []).some((d) => d.toUpperCase() === upper));
    },
    // Red/amber/green colour coding for weak/moderate/strong scores — this
    // was well received in user testing, so the score ring, meter and left
    // border for each competency are coloured by tier rather than by the
    // competency's own brand colour (that colour is reserved for the action
    // links, which carry it through into the Crisis Resilience Guide ribbons).
    tierColor(tierClassName) {
      if (tierClassName === "is-priority") return "#dc3545";
      if (tierClassName === "is-building") return "#e0a800";
      return "#198754";
    },
    // Joins names with the language's own "and" (Intl.ListFormat).
    formatList(items) {
      return I18N.formatList(items);
    },
    // Personalised per-competency verdict, falling back to the generic
    // tier copy if this competency has no bespoke text.
    competencyMessage(competency, avg) {
      const tier = this.tierInfo(avg);
      const key = `eval.competency_copy.${competency?.toUpperCase()}.${tier.key}`;
      const text = this.t(key);
      return text === key ? tier.copy : text;
    },
    actionPillHTML(action) {
      const href = I18N.withLang(`good.html?action=${encodeURIComponent(action.id)}`);
      return `<a href="${href}" target="_blank" rel="noopener" class="result-action-pill">${this.escapeHTML(action.title)}</a>`;
    },
    // Single source of truth for the three score tiers, shared by the
    // overall headline score and every per-competency card below it.
    tierInfo(avg) {
      const key = avg < 2.5 ? "priority" : avg < 4 ? "building" : "strong";
      return {
        key,
        className: "is-" + key,
        label: this.t(`eval.tier.${key}.label`),
        copy: this.t(`eval.tier.${key}.copy`),
        actionsLabel: this.t(`eval.tier.${key}.actions`),
      };
    },
    async loadQuestions() {
      try {
        const response = await fetch("./questions.json");
        const data = await response.json();

        // 1. Get the array from the JSON
        let fetchedQuestions = I18N.applyQuestions(data.questions);

        // 2. Fisher-Yates Shuffle Algorithm
        for (let i = fetchedQuestions.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [fetchedQuestions[i], fetchedQuestions[j]] = [fetchedQuestions[j], fetchedQuestions[i]];
        }

        // 3. Assign the shuffled array to Vue
        this.questions = fetchedQuestions;

        // Animate the first question
        nextTick(() => this.animateIn());

        console.log("Questions randomized successfully!");
      } catch (error) {
        console.error("Error loading or shuffling questions:", error);
      }
    },
    nextQuestion() {
      setTimeout(() => {
        this.currentStep++;

        if (this.currentStep > this.maxStepReached) {
          this.maxStepReached = this.currentStep;
        }

        if (this.currentStep < this.questions.length) {
          nextTick(() => this.animateIn());
        } else {
          // All questions answered!
          // Wait for the results div to show up, then draw the chart.
          nextTick(() => {
            this.renderSpiderChart();
            this.renderResultSummary();
          });
        }
      }, 300);
    },
    // Called whenever an answer is selected. If the user is reviewing/editing
    // a previously answered question (jumped back via the dot navigation),
    // send them back to where they came from instead of stepping forward
    // one question at a time.
    handleAnswer() {
      if (this.reviewReturnStep === null) {
        this.nextQuestion();
        return;
      }

      const returnStep = this.reviewReturnStep;
      this.reviewReturnStep = null;

      setTimeout(() => {
        this.currentStep = returnStep;

        if (this.currentStep < this.questions.length) {
          nextTick(() => this.animateIn());
        } else {
          nextTick(() => {
            this.renderSpiderChart();
            this.renderResultSummary();
          });
        }
      }, 300);
    },
    // Dot navigation: only questions already reached can be jumped to,
    // so users can revisit and change past answers but never skip ahead.
    goToQuestion(index) {
      if (index > this.maxStepReached || index === this.currentStep) return;

      if (this.reviewReturnStep === null) {
        this.reviewReturnStep = this.currentStep;
      }

      this.currentStep = index;
      nextTick(() => this.animateIn());
    },
    animateIn() {
      // Check if anime actually exists before calling it to prevent the crash
      if (typeof anime !== "undefined") {
        anime({
          targets: ".question-card", // Ensure your HTML div has class="question-card"
          translateX: [0, 0],
          translateY: [50, 0],
          opacity: [0, 1],
          duration: 1000,
          easing: "easeOutQuart",
        });
      } else {
        console.error("Anime.js is not loaded! Check your script tags.");
      }
    },
    renderSpiderChart() {
      const categories = this.allCategoryAverages.map((c) => I18N.upper(this.label("competency", c.competency)));
      const resultData = this.allCategoryAverages.map((c) => c.average);

      Highcharts.chart("container", {
        chart: {
          polar: true,
          type: "area",
          backgroundColor: "transparent",
          style: { fontFamily: '"Barlow", sans-serif' },
        },
        title: {
          text: "",
        },
        pane: {
          size: "80%",
        },
        xAxis: {
          categories: categories,
          tickmarkPlacement: "on",
          lineWidth: 0,
          labels: {
            style: {
              color: "#1f3a2a",
              fontFamily: '"Barlow Condensed", sans-serif',
              fontWeight: "600",
              fontSize: "12px",
              letterSpacing: "0.03em",
            },
          },
        },
        yAxis: {
          gridLineInterpolation: "polygon",
          gridLineColor: "rgba(63, 107, 82, 0.18)",
          lineWidth: 0,
          min: 0,
          max: 5, // Set max to 5 to match the 1-5 radio scale
          tickInterval: 1,
          labels: {
            style: { color: "rgba(31, 58, 42, 0.55)", fontSize: "11px" },
          },
        },
        tooltip: {
          shared: true,
          pointFormat: '<span style="color:{series.color}">{series.name}: <b>{point.y}</b></span><br/>',
          backgroundColor: "#faf6ec",
          borderColor: "#eab53c",
          style: { fontFamily: '"Barlow", sans-serif', color: "#1f3a2a" },
        },
        legend: {
          enabled: false,
        },
        series: [
          {
            name: this.t("eval.chart_series"),
            data: resultData,
            pointPlacement: "on",
            color: "#eab53c",
            lineWidth: 3,
            fillColor: "rgba(234, 181, 60, 0.28)",
            marker: { fillColor: "#2f5d45", lineColor: "#fff", lineWidth: 2, radius: 5 },
          },
        ],
        credits: {
          style: { color: "rgba(31, 58, 42, 0.35)", fontSize: "10px" },
        },
        responsive: {
          rules: [
            {
              condition: { maxWidth: 500 },
              chartOptions: {
                pane: { size: "70%" },
              },
            },
          ],
        },
      });
    },
    renderResultSummary() {
      let html = `<div class="results-breakdown">
        <div class="results-breakdown-head">
          <span class="results-eyebrow">${this.t("eval.breakdown_eyebrow")}</span>
          <h3>${this.t("eval.breakdown_title")}</h3>
          <p>${this.t("eval.breakdown_intro")}</p>
        </div>
        <div class="results-list">`;

      this.allCategoryAverages.forEach(({ competency: cat, average: avg, count }) => {
        const pct = Math.round((avg / 5) * 100);
        const tier = this.tierInfo(avg);
        const ragColor = this.tierColor(tier.className);
        const primary = this.actionsForCompetency(cat);
        const catName = this.escapeHTML(this.label("competency", cat));

        let actionsHTML = "";
        if (primary.length) {
          actionsHTML += `<div class="result-actions-label">${tier.actionsLabel}</div>
          <div class="result-actions">${primary.slice(0, 2).map((a) => this.actionPillHTML(a)).join("")}</div>`;
        }
        const exploreHref = I18N.withLang(`good.html?category=${encodeURIComponent(cat)}`);
        actionsHTML += `<a href="${exploreHref}" target="_blank" rel="noopener" class="result-explore-all">${this.escapeHTML(this.t("eval.explore_all", { competency: this.label("competency", cat) }))} &rarr;</a>`;

        html += `
      <article class="result-row" style="--cat-color:${ragColor}">
        <div class="result-meter" style="--cat-pct:${pct}">
          <span class="result-meter-value">${avg}<small>/5</small></span>
        </div>
        <div class="result-row-body">
          <span class="result-status-chip ${tier.className}">${tier.label}</span>
          <h4 class="result-row-heading">${catName}</h4>
          <span class="result-card-basis">${I18N.plural("eval.based_on", count)}</span>
          <p class="result-card-copy">${this.competencyMessage(cat, avg)}</p>
          ${actionsHTML}
        </div>
      </article>`;
      });

      html += `</div></div>`;
      return html;
    },
    downloadResults() {
      // Map competency averages to the summarized export format, reusing the
      // same tier thresholds/copy as the on-screen breakdown (tierInfo).
      const summaryData = this.allCategoryAverages.map(({ competency: cat, average: avg, count }) => {
        const tier = this.tierInfo(avg);

        return {
          competency: this.label("competency", cat),
          averageScore: avg,
          questionCount: count,
          status: tier.label,
          performingWell: tier.className === "is-strong",
          recommendation: this.competencyMessage(cat, avg),
        };
      });

      // Create the final object to download
      // Competency names go out already translated; the PDF's own fixed
      // labels come from i18n/ui/{lang}.json on the PHP side.
      const exportBlob = {
        lang: I18N.lang,
        exportDate: new Date().toISOString(),
        overallResults: summaryData,
        rawDetails: this.questions.map((q) => ({
          ...q,
          Competency: this.label("competency", q.Competency),
        })),
      };

      // Create a hidden form to send data via POST to a new tab
      const form = document.createElement("form");
      form.method = "POST";
      form.action = "utilities/test.php";
      form.target = "_blank"; // This forces the new tab

      const input = document.createElement("input");
      input.type = "textarea";
      input.name = "payload";
      input.value = JSON.stringify(exportBlob);

      form.appendChild(input);
      document.body.appendChild(form);
      form.submit();
      document.body.removeChild(form);
    },
    reset_form() {
      this.questions.forEach((q) => {
        q.Result = null;
      });
      this.currentStep = 0;
      this.maxStepReached = 0;
      this.reviewReturnStep = null;
    },
  },
}).mount("#SUREapp"));

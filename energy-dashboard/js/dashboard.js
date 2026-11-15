/* ==========================================================
   Energy dashboard — page initialization
   Loads the data once, wires the controls, and re-renders
   every section from client-side filtering.
   ========================================================== */
window.EnergyDashboard = window.EnergyDashboard || {};

(function (ED) {
  'use strict';

  const qs = (sel, root = document) => root.querySelector(sel);
  const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const context = {
    data: null,
    state: ED.filters.state,
    topRegionMetric: 'avg',
    showInterchange: false
  };

  function showError(message) {
    const banner = qs('#dash-error');
    const loading = qs('#dash-loading');
    const body = qs('#dash-body');

    if (loading) loading.hidden = true;
    if (body) body.hidden = true;

    if (banner) {
      banner.hidden = false;
      banner.textContent = message;
    }
  }

  function renderAll() {
    try {
      ED.demand.render(context);
      ED.forecast.render(context);
      ED.grid.render(context);
      ED.regional.render(context);
      ED.filters.writeUrl();
      updateContextLabels();
    } catch (err) {
      console.error('[energy-dashboard] render failed', err);
      showError('Something went wrong while drawing the charts. Details are in the browser console.');
    }
  }

  /* Every "showing X for Y" caption on the page. */
  function updateContextLabels() {
    const region = (context.regions || []).find(
      (row) => row.respondent === context.state.respondent
    );
    const name = region ? region.respondent_name : context.state.respondent;

    qsa('[data-context-region]').forEach((node) => { node.textContent = name; });
    qsa('[data-context-range]').forEach((node) => { node.textContent = ED.filters.rangeLabel(); });
  }

  function buildRegionSelect(regions) {
    const select = qs('#region-select');
    if (!select) return;

    select.innerHTML = '';

    regions.forEach((region) => {
      const option = document.createElement('option');
      option.value = region.respondent;
      option.textContent = `${region.respondent_name} (${region.respondent})`;
      select.append(option);
    });

    select.value = context.state.respondent;
    select.addEventListener('change', () => {
      context.state.respondent = select.value;
      renderAll();
    });
  }

  function buildRangeButtons() {
    const wrap = qs('#range-filter');
    if (!wrap) return;

    ED.filters.RANGES.forEach((range) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'range-btn';
      button.dataset.range = range.id;
      button.textContent = range.days ? range.label.replace(' days', 'd').replace('1 year', '1y') : 'All';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(range.id === context.state.range));

      if (range.id === context.state.range) button.classList.add('is-active');

      button.addEventListener('click', () => {
        context.state.range = range.id;

        qsa('.range-btn', wrap).forEach((other) => {
          const active = other === button;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-selected', String(active));
        });

        renderAll();
      });

      wrap.append(button);
    });
  }

  /* Two small segmented toggles: top-region metric and interchange overlay. */
  function buildToggles() {
    qsa('[data-toggle-group]').forEach((group) => {
      qsa('button', group).forEach((button) => {
        button.addEventListener('click', () => {
          qsa('button', group).forEach((other) => {
            const active = other === button;
            other.classList.toggle('is-active', active);
            other.setAttribute('aria-pressed', String(active));
          });

          const key = group.dataset.toggleGroup;
          const value = button.dataset.value;

          if (key === 'top-region-metric') context.topRegionMetric = value;
          if (key === 'interchange') context.showInterchange = value === 'on';

          renderAll();
        });
      });
    });
  }

  /* Anchor nav: highlight the section currently in view. */
  function initSectionNav() {
    const links = qsa('.dash-nav__link');
    const sections = links
      .map((link) => qs(link.getAttribute('href')))
      .filter(Boolean);

    if (!sections.length || !('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;

        links.forEach((link) => {
          const active = link.getAttribute('href') === `#${entry.target.id}`;
          link.classList.toggle('is-active', active);
          if (active) link.setAttribute('aria-current', 'true');
          else link.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });

    sections.forEach((section) => observer.observe(section));
  }

  /* The target section was hidden while loading, so the browser's own
     jump-to-anchor did nothing. Redo it once the content exists. */
  function scrollToHash() {
    if (!window.location.hash) return;

    const target = qs(window.location.hash);
    if (target) target.scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  function showSampleNotice(meta) {
    const notice = qs('#sample-notice');
    if (!notice) return;

    notice.hidden = false;

    const stamp = qs('#sample-generated', notice);
    const generated = meta.regional_summary && meta.regional_summary.generated_at;

    if (stamp && generated) stamp.textContent = generated.slice(0, 10);
  }

  async function boot() {
    if (typeof Plotly === 'undefined') {
      showError('The charting library could not be loaded. Check your network connection and reload.');
      return;
    }

    try {
      const loaded = await ED.data.loadAll();

      context.data = loaded.data;
      context.regions = ED.filters.init(loaded.data);

      if (!context.regions.length) {
        showError('Dashboard data is currently unavailable — no balancing authorities were found in the export.');
        return;
      }

      buildRegionSelect(context.regions);
      buildRangeButtons();
      buildToggles();

      qs('#dash-loading').hidden = true;
      qs('#dash-body').hidden = false;

      if (loaded.isSample) showSampleNotice(loaded.meta);

      renderAll();
      initSectionNav();
      scrollToHash();

      /* Plotly needs a nudge when a hidden container becomes visible. */
      window.setTimeout(() => {
        qsa('.js-plotly-plot').forEach((node) => Plotly.Plots.resize(node));
      }, 60);
    } catch (err) {
      console.error('[energy-dashboard] data load failed', err);
      showError('Dashboard data is currently unavailable. Please try again later.');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window.EnergyDashboard);

import './stl-stage.js';
import { PROFILE, PROJECTS, getFeaturedModels, getProjectBySlug } from './projects.js';

const appEl = document.getElementById('app');
const heroStage = document.getElementById('hero-stage');
const navLinks = [...document.querySelectorAll('.nav-link')];

const state = {
  moreOpen: false,
  stimMode: 'hash',
  activeModel: null,
  modelMeta: null
};

const featuredModels = getFeaturedModels();

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNumber(n) {
  return typeof n === 'number' ? n.toLocaleString('en-US') : '';
}

function parseRoute() {
  const raw = (window.location.hash || '#/').replace(/^#/, '');
  const cleaned = raw.replace(/^\/+|\/+$/g, '');
  if (!cleaned) return { name: 'home' };
  const parts = cleaned.split('/');
  if (parts[0] === 'projects') {
    if (parts[1]) return { name: 'project', slug: decodeURIComponent(parts[1]) };
    return { name: 'projects' };
  }
  if (parts[0] === 'portfolio' || parts[0] === 'about') {
    return { name: 'portfolio' };
  }
  return { name: 'home' };
}

function updateNav(routeName) {
  const activeKey = routeName === 'project' ? 'projects' : routeName;
  for (const link of navLinks) {
    link.classList.toggle('is-active', link.dataset.route === activeKey);
  }
  document.body.classList.toggle('route-secondary', routeName === 'projects' || routeName === 'portfolio');
  document.body.classList.toggle('route-project', routeName === 'project');
}

function renderHome() {
  document.title = `${PROFILE.name} — Mechanical Engineering`;
  const m = state.activeModel || featuredModels[0] || null;
  const meta = state.modelMeta;
  const multiModel = featuredModels.length > 1;
  const stimHint =
    state.stimMode === 'hash'
      ? 'hover to hash · drag to spin · click to pulse'
      : state.stimMode === 'ripple'
        ? 'hover to ripple mesh · drag to spin'
        : 'hover to heat-paint · hold to intensify';

  appEl.innerHTML = `
    <section class="view view-home" data-view="home">
      <div class="hero-identity">
        <h1 id="hero-name" class="hero-name" data-hash-target="true">${escapeHtml(PROFILE.name)}</h1>

        <div class="hero-bio">
          <div class="hero-bio-primary">${escapeHtml(PROFILE.headline)}</div>
          <div class="hero-bio-meta">
            <span>${escapeHtml(PROFILE.location)}</span>
            <span class="meta-sep">/</span>
            <span>${escapeHtml(PROFILE.focus)}</span>
          </div>

          <button
            type="button"
            id="more-toggle"
            class="more-toggle"
            aria-expanded="${state.moreOpen ? 'true' : 'false'}"
            aria-controls="more-drawer"
          >
            <span class="more-caret" aria-hidden="true">⌄</span>
            <span>${state.moreOpen ? 'less' : 'more'}</span>
          </button>

          <div id="more-drawer" class="more-drawer" ${state.moreOpen ? '' : 'hidden'}>
            <div>${escapeHtml(PROFILE.focus)}</div>
            <div>${escapeHtml(PROFILE.availability)}</div>
          </div>
        </div>

        <div class="hero-actions">
          <a id="cta-email" class="btn" href="mailto:${escapeHtml(PROFILE.email)}">${escapeHtml(PROFILE.email)} ↗</a>
          <a id="cta-projects" class="btn btn-ghost" href="#/projects">Projects →</a>
        </div>
      </div>

      <aside class="hero-hud" aria-label="3D model readout and interaction controls">
        ${
          m
            ? `
          <div class="hud-part">
            <div class="hud-part-head">
              <span class="hud-index" id="hud-index">${escapeHtml(m.num)} / ${String(featuredModels.length).padStart(2, '0')}</span>
              <a href="#/projects/${encodeURIComponent(m.slug)}" class="hud-part-title" id="hud-part-title">${escapeHtml(m.name)}</a>
            </div>
            <div class="hud-part-file" id="hud-part-file">
              ${escapeHtml(m.filename)}${meta?.triangles ? ` · ${formatNumber(meta.triangles)} tris` : ''}
            </div>
            <div class="hud-part-actions">
              ${
                multiModel
                  ? `
                <button type="button" class="hud-step-btn" id="hud-prev" aria-label="Previous STL model">←</button>
                <button type="button" class="hud-step-btn" id="hud-next" aria-label="Next STL model">→</button>
              `
                  : ''
              }
              <a href="#/projects/${encodeURIComponent(m.slug)}" class="hud-link" id="hud-inspect-link">Inspect Part ↗</a>
            </div>
          </div>
        `
            : ''
        }

        <div class="stim-bar">
          <div class="stim-pills" role="group" aria-label="Interactive cursor mode">
            <button type="button" class="stim-btn ${state.stimMode === 'hash' ? 'is-active' : ''}" data-stim="hash" id="stim-hash" aria-pressed="${state.stimMode === 'hash'}">Hash</button>
            <button type="button" class="stim-btn ${state.stimMode === 'ripple' ? 'is-active' : ''}" data-stim="ripple" id="stim-ripple" aria-pressed="${state.stimMode === 'ripple'}">Ripple</button>
            <button type="button" class="stim-btn ${state.stimMode === 'thermal' ? 'is-active' : ''}" data-stim="thermal" id="stim-thermal" aria-pressed="${state.stimMode === 'thermal'}">Thermal</button>
          </div>
          <div class="stim-hint" id="stim-hint">${stimHint}</div>
        </div>
      </aside>
    </section>
  `;

  // Wire "more" disclosure
  const moreBtn = document.getElementById('more-toggle');
  const moreDrawer = document.getElementById('more-drawer');
  moreBtn?.addEventListener('click', () => {
    state.moreOpen = !state.moreOpen;
    moreBtn.setAttribute('aria-expanded', state.moreOpen ? 'true' : 'false');
    moreBtn.querySelector('span:last-child').textContent = state.moreOpen ? 'less' : 'more';
    if (moreDrawer) moreDrawer.hidden = !state.moreOpen;
    heroStage.refreshTargets();
  });

  // Wire stim mode switcher
  appEl.querySelectorAll('.stim-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.stim;
      state.stimMode = mode;
      heroStage.setStimMode(mode);
      appEl.querySelectorAll('.stim-btn').forEach((b) => {
        const active = b.dataset.stim === mode;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      const hintEl = document.getElementById('stim-hint');
      if (hintEl) {
        hintEl.textContent =
          mode === 'hash'
            ? 'hover to hash · drag to spin · click to pulse'
            : mode === 'ripple'
              ? 'hover to ripple mesh · drag to spin'
              : 'hover to heat-paint · hold to intensify';
      }
    });
  });

  // Wire model steppers when >1 STL exists
  document.getElementById('hud-prev')?.addEventListener('click', () => heroStage.prevModel());
  document.getElementById('hud-next')?.addEventListener('click', () => heroStage.nextModel());

  heroStage.setOverlayVisible(true);
  requestAnimationFrame(() => heroStage.refreshTargets());
}

function renderProjects() {
  document.title = `Projects — ${PROFILE.name}`;
  heroStage.setOverlayVisible(false);

  const rowsHtml = PROJECTS.map(
    (p) => `
      <a href="#/projects/${encodeURIComponent(p.slug)}" class="project-row" id="project-row-${escapeHtml(p.slug)}">
        <span class="project-num">${escapeHtml(p.num)}</span>
        <div>
          <div class="project-row-title">${escapeHtml(p.title)}</div>
          <div class="project-row-desc">${escapeHtml(p.desc)}</div>
        </div>
        ${p.stl?.src ? '<span class="project-badge">3D STL</span>' : '<span></span>'}
        <span class="project-meta">${escapeHtml(p.tag)} · ${escapeHtml(p.year)}</span>
        <span class="project-arrow" aria-hidden="true">→</span>
      </a>
    `
  ).join('');

  appEl.innerHTML = `
    <section class="view page-shell" data-view="projects">
      <div class="page-inner">
        <div class="projects-header">
          <div>
            <p class="page-kicker">Hardware &amp; CAD Archive</p>
            <h1 class="page-title">Selected Projects</h1>
            <p class="page-lead">
              Parts and assemblies designed from scratch — each project opens an interactive 3D STL inspector and engineering breakdown.
            </p>
          </div>
          <div class="project-meta">${String(PROJECTS.length).padStart(2, '0')} Documented</div>
        </div>

        <div class="project-list">
          ${rowsHtml}
        </div>

        <div class="projects-footnote">
          <span>More assemblies and STL files are being added as documentation wraps up.</span>
          <a href="#/portfolio" class="hud-link">View Full Portfolio →</a>
        </div>
      </div>
    </section>
  `;
}

function renderProjectDetail(slug) {
  const project = getProjectBySlug(slug);
  heroStage.setOverlayVisible(false);

  if (!project) {
    document.title = `Not Found — ${PROFILE.name}`;
    appEl.innerHTML = `
      <section class="view page-shell page-solid" data-view="project-missing">
        <div class="page-inner">
          <a href="#/projects" class="breadcrumb">← Back to Projects</a>
          <h1 class="page-title">Project not found</h1>
          <p class="page-lead">No project matched "${escapeHtml(slug)}".</p>
        </div>
      </section>
    `;
    return;
  }

  document.title = `${project.title} — ${PROFILE.name}`;

  const specsHtml = (project.specs || [])
    .map(
      (s) => `
      <div class="spec-row">
        <span class="spec-label">${escapeHtml(s.label)}</span>
        <span class="spec-value">${escapeHtml(s.value)}</span>
      </div>
    `
    )
    .join('');

  const highlightsHtml = (project.highlights || [])
    .map((h) => `<li>${escapeHtml(h)}</li>`)
    .join('');

  appEl.innerHTML = `
    <section class="view page-shell page-solid" data-view="project-detail">
      <div class="page-inner">
        <a href="#/projects" class="breadcrumb" id="back-to-projects">← Projects / ${escapeHtml(project.num)}</a>

        <div class="project-detail-grid">
          <div class="inspector-frame">
            <div class="inspector-topbar">
              <span>${escapeHtml(project.stl?.filename || project.title)}</span>
              <span id="inspector-mesh-meta">Loading STL…</span>
            </div>

            <stl-stage id="project-inspector" mode="inspector" spin="28" view-mode="solid"></stl-stage>

            <div class="inspector-toolbar">
              <div class="inspector-controls" role="group" aria-label="3D view mode">
                <button type="button" class="inspector-btn is-active" data-vmode="solid" id="view-solid">Solid</button>
                <button type="button" class="inspector-btn" data-vmode="wireframe" id="view-wire">Wireframe</button>
                <button type="button" class="inspector-btn" data-vmode="hash" id="view-hash">Hash</button>
                <button type="button" class="inspector-btn is-active" id="view-spin" aria-pressed="true">Spin</button>
                <button type="button" class="inspector-btn" id="view-reset">Reset</button>
              </div>
              <span class="inspector-hint">drag to orbit · scroll to zoom</span>
            </div>
          </div>

          <div class="detail-sidebar">
            <div>
              <p class="page-kicker">${escapeHtml(project.tag)} · ${escapeHtml(project.year)}</p>
              <h1 class="detail-title">${escapeHtml(project.title)}</h1>
              <p class="detail-overview">${escapeHtml(project.overview)}</p>
            </div>

            <div class="spec-table" id="project-spec-table">
              ${specsHtml}
              <div class="spec-row" id="spec-dims-row" hidden>
                <span class="spec-label">Bounding Box</span>
                <span class="spec-value" id="spec-dims-val"></span>
              </div>
              <div class="spec-row" id="spec-tris-row" hidden>
                <span class="spec-label">Mesh Density</span>
                <span class="spec-value" id="spec-tris-val"></span>
              </div>
            </div>

            ${highlightsHtml ? `<ul class="detail-notes">${highlightsHtml}</ul>` : ''}

            <div class="detail-actions">
              ${
                project.stl?.src
                  ? `<a class="btn" href="${escapeHtml(project.stl.src)}" download="${escapeHtml(project.stl.filename || 'part.stl')}" id="download-stl">Download STL ↓</a>`
                  : ''
              }
              <a class="btn btn-ghost" href="mailto:${escapeHtml(PROFILE.email)}?subject=${encodeURIComponent(project.title)}">Ask About This Part ↗</a>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  // Mount project's STL into the dedicated inspector
  const inspector = document.getElementById('project-inspector');
  if (inspector && project.stl?.src) {
    inspector.addEventListener('modelchange', (e) => {
      const { triangles, dims } = e.detail || {};
      const topMeta = document.getElementById('inspector-mesh-meta');
      if (topMeta && triangles && dims) {
        topMeta.textContent = `${dims.x} × ${dims.y} × ${dims.z} mm · ${formatNumber(triangles)} tris`;
      }
      const dimsRow = document.getElementById('spec-dims-row');
      const dimsVal = document.getElementById('spec-dims-val');
      if (dimsRow && dimsVal && dims) {
        dimsVal.textContent = `${dims.x} × ${dims.y} × ${dims.z} mm`;
        dimsRow.hidden = false;
      }
      const trisRow = document.getElementById('spec-tris-row');
      const trisVal = document.getElementById('spec-tris-val');
      if (trisRow && trisVal && triangles) {
        trisVal.textContent = `${formatNumber(triangles)} triangles`;
        trisRow.hidden = false;
      }
    });

    inspector.setModels([
      {
        slug: project.slug,
        name: project.title,
        src: project.stl.src,
        rotation: project.stl.rotation || [-Math.PI / 2, 0, 0]
      }
    ]);

    appEl.querySelectorAll('[data-vmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vmode = btn.dataset.vmode;
        inspector.setViewMode(vmode);
        appEl.querySelectorAll('[data-vmode]').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.vmode === vmode);
        });
      });
    });

    let spinning = true;
    const spinBtn = document.getElementById('view-spin');
    spinBtn?.addEventListener('click', () => {
      spinning = !spinning;
      inspector.setAutoSpin(spinning);
      spinBtn.classList.toggle('is-active', spinning);
      spinBtn.setAttribute('aria-pressed', spinning ? 'true' : 'false');
    });

    document.getElementById('view-reset')?.addEventListener('click', () => {
      inspector.resetView();
    });
  }
}

function renderPortfolio() {
  document.title = `Portfolio — ${PROFILE.name}`;
  heroStage.setOverlayVisible(false);

  const bioHtml = PROFILE.bio.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
  const capHtml = PROFILE.capabilities
    .map(
      (col) => `
      <div class="capability-col">
        <h2 class="capability-title">${escapeHtml(col.label)}</h2>
        <ul class="capability-list">
          ${col.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
        </ul>
      </div>
    `
    )
    .join('');

  const featuredHtml = PROJECTS.map(
    (p) => `
      <a href="#/projects/${encodeURIComponent(p.slug)}" class="project-row">
        <span class="project-num">${escapeHtml(p.num)}</span>
        <div>
          <div class="project-row-title">${escapeHtml(p.title)}</div>
          <div class="project-row-desc">${escapeHtml(p.desc)}</div>
        </div>
        <span class="project-badge">Inspect 3D</span>
        <span class="project-meta">${escapeHtml(p.tag)} · ${escapeHtml(p.year)}</span>
        <span class="project-arrow" aria-hidden="true">→</span>
      </a>
    `
  ).join('');

  appEl.innerHTML = `
    <section class="view page-shell" data-view="portfolio">
      <div class="page-inner">
        <div class="portfolio-hero">
          <p class="page-kicker">Portfolio &amp; Background</p>
          <h1 class="page-title">${escapeHtml(PROFILE.name)}</h1>

          <div class="portfolio-bio-grid">
            <div class="portfolio-copy">
              ${bioHtml}
            </div>
            <div class="portfolio-facts">
              <div class="spec-row">
                <span class="spec-label">University</span>
                <span class="spec-value">USC · 4th Year</span>
              </div>
              <div class="spec-row">
                <span class="spec-label">Major</span>
                <span class="spec-value">Mechanical Engineering</span>
              </div>
              <div class="spec-row">
                <span class="spec-label">Hometown</span>
                <span class="spec-value">${escapeHtml(PROFILE.location)}</span>
              </div>
              <div class="spec-row">
                <span class="spec-label">Target</span>
                <span class="spec-value">Bay Area · Auto &amp; Robotics</span>
              </div>
            </div>
          </div>
        </div>

        <div class="capabilities-grid">
          ${capHtml}
        </div>

        <div class="portfolio-section-head">
          <p class="page-kicker" style="margin:0">Featured Hardware</p>
          <a href="#/projects" class="hud-link">All Projects →</a>
        </div>
        <div class="project-list">
          ${featuredHtml}
        </div>

        <div class="portfolio-contact">
          <div>
            <p class="page-kicker" style="margin-bottom:8px">Get in Touch</p>
            <a href="mailto:${escapeHtml(PROFILE.email)}" class="contact-email-large" id="portfolio-email">${escapeHtml(PROFILE.email)} ↗</a>
          </div>
          <a href="#/" class="btn btn-ghost">← Back to 3D Stage</a>
        </div>
      </div>
    </section>
  `;
}

function renderRoute() {
  const route = parseRoute();
  updateNav(route.name);
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (route.name === 'projects') renderProjects();
  else if (route.name === 'project') renderProjectDetail(route.slug);
  else if (route.name === 'portfolio') renderPortfolio();
  else renderHome();
}

// Listen for hero STL metadata updates
heroStage.addEventListener('modelchange', (e) => {
  state.activeModel = e.detail?.model || null;
  state.modelMeta = e.detail || null;
  const idxEl = document.getElementById('hud-index');
  const titleEl = document.getElementById('hud-part-title');
  const fileEl = document.getElementById('hud-part-file');
  const linkEl = document.getElementById('hud-inspect-link');
  if (state.activeModel && idxEl && titleEl && fileEl) {
    idxEl.textContent = `${state.activeModel.num} / ${String(featuredModels.length).padStart(2, '0')}`;
    titleEl.textContent = state.activeModel.name;
    titleEl.href = `#/projects/${encodeURIComponent(state.activeModel.slug)}`;
    fileEl.textContent = `${state.activeModel.filename}${e.detail.triangles ? ` · ${formatNumber(e.detail.triangles)} tris` : ''}`;
    if (linkEl) linkEl.href = `#/projects/${encodeURIComponent(state.activeModel.slug)}`;
  }
});

// Boot hero stage with featured STL models
heroStage.setAttribute('mode', 'hero');
heroStage.setAttribute('spin', '20');
heroStage.setStimMode(state.stimMode);
heroStage.setModels(featuredModels);

window.addEventListener('hashchange', renderRoute);
renderRoute();

(() => {
  'use strict';

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isReducedMotion = () => reducedMotionQuery.matches;

  /* =========================================
     1. SCROLL-DRIVEN 96-FRAME PORTRAIT ENGINE
     ========================================= */
  const FRAME_COUNT = 96;
  const FRAME_DIR = 'frames';
  const FRAME_PREFIX = 'ezgif-frame-';
  const FRAME_EXT = '.jpg';
  const DAMPING = 12;
  const SETTLE_EPSILON = 0.0001;
  const MAX_DPR = 2;
  const PRELOAD_CONCURRENCY = 8;

  const heroTrack = document.getElementById('hero');
  const canvas = document.getElementById('sequence');
  const ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;
  const phase1 = document.getElementById('hero-phase-1');
  const phase2 = document.getElementById('hero-phase-2');
  const phase2Name = document.getElementById('phase2-name');
  const phase2Rule = document.getElementById('phase2-rule');
  const floorFade = document.querySelector('.hero-floor-fade');
  const scrollCue = document.getElementById('scroll-cue');
  const topbar = document.getElementById('topbar');
  const progressBar = document.getElementById('progress-bar');

  const frames = new Array(FRAME_COUNT).fill(null);
  let width = 0;
  let height = 0;
  let targetProgress = 0;
  let currentProgress = 0;
  let lastDrawnIndex = -1;
  let rafId = 0;
  let lastTime = 0;

  const supportsScrollTimeline = CSS.supports('animation-timeline', 'scroll()');
  const supportsViewTimeline = CSS.supports('(animation-timeline: view()) and (animation-range: entry)');

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function frameUrl(index) {
    return `${FRAME_DIR}/${FRAME_PREFIX}${String(index + 1).padStart(3, '0')}${FRAME_EXT}`;
  }

  function getHeroProgress() {
    if (!heroTrack) return 0;
    const rect = heroTrack.getBoundingClientRect();
    const scrollable = rect.height - window.innerHeight;
    if (scrollable <= 0) return 0;
    return clamp(-rect.top / scrollable, 0, 1);
  }

  function resize() {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    width = Math.max(1, Math.round(window.innerWidth * dpr));
    height = Math.max(1, Math.round(window.innerHeight * dpr));

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    lastDrawnIndex = -1;
    renderFrame(Math.round(currentProgress * (FRAME_COUNT - 1)));
  }

  function findNearestLoaded(index) {
    if (frames[index]) return { index, bitmap: frames[index] };
    for (let offset = 1; offset < FRAME_COUNT; offset++) {
      const prev = index - offset;
      if (prev >= 0 && frames[prev]) return { index: prev, bitmap: frames[prev] };
      const next = index + offset;
      if (next < FRAME_COUNT && frames[next]) return { index: next, bitmap: frames[next] };
    }
    return null;
  }

  function drawCover(source) {
    const iw = source.width || source.naturalWidth;
    const ih = source.height || source.naturalHeight;
    if (!iw || !ih) return;

    const scale = Math.max(width / iw, height / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (width - dw) * 0.5;
    const dy = (height - dh) * 0.34;

    ctx.drawImage(source, dx, dy, dw, dh);
  }

  function renderFrame(desiredIndex) {
    const found = findNearestLoaded(desiredIndex);
    if (!found || found.index === lastDrawnIndex) return;
    drawCover(found.bitmap);
    lastDrawnIndex = found.index;
  }

  /* Continuous bidirectional hero choreography (plays forward & reverses on scroll) */
  function updateHeroOverlays(p) {
    if (phase1) {
      const out = easeOutCubic(clamp((p - 0.06) / 0.36, 0, 1));
      const op1 = 1 - out;
      phase1.style.opacity = op1.toFixed(3);
      phase1.style.transform = `translate3d(0, ${(-out * 28).toFixed(1)}px, 0)`;
      phase1.style.pointerEvents = op1 < 0.08 ? 'none' : 'auto';
    }

    if (phase2) {
      const in2 = easeOutCubic(clamp((p - 0.46) / 0.2, 0, 1));
      const out2 = easeOutCubic(clamp((p - 0.86) / 0.14, 0, 1));
      const op2 = Math.min(in2, 1 - out2);

      phase2.style.opacity = op2.toFixed(3);
      phase2.style.transform = `translate3d(0, ${((1 - in2) * 18 - out2 * 22).toFixed(1)}px, 0)`;
      phase2.setAttribute('aria-hidden', op2 < 0.2 ? 'true' : 'false');

      if (phase2Name) {
        phase2Name.style.transform = `translate3d(0, ${((1 - in2) * 105).toFixed(1)}%, 0)`;
        phase2Name.style.opacity = in2.toFixed(3);
      }

      if (phase2Rule) {
        const ruleScale = Math.min(in2, 1 - out2);
        phase2Rule.style.transform = `scaleX(${ruleScale.toFixed(3)})`;
      }
    }

    if (floorFade) {
      floorFade.style.opacity = clamp((p - 0.72) / 0.26, 0, 1).toFixed(3);
    }

    if (scrollCue) {
      scrollCue.style.opacity = clamp(1 - p * 8, 0, 1).toFixed(3);
    }
  }

  /* Reversible scroll fallback for browsers without CSS view() timelines */
  let fallbackTargets = [];
  function updateFallbackReveals() {
    if (!fallbackTargets.length || isReducedMotion()) return;
    const vh = window.innerHeight || 1;
    const startY = vh * 0.96;
    const endY = vh * 0.56;
    const range = Math.max(1, startY - endY);

    for (let i = 0; i < fallbackTargets.length; i++) {
      const el = fallbackTargets[i];
      if (el.hidden) continue;
      const rect = el.getBoundingClientRect();
      const raw = clamp((startY - rect.top) / range, 0, 1);
      const eased = easeOutCubic(raw);
      el.style.setProperty('--sp', eased.toFixed(3));
    }
  }

  function updateChrome() {
    const y = window.scrollY;
    if (topbar) {
      topbar.classList.toggle('is-scrolled', y > 48);
    }
    if (!supportsScrollTimeline && progressBar && !isReducedMotion()) {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const pct = maxScroll > 0 ? clamp(y / maxScroll, 0, 1) : 0;
      progressBar.style.transform = `scaleX(${pct.toFixed(4)})`;
    }
  }

  function tick(now) {
    if (!lastTime) lastTime = now;
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    if (isReducedMotion()) {
      currentProgress = targetProgress;
    } else {
      const factor = 1 - Math.exp(-DAMPING * dt);
      currentProgress += (targetProgress - currentProgress) * factor;
    }

    const settled = Math.abs(targetProgress - currentProgress) < SETTLE_EPSILON;
    if (settled) currentProgress = targetProgress;

    renderFrame(Math.round(currentProgress * (FRAME_COUNT - 1)));
    updateHeroOverlays(currentProgress);
    updateFallbackReveals();

    if (!settled) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = 0;
      lastTime = 0;
    }
  }

  function requestTick() {
    if (!rafId) {
      lastTime = 0;
      rafId = requestAnimationFrame(tick);
    }
  }

  function onScroll() {
    updateChrome();
    targetProgress = getHeroProgress();

    if (isReducedMotion()) {
      currentProgress = targetProgress;
      renderFrame(Math.round(currentProgress * (FRAME_COUNT - 1)));
      updateHeroOverlays(currentProgress);
      return;
    }

    requestTick();
  }

  async function decodeViaBitmap(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const blob = await res.blob();
    return createImageBitmap(blob);
  }

  function decodeViaImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => resolve(img)).catch(() => resolve(img));
        } else {
          resolve(img);
        }
      };
      img.onerror = (err) => reject(err || new Error(`Failed to load ${url}`));
      img.src = url;
    });
  }

  const canUseBitmap = typeof window.createImageBitmap === 'function';

  async function loadFrame(index) {
    const url = frameUrl(index);
    let source;
    try {
      source = canUseBitmap ? await decodeViaBitmap(url) : await decodeViaImage(url);
    } catch {
      source = await decodeViaImage(url);
    }
    frames[index] = source;

    const desiredIndex = Math.round(currentProgress * (FRAME_COUNT - 1));
    if (lastDrawnIndex === -1 || Math.abs(index - desiredIndex) < Math.abs(lastDrawnIndex - desiredIndex)) {
      renderFrame(desiredIndex);
    }
  }

  function buildProgressiveOrder(count) {
    const seen = new Uint8Array(count);
    const order = [];
    const add = (i) => {
      if (i >= 0 && i < count && !seen[i]) {
        seen[i] = 1;
        order.push(i);
      }
    };
    add(0);
    add(count - 1);
    for (const step of [16, 8, 4, 2, 1]) {
      for (let i = 0; i < count; i += step) add(i);
    }
    return order;
  }

  async function preloadAll() {
    const order = buildProgressiveOrder(FRAME_COUNT);
    await loadFrame(order[0]).catch(() => {});

    let cursor = 1;
    async function worker() {
      while (cursor < order.length) {
        const index = order[cursor++];
        try {
          await loadFrame(index);
        } catch {
          // Nearest loaded frame covers any failed fetch
        }
      }
    }

    const workers = Array.from({ length: Math.min(PRELOAD_CONCURRENCY, order.length - 1) }, worker);
    await Promise.all(workers);
  }

  /* =========================================
     2. PROJECT FILTERS & COPY EMAIL
     ========================================= */
  function initFilters() {
    const buttons = document.querySelectorAll('.filter-pill');
    const grid = document.getElementById('projects-grid');
    const cards = document.querySelectorAll('#projects-grid .project-card');
    if (!buttons.length || !cards.length || !grid) return;

    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const filter = btn.dataset.filter || 'all';
        buttons.forEach((b) => b.classList.toggle('is-active', b === btn));
        grid.dataset.activeFilter = filter;

        cards.forEach((card) => {
          const match = filter === 'all' || card.dataset.category === filter;
          card.hidden = !match;
          if (match && !supportsViewTimeline) {
            card.style.setProperty('--sp', '1');
          }
        });
      });
    });
  }

  function initCopyEmail() {
    const copyBtn = document.getElementById('copy-email');
    const copyLabel = document.getElementById('copy-label');
    if (!copyBtn || !copyLabel) return;

    let timer = 0;
    copyBtn.addEventListener('click', async () => {
      const email = copyBtn.dataset.email || '';
      if (!email) return;

      try {
        await navigator.clipboard.writeText(email);
        copyLabel.textContent = 'Copied!';
      } catch {
        const tmp = document.createElement('textarea');
        tmp.value = email;
        tmp.setAttribute('readonly', '');
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        document.body.removeChild(tmp);
        copyLabel.textContent = 'Copied!';
      }

      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        copyLabel.textContent = 'Copy Email';
      }, 2200);
    });
  }

  /* =========================================
     INIT
     ========================================= */
  if (!supportsViewTimeline && !isReducedMotion()) {
    document.documentElement.classList.add('js-scroll-fallback');
    fallbackTargets = Array.from(document.querySelectorAll('.scroll-heading, .heading-rule, .scroll-reveal'));
  }

  targetProgress = getHeroProgress();
  currentProgress = targetProgress;
  updateChrome();
  resize();
  updateHeroOverlays(currentProgress);
  updateFallbackReveals();
  preloadAll();
  initFilters();
  initCopyEmail();

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', () => {
    resize();
    updateChrome();
    targetProgress = getHeroProgress();
    updateHeroOverlays(currentProgress);
    updateFallbackReveals();
  }, { passive: true });

  window.addEventListener('pagehide', (event) => {
    if (event.persisted) return;
    if (rafId) cancelAnimationFrame(rafId);
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (f && typeof f.close === 'function') f.close();
      frames[i] = null;
    }
  });
})();

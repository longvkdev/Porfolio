// Long Vu — portfolio interactions (no dependencies)
(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ===== Reveal on scroll (with sibling stagger) =====
  function initReveal() {
    const items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
      items.forEach(el => el.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        const siblings = el.parentElement ? Array.from(el.parentElement.children).filter(c => c.classList.contains('reveal')) : [];
        const index = Math.max(0, siblings.indexOf(el));
        if (!reduceMotion && siblings.length > 1) el.style.transitionDelay = `${Math.min(index, 6) * 70}ms`;
        el.classList.add('is-visible');
        observer.unobserve(el);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    items.forEach(el => observer.observe(el));
  }

  // ===== Navbar: scrolled state, active link, mobile menu =====
  function initNavbar() {
    const navbar = document.getElementById('navbar');
    const toggle = document.getElementById('mobile-toggle');
    const menu = document.getElementById('nav-links');
    const links = Array.from(menu.querySelectorAll('a[href^="#"]'));

    const onScroll = () => navbar.classList.toggle('scrolled', window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    const setMenu = (open) => {
      menu.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    toggle.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
    links.forEach(link => link.addEventListener('click', () => setMenu(false)));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

    if (!('IntersectionObserver' in window)) return;
    const byId = new Map(links.map(l => [l.getAttribute('href').slice(1), l]));
    const sections = Array.from(byId.keys()).map(id => document.getElementById(id)).filter(Boolean);
    const spy = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        links.forEach(l => l.classList.remove('active'));
        const link = byId.get(entry.target.id);
        if (link && !link.classList.contains('nav-cta')) link.classList.add('active');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(s => spy.observe(s));
  }

  // ===== Pause button: stops the reel and the 3D scene =====
  function initMotionToggle() {
    const button = document.getElementById('motion-toggle');
    if (!button) return;
    button.addEventListener('click', () => {
      const paused = document.documentElement.classList.toggle('is-paused');
      button.setAttribute('aria-pressed', String(paused));
      button.textContent = paused ? 'Play motion' : 'Pause motion';
      document.dispatchEvent(new Event('motionchange'));
    });
  }

  // ===== Inline players: YouTube embeds and self-hosted clips =====
  function initVideoPlayers() {
    document.querySelectorAll('.video-thumb[data-video-src]').forEach(thumb => {
      const button = thumb.querySelector('.video-cover');
      if (!button) return;
      button.addEventListener('click', () => {
        const video = document.createElement('video');
        video.src = thumb.dataset.videoSrc;
        video.controls = true;
        video.playsInline = true;
        video.setAttribute('aria-label', button.getAttribute('aria-label') || 'Gameplay video');
        thumb.classList.add('is-playing');
        thumb.appendChild(video);
        video.focus();
        video.play().catch(() => {}); // blocked autoplay: the controls are still there
      });
    });
    document.querySelectorAll('.video-thumb[data-youtube-id]').forEach(thumb => {
      const button = thumb.querySelector('.video-cover');
      if (!button) return;
      button.addEventListener('click', () => {
        const id = thumb.dataset.youtubeId;
        const start = thumb.dataset.start || '0';
        const existing = thumb.querySelector('iframe');
        if (existing) existing.remove();
        const iframe = document.createElement('iframe');
        iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&start=${encodeURIComponent(start)}`;
        iframe.title = button.getAttribute('aria-label') || 'Gameplay video';
        iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
        iframe.setAttribute('allowfullscreen', '');
        thumb.classList.add('is-playing');
        thumb.appendChild(iframe);
        iframe.focus();
      });
    });
  }

  // ===== Screenshot galleries =====
  function initGalleries() {
    document.querySelectorAll('[data-gallery]').forEach(gallery => {
      const stage = gallery.querySelector('.gallery-stage');
      const main = gallery.querySelector('.gallery-main');
      const thumbs = Array.from(gallery.querySelectorAll('.gallery-thumb'));
      // Warm the cache so swaps are instant, but only once the gallery is close to the screen.
      const warm = () => thumbs.forEach(t => { const img = new Image(); img.src = t.dataset.src; });
      if ('IntersectionObserver' in window) {
        const near = new IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting) return;
          near.disconnect();
          warm();
        }, { rootMargin: '600px 0px' });
        near.observe(gallery);
      } else warm();
      thumbs.forEach(thumb => {
        thumb.addEventListener('click', () => {
          const activePlayer = stage ? stage.querySelector('iframe, video') : null;
          if (activePlayer) {
            activePlayer.remove();
            stage.classList.remove('is-playing');
          } else if (thumb.classList.contains('is-active')) {
            return;
          }
          thumbs.forEach(t => { t.classList.remove('is-active'); t.setAttribute('aria-pressed', 'false'); });
          thumb.classList.add('is-active');
          thumb.setAttribute('aria-pressed', 'true');
          const swap = () => {
            main.src = thumb.dataset.src;
            main.alt = thumb.dataset.alt || '';
            main.classList.remove('is-swapping');
          };
          if (reduceMotion) { swap(); return; }
          main.classList.add('is-swapping');
          setTimeout(swap, 180);
        });
      });
    });
  }

  // ===== Contact form → mail client =====
  function initContactForm() {
    const form = document.getElementById('contact-form');
    if (!form) return;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      // form.name is the form's own name attribute, so read fields via elements.
      const field = (key) => form.elements.namedItem(key).value.trim();
      const name = field('name');
      const email = field('email');
      const message = field('message');
      const subject = encodeURIComponent(`Portfolio contact from ${name}`);
      const body = encodeURIComponent(`Name: ${name}\nEmail: ${email}\n\n${message}`);
      window.location.href = `mailto:longvk.dev@gmail.com?subject=${subject}&body=${body}`;

      const btn = form.querySelector('.btn-submit');
      const original = btn.innerHTML;
      btn.textContent = '✓ Opening your email app…';
      btn.classList.add('is-sent');
      setTimeout(() => { btn.innerHTML = original; btn.classList.remove('is-sent'); form.reset(); }, 3000);
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initReveal();
    initNavbar();
    initMotionToggle();
    initVideoPlayers();
    initGalleries();
    initContactForm();
  });
})();

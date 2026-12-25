(() => {
  'use strict';

  const youtube = location.hostname === 'www.youtube.com';
  const layoutKey = youtube ? 'youtubeLayout' : 'bilibiliLayout';
  const defaults = {
    backShort: 1, backLong: 2, autoPause: true,
    wheelEnabled: true, wheelStep: 1, dblClickEnabled: true, dblClickStep: 2,
    slowEnabled: true, slowRate: 0.75, slowDuration: 3
  };
  const settings = { ...defaults };
  const layout = { mini: false, barPosition: null, iconPosition: null };
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  let session = null;

  // 只识别当前播放页的主播放器，避开首页预览和推荐视频。
  function mediaKey() {
    const { pathname, searchParams } = new URL(location.href);
    if (youtube) {
      if (pathname === '/watch') return searchParams.get('v');
      return /^\/(shorts|live|embed)\//.test(pathname) ? pathname : null;
    }
    if (!/^\/(video|bangumi\/play|list|medialist\/play|cheese\/play|festival)\//.test(pathname)) return null;
    return [pathname, searchParams.get('p'), searchParams.get('bvid'), searchParams.get('aid')].join('|');
  }

  function findPlayer() {
    const key = mediaKey();
    if (!key) return null;
    const selector = youtube
      ? (location.pathname.startsWith('/shorts/')
        ? 'ytd-reel-video-renderer[is-active] .html5-video-player'
        : '#movie_player')
      : '.bpx-player-container, #bilibili-player, .bilibili-player-video-wrap, .bilibili-player';
    for (const container of document.querySelectorAll(selector)) {
      if (!container.clientWidth || !container.clientHeight ||
          container.matches('.ad-showing, .ad-interrupting')) continue;
      const video = container.querySelector('video.html5-main-video') || container.querySelector('video');
      if (!video) continue;
      const player = youtube ? container : video.closest('.bpx-player-container') || container;
      return { key, player, video };
    }
    return null;
  }

  // 每次切换视频都销毁旧会话。定时器只引用启动慢放的那个 video。
  function bindPlayback({ video, player, key }, signal, refresh) {
    let pending = false;
    let slow = null;
    let lastWheel = -Infinity;
    const valid = () => !signal.aborted && !layout.mini && key === mediaKey() &&
      player.isConnected && player.contains(video) && !player.matches('.ad-showing, .ad-interrupting');

    function cancelSlow() {
      pending = false;
      if (!slow) return;
      const { timer, original, applied } = slow;
      slow = null;
      clearTimeout(timer);
      // 尊重用户在慢放期间手动选择的倍速。
      if (video.playbackRate === applied) video.playbackRate = original;
    }

    function startSlow() {
      if (!valid() || !settings.slowEnabled) return;
      const original = slow && video.playbackRate === slow.applied ? slow.original : video.playbackRate;
      if (slow) clearTimeout(slow.timer);
      video.playbackRate = settings.slowRate;
      slow = {
        original, applied: video.playbackRate,
        timer: setTimeout(cancelSlow, settings.slowDuration * 1000)
      };
    }

    function rewind(seconds) {
      if (!valid()) return;
      const ranges = video.seekable;
      const start = ranges.length ? ranges.start(0) : 0;
      video.currentTime = Math.max(start, video.currentTime - seconds);
      if (settings.autoPause) video.pause();
      if (video.paused) {
        cancelSlow();
        pending = settings.slowEnabled;
      } else {
        startSlow();
      }
      refresh();
    }

    function toggle() {
      if (!valid()) return;
      if (video.paused) video.play().catch(refresh);
      else video.pause();
    }

    video.addEventListener('play', () => {
      if (pending) {
        pending = false;
        startSlow();
      }
      refresh();
    }, { signal });
    for (const name of ['pause', 'timeupdate', 'seeked', 'loadedmetadata']) {
      video.addEventListener(name, refresh, { signal });
    }
    for (const name of ['emptied', 'loadstart', 'ended']) {
      video.addEventListener(name, cancelSlow, { signal });
    }
    signal.addEventListener('abort', cancelSlow, { once: true });

    const controls = [
      '#sb-root', 'button', 'input', 'textarea', 'select', 'a', '[role="button"]',
      '[role="slider"]', '[contenteditable="true"]', '.ytp-chrome-bottom', '.ytp-chrome-top',
      '.ytp-popup', '.ytp-panel', '.ytp-ce-element', '.bpx-player-control-wrap',
      '.bpx-player-ctrl-wrap', '.bpx-player-contextmenu', '.bpx-player-setting'
    ].join(',');
    function onPicture(e) {
      return valid() && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey &&
        player.contains(e.target) && !e.target.closest(controls);
    }

    document.addEventListener('wheel', e => {
      if (!settings.wheelEnabled || e.deltaY <= 0 || Math.abs(e.deltaX) > e.deltaY || !onPicture(e)) return;
      e.preventDefault();
      e.stopPropagation();
      // 一串连续滚动只响应第一下，停顿后再响应下一次。
      const now = performance.now();
      const first = now - lastWheel >= 180;
      lastWheel = now;
      if (first) rewind(settings.wheelStep);
    }, { capture: true, passive: false, signal });

    document.addEventListener('dblclick', e => {
      if (!settings.dblClickEnabled || e.button !== 0 || !onPicture(e)) return;
      e.preventDefault();
      e.stopPropagation();
      rewind(settings.dblClickStep);
    }, { capture: true, signal });

    return { rewind, toggle, cancelSlow };
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return '--:--';
    const pad = n => String(n).padStart(2, '0');
    const tenths = Math.floor(seconds * 10);
    return pad(Math.floor(tenths / 600)) + ':' + pad(Math.floor(tenths / 10) % 60) + '.' + tenths % 10;
  }

  const icons = {
    grip: '<path stroke-width="3.5" d="M8 5h0m8 0h0M8 12h0m8 0h0M8 19h0m8 0h0"/>',
    play: '<path fill="currentColor" stroke="none" d="M6 4a1.5 1.5 0 0 1 2.3-1.3l13 8a1.5 1.5 0 0 1 0 2.6l-13 8A1.5 1.5 0 0 1 6 20z"/>',
    pause: '<path stroke-width="5" d="M7 5v14M17 5v14"/>',
    settings: '<path d="M3 6h4m4 0h10M3 18h10m4 0h4M3 12h11m4 0h3"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="18" r="2"/><circle cx="16" cy="12" r="2"/>',
    mini: '<path d="M5 12h14"/>',
    headphones: '<path d="M3 15v-3a9 9 0 1 1 18 0v3"/><rect x="3" y="12" width="5" height="9" rx="2"/><rect x="16" y="12" width="5" height="9" rx="2"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>'
  };
  function icon(name) {
    return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  }
  function button(action, label, content) {
    return `<button type="button" data-action="${action}" aria-label="${label}" title="${label}">${content}</button>`;
  }

  const fields = {
    backShort: ['短退', 0.1, 0.1, '秒'],
    backLong: ['长退', 0.1, 0.1, '秒'],
    autoPause: ['倒退后暂停'],
    wheelEnabled: ['向下滚动倒退'],
    wheelStep: ['滚轮步长', 0.1, 0.1, '秒', 'wheelEnabled'],
    dblClickEnabled: ['双击画面倒退'],
    dblClickStep: ['双击步长', 0.1, 0.1, '秒', 'dblClickEnabled'],
    slowEnabled: ['倒退后慢放'],
    slowRate: ['慢放倍速', 0.05, 0.1, '×', 'slowEnabled', 2],
    slowDuration: ['慢放时长', 0.5, 0.5, '秒', 'slowEnabled']
  };

  function field(key) {
    const [label, step, min, unit, , max] = fields[key];
    if (!step) return `<label>${label}<input type="checkbox" data-key="${key}"></label>`;
    return `<div class="sb-row"><span>${label}</span><div class="sb-step">
      ${button('less', '减少' + label, icon('mini'))}
      <input data-key="${key}" type="number" aria-label="${label}" min="${min}" step="${step}" ${max ? 'max="' + max + '"' : ''}>
      <span>${unit}</span>${button('more', '增加' + label, icon('plus'))}
    </div></div>`;
  }

  function createUI() {
    const root = document.createElement('div');
    root.id = 'sb-root';
    root.lang = 'zh-CN';
    root.innerHTML = `
      <div class="sb-bar">
        <div class="sb-grip" title="按住时间拖动控制条">${icon('grip')}<span></span></div>
        ${button('backLong', '长退', '')}
        ${button('backShort', '短退', '')}
        ${button('play', '播放', '')}
        ${button('settings', '跟读设置', icon('settings'))}
        ${button('mini', '收起并停用跟读手势', icon('mini'))}
      </div>
      ${button('expand', '点击开启跟读，按住拖动', icon('headphones'))}
      <div class="sb-panel" hidden>
        <div class="sb-heading">跟读设置${button('reset', '恢复默认设置', '恢复默认')}${button('close', '关闭设置', icon('close'))}</div>
        ${Object.keys(fields).map(field).join('')}
      </div>`;
    return root;
  }

  // 使用可移动范围的比例保存位置，缩放窗口和进入全屏后仍能拖到。
  function bindLayout(root, signal, expand) {
    const bar = root.querySelector('.sb-bar');
    const mini = root.querySelector('[data-action="expand"]');
    const panel = root.querySelector('.sb-panel');
    let drag = null;
    let dragged = false;
    const save = () => chrome.storage.local.set({ [layoutKey]: layout });
    const positionKey = () => layout.mini ? 'iconPosition' : 'barPosition';

    function bounds() {
      const item = layout.mini ? mini : bar;
      const width = root.clientWidth;
      const height = root.clientHeight;
      const scale = Math.min(1, (width - 12) / item.offsetWidth, (height - 12) / item.offsetHeight);
      const w = item.offsetWidth * scale;
      const h = item.offsetHeight * scale;
      return { item, width, height, scale, w, h, dx: Math.max(0, width - w - 12), dy: Math.max(0, height - h - 12) };
    }

    function place() {
      if (root.clientWidth < 16 || root.clientHeight < 16) return;
      const { item, width, height, scale, w, h, dx, dy } = bounds();
      const pos = layout[positionKey()];
      const x = 6 + (pos ? dx * pos.x : Math.max(0, dx - (layout.mini ? 4 : 10)));
      const y = 6 + (pos ? dy * pos.y : layout.mini ? dy * 0.52 : Math.max(0, dy - 66));
      item.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      if (panel.hidden) return;
      const above = y - 14;
      const below = height - y - h - 14;
      const room = Math.max(above, below);
      const overlap = room < 185;
      panel.style.maxHeight = (overlap ? height - 12 : room) + 'px';
      panel.style.left = clamp(x + w - panel.offsetWidth, 6, width - panel.offsetWidth - 6) + 'px';
      panel.style.top = (overlap ? (height - panel.offsetHeight) / 2
        : above > below ? y - panel.offsetHeight - 8 : y + h + 8) + 'px';
    }

    function togglePanel(open) {
      panel.hidden = !open;
      root.querySelector('[data-action="settings"]').setAttribute('aria-expanded', String(open));
      place();
    }

    root.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return;
      dragged = false;
      const handle = e.target.closest('.sb-grip, [data-action="expand"]');
      if (!handle) return;
      const { item } = bounds();
      const rect = item.getBoundingClientRect();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: rect.left, top: rect.top };
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    root.addEventListener('pointermove', e => {
      if (drag?.id !== e.pointerId) return;
      const mx = e.clientX - drag.x;
      const my = e.clientY - drag.y;
      if (!dragged && Math.hypot(mx, my) < 4) return;
      dragged = true;
      const { dx, dy } = bounds();
      const rect = root.getBoundingClientRect();
      layout[positionKey()] = {
        x: clamp((drag.left + mx - rect.left - 6) / Math.max(1, dx), 0, 1),
        y: clamp((drag.top + my - rect.top - 6) / Math.max(1, dy), 0, 1)
      };
      place();
    });
    root.addEventListener('lostpointercapture', e => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      if (dragged) save();
    });
    mini.addEventListener('click', e => {
      if (!dragged || e.detail === 0) expand();
    });

    const observer = new ResizeObserver(place);
    observer.observe(root);
    observer.observe(bar);
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    document.addEventListener('pointerdown', e => {
      if (!panel.hidden && !root.contains(e.target)) togglePanel(false);
    }, { capture: true, signal });
    return { place, togglePanel, save };
  }

  function mount(target) {
    const { player, video } = target;
    const controller = new AbortController();
    const { signal } = controller;
    const root = createUI();
    const previousPosition = player.style.position;
    const makeRelative = getComputedStyle(player).position === 'static';
    if (makeRelative) player.style.position = 'relative';
    player.appendChild(root);
    const action = name => root.querySelector(`[data-action="${name}"]`);
    const panel = root.querySelector('.sb-panel');
    const clock = root.querySelector('.sb-grip span');
    const play = action('play');
    const ui = bindLayout(root, signal, () => setMini(false));
    const playback = bindPlayback(target, signal, refresh);

    function refresh() {
      if (layout.mini) return;
      const time = formatTime(video.currentTime);
      if (time !== clock.textContent) clock.textContent = time;
      const label = video.paused ? '播放' : '暂停';
      if (play.title !== label || !play.firstChild) {
        play.title = label;
        play.setAttribute('aria-label', label);
        play.innerHTML = icon(video.paused ? 'play' : 'pause');
      }
    }

    function setMini(value) {
      if (value) playback.cancelSlow();
      layout.mini = value;
      root.classList.toggle('sb-mini', value);
      ui.togglePanel(false);
      refresh();
      ui.save();
    }

    function renderSettings() {
      if (!settings.slowEnabled) playback.cancelSlow();
      for (const key of ['backLong', 'backShort']) {
        action(key).textContent = '−' + settings[key] + 's';
      }
      panel.querySelectorAll('[data-key]').forEach(input => {
        const key = input.dataset.key;
        if (input.type === 'checkbox') input.checked = settings[key];
        else {
          input.value = settings[key];
          const parent = fields[key][4];
          input.closest('.sb-row').hidden = !!parent && !settings[parent];
        }
      });
      ui.place();
    }

    function updateSettings(patch) {
      Object.assign(settings, patch);
      renderSettings();
      chrome.storage.sync.set(patch);
    }

    // 让按钮单击、双击、拖动和设置面板滚动与宿主播放器隔离。
    for (const name of ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel']) {
      root.addEventListener(name, e => e.stopPropagation());
    }
    root.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const name = btn.dataset.action;
      switch (name) {
        case 'backShort':
        case 'backLong': playback.rewind(settings[name]); break;
        case 'play': playback.toggle(); break;
        case 'mini': setMini(true); break;
        case 'settings': ui.togglePanel(panel.hidden); break;
        case 'close': ui.togglePanel(false); break;
        case 'reset': updateSettings(defaults); break;
        case 'less':
        case 'more': {
          const input = btn.parentElement.querySelector('input');
          if (name === 'more') input.stepUp();
          else input.stepDown();
          updateSettings({ [input.dataset.key]: input.valueAsNumber });
          break;
        }
      }
    });
    panel.addEventListener('change', e => {
      const input = e.target;
      const key = input.dataset.key;
      if (!input.checkValidity() || input.value === '') {
        input.value = settings[key];
        return;
      }
      updateSettings({ [key]: input.type === 'checkbox' ? input.checked : input.valueAsNumber });
    });

    root.classList.toggle('sb-mini', layout.mini);
    refresh();
    renderSettings();
    return {
      ...target, root, renderSettings,
      dispose() {
        controller.abort();
        root.remove();
        if (makeRelative && player.style.position === 'relative') player.style.position = previousPosition;
      }
    };
  }

  function reconcile() {
    const next = findPlayer();
    if (session && next && session.key === next.key && session.video === next.video &&
        session.player === next.player && session.root.parentElement === next.player) return;
    session?.dispose();
    session = next ? mount(next) : null;
  }

  function readSettings(values) {
    for (const key of Object.keys(defaults)) {
      const value = values[key];
      const [, step, min, , , max] = fields[key];
      const valid = step ? Number.isFinite(value) && value >= min && value <= (max ?? Infinity)
        : typeof value === 'boolean';
      settings[key] = valid ? value : defaults[key];
    }
  }

  async function init() {
    const [values, local] = await Promise.all([
      chrome.storage.sync.get(defaults), chrome.storage.local.get(layoutKey)
    ]);
    readSettings(values);
    Object.assign(layout, local[layoutKey]);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      const patch = {};
      for (const key of Object.keys(defaults)) {
        if (key in changes) patch[key] = changes[key].newValue;
      }
      readSettings({ ...settings, ...patch });
      session?.renderSettings();
    });
    reconcile();
    for (const event of ['yt-navigate-finish', 'fullscreenchange', 'loadedmetadata', 'play']) {
      document.addEventListener(event, reconcile, true);
    }
    window.addEventListener('popstate', reconcile);
    // SPA 可能复用同一个 video，也可能单独替换播放器外层。
    setInterval(reconcile, 800);
  }
  init();
})();

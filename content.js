/* ===========================================================
 *  B站影子跟读助手
 *  鼠标点击倒退 / 滚轮倒退 / 双击倒退 / 微速播放
 * =========================================================== */
(function () {
  'use strict';

  /* ---------------- 默认设置 ---------------- */
  const DEFAULTS = {
    backShort: 1,        // 短退按钮秒数
    backLong: 2,         // 长退按钮秒数
    autoPause: true,     // 倒退后自动暂停
    wheelEnabled: true,  // 滚轮倒退开关
    wheelStep: 1,        // 滚轮倒退秒数
    dblClickEnabled: true, // 双击画面倒退开关
    dblClickStep: 2,     // 双击倒退秒数
    slowEnabled: true,   // 微速播放开关
    slowRate: 0.75,      // 微速倍速
    slowDuration: 3      // 微速持续秒数
  };

  const settings = Object.assign({}, DEFAULTS);

  /* ---------------- 运行时状态 ---------------- */
  let uiRoot = null;
  let pendingSlow = false;   // 下次播放时是否触发微速
  let slowTimer = null;
  let savedRate = null;      // 微速前的原始倍速
  let lastTimeText = '';
  const attached = new WeakSet();

  /* ---------------- 设置读写 ---------------- */
  function loadSettings(cb) {
    try {
      chrome.storage.sync.get(DEFAULTS, (items) => {
        Object.assign(settings, DEFAULTS, items || {});
        cb && cb();
      });
    } catch (e) {
      cb && cb();
    }
  }

  function saveSettings(patch) {
    Object.assign(settings, patch);
    try { chrome.storage.sync.set(patch); } catch (e) {}
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      let dirty = false;
      for (const k in changes) {
        if (k in DEFAULTS) {
          settings[k] = changes[k].newValue;
          dirty = true;
        }
      }
      if (dirty) {
        updateButtonLabels();
        const panel = uiRoot && uiRoot.querySelector('#sb-panel');
        if (!panel || !panel.classList.contains('open')) {
          syncPanelFromSettings();
        }
      }
    });
  } catch (e) {}

  /* ---------------- 工具函数 ---------------- */
  function getVideo() {
    return (
      document.querySelector('.bpx-player-container video') ||
      document.querySelector('#bilibili-player video') ||
      document.querySelector('video')
    );
  }

  function findPlayerContainer() {
    return (
      document.querySelector('.bpx-player-container') ||
      document.querySelector('#bilibili-player') ||
      document.querySelector('.bilibili-player-video-wrap') ||
      document.querySelector('.bilibili-player')
    );
  }

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '--:--';
    const total = Math.floor(sec * 10) / 10;
    const m = Math.floor(total / 60);
    const s = total - m * 60;
    return String(m).padStart(2, '0') + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  /* ---------------- 核心：倒退 ---------------- */
  function seekBack(seconds) {
    const v = getVideo();
    if (!v) return;

    const target = Math.max(0, v.currentTime - seconds);
    try { v.currentTime = target; } catch (e) {}
    lastTimeText = '';
    updateTimeDisplay();

    if (settings.autoPause) v.pause();

    if (v.paused) {
      pendingSlow = true;              // 用户恢复播放时触发微速
    } else if (settings.slowEnabled) {
      startSlow();                     // 未暂停时立即微速
    }
  }

  /* ---------------- 微速播放 ---------------- */
  function startSlow() {
    const v = getVideo();
    if (!v) return;
    if (savedRate === null) savedRate = v.playbackRate;
    v.playbackRate = settings.slowRate;
    clearTimeout(slowTimer);
    slowTimer = setTimeout(endSlow, Math.max(0.5, settings.slowDuration) * 1000);
  }

  function endSlow() {
    clearTimeout(slowTimer);
    slowTimer = null;
    const v = getVideo();
    if (v && savedRate !== null) {
      try { v.playbackRate = savedRate; } catch (e) {}
    }
    savedRate = null;
  }

  /* ---------------- 播放 / 暂停 ---------------- */
  function togglePlay() {
    const v = getVideo();
    if (!v) return;
    if (v.paused) {
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      v.pause();
    }
  }

  function onVideoPlay() {
    updatePlayPauseBtn(true);
    if (pendingSlow) {
      pendingSlow = false;
      if (settings.slowEnabled) startSlow();
    }
  }

  function onVideoPause() {
    updatePlayPauseBtn(false);
  }

  function attachToVideo(video) {
    if (attached.has(video)) return;
    attached.add(video);
    video.addEventListener('play', onVideoPlay);
    video.addEventListener('pause', onVideoPause);
  }

  /* ---------------- 构建 UI ---------------- */
  function createUI() {
    const root = document.createElement('div');
    root.id = 'sb-root';
    root.innerHTML = `
      <div class="sb-time" id="sb-time">00:00.0</div>

      <div class="sb-btn" id="sb-back-long" title="倒退长步长">
        <span class="sb-label">−2s</span>
      </div>

      <div class="sb-btn" id="sb-back-short" title="倒退短步长">
        <span class="sb-label">−1s</span>
      </div>

      <div class="sb-btn" id="sb-playpause" title="播放 / 暂停">
        <svg class="sb-ico-play" viewBox="0 0 24 24" width="30" height="30">
          <path d="M8 5v14l11-7z" fill="currentColor"/>
        </svg>
        <svg class="sb-ico-pause" viewBox="0 0 24 24" width="30" height="30" style="display:none">
          <path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor"/>
        </svg>
      </div>

      <div class="sb-btn" id="sb-settings" title="设置">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor">
          <path d="M12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7zm7.43-2.53c.04-.32.07-.64.07-.97s-.03-.66-.07-.97l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.5.5 0 0 0 14 2h-4a.5.5 0 0 0-.5.43l-.38 2.65c-.6.24-1.17.57-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64l2.11 1.65c-.04.31-.07.64-.07.97s.03.65.07.97l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46c.12.22.37.3.61.22l2.49-1c.52.41 1.09.74 1.69.98l.38 2.65c.04.25.25.43.5.43h4c.25 0 .46-.18.5-.43l.38-2.65c.6-.24 1.17-.57 1.69-.98l2.49 1c.24.08.49 0 .61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.11-1.65z"/>
        </svg>
      </div>

      <div class="sb-panel" id="sb-panel">
        <div class="sb-panel-title">影子跟读设置</div>

        <div class="sb-group">
          <div class="sb-row">
            <label>短退按钮步长（秒）</label>
            <input type="number" data-key="backShort" min="0.1" step="0.1">
          </div>
          <div class="sb-row">
            <label>长退按钮步长（秒）</label>
            <input type="number" data-key="backLong" min="0.1" step="0.1">
          </div>
        </div>

        <div class="sb-group">
          <div class="sb-row">
            <label>倒退后自动暂停</label>
            <input type="checkbox" data-key="autoPause">
          </div>
        </div>

        <div class="sb-group">
          <div class="sb-row">
            <label>鼠标滚轮倒退（向下滚）</label>
            <input type="checkbox" data-key="wheelEnabled">
          </div>
          <div class="sb-row sb-sub">
            <label>滚轮步长（秒）</label>
            <input type="number" data-key="wheelStep" min="0.1" step="0.1">
          </div>
        </div>

        <div class="sb-group">
          <div class="sb-row">
            <label>双击画面倒退</label>
            <input type="checkbox" data-key="dblClickEnabled">
          </div>
          <div class="sb-row sb-sub">
            <label>双击步长（秒）</label>
            <input type="number" data-key="dblClickStep" min="0.1" step="0.1">
          </div>
        </div>

        <div class="sb-group">
          <div class="sb-row">
            <label>倒退后微速播放</label>
            <input type="checkbox" data-key="slowEnabled">
          </div>
          <div class="sb-row sb-sub">
            <label>微速倍速</label>
            <input type="number" data-key="slowRate" min="0.1" max="2" step="0.05">
          </div>
          <div class="sb-row sb-sub">
            <label>持续时长（秒）</label>
            <input type="number" data-key="slowDuration" min="0.5" step="0.5">
          </div>
        </div>

        <div class="sb-row sb-actions">
          <button id="sb-reset">恢复默认</button>
        </div>
      </div>
    `;
    return root;
  }

  /* ---------------- UI 更新 ---------------- */
  function updateButtonLabels() {
    if (!uiRoot) return;
    const long = uiRoot.querySelector('#sb-back-long .sb-label');
    const short = uiRoot.querySelector('#sb-back-short .sb-label');
    if (long) long.textContent = '−' + settings.backLong + 's';
    if (short) short.textContent = '−' + settings.backShort + 's';
  }

  function updatePlayPauseBtn(isPlaying) {
    if (!uiRoot) return;
    const play = uiRoot.querySelector('.sb-ico-play');
    const pause = uiRoot.querySelector('.sb-ico-pause');
    if (!play || !pause) return;
    play.style.display = isPlaying ? 'none' : '';
    pause.style.display = isPlaying ? '' : 'none';
  }

  function updateTimeDisplay() {
    const el = uiRoot && uiRoot.querySelector('#sb-time');
    if (!el) return;
    const v = getVideo();
    if (!v) {
      if (lastTimeText !== '--:--') { el.textContent = '--:--'; lastTimeText = '--:--'; }
      return;
    }
    const txt = formatTime(v.currentTime);
    if (txt !== lastTimeText) {
      el.textContent = txt;
      lastTimeText = txt;
    }
  }

  function syncPanelFromSettings() {
    if (!uiRoot) return;
    const panel = uiRoot.querySelector('#sb-panel');
    if (!panel) return;
    panel.querySelectorAll('input[data-key]').forEach((input) => {
      const key = input.dataset.key;
      if (input.type === 'checkbox') input.checked = !!settings[key];
      else input.value = settings[key];
    });
    updateSubRows();
  }

  function updateSubRows() {
    if (!uiRoot) return;
    const panel = uiRoot.querySelector('#sb-panel');
    if (!panel) return;
    const map = {
      wheelEnabled: ['wheelStep'],
      dblClickEnabled: ['dblClickStep'],
      slowEnabled: ['slowRate', 'slowDuration']
    };
    for (const cbKey in map) {
      const cb = panel.querySelector('input[data-key="' + cbKey + '"]');
      const on = cb ? cb.checked : true;
      map[cbKey].forEach((k) => {
        const el = panel.querySelector('input[data-key="' + k + '"]');
        if (!el) return;
        el.disabled = !on;
        const row = el.closest('.sb-row');
        if (row) row.classList.toggle('sb-disabled', !on);
      });
    }
  }

  /* ---------------- 绑定事件 ---------------- */
  function bindUI(root) {
    /* 阻止事件冒泡到 B 站播放器（避免误触发播放/暂停、双击全屏等） */
    ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick'].forEach((evt) => {
      root.addEventListener(evt, (e) => {
        e.stopPropagation();
      });
    });

    /* 四个按钮 */
    root.querySelector('#sb-back-long').addEventListener('click', () => {
      seekBack(Number(settings.backLong));
    });

    root.querySelector('#sb-back-short').addEventListener('click', () => {
      seekBack(Number(settings.backShort));
    });

    root.querySelector('#sb-playpause').addEventListener('click', togglePlay);

    root.querySelector('#sb-settings').addEventListener('click', () => {
      root.querySelector('#sb-panel').classList.toggle('open');
    });

    /* 设置项 */
    root.querySelectorAll('#sb-panel input[data-key]').forEach((input) => {
      input.addEventListener('change', () => {
        const key = input.dataset.key;
        let value;
        if (input.type === 'checkbox') {
          value = input.checked;
        } else {
          value = parseFloat(input.value);
          if (isNaN(value) || value <= 0) {
            input.value = settings[key];
            return;
          }
        }
        const patch = {};
        patch[key] = value;
        saveSettings(patch);
        updateButtonLabels();
        updateSubRows();
      });
    });

    /* 恢复默认 */
    root.querySelector('#sb-reset').addEventListener('click', () => {
      try { chrome.storage.sync.set(DEFAULTS); } catch (e) {}
      Object.assign(settings, DEFAULTS);
      syncPanelFromSettings();
      updateButtonLabels();
    });
  }

  /* ---------------- 注入 UI ---------------- */
  function ensureUI() {
    const container = findPlayerContainer();
    if (!container) return;

    if (uiRoot && document.contains(uiRoot) && container.contains(uiRoot)) return;

    if (uiRoot && uiRoot.parentNode) uiRoot.parentNode.removeChild(uiRoot);

    uiRoot = createUI();

    const pos = getComputedStyle(container).position;
    if (pos === 'static') container.style.position = 'relative';

    container.appendChild(uiRoot);
    bindUI(uiRoot);
    updateButtonLabels();
    syncPanelFromSettings();
  }

  /* ---------------- 滚轮倒退（捕获阶段） ---------------- */
  document.addEventListener(
    'wheel',
    (e) => {
      if (!settings.wheelEnabled) return;
      if (e.target && e.target.closest && e.target.closest('#sb-root')) return;

      const v = getVideo();
      if (!v) return;
      const container = findPlayerContainer();
      if (!container) return;
      if (!container.contains(e.target) && e.target !== v) return;

      e.preventDefault();
      e.stopPropagation();

      if (e.deltaY > 0) seekBack(Number(settings.wheelStep));
    },
    { capture: true, passive: false }
  );

  /* ---------------- 双击画面倒退（捕获阶段） ---------------- */
  document.addEventListener(
    'dblclick',
    (e) => {
      if (!settings.dblClickEnabled) return;
      if (e.target && e.target.closest && e.target.closest('#sb-root')) return;

      const v = getVideo();
      if (!v) return;
      const container = findPlayerContainer();
      if (!container) return;
      if (!container.contains(e.target) && e.target !== v) return;

      e.preventDefault();
      e.stopPropagation();

      seekBack(Number(settings.dblClickStep));
    },
    { capture: true }
  );

  /* ---------------- 定时轮询 ---------------- */
  // 轻量：注入 UI + 绑定新视频元素
  setInterval(() => {
    ensureUI();
    const v = getVideo();
    if (v) attachToVideo(v);
  }, 800);

  // 高频：刷新时间戳
  setInterval(updateTimeDisplay, 150);

  /* ---------------- 启动 ---------------- */
  loadSettings(() => {
    ensureUI();
    const v = getVideo();
    if (v) {
      attachToVideo(v);
      updatePlayPauseBtn(!v.paused);
    }
    updateButtonLabels();
    updateTimeDisplay();
  });
})();
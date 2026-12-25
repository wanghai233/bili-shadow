// 在本机 Chrome 中使用离线页面和无声媒体，所有网络请求均由测试拦截。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const manifest = require('../manifest.json');

async function testSite(browser, youtube) {
  const page = await browser.newPage();
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const url = youtube ? 'https://www.youtube.com/watch?v=abc' : 'https://www.bilibili.com/video/BV123/';
  const player = youtube ? 'id="movie_player" class="html5-video-player"' : 'class="bpx-player-container"';
  const controls = youtube ? 'ytp-chrome-bottom' : 'bpx-player-control-wrap';
  const script = manifest.content_scripts[0];
  assert(script.matches.includes(new URL(url).origin + '/*'));
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `
    <style>body{margin:40px;background:#eee}main{width:960px;height:540px;position:relative;background:#ddd}
    video{width:100%;height:100%;background:#ddd}footer{position:absolute;bottom:0;height:30px;width:100%}</style>
    <main ${player}><video muted class="html5-main-video"></video><footer class="${controls}"></footer></main>` }));
  await page.goto(url);
  await page.evaluate(async () => {
    const buffer = new ArrayBuffer(44 + 8000 * 30);
    const data = new DataView(buffer);
    const write = (offset, text) => [...text].forEach((ch, i) => data.setUint8(offset + i, ch.charCodeAt(0)));
    write(0, 'RIFF'); write(8, 'WAVEfmt '); write(36, 'data');
    for (const [offset, n] of [[4, buffer.byteLength - 8], [16, 16], [24, 8000], [28, 8000], [40, buffer.byteLength - 44]]) {
      data.setUint32(offset, n, true);
    }
    for (const [offset, n] of [[20, 1], [22, 1], [32, 1], [34, 8]]) data.setUint16(offset, n, true);
    new Uint8Array(buffer, 44).fill(128);
    window.media = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
    const video = document.querySelector('video');
    video.src = window.media;
    await new Promise(resolve => video.onloadedmetadata = resolve);
    video.currentTime = 10;
    video.playbackRate = 1.5;
  });
  const get = s => page.locator(s);
  const btn = key => get(`#sb-root [data-action="${key}"]`);
  const click = key => btn(key).click();
  const video = get('video');
  const time = () => video.evaluate(v => v.currentTime);
  const rate = () => video.evaluate(v => v.playbackRate);
  const wheel = (deltaY, target = video) => target.evaluate((el, deltaY) =>
    el.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })), deltaY);
  const drag = async (el, x, y) => {
    const box = await el.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.up();
  };
  await btn('play').waitFor();
  assert.equal(await wheel(-100), true);
  assert.equal(await wheel(100, get('footer')), true);
  await video.evaluate(v => {
    for (let i = 0; i < 8; i++) v.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true, cancelable: true }));
  });
  assert.equal(await time(), 9);
  await page.waitForTimeout(200);
  assert.equal(await wheel(120), false);
  assert.equal(await time(), 8);
  await page.mouse.dblclick(160, 200);
  assert.equal(await time(), 6);
  await click('backShort');
  assert.equal(await time(), 5);
  await click('play');
  await page.waitForFunction(() => document.querySelector('video').playbackRate === 0.75);
  await click('mini');
  assert.equal(await rate(), 1.5);
  await video.evaluate(v => v.pause());
  assert.equal(await wheel(80), true);
  const t = await time();
  await page.mouse.dblclick(160, 200);
  assert.equal(await time(), t);
  await drag(btn('expand'), 105, 118);
  assert(await btn('expand').isVisible());
  assert((await btn('expand').boundingBox()).x < 120);
  await click('expand');
  await drag(get('.sb-grip'), 0, 0);
  assert((await get('.sb-bar').boundingBox()).x < 50);
  await click('settings');
  await get('.sb-row').first().getByTitle('增加短退').click();
  assert.equal(await btn('backShort').textContent(), '−1.1s');
  await get('[data-key="slowEnabled"]').click();
  assert.equal(await get('[data-key="slowRate"]').isVisible(), false);
  await click('reset');
  await click('close');
  await drag(get('.sb-grip'), 1090, 710);
  await get('main').evaluate(el => Object.assign(el.style, { width: '288px', height: '162px' }));
  await page.waitForTimeout(100);
  const box = await get('.sb-bar').boundingBox();
  assert(box.x >= 40 && box.x + box.width <= 328 && box.y + box.height <= 202);
  await click('settings');
  await click('close');
  await get('main').evaluate(el => Object.assign(el.style, { width: '960px', height: '540px' }));
  await click('backLong');
  assert(await video.evaluate(v => v.paused));
  await click('play');
  await page.waitForFunction(() => document.querySelector('video').playbackRate === 0.75);
  await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.5, null, { timeout: 4800 });
  await click('backLong');
  await click('play');
  await page.waitForFunction(() => document.querySelector('video').playbackRate === 0.75);
  await video.evaluate(v => {
    window.oldVideo = v;
    const replacement = document.createElement('video');
    replacement.muted = true;
    replacement.src = window.media;
    v.replaceWith(replacement);
  });
  await page.waitForFunction(() => oldVideo.playbackRate === 1.5);
  assert.equal(await rate(), 1);
  await click('backShort');
  await page.evaluate(next => {
    history.pushState({}, '', next);
    document.dispatchEvent(new Event('yt-navigate-finish'));
  }, youtube ? '/watch?v=xyz' : '/video/BV456/');
  await click('play');
  await page.waitForFunction(() => !document.querySelector('video').paused);
  await page.waitForTimeout(100);
  assert.equal(await rate(), 1);
  await click('backLong');
  await click('play');
  await page.waitForFunction(() => document.querySelector('video').playbackRate === 0.75);
  await video.evaluate(v => { v.playbackRate = 1.25; });
  await click('mini');
  assert.equal(await rate(), 1.25);
  await click('expand');
  await video.evaluate(v => { v.playbackRate = 1; });
  await click('backLong');
  await click('mini');
  await video.evaluate(v => v.play());
  assert.equal(await rate(), 1);
  await page.evaluate(() => {
    history.pushState({}, '', '/');
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  assert.equal(await get('#sb-root').count(), 0);
  await page.evaluate(next => {
    history.pushState({}, '', next);
    document.dispatchEvent(new Event('yt-navigate-finish'));
  }, url);
  assert(await btn('expand').isVisible());
  await page.reload();
  await btn('expand').waitFor();
  assert((await btn('expand').boundingBox()).x < 120);
  await click('expand');
  await btn('play').waitFor();
  assert((await get('.sb-bar').boundingBox()).x > 560);
  await get('main').evaluate(el => el.requestFullscreen());
  await page.waitForTimeout(200);
  const full = await get('.sb-bar').boundingBox();
  const playerBox = await get('main').boundingBox();
  assert(full.x >= playerBox.x && full.y >= playerBox.y && full.x + full.width <= playerBox.x + playerBox.width &&
    full.y + full.height <= playerBox.y + playerBox.height);
  await click('mini');
  await page.evaluate(() => document.exitFullscreen());
  await btn('expand').waitFor();
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS', url);
}

(async () => {
  // 使用临时配置与管道连接，只加载当前项目。不连接日常浏览器。
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chrome', headless: true, viewport: { width: 1100, height: 740 },
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging']
  });
  try {
    const client = await browser.browser().newBrowserCDPSession();
    await client.send('Extensions.loadUnpacked', { path: path.resolve(__dirname, '..') });
    await testSite(browser, false);
    await testSite(browser, true);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

/**
 * Offline Chrome E2E tests for NYTimes Betamax players.
 *
 * Serves local HTML/media at http://www.nytimes.com/* via Puppeteer request
 * interception so Chrome runs the real MV3 extension (content-bridge + inject)
 * against faithful <nyt-betamax> and <nyt-video-feed> shadow-DOM layouts.
 */

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { launchChromeWithExtension, assert } from './e2e-utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const TEST_MEDIA_BYTES = readFileSync(join(__dirname, 'fixtures/test.wav'));

const ARTICLE_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>NYT Betamax Article Fixture</title>
    <style>
      body { margin: 0; padding: 24px; font-family: sans-serif; }
      .promo-card { pointer-events: none; width: 120px; height: 180px; }
    </style>
  </head>
  <body>
    <audio id="article-audio" src="/media/test.wav" preload="auto"></audio>
    <div id="article-player-wrap" style="position: relative; width: 480px; height: 270px;">
      <nyt-betamax id="main-betamax">
        <nyt-betamax-cover></nyt-betamax-cover>
        <nyt-betamax-overlay-controls id="main-overlay"></nyt-betamax-overlay-controls>
      </nyt-betamax>
    </div>
    <div class="promo-card">
      <nyt-betamax id="promo-betamax">
        <nyt-betamax-cover></nyt-betamax-cover>
      </nyt-betamax>
    </div>
    <video id="loose-gif" src="/media/test.wav" loop muted preload="auto"></video>
    <script>
      window.__overlayClicks = 0;

      customElements.define('nyt-betamax-overlay-controls', class extends HTMLElement {
        connectedCallback() {
          this.style.cssText = 'grid-area: 2 / 2 / 2 / 2; width: 100%; height: 100%; pointer-events: auto; display: block;';
          const sr = this.attachShadow({ mode: 'open' });
          const layer = document.createElement('div');
          layer.style.cssText = 'width: 100%; height: 100%; position: relative;';
          layer.addEventListener('click', () => { window.__overlayClicks += 1; });
          const fsBtn = document.createElement('button');
          fsBtn.id = 'enter-fs';
          fsBtn.textContent = 'FS';
          fsBtn.style.cssText = 'position: absolute; right: 12px; bottom: 12px;';
          fsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const host = this.closest('nyt-betamax');
            const container = host.shadowRoot.querySelector('[data-testid="betamax-player"]');
            container.requestFullscreen();
          });
          layer.appendChild(fsBtn);
          sr.appendChild(layer);
        }
      });

      customElements.define('nyt-betamax', class extends HTMLElement {
        connectedCallback() {
          const sr = this.attachShadow({ mode: 'open' });
          const style = document.createElement('style');
          style.textContent = \`
            :host {
              display: grid;
              grid-template-columns: min-content minmax(0px, 1fr) min-content;
              grid-template-rows: min-content minmax(0px, 1fr) min-content;
              width: 100%;
              height: 100%;
            }
            ._container { display: contents; }
            ._container:fullscreen {
              display: grid;
              grid-template-columns: min-content minmax(0px, 1fr) min-content;
              grid-template-rows: min-content minmax(0px, 1fr) min-content;
              justify-content: center;
              background: black;
            }
            ._video {
              width: 100%;
              height: 100%;
              grid-area: 2 / 2 / 2 / 2;
              display: grid;
              grid-template-columns: 100%;
              grid-template-rows: 100%;
              overflow: hidden;
              pointer-events: none;
            }
            ._video video {
              grid-area: 1 / 1 / 1 / 1;
              width: 100%;
              height: 100%;
              display: block;
            }
            #internal-sentinel {
              background-color: rgb(18, 18, 18);
            }
          \`;
          const container = document.createElement('div');
          container.className = '_container';
          container.setAttribute('data-testid', 'betamax-player');

          const videoWrap = document.createElement('div');
          videoWrap.className = '_video';

          const video = document.createElement('video');
          video.setAttribute('data-testid', 'betamax-video');
          video.loop = true;
          video.muted = true;
          video.playsInline = true;
          video.preload = 'auto';
          video.src = '/media/test.wav';

          const sentinel = document.createElement('button');
          sentinel.id = 'internal-sentinel';
          sentinel.style.display = 'none';

          videoWrap.appendChild(video);
          container.append(videoWrap, sentinel, document.createElement('slot'));
          sr.append(style, container);
        }
      });
    </script>
  </body>
</html>`;

const FEED_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>NYT Video Watch Feed Fixture</title>
    <style>
      body { margin: 0; }
    </style>
  </head>
  <body>
    <nyt-video-feed id="feed"></nyt-video-feed>
    <script>
      customElements.define('nyt-betamax', class extends HTMLElement {
        connectedCallback() {
          const sr = this.attachShadow({ mode: 'open' });
          const style = document.createElement('style');
          style.textContent = \`
            :host {
              display: grid;
              grid-template-columns: min-content minmax(0px, 1fr) min-content;
              grid-template-rows: min-content minmax(0px, 1fr) min-content;
              width: 360px;
              height: 600px;
              pointer-events: all;
            }
            ._container { display: contents; pointer-events: all; }
            ._video {
              width: 100%;
              height: 100%;
              grid-area: 2 / 2 / 2 / 2;
              display: grid;
              grid-template-columns: 100%;
              grid-template-rows: 100%;
              overflow: hidden;
              pointer-events: none;
            }
            ._pool { display: grid; grid-area: 1 / 1; pointer-events: none; }
            ._pool-target { display: contents; pointer-events: none; }
            ._video video { grid-area: 1 / 1 / 1 / 1; width: 100%; height: 100%; display: block; pointer-events: none; }
          \`;
          const container = document.createElement('div');
          container.className = '_container';
          container.setAttribute('data-testid', 'betamax-player');
          const videoWrap = document.createElement('div');
          videoWrap.className = '_video';
          const pool = document.createElement('div');
          pool.className = '_pool';
          pool.setAttribute('data-testid', 'pool-render-container');
          const poolTarget = document.createElement('span');
          poolTarget.className = '_pool-target';
          if (this.hasAttribute('data-initial-video')) {
            const video = document.createElement('video');
            video.setAttribute('data-testid', 'betamax-video');
            video.loop = true;
            video.muted = true;
            video.preload = 'auto';
            video.src = '/media/test.wav';
            poolTarget.appendChild(video);
          }
          pool.appendChild(poolTarget);
          videoWrap.appendChild(pool);
          container.append(videoWrap, document.createElement('slot'));
          sr.append(style, container);
        }
      });

      customElements.define('nyt-video-feed', class extends HTMLElement {
        connectedCallback() {
          const sr = this.attachShadow({ mode: 'open' });
          const fixed = document.createElement('div');
          fixed.style.cssText = 'position: fixed; inset: 0; z-index: 3; pointer-events: all;';
          const scroller = document.createElement('div');
          scroller.id = 'scroller';
          scroller.style.cssText = 'position: static; height: 600px; width: 360px; overflow: auto; pointer-events: all;';
          for (let i = 0; i < 3; i += 1) {
            const article = document.createElement('article');
            article.style.cssText = 'position: static; width: 360px; height: 600px;';
            const host = document.createElement('nyt-betamax');
            host.setAttribute('data-testid', 'feed-player');
            if (i < 2) {
              host.setAttribute('data-initial-video', '');
            }
            host.appendChild(document.createElement('nyt-betamax-cover'));
            article.appendChild(host);
            scroller.appendChild(article);
          }
          fixed.appendChild(scroller);
          sr.appendChild(fixed);
        }
      });
    </script>
  </body>
</html>`;

export default async function runNYTimesE2ETests() {
  console.log('🗞️  Running NYTimes Betamax E2E Tests...');

  let browser;
  let passed = 0;
  let failed = 0;

  const runTest = async (name, test) => {
    try {
      console.log(`   🧪 ${name}`);
      await test();
      console.log(`   ✅ ${name}`);
      passed++;
    } catch (error) {
      console.log(`   ❌ ${name}: ${error.message}`);
      failed++;
    }
  };

  try {
    const launched = await launchChromeWithExtension();
    browser = launched.browser;
    const { page } = launched;

    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.hostname.endsWith('nytimes.com')) {
        if (url.pathname === '/media/test.wav') {
          req.respond({
            status: 200,
            contentType: 'audio/wav',
            body: TEST_MEDIA_BYTES,
          });
          return;
        }
        if (url.pathname === '/video/watch') {
          req.respond({ status: 200, contentType: 'text/html', body: FEED_HTML });
          return;
        }
        req.respond({ status: 200, contentType: 'text/html', body: ARTICLE_HTML });
        return;
      }
      req.continue();
    });

    await runTest(
      'attaches clickable controller on betamax alongside audio while leaving player internals untouched',
      async () => {
        await page.goto('http://www.nytimes.com/2026/11/13/opinion/article.html', {
          waitUntil: 'domcontentloaded',
        });

        await page.waitForFunction(
          () => {
            const mainVideo = document
              .getElementById('main-betamax')
              ?.shadowRoot?.querySelector('video');
            const audio = document.getElementById('article-audio');
            return Boolean(mainVideo?.vsc && audio?.vsc);
          },
          { timeout: 10000 }
        );

        // Ensure document-level customCSS cannot leak into <nyt-betamax> internals
        const state = await page.evaluate(() => {
          document.documentElement.dispatchEvent(
            new CustomEvent('VSC_STORAGE_CHANGED', {
              detail: {
                customCSS: { newValue: 'button { background-color: rgb(255, 0, 0) !important; }' },
              },
            })
          );
          const mainHost = document.getElementById('main-betamax');
          const promoHost = document.getElementById('promo-betamax');
          const mainVideo = mainHost.shadowRoot.querySelector('video');
          const promoVideo = promoHost.shadowRoot.querySelector('video');
          const looseGif = document.getElementById('loose-gif');
          const sentinel = mainHost.shadowRoot.getElementById('internal-sentinel');
          const wrapper = mainVideo.vsc.div;
          const inner = wrapper.shadowRoot.querySelector('#controller');
          const vr = mainVideo.getBoundingClientRect();
          const wr = wrapper.getBoundingClientRect();
          const ir = inner.getBoundingClientRect();
          const sentinelBg = getComputedStyle(sentinel).backgroundColor;
          document.documentElement.dispatchEvent(
            new CustomEvent('VSC_STORAGE_CHANGED', {
              detail: { customCSS: { newValue: '' } },
            })
          );

          return {
            handler: window.VSC.siteHandlerManager.getCurrentHandler().constructor.name,
            promoControlled: Boolean(promoVideo.vsc),
            looseGifControlled: Boolean(looseGif.vsc),
            betamaxAdoptedSheets: mainHost.shadowRoot.adoptedStyleSheets.length,
            sentinelBg,
            wrapperSize: [Math.round(wr.width), Math.round(wr.height)],
            offsetFromVideo: [Math.round(ir.left - vr.left), Math.round(ir.top - vr.top)],
            indicatorCenter: [ir.left + ir.width / 2, ir.top + ir.height / 2],
            playerBodyPoint: [vr.left + vr.width / 2, vr.top + vr.height / 2],
          };
        });

        assert.equal(state.handler, 'NYTimesHandler', 'NYTimesHandler should be active');
        assert.false(state.promoControlled, 'Cover-only promo betamax must remain ignored');
        assert.false(state.looseGifControlled, 'Loose gif-like video must remain ignored');
        assert.equal(state.betamaxAdoptedSheets, 0, 'Page shadow root must keep 0 adopted sheets');
        assert.equal(
          state.sentinelBg,
          'rgb(18, 18, 18)',
          'Document customCSS must not style third-party component internals'
        );
        assert.equal(
          JSON.stringify(state.wrapperSize),
          JSON.stringify([0, 0]),
          'Host wrapper must collapse to 0x0 via place-self: start'
        );
        assert.equal(
          JSON.stringify(state.offsetFromVideo),
          JSON.stringify([15, 10]),
          'Inner controller should sit at top-left margin (15, 10) of video'
        );

        // Arm a one-shot listener for VSC's native 1.1x ratechange echo before clicking "+"
        await page.evaluate(() => {
          const video = document.getElementById('main-betamax').shadowRoot.querySelector('video');
          window.__echoDelivered = false;
          video.addEventListener(
            'ratechange',
            () => {
              window.__echoDelivered = true;
            },
            { once: true }
          );
        });

        await page.mouse.move(state.indicatorCenter[0], state.indicatorCenter[1]);
        const fasterPoint = await page.evaluate(() => {
          const mainVideo = document
            .getElementById('main-betamax')
            .shadowRoot.querySelector('video');
          const btn = mainVideo.vsc.div.shadowRoot.querySelector('button[data-action="faster"]');
          const r = btn.getBoundingClientRect();
          return [r.left + r.width / 2, r.top + r.height / 2];
        });
        await page.mouse.click(fasterPoint[0], fasterPoint[1]);
        await page.waitForFunction(() => window.__echoDelivered === true, { timeout: 2000 });

        const afterButtonClick = await page.evaluate(() => {
          const video = document.getElementById('main-betamax').shadowRoot.querySelector('video');
          const rateAfterClick = video.playbackRate;
          // Simulate an autonomous site rate write immediately after VSC's echo:
          // both shadow-root ratechange observation AND nested VSC click filtering
          // are required to fight 1.7x back to 1.1x.
          video.playbackRate = 1.7;
          return {
            rateAfterClick,
            overlayClicks: window.__overlayClicks,
          };
        });
        await page.waitForFunction(
          () =>
            document.getElementById('main-betamax').shadowRoot.querySelector('video')
              .playbackRate === 1.1,
          { timeout: 2000 }
        );
        assert.equal(
          afterButtonClick.rateAfterClick,
          1.1,
          `Clicking + should raise speed from 1.0 to 1.1, got ${afterButtonClick.rateAfterClick}`
        );
        assert.equal(
          afterButtonClick.overlayClicks,
          0,
          'Clicking VSC must not leak to NYT overlay'
        );

        // Real-click the player body outside the indicator: NYT overlay must receive it
        await page.mouse.click(state.playerBodyPoint[0], state.playerBodyPoint[1]);
        const overlayClicksAfter = await page.evaluate(() => window.__overlayClicks);
        assert.equal(
          overlayClicksAfter,
          1,
          'Clicking outside the indicator must reach NYT overlay controls'
        );
      }
    );

    await runTest('keeps controller visible and clickable inside Betamax fullscreen', async () => {
      await page.goto('http://www.nytimes.com/2026/11/13/opinion/article.html', {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForFunction(
        () =>
          Boolean(document.getElementById('main-betamax')?.shadowRoot?.querySelector('video')?.vsc),
        { timeout: 10000 }
      );

      await page.bringToFront();
      await page.evaluate(() => {
        const overlay = document.getElementById('main-overlay');
        overlay.shadowRoot.getElementById('enter-fs').focus();
      });
      await page.keyboard.press('Enter');

      await page.waitForFunction(
        () => Boolean(document.getElementById('main-betamax').shadowRoot.fullscreenElement),
        { timeout: 5000 }
      );

      const fsState = await page.evaluate(() => {
        const host = document.getElementById('main-betamax');
        const video = host.shadowRoot.querySelector('video');
        const inner = video.vsc.div.shadowRoot.querySelector('#controller');
        const vr = video.getBoundingClientRect();
        const ir = inner.getBoundingClientRect();
        return {
          baselineRate: video.playbackRate,
          inFullscreenSubtree: host.shadowRoot.fullscreenElement.contains(video.vsc.div),
          offset: [Math.round(ir.left - vr.left), Math.round(ir.top - vr.top)],
          indicatorCenter: [ir.left + ir.width / 2, ir.top + ir.height / 2],
        };
      });

      assert.true(fsState.inFullscreenSubtree, 'Controller must live inside fullscreen element');
      assert.equal(
        JSON.stringify(fsState.offset),
        JSON.stringify([15, 10]),
        'Controller offset in fullscreen should remain (15, 10)'
      );

      await page.mouse.move(fsState.indicatorCenter[0], fsState.indicatorCenter[1]);
      const fsFasterPoint = await page.evaluate(() => {
        const video = document.getElementById('main-betamax').shadowRoot.querySelector('video');
        const btn = video.vsc.div.shadowRoot.querySelector('button[data-action="faster"]');
        const r = btn.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      });
      await page.mouse.click(fsFasterPoint[0], fsFasterPoint[1]);

      const expectedRate = Number((fsState.baselineRate + 0.1).toFixed(2));
      const fsRate = await page.evaluate(
        () => document.getElementById('main-betamax').shadowRoot.querySelector('video').playbackRate
      );
      assert.equal(fsRate, expectedRate, `Clicking + inside fullscreen should set ${expectedRate}`);

      await page.evaluate(() => document.exitFullscreen());
    });

    await runTest(
      'scrolls controllers with cards in a position:fixed feed and follows pooled video reparenting',
      async () => {
        await page.goto('http://www.nytimes.com/video/watch', { waitUntil: 'domcontentloaded' });

        await page.waitForFunction(
          () => {
            const feed = document.getElementById('feed')?.shadowRoot;
            const hosts = feed ? Array.from(feed.querySelectorAll('nyt-betamax')) : [];
            return (
              hosts.length === 3 &&
              Boolean(hosts[0].shadowRoot?.querySelector('video')?.vsc) &&
              Boolean(hosts[1].shadowRoot?.querySelector('video')?.vsc)
            );
          },
          { timeout: 10000 }
        );

        // Scroll feed scroller to card 1
        await page.evaluate(() => {
          const scroller = document.getElementById('feed').shadowRoot.getElementById('scroller');
          scroller.scrollTop = 600;
        });

        const scrolled = await page.evaluate(() => {
          const feed = document.getElementById('feed').shadowRoot;
          const [h0, h1] = Array.from(feed.querySelectorAll('nyt-betamax'));
          const v0 = h0.shadowRoot.querySelector('video');
          const v1 = h1.shadowRoot.querySelector('video');
          const ir0 = v0.vsc.div.shadowRoot.querySelector('#controller').getBoundingClientRect();
          const ir1 = v1.vsc.div.shadowRoot.querySelector('#controller').getBoundingClientRect();
          const vr1 = v1.getBoundingClientRect();
          return {
            c0Top: Math.round(ir0.top),
            c1Offset: [Math.round(ir1.left - vr1.left), Math.round(ir1.top - vr1.top)],
            c1Center: [ir1.left + ir1.width / 2, ir1.top + ir1.height / 2],
          };
        });

        assert.true(scrolled.c0Top < -500, 'Card 0 controller must scroll offscreen with card 0');
        assert.equal(
          JSON.stringify(scrolled.c1Offset),
          JSON.stringify([15, 10]),
          'Card 1 controller must align at (15, 10) after scroll'
        );

        await page.mouse.move(scrolled.c1Center[0], scrolled.c1Center[1]);
        const c1Faster = await page.evaluate(() => {
          const [, h1] = Array.from(
            document.getElementById('feed').shadowRoot.querySelectorAll('nyt-betamax')
          );
          const btn = h1.shadowRoot
            .querySelector('video')
            .vsc.div.shadowRoot.querySelector('button[data-action="faster"]');
          const r = btn.getBoundingClientRect();
          return [r.left + r.width / 2, r.top + r.height / 2];
        });
        await page.mouse.click(c1Faster[0], c1Faster[1]);

        const [rate0BeforePool, rate1AfterClick] = await page.evaluate(() => {
          const [h0, h1] = Array.from(
            document.getElementById('feed').shadowRoot.querySelectorAll('nyt-betamax')
          );
          return [
            h0.shadowRoot.querySelector('video').playbackRate,
            h1.shadowRoot.querySelector('video').playbackRate,
          ];
        });
        assert.equal(rate0BeforePool, 1, 'Card 0 playbackRate should stay untouched on card 1 +');
        assert.equal(rate1AfterClick, 1.1, 'Card 1 playbackRate should advance to 1.1');

        // Real <nyt-betamax-pool> recycling: move card 0's <video> into card 2's pool target
        // via ordinary DOM reparenting and scroll to card 2.
        await page.evaluate(() => {
          const feed = document.getElementById('feed').shadowRoot;
          const [h0, , h2] = Array.from(feed.querySelectorAll('nyt-betamax'));
          const pooledVideo = h0.shadowRoot.querySelector('video');
          const targetSlot = h2.shadowRoot.querySelector('._pool-target');
          targetSlot.appendChild(pooledVideo);
          feed.getElementById('scroller').scrollTop = 1200;
        });

        await page.waitForFunction(
          () => {
            const feed = document.getElementById('feed').shadowRoot;
            const [h0, , h2] = Array.from(feed.querySelectorAll('nyt-betamax'));
            const v2 = h2.shadowRoot.querySelector('video');
            return (
              h0.shadowRoot.querySelectorAll('vsc-controller').length === 0 &&
              h2.shadowRoot.querySelectorAll('vsc-controller').length === 1 &&
              Boolean(v2?.vsc) &&
              h2.shadowRoot.contains(v2.vsc.div)
            );
          },
          { timeout: 5000 }
        );

        // Verify shadow ratechange observation moved to card 2: autonomous 1.9x must fight back!
        await page.evaluate(() => {
          const [, , h2] = Array.from(
            document.getElementById('feed').shadowRoot.querySelectorAll('nyt-betamax')
          );
          h2.shadowRoot.querySelector('video').playbackRate = 1.9;
        });
        await page.waitForFunction(
          () => {
            const [, , h2] = Array.from(
              document.getElementById('feed').shadowRoot.querySelectorAll('nyt-betamax')
            );
            return h2.shadowRoot.querySelector('video').playbackRate === 1.1;
          },
          { timeout: 2000 }
        );

        const poolCheck = await page.evaluate(() => {
          const [h0, , h2] = Array.from(
            document.getElementById('feed').shadowRoot.querySelectorAll('nyt-betamax')
          );
          const v2 = h2.shadowRoot.querySelector('video');
          const ir2 = v2.vsc.div.shadowRoot.querySelector('#controller').getBoundingClientRect();
          const vr2 = v2.getBoundingClientRect();
          const em = window.VSC_controller.eventManager;
          return {
            h0Subscribed: em.shadowRateCounts.has(h0.shadowRoot),
            h2Subscribed: em.shadowRateCounts.has(h2.shadowRoot),
            c2Offset: [Math.round(ir2.left - vr2.left), Math.round(ir2.top - vr2.top)],
            v2Rate: v2.playbackRate,
          };
        });
        assert.false(poolCheck.h0Subscribed, 'Recycled source shadow root must be unsubscribed');
        assert.true(poolCheck.h2Subscribed, 'Destination shadow root must be subscribed');
        assert.equal(
          JSON.stringify(poolCheck.c2Offset),
          JSON.stringify([15, 10]),
          'Reparented pooled video controller must align at (15, 10) on card 2'
        );
        assert.equal(poolCheck.v2Rate, 1.1, 'Reparented pooled video must fight back to 1.1x');
      }
    );
  } catch (error) {
    console.log(`   💥 Test setup failed: ${error.message}`);
    failed++;
  } finally {
    if (browser) {
      await browser.close();
    }
  }

  console.log(`\n   📊 NYTimes E2E Results: ${passed} passed, ${failed} failed`);
  return { passed, failed };
}

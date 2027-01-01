/**
 * E2E tests for VSC and YouTube's own speed panel used on the same video.
 *
 * Runs offline: requests to www.youtube.com are answered with a local fixture,
 * so the real extension, YouTubeHandler, and trusted mouse input are exercised
 * against a player that behaves like the live one (see the fixture header).
 */

import { readFileSync } from 'fs';
import { launchChromeWithExtension, sleep, assert } from './e2e-utils.js';

const WATCH_URL = 'https://www.youtube.com/watch?v=fixture';
const EMBED_URL = 'https://www.youtube.com/embed/fixture';

export default async function runYouTubeNativeSpeedE2ETests() {
  console.log('🎚️  Running YouTube Native Speed E2E Tests...');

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

    const html = readFileSync(new URL('./youtube-native-speed.html', import.meta.url));
    const audio = readFileSync(new URL('./fixtures/test.wav', import.meta.url));
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname === '/watch' || pathname === '/embed/fixture') {
        request.respond({ contentType: 'text/html', body: html });
      } else if (pathname === '/fixture.wav') {
        request.respond({ contentType: 'audio/wav', body: audio });
      } else {
        request.respond({ status: 404, body: '' });
      }
    });

    /** Load a fresh player and set a speed through VSC, as a shortcut would. */
    const openAt = async (vscSpeed, url = WATCH_URL) => {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => {
          const video = document.querySelector('video');
          return video?.readyState >= 2 && !!video.vsc;
        },
        { timeout: 15000 }
      );
      await page.evaluate((speed) => {
        const video = document.querySelector('video');
        video.vsc.actionHandler.adjustSpeed(video, speed);
      }, vscSpeed);
      await sleep(400);
    };

    const speeds = () =>
      page.evaluate(() => {
        const video = document.querySelector('video');
        return {
          video: video.playbackRate,
          youtube: document.getElementById('movie_player').getPlaybackRate(),
          badge: Number(video.vsc.speedIndicator.textContent),
        };
      });

    const expectAll = async (rate) => {
      const actual = await speeds();
      for (const [owner, value] of Object.entries(actual)) {
        assert.equal(value, rate, `${owner} speed, from ${JSON.stringify(actual)}`);
      }
    };

    /** Drag the slider thumb with a real mouse, holding it for `holdMs`. */
    const dragSliderTo = async (rate, holdMs, steps = 8) => {
      const box = await (await page.$('.ytp-varispeed-input-slider')).boundingBox();
      const thumb = 16;
      const x = (value) => box.x + thumb / 2 + ((value - 0.25) / 1.75) * (box.width - thumb);
      const y = box.y + box.height / 2;
      const start = await page.$eval('.ytp-varispeed-input-slider', (el) => Number(el.value));
      await page.mouse.move(x(start), y);
      await page.mouse.down();
      await page.mouse.move(x(rate), y, { steps });
      await sleep(holdMs);
      await page.mouse.up();
      await sleep(400);
    };

    await runTest('a VSC speed change reaches the YouTube player', async () => {
      await openAt(1.7);
      await expectAll(1.7);
    });

    await runTest('choosing 1.0 in YouTube after a VSC change returns to 1.0', async () => {
      await openAt(1.7);
      await page.click('[data-rate="1"]');
      await sleep(400);
      await expectAll(1);
    });

    await runTest('the YouTube + button steps from the speed VSC set', async () => {
      await openAt(1.7);
      await page.click('[data-step="0.05"]');
      await sleep(400);
      await expectAll(1.75);
    });

    await runTest('a slow YouTube slider drag is kept', async () => {
      await openAt(1.2);
      await dragSliderTo(1.6, 700);
      await expectAll(1.6);
    });

    await runTest('a slow YouTube slider drag to 2x is kept', async () => {
      await openAt(1.2);
      await dragSliderTo(2, 700);
      await expectAll(2);
    });

    await runTest('one click on 1.0 is kept in an embedded player', async () => {
      await openAt(1.7, EMBED_URL);
      await page.click('[data-rate="1"]');
      await sleep(400);
      await expectAll(1);
    });

    await runTest('a slow slider drag is kept in an embedded player', async () => {
      await openAt(1.2, EMBED_URL);
      // Few enough steps that VSC cannot pass by exhausting its fight budget.
      await dragSliderTo(1.6, 700, 2);
      await expectAll(1.6);
    });

    await runTest(
      'a page that answers every YouTube rate change with 1x does not win',
      async () => {
        await openAt(1, EMBED_URL);
        await page.evaluate(() => {
          const player = document.getElementById('movie_player');
          player.addEventListener('onPlaybackRateChange', () => player.setPlaybackRate(1));
          const video = document.querySelector('video');
          video.vsc.actionHandler.adjustSpeed(video, 1.7);
        });
        await sleep(1000);
        const { video, badge } = await speeds();
        assert.equal(video, 1.7, 'video speed');
        assert.equal(badge, 1.7, 'badge');
      }
    );

    await runTest('VSC speeds YouTube cannot represent still apply exactly', async () => {
      await openAt(3);
      assert.equal((await speeds()).video, 3, 'above the YouTube maximum');
      await openAt(1.33);
      assert.equal((await speeds()).video, 1.33, 'between YouTube steps');
    });
  } catch (error) {
    console.log(`   💥 Test setup failed: ${error.message}`);
    failed++;
  } finally {
    await browser?.close();
  }

  console.log(`\n   📊 YouTube Native Speed: ${passed} passed, ${failed} failed`);
  return { passed, failed };
}

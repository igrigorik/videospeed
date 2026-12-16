/**
 * E2E tests for the mouse wheel as a user-bound shortcut.
 *
 * The wheel does nothing by default. A direction recorded in the options
 * page becomes an ordinary shortcut that fires only while the pointer is
 * over a controller, and only for that controller's media. These tests use
 * trusted wheel input (page.mouse.wheel): the recorder and the controller
 * both read real WheelEvent deltas and modifier state.
 */

import { launchChromeWithExtension, sleep, assert } from './e2e-utils.js';

export default async function runWheelShortcutE2ETests() {
  console.log('🖱️  Running Wheel Shortcut E2E Tests...');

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

    const worker = await browser.waitForTarget((target) => target.type() === 'service_worker', {
      timeout: 15000,
    });
    const extensionId = new URL(worker.url()).host;
    const optionsPage = await browser.newPage();
    await optionsPage.goto(`chrome-extension://${extensionId}/ui/options/options.html`, {
      waitUntil: 'domcontentloaded',
    });
    await optionsPage.waitForSelector('#shortcuts-container .customs');

    const fixtureUrl = `file://${process.cwd()}/tests/e2e/dual-video.html`;
    const visitFixture = async () => {
      await page.bringToFront();
      await page.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelectorAll('vsc-controller').length === 2, {
        timeout: 15000,
      });
      await page.evaluate(() => {
        document.querySelectorAll('video').forEach((video) => {
          video.volume = 0.5;
        });
      });
    };

    const mediaState = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('video')].map((video) => ({
          rate: video.playbackRate,
          volume: video.volume,
        }))
      );

    /**
     * Rest the pointer on a controller's speed badge, then scroll one notch.
     * The badge is the part of the controller that exists before hover
     * expands it; the rest exceeds the hover dwell.
     */
    const wheelOnController = async (index, deltaY, modifier) => {
      const point = await page.evaluate((i) => {
        const host = document.querySelectorAll('vsc-controller')[i];
        const rect = host.shadowRoot.querySelector('#controller').getBoundingClientRect();
        return { x: rect.x + 12, y: rect.y + rect.height / 2 };
      }, index);
      await page.mouse.move(5, 5);
      await page.mouse.move(point.x, point.y, { steps: 3 });
      await sleep(450);
      if (modifier) {
        await page.keyboard.down(modifier);
      }
      await page.mouse.wheel({ deltaY });
      if (modifier) {
        await page.keyboard.up(modifier);
      }
      await sleep(300);
    };

    /** Add a shortcut row and record a wheel direction into its key field. */
    const recordWheelShortcut = async (action, deltaY, value, modifier) => {
      await optionsPage.click('#add');
      const rows = await optionsPage.$$('#shortcuts-container .customs');
      const row = rows[rows.length - 1];
      await (await row.$('.customDo')).select(action);
      const keyField = await row.$('.customKey');
      await keyField.click();
      if (modifier) {
        await optionsPage.keyboard.down(modifier);
      }
      await optionsPage.mouse.wheel({ deltaY });
      if (modifier) {
        await optionsPage.keyboard.up(modifier);
      }
      await sleep(150);
      const valueField = await row.$('.customValue');
      await valueField.click({ clickCount: 3 });
      await valueField.type(String(value));
      return keyField.evaluate((el) => el.value);
    };

    await runTest('Wheel over a controller does nothing by default', async () => {
      await visitFixture();
      await wheelOnController(0, -120);
      await wheelOnController(0, 120);

      const [first] = await mediaState();
      assert.equal(first.rate, 1, `Unbound wheel must not change speed, got ${first.rate}`);
    });

    await runTest('The options page records wheel directions and chords', async () => {
      await optionsPage.bringToFront();
      const labels = [
        await recordWheelShortcut('faster', -120, 0.25),
        await recordWheelShortcut('slower', 120, 0.25),
        await recordWheelShortcut('louder', -120, 0.2, 'Alt'),
      ];
      assert.equal(labels.join(' | '), 'Wheel Up | Wheel Down | Alt + Wheel Up');

      const dirty = await optionsPage.evaluate(() =>
        document.getElementById('save').classList.contains('has-changes')
      );
      assert.true(dirty, 'Recording a shortcut should mark the options as unsaved');

      await optionsPage.click('#save');
      await sleep(800);
      const stored = await optionsPage.evaluate(
        () => new Promise((resolve) => chrome.storage.sync.get('keyBindings', resolve))
      );
      const wheel = stored.keyBindings.filter((binding) => /^Wheel/.test(binding.code));
      assert.equal(wheel.length, 3, `Expected 3 stored wheel bindings, got ${wheel.length}`);
      assert.equal(wheel[2].modifiers?.alt, true, 'Alt chord should be stored with the binding');
    });

    await runTest('A bound wheel drives only the media under the pointer', async () => {
      await visitFixture();

      await wheelOnController(0, -120);
      const [first, second] = await mediaState();
      assert.approximately(first.rate, 1.25, 0.001, `Wheel up should add 0.25, got ${first.rate}`);
      assert.equal(second.rate, 1, 'The other video must keep its speed');

      await wheelOnController(0, 120);
      const [after] = await mediaState();
      assert.approximately(after.rate, 1, 0.001, `Wheel down should take 0.25, got ${after.rate}`);
    });

    await runTest('A chord runs its own action, and Ctrl+wheel is left alone', async () => {
      await wheelOnController(1, -120, 'Alt');
      const [, second] = await mediaState();
      assert.approximately(second.volume, 0.7, 0.001, 'Alt+wheel should raise volume');
      assert.equal(second.rate, 1, 'Alt+wheel must not run the plain wheel action');

      await wheelOnController(0, -120, 'Control');
      const [first] = await mediaState();
      assert.equal(first.rate, 1, 'Ctrl+wheel is browser zoom, never a shortcut');
    });

    console.log(`\n   📊 Wheel Shortcut E2E Results: ${passed} passed, ${failed} failed`);
  } catch (error) {
    console.log(`   💥 Wheel shortcut test setup failed: ${error.message}`);
    failed++;
  } finally {
    if (browser) {
      await browser.close();
    }
  }

  return { passed, failed };
}

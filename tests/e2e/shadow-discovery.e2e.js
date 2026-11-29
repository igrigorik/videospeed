/**
 * Media discovery E2E: media inside open shadow roots is found no matter
 * when its shadow root or its definition appears, and media survives the page
 * replacing its whole document element (docs/media-discovery.md).
 */

import { launchChromeWithExtension, assert, sleep } from './e2e-utils.js';

export default async function runShadowDiscoveryE2ETests() {
  console.log('🕵️  Running Shadow DOM Discovery E2E Tests...');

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
    const fixtureUrl = (name) =>
      `file://${process.cwd()}/tests/e2e/shadow-discovery.html?case=${name}`;

    // Report the shadow-DOM target once it exists and has loaded.
    const findTarget = () =>
      page.evaluate(() => {
        const walk = (root) => {
          for (const element of root.querySelectorAll('*')) {
            if (element.classList.contains('target')) {
              return element;
            }
            const nested = element.shadowRoot && walk(element.shadowRoot);
            if (nested) {
              return nested;
            }
          }
          return null;
        };
        const target = walk(document);
        return target
          ? { loaded: target.readyState >= 2, controlled: !!target.vsc }
          : { loaded: false, controlled: false };
      });

    const waitForController = async (timeout) => {
      const deadline = Date.now() + timeout;
      let state = await findTarget();
      while (!state.controlled && Date.now() < deadline) {
        await sleep(250);
        state = await findTarget();
      }
      return state;
    };

    const discovers = (name, description) =>
      runTest(description, async () => {
        await page.goto(fixtureUrl(name), { waitUntil: 'domcontentloaded' });
        const state = await waitForController(12000);
        assert.true(state.loaded, 'The shadow-DOM media should exist and have loaded');
        assert.true(state.controlled, 'The shadow-DOM media should get a controller');
      });

    await discovers(
      'beside-light-media',
      'finds shadow-DOM media on a page that also has ordinary media'
    );
    await discovers('late-definition', 'finds media of a custom element defined after startup');
    await discovers('late-render', 'finds media rendered later into a shadow root present at load');
    await discovers(
      'inserted-then-defined',
      'finds media of a custom element inserted undefined and defined later'
    );

    await discovers('document-replaced', 'finds media in an <html> the page swaps in whole');
    await discovers(
      'document-replaced-react-style',
      'finds shadow-DOM media after the root is removed and a new one appended'
    );

    await runTest('ordinary media beside shadow-DOM media keeps its controller', async () => {
      await page.goto(fixtureUrl('beside-light-media'), { waitUntil: 'domcontentloaded' });
      await waitForController(12000);
      const lightControlled = await page.evaluate(() => !!document.querySelector('.light')?.vsc);
      assert.true(lightControlled, 'The light-DOM audio should have a controller too');
    });

    await runTest('known limit: a shadow root attached later to a plain element', async () => {
      await page.goto(fixtureUrl('late-attach-on-plain-element'), {
        waitUntil: 'domcontentloaded',
      });
      const state = await waitForController(6000);
      assert.true(state.loaded, 'The shadow-DOM media should exist and have loaded');
      // Documents the limit. If this starts passing, the contract doc is stale.
      assert.false(state.controlled, 'Discovery has no signal for this case');
    });
  } catch (error) {
    console.log(`   💥 Test setup failed: ${error.message}`);
    failed++;
  } finally {
    if (browser) {
      await browser.close();
    }
  }

  console.log(`\n   📊 Shadow Discovery E2E Results: ${passed} passed, ${failed} failed`);
  return { passed, failed };
}

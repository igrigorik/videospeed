/**
 * Unit tests for MediaElementObserver.scanDeep, the sliced walk behind the
 * media discovery contract (docs/media-discovery.md).
 */

import { installChromeMock, cleanupChromeMock } from '../../helpers/chrome-mock.js';

function createObserver(settings = { audioBoolean: true }) {
  return new window.VSC.MediaElementObserver({ settings }, new window.VSC.BaseSiteHandler());
}

function collect() {
  const seen = { media: [], shadowRoots: [], customElements: [] };
  return {
    seen,
    report: {
      onMedia: (element) => seen.media.push(element),
      onShadowRoot: (root) => seen.shadowRoots.push(root),
      onCustomElement: (element) => seen.customElements.push(element.localName),
    },
  };
}

describe('MediaElementObserver.scanDeep', () => {
  let container;

  beforeEach(() => {
    installChromeMock();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    cleanupChromeMock();
    container.remove();
    vi.restoreAllMocks();
  });

  it('reports media, every shadow root, and custom elements that have none', async () => {
    const lightVideo = document.createElement('video');
    const host = document.createElement('div');
    const outerRoot = host.attachShadow({ mode: 'open' });
    const innerHost = document.createElement('section');
    const innerRoot = innerHost.attachShadow({ mode: 'open' });
    const shadowVideo = document.createElement('video');
    const shadowAudio = document.createElement('audio');
    innerRoot.append(shadowVideo, shadowAudio);
    outerRoot.append(innerHost, document.createElement('x-pending-inner'));
    container.append(lightVideo, host, document.createElement('x-pending'));

    const { seen, report } = collect();
    const finished = await createObserver().scanDeep(container, report);

    expect(finished).toBe(true);
    expect(new Set(seen.media)).toEqual(new Set([lightVideo, shadowVideo, shadowAudio]));
    expect(new Set(seen.shadowRoots)).toEqual(new Set([outerRoot, innerRoot]));
    expect(seen.customElements.sort()).toEqual(['x-pending', 'x-pending-inner']);
  });

  it('leaves audio alone when audio controllers are disabled', async () => {
    container.append(document.createElement('audio'), document.createElement('video'));

    const { seen, report } = collect();
    await createObserver({ audioBoolean: false }).scanDeep(container, report);

    expect(seen.media.map((element) => element.localName)).toEqual(['video']);
  });

  it('walks a same-origin frame only when no VSC instance runs inside it', async () => {
    const observer = createObserver();
    const owned = { contentWindow: { VSC_controller: {} }, contentDocument: document };
    const unmanaged = { contentWindow: {}, contentDocument: document };
    const crossOrigin = {
      get contentWindow() {
        throw new DOMException('Blocked a frame with origin', 'SecurityError');
      },
    };

    expect(observer.unmanagedFrameDocument(owned)).toBe(null);
    expect(observer.unmanagedFrameDocument(unmanaged)).toBe(document);
    expect(observer.unmanagedFrameDocument(crossOrigin)).toBe(null);
  });

  describe('slicing', () => {
    // Every clock read advances 1ms, so a slice is spent after a handful of
    // reads no matter how fast the machine is.
    function useSteppingClock() {
      let now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => (now += 1));
    }

    function fill(count) {
      for (let i = 0; i < count; i += 1) {
        container.appendChild(document.createElement('span'));
      }
      container.appendChild(document.createElement('video'));
    }

    it('gives the page a turn when a slice is used up, then finishes', async () => {
      useSteppingClock();
      fill(2000);
      const yieldToPage = vi.spyOn(window.VSC.DomUtils, 'yieldToPage').mockResolvedValue();

      const { seen, report } = collect();
      const finished = await createObserver().scanDeep(container, report);

      expect(finished).toBe(true);
      expect(yieldToPage.mock.calls.length).toBeGreaterThan(1);
      expect(seen.media).toHaveLength(1);
    });

    it('does not pause at all for a document that fits in one slice', async () => {
      fill(50);
      const yieldToPage = vi.spyOn(window.VSC.DomUtils, 'yieldToPage').mockResolvedValue();

      const { report } = collect();
      await createObserver().scanDeep(container, report);

      expect(yieldToPage).not.toHaveBeenCalled();
    });

    it('abandons the walk when it is no longer wanted after a pause', async () => {
      useSteppingClock();
      fill(2000);
      vi.spyOn(window.VSC.DomUtils, 'yieldToPage').mockResolvedValue();

      const { seen, report } = collect();
      const finished = await createObserver().scanDeep(container, report, () => false);

      expect(finished).toBe(false);
      // The trailing video was never reached.
      expect(seen.media).toHaveLength(0);
    });

    it('keeps going when the DOM changes between slices', async () => {
      useSteppingClock();
      fill(2000);
      let removed = false;
      vi.spyOn(window.VSC.DomUtils, 'yieldToPage').mockImplementation(async () => {
        if (!removed) {
          removed = true;
          // Drop most of what is still ahead of the walk, and add new media.
          [...container.querySelectorAll('span')].slice(500, 1900).forEach((el) => el.remove());
          container.appendChild(document.createElement('video'));
        }
      });

      const { seen, report } = collect();
      const finished = await createObserver().scanDeep(container, report);

      expect(finished).toBe(true);
      expect(seen.media).toHaveLength(2);
    });

    it('skips VSC own <vsc-controller> shadow root', async () => {
      const host = document.createElement('vsc-controller');
      const root = host.attachShadow({ mode: 'open' });
      root.appendChild(document.createElement('div'));
      container.appendChild(host);

      const { seen, report } = collect();
      await createObserver().scanDeep(container, report);

      expect(seen.shadowRoots).not.toContain(root);
      expect(seen.customElements).not.toContain('vsc-controller');
    });

    it('avoids creating live NodeIterators for roots that finish within one slice', async () => {
      for (let i = 0; i < 20; i += 1) {
        const host = document.createElement('div');
        const root = host.attachShadow({ mode: 'open' });
        root.append(document.createElement('span'), document.createElement('div'));
        container.appendChild(host);
      }

      const createIteratorSpy = vi.spyOn(document, 'createNodeIterator');
      const { seen, report } = collect();
      await createObserver().scanDeep(container, report);

      expect(seen.shadowRoots).toHaveLength(20);
      expect(createIteratorSpy).not.toHaveBeenCalled();
    });
  });
});

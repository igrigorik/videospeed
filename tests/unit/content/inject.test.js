/**
 * Unit tests for VideoSpeedExtension (inject.js)
 * Testing the fix for video elements without parentElement
 */

import {
  installChromeMock,
  cleanupChromeMock,
  resetMockStorage,
} from '../../helpers/chrome-mock.js';
import { createMockVideo, createMockDOM } from '../../helpers/test-utils.js';

// Load all required modules

let mockDOM;
let extension;

describe('Inject', () => {
  beforeEach(() => {
    installChromeMock();
    resetMockStorage();
    mockDOM = createMockDOM();

    // Initialize site handler manager for tests
    if (window.VSC && window.VSC.siteHandlerManager) {
      window.VSC.siteHandlerManager.initialize(document);
    }
  });

  afterEach(() => {
    cleanupChromeMock();
    if (mockDOM) {
      mockDOM.cleanup();
    }
    if (extension) {
      extension = null;
    }

    // Clean up any remaining video elements
    const videos = document.querySelectorAll('video');
    videos.forEach((video) => {
      if (video.vsc) {
        try {
          video.vsc.remove();
        } catch {
          // Ignore cleanup errors
        }
      }
      if (video.parentNode) {
        try {
          video.parentNode.removeChild(video);
        } catch {
          // Ignore cleanup errors
        }
      }
    });
  });

  /**
   * Create a video element without parentElement but with parentNode
   * This simulates shadow DOM scenarios where parentElement is undefined
   */
  function createVideoWithoutParentElement() {
    const video = createMockVideo({ readyState: 4 });
    const parentNode = document.createElement('div');

    // Simulate shadow DOM scenario where parentElement is undefined
    Object.defineProperty(video, 'parentElement', {
      value: null,
      writable: false,
      configurable: true,
    });

    Object.defineProperty(video, 'parentNode', {
      value: parentNode,
      writable: false,
      configurable: true,
    });

    // Mock isConnected property for validity check
    Object.defineProperty(video, 'isConnected', {
      value: true,
      writable: false,
      configurable: true,
    });

    return { video, parentNode };
  }

  it('onVideoFound should handle video elements without parentElement', async () => {
    extension = window.VSC_controller;
    expect(extension).toBeDefined();

    const { video, parentNode } = createVideoWithoutParentElement();

    extension.onVideoFound(video, parentNode);

    expect(video.vsc).toBeDefined();
    expect(video.vsc instanceof window.VSC.VideoController).toBe(true);
    expect(video.vsc.parent).toBe(parentNode);
  });

  it('onVideoFound should prefer parentElement when available', async () => {
    extension = window.VSC_controller;
    expect(extension).toBeDefined();

    const video = createMockVideo({ readyState: 4 });
    const parentElement = document.createElement('div');
    const parentNode = document.createElement('span');

    Object.defineProperty(video, 'parentElement', {
      value: parentElement,
      writable: false,
      configurable: true,
    });

    Object.defineProperty(video, 'parentNode', {
      value: parentNode,
      writable: false,
      configurable: true,
    });

    Object.defineProperty(video, 'isConnected', {
      value: true,
      writable: false,
      configurable: true,
    });

    extension.onVideoFound(video, parentNode);

    expect(video.vsc).toBeDefined();
    // VideoController constructor uses target.parentElement || parent
    expect(video.vsc.parent).toBe(parentElement);
  });

  it('onVideoFound defers controller when readyState < 2 and video has src', () => {
    extension = window.VSC_controller;
    expect(extension).toBeDefined();

    // readyState=1 with a src → should defer, not attach immediately
    const video = createMockVideo({ readyState: 1 });
    const parent = document.createElement('div');

    Object.defineProperty(video, 'isConnected', {
      value: true,
      writable: false,
      configurable: true,
    });

    extension.onVideoFound(video, parent);

    // Controller should NOT be attached yet — waiting for loadeddata
    expect(video.vsc).toBeUndefined();
  });

  it('removes a deferred listener when media disappears before loadeddata', () => {
    extension = window.VSC_controller;
    const video = createMockVideo({ readyState: 1 });
    const parent = document.createElement('div');

    Object.defineProperty(video, 'isConnected', {
      value: true,
      writable: true,
      configurable: true,
    });

    extension.onVideoFound(video, parent);
    expect(extension.deferredMediaListeners.has(video)).toBe(true);

    extension.onVideoRemoved(video);
    expect(extension.deferredMediaListeners.has(video)).toBe(false);

    video.readyState = 4;
    video.dispatchEvent(new Event('loadeddata'));
    expect(video.vsc).toBeUndefined();
  });

  it('onVideoFound attaches immediately when readyState >= 2', () => {
    extension = window.VSC_controller;
    expect(extension).toBeDefined();

    const video = createMockVideo({ readyState: 4 });
    const parent = document.createElement('div');

    Object.defineProperty(video, 'isConnected', {
      value: true,
      writable: false,
      configurable: true,
    });

    extension.onVideoFound(video, parent);

    // Controller should be attached immediately
    expect(video.vsc).toBeDefined();
    expect(video.vsc instanceof window.VSC.VideoController).toBe(true);
  });

  it('onVideoFound defers controller when video has no src (no-source placeholder)', () => {
    extension = window.VSC_controller;
    expect(extension).toBeDefined();

    // readyState=0, no src → MUST defer, because injecting into raw uninitialized DOM crashes Polymer
    const video = createMockVideo({ readyState: 0, currentSrc: '' });
    video.addEventListener = vi.fn();
    const parent = document.createElement('div');

    Object.defineProperty(video, 'isConnected', {
      value: true,
      writable: false,
      configurable: true,
    });

    extension.onVideoFound(video, parent);

    expect(video.vsc).toBeUndefined();
    // Verify event listener was added
    expect(video.addEventListener).toHaveBeenCalledWith(
      'loadeddata',
      expect.any(Function),
      expect.objectContaining({ once: true })
    );
  });

  it('onVideoFound should handle video with neither parentElement nor parentNode', async () => {
    extension = window.VSC_controller;
    expect(extension).toBeDefined();

    const video = createMockVideo({ readyState: 4 });
    const fallbackParent = document.createElement('div');

    Object.defineProperty(video, 'parentElement', {
      value: null,
      writable: false,
      configurable: true,
    });

    Object.defineProperty(video, 'parentNode', {
      value: null,
      writable: false,
      configurable: true,
    });

    Object.defineProperty(video, 'isConnected', {
      value: true,
      writable: false,
      configurable: true,
    });

    // Should not throw even with no parent references
    extension.onVideoFound(video, fallbackParent);

    expect(video.vsc).toBeDefined();
    expect(video.vsc.parent).toBe(fallbackParent);
  });

  describe('deep scan', () => {
    // Outcomes are awaited, never slept for: the scan is reached through a
    // chain of idle callbacks whose length depends on how long attaching a
    // controller takes, so a fixed delay passes or fails with machine load.
    // The pause is only for asserting that something did not happen.
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    let saved;

    beforeEach(() => {
      extension = window.VSC_controller;
      saved = {
        mediaObserver: extension.mediaObserver,
        mutationObserver: extension.mutationObserver,
        acceptingMedia: extension.acceptingMedia,
      };
      extension.acceptingMedia = true;
      extension.deepScanRunning = false;
      extension.deepScanRequested = false;
      extension.discoveredMedia = [];
    });

    afterEach(async () => {
      await settle();
      Object.assign(extension, saved);
      vi.restoreAllMocks();
    });

    it('always follows the light scan, even when it found media', async () => {
      const video = createMockVideo({ readyState: 4 });
      mockDOM.container.appendChild(video);
      const scanDeep = vi.fn().mockResolvedValue(true);
      extension.mediaObserver = {
        scanForMediaLight: () => [video],
        scanDeep,
        isValidMediaElement: () => true,
        shouldStartHidden: () => false,
      };
      extension.mutationObserver = { observeShadowRoot: vi.fn(), awaitDefinition: vi.fn() };

      extension.deferredMediaScan(document);

      await vi.waitFor(() => expect(scanDeep).toHaveBeenCalledTimes(1));
      expect(video.vsc).toBeDefined();
    });

    it('watches the roots it finds, awaits definitions, and attaches media at idle', async () => {
      const video = createMockVideo({ readyState: 4 });
      mockDOM.container.appendChild(video);
      const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
      const pending = document.createElement('x-not-defined');
      const observeShadowRoot = vi.fn();
      const awaitDefinition = vi.fn();
      extension.mediaObserver = {
        scanDeep: async (_document, report) => {
          report.onShadowRoot(shadowRoot);
          report.onCustomElement(pending);
          report.onMedia(video);
          // The scan only reads; insertion waits for an idle period.
          expect(video.vsc).toBeUndefined();
          return true;
        },
        isValidMediaElement: () => true,
        shouldStartHidden: () => false,
      };
      extension.mutationObserver = { observeShadowRoot, awaitDefinition };

      extension.requestDeepScan(document);

      await vi.waitFor(() => expect(video.vsc).toBeDefined());
      expect(observeShadowRoot).toHaveBeenCalledWith(shadowRoot);
      expect(awaitDefinition).toHaveBeenCalledWith(pending);
    });

    it('folds requests that arrive during a walk into one follow-up walk', async () => {
      let release;
      const scanDeep = vi.fn(
        () =>
          new Promise((resolve) => {
            release = () => resolve(true);
          })
      );
      extension.mediaObserver = { scanDeep };
      extension.mutationObserver = { observeShadowRoot: vi.fn(), awaitDefinition: vi.fn() };

      extension.requestDeepScan(document);
      await vi.waitFor(() => expect(scanDeep).toHaveBeenCalledTimes(1));

      // A burst of late definitions while the first walk is still running.
      extension.requestDeepScan(document);
      extension.requestDeepScan(document);
      extension.requestDeepScan(document);
      expect(scanDeep).toHaveBeenCalledTimes(1);

      release();
      await vi.waitFor(() => expect(scanDeep).toHaveBeenCalledTimes(2));

      release();
      await vi.waitFor(() => expect(extension.deepScanRunning).toBe(false));
      expect(scanDeep).toHaveBeenCalledTimes(2);
    });

    it('does nothing once the extension has been torn down', async () => {
      const scanDeep = vi.fn().mockResolvedValue(true);
      extension.mediaObserver = { scanDeep };
      extension.mutationObserver = { observeShadowRoot: vi.fn(), awaitDefinition: vi.fn() };
      extension.acceptingMedia = false;

      extension.requestDeepScan(document);
      await settle();

      expect(scanDeep).not.toHaveBeenCalled();
    });
  });

  it('teardown cancels DOM work queued before initialization completes', () => {
    extension = window.VSC_controller;
    const originalRequestIdleCallback = globalThis.requestIdleCallback;
    const previousAcceptingMedia = extension.acceptingMedia;
    const previousInitialized = extension.initialized;
    const injectCSS = vi.spyOn(extension, 'injectControllerCSS');
    let queuedCallback;

    try {
      globalThis.requestIdleCallback = (callback) => {
        queuedCallback = callback;
      };
      extension.acceptingMedia = true;
      extension.initialized = false;

      extension.deferDOMWork(document);
      extension.teardown();
      queuedCallback();

      expect(extension.acceptingMedia).toBe(false);
      expect(injectCSS).not.toHaveBeenCalled();
    } finally {
      globalThis.requestIdleCallback = originalRequestIdleCallback;
      extension.acceptingMedia = previousAcceptingMedia;
      extension.initialized = previousInitialized;
      injectCSS.mockRestore();
    }
  });

  it('ignores a command that arrives before startup has finished', () => {
    extension = window.VSC_controller;
    const previousActionHandler = extension.actionHandler;
    const errors = [];
    const onError = (event) => errors.push(event.error);
    window.addEventListener('error', onError);

    try {
      // The bridge is live from the handshake on, but the action handler is
      // only created in the idle callback that finishes startup.
      extension.actionHandler = null;

      for (const type of ['SET_SPEED', 'ADJUST_SPEED', 'RESET_SPEED', 'TOGGLE_DISPLAY']) {
        document.documentElement.dispatchEvent(
          new CustomEvent('VSC_MESSAGE', {
            detail: {
              type: window.VSC.Constants.MESSAGE_TYPES[type],
              payload: { speed: 2, delta: 0.1 },
            },
          })
        );
      }

      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
      extension.actionHandler = previousActionHandler;
    }
  });

  // --- CSS injection: adoptedStyleSheets composition ---

  /** Helper: reset extension CSS state so injectControllerCSS can re-run. */
  function resetCSSState(ext) {
    document.adoptedStyleSheets = (document.adoptedStyleSheets || []).filter(
      (s) => s !== ext._controllerSheet && s !== ext._customSheet
    );
    ext._controllerSheet = null;
    ext._customSheet = null;
  }

  it('injectControllerCSS adds default sheet to adoptedStyleSheets', () => {
    extension = window.VSC_controller;
    resetCSSState(extension);
    extension.config.settings.customCSS = '';

    extension.injectControllerCSS();

    expect(extension._controllerSheet).not.toBeNull();
    expect(document.adoptedStyleSheets).toContain(extension._controllerSheet);
  });

  it('injectControllerCSS adds both default and custom sheets when customCSS is set', () => {
    extension = window.VSC_controller;
    resetCSSState(extension);
    extension.config.settings.customCSS = 'vsc-controller { top: 42px; }';

    extension.injectControllerCSS();

    expect(extension._controllerSheet).not.toBeNull();
    expect(extension._customSheet).not.toBeNull();
    expect(document.adoptedStyleSheets).toContain(extension._controllerSheet);
    expect(document.adoptedStyleSheets).toContain(extension._customSheet);
  });

  it('injectControllerCSS skips custom sheet when customCSS is empty', () => {
    extension = window.VSC_controller;
    resetCSSState(extension);
    extension.config.settings.customCSS = '';

    extension.injectControllerCSS();

    expect(extension._controllerSheet).not.toBeNull();
    expect(extension._customSheet).toBeNull();
  });

  it('injectControllerCSS is idempotent (no-op on second call)', () => {
    extension = window.VSC_controller;
    resetCSSState(extension);
    extension.config.settings.customCSS = '';

    extension.injectControllerCSS();
    const countAfterFirst = document.adoptedStyleSheets.length;
    extension.injectControllerCSS();

    expect(document.adoptedStyleSheets.length).toBe(countAfterFirst);
  });

  it('setupCSSLiveUpdates adds custom sheet on storage change', () => {
    extension = window.VSC_controller;
    resetCSSState(extension);
    extension.config.settings.customCSS = '';

    extension.injectControllerCSS();
    // deferDOMWork is async — register listener explicitly for unit test
    extension.setupCSSLiveUpdates();
    expect(extension._customSheet).toBeNull();

    document.documentElement.dispatchEvent(
      new CustomEvent('VSC_STORAGE_CHANGED', {
        detail: { customCSS: { newValue: 'vsc-controller { color: red; }' } },
      })
    );

    expect(extension._customSheet).not.toBeNull();
    expect(document.adoptedStyleSheets).toContain(extension._customSheet);
    expect(document.adoptedStyleSheets).toContain(extension._controllerSheet);
  });

  it('setupCSSLiveUpdates removes custom sheet when customCSS cleared', () => {
    extension = window.VSC_controller;
    resetCSSState(extension);
    extension.config.settings.customCSS = 'vsc-controller { color: red; }';

    extension.injectControllerCSS();
    extension.setupCSSLiveUpdates();
    expect(extension._customSheet).not.toBeNull();

    document.documentElement.dispatchEvent(
      new CustomEvent('VSC_STORAGE_CHANGED', {
        detail: { customCSS: { newValue: '' } },
      })
    );

    expect(extension._customSheet).toBeNull();
    expect(document.adoptedStyleSheets).toContain(extension._controllerSheet);
  });

  describe('VSC_MESSAGE detail guard', () => {
    /**
     * Dispatch a VSC_MESSAGE and return any error the listener let escape.
     * A throw inside a listener does not propagate out of dispatchEvent, so
     * jsdom reports it on window instead.
     */
    const dispatchAndCaptureError = (init) => {
      const errors = [];
      const onError = (e) => errors.push(e.message || String(e));
      window.addEventListener('error', onError);
      try {
        document.documentElement.dispatchEvent(new CustomEvent('VSC_MESSAGE', init));
      } finally {
        window.removeEventListener('error', onError);
      }
      return errors;
    };

    it('ignores a VSC_MESSAGE dispatched with no detail', () => {
      expect(dispatchAndCaptureError(undefined)).toEqual([]);
    });

    it('ignores a VSC_MESSAGE dispatched with a null detail', () => {
      expect(dispatchAndCaptureError({ detail: null })).toEqual([]);
    });
  });
});

// Import necessary modules
import { installChromeMock, cleanupChromeMock } from '../../helpers/chrome-mock.js';

// Load all required modules

describe('MutationObserver', () => {
  beforeEach(() => {
    installChromeMock();
  });

  afterEach(() => {
    cleanupChromeMock();
  });

  it('VideoMutationObserver should process element nodes', () => {
    const mockConfig = { settings: {} };
    const mockOnVideoFound = [];
    const mockOnVideoRemoved = [];

    const onVideoFound = (video, parent) => {
      mockOnVideoFound.push({ video, parent });
    };

    const onVideoRemoved = (video) => {
      mockOnVideoRemoved.push(video);
    };

    const observer = new window.VSC.VideoMutationObserver(mockConfig, onVideoFound, onVideoRemoved);

    const videoElement = document.createElement('video');
    const divElement = document.createElement('div');

    const mutation = {
      type: 'childList',
      addedNodes: [videoElement, divElement],
      removedNodes: [],
      target: document.body,
    };

    observer.processChildListMutation(mutation);

    // Video element should trigger callback
    expect(mockOnVideoFound.length).toBe(1);
    expect(mockOnVideoFound[0].video).toBe(videoElement);
    expect(mockOnVideoFound[0].parent).toBe(document.body);
  });

  it('VideoMutationObserver should skip non-element nodes', () => {
    const mockConfig = { settings: {} };
    const mockOnVideoFound = [];
    const mockOnVideoRemoved = [];

    const onVideoFound = (video, parent) => {
      mockOnVideoFound.push({ video, parent });
    };

    const onVideoRemoved = (video) => {
      mockOnVideoRemoved.push(video);
    };

    const observer = new window.VSC.VideoMutationObserver(mockConfig, onVideoFound, onVideoRemoved);

    const textNode = document.createTextNode('text');
    const commentNode = document.createComment('comment');
    const videoElement = document.createElement('video');

    const mutation = {
      type: 'childList',
      addedNodes: [textNode, commentNode, videoElement],
      removedNodes: [],
      target: document.body,
    };

    observer.processChildListMutation(mutation);

    // Only video element should be processed
    expect(mockOnVideoFound.length).toBe(1);
    expect(mockOnVideoFound[0].video).toBe(videoElement);
    expect(mockOnVideoFound[0].parent).toBe(document.body);
  });

  it('VideoMutationObserver should report removed video elements before a controller exists', () => {
    const mockConfig = { settings: {} };
    const mockOnVideoFound = [];
    const mockOnVideoRemoved = [];

    const onVideoFound = (video, parent) => {
      mockOnVideoFound.push({ video, parent });
    };

    const onVideoRemoved = (video) => {
      mockOnVideoRemoved.push(video);
    };

    const observer = new window.VSC.VideoMutationObserver(mockConfig, onVideoFound, onVideoRemoved);

    const videoElement = document.createElement('video');

    const mutation = {
      type: 'childList',
      addedNodes: [],
      removedNodes: [videoElement],
      target: document.body,
    };

    observer.processChildListMutation(mutation);

    expect(mockOnVideoRemoved.length).toBe(1);
    expect(mockOnVideoRemoved[0]).toBe(videoElement);
  });

  it('VideoMutationObserver should handle null and undefined nodes gracefully', () => {
    const mockConfig = { settings: {} };
    const mockOnVideoFound = [];
    const mockOnVideoRemoved = [];

    const onVideoFound = (video, parent) => {
      mockOnVideoFound.push({ video, parent });
    };

    const onVideoRemoved = (video) => {
      mockOnVideoRemoved.push(video);
    };

    const observer = new window.VSC.VideoMutationObserver(mockConfig, onVideoFound, onVideoRemoved);

    const mutation = {
      type: 'childList',
      addedNodes: [null, undefined, document.createElement('video')],
      removedNodes: [null, undefined],
      target: document.body,
    };

    // Should not throw
    observer.processChildListMutation(mutation);

    // Only the video element should be processed
    expect(mockOnVideoFound.length).toBe(1);
    expect(mockOnVideoRemoved.length).toBe(0);
  });

  it('VideoMutationObserver should detect video elements in shadow DOM', () => {
    const mockConfig = { settings: {} };
    const mockOnVideoFound = [];
    const mockOnVideoRemoved = [];

    const onVideoFound = (video, parent) => {
      mockOnVideoFound.push({ video, parent });
    };

    const onVideoRemoved = (video) => {
      mockOnVideoRemoved.push(video);
    };

    const observer = new window.VSC.VideoMutationObserver(mockConfig, onVideoFound, onVideoRemoved);

    const host = document.createElement('div');
    const shadowRoot = host.attachShadow({ mode: 'open' });
    const videoElement = document.createElement('video');
    shadowRoot.appendChild(videoElement);

    observer.checkForVideoAndShadowRoot(host, document.body, true);

    expect(mockOnVideoFound.length).toBe(1);
    expect(mockOnVideoFound[0].video).toBe(videoElement);
    expect(mockOnVideoFound[0].parent).toBe(videoElement.parentNode);
  });

  it('VideoMutationObserver should handle HTMLCollection children properly', () => {
    const mockConfig = { settings: {} };
    const mockOnVideoFound = [];
    const mockOnVideoRemoved = [];

    const onVideoFound = (video, parent) => {
      mockOnVideoFound.push({ video, parent });
    };

    const onVideoRemoved = (video) => {
      mockOnVideoRemoved.push(video);
    };

    const observer = new window.VSC.VideoMutationObserver(mockConfig, onVideoFound, onVideoRemoved);

    // Create a container with multiple child elements including a video
    const container = document.createElement('div');
    const videoElement = document.createElement('video');
    const spanElement = document.createElement('span');
    const pElement = document.createElement('p');

    container.appendChild(spanElement);
    container.appendChild(videoElement);
    container.appendChild(pElement);

    // Simulate the processNodeChildren call directly
    observer.processNodeChildren(container, document.body, true);

    // Should find the video element in the children
    expect(mockOnVideoFound.length).toBe(1);
    expect(mockOnVideoFound[0].video).toBe(videoElement);
  });

  it('VideoMutationObserver should detect nested video elements', () => {
    const mockConfig = { settings: {} };
    const mockOnVideoFound = [];
    const mockOnVideoRemoved = [];

    const onVideoFound = (video, parent) => {
      mockOnVideoFound.push({ video, parent });
    };

    const onVideoRemoved = (video) => {
      mockOnVideoRemoved.push(video);
    };

    const observer = new window.VSC.VideoMutationObserver(mockConfig, onVideoFound, onVideoRemoved);

    const container = document.createElement('div');
    const innerDiv = document.createElement('div');
    const videoElement = document.createElement('video');
    innerDiv.appendChild(videoElement);
    container.appendChild(innerDiv);

    observer.checkForVideoAndShadowRoot(container, document.body, true);

    expect(mockOnVideoFound.length).toBe(1);
    expect(mockOnVideoFound[0].video).toBe(videoElement);
    expect(mockOnVideoFound[0].parent).toBe(videoElement.parentNode);
  });
  it('disconnects observers attached to shadow roots during stop()', () => {
    const mockConfig = { settings: {} };
    const observer = new window.VSC.VideoMutationObserver(
      mockConfig,
      () => {},
      () => {}
    );

    const host = document.createElement('div');
    const shadowRoot = host.attachShadow({ mode: 'open' });
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect');

    try {
      observer.observeShadowRoot(shadowRoot);
      observer.stop();

      expect(disconnectSpy).toHaveBeenCalledTimes(1);
      expect(observer.shadowObserver).toBe(null);
    } finally {
      disconnectSpy.mockRestore();
    }
  });

  describe('after stop()', () => {
    // An observer hands each batch to requestIdleCallback. Holding those
    // callbacks reproduces the window in which stop() can land between a
    // batch being delivered and being processed (#1664).
    //
    // Hold only the observer's own callbacks. The setup file auto-starts
    // inject.js, and on a slow runner its startup idle work (doWork) can be
    // queued while a test holds the stub; counting it made the queue-length
    // precondition fail on the Windows CI job. Such foreign work is dropped,
    // not passed through: run late, doWork starts an async deep scan that can
    // outlive the file's jsdom and fail the run with "window is not defined".
    // Nothing in this file depends on the auto-started extension.
    function holdIdleCallbacks() {
      const queued = [];
      vi.stubGlobal('requestIdleCallback', (callback) => {
        if (new Error().stack.includes('mutation-observer.js')) {
          queued.push(callback);
        }
      });
      return {
        queued,
        drain: () => queued.splice(0).forEach((callback) => callback()),
      };
    }

    const delivered = () => new Promise((resolve) => setTimeout(resolve, 0));

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('drops a document batch that was delivered before it and processed after', async () => {
      const onVideoFound = vi.fn();
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        onVideoFound,
        () => {}
      );
      const idle = holdIdleCallbacks();
      const host = document.createElement('div');
      host.attachShadow({ mode: 'open' }).appendChild(document.createElement('video'));
      const observe = vi.spyOn(MutationObserver.prototype, 'observe');

      try {
        observer.start(document);
        document.body.appendChild(host);
        await delivered();
        expect(idle.queued).toHaveLength(1);

        observer.stop();
        const registrationsAtStop = observe.mock.calls.length;
        idle.drain();

        expect(observer.shadowObserver).toBe(null);
        expect(observer.watchedShadowRoots.has(host.shadowRoot)).toBe(false);
        expect(observe.mock.calls.length).toBe(registrationsAtStop);
        expect(onVideoFound).not.toHaveBeenCalled();
      } finally {
        observe.mockRestore();
        host.remove();
      }
    });

    it('drops a shadow-root batch the same way', async () => {
      const onVideoFound = vi.fn();
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        onVideoFound,
        () => {}
      );
      const idle = holdIdleCallbacks();
      const host = document.createElement('div');
      const shadowRoot = host.attachShadow({ mode: 'open' });
      document.body.appendChild(host);

      try {
        observer.observeShadowRoot(shadowRoot);
        shadowRoot.appendChild(document.createElement('video'));
        await delivered();
        expect(idle.queued).toHaveLength(1);

        observer.stop();
        idle.drain();

        expect(onVideoFound).not.toHaveBeenCalled();
        expect(observer.shadowObserver).toBe(null);
      } finally {
        host.remove();
      }
    });

    it('refuses to watch a shadow root or await a definition when asked directly', () => {
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        () => {},
        () => {}
      );
      const whenDefined = vi.spyOn(customElements, 'whenDefined');

      try {
        observer.stop();
        observer.observeShadowRoot(document.createElement('div').attachShadow({ mode: 'open' }));
        observer.awaitDefinition(document.createElement('vsctest-after-stop'));

        expect(observer.shadowObserver).toBe(null);
        expect(observer.awaitedDefinitions.size).toBe(0);
        expect(whenDefined).not.toHaveBeenCalled();
      } finally {
        whenDefined.mockRestore();
      }
    });

    it('cancels the pending idle callback and clears buffered mutations on stop()', async () => {
      let nextId = 1;
      const cancelIdleCallback = vi.fn();
      vi.stubGlobal('requestIdleCallback', () => {
        if (new Error().stack.includes('mutation-observer.js')) {
          return nextId++;
        }
        return undefined;
      });
      vi.stubGlobal('cancelIdleCallback', cancelIdleCallback);

      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        () => {},
        () => {}
      );
      const node = document.createElement('div');

      try {
        observer.start(document);
        document.body.appendChild(node);
        await delivered();
        expect(observer.documentLane.pending.length).toBeGreaterThan(0);

        observer.stop();

        expect(cancelIdleCallback).toHaveBeenCalledTimes(1);
        expect(cancelIdleCallback).toHaveBeenCalledWith(1);
        expect(observer.documentLane.pending).toEqual([]);
        expect(observer.documentLane.idleCallbackId).toBe(null);
      } finally {
        node.remove();
      }
    });
  });

  describe('idle callback coalescing and bounded queue', () => {
    function holdIdleCallbacks() {
      const queued = [];
      let nextId = 1;
      vi.stubGlobal('requestIdleCallback', (callback) => {
        if (new Error().stack.includes('mutation-observer.js')) {
          queued.push(callback);
          return nextId++;
        }
        return undefined;
      });
      return {
        queued,
        drain: () => queued.splice(0).forEach((callback) => callback()),
      };
    }

    const delivered = () => new Promise((resolve) => setTimeout(resolve, 0));

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('coalesces multiple mutation deliveries behind a single pending requestIdleCallback', async () => {
      const onVideoFound = vi.fn();
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        onVideoFound,
        () => {}
      );
      const idle = holdIdleCallbacks();
      const div = document.createElement('div');
      const videoA = document.createElement('video');
      const videoB = document.createElement('video');

      try {
        observer.start(document);

        document.body.appendChild(div);
        await delivered();
        div.className = 'tick-1';
        await delivered();
        div.className = 'tick-2';
        await delivered();
        document.body.appendChild(videoA);
        await delivered();
        document.body.appendChild(videoB);
        await delivered();

        // Five separate MutationObserver deliveries schedule only one idle callback.
        expect(idle.queued).toHaveLength(1);

        idle.drain();

        expect(onVideoFound).toHaveBeenCalledTimes(2);
        expect(onVideoFound.mock.calls.map(([v]) => v)).toEqual([videoA, videoB]);
        expect(observer.documentLane.pending).toEqual([]);
      } finally {
        observer.stop();
        div.remove();
        videoA.remove();
        videoB.remove();
      }
    });

    it('keeps document and shadow batches in separate lanes, each with its own timing', async () => {
      const onVideoFound = vi.fn();
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        onVideoFound,
        () => {}
      );
      const requests = [];
      vi.stubGlobal('requestIdleCallback', (callback, options) => {
        if (new Error().stack.includes('mutation-observer.js')) {
          requests.push({ callback, options });
          return requests.length;
        }
        return undefined;
      });
      const host = document.createElement('div');
      const shadowRoot = host.attachShadow({ mode: 'open' });
      document.body.appendChild(host);
      const shadowVideo = document.createElement('video');
      const documentVideo = document.createElement('video');

      try {
        observer.observeShadowRoot(shadowRoot);
        observer.start(document);

        // Shadow batch first: a shared callback would hand its forced
        // timeout to the document batch that follows.
        shadowRoot.appendChild(shadowVideo);
        await delivered();
        document.body.appendChild(documentVideo);
        await delivered();
        shadowRoot.appendChild(document.createElement('span'));
        document.body.appendChild(document.createElement('span')).remove();
        await delivered();

        // One pending callback per lane, however many deliveries.
        expect(requests.map(({ options }) => options)).toEqual([{ timeout: 500 }, undefined]);

        // The document lane's callback processes only document records.
        requests[1].callback();
        expect(onVideoFound.mock.calls.map(([v]) => v)).toEqual([documentVideo]);
        requests[0].callback();
        expect(onVideoFound.mock.calls.map(([v]) => v)).toEqual([documentVideo, shadowVideo]);
      } finally {
        observer.stop();
        host.remove();
        documentVideo.remove();
      }
    });

    it('drops buffered records on overflow and recovers via rescan and tracked-media reconciliation', async () => {
      const onVideoFound = vi.fn();
      const onVideoRemoved = vi.fn();
      const onRescanNeeded = vi.fn();
      const mediaObserver = { isValidMediaElement: vi.fn(() => true) };
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        onVideoFound,
        onVideoRemoved,
        mediaObserver,
        onRescanNeeded
      );
      const idle = holdIdleCallbacks();

      // Track two existing controlled videos: one stays connected, one disconnects.
      const connectedVideo = document.createElement('video');
      connectedVideo.vsc = { updateVisibility: vi.fn(), remove: vi.fn() };
      document.body.appendChild(connectedVideo);

      const detachedVideo = document.createElement('video');
      detachedVideo.vsc = { updateVisibility: vi.fn(), remove: vi.fn() };

      const stateManager = window.VSC.stateManager;
      stateManager.registerController({
        controllerId: 'overflow-connected',
        video: connectedVideo,
      });
      stateManager.registerController({
        controllerId: 'overflow-detached',
        video: detachedVideo,
      });

      const target = document.createElement('div');
      document.body.appendChild(target);

      try {
        // Simulate sustained mutations exceeding MAX_PENDING_MUTATIONS (1000) while idle is held.
        const fakeBatch = Array.from({ length: 600 }, () => ({
          type: 'attributes',
          attributeName: 'class',
          target,
        }));
        observer.enqueueMutations(fakeBatch);
        expect(idle.queued).toHaveLength(1);
        expect(observer.documentLane.pending).toHaveLength(600);
        expect(observer.documentLane.overflowed).toBe(false);

        observer.enqueueMutations(fakeBatch);
        // Buffer is dropped immediately so detached nodes are not retained in memory.
        expect(idle.queued).toHaveLength(1);
        expect(observer.documentLane.pending).toEqual([]);
        expect(observer.documentLane.overflowed).toBe(true);

        // Further deliveries stay O(1) while overflowed.
        observer.enqueueMutations(fakeBatch);
        expect(idle.queued).toHaveLength(1);
        expect(observer.documentLane.pending).toEqual([]);

        // When idle finally arrives, recovery reconciles tracked controllers and rescans.
        idle.drain();

        expect(observer.documentLane.overflowed).toBe(false);
        expect(onRescanNeeded).toHaveBeenCalledTimes(1);
        expect(onVideoRemoved).toHaveBeenCalledTimes(1);
        expect(onVideoRemoved).toHaveBeenCalledWith(detachedVideo);
        expect(connectedVideo.vsc.updateVisibility).toHaveBeenCalledTimes(1);

        // Normal coalesced processing resumes after recovery.
        const lateVideo = document.createElement('video');
        observer.enqueueMutations([
          { type: 'childList', addedNodes: [lateVideo], removedNodes: [], target: document.body },
        ]);
        expect(idle.queued).toHaveLength(1);
        idle.drain();
        expect(onVideoFound).toHaveBeenCalledTimes(1);
        expect(onVideoFound).toHaveBeenCalledWith(lateVideo, document.body);
      } finally {
        observer.stop();
        stateManager.unregisterController('overflow-connected');
        stateManager.unregisterController('overflow-detached');
        connectedVideo.remove();
        target.remove();
      }
    });
  });

  it('watches every shadow root through one shared observer, once each', () => {
    const observer = new window.VSC.VideoMutationObserver(
      { settings: {} },
      () => {},
      () => {}
    );
    const rootA = document.createElement('div').attachShadow({ mode: 'open' });
    const rootB = document.createElement('div').attachShadow({ mode: 'open' });
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');

    try {
      observer.observeShadowRoot(rootA);
      observer.observeShadowRoot(rootB);
      observer.observeShadowRoot(rootA);

      expect(observeSpy).toHaveBeenCalledTimes(2);
      expect(observeSpy.mock.contexts[0]).toBe(observeSpy.mock.contexts[1]);
    } finally {
      observeSpy.mockRestore();
      observer.stop();
    }
  });

  it('asks for a deep scan when the page replaces its <html>, without walking it inline', () => {
    const onVideoFound = vi.fn();
    const onRescanNeeded = vi.fn();
    const observer = new window.VSC.VideoMutationObserver(
      { settings: {} },
      onVideoFound,
      () => {},
      null,
      onRescanNeeded
    );

    // A replacement root that arrives fully built, the way React 18 inserts
    // one after a failed whole-document hydration.
    const replacementRoot = document.createElement('html');
    const replacementBody = document.createElement('body');
    replacementBody.appendChild(document.createElement('video'));
    replacementRoot.appendChild(replacementBody);
    const documentElement = vi
      .spyOn(document, 'documentElement', 'get')
      .mockReturnValue(replacementRoot);

    try {
      observer.processChildListMutation({
        type: 'childList',
        addedNodes: [replacementRoot],
        removedNodes: [],
        target: document,
      });

      expect(onRescanNeeded).toHaveBeenCalledTimes(1);
      // The sliced deep scan owns the walk; nothing is attached from here.
      expect(onVideoFound).not.toHaveBeenCalled();
    } finally {
      documentElement.mockRestore();
    }
  });

  describe('custom elements without a definition', () => {
    let tagCounter = 0;
    const uniqueTag = () => `vsctest-late-${Date.now()}-${(tagCounter += 1)}`;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    function createObserver(onDefinition) {
      return new window.VSC.VideoMutationObserver(
        { settings: {} },
        () => {},
        () => {},
        null,
        onDefinition
      );
    }

    it('reports once when a name seen on several elements upgrades with a shadow root', async () => {
      const onDefinition = vi.fn();
      const observer = createObserver(onDefinition);
      const tag = uniqueTag();
      document.body.append(document.createElement(tag), document.createElement(tag));

      try {
        // The mutation walk is one of the two places undefined elements are met.
        observer.processChildListMutation({
          type: 'childList',
          addedNodes: [...document.querySelectorAll(tag)],
          removedNodes: [],
          target: document.body,
        });
        await settle();
        expect(onDefinition).not.toHaveBeenCalled();

        customElements.define(
          tag,
          class extends HTMLElement {
            constructor() {
              super();
              this.attachShadow({ mode: 'open' });
            }
          }
        );
        await settle();

        expect(onDefinition).toHaveBeenCalledTimes(1);
      } finally {
        document.querySelectorAll(tag).forEach((element) => element.remove());
      }
    });

    it('skips rescan when a light-DOM custom element defines without attaching a shadow root', async () => {
      const onDefinition = vi.fn();
      const observer = createObserver(onDefinition);
      const tag = uniqueTag();
      const el = document.createElement(tag);
      document.body.appendChild(el);

      try {
        observer.awaitDefinition(el);
        customElements.define(tag, class extends HTMLElement {});
        await settle();

        expect(onDefinition).not.toHaveBeenCalled();
      } finally {
        el.remove();
      }
    });

    it('still rescans when a custom element was seen inside a shadow root', async () => {
      const onDefinition = vi.fn();
      const observer = createObserver(onDefinition);
      const tag = uniqueTag();
      const lightEl = document.createElement(tag);
      const host = document.createElement('div');
      const shadowEl = document.createElement(tag);
      host.attachShadow({ mode: 'open' }).appendChild(shadowEl);
      document.body.append(lightEl, host);

      try {
        observer.awaitDefinition(lightEl);
        observer.awaitDefinition(shadowEl);
        customElements.define(tag, class extends HTMLElement {});
        await settle();

        expect(onDefinition).toHaveBeenCalledTimes(1);
      } finally {
        lightEl.remove();
        host.remove();
      }
    });

    it('ignores defined elements, ordinary tags and its own controller host', () => {
      const observer = createObserver(() => {});
      const whenDefined = vi.spyOn(customElements, 'whenDefined');
      const defined = uniqueTag();
      customElements.define(defined, class extends HTMLElement {});

      try {
        observer.awaitDefinition(document.createElement(defined));
        observer.awaitDefinition(document.createElement('div'));
        observer.awaitDefinition(document.createElement('vsc-controller'));

        expect(whenDefined).not.toHaveBeenCalled();
        expect(observer.awaitedDefinitions.size).toBe(0);
      } finally {
        whenDefined.mockRestore();
      }
    });

    it('holds names, not elements, and stays quiet after stop()', async () => {
      const onDefinition = vi.fn();
      const observer = createObserver(onDefinition);
      const tag = uniqueTag();

      observer.awaitDefinition(document.createElement(tag));
      expect([...observer.awaitedDefinitions]).toEqual([tag]);

      observer.stop();
      customElements.define(tag, class extends HTMLElement {});
      await settle();

      expect(onDefinition).not.toHaveBeenCalled();
    });

    it('tolerates hyphenated names that can never be custom elements', async () => {
      const onDefinition = vi.fn();
      const observer = createObserver(onDefinition);

      observer.awaitDefinition(document.createElement('font-face'));
      await settle();

      expect(onDefinition).not.toHaveBeenCalled();
    });
  });

  describe('aria-hidden="false" reveal, dedup, and own UI exclusion', () => {
    const ariaMutation = (target) => ({
      type: 'attributes',
      attributeName: 'aria-hidden',
      target,
    });

    const setup = (mediaObserver = null) => {
      const found = [];
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        (video) => found.push(video),
        () => {},
        mediaObserver
      );
      return { observer, found };
    };

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('leaves media outside the revealed element alone without calling getShadow(document.body)', () => {
      const { observer, found } = setup();
      const player = document.createElement('div');
      const video = document.createElement('video');
      const remove = vi.fn();
      const updateVisibility = vi.fn();
      video.vsc = { remove, updateVisibility };
      player.appendChild(video);

      const host = document.createElement('div');
      const tip = document.createElement('div');
      tip.setAttribute('aria-hidden', 'false');
      host.attachShadow({ mode: 'open' }).appendChild(tip);
      document.body.append(player, host);

      const getShadow = vi.spyOn(window.VSC.DomUtils, 'getShadow');
      try {
        observer.processMutations([ariaMutation(tip)]);
        expect(getShadow).not.toHaveBeenCalled();
      } finally {
        getShadow.mockRestore();
      }
      expect(remove).not.toHaveBeenCalled();
      expect(updateVisibility).not.toHaveBeenCalled();
      expect(found).toEqual([]);
    });

    it('refreshes a healthy connected controller on reveal and rebuilds a detached one', () => {
      const mediaObserver = { isValidMediaElement: vi.fn(() => true) };
      const { observer, found } = setup(mediaObserver);
      const container = document.createElement('div');
      const healthyVideo = document.createElement('video');
      const healthyHost = document.createElement('vsc-controller');
      const healthyRemove = vi.fn();
      const updateVisibility = vi.fn();
      healthyVideo.vsc = { div: healthyHost, remove: healthyRemove, updateVisibility };

      const brokenVideo = document.createElement('video');
      const detachedHost = document.createElement('vsc-controller');
      const brokenRemove = vi.fn();
      brokenVideo.vsc = { div: detachedHost, remove: brokenRemove };

      container.append(healthyHost, healthyVideo, brokenVideo);
      container.setAttribute('aria-hidden', 'false');
      document.body.appendChild(container);

      observer.processMutations([ariaMutation(container)]);

      expect(healthyRemove).not.toHaveBeenCalled();
      expect(updateVisibility).toHaveBeenCalledTimes(1);
      expect(brokenRemove).toHaveBeenCalledTimes(1);
      expect(found).toEqual([brokenVideo]);
    });

    it('does not trigger reveal handling for style or class mutations on an aria-hidden="false" element', () => {
      const { observer, found } = setup();
      const container = document.createElement('div');
      const video = document.createElement('video');
      container.setAttribute('aria-hidden', 'false');
      container.appendChild(video);
      document.body.appendChild(container);

      const revealSpy = vi.spyOn(observer, 'processRevealTarget');
      try {
        observer.processMutations([
          { type: 'attributes', attributeName: 'style', target: container },
          { type: 'attributes', attributeName: 'class', target: container },
        ]);
        expect(revealSpy).not.toHaveBeenCalled();
      } finally {
        revealSpy.mockRestore();
      }
      expect(found).toEqual([]);
    });

    it("finds the video in the Apple TV+ player's own shadow root once", () => {
      const { observer, found } = setup();
      const player = document.createElement('apple-tv-plus-player');
      const video = document.createElement('video');
      player.attachShadow({ mode: 'open' }).appendChild(video);
      document.body.appendChild(player);

      observer.processMutations([
        { type: 'attributes', attributeName: 'data-focus-method', target: player },
      ]);
      expect(found).toEqual([video]);

      const remove = vi.fn();
      video.vsc = { div: document.createElement('vsc-controller'), remove };
      observer.processMutations([
        { type: 'attributes', attributeName: 'data-focus-method', target: player },
      ]);
      expect(remove).not.toHaveBeenCalled();
      expect(found).toEqual([video]);
    });

    it('deduplicates visibility targets and skips leaf elements within a flush', () => {
      const mediaObserver = { isValidMediaElement: vi.fn(() => true) };
      const { observer } = setup(mediaObserver);
      const container = document.createElement('div');
      const video = document.createElement('video');
      const leaf = document.createElement('span');
      const updateVisibility = vi.fn();
      video.vsc = { updateVisibility };
      container.append(video, leaf);
      document.body.appendChild(container);

      const containerQuery = vi.spyOn(container, 'querySelectorAll');
      const leafQuery = vi.spyOn(leaf, 'querySelectorAll');
      try {
        observer.processMutations([
          { type: 'attributes', attributeName: 'style', target: container },
          { type: 'attributes', attributeName: 'class', target: container },
          { type: 'attributes', attributeName: 'style', target: video },
          { type: 'attributes', attributeName: 'style', target: leaf },
        ]);
        expect(containerQuery).toHaveBeenCalledTimes(1);
        expect(leafQuery).not.toHaveBeenCalled();
        expect(updateVisibility).toHaveBeenCalledTimes(1);
      } finally {
        containerQuery.mockRestore();
        leafQuery.mockRestore();
      }
    });

    it('never observes or descends into VSC own <vsc-controller> shadow root', () => {
      const { observer } = setup();
      const observeShadow = vi.spyOn(observer, 'observeShadowRoot');
      const host = document.createElement('vsc-controller');
      host.attachShadow({ mode: 'open' }).appendChild(document.createElement('div'));

      try {
        observer.checkForVideoAndShadowRoot(host, document.body, true);
        expect(observeShadow).not.toHaveBeenCalled();
      } finally {
        observeShadow.mockRestore();
        observer.stop();
      }
    });
  });
});

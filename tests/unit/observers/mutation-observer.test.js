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

  describe('batches delivered before stop()', () => {
    // MutationObserver callbacks hand their batch to requestIdleCallback.
    // Hold those callbacks so the test decides when idle time arrives.
    let idleQueue;
    let originalRequestIdleCallback;
    const drainIdle = () => idleQueue.splice(0).forEach((callback) => callback());
    // MutationObserver delivers on a microtask.
    const deliverMutations = () => Promise.resolve();

    beforeEach(() => {
      idleQueue = [];
      originalRequestIdleCallback = globalThis.requestIdleCallback;
      globalThis.requestIdleCallback = (callback) => idleQueue.push(callback);
    });

    afterEach(() => {
      globalThis.requestIdleCallback = originalRequestIdleCallback;
      document.body.innerHTML = '';
    });

    it('are dropped instead of re-creating the shadow observer (#1664)', async () => {
      const onVideoFound = vi.fn();
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        onVideoFound,
        () => {}
      );
      observer.start(document);

      const host = document.createElement('div');
      host.attachShadow({ mode: 'open' }).appendChild(document.createElement('video'));
      document.body.appendChild(host);
      await deliverMutations();
      expect(idleQueue.length).toBeGreaterThan(0);

      observer.stop();
      drainIdle();

      expect(observer.shadowObserver).toBe(null);
      expect(onVideoFound).not.toHaveBeenCalled();
    });

    it('stay dropped when the same instance is started again', async () => {
      const onVideoFound = vi.fn();
      const observer = new window.VSC.VideoMutationObserver(
        { settings: {} },
        onVideoFound,
        () => {}
      );
      observer.start(document);

      document.body.appendChild(document.createElement('video'));
      await deliverMutations();

      observer.stop();
      observer.start(document);

      const freshVideo = document.createElement('video');
      document.body.appendChild(freshVideo);
      await deliverMutations();
      drainIdle();

      expect(onVideoFound.mock.calls.map(([video]) => video)).toEqual([freshVideo]);
      observer.stop();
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

    it('reports once when a name seen on several elements is defined', async () => {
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

        customElements.define(tag, class extends HTMLElement {});
        await settle();

        expect(onDefinition).toHaveBeenCalledTimes(1);
      } finally {
        document.querySelectorAll(tag).forEach((element) => element.remove());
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
});

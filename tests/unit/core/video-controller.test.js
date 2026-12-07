/**
 * Unit tests for VideoController class
 * Using global variables to match browser extension architecture
 */

import { vi } from 'vitest';
import {
  installChromeMock,
  cleanupChromeMock,
  resetMockStorage,
} from '../../helpers/chrome-mock.js';
import { createMockVideo, createMockDOM } from '../../helpers/test-utils.js';

// Load all required modules

let mockDOM;

describe('VideoController', () => {
  beforeEach(() => {
    installChromeMock();
    resetMockStorage();
    mockDOM = createMockDOM();

    // Clear state manager for tests
    if (window.VSC && window.VSC.stateManager) {
      window.VSC.stateManager.controllers.clear();
    }

    // Initialize site handler manager for tests
    if (window.VSC && window.VSC.siteHandlerManager) {
      window.VSC.siteHandlerManager.initialize(document);
    }
  });

  afterEach(() => {
    cleanupChromeMock();

    // Clear state manager after each test to prevent state leakage
    if (window.VSC && window.VSC.stateManager) {
      window.VSC.stateManager.controllers.clear();
    }

    // Remove any lingering video elements
    document.querySelectorAll('video, audio').forEach((el) => el.remove());

    if (mockDOM) {
      mockDOM.cleanup();
    }
  });

  it('VideoController should initialize with video element', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);

    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    expect(controller).toBeDefined();
    expect(controller.video).toBe(mockVideo);
    expect(controller.div).toBeDefined();
    expect(mockVideo.vsc).toBeDefined();
    expect(mockVideo.vsc).toBe(controller);
  });

  it('VideoController should return existing controller if already attached', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);

    const controller1 = new window.VSC.VideoController(mockVideo, null, config, actionHandler);
    const controller2 = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    expect(controller1).toBe(controller2);
  });

  it('VideoController should initialize speed based on settings', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.rememberSpeed = true;
    config.settings.lastSpeed = 2.0;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);

    const _controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    expect(mockVideo.playbackRate).toBe(2.0);
  });

  it('does not restore a deferred lifecycle speed after controller removal', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.lastSpeed = 1.75;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);
    const mockVideo = createMockVideo({ playbackRate: 1.0, readyState: 0 });
    mockDOM.container.appendChild(mockVideo);
    const writeRate = vi.spyOn(actionHandler, 'writeRate');

    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);
    const conflict = eventManager.arbitration.conflictFor(mockVideo);
    expect(controller.handleLoadedMetadata).toBeTypeOf('function');

    controller.remove();
    mockVideo.dispatchEvent({ type: 'loadedmetadata' });

    expect(writeRate).not.toHaveBeenCalled();
    expect(controller.handleLoadedMetadata).toBeNull();
    expect(eventManager.arbitration.conflicts.get(mockVideo)).toBeUndefined();
    expect(eventManager.arbitration.timedConflicts.has(conflict)).toBe(false);
  });

  it('VideoController should create controller UI', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);

    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    expect(controller.div).toBeDefined();
    expect(controller.div.classList.contains('vsc-controller')).toBe(true);
    expect(controller.speedIndicator).toBeDefined();
  });

  it('tracks automatic media visibility beneath an explicit override', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);
    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);
    const controller = new window.VSC.VideoController(
      mockVideo,
      mockDOM.container,
      config,
      actionHandler
    );
    const isVideoVisible = vi.spyOn(controller, 'isVideoVisible');
    controller.div.dataset.vscVisibility = 'show';

    isVideoVisible.mockReturnValue(false);
    controller.updateVisibility();
    expect(controller.div.classList.contains('vsc-hidden')).toBe(true);
    expect(controller.div.dataset.vscVisibility).toBe('show');

    isVideoVisible.mockReturnValue(true);
    controller.updateVisibility();
    expect(controller.div.classList.contains('vsc-hidden')).toBe(false);
    expect(controller.div.dataset.vscVisibility).toBe('show');
  });

  it('VideoController should handle video without source', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo({ currentSrc: '' });
    mockDOM.container.appendChild(mockVideo);

    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    expect(controller.div.classList.contains('vsc-nosource')).toBe(true);
  });

  describe('source availability', () => {
    async function createController(videoOptions, prepare) {
      const config = window.VSC.videoSpeedConfig;
      await config.load();
      const eventManager = new window.VSC.EventManager(config, null);
      const actionHandler = new window.VSC.ActionHandler(config, eventManager);
      const video = createMockVideo(videoOptions);
      prepare?.(video);
      mockDOM.container.appendChild(video);
      const controller = new window.VSC.VideoController(video, null, config, actionHandler);
      return { video, controller, actionHandler };
    }

    const isNoSource = (controller) => controller.div.classList.contains('vsc-nosource');

    it('hides when the page unloads the media, despite a stale currentSrc', async () => {
      const { video, controller, actionHandler } = await createController({ readyState: 4 }, (v) =>
        v.setAttribute('src', 'https://example.com/ad.mp4')
      );
      expect(isNoSource(controller)).toBe(false);

      // What a player does to a spent ad element. Browsers leave currentSrc
      // pointing at the old resource, which the mock's fixed value reproduces.
      video.removeAttribute('src');
      video.readyState = 0;
      video.dispatchEvent({ type: 'emptied', timeStamp: 0 });

      expect(video.currentSrc).toBe('https://example.com/video.mp4');
      expect(isNoSource(controller)).toBe(true);

      // A later speed change flashes every controller; the class must survive
      // it, because the shadow CSS lets vsc-nosource outrank vsc-show.
      actionHandler.flashController(controller.div, 50);
      expect(isNoSource(controller)).toBe(true);
    });

    it('treats src="" as unloaded', async () => {
      const { video, controller } = await createController({ readyState: 4 }, (v) =>
        v.setAttribute('src', 'https://example.com/ad.mp4')
      );

      video.setAttribute('src', '');
      video.readyState = 0;
      video.dispatchEvent({ type: 'emptied', timeStamp: 0 });

      expect(isNoSource(controller)).toBe(true);
    });

    it('stays available across a source swap', async () => {
      const { video, controller } = await createController({ readyState: 4 }, (v) =>
        v.setAttribute('src', 'https://example.com/a.mp4')
      );

      // Assigning a new src also empties the element, but it has a candidate.
      video.setAttribute('src', 'https://example.com/b.mp4');
      video.readyState = 0;
      video.dispatchEvent({ type: 'emptied', timeStamp: 0 });

      expect(isNoSource(controller)).toBe(false);
    });

    it('returns when the element is reused for new media', async () => {
      const { video, controller } = await createController({ readyState: 0, currentSrc: '' });
      expect(isNoSource(controller)).toBe(true);

      video.setAttribute('src', 'https://example.com/content.mp4');
      video.dispatchEvent({ type: 'loadstart', timeStamp: 0 });

      expect(isNoSource(controller)).toBe(false);
    });

    it('counts srcObject as a source', async () => {
      const { controller } = await createController({ readyState: 0, currentSrc: '' }, (v) => {
        Object.defineProperty(v, 'srcObject', { value: {}, configurable: true });
      });

      expect(isNoSource(controller)).toBe(false);
    });

    it('keeps media that still has data when only the attribute is removed', async () => {
      const { video, controller } = await createController({ readyState: 4 }, (v) =>
        v.setAttribute('src', 'https://example.com/a.mp4')
      );

      video.removeAttribute('src');
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(isNoSource(controller)).toBe(false);
    });
  });

  it('VideoController should start hidden when configured', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.startHidden = true;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);

    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    expect(controller.div.classList.contains('vsc-hidden')).toBe(true);
  });

  it('VideoController should clean up properly when removed', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);

    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    // Verify setup
    expect(mockVideo.vsc).toBeDefined();
    expect(window.VSC.stateManager.controllers.size).toBe(1);

    // Remove controller
    controller.remove();

    // Verify cleanup
    expect(mockVideo.vsc).toBe(undefined);
    expect(window.VSC.stateManager.controllers.size).toBe(0);
  });

  it('clears a pending controller flash timer during removal', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);
    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);
    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    vi.useFakeTimers();
    try {
      actionHandler.flashController(controller.div, 100);
      expect(controller.div.flashTimer).toBeDefined();

      controller.remove();
      expect(controller.div.flashTimer).toBeUndefined();

      await vi.advanceTimersByTimeAsync(100);
      expect(controller.div.classList.contains('vsc-show')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('VideoController should register with state manager', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo1 = createMockVideo();
    const mockVideo2 = createMockVideo();
    mockDOM.container.appendChild(mockVideo1);
    mockDOM.container.appendChild(mockVideo2);

    // State manager should be clean from beforeEach
    expect(window.VSC.stateManager.controllers.size).toBe(0);

    const controller1 = new window.VSC.VideoController(
      mockVideo1,
      mockDOM.container,
      config,
      actionHandler
    );
    expect(window.VSC.stateManager.controllers.size).toBe(1);

    const controller2 = new window.VSC.VideoController(
      mockVideo2,
      mockDOM.container,
      config,
      actionHandler
    );
    expect(window.VSC.stateManager.controllers.size).toBe(2);

    // Clean up
    controller1.remove();
    controller2.remove();
    expect(window.VSC.stateManager.controllers.size).toBe(0);
  });

  it('VideoController should initialize speed using the writeRate primitive', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.rememberSpeed = true; // Enable global persistence
    config.settings.lastSpeed = 1.75;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo({
      currentSrc: 'https://example.com/test.mp4',
      playbackRate: 1.0,
    });
    mockDOM.container.appendChild(mockVideo);

    // Track writeRate calls (lifecycle writes use the bare WRITE primitive)
    let writeRateCalled = false;
    let writeRateParams = null;
    const originalWriteRate = actionHandler.writeRate;
    actionHandler.writeRate = function (video, rate) {
      writeRateCalled = true;
      writeRateParams = { video, rate };
      return originalWriteRate.call(this, video, rate);
    };

    const _controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    // Should have called writeRate with the stored speed
    expect(writeRateCalled).toBe(true);
    expect(writeRateParams.rate).toBe(1.75);
    expect(writeRateParams.video).toBe(mockVideo);
    expect(mockVideo.playbackRate).toBe(1.75);
  });

  it('VideoController should handle initialization with no stored speed', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.rememberSpeed = false;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo({
      currentSrc: 'https://example.com/new-video.mp4',
      playbackRate: 1.0,
    });
    mockDOM.container.appendChild(mockVideo);

    const _controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    // Should remain at default speed when no stored speed exists
    expect(mockVideo.playbackRate).toBe(1.0);
  });

  it('VideoController should initialize in global speed mode correctly', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.rememberSpeed = true; // Global mode
    config.settings.lastSpeed = 2.25;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo({ playbackRate: 1.0 });
    mockDOM.container.appendChild(mockVideo);

    const _controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    // Should use global lastSpeed
    expect(mockVideo.playbackRate).toBe(2.25);
  });

  it('VideoController should properly setup event handlers', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo();
    mockDOM.container.appendChild(mockVideo);

    // Track event listeners added
    const addedListeners = [];
    const originalAddEventListener = mockVideo.addEventListener;
    mockVideo.addEventListener = function (type, listener, options) {
      addedListeners.push({ type, listener, options });
      return originalAddEventListener.call(this, type, listener, options);
    };

    const _controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    // Should have added media event listeners
    expect(addedListeners.length > 0).toBe(true); // Should have added some listeners

    // Should have proper vsc structure with speedIndicator
    expect(mockVideo.vsc).toBeDefined();
    expect(mockVideo.vsc.speedIndicator).toBeDefined();
    // Speed indicator should show current playback rate
    expect(mockVideo.vsc.speedIndicator.textContent).toBeDefined();
  });

  it('records and retires seek and resource-boundary evidence', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);
    const arbitration = eventManager.arbitration;
    const classifier = arbitration.classifier;
    const observeSeek = vi.spyOn(classifier, 'observeSeek');
    const observeMediaInit = vi.spyOn(classifier, 'observeMediaInit');
    const clearEchoTransaction = vi.spyOn(arbitration, 'clearEchoTransaction');
    const onUserSeek = vi.spyOn(arbitration, 'onUserSeek');
    const mockVideo = createMockVideo({ readyState: 1 });
    mockDOM.container.appendChild(mockVideo);

    const addedTypes = [];
    const removedTypes = [];
    const originalAddEventListener = mockVideo.addEventListener;
    const originalRemoveEventListener = mockVideo.removeEventListener;
    mockVideo.addEventListener = function (type, listener, options) {
      addedTypes.push(type);
      return originalAddEventListener.call(this, type, listener, options);
    };
    mockVideo.removeEventListener = function (type, listener, options) {
      removedTypes.push(type);
      return originalRemoveEventListener.call(this, type, listener, options);
    };

    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    expect(observeMediaInit).toHaveBeenCalledWith(mockVideo, expect.any(Number));
    expect(addedTypes.filter((type) => type === 'seeked')).toHaveLength(1);
    expect(addedTypes).toEqual(expect.arrayContaining(['play', 'seeking', 'seeked', 'loadstart']));

    mockVideo.dispatchEvent({ type: 'seeking', timeStamp: 100 });
    mockVideo.dispatchEvent({ type: 'seeked', timeStamp: 200 });
    mockVideo.dispatchEvent({ type: 'loadstart', timeStamp: 300 });

    expect(observeSeek).toHaveBeenNthCalledWith(1, mockVideo, 100);
    expect(observeSeek).toHaveBeenNthCalledWith(2, mockVideo, 200);
    // Only `seeking` opens a fresh fight budget; `seeked` is the same seek.
    expect(onUserSeek).toHaveBeenCalledTimes(1);
    expect(onUserSeek).toHaveBeenCalledWith(mockVideo, 100);
    expect(observeMediaInit).toHaveBeenCalledWith(mockVideo, 300);
    expect(clearEchoTransaction).toHaveBeenCalledWith(mockVideo);

    controller.remove();
    const seekCallsAfterRemoval = observeSeek.mock.calls.length;
    const initCallsAfterRemoval = observeMediaInit.mock.calls.length;
    mockVideo.dispatchEvent({ type: 'seeking', timeStamp: 400 });
    mockVideo.dispatchEvent({ type: 'seeked', timeStamp: 500 });
    mockVideo.dispatchEvent({ type: 'loadstart', timeStamp: 600 });

    expect(observeSeek).toHaveBeenCalledTimes(seekCallsAfterRemoval);
    expect(onUserSeek).toHaveBeenCalledTimes(1);
    expect(observeMediaInit).toHaveBeenCalledTimes(initCallsAfterRemoval);
    expect(removedTypes).toEqual(
      expect.arrayContaining(['play', 'seeking', 'seeked', 'loadstart'])
    );
    expect(controller.handlePlay).toBeNull();
    expect(controller.handleSeek).toBeNull();
    expect(controller.handleSeekEvidence).toBeNull();
    expect(controller.handleMediaInit).toBeNull();
  });

  it('VideoController should handle media events correctly', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.rememberSpeed = true; // Enable global persistence
    config.settings.lastSpeed = 1.5;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo({
      currentSrc: 'https://example.com/video.mp4',
      playbackRate: 1.0,
    });
    mockDOM.container.appendChild(mockVideo);

    // Track writeRate calls during events
    const writeRateCalls = [];
    const originalWriteRate = actionHandler.writeRate;
    actionHandler.writeRate = function (video, rate) {
      writeRateCalls.push({ video, rate });
      return originalWriteRate.call(this, video, rate);
    };

    const _controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);

    // Should have called writeRate during initialization
    expect(writeRateCalls.length > 0).toBe(true);
    const initCall = writeRateCalls.find((call) => call.rate === 1.5);
    expect(initCall).toBeDefined();
  });

  it('play event restore does not overwrite lastSpeed (#1494)', async () => {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.rememberSpeed = true;
    config.settings.lastSpeed = 1.8;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const mockVideo = createMockVideo({
      currentSrc: 'https://example.com/video.mp4',
      playbackRate: 1.8,
    });
    mockDOM.container.appendChild(mockVideo);

    const controller = new window.VSC.VideoController(mockVideo, null, config, actionHandler);
    expect(controller).toBeDefined();

    // Simulate browser resetting playbackRate during background, then play resumes
    mockVideo.playbackRate = 1.0;
    controller.handlePlay({ type: 'play', target: mockVideo });

    // Lifecycle restore should re-apply speed but NOT corrupt lastSpeed
    expect(mockVideo.playbackRate).toBe(1.8);
    expect(config.settings.lastSpeed).toBe(1.8);
  });
});

/**
 * Video Speed Controller — Main Content Script
 */

class VideoSpeedExtension {
  constructor() {
    this.config = null;
    this.actionHandler = null;
    this.eventManager = null;
    this.mutationObserver = null;
    this.mediaObserver = null;
    // Deferred loadeddata listeners need explicit teardown. A listener held by
    // a still-connected unready media element can otherwise revive a
    // controller after extension teardown has released its dependencies.
    this.deferredMediaListeners = new Map();
    // Deep scan bookkeeping: one walk at a time, with a request that arrives
    // mid-walk folded into a single follow-up walk.
    this.deepScanRunning = false;
    this.deepScanRequested = false;
    // Media the deep scan found, waiting for an idle period to be attached.
    this.discoveredMedia = [];
    this.acceptingMedia = true;
    this.initialized = false;
  }

  /**
   * Initialize the extension
   */
  async initialize() {
    try {
      // Access global modules
      this.VideoController = window.VSC.VideoController;
      this.ActionHandler = window.VSC.ActionHandler;
      this.EventManager = window.VSC.EventManager;
      this.logger = window.VSC.logger;
      this.initializeWhenReady = window.VSC.DomUtils.initializeWhenReady;
      this.siteHandlerManager = window.VSC.siteHandlerManager;
      this.VideoMutationObserver = window.VSC.VideoMutationObserver;
      this.MediaElementObserver = window.VSC.MediaElementObserver;
      this.MESSAGE_TYPES = window.VSC.Constants.MESSAGE_TYPES;

      this.logger.info('Video Speed Controller starting...');

      this.config = window.VSC.videoSpeedConfig;
      await this.config.load();

      if (this.config.settings._abort) {
        this.logger.debug('Extension disabled on this site — aborting init');
        return;
      }

      // Defer DOM work so page frameworks finish init before we mutate.
      this.deferDOMWork(document);
    } catch (error) {
      this.logger.error(`Failed to initialize Video Speed Controller: ${error.message}`);
      this.logger.error(`Error stack: ${error.stack}`);
    }
  }

  /**
   * Initialize for a specific document
   * @param {Document} document - Document to initialize
   */
  initializeDocument(document) {
    try {
      if (window.VSC.initialized) {
        return;
      }

      window.VSC.initialized = true;
      this.eventManager.setupEventListeners(document);

      this.deferExpensiveOperations(document);
      this.logger.debug('Document initialization completed');
    } catch (error) {
      this.logger.error(`Failed to initialize document: ${error.message}`);
    }
  }

  /**
   * Defer expensive operations to avoid blocking page load
   * @param {Document} document - Document to defer operations for
   */
  deferExpensiveOperations(document) {
    const callback = () => {
      try {
        if (!this.acceptingMedia) {
          return;
        }

        // Start mutation observer — catches dynamically added media elements
        if (this.mutationObserver) {
          this.mutationObserver.start(document);
          this.logger.debug('Mutation observer started for document');
        }

        // Defer media scanning to avoid blocking page load
        this.deferredMediaScan(document);
      } catch (error) {
        this.logger.error(`Failed to complete deferred operations: ${error.message}`);
      }
    };

    if (window.requestIdleCallback) {
      requestIdleCallback(callback);
    } else {
      setTimeout(callback, 100);
    }
  }

  /**
   * Initial media discovery (docs/media-discovery.md).
   * @param {Document} document - Document to scan
   */
  deferredMediaScan(document) {
    const performScan = () => {
      try {
        if (!this.acceptingMedia) {
          return;
        }

        // Light DOM first: one native query, so an ordinary page gets its
        // controller without waiting for the walk below.
        const lightMedia = this.mediaObserver.scanForMediaLight(document);

        lightMedia.forEach((media) => {
          this.onVideoFound(media, media.parentElement || media.parentNode);
        });

        this.logger.info(
          `Attached controllers to ${lightMedia.length} media elements (light scan)`
        );

        // Always follow with the deep scan. What the light scan found says
        // nothing about media inside shadow roots on the same page.
        this.requestDeepScan(document);
      } catch (error) {
        this.logger.error(`Failed to scan media elements: ${error.message}`);
      }
    };

    if (window.requestIdleCallback) {
      requestIdleCallback(performScan);
    } else {
      setTimeout(performScan, 200);
    }
  }

  /**
   * Walk the document and its open shadow roots: attach to media found
   * there, start watching every root, and subscribe to the definition of
   * custom elements that have none yet. Runs at startup and again whenever
   * the mutation observer asks: when such a definition arrives, since an
   * upgrade attaches shadow roots without any DOM mutation to observe, and
   * when the page replaces its whole <html> element.
   *
   * A request that arrives while a walk is running is folded into one
   * follow-up walk, so a burst of definitions costs at most two walks.
   * @param {Document} document - Document to scan
   */
  requestDeepScan(document) {
    if (!this.acceptingMedia) {
      return;
    }
    this.deepScanRequested = true;
    if (this.deepScanRunning) {
      return;
    }
    this.deepScanRunning = true;

    const isActive = () => this.acceptingMedia;
    const walk = async () => {
      while (this.deepScanRequested && isActive()) {
        this.deepScanRequested = false;
        const { mediaObserver, mutationObserver } = this;
        if (!mediaObserver || !mutationObserver) {
          return;
        }
        await mediaObserver.scanDeep(
          document,
          {
            onMedia: (media) => this.attachWhenIdle(media),
            onShadowRoot: (shadowRoot) => mutationObserver.observeShadowRoot(shadowRoot),
            onCustomElement: (element) => mutationObserver.awaitDefinition(element),
          },
          isActive
        );
      }
    };

    window.VSC.DomUtils.runInBackground(walk)
      .catch((error) => {
        this.logger.error(`Deep media scan failed: ${error.message}`);
      })
      .finally(() => {
        this.deepScanRunning = false;
      });
  }

  /**
   * Hand scan-discovered media to an idle period. The scan itself is
   * read-only and runs whenever the page has no work queued; inserting a
   * controller is a DOM mutation, and those wait for a genuinely idle
   * moment like every other attachment path.
   * @param {HTMLMediaElement} media - Media element found by the deep scan
   * @private
   */
  attachWhenIdle(media) {
    if (media.vsc || this.deferredMediaListeners.has(media)) {
      return;
    }

    this.discoveredMedia.push(media);
    if (this.discoveredMedia.length > 1) {
      return; // A flush is already scheduled for this batch.
    }

    const attach = () => {
      const batch = this.discoveredMedia;
      this.discoveredMedia = [];
      for (const found of batch) {
        this.onVideoFound(found, found.parentElement || found.parentNode);
      }
    };

    if (window.requestIdleCallback) {
      requestIdleCallback(attach);
    } else {
      setTimeout(attach, 0);
    }
  }

  /**
   * Defer DOM work via requestIdleCallback to yield to site frameworks
   * before injecting CSS, controllers, and observers.
   */
  deferDOMWork(document) {
    const doWork = () => {
      // Disable can arrive after settings load but before this idle callback.
      // Never let queued startup work resurrect a torn-down extension.
      if (!this.acceptingMedia) {
        return;
      }

      this.injectControllerCSS();
      this.setupCSSLiveUpdates();
      this.siteHandlerManager.initialize(document);

      this.eventManager = new this.EventManager(this.config, null);
      this.actionHandler = new this.ActionHandler(this.config, this.eventManager);
      this.eventManager.actionHandler = this.actionHandler;

      this.setupObservers();

      this.initializeWhenReady(document, (doc) => {
        if (this.acceptingMedia) {
          this.initializeDocument(doc);
        }
      });

      this.logger.info('Video Speed Controller initialized successfully');
      this.initialized = true;
    };

    if (window.requestIdleCallback) {
      requestIdleCallback(doWork);
    } else {
      setTimeout(doWork, 0);
    }
  }

  /**
   * Resolve domain-based CSS selectors for a hostname.
   * Matching domains: selector stripped (rule applies unconditionally).
   * Non-matching: entire rule removed. Stripping (vs neutering with a dead
   * selector) ensures perf-sensitive selectors like [style*=...] inside
   * non-matching rules never reach the browser's style invalidation engine.
   * @param {string} css - CSS containing domain marker selectors
   * @param {string} [hostname] - Hostname to resolve; defaults to the document host
   * @returns {string} CSS containing only matching and unscoped rules
   */
  preprocessDomainCSS(css, hostname = location.hostname) {
    const normalizedHostname = hostname.replace(/^www\./, '');

    // Contract: the marker appears ONCE, on the FIRST selector, and scopes
    // the ENTIRE rule (all following selectors stay bare). Do not repeat the
    // marker on later selectors — it would survive preprocessing as a
    // dead selector and re-introduce the [style*=...] invalidation hazard
    // the wrapping exists to remove (#1501).
    return css.replace(
      /:root\[style\*='--vsc-domain:\s*"([^"]+)"'\]([^{]*)\{([^}]*)\}/g,
      (match, domain, selector, body) =>
        domain === normalizedHostname ? `${selector.trim()} {${body}}` : ''
    );
  }

  /**
   * Inject controller CSS via adoptedStyleSheets — pure CSSOM, zero DOM
   * mutations. <style> elements trigger page-level MutationObservers on
   * sites with complex frameworks, breaking their internal state.
   *
   * Two separate sheets: _controllerSheet (built-in defaults, domain-
   * preprocessed, never changes at runtime) and _customSheet (user
   * additions, injected raw, live-updatable). Keeps them separate so
   * user CSS edits don't re-preprocess the defaults.
   */
  injectControllerCSS() {
    try {
      if (this._controllerSheet) {
        return;
      }
      this._controllerSheet = new CSSStyleSheet();
      this._controllerSheet.replaceSync(
        this.preprocessDomainCSS(window.VSC.Constants.DEFAULT_CONTROLLER_CSS)
      );
      const toAdopt = [this._controllerSheet];

      const customCSS = this.config.settings.customCSS || '';
      if (customCSS) {
        this._customSheet = new CSSStyleSheet();
        this._customSheet.replaceSync(customCSS);
        toAdopt.push(this._customSheet);
      }

      document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...toAdopt];
    } catch (error) {
      this.logger.error(`Failed to inject controller CSS: ${error.message}`);
    }
  }

  /** Live-update the user's custom CSS when options are saved. */
  setupCSSLiveUpdates() {
    document.documentElement.addEventListener('VSC_STORAGE_CHANGED', (e) => {
      if (e.detail?.customCSS?.newValue === undefined || !this._controllerSheet) {
        return;
      }
      const customCSS = e.detail.customCSS.newValue || '';
      if (customCSS) {
        if (!this._customSheet) {
          this._customSheet = new CSSStyleSheet();
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, this._customSheet];
        }
        this._customSheet.replaceSync(customCSS);
      } else if (this._customSheet) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
          (s) => s !== this._customSheet
        );
        this._customSheet = null;
      }
    });
  }

  /**
   * Set up observers for DOM changes and video detection
   */
  setupObservers() {
    // Media element observer
    this.mediaObserver = new this.MediaElementObserver(this.config, this.siteHandlerManager);

    // Mutation observer for dynamic content
    this.mutationObserver = new this.VideoMutationObserver(
      this.config,
      (video, parent) => this.onVideoFound(video, parent),
      (video) => this.onVideoRemoved(video),
      this.mediaObserver,
      () => this.requestDeepScan(document)
    );
  }

  /**
   * Handle newly found video element
   * @param {HTMLMediaElement} video - Video element
   * @param {HTMLElement} parent - Parent element
   */
  onVideoFound(video, parent) {
    try {
      if (!this.acceptingMedia) {
        this.logger.debug('Skipping media attachment after extension teardown');
        return;
      }

      if (this.mediaObserver && !this.mediaObserver.isValidMediaElement(video)) {
        this.logger.debug('Video element is not valid for controller attachment');
        return;
      }

      if (video.vsc) {
        this.logger.debug('Video already has controller attached');
        return;
      }

      // Defer until readyState >= HAVE_CURRENT_DATA — inserting a controller
      // too early can trigger the site's internal MutationObservers.
      if (video.readyState < 2) {
        if (this.deferredMediaListeners.has(video)) {
          return;
        }
        this.logger.debug(
          'Deferring controller until loadeddata (readyState=%d)',
          video.readyState
        );
        const listener = () => {
          this.deferredMediaListeners.delete(video);
          this.onVideoFound(video, parent);
        };
        this.deferredMediaListeners.set(video, listener);
        video.addEventListener('loadeddata', listener, { once: true });
        return;
      }

      this.clearDeferredMediaListener(video);

      // Check if controller should start hidden based on video visibility/size
      const shouldStartHidden = this.mediaObserver
        ? this.mediaObserver.shouldStartHidden(video)
        : false;

      this.logger.debug(
        'Attaching controller to new video element',
        shouldStartHidden ? '(starting hidden)' : ''
      );
      video.vsc = new this.VideoController(
        video,
        parent,
        this.config,
        this.actionHandler,
        shouldStartHidden
      );
    } catch (error) {
      this.logger.error(`Failed to attach controller to video: ${error.message}`);
    }
  }

  /**
   * Remove one pending loadeddata listener without retaining its media key.
   * @param {HTMLMediaElement} video
   * @private
   */
  clearDeferredMediaListener(video) {
    const listener = this.deferredMediaListeners.get(video);
    if (!listener) {
      return;
    }
    video.removeEventListener('loadeddata', listener);
    this.deferredMediaListeners.delete(video);
  }

  /** Remove all pending media listeners during teardown. @private */
  clearDeferredMediaListeners() {
    for (const [video, listener] of this.deferredMediaListeners) {
      video.removeEventListener('loadeddata', listener);
    }
    this.deferredMediaListeners.clear();
  }

  /**
   * Tear down the extension: remove all controllers, stop observers, clean up listeners.
   * Counterpart to initialize() — leaves the page as if VSC was never active.
   */
  teardown() {
    // Invalidate queued startup/media callbacks even when initialization has
    // not yet reached the point where there are resources to clean up.
    this.acceptingMedia = false;
    this.clearDeferredMediaListeners();
    this.discoveredMedia = [];
    this.deepScanRequested = false;

    if (!this.initialized) {
      return;
    }

    this.logger.info('Tearing down Video Speed Controller');

    // Remove all controllers from tracked media elements
    const videos = window.VSC.stateManager ? window.VSC.stateManager.getAllMediaElements() : [];
    for (const video of videos) {
      if (video.vsc) {
        video.vsc.remove();
      }
    }

    // Stop observing DOM for new videos
    if (this.mutationObserver) {
      this.mutationObserver.stop();
      this.mutationObserver = null;
    }

    // Remove keyboard/ratechange listeners
    if (this.eventManager) {
      this.eventManager.cleanup();
      this.eventManager = null;
    }

    // Clean up site-specific handlers
    if (this.siteHandlerManager) {
      this.siteHandlerManager.cleanup();
    }

    // Remove adopted controller CSS (both default and custom sheets)
    if (document.adoptedStyleSheets) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (s) => s !== this._controllerSheet && s !== this._customSheet
      );
    }
    this._controllerSheet = null;
    this._customSheet = null;

    this.actionHandler = null;
    this.mediaObserver = null;
    this.initialized = false;
    window.VSC.initialized = false;
  }

  /**
   * Handle removed video element
   * @param {HTMLMediaElement} video - Video element
   */
  onVideoRemoved(video) {
    try {
      this.clearDeferredMediaListener(video);
      if (video.vsc) {
        this.logger.debug('Removing controller from video element');
        video.vsc.remove();
      }
    } catch (error) {
      this.logger.error(`Failed to remove video controller: ${error.message}`);
    }
  }
}

(function () {
  const extension = new VideoSpeedExtension();

  // Lifecycle commands from bridge (popup, background, storage changes)
  document.documentElement.addEventListener('VSC_MESSAGE', (event) => {
    const message = event.detail;

    // Handle namespaced VSC message types
    if (message && typeof message === 'object' && message.type && message.type.startsWith('VSC_')) {
      // Every command but teardown acts through the action handler, which
      // exists only once startup has finished. A command that arrives earlier
      // has nothing to act on.
      if (
        !extension.actionHandler &&
        message.type !== window.VSC.Constants.MESSAGE_TYPES.TEARDOWN
      ) {
        return;
      }

      // Use state manager for complete media element discovery (includes shadow DOM)
      const videos = window.VSC.stateManager ? window.VSC.stateManager.getAllMediaElements() : [];

      switch (message.type) {
        case window.VSC.Constants.MESSAGE_TYPES.SET_SPEED:
          if (message.payload && typeof message.payload.speed === 'number') {
            const { MIN, MAX } = window.VSC.Constants.SPEED_LIMITS;
            const targetSpeed = Math.min(Math.max(message.payload.speed, MIN), MAX);
            const authorityBatch = extension.actionHandler.createAuthorityBatch();
            videos.forEach((video) => {
              if (video.vsc) {
                extension.actionHandler.adjustSpeed(video, targetSpeed, { authorityBatch });
              } else {
                // Uncontrolled video (no vsc controller): outside the
                // arbitration domain, direct write is the only channel.
                // eslint-disable-next-line no-restricted-syntax
                video.playbackRate = targetSpeed;
              }
            });

            // Log the successful operation
            window.VSC.logger?.debug(
              `Set speed to ${targetSpeed} on ${videos.length} media elements`
            );
          }
          break;

        case window.VSC.Constants.MESSAGE_TYPES.ADJUST_SPEED:
          if (message.payload && typeof message.payload.delta === 'number') {
            const delta = message.payload.delta;
            const authorityBatch = extension.actionHandler.createAuthorityBatch();
            videos.forEach((video) => {
              if (video.vsc) {
                extension.actionHandler.adjustSpeed(video, delta, {
                  relative: true,
                  authorityBatch,
                });
              } else {
                // Fallback for videos without controller
                const { MIN: sMin, MAX: sMax } = window.VSC.Constants.SPEED_LIMITS;
                const newSpeed = Math.min(Math.max(video.playbackRate + delta, sMin), sMax);
                // eslint-disable-next-line no-restricted-syntax -- uncontrolled video, outside arbitration domain
                video.playbackRate = newSpeed;
              }
            });

            window.VSC.logger?.debug(
              `Adjusted speed by ${delta} on ${videos.length} media elements`
            );
          }
          break;

        case window.VSC.Constants.MESSAGE_TYPES.RESET_SPEED: {
          const authorityBatch = extension.actionHandler.createAuthorityBatch();
          videos.forEach((video) => {
            if (video.vsc) {
              extension.actionHandler.resetSpeed(video, 1.0, undefined, { authorityBatch });
            } else {
              // eslint-disable-next-line no-restricted-syntax -- uncontrolled video, outside arbitration domain
              video.playbackRate = 1.0;
            }
          });

          window.VSC.logger?.debug(`Reset speed on ${videos.length} media elements`);
          break;
        }

        case window.VSC.Constants.MESSAGE_TYPES.TOGGLE_DISPLAY:
          extension.actionHandler.runAction('display', null, null);
          break;

        case window.VSC.Constants.MESSAGE_TYPES.TEARDOWN:
          extension.teardown();
          break;
      }
    }
  });

  // Prevent double injection
  if (window.VSC_controller && window.VSC_controller.initialized) {
    window.VSC.logger?.info('VSC already initialized, skipping re-injection');
    return;
  }

  // Auto-initialize
  extension.initialize().catch((error) => {
    window.VSC.logger.error(`Extension initialization failed: ${error.message}`);
  });

  // Export only what's needed with consistent VSC_ prefix
  window.VSC_controller = extension; // The initialized instance
})();

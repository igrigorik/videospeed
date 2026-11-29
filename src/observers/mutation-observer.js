/**
 * DOM mutation observer for detecting video elements
 */

window.VSC = window.VSC || {};

class VideoMutationObserver {
  constructor(config, onVideoFound, onVideoRemoved, mediaObserver, onRescanNeeded = () => {}) {
    this.config = config;
    this.onVideoFound = onVideoFound;
    this.onVideoRemoved = onVideoRemoved;
    this.mediaObserver = mediaObserver;
    // Asks the owner for a deep scan (docs/media-discovery.md) when shadow
    // roots or media may have appeared without a mutation this class can
    // walk cheaply: a late custom element definition, a replaced <html>.
    this.onRescanNeeded = onRescanNeeded;
    this.observer = null;

    // Discovery contract (docs/media-discovery.md): every open shadow root is
    // watched from the moment it is known. One observer serves all of them;
    // the WeakSet only prevents double registration and never keeps a
    // removed root alive.
    this.shadowObserver = null;
    this.watchedShadowRoots = new WeakSet();
    // Custom element names seen without a definition. Names, never elements:
    // most hyphenated tags on framework pages are never defined, and holding
    // their elements would pin detached DOM for the life of the page.
    this.awaitedDefinitions = new Set();
    // Bumped by stop(). A MutationObserver hands each batch to an idle
    // callback, and disconnect() cannot recall a batch already delivered.
    // Each callback captures the generation it was queued in and drops the
    // batch if stop() has run since; otherwise a stale batch holding a
    // shadow host re-creates shadowObserver after teardown (#1664). A
    // counter rather than a flag so a stop() then start() on the same
    // instance still drops batches from the earlier run.
    this.generation = 0;
  }

  /**
   * Start observing DOM mutations
   * @param {Document} document - Document to observe
   */
  start(document) {
    this.observer = new MutationObserver((mutations) => {
      // Process mutations when the browser is genuinely idle — no forced timeout.
      // Sites do async post-load init that's sensitive to DOM insertions; a
      // forced timeout can fire during that window.
      this.processWhenIdle(mutations);
    });

    const observerOptions = {
      attributeFilter: ['aria-hidden', 'data-focus-method', 'style', 'class'],
      childList: true,
      subtree: true,
    };

    this.observer.observe(document, observerOptions);
    window.VSC.logger.debug('Video mutation observer started');
  }

  /**
   * Queue a delivered batch for idle processing, unless stop() runs first.
   * @param {Array<MutationRecord>} mutations - Mutation records
   * @param {IdleRequestOptions} [options] - requestIdleCallback options
   * @private
   */
  processWhenIdle(mutations, options) {
    const generation = this.generation;
    requestIdleCallback(() => {
      if (generation !== this.generation) {
        return;
      }
      this.processMutations(mutations);
    }, options);
  }

  /**
   * Process mutation events
   * @param {Array<MutationRecord>} mutations - Mutation records
   * @private
   */
  processMutations(mutations) {
    mutations.forEach((mutation) => {
      switch (mutation.type) {
        case 'childList':
          this.processChildListMutation(mutation);
          break;
        case 'attributes':
          this.processAttributeMutation(mutation);
          break;
      }
    });
  }

  /**
   * Process child list mutations (added/removed nodes)
   * @param {MutationRecord} mutation - Mutation record
   * @private
   */
  processChildListMutation(mutation) {
    // Handle added nodes
    mutation.addedNodes.forEach((node) => {
      // Only process element nodes (nodeType 1)
      if (!node || node.nodeType !== Node.ELEMENT_NODE) {
        return;
      }

      if (node === document.documentElement) {
        // The page swapped in a new <html>. React 18 does this when
        // hydrating a whole document fails, and the replacement arrives
        // fully built in this one record, so no later mutation will report
        // what is inside it. Everything in it is new, which is the deep
        // scan's job: walking it here would be one unbroken pass over the
        // entire page. Controllers on the old tree go with removedNodes.
        window.VSC.logger.debug('Document element replaced, rescanning');
        this.onRescanNeeded();
        return;
      }

      this.checkForVideoAndShadowRoot(node, node.parentNode || mutation.target, true);
    });

    // Handle removed nodes
    mutation.removedNodes.forEach((node) => {
      // Only process element nodes (nodeType 1)
      if (!node || node.nodeType !== Node.ELEMENT_NODE) {
        return;
      }
      this.checkForVideoAndShadowRoot(node, node.parentNode || mutation.target, false);
    });
  }

  /**
   * Process attribute mutations
   * @param {MutationRecord} mutation - Mutation record
   * @private
   */
  processAttributeMutation(mutation) {
    // Handle style and class changes that might affect video visibility
    if (mutation.attributeName === 'style' || mutation.attributeName === 'class') {
      this.handleVisibilityChanges(mutation.target);
    }

    // Handle special cases like Apple TV+ player
    if (
      (mutation.target.attributes['aria-hidden'] &&
        mutation.target.attributes['aria-hidden'].value === 'false') ||
      mutation.target.nodeName === 'APPLE-TV-PLUS-PLAYER'
    ) {
      const flattenedNodes = window.VSC.DomUtils.getShadow(document.body);
      const videoNodes = flattenedNodes.filter((x) => x.tagName === 'VIDEO');

      for (const node of videoNodes) {
        // Only add vsc the first time for the apple-tv case
        if (node.vsc && mutation.target.nodeName === 'APPLE-TV-PLUS-PLAYER') {
          continue;
        }

        if (node.vsc) {
          node.vsc.remove();
        }

        this.checkForVideoAndShadowRoot(node, node.parentNode || mutation.target, true);
      }
    }
  }

  /**
   * Handle visibility changes on elements that might contain videos
   * @param {Element} element - Element that had style/class changes
   * @private
   */
  handleVisibilityChanges(element) {
    // If the element itself is a video
    if (
      element.tagName === 'VIDEO' ||
      (element.tagName === 'AUDIO' && this.config.settings.audioBoolean)
    ) {
      this.recheckVideoElement(element);
      return;
    }

    // Check if element contains videos
    const audioEnabled = this.config.settings.audioBoolean;
    const mediaTagSelector = audioEnabled ? 'video,audio' : 'video';
    const videos = element.querySelectorAll ? element.querySelectorAll(mediaTagSelector) : [];

    videos.forEach((video) => {
      this.recheckVideoElement(video);
    });
  }

  /**
   * Re-check if a video element should have a controller attached
   * @param {HTMLMediaElement} video - Video element to recheck
   * @private
   */
  recheckVideoElement(video) {
    if (!this.mediaObserver) {
      return;
    }

    if (video.vsc) {
      // Video already has controller, check if it should be removed or just hidden
      if (!this.mediaObserver.isValidMediaElement(video)) {
        window.VSC.logger.debug('Video became invalid, removing controller');
        video.vsc.remove();
        video.vsc = null;
      } else {
        // Video is still valid, update visibility based on current state
        video.vsc.updateVisibility();
      }
    } else {
      // Video doesn't have controller, check if it should get one
      if (this.mediaObserver.isValidMediaElement(video)) {
        window.VSC.logger.debug('Video became valid, attaching controller');
        this.onVideoFound(video, video.parentElement || video.parentNode);
      }
    }
  }

  /**
   * Check if node is or contains video elements
   * @param {Node} node - Node to check
   * @param {Node} parent - Parent node
   * @param {boolean} added - True if node was added, false if removed
   * @private
   */
  checkForVideoAndShadowRoot(node, parent, added) {
    // Only proceed with removal if node is missing from DOM
    if (!added && document.body?.contains(node)) {
      return;
    }

    if (
      node.nodeName === 'VIDEO' ||
      (node.nodeName === 'AUDIO' && this.config.settings.audioBoolean)
    ) {
      if (added) {
        this.onVideoFound(node, parent);
      } else {
        // Removal also retires a deferred loadeddata listener for media that
        // was discovered before it was ready, so this callback must run even
        // before a VideoController has been attached.
        this.onVideoRemoved(node);
      }
    } else {
      if (added) {
        this.awaitDefinition(node);
      }
      this.processNodeChildren(node, parent, added);
    }
  }

  /**
   * Process children of a node recursively
   * @param {Node} node - Node to process
   * @param {Node} parent - Parent node
   * @param {boolean} added - True if node was added
   * @private
   */
  processNodeChildren(node, parent, added) {
    let children = [];

    // Handle shadow DOM
    if (node.shadowRoot) {
      this.observeShadowRoot(node.shadowRoot);
      children = Array.from(node.shadowRoot.children);
    }

    // Handle regular children
    if (node.children) {
      children = [...children, ...Array.from(node.children)];
    }

    // Process all children
    for (const child of children) {
      this.checkForVideoAndShadowRoot(child, child.parentNode || parent, added);
    }
  }

  /**
   * Watch a shadow root for media added to it later. Idempotent.
   * @param {ShadowRoot} shadowRoot - Shadow root to observe
   */
  observeShadowRoot(shadowRoot) {
    if (this.watchedShadowRoots.has(shadowRoot)) {
      return;
    }

    if (!this.shadowObserver) {
      this.shadowObserver = new MutationObserver((mutations) => {
        this.processWhenIdle(mutations, { timeout: 500 });
      });
    }

    this.shadowObserver.observe(shadowRoot, {
      attributeFilter: ['aria-hidden', 'data-focus-method'],
      childList: true,
      subtree: true,
    });
    this.watchedShadowRoots.add(shadowRoot);

    window.VSC.logger.debug('Shadow root observer added');
  }

  /**
   * A custom element with no definition yet has no shadow root to watch, and
   * gaining one on upgrade is not a DOM mutation. Ask the registry to say
   * when its name is defined; upgrade runs synchronously inside define(), so
   * the roots exist by the time onRescanNeeded fires.
   * @param {Element} element - Element met by a scan or a mutation walk
   */
  awaitDefinition(element) {
    const name = element.localName;
    if (!name || !name.includes('-') || this.awaitedDefinitions.has(name)) {
      return;
    }
    // Our own controller host is hyphenated but never registered.
    if (name.startsWith('vsc-')) {
      return;
    }

    const registry = element.ownerDocument?.defaultView?.customElements;
    if (!registry || registry.get(name)) {
      return;
    }

    this.awaitedDefinitions.add(name);
    registry.whenDefined(name).then(
      () => {
        // stop() may have run while the definition was pending.
        if (this.awaitedDefinitions.delete(name)) {
          window.VSC.logger.debug(`Custom element <${name}> defined, rescanning`);
          this.onRescanNeeded();
        }
      },
      () => {
        // Hyphenated names that can never be custom elements (font-face,
        // annotation-xml, ...) reject. Nothing to wait for.
      }
    );
  }

  /**
   * Stop observing and clean up
   */
  stop() {
    this.generation++;

    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }

    if (this.shadowObserver) {
      this.shadowObserver.disconnect();
      this.shadowObserver = null;
    }
    this.watchedShadowRoots = new WeakSet();
    this.awaitedDefinitions.clear();

    window.VSC.logger.debug('Video mutation observer stopped');
  }
}

// Create singleton instance
window.VSC.VideoMutationObserver = VideoMutationObserver;

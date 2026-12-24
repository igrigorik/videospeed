/**
 * DOM mutation observer for detecting video elements
 */

window.VSC = window.VSC || {};

// Cap buffered MutationRecords while waiting for an idle callback. In a
// backgrounded or continuously busy tab Chrome suppresses requestIdleCallback
// indefinitely while MutationObserver still fires, so an unbounded queue
// would pin every MutationRecord and its detached DOM subtrees in memory.
// Past this limit the buffer is dropped and idle recovery falls back to a
// full deep scan plus tracked-media reconciliation.
const MAX_PENDING_MUTATIONS = 1000;

class VideoMutationObserver {
  constructor(config, onVideoFound, onVideoRemoved, mediaObserver, onRescanNeeded = () => {}) {
    this.config = config;
    this.onVideoFound = onVideoFound;
    this.onVideoRemoved = onVideoRemoved;
    this.mediaObserver = mediaObserver;
    // Asks the owner for a deep scan (docs/media-discovery.md) when shadow
    // roots or media may have appeared without a mutation this class can
    // walk cheaply: a late custom element definition, a replaced <html>, or
    // a mutation buffer that overflowed while idle callbacks were suppressed.
    this.onRescanNeeded = onRescanNeeded;
    this.observer = null;
    // Set by stop(). Disconnecting an observer does not recall a batch it
    // already delivered: that batch is sitting in an idle callback and runs
    // later. Everything that could watch or subscribe checks this first, so
    // a stale batch cannot bring observation back (#1664). An instance is
    // never restarted (re-enabling takes effect on reload), so a flag is
    // enough and no generation counter is needed.
    this.stopped = false;

    // One lane per observer, each with its own buffer and at most one pending
    // requestIdleCallback. The lanes are separate because their timing differs
    // on purpose: document batches wait for a truly idle browser (no forced
    // timeout, so we never touch the page during a site's post-load init),
    // while shadow-root batches are bounded at 500 ms. A shared callback would
    // hand whichever lane scheduled first's timing to the other.
    this.documentLane = this.createLane();
    this.shadowLane = this.createLane({ timeout: 500 });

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
    // Subset of awaitedDefinitions also seen inside a shadow root or non-top
    // frame, where document.getElementsByTagName cannot check upgraded hosts.
    this.shadowAwaitedDefinitions = new Set();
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
      this.enqueueMutations(mutations, this.documentLane);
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
   * @param {IdleRequestOptions} [idleOptions] - requestIdleCallback options for this lane
   * @returns {{pending: Array<MutationRecord>, overflowed: boolean, idleCallbackId: number|null, idleOptions: IdleRequestOptions|undefined}}
   * @private
   */
  createLane(idleOptions) {
    return { pending: [], overflowed: false, idleCallbackId: null, idleOptions };
  }

  /**
   * Coalesce a lane's mutation batches behind its single pending
   * requestIdleCallback, dropping the buffer and falling back to a full
   * rescan if mutations pile up past MAX_PENDING_MUTATIONS while idle
   * callbacks are throttled.
   * @param {Array<MutationRecord>} mutations - Delivered mutation batch
   * @param {Object} [lane] - Lane the batch belongs to
   * @private
   */
  enqueueMutations(mutations, lane = this.documentLane) {
    if (this.stopped || !mutations || mutations.length === 0) {
      return;
    }

    if (!lane.overflowed) {
      if (lane.pending.length + mutations.length > MAX_PENDING_MUTATIONS) {
        lane.pending = [];
        lane.overflowed = true;
      } else {
        for (let i = 0; i < mutations.length; i += 1) {
          lane.pending.push(mutations[i]);
        }
      }
    }

    if (lane.idleCallbackId === null) {
      const flush = () => this.flushLane(lane);
      lane.idleCallbackId = lane.idleOptions
        ? requestIdleCallback(flush, lane.idleOptions)
        : requestIdleCallback(flush);
    }
  }

  /**
   * Drain a lane's coalesced mutations, or recover from its buffer overflow.
   * @param {Object} lane - Lane whose idle callback fired
   * @private
   */
  flushLane(lane) {
    const { overflowed, pending } = lane;
    this.resetLane(lane);

    if (this.stopped) {
      return;
    }

    if (overflowed) {
      this.reconcileTrackedMedia();
      this.onRescanNeeded();
      return;
    }

    this.processMutations(pending);
  }

  /**
   * @param {Object} lane - Lane to empty
   * @private
   */
  resetLane(lane) {
    lane.pending = [];
    lane.overflowed = false;
    lane.idleCallbackId = null;
  }

  /**
   * Reconcile already-tracked media after a mutation buffer overflow: remove
   * controllers for media that disconnected while updates were dropped, and
   * refresh visibility on media that remained connected.
   * @private
   */
  reconcileTrackedMedia() {
    const controllers = window.VSC.stateManager?.controllers;
    if (!controllers) {
      return;
    }

    for (const info of Array.from(controllers.values())) {
      const media = info.controller?.video || info.element;
      if (!media) {
        continue;
      }
      if (!media.isConnected) {
        this.onVideoRemoved(media);
      } else {
        this.recheckVideoElement(media);
      }
    }
  }

  /**
   * Process mutation events
   * @param {Array<MutationRecord>} mutations - Mutation records
   * @private
   */
  processMutations(mutations) {
    if (this.stopped) {
      return;
    }

    const visibilityTargets = new Set();
    const revealTargets = new Set();
    const recheckedMedia = new Set();

    for (const mutation of mutations) {
      if (this.stopped) {
        return;
      }
      if (mutation.type === 'childList') {
        this.processChildListMutation(mutation);
      } else if (mutation.type === 'attributes') {
        const target = mutation.target;
        if (mutation.attributeName === 'style' || mutation.attributeName === 'class') {
          visibilityTargets.add(target);
        }
        if (
          target.nodeName === 'APPLE-TV-PLUS-PLAYER' ||
          (mutation.attributeName === 'aria-hidden' &&
            target.getAttribute?.('aria-hidden') === 'false')
        ) {
          revealTargets.add(target);
        }
      }
    }

    for (const target of visibilityTargets) {
      if (this.stopped) {
        return;
      }
      this.handleVisibilityChanges(target, recheckedMedia);
    }

    for (const target of revealTargets) {
      if (this.stopped) {
        return;
      }
      this.processRevealTarget(target, recheckedMedia);
    }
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
   * Process a single attribute mutation through the unified batch path.
   * @param {MutationRecord} mutation - Mutation record
   * @private
   */
  processAttributeMutation(mutation) {
    if (mutation) {
      this.processMutations([mutation]);
    }
  }

  /**
   * Inspect videos inside a revealed element (its light subtree and open
   * shadow roots, including its own shadow root where Apple TV+ keeps its
   * <video>). Healthy connected controllers are refreshed in place rather than
   * torn down; missing or detached controller hosts are attached.
   * @param {Element} target - Revealed element or <apple-tv-plus-player>
   * @param {Set<HTMLMediaElement>} [recheckedMedia] - Media already rechecked this flush
   * @private
   */
  processRevealTarget(target, recheckedMedia = null) {
    if (!target || !target.isConnected) {
      return;
    }

    const isApplePlayer = target.nodeName === 'APPLE-TV-PLUS-PLAYER';
    const videoNodes = this.findVideosInSubtree(target);

    for (const node of videoNodes) {
      if (!node.vsc) {
        this.checkForVideoAndShadowRoot(node, node.parentNode || target, true);
        continue;
      }
      if (isApplePlayer) {
        continue;
      }
      if (node.vsc.div && !node.vsc.div.isConnected) {
        node.vsc.remove();
        node.vsc = null;
        this.checkForVideoAndShadowRoot(node, node.parentNode || target, true);
      } else if (!recheckedMedia || !recheckedMedia.has(node)) {
        recheckedMedia?.add(node);
        if (this.mediaObserver) {
          this.recheckVideoElement(node);
        } else {
          node.vsc.updateVisibility?.();
        }
      }
    }
  }

  /**
   * Collect <video> elements inside `target`, its light descendants, and any
   * open shadow roots below it (including `target.shadowRoot`).
   * @param {Element} target
   * @returns {Array<HTMLVideoElement>}
   * @private
   */
  findVideosInSubtree(target) {
    const videos = [];
    if (!target || target.nodeName === 'VSC-CONTROLLER') {
      return videos;
    }

    const pending = [target];
    if (target.shadowRoot) {
      this.observeShadowRoot(target.shadowRoot);
      pending.push(target.shadowRoot);
    }

    while (pending.length > 0) {
      const root = pending.pop();
      let element = root.nodeType === Node.ELEMENT_NODE ? root : root.firstElementChild;

      while (element) {
        const isOwn = element.nodeName === 'VSC-CONTROLLER';
        if (!isOwn) {
          if (element.tagName === 'VIDEO') {
            videos.push(element);
          }
          if (element !== target && element.shadowRoot) {
            this.observeShadowRoot(element.shadowRoot);
            pending.push(element.shadowRoot);
          }
        }
        if (!isOwn && element.firstElementChild) {
          element = element.firstElementChild;
          continue;
        }
        while (element && element !== root) {
          if (element.nextElementSibling) {
            element = element.nextElementSibling;
            break;
          }
          element = element.parentNode;
        }
        if (element === root) {
          element = null;
        }
      }
    }

    return videos;
  }

  /**
   * Handle visibility changes on elements that might contain videos
   * @param {Element} element - Element that had style/class changes
   * @param {Set<HTMLMediaElement>} [recheckedMedia] - Media already rechecked this flush
   * @private
   */
  handleVisibilityChanges(element, recheckedMedia = null) {
    if (!element || !element.isConnected) {
      return;
    }

    // If the element itself is a video
    if (
      element.tagName === 'VIDEO' ||
      (element.tagName === 'AUDIO' && this.config.settings.audioBoolean)
    ) {
      if (!recheckedMedia || !recheckedMedia.has(element)) {
        recheckedMedia?.add(element);
        this.recheckVideoElement(element);
      }
      return;
    }

    // Non-media leaf elements cannot contain light-DOM media.
    if (!element.firstElementChild || !element.querySelectorAll) {
      return;
    }

    // Check if element contains videos
    const audioEnabled = this.config.settings.audioBoolean;
    const mediaTagSelector = audioEnabled ? 'video,audio' : 'video';
    const videos = element.querySelectorAll(mediaTagSelector);

    videos.forEach((video) => {
      if (!recheckedMedia || !recheckedMedia.has(video)) {
        recheckedMedia?.add(video);
        this.recheckVideoElement(video);
      }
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
    // Never watch or descend into our own controller UI.
    if (node.nodeName === 'VSC-CONTROLLER') {
      return;
    }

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
    if (node.shadowRoot) {
      this.observeShadowRoot(node.shadowRoot);
      for (let child = node.shadowRoot.firstElementChild; child;) {
        const next = child.nextElementSibling;
        this.checkForVideoAndShadowRoot(child, child.parentNode || parent, added);
        child = next;
      }
    }

    for (let child = node.firstElementChild; child;) {
      const next = child.nextElementSibling;
      this.checkForVideoAndShadowRoot(child, child.parentNode || parent, added);
      child = next;
    }
  }

  /**
   * Watch a shadow root for media added to it later. Idempotent.
   * @param {ShadowRoot} shadowRoot - Shadow root to observe
   */
  observeShadowRoot(shadowRoot) {
    if (this.stopped || this.watchedShadowRoots.has(shadowRoot)) {
      return;
    }

    if (!this.shadowObserver) {
      this.shadowObserver = new MutationObserver((mutations) => {
        this.enqueueMutations(mutations, this.shadowLane);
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
   * if any upgraded element gained an open shadow root (or the tag was seen
   * inside a shadow root / frame), request a deep scan. Shadowless upgrades
   * (such as ShadyDOM/Polymer light-DOM components) skip the scan.
   * @param {Element} element - Element met by a scan or a mutation walk
   */
  awaitDefinition(element) {
    const name = element.localName;
    if (this.stopped || !name || !name.includes('-') || name.startsWith('vsc-')) {
      return;
    }

    const registry = element.ownerDocument?.defaultView?.customElements;
    if (!registry || registry.get(name)) {
      return;
    }

    const root = element.getRootNode?.();
    if (root && root !== document) {
      this.shadowAwaitedDefinitions.add(name);
    }

    if (this.awaitedDefinitions.has(name)) {
      return;
    }

    this.awaitedDefinitions.add(name);
    registry.whenDefined(name).then(
      () => {
        // stop() may have run while the definition was pending.
        if (!this.awaitedDefinitions.delete(name)) {
          return;
        }
        const sawInSubtree = this.shadowAwaitedDefinitions.delete(name);
        if (!sawInSubtree && !this.hasUpgradedShadowRoot(name)) {
          return;
        }
        window.VSC.logger.debug(`Custom element <${name}> defined, rescanning`);
        this.onRescanNeeded();
      },
      () => {
        // Hyphenated names that can never be custom elements (font-face,
        // annotation-xml, ...) reject. Nothing to wait for.
        this.shadowAwaitedDefinitions.delete(name);
      }
    );
  }

  /**
   * Whether any light-DOM instance of `name` gained an open shadow root on upgrade.
   * @param {string} name - Custom element localName
   * @returns {boolean}
   * @private
   */
  hasUpgradedShadowRoot(name) {
    const elements = document.getElementsByTagName(name);
    for (let i = 0; i < elements.length; i += 1) {
      if (elements[i].shadowRoot) {
        return true;
      }
    }
    return false;
  }

  /**
   * Stop observing and clean up. Final: nothing is watched, subscribed to or
   * processed afterwards, including batches delivered before this call.
   */
  stop() {
    this.stopped = true;

    for (const lane of [this.documentLane, this.shadowLane]) {
      if (lane.idleCallbackId !== null && typeof cancelIdleCallback === 'function') {
        cancelIdleCallback(lane.idleCallbackId);
      }
      this.resetLane(lane);
    }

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
    this.shadowAwaitedDefinitions.clear();

    window.VSC.logger.debug('Video mutation observer stopped');
  }
}

// Create singleton instance
window.VSC.VideoMutationObserver = VideoMutationObserver;

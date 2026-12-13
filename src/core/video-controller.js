/**
 * Video Controller class for managing individual video elements
 *
 */

window.VSC = window.VSC || {};

class VideoController {
  constructor(target, parent, config, actionHandler, shouldStartHidden = false) {
    // Return existing controller if already attached
    if (target.vsc) {
      return target.vsc;
    }

    this.video = target;
    this.parent = target.parentElement || parent;
    this.config = config;
    this.actionHandler = actionHandler;
    // Lifecycle decisions come from the document coordinator, which shares
    // desired authority while keeping conflict state keyed by media element.
    // Standalone construction only uses lifecycle reads, so a local fallback
    // remains safe for controller-only tests.
    this.arbitration =
      (actionHandler && actionHandler.eventManager && actionHandler.eventManager.arbitration) ||
      new window.VSC.SpeedArbitration(config, null);
    this.controlsManager = new window.VSC.ControlsManager(actionHandler, config);
    this.shouldStartHidden = shouldStartHidden;

    // Generate unique controller ID for badge tracking
    this.controllerId = this.generateControllerId(target);

    // Transient reset memory (not persisted, instance-specific)
    this.speedBeforeReset = null;
    this.positionBeforeJump = null;

    // Attach controller to video element first (needed for adjustSpeed)
    target.vsc = this;

    // Register with state manager immediately after controller is attached
    if (window.VSC.stateManager) {
      window.VSC.stateManager.registerController(this);
    } else {
      window.VSC.logger.error('StateManager not available during VideoController initialization');
    }

    // Native `ratechange` is non-composed and stops at a shadow boundary;
    // register capture observation on any enclosing shadow root BEFORE
    // initializeSpeed() writes playbackRate so the echo token is consumed.
    this.rateChangeRoot =
      this.actionHandler?.eventManager?.observeShadowRateChange?.(target.getRootNode?.()) || null;

    // Initialize speed
    this.initializeSpeed();

    // Create UI
    this.div = this.initializeControls();

    // Set up event handlers
    this.setupEventHandlers();

    // Set up mutation observer for src changes
    this.setupMutationObserver();

    window.VSC.logger.info('VideoController initialized for video element');
  }

  /**
   * Initialize video speed based on settings.
   *
   * Lifecycle writes execute WRITE + SYNC_UI only — never PERSIST (cell 6,
   * persistence purity I2): re-asserting existing authority must not
   * refresh it or leak an initialization value into storage.
   * @private
   */
  initializeSpeed() {
    // Defer until metadata is loaded — setting playbackRate before the player
    // has initialized can race with the site's own init sequence. Recompute
    // the target at execution time because another player may claim a newer
    // shared authority while this media is still loading.
    if (this.video.readyState < 1) {
      window.VSC.logger.debug('Deferring initializeSpeed until loadedmetadata');
      this.handleLoadedMetadata = () => {
        this.video.removeEventListener('loadedmetadata', this.handleLoadedMetadata);
        this.handleLoadedMetadata = null;
        this.applyLifecycleSpeed('loadedmetadata');
      };
      this.video.addEventListener('loadedmetadata', this.handleLoadedMetadata);
      return;
    }

    this.applyLifecycleSpeed('initializeSpeed');
  }

  /**
   * Execute a lifecycle write only while this controller remains attached.
   * @param {string} eventType
   * @private
   */
  applyLifecycleSpeed(eventType) {
    if (this.video.vsc !== this || !this.actionHandler) {
      return;
    }

    // Mark the (re)initialization moment before deciding whether to write:
    // sites commonly answer this phase with their own playbackRate = 1.0,
    // which must not read as a user's menu choice even when no restore was
    // needed (classifier MEDIA_INIT_GRACE_MS).
    if (eventType === 'initializeSpeed' || eventType === 'loadedmetadata') {
      this.arbitration.classifier?.observeMediaInit(this.video, performance.now());
    }

    const targetSpeed = this.arbitration.lifecycleTarget(this.video);
    if (targetSpeed === null) {
      window.VSC.logger.debug(
        `${eventType}: no authoritative target, leaving playbackRate=${this.video.playbackRate}`
      );
      return;
    }
    if (targetSpeed === this.video.playbackRate) {
      return;
    }

    window.VSC.logger.info(`${eventType}: restoring speed to ${targetSpeed}`);
    this.actionHandler.writeRate(this.video, targetSpeed);
    this.actionHandler.syncIndicator(this.video, targetSpeed);
  }

  /**
   * Initialize video controller UI
   * @returns {HTMLElement} Controller wrapper element
   * @private
   */
  initializeControls() {
    window.VSC.logger.debug('initializeControls Begin');

    const document = this.video.ownerDocument;
    const speed = window.VSC.Constants.formatSpeed(this.video.playbackRate);

    window.VSC.logger.debug(`Speed variable set to: ${speed}`);

    // Create custom element wrapper to avoid CSS conflicts
    const wrapper = document.createElement('vsc-controller');

    // Apply all CSS classes at once to prevent race condition flash
    const cssClasses = ['vsc-controller'];

    if (this.hasNoSource()) {
      cssClasses.push('vsc-nosource');
    }

    if (this.config.settings.startHidden || this.shouldStartHidden) {
      cssClasses.push('vsc-hidden');
      window.VSC.logger.debug('Starting controller hidden');
    }
    // When startHidden=false, use natural visibility (no special class needed)

    // Apply all classes at once to prevent visible flash
    wrapper.className = cssClasses.join(' ');

    // IMPORTANT: Wrapper gets z-index ONLY — no position, no top, no left.
    // Position is controlled by inject.css (default: absolute; site overrides: relative).
    // Adding inline position here would defeat CSS site overrides via specificity.
    wrapper.style.cssText = 'z-index: 9999999 !important;';

    // Resolve site-specific positioning up front so optional :host rules can
    // be included in the controller's own shadow stylesheet before insertion.
    const positioning = window.VSC.siteHandlerManager.getControllerPosition(
      this.parent,
      this.video
    );

    // Create shadow DOM with placeholder position (set after insertion)
    const shadow = window.VSC.ShadowDOMManager.createShadowDOM(wrapper, {
      top: '0px',
      left: '0px',
      speed: speed,
      opacity: this.config.settings.controllerOpacity,
      buttonSize: this.config.settings.controllerButtonSize,
      hostCSS: positioning.hostCSS,
    });

    // Set up control events
    this.controlsManager.setupControlEvents(shadow, this.video);

    // Store speed indicator reference
    this.speedIndicator = window.VSC.ShadowDOMManager.getSpeedIndicator(shadow);

    // Insert into DOM FIRST — position calculation needs the wrapper in the DOM
    this.insertIntoDOM(document, wrapper, positioning);

    // THEN compute position based on actual DOM state.
    // If a CSS override sets the wrapper to position:relative (e.g. YouTube, Netflix),
    // the inner controller stays at (0,0) and the CSS nudge handles placement.
    // Otherwise (wrapper is absolute), compute coordinates for generic sites.
    const computedPosition = getComputedStyle(wrapper).position;
    if (computedPosition !== 'relative') {
      const position = window.VSC.ShadowDOMManager.calculatePosition(this.video);
      const innerController = window.VSC.ShadowDOMManager.getController(shadow);
      innerController.style.top = position.top;
      innerController.style.left = position.left;
    }

    window.VSC.logger.debug('initializeControls End');
    return wrapper;
  }

  /**
   * Insert controller into DOM with site-specific positioning
   * @param {Document} document - Document object
   * @param {HTMLElement} wrapper - Wrapper element to insert
   * @param {Object} [resolvedPositioning] - Pre-resolved positioning info
   * @private
   */
  insertIntoDOM(document, wrapper, resolvedPositioning) {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(wrapper);

    // Get site-specific positioning information
    const positioning =
      resolvedPositioning ||
      window.VSC.siteHandlerManager.getControllerPosition(this.parent, this.video);

    switch (positioning.insertionMethod) {
      case 'beforeParent':
        positioning.insertionPoint.parentElement.insertBefore(fragment, positioning.insertionPoint);
        break;

      case 'afterParent':
        positioning.insertionPoint.parentElement.insertBefore(
          fragment,
          positioning.insertionPoint.nextSibling
        );
        break;

      case 'firstChild':
      default:
        positioning.insertionPoint.insertBefore(fragment, positioning.insertionPoint.firstChild);
        break;
    }

    window.VSC.logger.debug(`Controller inserted using ${positioning.insertionMethod} method`);
  }

  /**
   * Set up event handlers for media events
   * @private
   */
  setupEventHandlers() {
    const mediaEventAction = (event) => {
      this.applyLifecycleSpeed(event.type);
    };

    // Bind event handlers. Seek evidence is recorded before the readyState
    // restore guard so initialization-time seeks can explain a 1.0 reset.
    this.handlePlay = mediaEventAction.bind(this);
    this.handleSeekEvidence = (event) => {
      this.arbitration.classifier?.observeSeek(this.video, event.timeStamp);
    };
    // A user-driven seek also starts a fresh fight budget (#1617): per-seek
    // rate resets must not add up to a surrender across separate seeks.
    this.handleSeeking = (event) => {
      this.handleSeekEvidence(event);
      this.arbitration.onUserSeek(this.video, event.timeStamp);
    };
    this.handleSeek = (event) => {
      this.handleSeekEvidence(event);
      if (event.target.readyState < 2) {
        return;
      }
      mediaEventAction.call(this, event);
    };
    this.handleMediaInit = (event) => {
      this.syncSourceAvailability();
      this.arbitration.clearEchoTransaction(this.video);
      this.arbitration.classifier?.observeMediaInit(this.video, event.timeStamp);
    };
    // `emptied` is the only signal when a page unloads media by clearing the
    // source and calling load(): no `loadstart` follows, because nothing loads.
    this.handleEmptied = () => this.syncSourceAvailability();

    // `seeking` covers resets during an active seek; `seeked` refreshes the
    // evidence window after slow seeks while retaining its lifecycle restore.
    // `loadstart` marks a resource boundary on a reused element; ordinary MSE
    // representation switches need not emit it.
    this.video.addEventListener('play', this.handlePlay);
    this.video.addEventListener('seeking', this.handleSeeking);
    this.video.addEventListener('seeked', this.handleSeek);
    this.video.addEventListener('loadstart', this.handleMediaInit);
    this.video.addEventListener('emptied', this.handleEmptied);

    window.VSC.logger.debug(
      'Added media event handlers: play, seeking, seeked, loadstart, emptied'
    );
  }

  /**
   * Whether the element has nothing to play and nothing it could load.
   *
   * Asks what the element could load (src attribute, srcObject, <source>
   * children), not `currentSrc`: browsers keep `currentSrc` pointing at the
   * last resource after a page unloads it (removeAttribute('src') or src = '',
   * then load()), so it reports a source on an element that has none. Players
   * that keep a spent ad element next to the content element do exactly that.
   *
   * Media that already has data stays available whatever its attributes say:
   * removing `src` without load() leaves the old resource playing.
   * @returns {boolean}
   * @private
   */
  hasNoSource() {
    const video = this.video;
    if (video.readyState >= 2) {
      return false;
    }
    return !video.getAttribute('src') && !video.srcObject && !video.querySelector('source');
  }

  /**
   * Re-derive `vsc-nosource` from the element's current state. The class is
   * the final hide in the shadow CSS, so a speed-change flash cannot reveal
   * the controller of unloaded media.
   * @private
   */
  syncSourceAvailability() {
    this.div?.classList.toggle('vsc-nosource', this.hasNoSource());
  }

  /**
   * Set up mutation observer for src attribute changes
   * @private
   */
  setupMutationObserver() {
    this.targetObserver = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes' && mutation.attributeName === 'src') {
          window.VSC.logger.debug('Mutation of A/V element detected');
          this.syncSourceAvailability();
        }
      });
    });

    this.targetObserver.observe(this.video, {
      attributeFilter: ['src'],
    });
  }

  /**
   * Remove controller and clean up
   */
  remove() {
    window.VSC.logger.debug('Removing VideoController');

    // A detached controller must not be retained or mutated by a pending
    // visibility flash callback after its media/controller lifecycle ends.
    if (this.div?.flashTimer !== undefined) {
      clearTimeout(this.div.flashTimer);
      this.div.flashTimer = undefined;
    }

    // Remove DOM element
    if (this.div && this.div.parentNode) {
      this.div.remove();
    }

    // Remove event listeners
    if (this.handlePlay) {
      this.video.removeEventListener('play', this.handlePlay);
      this.handlePlay = null;
    }
    if (this.handleSeek) {
      this.video.removeEventListener('seeked', this.handleSeek);
      this.handleSeek = null;
    }
    if (this.handleSeeking) {
      this.video.removeEventListener('seeking', this.handleSeeking);
      this.handleSeeking = null;
    }
    this.handleSeekEvidence = null;
    if (this.handleMediaInit) {
      this.video.removeEventListener('loadstart', this.handleMediaInit);
      this.handleMediaInit = null;
    }
    if (this.handleEmptied) {
      this.video.removeEventListener('emptied', this.handleEmptied);
      this.handleEmptied = null;
    }
    if (this.handleLoadedMetadata) {
      this.video.removeEventListener('loadedmetadata', this.handleLoadedMetadata);
      this.handleLoadedMetadata = null;
    }

    // Disconnect mutation observer
    if (this.targetObserver) {
      this.targetObserver.disconnect();
    }

    // Remove from state manager
    if (window.VSC.stateManager) {
      window.VSC.stateManager.removeController(this.controllerId);
    }

    // Release per-media conflict/timer/echo state before detaching the
    // controller reference that EventManager uses to identify controlled media.
    this.actionHandler?.eventManager?.unobserveShadowRateChange?.(this.rateChangeRoot);
    this.rateChangeRoot = null;
    this.actionHandler?.eventManager?.arbitration?.release(this.video);

    // Remove reference from video element
    delete this.video.vsc;

    window.VSC.logger.debug('VideoController removed successfully');
  }

  /**
   * Generate unique controller ID for badge tracking
   * @param {HTMLElement} target - Video/audio element
   * @returns {string} Unique controller ID
   * @private
   */
  generateControllerId(target) {
    const timestamp = Date.now();
    const src = target.currentSrc || target.src || 'no-src';
    const tagName = target.tagName.toLowerCase();

    // Create a simple hash from src for uniqueness
    const srcHash = src.split('').reduce((hash, char) => {
      hash = (hash << 5) - hash + char.charCodeAt(0);
      return hash & hash; // Convert to 32-bit integer
    }, 0);

    const random = Math.floor(Math.random() * 1000);
    return `${tagName}-${Math.abs(srcHash)}-${timestamp}-${random}`;
  }

  /**
   * Check if the video element is currently visible
   * @returns {boolean} True if video is visible
   */
  isVideoVisible() {
    // Check if video is still connected to DOM
    if (!this.video.isConnected) {
      return false;
    }

    // Check computed style for visibility
    const style = window.getComputedStyle(this.video);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }

    // Check if video has reasonable dimensions
    const rect = this.video.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return false;
    }

    return true;
  }

  /**
   * Update controller visibility based on video visibility
   * Called when video visibility changes
   */
  updateVisibility() {
    const isVisible = this.isVideoVisible();
    const isCurrentlyHidden = this.div.classList.contains('vsc-hidden');

    // Special handling for audio elements - don't hide controllers for functional audio
    if (this.video.tagName === 'AUDIO') {
      // Preserve startHidden; otherwise audio support controls automatic visibility.
      if (!this.config.settings.audioBoolean && !isCurrentlyHidden) {
        this.div.classList.add('vsc-hidden');
        window.VSC.logger.debug('Hiding audio controller - audio support disabled');
      } else if (
        this.config.settings.audioBoolean &&
        isCurrentlyHidden &&
        !this.config.settings.startHidden
      ) {
        // Keep the automatic layer current beneath any explicit override.
        this.div.classList.remove('vsc-hidden');
        window.VSC.logger.debug('Showing audio controller - audio support enabled');
      }
      return;
    }

    // Original logic for video elements
    if (isVisible && isCurrentlyHidden && !this.config.settings.startHidden) {
      // Keep automatic visibility current beneath any explicit override.
      this.div.classList.remove('vsc-hidden');
      window.VSC.logger.debug('Showing controller - video became visible');
    } else if (!isVisible && !isCurrentlyHidden) {
      // Video became invisible and controller is visible
      this.div.classList.add('vsc-hidden');
      window.VSC.logger.debug('Hiding controller - video became invisible');
    }
  }
}

// Create singleton instance
window.VSC.VideoController = VideoController;

// Global variables available for both browser and testing

/**
 * Base class for site-specific handlers
 */

window.VSC = window.VSC || {};

class BaseSiteHandler {
  constructor() {
    this.hostname = location.hostname;
  }

  /**
   * Check if this handler applies to the current site
   * @returns {boolean} True if handler applies
   */
  static matches() {
    return false; // Override in subclasses
  }

  /**
   * Get the site-specific positioning for the controller
   * @param {HTMLElement} parent - Parent element
   * @param {HTMLElement} video - Video element
   * @returns {Object} Positioning information
   */
  getControllerPosition(parent, _video) {
    return {
      insertionPoint: parent,
      insertionMethod: 'firstChild', // 'firstChild', 'beforeParent', 'afterParent'
      targetParent: parent,
    };
  }

  /**
   * Declare site-specific intent-classifier rule activations.
   *
   * The classifier owns what each flag MEANS (signature rates, binding,
   * terminal handling); handlers only declare WHICH flags their site
   * activates, keeping hostname knowledge in one registry (matches()).
   * Return a frozen partial override of IntentClassifier.TARGET_RULES, or
   * null for the generic rules. Every activation must cite the issue that
   * motivated it (see CONTRIBUTING's classifier-heuristic rule).
   * @returns {Object|null} Partial rule flags, or null for generic rules
   */
  getClassifierRules() {
    return null;
  }

  /**
   * Handle site-specific speed change.
   * Called whenever the extension sets playback speed (user action, fight-back, etc.).
   * Override to sync with a site's custom player API.
   * @param {HTMLMediaElement} video - Video element
   * @param {number} speed - Target speed
   * @param {{silent?: boolean}} [_options] - `silent` marks a repeat correction
   *   that the page must not observe: set the video only, and do not call a
   *   player API that would announce the change.
   */
  handleSpeedChange(video, speed, _options) {
    video.playbackRate = speed;
  }

  /**
   * Handle site-specific seeking functionality
   * @param {HTMLMediaElement} video - Video element
   * @param {number} seekSeconds - Seconds to seek
   * @returns {boolean} True if handled, false for default behavior
   */
  handleSeek(video, seekSeconds) {
    // Default implementation - use standard seeking with bounds checking (original logic)
    if (video.currentTime !== undefined && video.duration) {
      const newTime = Math.max(0, Math.min(video.duration, video.currentTime + seekSeconds));
      video.currentTime = newTime;
    } else {
      // Fallback for videos without duration
      video.currentTime += seekSeconds;
    }
    return true;
  }

  /**
   * Handle site-specific initialization
   * @param {Document} document - Document object
   */
  initialize(_document) {
    window.VSC.logger.debug(`Initializing ${this.constructor.name} for ${this.hostname}`);
  }

  /**
   * Handle site-specific cleanup
   */
  cleanup() {
    window.VSC.logger.debug(`Cleaning up ${this.constructor.name}`);
  }

  /**
   * Check if video element should be ignored.
   *
   * Default policy ignores gif-like videos: muted looping videos with no
   * native controls (animated stickers/GIFs on Telegram, X, Imgur, etc.).
   * Subclasses that add site-specific exclusions should preserve this baseline
   * via `if (super.shouldIgnoreVideo(video)) return true;`; subclasses whose
   * real player uses `loop + muted` markup can return `false` before calling
   * `super.shouldIgnoreVideo(video)`.
   *
   * @param {HTMLMediaElement} video - Video element
   * @returns {boolean} True if video should be ignored
   */
  shouldIgnoreVideo(video) {
    if (video.tagName === 'VIDEO' && video.loop && video.muted && !video.controls) {
      window.VSC.logger.debug('Video ignored: gif-video pattern (loop + muted + no controls)');
      return true;
    }
    return false;
  }

  /**
   * Resolve a page gesture to exactly one controlled media element.
   *
   * Return null unless a site-specific player relationship is unambiguous.
   * EventManager retains unresolved gestures as document-level fallback
   * evidence, while a resolved gesture must never bless another player.
   * @param {Event} _event
   * @param {HTMLMediaElement[]} _mediaElements
   * @returns {HTMLMediaElement|null}
   */
  resolveGestureMedia(_event, _mediaElements) {
    return null;
  }

  /**
   * Whether an event operates the site's own speed control. Such an event is
   * strong evidence that the next rate change is the user's choice, so match
   * only controls that set the speed, never general player chrome.
   * @param {Event} _event - `click`, `input`, or `change`
   * @returns {boolean}
   */
  isNativeSpeedControlEvent(_event) {
    return false;
  }

  /**
   * Get site-specific CSS selectors for video containers
   * @returns {Array<string>} CSS selectors
   */
  getVideoContainerSelectors() {
    return [];
  }

  /**
   * Handle special video detection logic
   * @param {Document} document - Document object
   * @returns {Array<HTMLMediaElement>} Additional videos found
   */
  detectSpecialVideos(_document) {
    return [];
  }
}

// Create singleton instance
window.VSC.BaseSiteHandler = BaseSiteHandler;

/**
 * Media element observer for finding and tracking video/audio elements
 */

window.VSC = window.VSC || {};

// How much of the deep scan runs before the page gets a turn. It bounds the
// length of our own task, well inside one 16 ms frame; it is not a guess
// about when the page is ready. The clock is read every few elements because
// reading it per element would cost more than the walk itself.
const DEEP_SCAN_SLICE_MS = 4;
const DEEP_SCAN_CLOCK_INTERVAL = 64;

class MediaElementObserver {
  constructor(config, siteHandler) {
    this.config = config;
    this.siteHandler = siteHandler;
  }

  /**
   * Light-DOM scan: one native query, no shadow traversal. It gives ordinary
   * pages their controller without waiting for the deep scan.
   * @param {Document} document - Document to scan
   * @returns {Array<HTMLMediaElement>} Found media elements
   */
  scanForMediaLight(document) {
    const mediaElements = [];
    const audioEnabled = this.config.settings.audioBoolean;
    const mediaTagSelector = audioEnabled ? 'video,audio' : 'video';

    try {
      // Only do basic DOM query, no shadow DOM traversal
      const regularMedia = Array.from(document.querySelectorAll(mediaTagSelector));
      mediaElements.push(...regularMedia);

      // Find site-specific media elements (usually lightweight)
      const siteSpecificMedia = this.siteHandler.detectSpecialVideos(document);
      mediaElements.push(...siteSpecificMedia);

      // Filter out ignored videos
      const filteredMedia = mediaElements.filter((media) => {
        return !this.siteHandler.shouldIgnoreVideo(media);
      });

      window.VSC.logger.info(
        `Light scan found ${filteredMedia.length} media elements (${mediaElements.length} total, ${mediaElements.length - filteredMedia.length} filtered out)`
      );
      return filteredMedia;
    } catch (error) {
      window.VSC.logger.error(`Light media scan failed: ${error.message}`);
      return [];
    }
  }

  /**
   * Walk a document and every open shadow root below it, reporting what the
   * discovery contract needs (docs/media-discovery.md): media elements, shadow
   * roots to watch, and custom elements that may still gain a shadow root.
   *
   * Read-only, and linear in the number of elements. It must run inside
   * DomUtils.runInBackground(): the walk gives the page a turn whenever a
   * slice is used up, so even a very large document never produces a long
   * task. NodeIterator tolerates the DOM changing between slices; whatever
   * is added meanwhile reaches the mutation observer, which is already
   * running.
   *
   * @param {Document} document - Document to walk
   * @param {Object} report
   * @param {Function} report.onMedia - Called with each video/audio element
   * @param {Function} report.onShadowRoot - Called with each open shadow root
   * @param {Function} report.onCustomElement - Called with each hyphenated
   *   element that has no shadow root
   * @param {Function} [isActive] - Checked after each pause; false abandons the walk
   * @returns {Promise<boolean>} False when abandoned
   */
  async scanDeep(document, { onMedia, onShadowRoot, onCustomElement }, isActive = () => true) {
    const audioEnabled = this.config.settings.audioBoolean;
    const pending = [document];
    let visited = 0;
    let sliceStart = performance.now();

    const nextElement = (el, root) => {
      if (el.firstElementChild) {
        return el.firstElementChild;
      }
      for (let cur = el; cur && cur !== root; cur = cur.parentNode) {
        if (cur.nextElementSibling) {
          return cur.nextElementSibling;
        }
      }
      return null;
    };

    while (pending.length > 0) {
      const root = pending.pop();
      // Walk with direct element links and promote to a live NodeIterator only
      // if this root pauses mid-walk. Creating a NodeIterator per small shadow
      // root registers live iterators on Document until GC, slowing DOM removal.
      let iterator = null;
      let element = root.nodeType === Node.ELEMENT_NODE ? root : root.firstElementChild;

      while (element) {
        const name = element.localName;
        if (name === 'vsc-controller') {
          // Never watch our own controller's shadow root.
        } else if (name === 'video' || (name === 'audio' && audioEnabled)) {
          onMedia(element);
        } else if (element.shadowRoot) {
          onShadowRoot(element.shadowRoot);
          pending.push(element.shadowRoot);
        } else if (name === 'iframe') {
          const frameDocument = this.unmanagedFrameDocument(element);
          if (frameDocument) {
            pending.push(frameDocument);
          }
        } else if (name.includes('-')) {
          onCustomElement(element);
        }

        visited += 1;
        const next = iterator ? null : nextElement(element, root);
        if (
          (iterator || next) &&
          visited % DEEP_SCAN_CLOCK_INTERVAL === 0 &&
          performance.now() - sliceStart >= DEEP_SCAN_SLICE_MS
        ) {
          if (!iterator) {
            iterator = (root.ownerDocument || root).createNodeIterator(
              root,
              NodeFilter.SHOW_ELEMENT
            );
            for (let cur = iterator.nextNode(); cur && cur !== element;) {
              cur = iterator.nextNode();
            }
          }
          await window.VSC.DomUtils.yieldToPage();
          if (!isActive()) {
            return false;
          }
          sliceStart = performance.now();
          element = iterator.nextNode();
          continue;
        }

        element = iterator ? iterator.nextNode() : next;
      }

      if (pending.length > 0 && performance.now() - sliceStart >= DEEP_SCAN_SLICE_MS) {
        await window.VSC.DomUtils.yieldToPage();
        if (!isActive()) {
          return false;
        }
        sliceStart = performance.now();
      }
    }

    window.VSC.logger.debug(`Deep scan visited ${visited} elements`);
    return true;
  }

  /**
   * A same-origin frame's document, when no VSC instance runs inside it.
   * The content script is injected into every frame it can reach, and that
   * instance owns its own media. Frames it cannot reach (blob: documents, for
   * one) are still readable from here, so this document scans them.
   * @param {HTMLIFrameElement} frame
   * @returns {Document|null}
   * @private
   */
  unmanagedFrameDocument(frame) {
    try {
      return frame.contentWindow?.VSC_controller ? null : frame.contentDocument;
    } catch {
      // Cross-origin frame: not ours to read.
      return null;
    }
  }

  /**
   * Check if media element is valid for controller attachment
   * @param {HTMLMediaElement} media - Media element to check
   * @returns {boolean} True if valid
   */
  isValidMediaElement(media) {
    // Skip videos that are not in the DOM
    if (!media.isConnected) {
      window.VSC.logger.debug('Video not in DOM');
      return false;
    }

    // Skip audio elements when audio support is disabled
    if (media.tagName === 'AUDIO' && !this.config.settings.audioBoolean) {
      window.VSC.logger.debug('Audio element rejected - audioBoolean disabled');
      return false;
    }

    // A MediaStream source (webcam, WebRTC call, canvas capture, or a player
    // that decodes with WebCodecs and pipes frames through a stream) is live:
    // browsers silently ignore playbackRate and currentTime on it, with no
    // ratechange and no error. A controller there would show a speed the
    // media never plays at, so VSC stays off it (#1693).
    if (typeof MediaStream === 'function' && media.srcObject instanceof MediaStream) {
      window.VSC.logger.debug('Media rejected - MediaStream source ignores playbackRate');
      return false;
    }

    // Let site handler have final say on whether to ignore this video
    if (this.siteHandler.shouldIgnoreVideo(media)) {
      window.VSC.logger.debug('Video ignored by site handler');
      return false;
    }

    // Accept all connected media elements that pass site handler validation
    // Visibility and size will be handled by controller initialization
    return true;
  }

  /**
   * Check if media element should start with hidden controller
   * @param {HTMLMediaElement} media - Media element to check
   * @returns {boolean} True if controller should start hidden
   */
  shouldStartHidden(media) {
    // For audio elements, only hide controller if audio support is disabled
    // Audio players are often intentionally invisible but still functional
    if (media.tagName === 'AUDIO') {
      if (!this.config.settings.audioBoolean) {
        window.VSC.logger.debug('Audio controller hidden - audio support disabled');
        return true;
      }

      // Audio elements can be functional even when invisible
      // Only hide if the audio element is explicitly disabled or has no functionality
      if (media.disabled || media.style.pointerEvents === 'none') {
        window.VSC.logger.debug('Audio controller hidden - element disabled or no pointer events');
        return true;
      }

      // Keep audio controllers visible even for hidden audio elements
      window.VSC.logger.debug(
        'Audio controller will start visible (audio elements can be invisible but functional)'
      );
      return false;
    }

    // For video elements, check visibility - only hide controllers for truly invisible media elements
    const style = window.getComputedStyle(media);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      window.VSC.logger.debug('Video not visible, controller will start hidden');
      return true;
    }

    // All visible media elements get visible controllers regardless of size
    return false;
  }

  /**
   * Find the best parent element for controller positioning
   * @param {HTMLMediaElement} media - Media element
   * @returns {HTMLElement} Parent element for positioning
   */
  findControllerParent(media) {
    const positioning = this.siteHandler.getControllerPosition(media.parentElement, media);
    return positioning.targetParent || media.parentElement;
  }
}

// Create singleton instance
window.VSC.MediaElementObserver = MediaElementObserver;

/**
 * Control button interactions and event handling
 */

window.VSC = window.VSC || {};

class ControlsManager {
  constructor(actionHandler, config) {
    this.actionHandler = actionHandler;
    this.config = config;
  }

  /**
   * Set up control button event listeners
   * @param {ShadowRoot} shadow - Shadow root containing controls
   */
  setupControlEvents(shadow) {
    this.setupDragHandler(shadow);
    this.setupButtonHandlers(shadow);
    this.setupWheelHandler(shadow);
    this.setupClickPrevention(shadow);
  }

  /**
   * Set up drag and double-click-to-reset handlers for speed indicator
   * Uses pointer events for unified mouse + touch support
   * @param {ShadowRoot} shadow - Shadow root
   * @private
   */
  setupDragHandler(shadow) {
    const draggable = shadow.querySelector('.draggable');

    // Pointer-based drag (unified mouse + touch)
    draggable.addEventListener(
      'pointerdown',
      (e) => {
        this.actionHandler.runAction(e.target.dataset['action'], false, e);
        e.stopPropagation();
        e.preventDefault();
      },
      true
    );

    // Double-click / double-tap to reset speed
    draggable.addEventListener(
      'dblclick',
      (e) => {
        const resetTarget = this.config.getKeyBinding('reset') || 1.0;
        this.actionHandler.runAction('reset', resetTarget, e);
        e.stopPropagation();
        e.preventDefault();
      },
      true
    );
  }

  /**
   * Set up button click handlers
   * @param {ShadowRoot} shadow - Shadow root
   * @private
   */
  setupButtonHandlers(shadow) {
    shadow.querySelectorAll('button').forEach((button) => {
      // Click handler
      button.addEventListener(
        'click',
        (e) => {
          this.actionHandler.runAction(
            e.target.dataset['action'],
            this.config.getKeyBinding(e.target.dataset['action']),
            e
          );
          e.stopPropagation();
        },
        true
      );

      // Touch handler to prevent conflicts
      button.addEventListener(
        'touchstart',
        (e) => {
          e.stopPropagation();
        },
        true
      );
    });
  }

  /**
   * Mouse wheel over the controller, read as a shortcut input.
   *
   * The wheel is not wired to any action here. A notch becomes a code
   * (WheelUp / WheelDown) that is looked up in the same binding table as the
   * keyboard shortcuts and dispatched through runAction, exactly like a
   * controller button. With no wheel binding (the default) this listener does
   * nothing and the page scrolls as if the controller were not there.
   *
   * Ctrl+wheel is never a shortcut (browser zoom), so it never matches. Two
   * more filters decide whether a matched event is a deliberate notch, and
   * each leaves the event to the browser:
   * - Hover dwell: the pointer must have rested on the controller. On feeds the
   *   controller slides under a pointer that is only scrolling past (#1352).
   *   This is kept for opted-in users: scrolling past is never intent, and
   *   without it a feed scroll would stop dead on every playing video.
   * - Touchpad scrolling is a stream of small events, not notches (#1442).
   *
   * The listener stays on the controller. A wheel listener on the document
   * would suppress the legacy `mousewheel` event that some players use for
   * their own volume control (#1598).
   *
   * @param {ShadowRoot} shadow - Shadow root
   * @private
   */
  setupWheelHandler(shadow) {
    const controller = shadow.querySelector('#controller');

    const HOVER_DWELL_MS = 300;
    let hoverStart = 0;

    controller.addEventListener('mouseenter', (e) => {
      hoverStart = e.timeStamp;
    });

    controller.addEventListener('mouseleave', () => {
      hoverStart = 0;
    });

    controller.addEventListener(
      'wheel',
      (event) => {
        const binding = this.findWheelBinding(event);
        if (!binding) {
          return;
        }

        if (event.timeStamp - hoverStart < HOVER_DWELL_MS) {
          window.VSC.logger.debug('Wheel ignored: hover dwell threshold not met');
          return;
        }

        if (window.VSC.Constants.isTouchpadScroll(event)) {
          window.VSC.logger.debug('Wheel ignored: touchpad scroll');
          return;
        }

        // The notch is ours: it must not also scroll the page. This does not
        // depend on exclusiveKeys, which is about a site's own key handlers.
        event.preventDefault();

        // The event originates inside this controller's shadow root, so
        // runAction scopes the action to this controller's media.
        this.actionHandler.runAction(binding.action, binding.value, event);
      },
      { passive: false }
    );
  }

  /**
   * The binding for a wheel event, if the user created one.
   * @param {WheelEvent} event
   * @returns {Object|undefined}
   * @private
   */
  findWheelBinding(event) {
    const { wheelInputFromEvent, matchesWheelInput } = window.VSC.Constants;
    const input = wheelInputFromEvent(event);
    if (!input) {
      return undefined;
    }
    return this.config.settings.keyBindings.find((binding) => matchesWheelInput(binding, input));
  }

  /**
   * Set up click prevention for controller container
   * @param {ShadowRoot} shadow - Shadow root
   * @private
   */
  setupClickPrevention(shadow) {
    const controller = shadow.querySelector('#controller');

    // Prevent clicks from bubbling up to page
    controller.addEventListener('click', (e) => e.stopPropagation(), false);
    controller.addEventListener('mousedown', (e) => e.stopPropagation(), false);
  }
}

// Create singleton instance
window.VSC.ControlsManager = ControlsManager;

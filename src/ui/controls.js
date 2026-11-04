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
   * @param {HTMLVideoElement} video - Associated video element
   */
  setupControlEvents(shadow, video) {
    this.setupDragHandler(shadow, video);
    this.setupButtonHandlers(shadow, video);
    this.setupWheelHandler(shadow, video);
    this.setupClickPrevention(shadow);
  }

  /**
   * Set up drag and double-click-to-reset handlers for speed indicator
   * Uses pointer events for unified mouse + touch support
   * @param {ShadowRoot} shadow - Shadow root
   * @param {HTMLVideoElement} video - Associated video element
   * @private
   */
  setupDragHandler(shadow, video) {
    const dragHandles = [
      shadow.querySelector('.draggable'),
      this.config.settings.showRemainingTime ? shadow.querySelector('.vsc-remaining-time') : null,
    ].filter(Boolean);

    dragHandles.forEach((handle) => {
      // Ctrl+double-click restores the default position and forgets the saved one
      handle.addEventListener(
        'dblclick',
        (e) => {
          if (!e.ctrlKey) {
            return;
          }
          const controller = shadow.querySelector('#controller');
          const def = video?.vsc?.defaultPosition || { top: 0, left: 0 };
          controller.style.top = `${def.top}px`;
          controller.style.left = `${def.left}px`;
          this.config.saveControllerPosition?.(null);
          e.stopImmediatePropagation();
          e.stopPropagation();
          e.preventDefault();
        },
        true
      );

      // Pointer-based drag (unified mouse + touch)
      handle.addEventListener(
        'pointerdown',
        (e) => {
          this.actionHandler.runAction('drag', false, e);
          e.stopPropagation();
          e.preventDefault();
        },
        true
      );
    });

    const draggable = shadow.querySelector('.draggable');
    if (!draggable) {
      return;
    }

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
   * Arrow-pad mode: move the controller 1px per press (repeating while held)
   * and persist the position when the mode is closed.
   * @param {ShadowRoot} shadow - Shadow root
   * @param {HTMLVideoElement} video - Associated video element
   * @private
   */
  setupNudgeMode(shadow, video) {
    const controller = shadow.querySelector('#controller');
    const deltas = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    let repeatTimer = null;
    let repeatInterval = null;
    let pad = null;

    const stopRepeat = () => {
      clearTimeout(repeatTimer);
      clearInterval(repeatInterval);
      repeatTimer = repeatInterval = null;
    };

    const move = (dx, dy) => {
      controller.style.left = `${(parseInt(controller.style.left) || 0) + dx}px`;
      controller.style.top = `${(parseInt(controller.style.top) || 0) + dy}px`;
    };

    const close = () => {
      stopRepeat();
      pad?.remove();
      pad = null;
      const top = parseInt(controller.style.top) || 0;
      const left = parseInt(controller.style.left) || 0;
      const def = video?.vsc?.defaultPosition || { top: 0, left: 0 };
      const isDefault = top === def.top && left === def.left;
      this.config.saveControllerPosition?.(isDefault ? null : { top, left });
    };

    // The pad lives in its own fixed-position host on <body>, outside the
    // indicator, so the indicator keeps its collapsed size while being moved.
    const open = () => {
      if (pad) {
        return;
      }
      pad = document.createElement('vsc-nudge-pad');
      pad.style.cssText = 'all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;';
      const root = pad.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
        .pad {
          display: grid;
          grid-template-columns: repeat(3, 48px);
          grid-template-rows: repeat(3, 48px);
          grid-template-areas: "close up ." "left . right" ". down .";
          gap: 6px;
          padding: 8px;
          background: rgba(0, 0, 0, 0.75);
          border-radius: 10px;
        }
        button {
          font-size: 20px;
          border: 0;
          border-radius: 8px;
          background: white;
          color: black;
          cursor: pointer;
          touch-action: none;
          user-select: none;
        }
        button:active { background: #2196f3; color: white; }
      `;
      root.appendChild(style);
      const grid = document.createElement('div');
      grid.className = 'pad';
      [
        ['up', '▲'],
        ['left', '◀'],
        ['close', '×'],
        ['right', '▶'],
        ['down', '▼'],
      ].forEach(([kind, text]) => {
        const button = document.createElement('button');
        button.textContent = text;
        button.style.gridArea = kind;
        button.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          e.preventDefault();
          if (kind === 'close') {
            close();
            return;
          }
          const [dx, dy] = deltas[kind];
          move(dx, dy);
          stopRepeat();
          repeatTimer = setTimeout(() => {
            repeatInterval = setInterval(() => move(dx, dy), 40);
          }, 400);
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) =>
          button.addEventListener(type, stopRepeat)
        );
        grid.appendChild(button);
      });
      root.appendChild(grid);
      (controller.ownerDocument.body || controller.ownerDocument.documentElement).appendChild(pad);
    };

    return open;
  }


  /**
   * Set up button click handlers
   * @param {ShadowRoot} shadow - Shadow root
   * @param {HTMLVideoElement} video - Associated video element
   * @private
   */
  setupButtonHandlers(shadow, video) {
    const openNudgePad = this.setupNudgeMode(shadow, video);

    shadow.querySelectorAll('button[data-action]').forEach((button) => {
      // Click handler
      button.addEventListener(
        'click',
        (e) => {
          if (e.target.dataset['action'] === 'move') {
            openNudgePad();
            e.stopPropagation();
            return;
          }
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
   * Set up mouse wheel handler for speed control with touchpad filtering
   *
   * Cross-browser wheel event behavior:
   * - Chrome/Safari/Edge: ALL devices use DOM_DELTA_PIXEL (mouse wheels ~100px, touchpads ~1-15px)
   * - Firefox: Mouse wheels use DOM_DELTA_LINE, touchpads use DOM_DELTA_PIXEL
   *
   * Detection strategy: Use magnitude threshold in DOM_DELTA_PIXEL mode to distinguish
   * mouse wheels (±100px typical) from touchpads (±1-15px typical). Threshold of 50px
   * provides safety margin based on empirical browser testing.
   *
   * @param {ShadowRoot} shadow - Shadow root
   * @param {HTMLVideoElement} video - Video element
   * @private
   */
  setupWheelHandler(shadow, video) {
    const controller = shadow.querySelector('#controller');

    // Hover dwell gate: only allow wheel events after the cursor has rested on the
    // controller for HOVER_DWELL_MS. This prevents accidental speed changes when
    // scrolling through feed-based sites (Twitter, Reddit) where the cursor briefly
    // passes over the controller. See #1352.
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
        // Browsers expose trackpad pinch and Ctrl+wheel zoom as ctrl-modified wheel events.
        // Leave them untouched so browser zoom never becomes playback-speed intent.
        if (event.ctrlKey) {
          window.VSC.logger.debug('Browser zoom gesture ignored');
          return;
        }

        // Reject wheel events before hover dwell threshold is met
        if (event.timeStamp - hoverStart < HOVER_DWELL_MS) {
          window.VSC.logger.debug('Wheel ignored: hover dwell threshold not met');
          return;
        }

        // Detect and filter touchpad events to prevent interference during page scrolling
        if (event.deltaMode === event.DOM_DELTA_PIXEL) {
          // Chrome/Safari/Edge: Use magnitude to distinguish mouse wheel (>50px) from touchpad (<50px)
          const TOUCHPAD_THRESHOLD = 50;
          if (Math.abs(event.deltaY) < TOUCHPAD_THRESHOLD) {
            window.VSC.logger.debug(
              `Touchpad scroll detected (deltaY: ${event.deltaY}) - ignoring`
            );
            return;
          }
        }
        // Firefox: DOM_DELTA_LINE events are typically legitimate mouse wheels, allow them

        event.preventDefault();

        const delta = Math.sign(event.deltaY);
        const step = 0.1;
        const speedDelta = delta < 0 ? step : -step;

        this.actionHandler.adjustSpeed(video, speedDelta, { relative: true });

        window.VSC.logger.debug(
          `Wheel control: adjusting speed by ${speedDelta} (deltaMode: ${event.deltaMode}, deltaY: ${event.deltaY})`
        );
      },
      { passive: false }
    );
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

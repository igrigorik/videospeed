/**
 * New York Times-specific handler
 *
 * NYT's "betamax" player renders each <video> inside the open shadow root of
 * <nyt-betamax> as `<video muted loop playsinline>` with no native `controls`
 * attribute (it draws its own overlay). That matches BaseSiteHandler's default
 * gif-video filter, so shouldIgnoreVideo() accepts real NYT player videos
 * before falling through to super.shouldIgnoreVideo().
 *
 * Default placement inside `._video_*` also fails: `._video_*` is a 1x1 grid
 * with `pointer-events: none; overflow: hidden` behind slotted controls, and
 * `/video/watch` scrolls inside a `position: fixed` wrapper with no positioned
 * ancestor per card. Promoting insertion to `[data-testid="betamax-player"]`
 * (also NYT's fullscreen root) and anchoring `:host` in its 2/2 video grid cell
 * keeps the controller clickable above slotted controls, scrolling with feed
 * cards, and visible in fullscreen without touching NYT's shadow stylesheets.
 */

const NYT_PLAYER_HOST = 'nyt-betamax';
const NYT_PLAYER_CONTAINER_SELECTOR = '[data-testid="betamax-player"]';
const NYT_OVERLAY_CONTROLS_SELECTOR = 'nyt-betamax-overlay-controls';
const NYT_FEED_PLAYER_TESTID = 'feed-player';

const NYT_HOST_CSS = `
  :host {
    position: relative;
    display: block;
    grid-area: 2 / 2 / 2 / 2;
    place-self: start;
  }
`;

window.VSC = window.VSC || {};

class NYTimesHandler extends window.VSC.BaseSiteHandler {
  static matches() {
    return /(^|\.)nytimes\.com$/.test(location.hostname);
  }

  /**
   * Resolve a video's enclosing `<nyt-betamax>` host and `[data-testid="betamax-player"]`
   * container, or null when the element is not a Betamax player video.
   * @param {HTMLMediaElement} video
   * @returns {{host: Element, container: HTMLElement}|null}
   * @private
   */
  getBetamaxContext(video) {
    const host = video.getRootNode?.()?.host;
    if (host?.localName !== NYT_PLAYER_HOST) {
      return null;
    }
    const container = video.closest?.(NYT_PLAYER_CONTAINER_SELECTOR);
    return container ? { host, container } : null;
  }

  /**
   * Real NYT player videos look gif-like (`loop && muted && !controls`), while
   * cover-only promo thumbnails and loose looping videos on nytimes.com fall
   * through to BaseSiteHandler's default gif-video filter.
   * @param {HTMLMediaElement} video
   * @returns {boolean}
   */
  shouldIgnoreVideo(video) {
    const context = this.getBetamaxContext(video);
    if (
      context &&
      (context.host.dataset?.testid === NYT_FEED_PLAYER_TESTID ||
        Boolean(context.host.querySelector(NYT_OVERLAY_CONTROLS_SELECTOR)))
    ) {
      return false;
    }
    return super.shouldIgnoreVideo(video);
  }

  /**
   * Promote Betamax videos to `[data-testid="betamax-player"]` and anchor the
   * controller's `:host` in its 2/2 video grid cell. Non-betamax media (e.g.
   * light-DOM audio) and unexpected layouts fall back to default placement.
   * @param {HTMLElement} parent - Video's parent element
   * @param {HTMLMediaElement} video - Video element
   * @returns {Object} Positioning information
   */
  getControllerPosition(parent, video) {
    const context = this.getBetamaxContext(video);
    if (!context) {
      return super.getControllerPosition(parent, video);
    }

    return {
      insertionPoint: context.container,
      insertionMethod: 'firstChild',
      targetParent: context.container,
      hostCSS: NYT_HOST_CSS,
    };
  }
}

window.VSC.NYTimesHandler = NYTimesHandler;

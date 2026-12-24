# Media discovery contract

How VSC finds the `<video>` and `<audio>` elements it attaches controllers to. Changes here must say which rule or limit they affect.

## Rule

**Every open shadow root is watched from the moment it is known.** Discovery never waits for a guessed amount of time; each way media can appear has an event that reports it.

| How media appears                                           | Signal                                                                                                                                                                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| In the light DOM at startup                                 | Light scan: one `querySelectorAll`, so an ordinary page gets its controller first                                                                                                                       |
| Inside open shadow roots at startup                         | Deep scan, which always follows the light scan and starts watching every root it walks                                                                                                                  |
| Added to the light DOM later                                | Document `MutationObserver`; its walk of each added subtree also watches the shadow roots it meets                                                                                                      |
| Added later inside a watched shadow root                    | The shared shadow-root `MutationObserver`                                                                                                                                                               |
| A custom element is defined after it is already on the page | `customElements.whenDefined(name)`, then a deep scan when upgraded instances gained an open shadow root (or the tag was seen inside a shadow root / frame); shadowless light-DOM upgrades skip the scan |
| The page replaces its whole `<html>` element                | The document `MutationObserver` sees the new root, then a deep scan: the replacement arrives fully built in one record, so no later mutation reports what is inside it                                  |

React 18 replaces `<html>` this way when hydrating a whole document fails, and a controller VSC inserted before hydration is itself enough to cause that failure. The new root is handed to the deep scan rather than walked inline because it is the entire page.

A deep scan is idempotent. Media that already has a controller is skipped and watching a root twice is a no-op, so it can be repeated whenever a signal says shadow roots may have appeared. Requests that arrive during a walk are folded into one follow-up walk.

## Scheduling

- **Reading and writing are scheduled differently.** The deep scan only reads. Inserting a controller is a DOM mutation and waits for an idle period (`requestIdleCallback`), like every other attachment path, so it does not land in a page framework's post-load work.
- **Mutation delivery is coalesced and bounded.** The document observer and the shadow-root observer each keep at most one pending `requestIdleCallback`, in separate lanes so neither inherits the other's timing: document batches wait for a truly idle browser, shadow-root batches are bounded at 500 ms. While idle callbacks are suppressed (for example in a backgrounded or continuously active tab), each lane buffers at most `MAX_PENDING_MUTATIONS` (1,000) `MutationRecord`s; beyond that limit the buffer is dropped so detached DOM subtrees are not retained, and the pending idle callback recovers by reconciling tracked controllers and requesting a deep scan.
- **The deep scan runs as one background-priority task** (`scheduler.postTask`) and gives the page a turn after each slice. `scheduler.yield()` inside that task inherits the background priority; called on its own it would resume ahead of the page's queued tasks.
- **`DEEP_SCAN_SLICE_MS` (4 ms) bounds the length of our own task.** It keeps each slice well inside a 16 ms frame and is not an assumption about page timing. Each root starts with direct element-link traversal and promotes to a live `NodeIterator` only if it yields mid-walk, avoiding per-shadow-root iterator registration on `Document`.
- **Cost is linear in elements for the scan and in mutations for watching**, not in the number of watched roots. Measured in Chrome on synthetic pages: 15,000 elements with 1,000 shadow roots take about 6 ms; 750,000 elements with 50,000 roots finish in slices of at most 8 ms with no missed frame.

## Ownership

- Undefined custom elements are remembered by **name, never by element**. Most hyphenated tags on framework pages are never defined, and holding the elements would pin detached DOM.
- Watched roots are tracked in a `WeakSet` behind one shared observer; a removed root is not kept alive.
- VSC's own `<vsc-controller>` host is skipped by discovery and mutation walks so the extension never watches its own UI shadow root.
- A same-origin frame is walked from its parent only when no VSC instance runs inside it. The content script runs in every frame it can reach, and that instance owns its own media.

## Teardown

After `VideoMutationObserver.stop()` nothing is watched, subscribed to or processed. `stop()` cancels the pending idle callback and drops any buffered mutation records immediately, and the stop flag is also checked wherever watching or processing could resume.

## Known limits

- **Closed shadow roots** are invisible to page scripts and to VSC.
- **A shadow root attached later to an element that is already on the page and already defined** (or to a plain element such as a `div`) produces no observable event. Media inside it is found only if a later deep scan or mutation walk passes over it. Covering this would mean patching `Element.prototype.attachShadow` in the page, which VSC does not do.
- **Which media gets a controller** once found is a separate decision (`SiteHandlerManager.shouldIgnoreVideo`, `MediaElementObserver.isValidMediaElement`).
- **MediaStream-backed media never gets a controller.** Browsers silently ignore `playbackRate` and `currentTime` on a live `srcObject` stream, so speed and seek controls would be a lie. This covers webcam and WebRTC tiles and players that decode with WebCodecs and feed frames through a stream (Xiaohongshu, #1693). The check runs at attachment, after `loadeddata`; an element that switches to a stream after it already has a controller keeps it.

## Verification map

| Layer                 | What it checks                                                                                                                                                                | Command                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Deep scan             | Reporting of media, roots and undefined elements; slicing, abandonment, DOM changes between slices                                                                            | `npx vitest run tests/unit/observers/deep-scan.test.js`         |
| Watching, definitions | One shared shadow observer; coalesced and bounded idle queue; `whenDefined` subscriptions by name; rescan on a replaced `<html>`; nothing watched or processed after `stop()` | `npx vitest run tests/unit/observers/mutation-observer.test.js` |
| Orchestration         | Deep scan always follows the light scan; request folding; idle attachment; teardown                                                                                           | `npx vitest run tests/unit/content/inject.test.js`              |
| Scheduling            | Background priority, yield fallbacks                                                                                                                                          | `npx vitest run tests/unit/utils/background-scheduling.test.js` |
| Browser E2E           | The shadow-DOM and replaced-`<html>` rows of the table above in real Chrome, plus the late-`attachShadow` limit                                                               | `npm run build && node tests/e2e/run-e2e.js discovery`          |

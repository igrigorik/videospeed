# Release 0.12.0

## Breaking changes

- Mouse wheel scrolling over the controller is no longer bound to speed by default (#1689, #1296, #1352, #1646). To re-enable it—with any step size, action, or `Alt`/`Shift`/`Meta` modifier—open **Settings → Shortcuts**, click a shortcut's key field, and scroll up or down over it (`Ctrl`+wheel remains reserved for browser zoom).

## Controls and visibility

- Made the controller flash mean one thing: acknowledgement of a speed the user set via shortcuts or native player controls (#1687, #1625). With **Hide controller by default** enabled, changing speed now briefly flashes the controller to confirm the new rate while page loads and site-driven resets stay silent; pressing `V` to explicitly hide still silences flashes, and auto-hidden audio controllers now flash temporarily instead of staying pinned.
- Ignored VSC shortcuts while typing inside text fields hosted in open Shadow DOM roots, such as Bilibili comment boxes (#1669, #1614).
- Hid controllers for media elements the page has unloaded (such as spent pre-roll ads on Dailymotion) so dead controllers do not flash over active videos, and fixed visibility for `MediaStream` (`srcObject`) media (#1676, #1656).
- Fixed the options page Save button staying disabled after recording or clearing a shortcut (#1689).

## Playback

- Held playback speed above `2x` on players that asynchronously veto rate changes on a later task—such as Twitch and Amazon IVS players—by keeping repeat conflict corrections silent (#1660, #1651).
- Preserved playback speed across rapid user-driven seeks on players that reset speed to `1x` on every seek (such as ARD Mediathek, tagesschau, ZDF, and WDR) by giving each user seek a fresh conflict budget (#1675, #1617).

## Sites and media discovery

- Made the controller hoverable and clickable on Instagram Reels, feed, and posts by escaping its `z-index: 0` overlay stacking context (#1658, #1657).
- Attached clickable controllers to interactive New York Times (`<nyt-betamax>`) players—including fullscreen and `/video/watch` feeds—and fixed Shadow DOM `ratechange` tracking and controller click retargeting (#1653).
- Honored disabled site rules inside players embedded on a disabled page, including default-disabled sites like Imgur, Teams, and Meet (#1666, #1634).
- Replaced the one-second Shadow DOM fallback timer with event-driven media discovery that watches open shadow roots continuously, tracks late custom-element definitions, and rescans when a page replaces its `<html>` document element (#1661, #1665).
- Bounded the `MutationObserver` idle queue to prevent memory leaks on continuously mutating or background tabs (such as live dashboards), and dropped queued batches after teardown (#1682, #1678, #1668, #1664).

## Hardening and maintenance

- Fixed Windows contributor npm scripts (`build:release` now accepts `--release`), removed the unused `serve` script, and added a `windows-latest` CI job (#1674, #1620, #1621).
- Verified release zip archives in-process using Node's `zlib` instead of shelling out to `unzip` (#1690).
- Upgraded development dependencies (including Vitest 5, jsdom 31, and Puppeteer 26), cleared `minimatch` and `cross-spawn` audit advisories, and automated Dependabot merges after a 7-day wait (#1663, #1673, #1683).

**Credits:** @gitbyapp (#1636, #1637), @jay23606 (#1642, #1643), and @tgmeow (#1679).

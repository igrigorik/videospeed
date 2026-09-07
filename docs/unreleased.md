# Unreleased

## Fixes

- Synchronize YouTube's player playback rate when VSC changes speed, correcting
  delayed captions caused by the video running faster than YouTube's caption
  scheduler. This also repairs stale player state when VSC reasserts an unchanged
  media rate. Player lookup is scoped to the affected video's ancestor.
- Preserve VSC's requested media speed when YouTube's API is unavailable, throws,
  or clamps its supported range. Caption synchronization outside that range is
  best-effort (the tested player capped its internal rate at 4x).

## Arbitration contract

This changes the YouTube adapter for the existing `WRITE` effect, including
`USER_SET`, lifecycle reassertion, fight-back, and temporary-override restoration.
No transition-table cell, shared authority, classifier rule, or conflict budget
changes; the TLA+ state machine is unchanged. Already synchronized player state
does not trigger another API call.

Regression coverage includes the shared `ActionHandler.writeRate` path, granular
rates, player clamping, per-player isolation, unavailable APIs, and YouTube's
native player rate in the live E2E test.

# Magua Widget provenance

This package is a Magua-owned fork of `dsh-whale-widget@0.4.2`.

## Code

The host plugin (`lib/index.js`), accounting kernel (`lib/accounting.mjs`), client
widget (`assets/magua-widget.js`), and Cordis bundle declaration are derived from
the upstream MIT-licensed code. See `LICENSE` and `UPSTREAM.md`.

## Artwork and audio

No upstream artwork or audio is shipped in this package. The character is
Magua's own `MAGUA_MARK` line art; bubble images and audio cues are generated
specifically for Magua. Do not copy `dsh-whale-widget`'s `assets/**` or
`icon.png` into this package: those files are outside its MIT grant.

# livemusic

Linux-first live keys rig scaffolded in Rust.

Current status:
- native desktop shell with an Ableton-inspired fixed control desk
- layer-based patch model for sample-style, synth, and organ voices
- realtime-safe command ring and shared meter snapshot primitives
- offline audio rendering and verification with click, loudness, spectral, and stereo analysis
- device discovery for Linux audio/MIDI environments

Run:

```bash
cargo run -p app-shell
```

Test:

```bash
cargo test
```

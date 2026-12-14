# Security Policy

## Supported Versions

| Version | Supported          |
|---------|--------------------|
| 1.0.x   | :white_check_mark: |
| < 1.0   | :x:                |

Security fixes target the latest `1.0.x` release. Upgrade older installations to the latest supported release.

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, send an email to **kadhiravan226@gmail.com** with the details.

You should receive a response within 48 hours. If you don't, please follow up.

We appreciate your help in keeping nodewipe secure!

## Dependency advisory review

The December 3, 2026 dependency update resolves CVE-2026-111943 with
`rustls-webpki 0.103.17`, `webpki-roots 1.0.12`, and `webpki-root-certs 1.0.12`.
It also updates `rustix` to `1.1.6` and `tokio` to `1.54.1` for the soundness
advisories RUSTSEC-2026-0486 and RUSTSEC-2026-0386.

The following exceptions require review whenever dependency features or toolchains change.

The unreleased December 14, 2026 update raises the minimum and locked
`serde_json` version to `1.0.157`, addressing
[RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html)
and [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html).
The published v1.0.1 release predates this dependency fix.

| Advisory | Dependency path and assessment | Follow-up |
|---|---|---|
| RUSTSEC-2026-0620 | Locked `curve25519-dalek 4.1.3` belongs to the optional `self_update` signature dependency chain. `cargo tree -p nodewipe -e features` does not activate it. For this version the affected AVX-512 backend requires nightly Rust. CI and release builds use stable Rust. | Keep signatures disabled with the current dependency chain. Before enabling them, upgrade through the upstream dependency chain to a patched version or explicitly select the serial backend. The audit gate ignores only this advisory. |
| RUSTSEC-2026-0002 | `ratatui 0.29` brings `lru 0.12.5`. The affected mutable cache iterator is absent from ratatui's layout cache calls. | Reassess when updating ratatui or adding direct LRU usage. |
| RUSTSEC-2026-0253 | The same LRU cache uses `(Rect, Layout)` keys. Its affected `pop` operation and a panicking key destructor are absent from that layout cache path. | Upgrade with a compatible ratatui release and review any new cache operations. |
| RUSTSEC-2024-0429 | Tauri's Linux GTK/WebKit dependency chain requires `glib 0.18.5`. The affected `VariantStrIter` API has no direct callers in project code or the inspected Tauri, Wry, GTK, and Gio sources. This inspection does not establish whole-program unreachability. | Track Tauri's GTK dependency migration. Keep the warning visible. |
| RUSTSEC-2026-0543 | `trash 5` brings unmaintained `chrono`. This is a maintenance warning. | Track an upstream migration while preserving OS trash recovery. |
| RUSTSEC-2024-0436 | `ratatui 0.29` brings unmaintained `paste`. | Replace through a compatible ratatui upgrade. |
| RUSTSEC-2024-0370 | GTK/glib macros bring unmaintained `proc-macro-error`. | Track the upstream GTK/glib dependency migration. |

Run `cargo audit --no-yanked --ignore RUSTSEC-2026-0620` for the release gate.
Warnings remain visible. Run the audit without `--ignore` to inspect the full
lockfile findings. Lockfile advisories require checking the active target and
features before assigning runtime impact.

Primary advisory details are available in the [RustSec database](https://rustsec.org/advisories/).

## Cleanup safety and recovery

Workspace pruning accepts standard cache locations beneath the workspace.
Approve a custom cache location explicitly with `workspace --cache-root PATH`.
Repository settings alone cannot approve arbitrary directories for deletion.

Container pruning deletes reviewed object IDs after rechecking their eligibility.
Volume deletion requires `--volumes`, and named-volume deletion additionally
requires `--force-all`. BuildKit ID filtering requires Docker API 1.47 or later.
Individual object deletion responses do not supply reclaimed-byte totals, so the
reported byte count includes only daemon-confirmed build-cache reclamation.

Daemon shutdown verifies a recorded process identity. Restart daemons created by
older versions to generate the identity file before using the updated stop command.
Linux uses pidfds. Other platforms use their available process identity checks.

Cleanup previews show detection evidence, network requirements, and recovery
instructions. Permanent deletion creates no recovery backup. Preserve source
files and custom modifications before deleting generated artifacts.

For isolated CLI validation, `NODEWIPE_CONFIG_FILE`, `NODEWIPE_PINNED_FILE`, and
`NODEWIPE_IGNORE_FILE` select application state files without changing the user home.

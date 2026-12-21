# Contributing to nodewipe

Thank you for your interest in contributing to **nodewipe**!

## How to Contribute

1. **Fork the repository** and clone your fork:
   ```bash
   git clone https://github.com/YOUR_USERNAME/nodewipe.git
   cd nodewipe
   ```
2. **Create a feature** branch:
  ```bash
  git checkout -b feature/amazing-feature
  ```
3. **Make your changes and ensure the code** builds and tests pass:
  ```bash
  cargo test --workspace --locked
  cargo build --release --workspace --locked
  ```
4. **Commit your changes** using Conventional Commits:
  ```bash
  git commit -m "feat: add support for new artifact type"
  ```
5. **Push to your fork and submit a Pull Request**.


## Development Setup

- Core + CLI: Rust (latest stable)
- GUI: Rust + Node.js + Tauri prerequisites
- Format code: `cargo fmt --all`
- Lint code: `cargo clippy --workspace --all-targets --locked -- -D warnings`
- Run test suite: `cargo test --workspace --locked`

## Pull Request Guidelines

- Keep PRs focused on a single change
- Add tests for new features and bug fixes
- Run `cargo fmt --all --check` and `cargo clippy --workspace --all-targets --locked -- -D warnings` before submitting
- Update documentation when necessary
- Ensure the code follows Rust idioms

## Recover a partially completed release

Inspect the tagged release run and the public or draft release before retrying.
Use the existing tag for recovery of that version.

```bash
gh run view RUN_ID --repo KADHIRAVANEG/nodewipe
gh release view vVERSION --repo KADHIRAVANEG/nodewipe
gh run rerun RUN_ID --failed --repo KADHIRAVANEG/nodewipe
```

A macOS job that expires before receiving a runner can be retried after its
capacity error is confirmed. Successful jobs and their uploaded assets remain
available. The checksum stage downloads the assets, excludes prior checksum and
packaging archives, verifies attestations, and regenerates the manifests.

If the release is public and only a tap update failed, inspect that job's log.
For HTTP 403, resolve access to the separate Homebrew or Scoop repository before
retrying. Configure the repository secret `TAP_UPDATE_TOKEN` with content-write
access to both tap repositories. The repository-scoped workflow token does not grant that cross-repository
access. Generated manifests can also be copied from the verified release packaging
archive and committed to the relevant tap by an authorized maintainer.

The crates.io job uses `scripts/publish_crates.py` to check each workspace
package version before publication. It skips versions already present, publishes
missing packages in core-before-CLI order, and waits for registry visibility.
Registry errors other than a missing version stop publication. If visibility
times out, inspect the registry and rerun the failed job once it is reachable.
A yanked or mismatched version requires maintainer review.

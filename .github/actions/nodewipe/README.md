# nodewipe-action

Official GitHub Action for [nodewipe](https://github.com/KADHIRAVANEG/nodewipe) — fast CI/CD runner disk space recovery and artifact cache pruning across 25+ ecosystems.

GitHub Actions runners (especially standard 14GB Ubuntu runners) frequently exhaust available storage during heavy workflows (Docker builds, monorepos, Rust targets, Android SDK caches). `nodewipe-action` reclaims storage before, between, or after pipeline steps.

## Usage

```yaml
- name: Reclaim CI Runner Disk Space
  uses: KADHIRAVANEG/nodewipe/.github/actions/nodewipe@v1.0.1
  with:
    version: 'v1.0.1'
    path: '.'
    mode: 'delete'
    older-than: '24h'
```

### Free Up Space Before Docker Builds

```yaml
steps:
  - uses: actions/checkout@v4

  # Clean detected artifacts in the checked-out workspace
  - name: Free Disk Space
    uses: KADHIRAVANEG/nodewipe/.github/actions/nodewipe@v1.0.1
    with:
      version: 'v1.0.1'
      path: '.'
      mode: 'delete'

  - name: Build Docker Image
    run: docker build -t my-app .
```

### Dry-Run Analysis in CI

```yaml
- name: Analyze Artifact Disk Waste
  uses: KADHIRAVANEG/nodewipe/.github/actions/nodewipe@v1.0.1
  with:
    version: 'v1.0.1'
    path: '.'
    mode: 'dry-run'
```

## Inputs

| Input | Description | Default |
| :--- | :--- | :--- |
| `version` | Version of nodewipe to install (`v1.0.1` or `latest`) | `v1.0.0` |
| `path` | Path to directory to scan and clean | `.` |
| `mode` | Operation mode: `delete`, `dry-run`, or `dedupe` | `delete` |
| `older-than` | Filter artifacts older than duration (e.g. `24h`, `7d`) | `""` |
| `exclude-types`| Comma-separated artifact types to skip | `""` |
| `summary` | Output Markdown summary to GitHub Actions job summary | `true` |

The action at tag v1.0.1 defaults to downloading binary v1.0.0. Set
`version: v1.0.1` explicitly as shown above to select that release.

## Reading cleanup results

The `reclaimed-bytes` step output covers the current invocation. A dry run returns zero on success. On current `main`, a rejected preview fails the step and includes the skipped path and the CLI’s reason in the log. For example, a pinned artifact is identified by path so you can tell which selection blocked the preview.

In delete mode, the Action sums the installed CLI’s `freed_bytes` estimates. The accounting changes on `main` require a CLI built with those changes. The pinned v1.0.1 examples above use the older accounting behavior.

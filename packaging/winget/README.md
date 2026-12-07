# Winget package for nodewipe

The v1.0.1 manifest is prepared in the
[release packaging archive](https://github.com/KADHIRAVANEG/nodewipe/releases/download/v1.0.1/nodewipe-packaging.tar.gz).
Submission to microsoft/winget-pkgs remains pending. The manifest checked into
this directory still describes v1.0.0.

## Prepare a submission

Download and extract the release packaging archive. Use its
`packaging/winget/KADHIRAVANEG.nodewipe.yaml`, which contains the v1.0.1 asset
URL and verified SHA256.

Validate the extracted manifest on Windows:

```powershell
winget validate --manifest packaging/winget/KADHIRAVANEG.nodewipe.yaml
```

Submit using the current contribution process in
[microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs/blob/master/CONTRIBUTING.md).
Confirm the accepted registry version before announcing Winget availability.

## User installation

```powershell
winget install --id KADHIRAVANEG.nodewipe --exact
```

This installs the version accepted by the Winget registry. For v1.0.1 now,
use the GitHub release downloads or the published Scoop bucket.

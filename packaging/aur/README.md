# Publishing nodewipe to AUR

The AUR package is named `nodewipe`. It installs the prebuilt Linux x86_64
binary. Version 1.0.4-1 is public as of December 26, 2026, from commit `2505334`.

## Install or update

```bash
yay -S nodewipe
```

## Maintain the package

The commands below use Bash. Use the existing AUR checkout, or clone it once:

```bash
git clone ssh://aur@aur.archlinux.org/nodewipe.git
cd nodewipe
```

For each release, update `pkgver` and use the binary hash from that release's
`SHA256SUMS`. Verified manifests are also included in
`nodewipe-packaging.tar.gz` on the GitHub release.

```bash
makepkg --printsrcinfo > .SRCINFO
makepkg --verifysource
makepkg
git diff --check
git add PKGBUILD .SRCINFO
git commit -m "Update nodewipe to v1.0.4"
git push
```

For the existing checkout under this repository, its configured AUR remote may
be named `nodewipe`. Use `git push nodewipe master` in that case.
The SSH key must be registered with AUR and unlocked when pushing.

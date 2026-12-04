#!/usr/bin/env bash
# nodewipe installer
# Usage: curl -fsSL https://raw.githubusercontent.com/KADHIRAVANEG/nodewipe/main/install.sh | bash
set -euo pipefail

REPO="KADHIRAVANEG/nodewipe"
API_LATEST="https://api.github.com/repos/${REPO}/releases/latest"

info()  { printf "\033[1;34m==>\033[0m %s\n" "$1"; }
warn()  { printf "\033[1;33mwarn:\033[0m %s\n" "$1" >&2; }
error() { printf "\033[1;31merror:\033[0m %s\n" "$1" >&2; exit 1; }

detect_platform() {
  local os arch
  os="$(uname -s)"
  arch="$(uname -m)"

  case "$os" in
    Linux)  PLATFORM="linux" ;;
    Darwin) PLATFORM="macos" ;;
    *) error "Unsupported OS: $os. Windows users: download the .exe/.msi directly from the GitHub Releases page." ;;
  esac

  case "$arch" in
    x86_64|amd64) ARCH="x86_64" ;;
    arm64|aarch64) ARCH="aarch64" ;;
    *) error "Unsupported architecture: $arch" ;;
  esac

  if [ "$PLATFORM" = "macos" ] && [ "$ARCH" = "aarch64" ]; then
    CLI_ASSET="nodewipe-macos-aarch64"
  elif [ "$PLATFORM" = "macos" ]; then
    CLI_ASSET="nodewipe-macos-x86_64"
  elif [ "$PLATFORM" = "linux" ] && [ "$ARCH" = "x86_64" ]; then
    CLI_ASSET="nodewipe-linux-x86_64"
  elif [ "$PLATFORM" = "linux" ] && [ "$ARCH" = "aarch64" ]; then
    CLI_ASSET="nodewipe-linux-aarch64"
  else
    error "Prebuilt binary for $PLATFORM/$ARCH is not currently available. Please build from source using 'cargo build --release'."
  fi
}

# Finds the actual download URL for an asset matching a pattern (e.g. "*.AppImage"),
# since Tauri bundle filenames include the version number and aren't fixed.
find_asset_url() {
  local pattern="$1"
  printf '%s\n' "$RELEASE_JSON" \
    | grep '"browser_download_url"' \
    | cut -d '"' -f4 \
    | grep -i -E "$pattern" \
    | head -n1
}

prompt_user() {
  local prompt="$1"
  local default_val="$2"
  local reply=""

  if [ -t 0 ] && [ -t 1 ]; then
    read -rp "$prompt" reply || reply=""
  elif [ -t 1 ] && [ -r /dev/tty ]; then
    read -rp "$prompt" reply < /dev/tty || reply=""
  else
    reply=""
  fi

  if [ -z "$reply" ]; then
    printf "%s" "$default_val"
  else
    printf "%s" "$reply"
  fi
}

# ---------- CLI install ----------

choose_install_dir() {
  if [ "${SYSTEM_INSTALL:-0}" = "1" ]; then
    if [ -w /usr/local/bin ] 2>/dev/null; then
      INSTALL_DIR="/usr/local/bin"
      return
    fi
    if command -v sudo >/dev/null 2>&1; then
      INSTALL_DIR="/usr/local/bin"
      USE_SUDO=1
      return
    fi
  fi
  # Default to user-space ~/.local/bin (requires no root/sudo privileges and enables seamless self-updates)
  INSTALL_DIR="${XDG_BIN_HOME:-$HOME/.local/bin}"
  mkdir -p "$INSTALL_DIR"
}

# The manifest is always fetched beside the selected, versioned asset.
verified_download() {
  local url="$1" dest="$2" asset_name="${1##*/}" sums_file expected_sum actual_sum
  case "$url" in
    "https://github.com/${REPO}/releases/download/v"*/*) ;;
    *) error "Expected a versioned GitHub release URL" ;;
  esac
  sums_file="${dest}.SHA256SUMS"
  curl -fsSL "$url" -o "$dest" || error "Failed to download $asset_name"
  curl -fsSL "${url%/*}/SHA256SUMS" -o "$sums_file" || error "Release checksum manifest is required"
  expected_sum=$(awk -v asset="$asset_name" '
    NF == 2 { name=$2; sub(/^\*/, "", name); if (name == asset) { count++; hash=$1 } }
    END { if (count == 1 && length(hash) == 64 && hash !~ /[^0-9a-fA-F]/) print tolower(hash); else exit 1 }
  ' "$sums_file") || error "Expected one valid checksum entry for $asset_name"
  if command -v sha256sum >/dev/null 2>&1; then
    actual_sum=$(sha256sum "$dest" | awk '{print $1}')
  elif command -v shasum >/dev/null 2>&1; then
    actual_sum=$(shasum -a 256 "$dest" | awk '{print $1}')
  else
    error "Install sha256sum or shasum before installing nodewipe"
  fi
  [ "$expected_sum" = "$actual_sum" ] || error "SHA-256 integrity verification failed for $asset_name"
  rm -f "$sums_file"
  info "Verified SHA-256 checksum for $asset_name"
}

install_binary() (
  # A subshell confines the cleanup trap to this download.
  local url="$1" dest="$2" tmp_dir staged
  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' EXIT
  verified_download "$url" "$tmp_dir/binary"
  if [ "${USE_SUDO:-0}" = "1" ]; then
    staged=$(sudo mktemp "${dest}.XXXXXXXX")
    trap 'rm -rf "$tmp_dir"; sudo rm -f "$staged"' EXIT
    sudo install -m 755 "$tmp_dir/binary" "$staged"
    sudo mv -f "$staged" "$dest"
  else
    staged=$(mktemp "${dest}.XXXXXXXX")
    trap 'rm -rf "$tmp_dir"; rm -f "$staged"' EXIT
    install -m 755 "$tmp_dir/binary" "$staged"
    mv -f "$staged" "$dest"
  fi
)

ensure_on_path() {
  case ":$PATH:" in
    *":$INSTALL_DIR:"*) return ;;
  esac

  local rc=""
  case "${SHELL:-}" in
    */fish) rc="$HOME/.config/fish/config.fish" ;;
    */zsh)  rc="$HOME/.zshrc" ;;
    *)      rc="$HOME/.bashrc" ;;
  esac

  local line
  if [[ "$rc" == *fish ]]; then
    line="fish_add_path $INSTALL_DIR"
  else
    line="export PATH=\"$INSTALL_DIR:\$PATH\""
  fi

  if [ -f "$rc" ] && grep -qF "$INSTALL_DIR" "$rc" 2>/dev/null; then
    return # already added previously
  fi

  echo "$line" >> "$rc"
  info "Added $INSTALL_DIR to PATH in $rc (restart your shell, or run: source $rc)"
}

install_cli() {
  info "Detected platform: ${PLATFORM}/${ARCH}"
  choose_install_dir

  local url dest
  url="$(find_asset_url "/${CLI_ASSET}$")"
  [ -n "$url" ] || error "Could not find a release asset for $CLI_ASSET. Has v0.1.0+ been published yet?"
  dest="$INSTALL_DIR/nodewipe"

  info "Downloading CLI from $url"
  install_binary "$url" "$dest" "$CLI_ASSET"
  info "Installed CLI to $dest"

  # Install man page
  if [ -x "$dest" ]; then
    if [ "${USE_SUDO:-0}" = "1" ] && { [ -d /usr/local/share/man/man1 ] || [ -d /usr/share/man/man1 ]; }; then
      local sys_man="/usr/local/share/man/man1"
      sudo mkdir -p "$sys_man"
      "$dest" man 2>/dev/null | sudo tee "$sys_man/nodewipe.1" >/dev/null || true
      if command -v mandb >/dev/null 2>&1; then
        sudo mandb -u >/dev/null 2>&1 || true
      fi
    else
      local user_man="${XDG_DATA_HOME:-$HOME/.local/share}/man/man1"
      mkdir -p "$user_man"
      "$dest" man > "$user_man/nodewipe.1" 2>/dev/null || true
      if command -v mandb >/dev/null 2>&1; then
        mandb -u >/dev/null 2>&1 || true
      fi
    fi
    info "Installed man page (view with 'man nodewipe')"
  fi

  ensure_on_path
}

# ---------- GUI install ----------

install_gui_linux() {
  info "Fetching GUI AppImage..."
  local url dest
  local gui_arch="(amd64|x86_64)"
  if [ "$ARCH" = "aarch64" ]; then gui_arch="(arm64|aarch64)"; fi
  url="$(find_asset_url "_${gui_arch}\.AppImage$")"
  [ -n "$url" ] || { warn "No AppImage found in the latest release yet."; return; }

  dest="$INSTALL_DIR/nodewipe-gui.AppImage"
  install_binary "$url" "$dest"
  info "Installed GUI to $dest"

  # Desktop launcher entry so it shows up in the app menu like a normal app.
  local desktop_dir="$HOME/.local/share/applications"
  mkdir -p "$desktop_dir"
  cat > "$desktop_dir/nodewipe.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=nodewipe
Comment=Find and reclaim disk space from stray dev artifacts
Exec=$dest
Terminal=false
Categories=Utility;Development;
EOF
  info "Added application menu entry (nodewipe)"
}

install_gui_macos() (
  info "Fetching GUI .dmg..."
  local url tmp_dmg mount_point tmp_dir
  local gui_arch="(x64|x86_64)"
  if [ "$ARCH" = "aarch64" ]; then gui_arch="(arm64|aarch64)"; fi
  url="$(find_asset_url "_${gui_arch}\.dmg$")"
  [ -n "$url" ] || { warn "No .dmg found in the latest release yet."; return; }

  tmp_dir="$(mktemp -d)"
  mount_point=""
  trap 'if [ -n "$mount_point" ]; then hdiutil detach "$mount_point" >/dev/null || true; fi; rm -rf "$tmp_dir"' EXIT
  tmp_dmg="$tmp_dir/nodewipe.dmg"
  verified_download "$url" "$tmp_dmg"

  mount_point="$tmp_dir/mount"
  mkdir "$mount_point"
  hdiutil attach "$tmp_dmg" -nobrowse -mountpoint "$mount_point" >/dev/null
  local app_path
  local apps=("$mount_point"/*.app)
  if [ "${#apps[@]}" != "1" ] || [ ! -d "${apps[0]}" ]; then
    error "Expected one .app inside the dmg"
  fi
  app_path="${apps[0]}"

  cp -R "$app_path" /Applications/
  hdiutil detach "$mount_point" >/dev/null
  mount_point=""
  rm -f "$tmp_dmg"
  info "Installed GUI to /Applications/$(basename "$app_path")"
)

install_gui() {
  if [ "$PLATFORM" = "linux" ]; then
    install_gui_linux
  else
    install_gui_macos
  fi
}

main() {
  detect_platform
  RELEASE_JSON="$(curl -fsSL "$API_LATEST")"

  local choice=""
  for arg in "$@"; do
    case "$arg" in
      --cli) choice="1" ;;
      --gui|--all) choice="2" ;;
      -y|--yes) choice="1" ;;
      --system) SYSTEM_INSTALL=1 ;;
    esac
  done

  if [ -z "$choice" ]; then
    echo "nodewipe installer"
    echo "-------------------"
    echo "1) CLI only (terminal tool, smallest download)"
    echo "2) CLI + GUI (desktop app, installs both)"
    choice="$(prompt_user "Choose [1/2] (default: 1): " "1")"
  fi

  case "$choice" in
    1) install_cli ;;
    2)
      install_cli
      install_gui
      ;;
    *) error "Invalid choice: $choice" ;;
  esac

  echo
  info "Done. Run 'nodewipe' to start the interactive scanner."
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi

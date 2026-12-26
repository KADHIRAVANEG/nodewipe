/// Shared CLI definition — imported by both `main.rs` (for runtime parsing)
/// and `build.rs` (for compile-time completion/man-page generation).
///
/// Keep this file free of any runtime-only imports (`nodewipe_core`, `tui`,
/// etc.) so `build.rs` can include it without pulling in the whole crate.
use clap::{Parser, Subcommand, ValueEnum};
use std::path::PathBuf;

pub const BANNER: &str = r#"
 _   _           _    __        ___            
| \ | | ___   __| | __\ \      / (_)_ __   ___ 
|  \| |/ _ \ / _` |/ _ \ \ /\ / /| | '_ \ / _ \
| |\  | (_) | (_| |  __/\ V  V / | | |_) |  __/
|_| \_|\___/ \__,_|\___| \_/\_/  |_| .__/ \___|
                                   |_|         
"#;

#[derive(Parser)]
#[command(
    name = "nodewipe",
    version,
    about = "Find and reclaim disk space from stray dev-dependency and build-artifact directories",
    long_about = concat!(
        "nodewipe scans your filesystem for disposable build artifacts and dev-dependency\n",
        "directories (node_modules, Python venvs, Rust target/, Java build output, Go caches,\n",
        "and more) and helps you delete them safely.\n\n",
        "Run without arguments to launch the interactive TUI. Use subcommands for\n",
        "scriptable/headless operation.\n\n",
        "Use reclaim --json for a preview. Add --yes to execute cleanup and receive\n",
        "JSON results and errors. --dry-run always previews. Failed deletion attempts\n",
        "return a nonzero exit status. Plan apply reports failures separately from skips.\n\n",
        "Trash and snapshots report zero estimated savings. Compressed archives\n",
        "subtract retained backup space. Use nodewipe restore PATH to restore an archive.\n",
        "Restore refuses to overwrite an existing destination. OS trash is recovered\n",
        "through your operating system's trash facility."

    ),
    before_help = BANNER,
    after_help = "Full documentation: https://github.com/KADHIRAVANEG/nodewipe"
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Option<Command>,

    /// Directory to scan, e.g. `nodewipe ~` or `nodewipe /srv`.
    /// Takes priority over --root if both are given.
    #[arg(value_name = "PATH")]
    pub path: Option<PathBuf>,

    /// Root directory to scan (prefer the positional form above).
    #[arg(long, global = true, default_value = ".")]
    pub root: PathBuf,

    /// Emit machine-readable JSON instead of a human table.
    /// Safe for scripts and CI pipelines.
    #[arg(long, global = true)]
    pub json: bool,

    /// Comma-separated artifact types to skip.
    /// Valid values: node_modules, venv, pycache, pytest_cache, mypy_cache,
    /// ruff_cache, rust_target, maven_target, gradle_build, next_cache,
    /// turbo_cache, dist, go_mod_cache, go_build_cache, php_vendor,
    /// dotnet_bin, dotnet_obj, hf_cache, ollama_models, torch_cache, triton_cache,
    /// derived_data, swiftpm_build, cocoapods, gradle_cache, android_build_cache,
    /// playwright_browsers, cypress_cache, astro_cache, sveltekit_cache,
    /// nuxt_cache, docusaurus_cache, vite_cache, cmake_build, zig_cache,
    /// elixir_build, meson_build, pnpm_ignored.
    #[arg(long, global = true, value_delimiter = ',', value_name = "TYPES")]
    pub exclude_types: Vec<String>,

    /// Comma-separated artifact types to target exclusively (inverse of --exclude-types).
    /// When specified, only these artifact types will be scanned. Aliased as `--target`.
    #[arg(
        long,
        global = true,
        value_delimiter = ',',
        value_name = "TYPES",
        alias = "target"
    )]
    pub types: Vec<String>,

    /// Alias for --types.
    #[arg(long, global = true, value_delimiter = ',', value_name = "TYPES")]
    pub include_types: Vec<String>,

    /// Skip loading .nodewipeignore files.
    #[arg(long, global = true)]
    pub no_ignore_file: bool,

    /// Force single-threaded directory traversal (sequential fallback).
    #[arg(long, global = true)]
    pub serial: bool,

    /// Skip Git repository status inspection (branch, dirty status, merged check).
    #[arg(long, global = true)]
    pub no_git: bool,

    /// Cleanup profile to filter artifacts by cleanup intent (old-dependencies, build-outputs, large-models, safe-sweep).
    #[arg(long, global = true, value_enum)]
    pub profile: Option<ProfileArg>,

    /// Path to a custom artifact rules file (.nodewipe.toml).
    #[arg(long, global = true, value_name = "FILE")]
    pub rules: Option<PathBuf>,
}

#[derive(Subcommand)]
pub enum Command {
    /// Scan for disposable artifact directories (default if no subcommand given).
    ///
    /// Walks the target directory tree and lists every recognised build artifact
    /// or dev-dependency directory, with its size and last-modified age.
    Scan {
        /// Directory to scan, e.g. `nodewipe scan ~`.
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,

        /// Only show entries at least this many megabytes in size.
        /// Defaults to config.default_min_mb (or 0 if unset).
        #[arg(long, value_name = "MB")]
        min_mb: Option<u64>,

        /// Group output by monorepo/workspace root instead of a flat list.
        #[arg(long)]
        grouped: bool,

        /// Only show artifacts whose last modification is older than this,
        /// e.g. `30d`, `2w`, `6m`, `1y`.
        #[arg(long, value_name = "AGE")]
        older_than: Option<String>,

        /// Primary sort order for results.
        /// `size` shows biggest first; `age` shows oldest (most-abandoned) first.
        /// Defaults to config.default_sort (or `size` if unset).
        #[arg(long, value_enum)]
        sort: Option<SortKey>,

        /// Flag entire projects as likely-abandoned when their source files
        /// haven't been touched in this many days.
        #[arg(long, value_name = "DAYS")]
        stale_days: Option<u64>,

        /// Preset to filter artifacts by development ecosystem.
        #[arg(long, value_enum)]
        preset: Option<PresetArg>,

        /// Export scan results to a file (JSON, CSV, or HTML based on extension).
        #[arg(long, value_name = "FILE")]
        export: Option<PathBuf>,

        /// Output format for stdout (`table`, `json`, `csv`, or `html`).
        #[arg(long, value_enum)]
        format: Option<ScanFormat>,

        /// Save scan results as a baseline snapshot for future diff comparisons.
        #[arg(long, value_name = "FILE")]
        save_snapshot: Option<Option<PathBuf>>,
    },

    /// Generate a standalone, offline interactive HTML5 storage audit report.
    ///
    /// Scans the target directory and produces a self-contained HTML report with
    /// an ecosystem breakdown donut chart, staleness timeline, and searchable table.
    Report {
        /// Directory to scan and report on (defaults to current directory).
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,

        /// Output HTML file path (writes to stdout when omitted unless --open is set).
        #[arg(short, long, value_name = "FILE")]
        output: Option<PathBuf>,

        /// Open the generated HTML report in the system default web browser.
        #[arg(long)]
        open: bool,

        /// Only include artifacts at least this many megabytes in size.
        #[arg(long, value_name = "MB")]
        min_mb: Option<u64>,

        /// Only include artifacts whose last modification is older than this (e.g. `30d`).
        #[arg(long, value_name = "AGE")]
        older_than: Option<String>,

        /// Flag projects as stale when source files haven't been touched in this many days.
        #[arg(long, value_name = "DAYS")]
        stale_days: Option<u64>,

        /// Preset to filter artifacts by development ecosystem.
        #[arg(long, value_enum)]
        preset: Option<PresetArg>,
    },

    /// Delete one or more artifact directories.
    ///
    /// Requires --yes for non-interactive use. Use --dry-run to preview
    /// what would be deleted without making any changes.
    Delete {
        /// Paths to delete. Must be recognised artifact directories.
        #[arg(value_name = "PATH")]
        paths: Vec<PathBuf>,

        /// How to delete: trash (default, recoverable), archive (tar.gz backup),
        /// or permanent (unrecoverable).
        #[arg(long, value_enum)]
        mode: Option<DeleteModeArg>,

        /// Skip the confirmation prompt (required for non-interactive/CI use).
        #[arg(long)]
        yes: bool,

        /// Show what would be deleted without deleting anything.
        #[arg(long)]
        dry_run: bool,
    },

    /// Restore a .tar.gz backup created by `delete --mode archive`.
    Restore {
        /// Path to the -backup.tar.gz file to restore.
        #[arg(value_name = "ARCHIVE")]
        archive: PathBuf,
    },

    /// List every supported artifact type and its slug (for --exclude-types).
    Types,

    /// Launch the desktop GUI.
    ///
    /// Looks for a nodewipe-gui binary or AppImage installed alongside this CLI.
    Gui,

    /// Scan your system and show a breakdown of disk usage by ecosystem.
    ///
    /// Reports how many Rust target/ dirs, Python venvs, node_modules, etc.
    /// exist, how much space each ecosystem consumes in total, and which
    /// artifact in each category is the oldest (most likely abandoned).
    ///
    /// Example: nodewipe doctor ~
    Doctor {
        /// Directory to scan, e.g. `nodewipe doctor ~`.
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,

        /// Threshold size to trigger alert/notification, e.g. "20GB", "500MB", "10G".
        #[arg(long, value_name = "SIZE")]
        threshold: Option<String>,

        /// Send a desktop notification if reclaimable disk space exceeds the threshold.
        #[arg(long)]
        notify: bool,

        /// Install background service scheduler (systemd user timer on Linux, LaunchAgent on macOS).
        #[arg(long)]
        install_service: bool,

        /// Uninstall background service scheduler.
        #[arg(long)]
        uninstall_service: bool,
    },

    /// Show a dashboard of how much disk space you have freed over time.
    ///
    /// Reads ~/.local/share/nodewipe/history.json, which is written every
    /// time you run `nodewipe delete`. Shows a per-ecosystem breakdown and
    /// a bar chart of the last N days.
    Stats {
        /// How many past days to include in the bar chart.
        #[arg(long, default_value_t = 30)]
        days: u64,

        /// Unused positional (accepted for UX consistency with other subcommands).
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,
    },

    /// Generate shell completions for the given shell.
    ///
    /// Example: nodewipe completions bash > ~/.local/share/bash-completion/completions/nodewipe
    Completions {
        #[arg(value_enum)]
        shell: clap_complete::Shell,
    },

    /// Reinstall dependencies or rebuild a project using its detected toolchain.
    ///
    /// Detects package manager / compiler (e.g. `npm install`, `pnpm install`,
    /// `cargo build`, `python3 -m venv .venv`, `mvn package`, `gradle build`) and
    /// runs it in the target directory.
    Rebuild {
        /// Path to the artifact or project directory.
        #[arg(value_name = "PATH", default_value = ".")]
        path: PathBuf,
    },

    /// Deduplicate identical files across project directories using hardlinks or reflinks.
    ///
    /// Finds duplicate dependencies and assets across multiple projects and replaces
    /// them with Copy-on-Write reflinks or filesystem hardlinks, reclaiming storage
    /// without breaking any projects.
    Dedupe {
        /// Target directories to scan and deduplicate (defaults to current directory).
        #[arg(value_name = "PATHS")]
        paths: Vec<PathBuf>,

        /// Preview how much disk space would be reclaimed without modifying files.
        #[arg(long)]
        dry_run: bool,

        /// Minimum file size in bytes to consider for deduplication (default: 64).
        #[arg(long, default_value_t = 64)]
        min_size: u64,

        /// Allow hardlinks when Copy-on-Write (reflink) is unsupported by the filesystem.
        /// WARNING: Hardlinks cause subsequent in-place edits to affect all linked files.
        #[arg(long)]
        allow_hardlinks: bool,
    },

    /// Manage ignored directory patterns (.nodewipeignore).
    Ignore {
        #[command(subcommand)]
        command: IgnoreCommand,
    },

    /// Render or install the manual page for nodewipe.
    ///
    /// By default, views the man page or writes to stdout. Pass --install to
    /// automatically copy it to ~/.local/share/man/man1/nodewipe.1.
    Man {
        /// Install man page to user man directory (~/.local/share/man/man1/).
        #[arg(long)]
        install: bool,
    },

    /// View, locate, or initialize nodewipe configuration settings.
    Config {
        #[command(subcommand)]
        action: Option<ConfigAction>,
    },

    /// Check for and install the latest release of nodewipe.
    Update {
        /// Check for newer versions without downloading or installing.
        #[arg(long)]
        check: bool,

        /// Automatically proceed with installation without prompting.
        #[arg(short, long)]
        yes: bool,

        /// Force installation even if already on the latest version.
        #[arg(long)]
        force: bool,
    },

    /// Explain an artifact directory: why it matched, risk level, staleness, and rebuild recipe.
    Explain {
        /// Path to the artifact or project directory to inspect.
        #[arg(value_name = "PATH", default_value = ".")]
        path: PathBuf,
    },

    /// Manage pinned projects to protect them from cleanup and deletion.
    Pin {
        #[command(subcommand)]
        command: Option<PinCommand>,

        /// Path to pin directly without typing 'add' (e.g. `nodewipe pin .`).
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,
    },

    /// Target a specific amount of disk space to reclaim (e.g. `nodewipe reclaim 10GB`).
    ///
    /// Scans the target directory, ranks disposable artifacts by risk, staleness,
    /// and size, and proposes an optimal deletion set with an interactive confirmation preview.
    Reclaim {
        /// Amount of disk space to reclaim (e.g. "10GB", "500MB", "2G", "1.5GB").
        #[arg(value_name = "TARGET")]
        target: String,

        /// Directory to search for reclaimable artifacts (defaults to current directory).
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,

        /// How to delete: trash (default, recoverable), archive (tar.gz backup), or permanent.
        #[arg(long, value_enum)]
        mode: Option<DeleteModeArg>,

        /// Skip confirmation prompt and execute immediately.
        #[arg(short, long)]
        yes: bool,

        /// Preview the proposed cleanup plan without deleting anything.
        #[arg(long)]
        dry_run: bool,

        /// Prefer local compiler rebuilds (Low risk) over re-downloading dependencies.
        #[arg(long, default_value_t = true)]
        prefer_local_rebuild: bool,
    },

    /// Manage and run repeatable scan workflows / presets.
    Preset {
        #[command(subcommand)]
        command: Option<PresetCommand>,

        /// Name of a preset to run directly (e.g. `nodewipe preset work`).
        #[arg(value_name = "NAME")]
        name: Option<String>,
    },

    /// Inspect the internal storage layout and largest subdirectories of an artifact directory.
    Tree {
        /// Path to the artifact directory (e.g. `target/`, `node_modules/`).
        #[arg(value_name = "PATH", default_value = ".")]
        path: PathBuf,

        /// Maximum directory depth to inspect.
        #[arg(long, default_value_t = 2)]
        depth: usize,

        /// Maximum number of largest children to display per directory.
        #[arg(long, default_value_t = 10)]
        limit: usize,
    },

    /// Compare source modification, git commit, and artifact build timestamps to evaluate project staleness.
    Timeline {
        /// Path to the project or artifact directory.
        #[arg(value_name = "PATH", default_value = ".")]
        path: PathBuf,
    },

    /// Analyze monorepo workspaces and optionally prune stale computation/daemon caches.
    Workspace {
        /// Path to the monorepo root or child directory.
        #[arg(value_name = "PATH", default_value = ".")]
        path: PathBuf,

        /// Prune stale Turborepo, Nx, Gradle, and Bazel computation caches.
        #[arg(long)]
        prune_caches: bool,

        /// Explicitly approve a custom cache root for pruning (repeatable).
        #[arg(long = "cache-root", value_name = "PATH", requires = "prune_caches")]
        cache_roots: Vec<PathBuf>,

        /// Maximum cache age in days to retain when --prune-caches is set.
        #[arg(long, default_value_t = 14, value_name = "DAYS")]
        max_age: u64,

        /// Preview cache pruning without deleting any cache entries.
        #[arg(long)]
        dry_run: bool,

        /// Skip confirmation requirement when pruning caches without --dry-run.
        #[arg(short, long)]
        yes: bool,

        /// Include global user daemon caches (~/.gradle/caches, ~/.cache/bazel) when pruning.
        #[arg(long)]
        global_daemons: bool,
    },

    /// Manage, list, and prune .tar.gz and .snapshot backup archives.
    Backups {
        #[command(subcommand)]
        action: Option<BackupsAction>,

        /// Root directory to search for backups (defaults to current directory).
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,
    },

    /// Compare current dev artifact storage against a previous scan snapshot to detect drift and growth.
    Diff {
        /// Path to baseline snapshot file (defaults to ~/.local/share/nodewipe/last_scan.json).
        #[arg(value_name = "SNAPSHOT")]
        snapshot: Option<PathBuf>,

        /// Target directory to scan for comparison (defaults to current directory).
        #[arg(long, value_name = "PATH")]
        path: Option<PathBuf>,
    },

    /// Create, inspect, or execute declarative cleanup plans (TOML or JSON).
    Plan {
        #[command(subcommand)]
        action: PlanAction,
    },

    /// Manage, list, and test custom artifact rules (.nodewipe.toml) and the built-in ecosystem catalog.
    Rules {
        #[command(subcommand)]
        action: Option<RulesAction>,

        /// Path to custom rules file, directory, or target to test.
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,
    },

    /// Inspect and safely prune Docker, Podman, and Colima build caches, dangling layers, and anonymous volumes.
    Containers {
        #[command(subcommand)]
        action: Option<ContainersAction>,

        /// Filter to a specific container provider (`docker`, `podman`, `colima`).
        #[arg(long, global = false, value_enum)]
        provider: Option<ContainerProviderArg>,
    },

    /// Background real-time filesystem watcher and disk pressure alert service.
    Daemon {
        #[command(subcommand)]
        action: DaemonAction,
    },
}

#[derive(Subcommand, Debug, Clone, PartialEq)]
pub enum DaemonAction {
    /// Start the background watcher daemon.
    Start {
        /// Directories to watch for disposable build artifacts (defaults to current dir or home).
        #[arg(long = "watch-dir", value_name = "DIR")]
        watch_dirs: Vec<PathBuf>,

        /// Reclaimable artifact alert threshold (e.g. `25GB`, `500MB`).
        #[arg(long, value_name = "SIZE", default_value = "25GB")]
        threshold: String,

        /// Minimum free disk space percentage before alerting (e.g. `15.0`).
        #[arg(long, value_name = "PERCENT", default_value = "15.0")]
        min_free_percent: f64,

        /// Watcher evaluation interval in seconds.
        #[arg(long, value_name = "SECS", default_value = "30")]
        interval: u64,

        /// Automatically deduplicate identical build artifacts using CoW reflinks.
        #[arg(long)]
        auto_dedupe: bool,

        /// Run in foreground instead of detaching into the background.
        #[arg(long)]
        foreground: bool,
    },

    /// Stop any running nodewipe background daemon.
    Stop,

    /// Show current daemon status, watched paths, and health diagnostics.
    Status {
        /// Output status as JSON.
        #[arg(long)]
        json: bool,
    },

    /// Perform an immediate disk pressure diagnostic check on workspaces.
    Check {
        /// Directories to check.
        #[arg(long = "watch-dir", value_name = "DIR")]
        watch_dirs: Vec<PathBuf>,

        /// Reclaimable artifact alert threshold.
        #[arg(long, value_name = "SIZE", default_value = "25GB")]
        threshold: String,

        /// Minimum free disk space percentage.
        #[arg(long, value_name = "PERCENT", default_value = "15.0")]
        min_free_percent: f64,

        /// Send desktop notification if threshold exceeded.
        #[arg(long)]
        notify: bool,
    },

    /// Install or uninstall the background daemon as an OS-level service.
    Service {
        #[command(subcommand)]
        action: DaemonServiceAction,
    },
}

#[derive(Subcommand, Debug, Clone, PartialEq)]
pub enum DaemonServiceAction {
    /// Install background daemon systemd user service (Linux) or launchd LaunchAgent (macOS).
    Install {
        /// Directories to watch.
        #[arg(long = "watch-dir", value_name = "DIR")]
        watch_dirs: Vec<PathBuf>,

        /// Reclaimable artifact alert threshold.
        #[arg(long, value_name = "SIZE", default_value = "25GB")]
        threshold: String,

        /// Minimum free disk space percentage.
        #[arg(long, value_name = "PERCENT", default_value = "15.0")]
        min_free_percent: f64,

        /// Watcher evaluation interval in seconds.
        #[arg(long, value_name = "SECS", default_value = "30")]
        interval: u64,

        /// Automatically deduplicate identical build artifacts using CoW reflinks.
        #[arg(long)]
        auto_dedupe: bool,
    },

    /// Uninstall background daemon service.
    Uninstall,
}

#[derive(Subcommand, Debug, Clone, PartialEq, Eq)]
pub enum ContainersAction {
    /// Scan discovered Docker, Podman, and Colima sockets for reclaimable caches (default).
    Scan {
        /// Include unused tagged images and stopped containers.
        #[arg(long)]
        all: bool,

        /// Explicit Unix socket path to inspect.
        #[arg(long, value_name = "SOCKET")]
        socket: Option<String>,
    },
    /// Safely prune dangling BuildKit caches, untagged image layers, and anonymous volumes.
    Prune {
        /// Preview eligible container caches without mutating daemon state.
        #[arg(long)]
        dry_run: bool,

        /// Include unused tagged images and stopped containers.
        #[arg(long)]
        all: bool,

        /// Explicitly approve deletion of unattached anonymous volumes.
        #[arg(long)]
        volumes: bool,

        /// Allow pruning unattached named persistent volumes (requires --volumes).
        #[arg(long, requires = "volumes")]
        force_all: bool,

        /// Skip confirmation prompt for non-interactive pruning.
        #[arg(short, long)]
        yes: bool,

        /// Explicit Unix socket path to prune.
        #[arg(long, value_name = "SOCKET")]
        socket: Option<String>,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
pub enum ContainerProviderArg {
    Docker,
    Podman,
    Colima,
}

#[derive(Subcommand, Debug, Clone, PartialEq, Eq)]
pub enum RulesAction {
    /// List active custom rules and the built-in ecosystem catalog (default).
    List {
        /// Show only custom user-defined rules.
        #[arg(long)]
        custom_only: bool,

        /// Show only the built-in ecosystem catalog.
        #[arg(long)]
        builtin_only: bool,

        /// Filter rules or catalog by category or keyword.
        #[arg(long, value_name = "CATEGORY")]
        category: Option<String>,
    },

    /// Test a path against active rules and explain any match.
    Test {
        /// Path to the directory or artifact to test against rules.
        #[arg(value_name = "PATH")]
        path: PathBuf,
    },

    /// Validate syntax and security safety of a custom rules file (.nodewipe.toml).
    Check {
        /// Path to the custom rules file to check (defaults to discovering .nodewipe.toml).
        #[arg(value_name = "FILE")]
        file: Option<PathBuf>,
    },

    /// Scaffold a starter .nodewipe.toml configuration template.
    Init {
        /// Destination path for the generated template (default: .nodewipe.toml).
        #[arg(short, long, value_name = "PATH")]
        output: Option<PathBuf>,

        /// Overwrite file if it already exists.
        #[arg(short, long)]
        force: bool,
    },
}

#[derive(Subcommand, Debug, Clone, PartialEq, Eq)]
pub enum BackupsAction {
    /// List all discovered backups (default).
    List,
    /// Prune old backups according to retention criteria.
    Prune {
        /// Prune backups older than this duration (e.g. "14d", "30d").
        #[arg(long, value_name = "AGE")]
        older_than: Option<String>,

        /// Protect at least this many newest backups from deletion.
        #[arg(long, value_name = "N")]
        keep: Option<usize>,

        /// Preview backups that would be deleted without deleting them.
        #[arg(long)]
        dry_run: bool,

        /// Skip confirmation prompt.
        #[arg(short, long)]
        yes: bool,
    },
    /// Restore a specific backup archive.
    Restore {
        /// Path to the archive (.tar.gz or .snapshot) to restore.
        #[arg(value_name = "ARCHIVE")]
        archive: PathBuf,
    },
}

#[derive(Subcommand, Debug, Clone, PartialEq, Eq)]
pub enum PlanAction {
    /// Generate a reviewable cleanup plan document.
    Create {
        /// Output plan file path (e.g. `cleanup.toml` or `cleanup.json`).
        #[arg(short, long, value_name = "FILE")]
        output: PathBuf,

        /// Target directory to generate plan for (defaults to current directory).
        #[arg(value_name = "PATH")]
        path: Option<PathBuf>,

        /// Cleanup profile to filter artifacts by cleanup intent.
        #[arg(long, value_enum)]
        profile: Option<ProfileArg>,

        /// Target storage budget to reclaim (e.g. "10GB", "500MB"). Aliased as `--budget`.
        #[arg(long, alias = "budget", value_name = "SIZE")]
        reclaim_target: Option<String>,
    },
    /// Inspect an existing cleanup plan document.
    View {
        /// Path to the cleanup plan file.
        #[arg(value_name = "FILE")]
        file: PathBuf,
    },
    /// Execute an approved cleanup plan.
    Apply {
        /// Path to the cleanup plan file to execute.
        #[arg(value_name = "FILE")]
        file: PathBuf,

        /// Deletion mode: trash (default), archive, or permanent.
        #[arg(long, value_enum)]
        mode: Option<DeleteModeArg>,

        /// Preview execution without deleting.
        #[arg(long)]
        dry_run: bool,

        /// Skip confirmation prompt.
        #[arg(short, long)]
        yes: bool,
    },
}

#[derive(Subcommand, Debug, Clone, PartialEq, Eq)]
pub enum PresetCommand {
    /// Save a new repeatable scan workflow preset.
    Save {
        /// Unique name for the preset.
        #[arg(value_name = "NAME")]
        name: String,

        /// Scan path for this preset.
        #[arg(long, value_name = "PATH")]
        path: Option<PathBuf>,

        /// Cleanup profile to associate with this preset.
        #[arg(long, value_enum)]
        profile: Option<ProfileArg>,

        /// Comma-separated types to exclude.
        #[arg(long, value_delimiter = ',', value_name = "TYPES")]
        exclude_types: Vec<String>,

        /// Minimum directory size in megabytes.
        #[arg(long, value_name = "MB")]
        min_mb: Option<u64>,

        /// Age filter (e.g. "30d", "2m", "1y").
        #[arg(long, value_name = "AGE")]
        older_than: Option<String>,

        /// Sort order (size or age).
        #[arg(long, value_enum)]
        sort: Option<SortKey>,

        /// Optional description for this preset.
        #[arg(short, long)]
        description: Option<String>,
    },
    /// List all saved workflow presets.
    List,
    /// Run a saved workflow preset by name.
    Run {
        /// Name of the preset to run.
        #[arg(value_name = "NAME")]
        name: String,
    },
    /// Remove a saved workflow preset.
    Remove {
        /// Name of the preset to delete.
        #[arg(value_name = "NAME")]
        name: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
pub enum ProfileArg {
    /// Stale dependency directories (>60d) from inactive projects.
    OldDependencies,
    /// Compiler, bundler, and build outputs that rebuild locally.
    BuildOutputs,
    /// Large AI/ML model weights, checkpoints, and compiler caches.
    LargeModels,
    /// Zero-risk local artifacts with no network download requirements.
    SafeSweep,
}

#[derive(Subcommand, Debug, Clone, PartialEq, Eq)]
pub enum PinCommand {
    /// Pin a project directory to protect it from deletion.
    Add {
        /// Path to the project directory.
        #[arg(value_name = "PATH")]
        path: PathBuf,

        /// Optional reason or note for pinning this project.
        #[arg(short, long)]
        reason: Option<String>,
    },
    /// List all currently pinned projects.
    List,
    /// Unpin a project directory to allow cleanup.
    Remove {
        /// Path to the project directory to unpin.
        #[arg(value_name = "PATH")]
        path: PathBuf,
    },
}

#[derive(Subcommand, Debug, Clone, PartialEq, Eq)]
pub enum ConfigAction {
    /// Print the path to the configuration file (~/.config/nodewipe/config.toml).
    Path,
    /// Display current active configuration settings.
    Show,
    /// Initialize a default config.toml file if it does not already exist.
    Init,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
pub enum DeleteModeArg {
    /// Move to the OS trash (recoverable via your file manager).
    Trash,
    /// Create a .tar.gz backup, then delete.
    Archive,
    /// Delete immediately with no backup. Cannot be undone.
    Permanent,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
pub enum ScanFormat {
    /// Human-readable terminal table (default).
    Table,
    /// Machine-readable JSON output.
    Json,
    /// RFC 4180 CSV spreadsheet output.
    Csv,
    /// Standalone interactive HTML5 audit report.
    Html,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
pub enum SortKey {
    /// Sort by size, largest first (default).
    Size,
    /// Sort by last-modified date, oldest first.
    /// Surfaces the most abandoned artifacts at the top of the list.
    Age,
    /// Sort alphabetically by Git branch name.
    Git,
    /// Sort alphabetically by artifact ecosystem/kind label.
    Ecosystem,
    /// Sort alphabetically by path.
    Path,
}

#[derive(Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum PresetArg {
    /// JavaScript/TypeScript/Frontend ecosystems (node_modules, next, turbo, dist, astro, svelte, nuxt, vite, playwright, cypress).
    Node,
    /// Web frontend ecosystems (alias for node).
    Web,
    /// Frontend framework ecosystems (alias for node).
    Frontend,
    /// Python ecosystems (venv, __pycache__, pytest, mypy, ruff).
    Python,
    /// Rust/Cargo ecosystem (target).
    Rust,
    /// Java/JVM ecosystems (Maven target, Gradle build).
    Java,
    /// Go ecosystem (mod cache, build cache).
    Go,
    /// .NET ecosystem (bin, obj).
    Dotnet,
    /// AI & Machine Learning ecosystems (Hugging Face, Ollama, PyTorch, Triton).
    Ai,
    /// AI & Machine Learning ecosystems (alias for AI).
    Ml,
    /// Mobile & Apple development ecosystems (Xcode DerivedData, SwiftPM, CocoaPods, Gradle cache, Android cache).
    Mobile,
    /// Apple development ecosystem (alias for mobile).
    Apple,
    /// iOS development ecosystem (alias for mobile).
    Ios,
    /// Android development ecosystem (alias for mobile).
    Android,
    /// Systems and Native programming ecosystems (CMake, Ninja, Zig, Elixir, Meson, Rust).
    Systems,
    /// Native compiled ecosystems (alias for systems).
    Native,
    /// C/C++ compilation ecosystems (alias for systems).
    Cpp,
    /// C compilation ecosystems (alias for systems).
    C,
}

#[derive(Subcommand, Clone, Debug)]
pub enum IgnoreCommand {
    /// Add a directory path to ~/.nodewipeignore.
    Add {
        /// Directory path to ignore.
        #[arg(value_name = "PATH")]
        path: PathBuf,
    },
    /// List all currently configured ignore patterns.
    List,
    /// Remove an ignored pattern from ~/.nodewipeignore.
    Remove {
        /// Pattern to remove.
        #[arg(value_name = "PATTERN")]
        pattern: String,
    },
}

#[cfg(test)]
mod container_safety_tests {
    use super::*;

    #[test]
    fn persistent_volumes_require_explicit_volume_approval() {
        assert!(
            Cli::try_parse_from(["nodewipe", "containers", "prune", "--force-all", "--yes"])
                .is_err()
        );
        assert!(
            Cli::try_parse_from([
                "nodewipe",
                "containers",
                "prune",
                "--force-all",
                "--volumes",
                "--yes"
            ])
            .is_ok()
        );
    }
}

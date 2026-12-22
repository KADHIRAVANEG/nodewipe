const { invoke } = window.__TAURI__.core;

let flatEntries = [];
let groups = [];
let viewMode = "flat";
let sortKey = "size";
let sortDir = "desc";
let filterText = "";
const selected = new Set();
const collapsedGroups = new Set();
const excludedKinds = new Set();

const rootInput = document.getElementById("root-input");
const searchInput = document.getElementById("search-input");
const scanBtn = document.getElementById("scan-btn");
const resultsBody = document.getElementById("results-body");
const summary = document.getElementById("summary");
const freedTotal = document.getElementById("freed-total");
const trashBtn = document.getElementById("trash-btn");
const archiveBtn = document.getElementById("archive-btn");
const permanentBtn = document.getElementById("permanent-btn");
const selectAll = document.getElementById("select-all");
const spinner = document.getElementById("spinner");
const emptyState = document.getElementById("empty-state");
const resultsTable = document.getElementById("results");
const viewFlatBtn = document.getElementById("view-flat");
const viewGroupedBtn = document.getElementById("view-grouped");
const modalBackdrop = document.getElementById("modal-backdrop");
const modalBody = document.getElementById("modal-body");
const modalTitle = document.getElementById("modal-title");
const modalCancel = document.getElementById("modal-cancel");
const modalConfirm = document.getElementById("modal-confirm");
const toastStack = document.getElementById("toast-stack");
const typeChips = document.getElementById("type-chips");

// ── Tab switching ─────────────────────────────────────────────────────────────

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.querySelectorAll(".tab-btn").forEach(tab => tab.removeAttribute("aria-current"));
    btn.setAttribute("aria-current", "page");
    document.getElementById("page-title").textContent = {
      scan: "Workspace", doctor: "Environment", stats: "Activity",
    }[btn.dataset.tab];
    document.getElementById(`tab-${btn.dataset.tab}`).classList.remove("hidden");

    // Auto-load stats when switching to that tab.
    if (btn.dataset.tab === "stats") loadStats();
  });
});

function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderChips() {
  typeChips.innerHTML = "";
  Object.entries(KIND_LABELS).forEach(([kind, label]) => {
    const chip = document.createElement("button");
    chip.className = `chip ${excludedKinds.has(kind) ? "" : "active"}`;
    chip.textContent = label;
    chip.setAttribute("aria-pressed", String(!excludedKinds.has(kind)));
    chip.addEventListener("click", () => {
      if (excludedKinds.has(kind)) excludedKinds.delete(kind);
      else excludedKinds.add(kind);
      renderChips();
      render();
    });
    typeChips.appendChild(chip);
  });
}

function humanSize(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(2)} ${units[unit]}`;
}

const KIND_LABELS = {
  node_modules: "node_modules",
  python_venv: "Python venv",
  python_pycache: "__pycache__",
  python_pytest_cache: ".pytest_cache",
  python_mypy_cache: ".mypy_cache",
  python_ruff_cache: ".ruff_cache",
  rust_target: "Cargo target",
  java_maven_target: "Maven target",
  java_gradle_build: "Gradle build",
  go_mod_cache: "Go mod cache",
  go_build_cache: "Go build cache",
  php_vendor: "PHP vendor",
  dotnet_bin: ".NET bin/",
  dotnet_obj: ".NET obj/",
  next_cache: "Next.js cache",
  turbo_cache: "Turborepo cache",
  generic_dist: "dist/",
  hugging_face_cache: "HuggingFace cache",
  ollama_models: "Ollama models",
  torch_cache: "PyTorch cache",
  triton_cache: "Triton cache",
  xcode_derived_data: "Xcode DerivedData",
  swift_pm_build: "SwiftPM build",
  cocoapods: "CocoaPods",
  gradle_cache: "Gradle cache",
  android_build_cache: "Android build cache",
  playwright_browsers: "Playwright browsers",
  cypress_cache: "Cypress cache",
  astro_cache: "Astro cache",
  svelte_kit_cache: "SvelteKit cache",
  nuxt_cache: "Nuxt cache",
  docusaurus_cache: "Docusaurus cache",
  vite_cache: "Vite cache",
  cmake_build: "CMake / Ninja build",
  zig_cache: "Zig cache & build",
  elixir_build: "Elixir / Mix build",
  meson_build: "Meson build",
  pnpm_ignored: "pnpm .ignored",
  yarn_cache: "Yarn cache",
};

const KIND_BADGE_CLASS = {
  node_modules: "badge-npm",
  python_venv: "badge-pnpm",
  python_pycache: "badge-pnpm",
  python_pytest_cache: "badge-pnpm",
  python_mypy_cache: "badge-pnpm",
  python_ruff_cache: "badge-pnpm",
  rust_target: "badge-yarn",
  java_maven_target: "badge-unknown",
  java_gradle_build: "badge-unknown",
  go_mod_cache: "badge-yarn",
  go_build_cache: "badge-yarn",
  php_vendor: "badge-unknown",
  dotnet_bin: "badge-unknown",
  dotnet_obj: "badge-unknown",
  next_cache: "badge-npm",
  turbo_cache: "badge-npm",
  generic_dist: "badge-unknown",
  hugging_face_cache: "badge-pnpm",
  ollama_models: "badge-yarn",
  torch_cache: "badge-npm",
  triton_cache: "badge-unknown",
  xcode_derived_data: "badge-npm",
  swift_pm_build: "badge-yarn",
  cocoapods: "badge-pnpm",
  gradle_cache: "badge-unknown",
  android_build_cache: "badge-unknown",
  playwright_browsers: "badge-npm",
  cypress_cache: "badge-pnpm",
  astro_cache: "badge-yarn",
  svelte_kit_cache: "badge-pnpm",
  nuxt_cache: "badge-npm",
  docusaurus_cache: "badge-unknown",
  vite_cache: "badge-yarn",
  cmake_build: "badge-yarn",
  zig_cache: "badge-npm",
  elixir_build: "badge-pnpm",
  meson_build: "badge-unknown",
  pnpm_ignored: "badge-pnpm",
  yarn_cache: "badge-yarn",
};

const KIND_RISK_NOTES = {
  python_venv:
    "This is a Python virtual environment, not just a cache. If nothing has a requirements.txt/poetry.lock recording its exact packages, deleting it loses that environment for good — and if any running process, service, or script currently points at this venv's interpreter, it will break the moment this is gone.",
  hugging_face_cache:
    "This cache stores downloaded model weights (.safetensors, .bin). Deleting it requires re-downloading large multi-gigabyte models over the internet on next run.",
  ollama_models:
    "This directory contains local Ollama model blobs. Deleting it will require re-pulling models via 'ollama pull <model>'.",
  torch_cache:
    "This cache stores PyTorch model checkpoints and kernel cache. Deleting it requires re-downloading pretrained weights on next run.",
  yarn_cache:
    "This is Yarn's offline tarball cache. Deleting it frees significant disk space, but future yarn installs will re-download packages from the registry.",
};

function badgeFor(entry) {
  const label = KIND_LABELS[entry.kind] || entry.kind;
  const cls = KIND_BADGE_CLASS[entry.kind] || "badge-unknown";
  let html = `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
  if (entry.kind === "node_modules" && entry.package_manager) {
    html += ` <span class="group-meta">${escapeHtml(entry.package_manager)}</span>`;
  }
  return html;
}

function showToast(message, kind = "info") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  toastStack.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

// ── Scan tab ──────────────────────────────────────────────────────────────────

function allVisibleEntries() {
  if (viewMode === "flat") return filteredSorted(flatEntries);
  const out = [];
  for (const g of groups) {
    for (const e of g.entries) {
      if (matchesFilter(e)) out.push(e);
    }
  }
  return out;
}

function matchesFilter(entry) {
  if (excludedKinds.has(entry.kind)) return false;
  if (!filterText) return true;
  return entry.path.toLowerCase().includes(filterText.toLowerCase());
}

function filteredSorted(list) {
  const filtered = list.filter(matchesFilter);
  const dir = sortDir === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    if (sortKey === "size") return (a.size_bytes - b.size_bytes) * dir;
    if (sortKey === "pm") return (KIND_LABELS[a.kind] || a.kind).localeCompare(KIND_LABELS[b.kind] || b.kind) * dir;
    if (sortKey === "git") {
      const ga = a.git_status && a.git_status.branch ? a.git_status.branch : "";
      const gb = b.git_status && b.git_status.branch ? b.git_status.branch : "";
      return ga.localeCompare(gb) * dir;
    }
    return a.path.localeCompare(b.path) * dir;
  });
  return filtered;
}

function keyFor(entry) { return entry.path; }

function renderRow(entry, largestSize) {
  const row = document.createElement("tr");
  row.className = "entry-row";

  const checkCell = document.createElement("td");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = selected.has(keyFor(entry));
  checkbox.setAttribute("aria-label", `Select ${entry.path}`);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) selected.add(keyFor(entry));
    else selected.delete(keyFor(entry));
    updateButtons();
  });
  checkCell.appendChild(checkbox);

  const sizeCell = document.createElement("td");
  sizeCell.className = "size-cell";
  sizeCell.textContent = humanSize(entry.size_bytes);
  const track = document.createElement("span");
  track.className = "size-track";
  track.setAttribute("aria-hidden", "true");
  const fill = document.createElement("span");
  fill.className = "size-fill";
  fill.style.width = `${largestSize ? Math.max(1, entry.size_bytes / largestSize * 100) : 0}%`;
  track.appendChild(fill);
  sizeCell.appendChild(track);

  const pmCell = document.createElement("td");
  pmCell.innerHTML = badgeFor(entry);

  const gitCell = document.createElement("td");
  gitCell.className = "git-cell";
  if (entry.git_status && entry.git_status.branch) {
    let gitHtml = `<span class="git-branch">${escapeHtml(entry.git_status.branch)}</span>`;
    if (entry.git_status.is_dirty) {
      gitHtml += ` <span class="badge badge-dirty" title="Uncommitted local edits">*dirty</span>`;
    }
    if (entry.git_status.is_merged) {
      gitHtml += ` <span class="badge badge-merged" title="Branch is merged into main/master">merged</span>`;
    }
    gitCell.innerHTML = gitHtml;
  } else {
    gitCell.textContent = "—";
    gitCell.style.color = "var(--text-muted, #71717a)";
  }

  const pathCell = document.createElement("td");
  const separator = Math.max(entry.path.lastIndexOf("/"), entry.path.lastIndexOf("\\"));
  const name = document.createElement("span");
  name.className = "artifact-name";
  name.textContent = entry.path.slice(separator + 1) || entry.path;
  const parent = document.createElement("span");
  parent.className = "artifact-parent";
  parent.textContent = entry.path.slice(0, separator) || entry.path;
  pathCell.append(name, parent);
  pathCell.title = entry.path;
  pathCell.className = "path-cell";

  row.append(checkCell, pathCell, pmCell, gitCell, sizeCell);
  return row;
}

function render() {
  resultsBody.innerHTML = "";
  let total = 0;
  let shownCount = 0;
  const largestSize = allVisibleEntries().reduce((largest, entry) => Math.max(largest, entry.size_bytes), 0);

  if (viewMode === "flat") {
    const list = filteredSorted(flatEntries);
    shownCount = list.length;
    list.forEach((e) => {
      total += e.size_bytes;
      resultsBody.appendChild(renderRow(e, largestSize));
    });
  } else {
    groups.forEach((group, gIdx) => {
      const groupEntries = group.entries.filter(matchesFilter);
      if (groupEntries.length === 0) return;
      shownCount += groupEntries.length;
      const groupSize = groupEntries.reduce((s, e) => s + e.size_bytes, 0);
      total += groupSize;

      const headerRow = document.createElement("tr");
      headerRow.className = "group-header";
      const collapsed = collapsedGroups.has(gIdx);
      headerRow.innerHTML = `
        <td></td>
        <td colspan="4">
          <span class="group-toggle ${collapsed ? "collapsed" : ""}">▾</span>
          <span class="group-label">${escapeHtml(group.root)}</span>
          <span class="group-meta">${groupEntries.length} found · ${humanSize(groupSize)}</span>
        </td>
      `;
      headerRow.addEventListener("click", () => {
        if (collapsedGroups.has(gIdx)) collapsedGroups.delete(gIdx);
        else collapsedGroups.add(gIdx);
        render();
      });
      resultsBody.appendChild(headerRow);
      if (!collapsed) groupEntries.forEach((e) => resultsBody.appendChild(renderRow(e, largestSize)));
    });
  }

  summary.textContent = `${shownCount} artifacts, ${humanSize(total)} on disk`;
  emptyState.classList.toggle("hidden", shownCount !== 0);
  resultsTable.classList.toggle("hidden", shownCount === 0);

  const visible = allVisibleEntries();
  selectAll.checked = visible.length > 0 && visible.every((e) => selected.has(keyFor(e)));
  selectAll.indeterminate = !selectAll.checked && visible.some((e) => selected.has(keyFor(e)));

  updateButtons();
}

function updateButtons() {
  const visible = allVisibleEntries();
  const visiblePaths = new Set(visible.map(keyFor));
  for (const path of selected) {
    if (!visiblePaths.has(path)) {
      selected.delete(path);
    }
  }
  const hasSelection = selected.size > 0;
  const selectedBytes = visible.filter(entry => selected.has(keyFor(entry)))
    .reduce((total, entry) => total + entry.size_bytes, 0);
  document.getElementById("selection-summary").textContent = hasSelection
    ? `${selected.size} selected, ${humanSize(selectedBytes)}`
    : "Select artifacts to clean up";
  trashBtn.disabled = !hasSelection;
  archiveBtn.disabled = !hasSelection;
  permanentBtn.disabled = !hasSelection;
}

async function doScan() {
  const root = rootInput.value.trim();
  if (!root) { showToast("Enter a folder to scan.", "error"); return; }
  spinner.classList.remove("hidden");
  scanBtn.disabled = true;
  scanBtn.textContent = "Scanning…";
  document.getElementById("scan-status").textContent = "Scanning folder";
  try {
    const [flat, grouped] = await Promise.all([
      invoke("scan_command", { root }),
      invoke("scan_grouped_command", { root }),
    ]);
    flatEntries = flat;
    groups = grouped;
    selected.clear();
    collapsedGroups.clear();
    render();
    document.getElementById("scan-status").textContent = "Scan complete";
  } catch (e) {
    document.getElementById("scan-status").textContent = "Scan failed";
    showToast(`Scan failed: ${e}`, "error");
  } finally {
    spinner.classList.add("hidden");
    scanBtn.disabled = false;
    scanBtn.textContent = "Scan folder";
  }
}

function selectedEntryObjects() {
  const visible = allVisibleEntries();
  const visiblePaths = new Set(visible.map(keyFor));
  // Purge any hidden or filtered-out entries from the selection set
  for (const path of selected) {
    if (!visiblePaths.has(path)) {
      selected.delete(path);
    }
  }
  return visible.filter((e) => selected.has(keyFor(e)));
}

async function performDelete(mode, targets = selectedEntryObjects()) {
  if (targets.length === 0) return;

  const paths = targets.map((e) => e.path);
  const sizes = targets.map((e) => e.size_bytes);

  try {
    const results = await invoke("delete_command", { paths, mode, sizes });
    const failed = results.filter((r) => r.error);
    const freed = results.filter((r) => !r.error).reduce((sum, r) => sum + r.freed_bytes, 0);
    const succeededPaths = new Set(results.filter((r) => !r.error).map((r) => r.path));

    flatEntries = flatEntries.filter((e) => !succeededPaths.has(e.path));
    groups = groups
      .map((g) => ({ ...g, entries: g.entries.filter((e) => !succeededPaths.has(e.path)) }))
      .filter((g) => g.entries.length > 0);
    selected.clear();
    render();

    if (failed.length) {
      showToast(`Freed ${humanSize(freed)}, ${failed.length} failed`, "error");
    } else {
      showToast(`Freed ${humanSize(freed)}`, "success");
    }
    freedTotal.textContent = `Last action freed ${humanSize(freed)}`;
  } catch (e) {
    showToast(`Delete failed: ${e}`, "error");
  }
}

let pendingMode = null;
let pendingTargets = [];
let previewGeneration = 0;

async function requestDelete(mode) {
  const targets = selectedEntryObjects().map((entry) => ({ ...entry }));
  if (targets.length === 0) return;
  closeModal();
  const generation = previewGeneration;
  try {
    const guidance = await invoke("cleanup_preview_command", {
      paths: targets.map((entry) => entry.path), mode,
    });
    if (generation !== previewGeneration) return;
    pendingMode = mode;
    pendingTargets = targets;
    modalBody.textContent = guidance.map((lines) => lines.join("\n")).join("\n\n");
    modalBackdrop.dataset.mode = mode;
    modalTitle.textContent = {
      permanent: "Permanently delete artifacts?", trash: "Move artifacts to trash?",
      archive: "Archive selected artifacts?",
    }[mode];
    modalConfirm.textContent = {
      permanent: "Delete permanently", trash: "Move to trash", archive: "Archive then delete",
    }[mode];
    modalBackdrop.classList.remove("hidden");
    modalCancel.focus();
  } catch (error) {
    if (generation === previewGeneration) showToast(`Cannot delete selection: ${error}`, "error");
  }
}

function closeModal() {
  previewGeneration += 1;
  modalBackdrop.classList.add("hidden");
  pendingMode = null;
  pendingTargets = [];
}

// ── Doctor tab ────────────────────────────────────────────────────────────────

async function runDoctor() {
  const root = rootInput.value.trim();
  if (!root) { showToast("Enter a folder in the header first.", "error"); return; }

  const doctorSpinner = document.getElementById("doctor-spinner");
  const doctorContent = document.getElementById("doctor-content");
  const doctorEmpty = document.getElementById("doctor-empty");

  doctorSpinner.classList.remove("hidden");
  doctorContent.classList.add("hidden");
  doctorEmpty.classList.add("hidden");

  try {
    const report = await invoke("doctor_command", { root });

    document.getElementById("doctor-total").innerHTML =
      `<strong>Total reclaimable:</strong> ${humanSize(report.total_bytes)} across ${report.total_count} artifact directories`;

    const body = document.getElementById("doctor-body");
    body.innerHTML = "";
    for (const eco of report.ecosystems) {
      const oldest = eco.oldest_days != null ? `${eco.oldest_days}d` : "—";
      const oldestPath = eco.oldest_path
        ? `<span title="${escapeHtml(eco.oldest_path)}">${escapeHtml(truncatePath(eco.oldest_path, 40))}</span>`
        : "—";
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><span class="badge badge-unknown">${escapeHtml(eco.label)}</span></td>
        <td>${eco.count}</td>
        <td>${humanSize(eco.total_bytes)}</td>
        <td>${oldest}</td>
        <td class="path-cell">${oldestPath}</td>
      `;
      body.appendChild(tr);
    }

    // Top 5 biggest
    const allBiggest = report.ecosystems.flatMap((e) => e.biggest);
    allBiggest.sort((a, b) => b.size_bytes - a.size_bytes);
    const top5 = allBiggest.slice(0, 5);
    const biggestDiv = document.getElementById("doctor-biggest");
    if (top5.length > 0) {
      biggestDiv.innerHTML = `<h3>Top space consumers</h3>` +
        top5.map((b) => {
          const age = b.age_days != null ? `${b.age_days}d ago` : "unknown age";
          return `<div class="doctor-biggest-row">
            <span class="size-cell">${humanSize(b.size_bytes)}</span>
            <span class="group-meta">${age}</span>
            <span class="path-cell" title="${escapeHtml(b.path)}">${escapeHtml(truncatePath(b.path, 60))}</span>
          </div>`;
        }).join("");
    } else {
      biggestDiv.innerHTML = "";
    }

    doctorContent.classList.remove("hidden");
  } catch (e) {
    showToast(`Doctor failed: ${e}`, "error");
    doctorEmpty.classList.remove("hidden");
  } finally {
    doctorSpinner.classList.add("hidden");
  }
}

// ── Analytics tab ─────────────────────────────────────────────────────────────

let cachedStatsData = null;
let activePeriod = "daily";

function renderTimeseriesSvg(points, labelKey) {
  const chartDiv = document.getElementById("stats-chart");
  if (!points || points.length === 0) {
    chartDiv.innerHTML = "<p class='restore-empty'>No cleanups recorded for this period.</p>";
    return;
  }

  const maxBytes = Math.max(...points.map((p) => p.bytes_freed), 1);
  const width = Math.max(460, points.length * 36);
  const height = 180;
  const padLeft = 10;
  const padRight = 10;
  const padTop = 18;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const barGap = 6;
  const barW = Math.max(8, Math.floor(plotW / points.length) - barGap);

  const gridLines = [0.25, 0.5, 0.75, 1.0].map((frac) => {
    const y = Math.round(padTop + plotH * (1 - frac));
    return `<line class="svg-grid-line" x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" />`;
  }).join("");

  const bars = points.map((p, idx) => {
    const ratio = p.bytes_freed / maxBytes;
    const barH = Math.max(4, Math.round(ratio * plotH));
    const x = Math.round(padLeft + idx * (barW + barGap));
    const y = Math.round(padTop + plotH - barH);
    const rawLabel = String(p[labelKey] || "");
    const shortLabel = rawLabel.length > 7 ? rawLabel.slice(5) : rawLabel;
    const showTick = points.length <= 12 || idx % Math.ceil(points.length / 8) === 0;
    const tick = showTick
      ? `<text class="svg-axis-label" x="${x + Math.floor(barW / 2)}" y="${height - 6}" text-anchor="middle">${escapeHtml(shortLabel)}</text>`
      : "";
    return `
      <rect class="svg-bar-rect" x="${x}" y="${y}" width="${barW}" height="${barH}" rx="3">
        <title>${escapeHtml(rawLabel)}: ${escapeHtml(humanSize(p.bytes_freed))} (${p.count} cleanups)</title>
      </rect>
      ${tick}
    `;
  }).join("");

  chartDiv.innerHTML = `
    <div class="svg-chart-wrap">
      <svg class="svg-timeseries" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        ${gridLines}
        ${bars}
      </svg>
    </div>
  `;
}

function renderDonutSvg(byEcosystem, totalBytes) {
  const donutDiv = document.getElementById("stats-donut");
  if (!byEcosystem || byEcosystem.length === 0 || totalBytes === 0) {
    donutDiv.innerHTML = "<p class='restore-empty'>No ecosystem share data yet.</p>";
    return;
  }

  const topSlices = byEcosystem.slice(0, 5);
  const otherBytes = byEcosystem.slice(5).reduce((s, e) => s + e.total_bytes, 0);
  const slices = otherBytes > 0
    ? [...topSlices, { kind: "other", total_bytes: otherBytes, count: 0 }]
    : topSlices;

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const circles = slices.map((s, idx) => {
    const frac = s.total_bytes / totalBytes;
    const len = frac * circumference;
    const dashArray = `${len.toFixed(2)} ${(circumference - len).toFixed(2)}`;
    const dashOffset = (-offset).toFixed(2);
    offset += len;
    return `<circle class="donut-slice-${idx}" cx="60" cy="60" r="${radius}" fill="transparent" stroke-width="16" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 60 60)"><title>${escapeHtml(s.kind)}: ${escapeHtml(humanSize(s.total_bytes))}</title></circle>`;
  }).join("");

  const legend = slices.map((s, idx) => {
    const pct = ((s.total_bytes / totalBytes) * 100).toFixed(1);
    return `
      <div class="legend-item">
        <span class="legend-left">
          <span class="legend-swatch color-${idx}"></span>
          <span>${escapeHtml(KIND_LABELS[s.kind] || s.kind)}</span>
        </span>
        <span class="group-meta">${pct}% (${escapeHtml(humanSize(s.total_bytes))})</span>
      </div>
    `;
  }).join("");

  donutDiv.innerHTML = `
    <svg width="120" height="120" viewBox="0 0 120 120">
      ${circles}
    </svg>
    <div class="donut-legend">${legend}</div>
  `;
}

function renderStatsTimeframe() {
  if (!cachedStatsData) return;
  const titleEl = document.getElementById("timeseries-title");
  if (activePeriod === "daily") {
    const cutoff = dateMinusDays(30);
    const recent = (cachedStatsData.daily || []).filter((d) => d.date >= cutoff);
    titleEl.textContent = "Space reclaimed (Last 30 Days)";
    renderTimeseriesSvg(recent, "date");
  } else if (activePeriod === "weekly") {
    const weeks = (cachedStatsData.weekly || []).slice(-12);
    titleEl.textContent = "Space reclaimed (Last 12 Weeks)";
    renderTimeseriesSvg(weeks, "period");
  } else {
    const months = (cachedStatsData.monthly || []).slice(-12);
    titleEl.textContent = "Space reclaimed (Last 12 Months)";
    renderTimeseriesSvg(months, "period");
  }
}

async function loadStats() {
  const statsContent = document.getElementById("stats-content");
  const statsEmpty = document.getElementById("stats-empty");

  try {
    const data = await invoke("stats_command");
    cachedStatsData = data;

    if (data.total_deletions === 0) {
      statsContent.classList.add("hidden");
      statsEmpty.classList.remove("hidden");
      return;
    }

    const topEco = data.by_ecosystem && data.by_ecosystem.length > 0
      ? (KIND_LABELS[data.by_ecosystem[0].kind] || data.by_ecosystem[0].kind)
      : "—";
    const topEcoBytes = data.by_ecosystem && data.by_ecosystem.length > 0
      ? humanSize(data.by_ecosystem[0].total_bytes)
      : "0 B";

    const kpiGrid = document.getElementById("kpi-grid");
    kpiGrid.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Estimated reclaimed</div>
        <div class="kpi-value">${escapeHtml(humanSize(data.total_freed_bytes))}</div>
        <div class="kpi-sub">${data.entries_without_estimate ? `${Number(data.entries_without_estimate)} older deletions have no estimate` : "Cumulative lifetime savings"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Cleanups</div>
        <div class="kpi-value">${data.total_deletions}</div>
        <div class="kpi-sub">Recorded deletions</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Largest ecosystem</div>
        <div class="kpi-value">${escapeHtml(topEco)}</div>
        <div class="kpi-sub">${escapeHtml(topEcoBytes)} freed</div>
      </div>

    `;

    const ecoBody = document.getElementById("stats-eco-body");
    ecoBody.innerHTML = "";
    for (const eco of data.by_ecosystem) {
      const lastDate = eco.last_deleted_at > 0
        ? formatRelative(eco.last_deleted_at)
        : "—";
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(KIND_LABELS[eco.kind] || eco.kind)}</td>
        <td>${eco.count}</td>
        <td>${humanSize(eco.total_bytes)}</td>
        <td>${escapeHtml(lastDate)}</td>
      `;
      ecoBody.appendChild(tr);
    }

    const recentBody = document.getElementById("stats-recent-body");
    recentBody.innerHTML = "";
    for (const rec of (data.recent || [])) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(rec.date)}</td>
        <td>${escapeHtml(KIND_LABELS[rec.kind] || rec.kind)}</td>
        <td><span class="badge badge-unknown">${escapeHtml(rec.mode)}</span></td>
        <td>${rec.freed_bytes == null ? "Unknown" : humanSize(rec.freed_bytes)}</td>
        <td class="path-cell" title="${escapeHtml(rec.path)}">${escapeHtml(truncatePath(rec.path, 52))}</td>
      `;
      recentBody.appendChild(tr);
    }

    renderStatsTimeframe();
    renderDonutSvg(data.by_ecosystem, data.total_freed_bytes);

    statsContent.classList.remove("hidden");
    statsEmpty.classList.add("hidden");
  } catch (e) {
    showToast(`Analytics failed: ${e}`, "error");
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function truncatePath(path, max) {
  if (path.length <= max) return path;
  const half = Math.floor((max - 3) / 2);
  return path.slice(0, half) + "..." + path.slice(path.length - half);
}

function formatRelative(unixSecs) {
  const now = Math.floor(Date.now() / 1000);
  const diff = now - unixSecs;
  const days = Math.floor(diff / 86400);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

function dateMinusDays(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

// ── Event listeners ───────────────────────────────────────────────────────────

scanBtn.addEventListener("click", doScan);
rootInput.addEventListener("keydown", (e) => { if (e.key === "Enter") doScan(); });
searchInput.addEventListener("input", (e) => { filterText = e.target.value; render(); });

selectAll.addEventListener("change", () => {
  const visible = allVisibleEntries();
  if (selectAll.checked) visible.forEach((e) => selected.add(keyFor(e)));
  else visible.forEach((e) => selected.delete(keyFor(e)));
  render();
});

document.querySelectorAll("th.sortable").forEach((th) => {
  th.addEventListener("click", () => {
    const key = th.dataset.sort;
    if (sortKey === key) sortDir = sortDir === "asc" ? "desc" : "asc";
    else { sortKey = key; sortDir = "desc"; }
    document.querySelectorAll(".sort-arrow").forEach((s) => (s.textContent = ""));
    th.querySelector(".sort-arrow").textContent = sortDir === "asc" ? "↑" : "↓";
    render();
  });
});

viewFlatBtn.addEventListener("click", () => {
  viewMode = "flat";
  viewFlatBtn.classList.add("active");
  viewGroupedBtn.classList.remove("active");
  render();
});
viewGroupedBtn.addEventListener("click", () => {
  viewMode = "grouped";
  viewGroupedBtn.classList.add("active");
  viewFlatBtn.classList.remove("active");
  render();
});

trashBtn.addEventListener("click", () => requestDelete("trash"));
archiveBtn.addEventListener("click", () => requestDelete("archive"));
permanentBtn.addEventListener("click", () => requestDelete("permanent"));
modalCancel.addEventListener("click", closeModal);
modalConfirm.addEventListener("click", () => {
  const mode = pendingMode;
  const targets = pendingTargets;
  closeModal();
  if (mode) performDelete(mode, targets);
});
modalBackdrop.addEventListener("click", (e) => { if (e.target === modalBackdrop) closeModal(); });
modalBackdrop.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeModal();
  if (event.key === "Tab") {
    event.preventDefault();
    (event.target === modalCancel ? modalConfirm : modalCancel).focus();
  }
});

document.getElementById("doctor-btn").addEventListener("click", runDoctor);
document.getElementById("stats-btn").addEventListener("click", loadStats);

const restoreBtn = document.getElementById("restore-btn");
const restorePanel = document.getElementById("restore-panel");
const restoreClose = document.getElementById("restore-close");
const restoreList = document.getElementById("restore-list");

async function openRestorePanel() {
  restorePanel.classList.remove("hidden");
  restoreList.innerHTML = '<p class="restore-empty">Searching for archives...</p>';
  const root = rootInput.value.trim() || "/";
  try {
    const archives = await invoke("find_archives_command", { root });
    if (archives.length === 0) {
      restoreList.innerHTML = '<p class="restore-empty">No backup archives found. Create one using "Archive then Delete".</p>';
      return;
    }
    restoreList.innerHTML = "";
    for (const arc of archives) {
      const item = document.createElement("div");
      item.className = "restore-item";
      item.innerHTML = `
        <span class="restore-item-size">${humanSize(arc.size_bytes)}</span>
        <span class="restore-item-path" title="${escapeHtml(arc.path)}">${escapeHtml(arc.path)}</span>
        <button class="restore-item-btn">Restore</button>
      `;
      item.querySelector(".restore-item-btn").addEventListener("click", async () => {
        try {
          const restored = await invoke("restore_command", { archivePath: arc.path });
          showToast(`Restored to ${restored}`, "success");
          openRestorePanel();
        } catch (e) {
          showToast(`Restore failed: ${e}`, "error");
        }
      });
      restoreList.appendChild(item);
    }
  } catch (e) {
    restoreList.innerHTML = `<p class="restore-empty">Error: ${escapeHtml(e)}</p>`;
  }
}

restoreBtn.addEventListener("click", openRestorePanel);
restoreClose.addEventListener("click", () => restorePanel.classList.add("hidden"));

// ── Timeframe Toggle ──────────────────────────────────────────────────────────

document.querySelectorAll("#timeframe-toggle .toggle-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#timeframe-toggle .toggle-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activePeriod = btn.dataset.period || "daily";
    renderStatsTimeframe();
  });
});

// ── Theme & Accent Engine ─────────────────────────────────────────────────────

const themeSelect = document.getElementById("theme-select");
const accentSelect = document.getElementById("accent-select");
const trayMinimizeCheckbox = document.getElementById("tray-minimize-checkbox");
const systemColorSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");

let currentPrefs = { theme: "system", accent: "cobalt", minimize_to_tray: true };

function applyThemeAndAccent(prefs) {
  const resolvedTheme = prefs.theme === "system"
    ? (systemColorSchemeQuery.matches ? "dark" : "light")
    : prefs.theme;
  document.documentElement.setAttribute("data-theme", resolvedTheme);
  document.documentElement.setAttribute("data-accent", prefs.accent || "cobalt");
  themeSelect.value = prefs.theme || "system";
  accentSelect.value = prefs.accent || "cobalt";
  trayMinimizeCheckbox.checked = prefs.minimize_to_tray !== false;
}

async function persistPrefs() {
  try {
    currentPrefs = await invoke("save_gui_prefs_command", { prefs: currentPrefs });
    localStorage.setItem("nodewipe_gui_prefs", JSON.stringify(currentPrefs));
  } catch (e) {
    showToast(`Failed to save preferences: ${e}`, "error");
  }
}

systemColorSchemeQuery.addEventListener("change", () => {
  if (currentPrefs.theme === "system") applyThemeAndAccent(currentPrefs);
});

themeSelect.addEventListener("change", () => {
  currentPrefs.theme = themeSelect.value;
  applyThemeAndAccent(currentPrefs);
  persistPrefs();
});

accentSelect.addEventListener("change", () => {
  currentPrefs.accent = accentSelect.value;
  applyThemeAndAccent(currentPrefs);
  persistPrefs();
});

trayMinimizeCheckbox.addEventListener("change", () => {
  currentPrefs.minimize_to_tray = trayMinimizeCheckbox.checked;
  persistPrefs();
});

// ── Watcher Status & Tray Events ──────────────────────────────────────────────

const watcherPill = document.getElementById("watcher-pill");
const watcherLabel = document.getElementById("watcher-label");

function updateWatcherUi(status) {
  const alive = Boolean(status && status.is_alive);
  watcherPill.classList.toggle("active", alive);
  watcherLabel.textContent = alive ? `Watcher on (${status.pid})` : "Watcher off";
}

async function refreshWatcherStatus() {
  try {
    const status = await invoke("daemon_status_command");
    updateWatcherUi(status);
  } catch (_) {
    updateWatcherUi({ is_alive: false });
  }
}

watcherPill.addEventListener("click", async () => {
  try {
    const status = await invoke("daemon_toggle_command");
    updateWatcherUi(status);
    showToast(status.is_alive ? "Background watcher started" : "Background watcher stopped", "info");
  } catch (e) {
    showToast(`Watcher toggle failed: ${e}`, "error");
  }
});

if (window.__TAURI__ && window.__TAURI__.event) {
  window.__TAURI__.event.listen("tray-quick-scan", () => {
    document.querySelector('.tab-btn[data-tab="scan"]').click();
    doScan();
  });
  window.__TAURI__.event.listen("tray-watcher-toggled", (event) => {
    updateWatcherUi(event.payload);
  });
}

// ── Boot ──────────────────────────────────────────────────────────────────────

try {
  const cached = JSON.parse(localStorage.getItem("nodewipe_gui_prefs") || "null");
  if (cached) {
    currentPrefs = cached;
    applyThemeAndAccent(currentPrefs);
  }
} catch (_) { /* ignore */ }

invoke("load_gui_prefs_command")
  .then((prefs) => {
    currentPrefs = prefs;
    applyThemeAndAccent(currentPrefs);
  })
  .catch(() => applyThemeAndAccent(currentPrefs));

invoke("home_dir_command").then((home) => { rootInput.value = home; });
refreshWatcherStatus();
renderChips();

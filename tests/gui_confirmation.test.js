const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function confirmationContext() {
  const source = fs.readFileSync("gui/web/src/main.js", "utf8");
  const pending = [];
  const deleted = [];
  const context = vm.createContext({
    targets: [{path: "/reviewed/node_modules", size_bytes: 1}],
    selectedEntryObjects() { return context.targets; },
    flatEntries: [], groups: [], selected: new Set(),
    render() {}, showToast() {}, humanSize: String,
    freedTotal: {}, modalBody: {}, modalTitle: {}, modalConfirm: {}, modalCancel: {focus() {}},
    modalBackdrop: {dataset: {}, classList: {
      add() { context.hidden = true; },
      remove() { context.hidden = false; },
    }},
    hidden: true,
    invoke(command, args) {
      if (command === "cleanup_preview_command") {
        return new Promise(resolve => pending.push({args, resolve}));
      }
      deleted.push(args);
      return Promise.resolve(args.paths.map(path => ({path, freed_bytes: 0})));
    },
  });
  vm.runInContext(source.slice(source.indexOf("async function performDelete("), source.indexOf("// ── Doctor tab")), context);
  const handlerStart = source.indexOf('modalConfirm.addEventListener("click", () => {');
  const handler = source.slice(handlerStart, source.indexOf("\n});", handlerStart) + 4);
  context.modalConfirm.addEventListener = (_, callback) => { context.confirm = callback; };
  vm.runInContext(handler, context);
  return {context, pending, deleted};
}

test("confirmation preserves the reviewed paths when selection changes", async () => {
  const {context, pending, deleted} = confirmationContext();
  const preview = context.requestDelete("trash");
  pending[0].resolve([["reviewed", "Restore through OS trash"]]);
  await preview;
  assert.equal(context.hidden, false);
  assert.equal(context.modalTitle.textContent, "Move artifacts to trash?");
  assert.equal(context.modalBackdrop.dataset.mode, "trash");
  assert.match(context.modalBody.textContent, /Restore through OS trash/);
  context.targets[0].path = "/changed/node_modules";
  context.confirm();
  await Promise.resolve();
  assert.equal(deleted[0].paths[0], "/reviewed/node_modules");
  assert.equal(context.hidden, true);
});

test("out of order preview responses cannot replace a newer confirmation", async () => {
  const {context, pending} = confirmationContext();
  const older = context.requestDelete("permanent");
  const newer = context.requestDelete("archive");
  pending[1].resolve([["newer"]]);
  await newer;
  pending[0].resolve([["older"]]);
  await older;
  assert.equal(context.modalBody.textContent, "newer");
  assert.equal(context.modalConfirm.textContent, "Archive then delete");
  assert.equal(context.modalTitle.textContent, "Archive selected artifacts?");
  assert.equal(context.modalBackdrop.dataset.mode, "archive");
});

test("cancelled preview cannot reopen confirmation when its request completes", async () => {
  const {context, pending, deleted} = confirmationContext();
  const preview = context.requestDelete("trash");
  context.closeModal();
  pending[0].resolve([["cancelled"]]);
  await preview;
  assert.equal(context.hidden, true);
  context.confirm();
  assert.equal(deleted.length, 0);
});

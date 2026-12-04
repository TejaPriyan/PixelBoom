// Snapshot-based undo/redo. Snapshots are JSON strings of the (small) document; photos live in the asset store.
// Rapid edits with the same `coalesce` key (e.g. dragging a slider) collapse into one undo step.
export function createHistory({ limit = 100, coalesceMs = 700, now = () => Date.now() } = {}) {
  let stack = [], index = -1, lastKey = null, lastAt = 0;
  return {
    reset(snapshot, label = 'Open') { stack = [{ json: JSON.stringify(snapshot), label }]; index = 0; lastKey = null; lastAt = 0; },
    push(snapshot, label = 'Edit', coalesce = null) {
      const json = JSON.stringify(snapshot), t = now();
      if (index >= 0 && stack[index].json === json) return false;
      if (coalesce && coalesce === lastKey && t - lastAt < coalesceMs && index === stack.length - 1 && index > 0) { stack[index] = { json, label }; lastAt = t; return true; }
      stack.length = index + 1; stack.push({ json, label });
      if (stack.length > limit) stack.shift();
      index = stack.length - 1; lastKey = coalesce; lastAt = t; return true;
    },
    undo() { if (index <= 0) return null; index--; lastKey = null; return { snapshot: JSON.parse(stack[index].json), label: stack[index + 1].label }; },
    redo() { if (index >= stack.length - 1) return null; index++; lastKey = null; return { snapshot: JSON.parse(stack[index].json), label: stack[index].label }; },
    get canUndo() { return index > 0; },
    get canRedo() { return index < stack.length - 1; },
    get size() { return stack.length; },
    get undoLabel() { return index > 0 ? stack[index].label : ''; },
    get redoLabel() { return index < stack.length - 1 ? stack[index + 1].label : ''; },
    // current snapshot (parsed), used to revert uncommitted preview changes
    current() { return index >= 0 ? JSON.parse(stack[index].json) : null; },
    endCoalesce() { lastKey = null; },
  };
}

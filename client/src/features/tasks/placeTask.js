const columnOf = (lists, id) => Object.keys(lists).find((col) => col === id || lists[col].some((t) => t.id === id));

/**
 * Put task `activeId` where it was dropped: `overId` is a task or a column. `lists` is
 * { columnId: [tasks] }. Returns the new lists, the column, and the task it now comes after.
 */
export function placeTask(lists, activeId, overId) {
  const from = columnOf(lists, activeId);
  const to = overId && columnOf(lists, overId);
  if (!from || !to) return null;
  const task = lists[from].find((t) => t.id === activeId);
  const oldIndex = lists[from].indexOf(task);
  let index = lists[to].findIndex((t) => t.id === overId);
  if (index === -1) index = to === from ? lists[to].length - 1 : lists[to].length;
  if (from === to && index === oldIndex) return { lists, column: to, afterId: lists[to][index - 1]?.id || null, moved: false };
  const next = { ...lists, [from]: lists[from].filter((t) => t !== task) };
  next[to] = [...next[to].slice(0, index), task, ...next[to].slice(index)];
  return { lists: next, column: to, afterId: next[to][index - 1]?.id || null, moved: true };
}

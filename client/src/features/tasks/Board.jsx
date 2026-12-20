import { useState } from 'react';
import { closestCorners, DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { tasksApi, useRefreshTasks } from './api';
import { COLOURS, DueDate, People, PriorityBadge, TaskCounts } from './parts';
import { placeTask } from './placeTask';

const CardBody = ({ task, onOpen }) => (
  <div className="space-y-2">
    <button type="button" onClick={onOpen} className="block w-full break-words text-left text-sm font-medium hover:text-primary hover:underline">
      {task.title}
    </button>
    {task.client && <p className="truncate text-xs text-muted-foreground">{task.client.name}</p>}
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <PriorityBadge priority={task.priority} />
      <DueDate task={task} />
    </div>
    <div className="flex items-center justify-between">
      <TaskCounts task={task} />
      <People people={task.assignees} />
    </div>
  </div>
);

function TaskCard({ task, onOpen }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`${task.title}. Press space to move it`}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      className={cn('cursor-grab rounded-md border bg-card p-3 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring', isDragging && 'opacity-40')}
    >
      <CardBody task={task} onOpen={() => onOpen(task.id)} />
    </li>
  );
}

function Column({ column, tasks, onOpen }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  return (
    <section aria-label={column.name} className={cn('flex w-72 shrink-0 flex-col rounded-lg border bg-muted/30', isOver && 'border-primary/50')}>
      <h2 className="flex items-center gap-2 px-3 py-2.5 text-sm font-semibold">
        <span className="size-2.5 rounded-full" style={{ backgroundColor: COLOURS[column.colour] }} aria-hidden />
        {column.name} <span className="font-normal text-muted-foreground">{column.total}</span>
      </h2>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="max-h-[65vh] min-h-24 flex-1 space-y-2 overflow-y-auto p-2 pt-0">
          {tasks.map((t) => (
            <TaskCard key={t.id} task={t} onOpen={onOpen} />
          ))}
          {column.total > tasks.length && <li className="py-2 text-center text-xs text-muted-foreground">{column.total - tasks.length} more. Use the filters or the list to find them.</li>}
        </ul>
      </SortableContext>
    </section>
  );
}

export function Board({ params, onOpen }) {
  const qc = useQueryClient();
  const refresh = useRefreshTasks();
  const key = ['tasks', 'board', params];
  const query = useQuery({ queryKey: key, queryFn: () => tasksApi.board(params), placeholderData: keepPreviousData });
  // While dragging, the lists as they would be if the task were dropped now.
  const [drag, setDrag] = useState(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short press first, so a finger can still scroll the board.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const columns = query.data?.data || [];
  const saved = Object.fromEntries(columns.map((c) => [c.id, c.tasks]));
  const lists = drag?.lists || saved;

  const onDragOver = ({ active, over }) => {
    const placed = over && placeTask(lists, active.id, over.id);
    const changedColumn = placed && !lists[placed.column].some((t) => t.id === active.id);
    if (changedColumn) setDrag((d) => ({ ...d, lists: placed.lists }));
  };
  const onDragEnd = async ({ active, over }) => {
    const placed = over && placeTask(lists, active.id, over.id);
    setDrag(null);
    if (!placed || (placed.lists === saved && !placed.moved)) return;
    const { column, afterId } = placed;
    const previous = qc.getQueryData(key);
    const total = (c) => c.total + (c.id === column) - saved[c.id].some((t) => t.id === active.id);
    qc.setQueryData(key, { ...previous, data: columns.map((c) => ({ ...c, total: total(c), tasks: placed.lists[c.id] })) });
    try {
      await tasksApi.move(active.id, { status: column, afterId });
    } catch (err) {
      qc.setQueryData(key, previous);
      toast.error(errorMessage(err));
    }
    refresh();
  };

  return (
    <QueryState query={query} what="the board" className="h-96">
      {() => (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={({ active }) => setDrag({ task: columns.flatMap((c) => c.tasks).find((t) => t.id === active.id), lists: saved })}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDrag(null)}
        >
          {/* relative: hidden labels inside must not widen the page */}
          <div className="relative flex gap-4 overflow-x-auto pb-4">
            {columns.map((c) => (
              <Column key={c.id} column={c} tasks={lists[c.id] || []} onOpen={onOpen} />
            ))}
          </div>
          <DragOverlay>
            {drag && (
              <div className="rotate-2 rounded-md border bg-card p-3 shadow-lg">
                <CardBody task={drag.task} />
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}
    </QueryState>
  );
}

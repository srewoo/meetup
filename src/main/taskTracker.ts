import type { Step, TaskItem } from '../shared/types';

// Mirrors an agent's task list from its TodoWrite / TaskCreate / TaskUpdate
// calls so the widget can show "3/5 Drafting".
//
// TaskCreate input:  { subject, description, activeForm }   (ids are assigned
//                    sequentially per session: "1", "2", …)
// TaskUpdate input:  { taskId, status?, subject?, activeForm? }
// TodoWrite input:   { todos: [{ content, status, activeForm }] }  (legacy)

type Status = TaskItem['status'];
const STATUSES: ReadonlySet<string> = new Set(['pending', 'in_progress', 'completed']);

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}
function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export class TaskTracker {
  private tasks = new Map<string, TaskItem>();
  private seq = 0;

  apply(toolName: string, rawInput: unknown): boolean {
    const input = asRecord(rawInput);
    if (toolName === 'TodoWrite') return this.applyTodoWrite(input);
    if (toolName === 'TaskCreate') return this.applyCreate(input);
    if (toolName === 'TaskUpdate') return this.applyUpdate(input);
    return false;
  }

  /** The task list as checklist steps (in-progress items read as their activeForm). */
  asSteps(at: number): readonly Step[] {
    return this.list().map((t) => ({
      id: `task-${t.id}`,
      label: t.status === 'in_progress' ? t.activeForm || t.subject : t.subject,
      status: t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'running' : 'pending',
      at,
    }));
  }

  list(): readonly TaskItem[] {
    return [...this.tasks.values()];
  }

  progress(): { done: number; total: number; label: string } {
    const list = this.list();
    const done = list.filter((t) => t.status === 'completed').length;
    const active = list.find((t) => t.status === 'in_progress');
    const label = active ? active.activeForm || active.subject : done === list.length && list.length > 0 ? 'Complete' : '';
    return { done, total: list.length, label };
  }

  private applyTodoWrite(input: Record<string, unknown>): boolean {
    const todos = Array.isArray(input.todos) ? input.todos : [];
    this.tasks.clear();
    todos.slice(0, 100).forEach((raw, index) => {
      const t = asRecord(raw);
      const subject = asString(t.content) || asString(t.subject);
      const status = asString(t.status);
      this.tasks.set(String(index + 1), {
        id: String(index + 1),
        subject,
        activeForm: asString(t.activeForm) || subject,
        status: STATUSES.has(status) ? (status as Status) : 'pending',
      });
    });
    return true;
  }

  private applyCreate(input: Record<string, unknown>): boolean {
    if (this.tasks.size >= 100) return false;
    const id = String(++this.seq);
    const subject = asString(input.subject);
    this.tasks.set(id, { id, subject, activeForm: asString(input.activeForm) || subject, status: 'pending' });
    return true;
  }

  private applyUpdate(input: Record<string, unknown>): boolean {
    const id = asString(input.taskId);
    const current = this.tasks.get(id);
    if (!current) return false;
    const status = asString(input.status);
    if (status === 'deleted') {
      this.tasks.delete(id);
      return true;
    }
    this.tasks.set(id, {
      ...current,
      subject: asString(input.subject) || current.subject,
      activeForm: asString(input.activeForm) || current.activeForm,
      status: STATUSES.has(status) ? (status as Status) : current.status,
    });
    return true;
  }
}

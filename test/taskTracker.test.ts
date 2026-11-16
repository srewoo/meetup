import { describe, expect, it } from 'vitest';
import { TaskTracker } from '../src/main/taskTracker';

describe('TaskTracker', () => {
  it('tracks TaskCreate/TaskUpdate with sequential ids', () => {
    const t = new TaskTracker();
    t.apply('TaskCreate', { subject: 'Write draft', activeForm: 'Drafting' });
    t.apply('TaskCreate', { subject: 'Review', activeForm: 'Reviewing' });
    t.apply('TaskUpdate', { taskId: '1', status: 'completed' });
    t.apply('TaskUpdate', { taskId: '2', status: 'in_progress' });
    expect(t.progress()).toEqual({ done: 1, total: 2, label: 'Reviewing' });
  });

  it('removes deleted tasks and ignores unknown ids', () => {
    const t = new TaskTracker();
    t.apply('TaskCreate', { subject: 'A' });
    expect(t.apply('TaskUpdate', { taskId: '99', status: 'completed' })).toBe(false);
    t.apply('TaskUpdate', { taskId: '1', status: 'deleted' });
    expect(t.list()).toHaveLength(0);
  });

  it('replaces the list on legacy TodoWrite', () => {
    const t = new TaskTracker();
    t.apply('TodoWrite', {
      todos: [
        { content: 'Plan', status: 'completed', activeForm: 'Planning' },
        { content: 'Build', status: 'in_progress', activeForm: 'Building' },
        { content: 'Ship', status: 'weird', activeForm: 'Shipping' },
      ],
    });
    expect(t.progress()).toEqual({ done: 1, total: 3, label: 'Building' });
    expect(t.list()[2]?.status).toBe('pending'); // invalid status coerced
  });

  it('reports Complete when everything is done', () => {
    const t = new TaskTracker();
    t.apply('TaskCreate', { subject: 'A' });
    t.apply('TaskUpdate', { taskId: '1', status: 'completed' });
    expect(t.progress().label).toBe('Complete');
  });

  it('tolerates garbage input', () => {
    const t = new TaskTracker();
    expect(() => t.apply('TodoWrite', null)).not.toThrow();
    expect(() => t.apply('TaskUpdate', 'x')).not.toThrow();
  });
});

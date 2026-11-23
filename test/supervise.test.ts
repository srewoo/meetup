import { describe, expect, it } from 'vitest';
import { startSupervisor, supervisorScript } from '../src/main/supervise';

describe('startSupervisor', () => {
  it('looks for the script in resources/supervisor', () => {
    expect(supervisorScript('/r').replace(/\\/g, '/')).toBe('/r/supervisor/supervisor.js');
  });

  it('reports failure when the script is missing, so the widget starts directly', () => {
    expect(startSupervisor('/definitely/not/here/supervisor.js')).toBe(false);
  });
});

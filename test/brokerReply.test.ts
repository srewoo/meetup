import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { brokerReplySchema } from '../src/shared/brokerReply';

describe('broker reply schema', () => {
  it('accepts each documented reply and rejects anything else', () => {
    expect(brokerReplySchema.safeParse({ resolution: 'allow' }).success).toBe(true);
    expect(brokerReplySchema.safeParse({ resolution: 'answer', answers: { 'Which?': 'A' } }).success).toBe(true);
    expect(brokerReplySchema.safeParse({ resolution: 'deny', message: 'use pnpm' }).success).toBe(true);
    expect(brokerReplySchema.safeParse({ resolution: 'maybe' }).success).toBe(false);
    expect(brokerReplySchema.safeParse({ resolution: 'allow', extra: 1 }).success).toBe(false);
    expect(brokerReplySchema.safeParse({ resolution: 'deny', message: 'x'.repeat(8001) }).success).toBe(false);
  });
});

describe('hook.js bundle', () => {
  // hook.js starts on every Claude Code tool call. Pulling in the full zod (or
  // every hook schema) made it ~700 KB; keep it small.
  it('stays under 150 KB', async () => {
    const r = await build({ bundle: true, platform: 'node', target: 'node20', format: 'cjs', entryPoints: ['src/hook/hook.ts'], write: false });
    expect(r.outputFiles[0]?.contents.length ?? Infinity).toBeLessThan(150_000);
  });
});

import type { PendingPrompt, Question, SessionView } from '../../shared/types';
import { h } from '../dom';
import { textField } from './textField';
import type { Actions } from './types';

// Inline cards for a held permission request, AskUserQuestion, or the reply
// box on a finished agent.

type Of<K extends PendingPrompt['kind']> = Extract<PendingPrompt, { kind: K }>;

function secondsLeft(expiresAt: number): number {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
}

/** Countdown button; app.ts ticks [data-expires] without a full re-render. */
function handoffButton(s: SessionView, p: PendingPrompt, a: Actions, label: string): HTMLElement {
  const btn = h('button', {
    class: 'handoff',
    text: `${label} · ${secondsLeft(p.expiresAt)}s`,
    title: p.kind === 'reply' ? 'Let the agent stop now' : 'Release this prompt so it appears in VS Code / the terminal',
    onClick: () => a.resolve(s.id, p.id, { kind: 'handoff' }),
  });
  btn.dataset.expires = String(p.expiresAt);
  btn.dataset.label = label;
  return btn;
}

export function permissionCard(s: SessionView, p: Of<'permission'>, a: Actions): HTMLElement {
  const reasonKey = `${p.id}|deny`;
  const deny = (): void => a.resolve(s.id, p.id, { kind: 'deny', message: a.draft(reasonKey).trim() });
  return h('div', { class: 'prompt', onClick: () => undefined }, [
    h('div', { class: 'q', text: `Allow ${p.toolName}?` }),
    p.summary ? h('div', { class: 'code', text: p.summary }) : null,
    textField(a, {
      key: reasonKey,
      label: `Reason for denying ${p.toolName}`,
      placeholder: 'Note for Claude if you deny…',
      maxLength: 2000,
      onEnter: deny,
    }),
    h('div', { class: 'btns' }, [
      h('button', { class: 'btn primary', text: 'Allow', onClick: () => a.resolve(s.id, p.id, { kind: 'allow' }) }),
      h('button', { class: 'btn', text: a.draft(reasonKey).trim() ? 'Deny + send note' : 'Deny', onClick: deny }),
      handoffButton(s, p, a, 'VS Code'),
    ]),
    alwaysRow(s, p, a),
  ]);
}

/** "Always allow" with the exact rule it adds, so nothing is approved blind. */
function alwaysRow(s: SessionView, p: Of<'permission'>, a: Actions): HTMLElement | null {
  if (!p.always) return null;
  const where = p.always.saved ? 'Saved to this project’s .claude/settings.local.json' : 'For this session only';
  return h('div', { class: 'always' }, [
    h('button', {
      class: 'btn small',
      text: 'Always allow',
      label: `Always allow ${p.always.rule}`,
      title: `Allow now and stop asking for ${p.always.rule}. ${where}.`,
      onClick: () => a.resolve(s.id, p.id, { kind: 'allow', always: true }),
    }),
    h('code', { text: p.always.rule, title: `${p.always.rule} · ${where}` }),
  ]);
}

/** The answer for one question: typed text wins over picked options. */
function answerFor(p: PendingPrompt, q: Question, a: Actions): string {
  const typed = a.draft(`${p.id}|other|${q.question}`).trim();
  const picked = [...a.selection(p.id, q.question)];
  if (q.multiSelect && typed) return [...picked, typed].join(', ');
  return typed || picked.join(', ');
}

function questionBlock(s: SessionView, p: Of<'question'>, q: Question, instant: boolean, submit: () => void, a: Actions): HTMLElement {
  const picked = a.selection(p.id, q.question);
  const options = q.options.map((o) =>
    h(
      'button',
      {
        class: `btn option ${picked.has(o.label) ? 'selected' : ''}`,
        onClick: () =>
          instant
            ? a.resolve(s.id, p.id, { kind: 'answer', answers: { [q.question]: o.label } })
            : a.toggleSelection(p.id, q.question, o.label, q.multiSelect),
      },
      [o.label, o.description ? h('small', { text: o.description }) : null],
    ),
  );
  const other = textField(a, {
    key: `${p.id}|other|${q.question}`,
    label: `Your own answer to: ${q.question}`,
    placeholder: q.multiSelect ? 'Add your own…' : 'Or type your own answer…',
    maxLength: 4000,
    onEnter: (text) => (instant ? a.resolve(s.id, p.id, { kind: 'answer', answers: { [q.question]: text } }) : submit()),
  });
  return h('div', { class: 'qblock' }, [h('div', { class: 'q', text: q.question }), ...options, other]);
}

export function questionCard(s: SessionView, p: Of<'question'>, a: Actions): HTMLElement {
  // One single-choice question answers on click/Enter; anything else needs Submit.
  const instant = p.questions.length === 1 && !p.questions[0]?.multiSelect;
  const complete = p.questions.every((q) => answerFor(p, q, a).length > 0);
  const submit = (): void => {
    if (!p.questions.every((q) => answerFor(p, q, a).length > 0)) return;
    const answers: Record<string, string> = {};
    for (const q of p.questions) answers[q.question] = answerFor(p, q, a);
    a.resolve(s.id, p.id, { kind: 'answer', answers });
  };
  return h('div', { class: 'prompt', onClick: () => undefined }, [
    ...p.questions.map((q) => questionBlock(s, p, q, instant, submit, a)),
    h('div', { class: 'btns' }, [
      instant ? null : h('button', { class: `btn ${complete ? 'primary' : ''}`, text: 'Submit', onClick: submit }),
      h('button', { class: 'btn', text: 'Dismiss', onClick: () => a.resolve(s.id, p.id, { kind: 'deny' }) }),
      handoffButton(s, p, a, 'VS Code'),
    ]),
  ]);
}

export function replyCard(s: SessionView, p: Of<'reply'>, a: Actions): HTMLElement {
  const key = `${p.id}|reply`;
  const send = (): void => {
    const text = a.draft(key).trim();
    if (text) a.resolve(s.id, p.id, { kind: 'reply', text });
  };
  return h('div', { class: 'prompt reply', onClick: () => undefined }, [
    p.lastMessage ? h('div', { class: 'said', text: `“${p.lastMessage}”` }) : null,
    textField(a, { key, label: `Reply to ${s.title}`, placeholder: 'Reply to Claude…', maxLength: 8000, onEnter: send }),
    h('div', { class: 'btns' }, [
      h('button', { class: `btn ${a.draft(key).trim() ? 'primary' : ''}`, text: 'Send', onClick: send }),
      handoffButton(s, p, a, 'Done'),
    ]),
  ]);
}

export function promptCard(s: SessionView, a: Actions): HTMLElement | null {
  const p = s.pending;
  if (!p) return null;
  if (p.kind === 'permission') return permissionCard(s, p, a);
  if (p.kind === 'question') return questionCard(s, p, a);
  return replyCard(s, p, a);
}

// Tiny DOM builder. All text goes through textContent, never innerHTML, so
// agent-provided strings (titles, commands, questions) cannot inject markup.

type Child = Node | string | null | undefined | false;

interface Props {
  readonly class?: string;
  readonly text?: string;
  readonly title?: string;
  readonly label?: string;
  readonly role?: string;
  readonly onClick?: (e: MouseEvent) => void;
}

export function h(tag: string, props: Props = {}, children: readonly Child[] = []): HTMLElement {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.title) el.title = props.title;
  if (props.label) el.setAttribute('aria-label', props.label);
  if (props.role) el.setAttribute('role', props.role);
  if (props.onClick) {
    const handler = props.onClick;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      handler(e);
    });
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svg(tag: string, attrs: Readonly<Record<string, string | number>>, children: readonly SVGElement[] = []): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of children) el.append(c);
  return el;
}

export function iconButton(icon: SVGElement, label: string, onClick: () => void, extraClass = ''): HTMLElement {
  const btn = h('button', { class: `icon-btn ${extraClass}`.trim(), title: label, label, onClick });
  btn.append(icon);
  return btn;
}

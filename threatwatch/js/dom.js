/* DOM helpers. All text goes in through textContent; nothing on these pages
   builds HTML from strings. */

const SVG_NS = 'http://www.w3.org/2000/svg';

function build(node, attrs, children) {
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export const h = (tag, attrs, ...children) => build(document.createElement(tag), attrs, children);
export const s = (tag, attrs, ...children) => build(document.createElementNS(SVG_NS, tag), attrs, children);
export const $ = (selector, root = document) => root.querySelector(selector);

let tip;
function ensureTip() {
  if (!tip) {
    tip = h('div', { class: 'tw-tip', role: 'status', hidden: true });
    document.body.append(tip);
  }
  return tip;
}

/** Fill and place the shared tooltip. `rows` are [colour, value, label]. */
export function showTip(x, y, { title, rows = [], note }) {
  const el = ensureTip();
  el.replaceChildren(
    ...(title ? [h('p', { class: 'tw-tip__title', text: title })] : []),
    ...rows.map(([colour, value, label]) => h('p', { class: 'tw-tip__row' },
      colour && s('svg', { width: 12, height: 4, 'aria-hidden': 'true' }, s('rect', { width: 12, height: 3, rx: 1.5, fill: colour })),
      h('strong', { text: value }), h('span', { text: label }))),
    ...(note ? [h('p', { class: 'tw-tip__note', text: note })] : []),
  );
  el.hidden = false;
  const box = el.getBoundingClientRect();
  const left = x + 16 + box.width > innerWidth - 8 ? x - box.width - 16 : x + 16;
  el.style.left = `${Math.max(8, left)}px`;
  el.style.top = `${Math.max(8, Math.min(innerHeight - box.height - 8, y + 12))}px`;
}
export const hideTip = () => { if (tip) tip.hidden = true; };

/** Same tooltip on hover and on keyboard focus. */
export function attachTip(node, content) {
  node.addEventListener('pointermove', (e) => showTip(e.clientX, e.clientY, content()));
  node.addEventListener('pointerleave', hideTip);
  node.addEventListener('focus', () => {
    if (!node.matches(':focus-visible')) return;
    const r = node.getBoundingClientRect();
    showTip(r.left + r.width / 2, r.bottom, content());
  });
  node.addEventListener('blur', hideTip);
  return node;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });

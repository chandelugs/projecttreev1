// Version label and the changelog dialog.
import { CHANGELOG, VERSION, SERVER_API } from './changelog.js';
import { formatDate } from './schema.js';
import { store } from './store.js';
import { el, openDialog } from './ui.js';

export const versionText = 'Version ' + VERSION;

export function openChangelog() {
  const behind = store.remote && store.api < SERVER_API;
  const list = el('div', { class: 'changelog' });
  for (const e of CHANGELOG) {
    const waiting = store.remote && e.api && store.api < e.api;
    list.append(el('article', { class: 'changelog-entry' },
      el('h3', {}, 'Version ' + e.version, el('span', { class: 'changelog-date', text: formatDate(e.date) }),
        waiting ? el('span', { class: 'changelog-wait', text: 'Not active yet' }) : null),
      el('ul', {}, ...e.items.map(([kind, text]) => el('li', {}, el('span', { class: 'chip chip-' + kind.toLowerCase(), text: kind }), ' ' + text))),
      el('p', { class: 'changelog-use' }, el('b', { text: 'In use: ' }), e.use)));
  }
  const close = el('button', { class: 'btn btn-primary', type: 'button', text: 'Close' });
  const modal = el('div', { class: 'modal modal-big', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Changelog' },
    el('h2', { text: 'Changelog' }),
    el('p', { text: `You are on version ${VERSION}. Newest changes first.` }),
    behind && store.me.admin ? el('p', { class: 'form-note', text: 'Entries marked “Not active yet” are waiting for the latest Code.gs to be pasted and deployed.' }) : null,
    list, el('div', { class: 'modal-actions' }, close));
  const shut = openDialog(modal);
  close.addEventListener('click', shut);
  modal.addEventListener('dismiss', shut);
  close.focus();
}

import { store } from './store.js';
import { mountProjects } from './projects.js';
import { mountCanvas } from './canvas.js';

// Lets :active pressed states work in iOS Safari.
document.addEventListener('touchstart', () => {}, { passive: true });

const app = document.getElementById('app');
let unmount = null;

function route() {
  if (unmount) unmount();
  const hash = location.hash.slice(1);
  unmount = hash.startsWith('p-') ? mountCanvas(app, hash.slice(2)) : mountProjects(app);
}

store.init().then(() => {
  window.addEventListener('hashchange', route);
  route();
});

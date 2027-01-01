import { mountGuide } from './tiny-guide.js';
import { performDemoAction } from './actions.js';

const guide = mountGuide({
  name: 'Tiny', scope: 'tiny-demo',
  perform: performDemoAction,
  personalKey: true,
  debug: { open: new URLSearchParams(location.search).get('debug') === '1' },
});
document.addEventListener('click', event => {
  if (event.target.closest('#open-guide')) guide.open();
});

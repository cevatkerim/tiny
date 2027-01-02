import page from './index.html?raw';
import soundroom from '../soundroom/index.html?raw';
import styles from './style.css?raw';
import client from './client.js?raw';
import program from './program.js?raw';
import webmcp from './webmcp.js?raw';
import afterglow from './afterglow.svg?raw';
import lowTide from './low-tide.svg?raw';
import nightTrain from './night-train.svg?raw';

export const cinemaFiles = new Map([
  ['/cinema/', ['text/html', page]],
  ['/cinema/soundroom/', ['text/html', soundroom]],
  ['/cinema/style.css', ['text/css', styles]],
  ['/cinema/client.js', ['text/javascript', client]],
  ['/cinema/program.js', ['text/javascript', program]],
  ['/cinema/webmcp.js', ['text/javascript', webmcp]],
  ['/cinema/afterglow.svg', ['image/svg+xml', afterglow]],
  ['/cinema/low-tide.svg', ['image/svg+xml', lowTide]],
  ['/cinema/night-train.svg', ['image/svg+xml', nightTrain]],
]);

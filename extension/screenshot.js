const canvas = document.querySelector('canvas');
const save = document.querySelector('#save');
const status = document.querySelector('#status');
const privacy = document.querySelector('#privacy');
let discarded = false;

function discard() {
  discarded = true;
  if (save.hasAttribute('href')) URL.revokeObjectURL(save.href);
  save.removeAttribute('href');
  save.hidden = canvas.hidden = privacy.hidden = true;
  canvas.width = canvas.height = 0;
  status.textContent = 'Preview discarded. Return to the original tab to take another screenshot.';
}
window.addEventListener('pagehide', discard);
document.querySelector('#close').onclick = () => {
  discard();
  window.close();
};

// Decode locally without adding data: or blob: image sources to the extension CSP.
function pngBlob(data) {
  const prefix = 'data:image/png;base64,';
  if (typeof data !== 'string' || !data.startsWith(prefix)) throw new Error();
  const binary = atob(data.slice(prefix.length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
}

async function preview() {
  const key = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  if (!key) throw new Error();
  const reply = await chrome.runtime.sendMessage({ to: 'broker', op: 'preview', key });
  if (discarded) return;
  const png = pngBlob(reply?.ok && reply.result);
  const image = await createImageBitmap(png);
  try {
    if (discarded) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    save.href = URL.createObjectURL(png);
    status.textContent = image.width + ' × ' + image.height + ' pixels';
    save.hidden = canvas.hidden = privacy.hidden = false;
  } finally { image.close(); }
}

preview().catch(() => {
  if (discarded) return;
  discard();
  status.textContent = 'This preview is unavailable. Return to the original tab and ask Tiny to take a new screenshot.';
});

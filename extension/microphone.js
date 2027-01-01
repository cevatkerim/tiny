const button = document.querySelector('button');
const status = document.querySelector('p');
button.onclick = async () => {
  button.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(track => track.stop());
    status.textContent = 'Microphone ready. Return to your site and select Talk to Tiny.';
    button.textContent = 'Close this tab';
    button.onclick = () => window.close();
  } catch {
    status.textContent = 'Check Chrome’s microphone settings and your system microphone permissions, then try again. Typed commands work without the mic.';
    button.textContent = 'Try again';
  }
  button.disabled = false;
};

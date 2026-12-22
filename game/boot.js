// Paint the static lobby before evaluating Three and building the town.
// Replay one early button click once the menu handlers are installed.
const cover = document.getElementById('deploy');
const status = document.getElementById('deployStatus');
const nextPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
let pending, typed;
function queue(e) {
  const button = e.target.closest('#pMain button');
  if (!button) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  pending = button;
  if (['btnPractice','btnRange'].includes(button.id)) cover.hidden = false;
}
function remember(e) { if (e.target.id === 'inName') typed = e.target.value; }
document.addEventListener('click', queue, true);
document.addEventListener('input', remember);
async function boot() {
  await nextPaint();
  try {
    await import('./game.js');
    document.removeEventListener('click', queue, true);
    document.removeEventListener('input', remember);
    if (typed !== undefined) {
      const input = document.getElementById('inName');
      input.value = typed;
      input.dispatchEvent(new Event('input'));
    }
    pending?.click();
  } catch (error) {
    console.error(error);
    cover.hidden = false;
    status.textContent = '启动失败，请重新加载';
    document.getElementById('deployRetry').hidden = false;
  }
}
document.getElementById('deployRetry').onclick = () => location.reload();
boot();

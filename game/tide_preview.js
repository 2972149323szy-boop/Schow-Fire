// Separate launch option, V1. Both participants opt in. No position or spotting data is sent.
export function createTide() {
  const label = document.querySelector('#pMain .play small');
  label.textContent = '听潮试玩  /  双方开启后生效';
  const banner = document.createElement('div');
  banner.id = 'tideHint';
  banner.className = 'hidden';
  banner.style.cssText = 'position:absolute;left:3vw;top:24%;padding:9px 14px 9px 10px;border-left:3px solid #ffd08a;background:linear-gradient(90deg,#10212bed,#10212bad);border-radius:2px 7px 7px 2px;color:white;text-shadow:0 1px 2px #000;pointer-events:none';
  banner.innerHTML = '<div style="display:flex;align-items:center;gap:11px"><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="13" stroke="#ffd08a88" fill="none"/><path fill="#ffd08a" d="M14 4 21 22 14 18 7 22Z"/></svg><div><div style="color:#ffd08a;font:bold 12px system-ui;letter-spacing:1px">听潮 · 双方提示</div><strong style="font:600 16px system-ui">中央拱桥</strong></div></div>';
  const arrow = banner.querySelector('svg');
  document.getElementById('hud').append(banner);
  let since = null, suppressed = false, shown = false, checkAt = 0, peerAt = -Infinity;
  const hide = () => { if (shown) banner.classList.add('hidden'); shown = false; };
  function restart() {
    since = null;
    suppressed = false;
    hide();
  }
  // Both clients independently observe actual weapons use. No prompt repeats during one lull.
  return {
    peer(enabled) { peerAt = enabled ? performance.now() : -Infinity; },
    restart,
    tick(active, me, inSight) {
      const now = performance.now();
      if (!active || now - peerAt > 1000) { restart(); return; }
      since ??= now;
      const elapsed = now - since;
      if (elapsed < 12000 || elapsed >= 18000) { hide(); return; }
      if (!suppressed && now >= checkAt) {
        checkAt = now + 100;
        // Skip the rest of this cue if a fight is already in view.
        if (inSight()) suppressed = true;
      }
      if (suppressed) { hide(); return; }
      const { x, y, z } = me.pos;
      if (Math.hypot(x, z) < 3.5 && y > 3) { suppressed = true; hide(); return; }
      if (!shown) { banner.classList.remove('hidden'); shown = true; }
      arrow.style.transform = 'rotate(' + (me.yaw - Math.atan2(x, z)) + 'rad)';
    }
  };
}

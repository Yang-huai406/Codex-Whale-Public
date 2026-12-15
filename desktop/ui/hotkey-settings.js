(() => {
  'use strict';
  async function open() {
    const bridge = window.whaleDesktop, dialog = document.createElement('dialog'); dialog.className = 'whale-v3-dialog';
    const title = document.createElement('h2'); title.textContent = '显示 / 隐藏快捷键';
    const help = document.createElement('p'); help.textContent = '快捷键单独保存。取消或 Esc 不改变当前设置；禁用后仍可通过托盘显示或恢复小鲸鱼。';
    const label = document.createElement('label'), enabled = document.createElement('input'); enabled.type = 'checkbox'; label.append(enabled, '启用全局快捷键');
    const keyLabel = document.createElement('label'); keyLabel.textContent = '组合键'; const key = document.createElement('input'); key.type = 'text'; key.maxLength = 120; key.placeholder = 'Ctrl+Alt+W'; key.setAttribute('aria-label', '显示或隐藏快捷键'); keyLabel.append(key);
    const current = document.createElement('p'); current.textContent = '正在读取当前注册状态…';
    const feedback = document.createElement('p'); feedback.setAttribute('role', 'status');
    const actions = document.createElement('div'); actions.className = 'dialog-actions';
    const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = '恢复默认';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消';
    const save = document.createElement('button'); save.type = 'button'; save.textContent = '保存'; save.className = 'primary'; save.disabled = true;
    const defaultKey = bridge?.platform === 'darwin' ? 'Command+Option+W' : 'Control+Alt+W';
    let alive = true, pending = false;
    reset.onclick = () => { enabled.checked = true; key.value = defaultKey; key.disabled = false; feedback.textContent = '保存后恢复默认快捷键。'; };
    enabled.onchange = () => { key.disabled = !enabled.checked; };
    cancel.onclick = () => dialog.close();
    save.onclick = async () => {
      if (pending || !alive) return;
      pending = true; save.disabled = true; reset.disabled = true; cancel.disabled = true;
      try {
        const result = await bridge.saveHotkeys({ enabled: enabled.checked, accelerator: key.value });
        if (!alive) return;
        if (!result?.ok) { feedback.textContent = result?.error || '快捷键未能保存，请重试。'; return; }
        window.whaleToast?.(result.config.enabled ? '快捷键已保存并生效。' : '全局快捷键已禁用。'); dialog.close();
      } catch { if (alive) feedback.textContent = '快捷键保存失败，请重试。'; }
      finally { pending = false; if (alive) { save.disabled = false; reset.disabled = false; cancel.disabled = false; } }
    };
    dialog.addEventListener('cancel', event => { if (pending) event.preventDefault(); });
    // input.js owns keyboard focus across all open dialogs. Closing this child
    // must not disable native focus while its preferences dialog remains open.
    dialog.addEventListener('close', () => { alive = false; dialog.remove(); });
    actions.append(reset, cancel, save); dialog.append(title, help, label, keyLabel, current, feedback, actions); document.body.append(dialog); dialog.showModal();
    try {
      if (typeof bridge?.getHotkeys !== 'function' || typeof bridge?.saveHotkeys !== 'function') throw new Error('unsupported');
      const result = await bridge.getHotkeys(); if (!alive) return dialog;
      if (!result?.ok || !result.config) throw new Error('unavailable');
      enabled.checked = result.config.enabled; key.value = result.config.accelerator; key.disabled = !enabled.checked;
      current.textContent = result.registered ? '当前已注册：' + result.activeAccelerator : result.config.enabled ? '当前快捷键未注册成功。' : '当前已禁用全局快捷键。';
      feedback.textContent = result.error || ''; save.disabled = false;
    } catch { if (alive) { current.textContent = '快捷键状态无法读取。'; feedback.textContent = '请使用更新后的桌面挂件打开此设置。'; reset.disabled = true; enabled.disabled = true; key.disabled = true; } }
    return dialog;
  }
  window.WhaleHotkeys = { open };
})();

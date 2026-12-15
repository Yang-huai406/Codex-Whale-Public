(() => {
  'use strict';
  const subscription = typeof window !== 'undefined' ? window.WhaleSubscriptionView : require('./subscription-view.js');
  const validMode = value => value === 'api' || value === 'subscription';
  const { windowText, tokenText, quotaLabel, bubbleValues, refreshMessage } = subscription;
  function noticeText(value) {
    if (!value || value.notify === false) return '';
    if (value.failureKind === 'high-demand') return '挤不进去...';
    const tokens = tokenText(value.tokens);
    return tokens === '暂无记录' ? '本轮 token 暂无记录' : '本轮本机已观测：' + tokens;
  }
  const bubbleModules = Object.freeze({
    'quota5h': { label: '5 小时剩余', token: 'quota_5h_remaining', tpl: '5 小时剩余 {quota_5h_remaining}' },
    'quotaWeek': { label: '每周剩余', token: 'quota_week_remaining', tpl: '每周剩余 {quota_week_remaining}' },
    'reset5h': { label: '5 小时重置时间', token: 'quota_5h_reset', tpl: '重置 {quota_5h_reset}' },
    'resetWeek': { label: '每周重置时间', token: 'quota_week_reset', tpl: '周重置 {quota_week_reset}' },
    'tokens5h': { label: '本机滚动 5 小时 token', token: 'tokens_5h', tpl: '本机 5 小时 {tokens_5h}' },
    'tokens7d': { label: '本机近 7 天 token', token: 'tokens_7d', tpl: '本机 7 天 {tokens_7d}' }
  });
  function defaultBubbleModules() {
    return [
      { type: 'text', text: 'Codex 订阅', size: 8, bold: true, color: '#203170' },
      { type: 'quota5h', tpl: bubbleModules.quota5h.tpl, size: 8, bold: true, color: '#203170' },
      { type: 'quotaWeek', tpl: bubbleModules.quotaWeek.tpl, size: 6, color: '#536ba9' }
    ];
  }
  function turnNoticeModules(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.notify === false) return [];
    const tokens = Number.isSafeInteger(value.tokens) && value.tokens >= 0 ? value.tokens : null;
    const status = value.failureKind === 'high-demand' ? '挤不进去...' : value.completionKind === 'failed' ? '本轮失败' : value.completionKind === 'cancelled' ? '本轮已取消' : '本轮已完成';
    const context = /^[a-f0-9]{8}$/.test(value.conversationRef || '') ? '对话 ' + value.conversationRef : '本机记录';
    return [
      { type: 'text', text: '本轮已观测用量', size: 8, bold: true, color: '#203170' },
      { type: 'text', text: tokenText(tokens), size: 11, bold: true, color: '#203170' },
      { type: 'text', text: status + ' · ' + context, size: 3, color: '#536ba9' },
    ];
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { validMode, windowText, tokenText, noticeText, quotaLabel, refreshMessage, bubbleModules, bubbleValues, defaultBubbleModules, turnNoticeModules };
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const key = 'dshw-account-view';
  let mode = 'api', switching = false;
  let modeButtons = [], status = null, modeRevision = 0;
  try { const saved = localStorage.getItem(key); if (validMode(saved)) mode = saved; } catch {}
  function text(parent, tag, value) { const el = document.createElement(tag); el.textContent = value; parent.append(el); return el; }
  function close() { window.dispatchEvent(new Event('whale-subscription-bubble-close')); }
  function toggleBubble() {
    if (mode !== 'subscription') return false;
    window.dispatchEvent(new Event('whale-subscription-bubble'));
    return true;
  }
  function updateButtons() { for (const button of modeButtons) { button.disabled = switching; button.setAttribute('aria-pressed', String(button.dataset.mode === mode)); } for(const el of document.querySelectorAll('[data-account-api]'))el.hidden=mode==='subscription';
    document.documentElement.dataset.accountMode = mode;
    for (const el of document.querySelectorAll('.whale-mode-description')) el.textContent = mode === 'subscription' ? '查看 5 小时 / 周额度与本机 token 用量' : '查看当前 API 余额与消费记录';
    for (const el of document.querySelectorAll('.whale-mode-open')) el.textContent = mode === 'subscription' ? '查看订阅额度 →' : '配置 API 余额 →';
  }
  function commit(next) {
    const changed = next !== mode;
    mode = next; try { localStorage.setItem(key, mode); } catch {}
    if (changed) subscription.invalidate();
    updateButtons();
    if (changed) window.dispatchEvent(new CustomEvent('whale-account-view', { detail: { mode } }));
  }
  async function setMode(next) {
    if (!validMode(next) || switching) return false;
    modeRevision++; switching = true; updateButtons(); if (status) status.textContent = '正在保存…';
    try {
      const response = await fetch('/api/display-mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: next }) });
      if (!response.ok) throw Error('切换失败，请重试');
      const result = await response.json();
      if (result.ok === false || (result.mode || result.displayMode) !== next) throw Error('模式未保存，请重试');
      commit(next); if (status) status.textContent = next === 'subscription' ? '已切换。点击下方按钮查看额度。' : '已切换为 API 余额模式。'; return true;
    } catch (e) { if (status) status.textContent = e.message || '切换失败，请重试'; return false; }
    finally { switching = false; updateButtons(); }
  }
  function refresh(options) { return mode === 'subscription' ? subscription.refresh(options) : Promise.resolve(null); }
  function notice(value) {
    if (mode !== 'subscription' || !value || typeof value !== 'object' || Array.isArray(value) || value.notify === false) return;
    window.dispatchEvent(new CustomEvent('whale-subscription-turn-notice', { detail: value }));
    refresh();
  }
  function init() {
    const style = document.createElement('style'); style.textContent = `.whale-account-menu button{cursor:pointer;border:1px solid #9fcbd5;border-radius:8px;padding:5px 9px;background:#fff;color:#173d48}.whale-account-menu{font:12px/1.5 system-ui;padding:5px}.whale-account-menu summary{cursor:pointer}.whale-account-menu button[aria-pressed=true]{background:#237f91;color:white}.whale-account-menu small{display:block;max-width:230px;margin-top:5px}`; document.head.append(style);
    const menu = document.querySelector('.dshwv-menu');
    if (menu) {
      const details = text(menu, 'section', ''); details.className = 'whale-account-menu'; text(details, 'strong', '小鲸鱼 · 控制面板'); menu.prepend(details);
      const row = text(details, 'div', ''); row.setAttribute('role', 'group'); row.setAttribute('aria-label', '额度展示模式');
      for (const [value, label] of [['api', 'API 余额'], ['subscription', 'Codex 订阅']]) { const button = text(row, 'button', label); button.dataset.mode = value; button.onclick = () => setMode(value); modeButtons.push(button); }
      text(details, 'p', '').className = 'whale-mode-description';
      const open = text(details, 'button', ''); open.className = 'whale-mode-open'; open.onclick = () => window.dispatchEvent(new Event(mode === 'subscription' ? 'whale-open-insights' : 'whale-open-settings'));
      status = text(details, 'small', '切换展示模式，不修改登录账号。'); status.setAttribute('role', 'status'); updateButtons();
      const view = menu.querySelector('.dshwv-menuview');
      if (view) {
        const rows = [...view.children];
        const groups = ['外观与位置', '声音与气泡', '用量与资源'].map(label => {
          const group = document.createElement('details'); group.className = 'whale-menu-group';
          text(group, 'summary', label); view.append(group); return group;
        });
        groups[0].open = true;
        for (const child of rows) {
          if (child.classList.contains('dshwv-menu-sep')) { child.remove(); continue; }
          const label = child.textContent;
          const index = /音效|音量|气泡|消耗提示|声音/.test(label) ? 1 : /币种|汇率|资源|工坊|API|额度|峰谷/.test(label) ? 2 : 0;
          groups[index].append(child);
        }
      }
    }
    const initialRevision = modeRevision;
    fetch('/api/display-mode', { cache: 'no-store' }).then(async response => { if (!response.ok) return; const data = await response.json(); const next = data.mode || data.displayMode; if (validMode(next) && !switching && modeRevision === initialRevision) commit(next); }).catch(() => {});
    window.addEventListener('whale-mode-changing', close);
  }
  window.WhaleAccountView = { get mode() { return mode; }, get snapshot() { return subscription.snapshot(); }, toggleBubble, refresh, notice, close, setMode, quotaLabel, refreshMessage, bubbleModules, bubbleValues, defaultBubbleModules, turnNoticeModules };
  // Deferred scripts run at readyState=interactive before the widget creates its menu.
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();
})();

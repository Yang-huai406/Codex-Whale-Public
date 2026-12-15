(() => {
  'use strict';
  function text(parent, tag, value) { const el = document.createElement(tag); el.textContent = value; parent.append(el); return el; }
  function time(value) { if (!value) return '未知'; const d = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value); return Number.isFinite(d.getTime()) ? d.toLocaleString() : '未知'; }
  function switchDesktop(command) {
    const expected=command==='desktop'?'standalone':'follow-codex';
    return new Promise((resolve,reject)=>{
      const clean=()=>{clearTimeout(timer);window.removeEventListener('whale-desktop-mode',done);};
      const done=e=>{if(e.detail===expected){clean();requestAnimationFrame(()=>requestAnimationFrame(resolve));}};
      const timer=setTimeout(()=>{clean();reject(Error('切换尚未完成，请稍后重试或查看运行状态'));},8000);
      window.addEventListener('whale-desktop-mode',done);
      window.dispatchEvent(new Event('whale-mode-changing'));
      Promise.resolve(window.whaleDesktop.command(command)).then(result=>{if(result===false||result?.ok===false){clean();reject(Error('切换未完成'));}},e=>{clean();reject(e);});
    });
  }
  function open() {
    const mode = window.WhaleAccountView?.mode, subscription = window.WhaleSubscriptionView;
    const dialog = document.createElement('dialog'); dialog.className = 'whale-v3-dialog';
    text(dialog, 'h2', window.WhaleAccountView?.mode==='subscription'?'会员额度详情':'DeepSeek 峰谷'); const content = document.createElement('div'); dialog.append(content);
    const actions = document.createElement('div'); actions.className = 'dialog-actions'; const refresh = text(actions, 'button', '刷新'), close = text(actions, 'button', '关闭'); dialog.append(actions);
    let generation = 0;
    function renderSubscription() {
      if (!dialog.isConnected || mode !== window.WhaleAccountView?.mode) return;
      const sub = subscription.snapshot(); content.replaceChildren();
      text(content, 'h3', 'Codex 订阅');
      if (sub.status !== 'ready' || sub.scanLimited || sub.windows.some(w => w.stale)) text(content, 'p', sub.reason);
      for (const item of sub.windows) {
        const box = text(content, 'section', ''); text(box, 'strong', item.label);
        text(box, 'p', subscription.windowText(item));
        if (item.usedPercent !== null) { const progress = document.createElement('progress'); progress.max = 100; progress.value = item.usedPercent; progress.setAttribute('aria-label', item.label + '已用'); box.append(progress); }
        text(box, 'p', '重置时间：' + item.resetText);
        if (item.observedAt !== null) text(box, 'small', '最近观测：' + subscription.date(item.observedAt));
        if (item.stale) text(box, 'p', item.statusText + '；这里显示本机最近观测到的官方快照，不表示订阅到期。');
      }
      text(content, 'h3', '本机已观测 token（近 7 天）');
      for (const [key, label] of Object.entries({ total: '总量', input: '输入', output: '输出', cachedInput: '缓存输入', reasoningOutput: '推理输出', last5Hours: '滚动 5 小时' })) text(content, 'p', label + '：' + subscription.tokenText(sub.tokens[key], sub.tokens.complete));
      if (sub.tokens.complete === false) text(content, 'p', '扫描结果不完整，目前显示部分已观测记录。');
      text(content, 'small', '本机观测不包含其他设备的全部用量。缓存输入、推理输出可能为输入/输出的子集；不要重复相加。官方百分比不能换算为固定的剩余 token。');
    }
    async function load(force = false) {
      const own = ++generation; refresh.disabled = true; content.replaceChildren(); text(content, 'p', '正在读取…');
      try {
        if (mode === 'subscription') {
          const result = await subscription.refresh({ force });
          if (own === generation && dialog.isConnected && mode === window.WhaleAccountView?.mode) {
            renderSubscription(); if (force) window.whaleToast?.(subscription.refreshMessage(result));
          }
          return;
        }
        const response = await fetch('/api/insights', { cache: 'no-store' }); if (!response.ok) throw Error('暂时无法读取额度'); const data = await response.json();
        if (own !== generation || !dialog.isConnected || mode !== window.WhaleAccountView?.mode) return; content.replaceChildren();
        if(mode!=='subscription') {
          const p=data.pricing||{};
          if(p.visible){text(content,'p',p.phase==='peak'?'当前为高峰期':p.phase==='off-peak'?'当前为谷期':'规则待更新');text(content,'p','下次切换：'+time(p.nextChangeAt));text(content,'p',p.note||'');}
          else text(content,'p','当前 API 没有适用的峰谷时段。');
          return;
        }
      } catch (error) { if (own === generation) { content.replaceChildren(); text(content, 'p', error.message || '读取失败，请稍后重试'); } }
      finally { if (own === generation) refresh.disabled = false; }
    }
    const unsubscribe = mode === 'subscription' ? subscription.onChange(renderSubscription) : () => {};
    const modeChanged = () => dialog.close(); window.addEventListener('whale-account-view', modeChanged);
    const timer = setInterval(() => { if (dialog.isConnected && !document.hidden) load(); }, 30000);
    refresh.onclick = () => load(true); close.onclick = () => dialog.close();
    dialog.onclose = () => { generation++; clearInterval(timer); unsubscribe(); window.removeEventListener('whale-account-view', modeChanged); dialog.remove(); };
    document.body.append(dialog); dialog.showModal(); load();
  }
  const menu = document.querySelector('.dshwv-menu');
  if (menu) {
    const container = menu.querySelector('.dshwv-menu-root') || menu.firstElementChild || menu;
    const row = document.createElement('div'); row.className = 'dshwv-menu-row';
    const feedback = text(row, 'button', '音效与手感'), insights = text(row, 'button', '会员额度详情'); feedback.className = insights.className = 'dshwv-sound';
    feedback.onclick = () => window.WhaleFeedback.open(); insights.onclick = open; container.append(row);
    const accountModeChanged=async()=>{
      const member=window.WhaleAccountView?.mode==='subscription';insights.textContent=member?'会员额度详情':'峰谷时段';insights.hidden=!member;
      if(!member){try{const p=await fetch('/api/pricing').then(r=>r.json());if(window.WhaleAccountView?.mode!=='subscription')insights.hidden=!p.visible;}catch{}}
    };
    accountModeChanged(); window.addEventListener('whale-account-view',accountModeChanged);setInterval(accountModeChanged,60000);
    if (window.whaleDesktop?.command) {
      const modeRow = document.createElement('div'); modeRow.className = 'dshwv-menu-row';
      for (const [command, label] of [['desktop', '进入桌面'], ['follow', '跟随 Codex']]) {
        const button = text(modeRow, 'button', label); button.className = 'dshwv-sound';
        button.onclick = async () => { button.disabled=true; try { await switchDesktop(command); window.whaleToast?.(command === 'desktop' ? '已切换为独立桌面模式' : '已切换为跟随 Codex'); } catch (e) { window.whaleToast?.(e.message); } finally {button.disabled=false;} };
      }
      container.append(modeRow);
    }
  }
  window.addEventListener('whale-open-insights', open);
})();

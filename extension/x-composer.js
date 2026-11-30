// Shared by the desktop publisher and the extension's isolated world.
void (globalThis.fanzyXComposer = function ({all, visible, unique, name, wait, fill}) {
  const dialogs = 'dialog,[role="dialog"],[aria-modal="true"]';
  const scheduleLabel = /^(Schedule|排程|安排|定时|定时发布|預約|預定)$/i;
  const usable = node => node && !node.disabled && node.getAttribute('aria-disabled') !== 'true';

  function editors(root) {
    const old = all('[data-testid="tweetTextarea_0"]', root).map(node =>
      node.matches('[contenteditable="true"],textarea') ? node : node.querySelector('[contenteditable="true"],textarea'));
    const modern = root === document ? [] : all('textarea[aria-multiline="true"][placeholder][aria-label]', root)
      .filter(node => node.placeholder && node.placeholder === node.getAttribute('aria-label'));
    return [...new Set([...old, ...modern].filter(visible))];
  }

  function selectComposer() {
    const candidates = all(dialogs).filter(node => visible(node) && editors(node).length);
    const root = unique(candidates.filter(node => !candidates.some(other => other !== node && node.contains(other))), 'X 发帖弹窗');
    // The inline home editor can mount before the compose modal on this route.
    if (!root && /^\/compose\/(post|tweet)\/?$/.test(location.pathname)) return null;
    const editor = unique(editors(root || document), 'X 发帖窗口内的文案框');
    return editor && {root: root || document, editor};
  }

  function uploadInput(root, video) {
    // X hides the file input itself from accessibility, alongside the visible Add media button.
    const inputs = all('input[type="file"]', root).filter(node =>
      !node.disabled && !node.hasAttribute('inert') && !node.parentElement?.closest('[aria-hidden="true"],[inert],[hidden]'));
    const legacy = inputs.filter(node => node.dataset.testid === 'fileInput');
    const media = video ? /^(?:video\/|\.(?:mp4|mov)$)/i : /^(?:image\/|\.(?:jpe?g|png|webp|gif)$)/i;
    return unique(legacy.length ? legacy : inputs.filter(node => node.accept.split(',').some(type => media.test(type.trim()))), 'X 素材上传控件');
  }

  async function readyComposer(video = false) {
    const composer = await wait(selectComposer, 'X 发帖窗口');
    if (!composer.editor.matches('textarea[aria-multiline="true"]')) return composer;
    // The server-rendered modal accepts DOM assignments before X handles them.
    // Its Add media handler routes a click to the real input once it is ready.
    return wait(() => {
      const live = selectComposer();
      if (!live) return null;
      const input = uploadInput(live.root, video);
      const add = unique(all('button,[role="button"]', live.root).filter(node =>
        visible(node) && usable(node) && /^(Add media|添加媒体|添加媒体文件|新增媒體|加入媒體|メディアを追加|미디어 추가)$/i.test(name(node).trim())), 'X 添加媒体按钮');
      if (!input || !add) return null;
      let activated = false;
      function interceptPicker(event) {
        if (!event.target.matches?.('input[type="file"]')) return;
        event.preventDefault();
        activated = event.target === input;
      }
      live.root.addEventListener('click', interceptPicker, true);
      try { add.click(); } finally { live.root.removeEventListener('click', interceptPicker, true); }
      return activated ? live : null;
    }, 'X 发帖窗口接收图片和文案');
  }

  function photoPreviews(root, files) {
    const nodes = all('[data-testid="tweetPhoto"],[data-testid="attachments"] img,img[alt][src^="blob:"]', root)
      .filter(node => visible(node) && (node.closest('[data-testid="tweetPhoto"],[data-testid="attachments"]') ||
        files.some(file => node.alt.includes(file.name))));
    return nodes.filter(node => !nodes.some(parent => parent !== node && parent.contains(node)))
      .filter(node => (node.matches('img') ? [node] : all('img', node)).every(img => img.complete && img.naturalWidth > 0));
  }

  function finalButton(root, scheduled) {
    const marked = unique(all('[data-testid="tweetButton"],[data-testid="tweetButtonInline"]', root).filter(visible), 'X 发帖窗口内的发布按钮');
    if (marked) return !scheduled || scheduleLabel.test(name(marked).trim()) ? marked : null;
    if (root === document) return null;
    const label = scheduled ? scheduleLabel : /^(Post|发帖|发布|發佈|發布|發文|發佈貼文)$/i;
    return unique(all('button,[role="button"]', root).filter(node => visible(node) && label.test(name(node).trim()) &&
      node.closest(dialogs) === root), 'X 发帖窗口内的发布按钮');
  }

  function success(scheduled, root = document) {
    const pattern = scheduled ? /^(?:Your post (?:will be sent|was scheduled)\b|你的(?:帖子|推文)将于|你的(?:貼文|推文)將於|已排程|已安排定时)/i :
      /^(?:Your post was sent(?:\. You have 1 hour to make any edits)?|你的(?:帖子|推文)已发送|你的(?:貼文|推文)已傳送)[.!。！]?$/i;
    const selector = '[data-testid="toast"],[data-sonner-toast],[role="alert"],[role="status"]';
    const containingNotice = root.closest?.(selector);
    const notices = containingNotice ? [containingNotice] : all(selector, root);
    return notices.some(notice =>
      visible(notice) && !notice.closest('article,[role="article"]') &&
      [notice, ...all('*', notice)].some(node => visible(node) && pattern.test(node.textContent.trim())));
  }

  async function fillDescriptions(root, count, text) {
    const buttons = scope => all('button,[role="button"]', scope).filter(visible);
    const add = await wait(() => unique(buttons(root).filter(node =>
      /^(Add descriptions?|添加描述|新增描述)$/i.test(name(node).trim())), 'X 图片描述入口'), 'X 图片描述入口');
    add.click();
    let previous;
    for (let index = 0; index < count; index++) {
      const field = await wait(() => {
        const open = all(dialogs).filter(visible);
        // First-use education covers the description editor. Close just this prompt.
        const hint = open.find(panel => all('h1,h2,h3,[role="heading"]', panel).some(heading =>
          heading.closest(dialogs) === panel && /^(Add descriptions|添加描述|新增描述)$/i.test(heading.textContent.trim())));
        if (hint) {
          const close = unique(buttons(hint).filter(node => /^(Close|关闭|關閉)$/i.test(name(node).trim())), 'X 图片描述提示');
          close?.click();
          return null;
        }
        return unique(all('textarea').filter(node => visible(node) && node !== previous &&
          node.closest(dialogs) && node.closest(dialogs) !== root && /^(Description|描述|說明)$/i.test(name(node).trim())), 'X 图片描述');
      }, 'X 图片描述框');
      await fill(field, text);
      if (field.value !== text) throw Error('X 图片描述未完整写入');
      const panel = field.closest(dialogs);
      const save = await wait(() => unique(buttons(panel).filter(node => usable(node) && /^(Save|保存|儲存)$/i.test(name(node).trim())), 'X 保存图片描述'), 'X 保存图片描述');
      save.click();
      previous = field;
    }
    await wait(() => !visible(previous), 'X 图片描述保存完成');
  }

  async function setCalendar(root, date) {
    const locale = document.documentElement.lang || navigator.language;
    const fullDate = new Intl.DateTimeFormat(locale, {calendar:'gregory', weekday:'long', year:'numeric', month:'long', day:'numeric'});
    const monthName = new Intl.DateTimeFormat(locale, {calendar:'gregory', year:'numeric', month:'long'});
    const buttons = () => all('button', root).filter(visible);
    const labelled = label => unique(buttons().filter(node => name(node).trim() === label), 'X 日历按钮');
    const day = () => unique(all('[role="gridcell"] button', root).filter(node =>
      visible(node) && name(node).trim() === fullDate.format(date) && usable(node)), 'X 排程日期');
    // A fresh picker opens on its default date, which can cross a month boundary.
    const today = new Date();
    const month = new Date(today.getFullYear(), today.getMonth(), 1, 12);
    if (!labelled(monthName.format(month))) month.setMonth(month.getMonth() + 1);
    while (!day()) {
      if (!labelled(monthName.format(month))) throw Error('无法识别 X 排程日历显示的月份');
      const delta = (date.getFullYear() - month.getFullYear()) * 12 + date.getMonth() - month.getMonth();
      if (!delta) throw Error('X 日历中指定的排程日期不可用');
      const arrow = delta > 0 ? /^(Next month|下个月|下個月|下月)$/i : /^(Previous month|上个月|上個月|上月)$/i;
      const next = unique(buttons().filter(node => arrow.test(name(node).trim())), 'X 日历翻月按钮');
      if (!usable(next)) throw Error('指定日期超出 X 排程日历范围');
      next.click();
      month.setMonth(month.getMonth() + Math.sign(delta));
      await wait(() => labelled(monthName.format(month)), 'X 排程月份');
    }
    day().click();
    const selected = () => day()?.closest('[role="gridcell"]')?.getAttribute('aria-selected') === 'true';
    await wait(selected, 'X 排程日期确认');
    const time = () => unique(all('input[type="time"]', root).filter(visible), 'X 排程时间');
    const value = [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
    const input = await wait(time, 'X 排程时间');
    await fill(input, value);
    input.blur(); // The minute-precision picker commits its time on blur.
    await wait(() => selected() && time()?.value === value && time().checkValidity(), 'X 排程日期和时间确认');
    const confirm = await wait(() => unique(buttons().filter(node => usable(node) && scheduleLabel.test(name(node).trim())), 'X 确认时间按钮'), 'X 确认时间按钮');
    confirm.click();
    await wait(() => !visible(root), 'X 排程日历关闭');
  }

  return {readyComposer, uploadInput, photoPreviews, finalButton, success, fillDescriptions, setCalendar};
});

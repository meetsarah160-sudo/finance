// ==================== Finance OS · 原版紫蓝主题无损进化升级层 (v1.5) ====================
// 100% 保留原版全部 9,016 行功能、Supabase 安全契约与 54 项回归保障，纯增量叠加 5 大定制升级

(function () {
  'use strict';

  let upgSelectedMonth = null;
  let upgBatchRows = [];
  let upgSandboxMode = false;
  let upgSandboxDirty = false;
  let upgSandboxGuardsInstalled = false;
  let upg2027DraftOpen = false;

  function upgIsSandboxUrl() {
    return ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
      new URLSearchParams(window.location.search).get('sandbox') === '1';
  }

  function upgSandboxUser() {
    return (typeof currentUser !== 'undefined' && currentUser) ? currentUser : '当前用户';
  }

  function upgSbxKey(suffix) {
    return 'finance_sbx_' + upgSandboxUser() + '_' + suffix;
  }

  // ==================== 1. 本地控费与三年路线偏好（仅存 localStorage，不污染云端 reviewData） ====================
  function upgDefaultPrefs() {
    return {
      varMonthlyTarget: null, // 默认按当前账本年度预算「日常+弹性」16 项月均动态计算
      capPreMove: null,
      varTargetMode: 'budget2026',
      varTargetVersion: 2,
      bufferTarget: 40000,
      expectedReturn: 10,
      target2027: 1000000,
      target2028: 1420000,
      target2029: 2000000,
      customBaseFund: null,
      reminders: null // null 时自动按已登录账本的房租与保费周期动态推导
    };
  }

  function upgGetPrefs() {
    const key = (upgSandboxMode || upgIsSandboxUrl())
      ? upgSbxKey('prefs')
      : ('finance_upg_prefs_' + upgSandboxUser());
    const def = upgDefaultPrefs();
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return def;
      if (Number(parsed.varTargetVersion || 0) < 2) {
        const legacyRaw = parsed.varMonthlyTarget ?? parsed.capPreMove;
        const legacyNum = legacyRaw == null ? NaN : Number(legacyRaw);
        const isLegacyDefault =
          legacyRaw == null ||
          !Number.isFinite(legacyNum) ||
          legacyNum <= 0 ||
          Math.round(legacyNum) === 6000 ||
          Math.round(legacyNum) === 6500;
        const migrated = isLegacyDefault
          ? { ...def, ...parsed, varMonthlyTarget: null, capPreMove: null, varTargetMode: 'budget2026', varTargetVersion: 2 }
          : { ...def, ...parsed, varMonthlyTarget: Math.round(legacyNum * 100) / 100, capPreMove: Math.round(legacyNum * 100) / 100, varTargetMode: 'custom', varTargetVersion: 2 };
        try { localStorage.setItem(key, JSON.stringify(migrated)); } catch {}
        return migrated;
      }
      const merged = { ...def, ...parsed };
      if (!parsed.varTargetMode && parsed.varMonthlyTarget != null && Number.isFinite(Number(parsed.varMonthlyTarget)) && Number(parsed.varMonthlyTarget) > 0) {
        merged.varTargetMode = 'custom';
      }
      return merged;
    } catch {
      return def;
    }
  }

  function upgSavePrefs(patch) {
    const key = (upgSandboxMode || upgIsSandboxUrl())
      ? upgSbxKey('prefs')
      : ('finance_upg_prefs_' + upgSandboxUser());
    const next = { ...upgGetPrefs(), ...patch };
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
    return next;
  }

  function upgCurYear() {
    return Number(localDateString().slice(0, 4));
  }

  // 取某一年的预算；该年没有单独版本时，用最近一年的版本
  function upgBudgetForYear(year) {
    const y = Number(year) || upgCurYear();
    const own = typeof rvBudget === 'function' ? rvBudget(y) : null;
    if (Array.isArray(own) && own.length) return { year: y, cats: own };
    const years = typeof rvState === 'function'
      ? Object.keys(rvState().budgetYears || {}).map(Number).filter(Number.isInteger).sort((m, n) => n - m)
      : [];
    const near = years.find(v => v <= y) ?? years[years.length - 1];
    const cats = near != null ? rvBudget(near) : null;
    if (Array.isArray(cats) && cats.length) return { year: near, cats };
    return { year: y, cats: (typeof categories !== 'undefined' && Array.isArray(categories)) ? categories : [] };
  }

  // 类目预算 = 每月金额 × 12 + 每年固定金额；没有填每月金额的旧预算按全年 ÷ 12 参考
  function upgCatSplit(c) {
    const yearly = Number(c?.yearly) || 0;
    if (c?.monthly == null) return { split: false, monthly: yearly / 12, fixed: 0, yearly };
    const monthly = Math.max(0, Number(c.monthly) || 0);
    return { split: true, monthly, fixed: Math.max(0, Math.round((yearly - monthly * 12) * 100) / 100), yearly };
  }

  function upgIsSplitBudget(cats) {
    return (cats || []).some(c => c.monthly != null);
  }

  function upgIsVarCat(c) {
    return ![1, 2, 3, 4, 5, 22, 23, 24].includes(Number(c.id));
  }

  function upgMonthlyVarTarget(year) {
    const p = upgGetPrefs();
    if (p.varTargetMode === 'budget2026' && p.varMonthlyTarget == null) {
      return upgBudgetMonthlyVarRef(year);
    }
    const v = Number(p.varMonthlyTarget ?? p.capPreMove);
    return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : upgBudgetMonthlyVarRef(year);
  }

  function upgBudgetMonthlyVarRef(year) {
    const { cats } = upgBudgetForYear(year);
    const sum = cats.filter(upgIsVarCat).reduce((s, c) => s + upgCatSplit(c).monthly, 0);
    return sum > 0 ? Math.round(sum * 100) / 100 : 8700;
  }

  function upgDiningMonthlyRef(year) {
    const { cats } = upgBudgetForYear(year);
    const cat9 = cats.find(c => Number(c.id) === 9);
    const m = cat9 ? upgCatSplit(cat9).monthly : 0;
    return m > 0 ? Math.round(m * 100) / 100 : 500;
  }

  function upgVarTargetSourceLabel(val, year) {
    const v = Math.round(Number(val) || 0);
    const b = upgBudgetForYear(year);
    if (Math.abs(v - Math.round(upgBudgetMonthlyVarRef(year))) <= 1) {
      return upgIsSplitBudget(b.cats) ? `${b.year} 年预算里每月都花的项目` : `${b.year} 原年度预算 16 项月均`;
    }
    return '自定义月度目标';
  }

  // 某个月「日常+弹性」和目标的对比。
  // 预算分了「每月」和「每年固定」时，旅行、礼物这类按全年额度看，不拿去和每月目标比。
  function upgVarCompare(ym) {
    const yr = String(ym).slice(0, 4);
    const { cats } = upgBudgetForYear(yr);
    const split = upgIsSplitBudget(cats);
    const target = upgMonthlyVarTarget(yr);
    const rows = (typeof expenses !== 'undefined' ? expenses : []).filter(e =>
      e.date && e.date.startsWith(yr) && e.date.slice(0, 7) <= ym && upgScope(e) === 'personal' && upgCatType(e) !== '刚性');
    const plan = new Map(cats.map(c => [Number(c.id), upgCatSplit(c)]));
    const byCat = new Map();
    let total = 0;
    for (const e of rows) {
      const c = Math.round((Number(e.amount) || 0) * 100);
      const m = e.date.slice(0, 7);
      if (m === ym) total += c;
      const id = Number(e.categoryId);
      if (!byCat.has(id)) byCat.set(id, {});
      byCat.get(id)[m] = (byCat.get(id)[m] || 0) + c;
    }
    let annualMonth = 0;
    let annualYtd = 0;
    if (split) {
      for (const [id, months] of byCat) {
        const p = plan.get(id);
        if (!p || !p.split || p.fixed <= 0) continue;
        const monthly = Math.round(p.monthly * 100);
        let left = Math.round(p.fixed * 100);
        for (const m of Object.keys(months).sort()) {
          // 只有全年额度的类目全部算全年额度；两种都有的，超过每月金额的部分先用全年额度
          const part = monthly <= 0 ? months[m] : Math.min(Math.max(0, months[m] - monthly), Math.max(0, left));
          left -= part;
          annualYtd += part;
          if (m === ym) annualMonth += part;
        }
      }
    }
    const annualBudget = split ? cats.filter(upgIsVarCat).reduce((s, c) => s + upgCatSplit(c).fixed, 0) : 0;
    return {
      split, target,
      total: total / 100,
      counted: Math.round(total - annualMonth) / 100,
      annualMonth: annualMonth / 100,
      annualYtd: annualYtd / 100,
      annualBudget: Math.round(annualBudget * 100) / 100
    };
  }

  function upgRenderRigidSub(stats, fmtShortAmt) {
    const items = [
      ['房租', stats.rent],
      ['水电通信', stats.util],
      ['社保', stats.social],
      ['商保', stats.ins]
    ];
    if (stats.carLoan > 0) items.push(['车贷', stats.carLoan]);
    return `<div class="upg-rigid-grid">${items.map(([lbl, val]) =>
      `<span class="upg-rigid-item"><span class="upg-rigid-lbl">${lbl}</span><span class="upg-rigid-val">¥${fmtShortAmt(val)}</span></span>`
    ).join('')}</div>`;
  }

  function upgMoney(n, digits = 2) {
    return (Number(n) || 0).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function upgFmtCurrency(n, digits = 2, showPlus = false) {
    const num = Number(n) || 0;
    const absStr = upgMoney(Math.abs(num), digits);
    if (num < 0) return `-¥${absStr}`;
    return `${showPlus && num > 0 ? '+' : ''}¥${absStr}`;
  }

  function upgIsMoneyMarketAsset(a) {
    if (!a) return false;
    return /(钱包|货基|货币|余额宝|余利宝|零钱通|运宝)/i.test(String(a.name || ''));
  }

  function upgPrimaryInvestAsset() {
    const list = typeof assets !== 'undefined' ? assets : [];
    return list.find(a => a.id === 'fund')
      || list.find(a => a.typeId === 'invest' && !upgIsMoneyMarketAsset(a))
      || null;
  }

  function upgGetLiquidStats() {
    const list = typeof assets !== 'undefined' ? assets : [];
    const bankCents = list
      .filter(a => a.typeId === 'liquid' && !upgIsMoneyMarketAsset(a))
      .reduce((s, a) => s + Math.round((Number(a.value) || 0) * 100), 0);
    const mmfAssets = list.filter(upgIsMoneyMarketAsset);
    const mmfCents = mmfAssets.reduce((s, a) => s + Math.round((Number(a.value) || 0) * 100), 0);
    const totalCents = bankCents + mmfCents;
    return {
      bank: bankCents / 100,
      mmf: mmfCents / 100,
      mmfName: mmfAssets[0]?.name || '在途货币基金',
      total: totalCents / 100,
      hasMmf: mmfCents > 0
    };
  }

  function upgMedian(nums) {
    const arr = (nums || []).map(Number).filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
    if (!arr.length) return 0;
    const mid = Math.floor(arr.length / 2);
    return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
  }

  function upgAddMonthsDate(dateStr, deltaMonths) {
    const parts = String(dateStr || '').split('-').map(Number);
    if (parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) return localDateString();
    const d = new Date(parts[0], parts[1] - 1 + deltaMonths, 1);
    const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const day = Math.min(parts[2], maxDay);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function upgInferNextRent() {
    const exps = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && Number(e.categoryId) === 1 && upgScope(e) === 'personal' && Number(e.amount) > 0)
      .sort((a, b) => b.date.localeCompare(a.date));
    if (!exps.length) return { hasRent: false, date: '', amount: 0, cadenceMonths: 1, monthlyEst: 0 };
    const recent = exps.slice(0, 4);
    const gaps = [];
    for (let i = 0; i < recent.length - 1; i++) {
      const diffDays = Math.round((new Date(recent[i].date + 'T00:00:00') - new Date(recent[i + 1].date + 'T00:00:00')) / 86400000);
      if (diffDays >= 20 && diffDays <= 130) gaps.push(diffDays);
    }
    const medGap = upgMedian(gaps);
    const cadenceMonths = medGap >= 70 ? 3 : 1;
    const regularAmt = Math.round(upgMedian(recent.slice(0, 3).map(e => Number(e.amount) || 0)) * 100) / 100;
    const today = localDateString();
    let nextDate = upgAddMonthsDate(recent[0].date, cadenceMonths);
    let guard = 0;
    while (nextDate < today && guard < 24) {
      nextDate = upgAddMonthsDate(nextDate, cadenceMonths);
      guard++;
    }
    return {
      hasRent: true,
      date: nextDate,
      amount: regularAmt,
      cadenceMonths,
      monthlyEst: Math.round((regularAmt / cadenceMonths) * 100) / 100,
      lastDate: recent[0].date
    };
  }

  function upgInferRentDeposit() {
    const exps = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && Number(e.categoryId) === 1 && upgScope(e) === 'personal' && Number(e.amount) > 0)
      .sort((a, b) => b.date.localeCompare(a.date));
    if (exps.length < 2) return null;
    const latestYr = exps[0].date.slice(0, 4);
    const yrRents = exps.filter(e => e.date.startsWith(latestYr));
    if (yrRents.length < 2) return null;
    const rentInfo = upgInferNextRent();
    const regularAmt = rentInfo.amount || upgMedian(yrRents.map(e => Number(e.amount) || 0));
    const minExtra = Math.max(500, (regularAmt / Math.max(1, rentInfo.cadenceMonths)) * 0.7);
    const withDep = yrRents.find(e => (Number(e.amount) || 0) - regularAmt >= minExtra);
    if (!withDep) return null;
    const extra = Math.round(((Number(withDep.amount) || 0) - regularAmt) * 100) / 100;
    return {
      date: withDep.date,
      totalPaid: Number(withDep.amount) || 0,
      amount: extra,
      expectedDate: upgAddMonthsDate(withDep.date, 12)
    };
  }

  function upgInferSocialMonthly() {
    const exps = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && Number(e.categoryId) === 24 && upgScope(e) === 'personal' && Number(e.amount) > 0)
      .sort((a, b) => b.date.localeCompare(a.date));
    if (!exps.length) return 0;
    const byMonth = {};
    for (const e of exps) {
      const ym = e.date.slice(0, 7);
      byMonth[ym] = (byMonth[ym] || 0) + (Number(e.amount) || 0);
    }
    const vals = Object.entries(byMonth).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6).map(x => x[1]);
    return Math.round(upgMedian(vals));
  }

  function upgDeriveUpcomingReminders() {
    const list = [];
    const today = localDateString();
    const rent = upgInferNextRent();
    if (rent.hasRent && rent.amount > 0) {
      list.push({
        date: rent.date,
        title: rent.cadenceMonths >= 3 ? '下期季度房租' : '下月房租',
        amount: rent.amount
      });
    }
    const dep = upgInferRentDeposit();
    if (dep && dep.expectedDate >= today) {
      list.push({
        date: dep.expectedDate,
        title: '租约到期 / 押金退回核对',
        amount: dep.amount
      });
    }
    const allExps = typeof expenses !== 'undefined' ? expenses : [];
    const oneYrAgo = upgAddMonthsDate(today, -12);
    const insRows = allExps
      .filter(e => e.date && e.date >= oneYrAgo && [4, 5].includes(Number(e.categoryId)) && Number(e.amount) >= 2000)
      .sort((a, b) => b.amount - a.amount);
    const seenYM = new Set();
    for (const e of insRows) {
      const nextDt = upgAddMonthsDate(e.date, 12);
      if (nextDt < today) continue;
      const key = `${e.categoryId}|${nextDt.slice(0, 7)}`;
      if (seenYM.has(key)) continue;
      seenYM.add(key);
      list.push({
        date: nextDt,
        title: Number(e.categoryId) === 5 ? '中端商业保险续期评估' : '基础保险续期提醒',
        amount: Math.round(Number(e.amount) || 0)
      });
    }
    return list.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  }

  function upgGetActiveReminders() {
    const prefs = upgGetPrefs();
    return Array.isArray(prefs.reminders) ? prefs.reminders : upgDeriveUpcomingReminders();
  }

  function ensureBudgetYearSelectId() {
    const budgetYearSel = document.querySelector('#annualScopeBudget select[aria-label="年度预算年份"]');
    if (budgetYearSel && budgetYearSel.id !== 'budgetYearSelect') {
      budgetYearSel.id = 'budgetYearSelect';
    }
  }

  function upgScope(e) {
    if (typeof expenseBudgetScope === 'function') return expenseBudgetScope(e);
    if (e.budgetScope === 'business' || e.budgetScope === 'personal') return e.budgetScope;
    return (Number(e.categoryId) === 3 || Number(e.categoryId) === 22) ? 'business' : 'personal';
  }

  function upgCatType(e) {
    const c = (typeof categories !== 'undefined' ? categories : []).find(x => String(x.id) === String(e.categoryId));
    return c ? c.type : (e.type || '弹性');
  }

  function upgLatestActiveMonth() {
    if (typeof expenses === 'undefined' || !expenses.length) return localDateString().slice(0, 7);
    let maxYM = '';
    for (const e of expenses) {
      if (e.date && e.date.length >= 7) {
        const ym = e.date.slice(0, 7);
        if (ym > maxYM) maxYM = ym;
      }
    }
    return maxYM || localDateString().slice(0, 7);
  }

  function upgAvailableMonths() {
    const s = new Set([localDateString().slice(0, 7)]);
    if (typeof expenses !== 'undefined') {
      for (const e of expenses) if (e.date && e.date.length >= 7) s.add(e.date.slice(0, 7));
    }
    if (typeof incomes !== 'undefined') {
      for (const i of incomes) if (i.date && i.date.length >= 7) s.add(i.date.slice(0, 7));
    }
    return Array.from(s).sort().reverse();
  }

  function upgDaysDiff(targetDate) {
    const today = new Date(localDateString() + 'T00:00:00');
    const t = new Date(targetDate + 'T00:00:00');
    return Math.round((t - today) / 86400000);
  }

  // ==================== 2. Header 下拉菜单交互 ====================
  window.toggleHeaderDataMenu = function (ev) {
    if (ev) ev.stopPropagation();
    const dd = document.getElementById('headerDataDropdown');
    if (dd) dd.classList.toggle('open');
  };

  document.addEventListener('click', () => {
    document.getElementById('headerDataDropdown')?.classList.remove('open');
  });

  // ==================== 3. 升级 1：总览页「本月日常控费驾驶舱 + 首屏缓冲垫与快记入口 + 快捷切月」 ====================
  function renderDashboardHeroExtras() {
    const mixEl = document.getElementById('upgHeroAssetMix');
    const bufEl = document.getElementById('upgHeroBufferBar');
    if (typeof assets !== 'undefined') {
      const liq = upgGetLiquidStats();
      const bank = liq.bank;
      const mmf = liq.mmf;
      const liquidTotal = liq.total;
      const investAsset = upgPrimaryInvestAsset();
      const investVal = assets.filter(a => a.typeId === 'invest' && !upgIsMoneyMarketAsset(a)).reduce((s, a) => s + (Number(a.value) || 0), 0);
      const insVal = assets.filter(a => a.id === 'insurance' || a.typeId === 'protect').reduce((s, a) => s + (Number(a.value) || 0), 0);
      const lentVal = assets.filter(a => a.id === 'lent' || a.typeId === 'receivable').reduce((s, a) => s + (Number(a.value) || 0), 0);
      const totalNet = typeof assetTotals === 'function' ? assetTotals().net : assets.reduce((s, a) => s + (Number(a.value) || 0), 0);
      const otherVal = Math.max(0, Math.round((totalNet - investVal - liquidTotal) * 100) / 100);
      const investPct = totalNet > 0 ? ((investVal / totalNet) * 100).toFixed(1) : '0.0';
      const investTitle = investAsset && investAsset.name ? investAsset.name.slice(0, 8) : '投资底仓';

      if (mixEl) {
        mixEl.innerHTML = `
          <div class="upg-hero-mix-item">
            <div class="upg-hero-mix-lbl">📈 ${escapeHtml(investTitle)}</div>
            <div class="upg-hero-mix-val">¥${(investVal / 10000).toFixed(2)}万</div>
            <div class="upg-hero-mix-sub">占比 ${investPct}%</div>
          </div>
          <div class="upg-hero-mix-item">
            <div class="upg-hero-mix-lbl">🛡️ 流动资金</div>
            <div class="upg-hero-mix-val">¥${(liquidTotal / 10000).toFixed(2)}万</div>
            <div class="upg-hero-mix-sub">日常应急备用</div>
          </div>
          <div class="upg-hero-mix-item">
            <div class="upg-hero-mix-lbl">🧾 保障+借出</div>
            <div class="upg-hero-mix-val">¥${(otherVal / 10000).toFixed(2)}万</div>
            <div class="upg-hero-mix-sub"><span class="upg-nowrap">保单 ¥${(insVal / 10000).toFixed(2)}万</span> + <span class="upg-nowrap">借出 ¥${(lentVal / 10000).toFixed(2)}万</span></div>
          </div>
        `;
      }

      if (bufEl) {
        const nextRent = upgInferNextRent();
        const rentReserve = nextRent.hasRent ? nextRent.amount : 0;
        const cashNow = upgCashNow(liquidTotal);
        const moved = Math.abs(cashNow.now - liquidTotal) >= 1;
        const afterRent = Math.round((cashNow.now - rentReserve) * 100) / 100;
        const safeOk = afterRent >= UPG_CASH_SAFE;
        const mmfNote = liq.hasMmf
          ? `<span class="upg-hero-buf-detail">（<span class="upg-nowrap">活期 ¥${upgMoney(bank, 0)}</span> · <span class="upg-nowrap">含${escapeHtml(liq.mmfName)} ¥${upgMoney(mmf)}</span>）</span>`
          : '';
        const rentTag = rentReserve > 0
          ? `<span class="upg-tag ${safeOk ? 'upg-tag-green' : 'upg-tag-orange'}">付${escapeHtml(nextRent.date.slice(5))}房租后 ¥${upgMoney(afterRent)}</span>`
          : `<span class="upg-tag ${safeOk ? 'upg-tag-green' : 'upg-tag-orange'}">可用备用金 ¥${upgMoney(cashNow.now)}</span>`;
        bufEl.innerHTML = `
          <div class="upg-hero-buffer-inner">
            <div class="upg-hero-buffer-main">
              <span>🛡️ <strong class="upg-nowrap">流动资金${moved ? '约' : ''} ¥${upgMoney(cashNow.now)}</strong></span>
              ${moved ? `<span class="upg-hero-buf-detail">（${escapeHtml(cashNow.regDate.slice(5))} 登记 ¥${upgMoney(liquidTotal, 0)}，减去之后记的账）</span>` : mmfNote}
            </div>
            <div class="upg-hero-buffer-actions">
              ${rentTag}
              <button type="button" class="upg-hero-chip" onclick="upgJumpToCashflow()">📅 12个月现金流日历</button>
            </div>
          </div>
        `;
      }
    }
    const chipsEl = document.getElementById('upgHeroQuickChips');
    if (chipsEl) {
      const chips = [
        { idx: 0, label: '☕ 咖啡 ¥25' },
        { idx: 1, label: '🚕 打车 ¥15' },
        { idx: 2, label: '🍜 外卖 ¥35' },
        { idx: 6, label: '🛒 超市 ¥50' }
      ];
      chipsEl.innerHTML = `<span style="font-size:12px;opacity:0.86;">一键入表单：</span>` +
        chips.map(c => `<button type="button" class="upg-hero-chip" onclick="upgQuickChip(${c.idx})">${c.label}</button>`).join('');
    }
  }

  window.upgQuickChip = function (idx) {
    if (typeof switchPage === 'function') switchPage('record');
    if (typeof quickRecord === 'function') quickRecord(idx);
  };

  function patchDashboardKPI() {
    const grid = document.getElementById('dashboardKPI');
    if (!grid || typeof expenses === 'undefined') return;
    const cards = grid.querySelectorAll('.kpi-card');
    if (cards.length < 4) return;
    const ym = upgLatestActiveMonth();
    let perVar = 0, perRigid = 0, bizTotal = 0;
    for (const e of expenses) {
      if (!e.date || !e.date.startsWith(ym)) continue;
      const sc = upgScope(e);
      const tp = upgCatType(e);
      if (sc === 'business') bizTotal += Number(e.amount) || 0;
      else if (tp === '刚性') perRigid += Number(e.amount) || 0;
      else perVar += Number(e.amount) || 0;
    }
    cards[3].innerHTML = `
      <div class="kpi-label">🧭 ${escapeHtml(ym)} 日常+弹性</div>
      <div class="kpi-value rv-value">¥${upgMoney(perVar)}</div>
      <p class="muted" style="font-size:12px;"><span class="upg-nowrap">刚性 ¥${upgMoney(perRigid, 0)}</span> · <span class="upg-nowrap">创业 ¥${upgMoney(bizTotal, 0)}</span></p>
    `;
  }

  function renderOverviewCockpit() {
    const box = document.getElementById('upgOverviewCockpit');
    if (!box || typeof expenses === 'undefined') return;

    const months = upgAvailableMonths();
    if (!upgSelectedMonth || !months.includes(upgSelectedMonth)) {
      const curYM = localDateString().slice(0, 7);
      const curCount = expenses.filter(e => e.date.startsWith(curYM)).length;
      upgSelectedMonth = curCount > 0 ? curYM : upgLatestActiveMonth();
    }

    const ym = upgSelectedMonth;
    const yr = ym.slice(0, 4);
    const prefs = upgGetPrefs();
    const cmp = upgVarCompare(ym);
    const cap = cmp.target;

    const monthExps = expenses.filter(e => e.date.startsWith(ym));
    const monthIncs = (typeof incomes !== 'undefined' ? incomes : []).filter(i => i.date.startsWith(ym));
    let perVar = 0, perRigid = 0, bizTotal = 0;

    for (const e of monthExps) {
      const sc = upgScope(e);
      const tp = upgCatType(e);
      if (sc === 'business') bizTotal += e.amount;
      else if (tp === '刚性') perRigid += e.amount;
      else perVar += e.amount;
    }

    const controlledSpent = cmp.split ? cmp.counted : perVar;
    const left = cap - controlledSpent;
    const pct = cap > 0 ? Math.min(100, (controlledSpent / cap) * 100) : 0;
    const barCls = left < 0 ? 'over' : pct >= 85 ? 'warn' : 'ok';
    const tagHtml = left < 0
      ? `<span class="upg-tag upg-tag-red">超出目标 ¥${upgMoney(-left, 0)}</span>`
      : pct >= 85
        ? `<span class="upg-tag upg-tag-orange">接近上限 · 剩 ¥${upgMoney(left, 0)}</span>`
        : `<span class="upg-tag upg-tag-green">在预算内 · 剩 ¥${upgMoney(left, 0)}</span>`;

    // 年度全部个人刚性支出月摊（对齐记账页刚性类目：房租/水电通信/保险/社保/车贷）
    const yearRigidAll = expenses
      .filter(e => e.date.startsWith(yr) && upgScope(e) === 'personal' && upgCatType(e) === '刚性')
      .reduce((s, e) => s + e.amount, 0);
    const monthIncSum = monthIncs.reduce((s, i) => s + i.amount, 0);
    const monthTotalExp = perVar + perRigid + bizTotal;
    const monthNet = monthIncSum - monthTotalExp;
    const targetSrc = upgVarTargetSourceLabel(cap, yr);
    const rigidBudget = upgBudgetForYear(yr).cats.filter(c => [1, 2, 4, 5, 23, 24].includes(Number(c.id))).reduce((s, c) => s + (Number(c.yearly) || 0), 0);

    const activeRems = upgGetActiveReminders();
    const remHtml = activeRems.map(r => {
      const d = upgDaysDiff(r.date);
      const dTxt = d > 0 ? `还有 ${d} 天` : d === 0 ? '就是今天' : `已过 ${Math.abs(d)} 天`;
      const cls = d >= 0 && d <= 14 ? 'upg-tag-orange' : d < 0 ? 'upg-tag-purple' : 'upg-tag-green';
      return `<div class="upg-rem-row">
        <div>
          <strong>${escapeHtml(r.title)}</strong>
          <div style="font-size:12px; color:#718096;">${escapeHtml(r.date)} · 预计 ¥${upgMoney(r.amount, 0)}</div>
        </div>
        <span class="upg-tag ${cls}">${dTxt}</span>
      </div>`;
    }).join('');

    box.innerHTML = `
      <div class="upg-panel upg-cockpit-card">
        <div class="upg-head">
          <div>
            <div class="upg-title">🧭 月度支出概览 <span class="upg-tag upg-tag-purple">刚性固定 / 日常+弹性分开看</span></div>
            <div class="upg-sub">自动定位最近有账的月份，可随时切换任意月份查看</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <div class="upg-month-bar">
              <button type="button" onclick="upgShiftMonth(-1)" title="上个月">‹</button>
              <select onchange="upgSelectMonth(this.value)">
                ${months.map(m => `<option value="${m}" ${m === ym ? 'selected' : ''}>${m.replace('-', '年')}月</option>`).join('')}
              </select>
              <button type="button" onclick="upgShiftMonth(1)" title="下个月">›</button>
            </div>
            <button type="button" class="btn btn-outline btn-sm" onclick="upgOpenVarTargetModal()">⚙️ 调月目标</button>
          </div>
        </div>

        <div class="upg-cockpit-stack">
          <div class="upg-subcard">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
              <span style="font-size:14px; font-weight:600; color:#4a5568;">🌿 ${ym.replace('-', '年')}月 · ${cmp.split ? '每月都花的日常 + 弹性' : '个人日常 + 弹性（可变支出）'}</span>
              ${tagHtml}
            </div>
            <div class="upg-big-num">¥${upgMoney(controlledSpent)} <span style="font-size:14px; font-weight:500; color:#718096;">/ 目标 ¥${upgMoney(cap, 0)}</span></div>
            <div class="upg-bar"><div class="upg-bar-fill ${barCls}" style="width:${pct.toFixed(1)}%"></div></div>
            <div style="display:flex; justify-content:space-between; font-size:12px; color:#718096; flex-wrap:wrap; gap:6px;">
              <span>已用 ${pct.toFixed(1)}%（${cmp.split ? '' : '记账页「日常+弹性」16项 · '}当前按${escapeHtml(targetSrc)}）</span>
              <span><span class="upg-nowrap">本月总支出 ¥${upgMoney(monthTotalExp)}</span> · <span class="upg-nowrap">收入 ¥${upgMoney(monthIncSum)}</span> · <span class="upg-nowrap">结余 <strong style="color:${monthNet >= 0 ? '#0f6e56' : '#c53030'};">${upgFmtCurrency(monthNet, 2, true)}</strong></span></span>
            </div>
            ${cmp.split ? `<div style="margin-top:8px; padding-top:8px; border-top:1px dashed #dce1ef; font-size:12px; color:#4a5568; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
              <span>📦 按全年额度看的（旅行、礼物、衣服等）：本月 <strong>¥${upgMoney(cmp.annualMonth)}</strong></span>
              <span>今年已用 <strong style="color:${cmp.annualYtd > cmp.annualBudget ? '#c53030' : '#2d3748'};">¥${upgMoney(cmp.annualYtd, 0)}</strong> / ¥${upgMoney(cmp.annualBudget, 0)}</span>
            </div>` : ''}
            <div style="margin-top:8px; padding-top:8px; border-top:1px dashed #dce1ef; font-size:12px; color:#4a5568; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
              <span>🏛️ 本月刚性：<strong>¥${upgMoney(perRigid)}</strong>（${yr} 年已付 ¥${upgMoney(yearRigidAll, 0)} / 预算 ¥${upgMoney(rigidBudget, 0)}）</span>
              <span>🚀 本月创业：<strong>¥${upgMoney(bizTotal)}</strong></span>
            </div>
          </div>

          <div class="upg-subcard">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <span style="font-size:14px; font-weight:600; color:#4a5568;">⏰ 近期大额开销与换房提醒</span>
              <button type="button" class="btn btn-outline btn-sm" style="padding:3px 9px; font-size:12px;" onclick="upgOpenRemindersModal()">管理提醒</button>
            </div>
            <div>${remHtml || '<p class="upg-sub">暂无提醒</p>'}</div>
          </div>
        </div>
      </div>
    `;
  }

  window.upgSelectMonth = function (ym) {
    upgSelectedMonth = ym;
    renderOverviewCockpit();
  };

  window.upgShiftMonth = function (delta) {
    const [y, m] = (upgSelectedMonth || localDateString().slice(0, 7)).split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    upgSelectedMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    renderOverviewCockpit();
  };

  window.upgOpenVarTargetModal = function () {
    const yr = String(upgSelectedMonth || localDateString()).slice(0, 4);
    const cur = upgMonthlyVarTarget(yr);
    const ref2026 = upgBudgetMonthlyVarRef(yr);
    const ref2026Year = Math.round(ref2026 * 12);
    const refBudget = upgBudgetForYear(yr);
    const refSplit = upgIsSplitBudget(refBudget.cats);
    document.getElementById('upgVarTargetModal')?.remove();
    const opts = [
      {
        val: Math.round(ref2026),
        mode: 'budget2026',
        title: refSplit ? `按 ${refBudget.year} 年预算（默认推荐）` : `${refBudget.year} 原年度预算月均（默认推荐）`,
        sub: refSplit ? '每月都花的日常+弹性项目合计；旅行、礼物、衣服等按全年额度另外看' : `当前账本 16 项日常+弹性年度预算合计 ¥${upgMoney(ref2026Year, 0)} ÷ 12`
      }
    ];
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'upgVarTargetModal';
    modal.innerHTML = `
      <div class="modal" style="max-width:520px;">
        <div class="card-header-flex">
          <h3>⚙️ 调整「个人日常 + 弹性」月度目标</h3>
          <button onclick="document.getElementById('upgVarTargetModal').remove()" style="background:none;border:none;font-size:20px;cursor:pointer;">✕</button>
        </div>
        <p class="upg-sub" style="margin-top:6px;">严格按两大板块：这里只统计「日常 + 弹性」16 项可变支出，房租、水电通信、社保、商保归在「刚性固定」里单独看。</p>
        <div class="upg-target-opt-list">
          ${opts.map(o => `
            <button type="button" class="upg-target-opt ${Math.round(cur) === o.val ? 'is-active' : ''}" onclick="upgApplyVarTarget(${o.val}, '${o.mode}')">
              <div>
                <div class="upg-target-opt-title">${escapeHtml(o.title)}</div>
                <div class="upg-target-opt-sub">${escapeHtml(o.sub)}</div>
              </div>
              <div class="upg-target-opt-val">¥${upgMoney(o.val, 0)}/月</div>
            </button>
          `).join('')}
        </div>
        <div style="display:flex; align-items:center; gap:8px; margin-top:12px;">
          <label for="upgVarTargetCustom" style="font-size:14px; color:#4a5568; white-space:nowrap;">自定义金额：</label>
          <input id="upgVarTargetCustom" type="number" min="500" step="100" value="${cur}" style="flex:1; padding:8px 10px; border:1.5px solid #cbd5e0; border-radius:8px; font-size:14px;" />
          <button type="button" class="btn btn-primary btn-sm" onclick="upgApplyVarTarget(document.getElementById('upgVarTargetCustom').value)">应用</button>
        </div>
        <p style="font-size:12px; color:#718096; margin-top:10px; line-height:1.5;">${(() => {
          const lm = upgLatestActiveMonth();
          const lmRows = (typeof expenses !== 'undefined' ? expenses : []).filter(e => e.date && e.date.startsWith(lm) && upgScope(e) === 'personal' && upgCatType(e) !== '刚性');
          const lmAmt = Math.round(upgSumExpensesCents(lmRows)) / 100;
          return lmRows.length ? `近期实花参考：${Number(lm.slice(5))} 月 ¥${upgMoney(lmAmt)}；如需按阶段控费可在上方输入自定义金额。` : '如需按阶段控费可在上方输入自定义金额。';
        })()}</p>
      </div>`;
    document.body.appendChild(modal);
  };

  window.upgApplyVarTarget = function (rawVal, mode) {
    const num = Math.round(Number(rawVal) || 0);
    if (!Number.isFinite(num) || num < 500) {
      if (typeof showToast === 'function') showToast('请输入大于等于 500 的月度目标金额', 'error');
      return;
    }
    const yr = String(upgSelectedMonth || localDateString()).slice(0, 4);
    const ref2026 = Math.round(upgBudgetMonthlyVarRef(yr));
    const resolvedMode = mode === 'budget2026' || Math.abs(num - ref2026) <= 1 ? 'budget2026' : 'custom';
    upgSavePrefs({
      varMonthlyTarget: resolvedMode === 'budget2026' ? null : num,
      capPreMove: resolvedMode === 'budget2026' ? null : num,
      varTargetMode: resolvedMode,
      varTargetVersion: 2
    });
    document.getElementById('upgVarTargetModal')?.remove();
    renderOverviewCockpit();
    patchDashboardKPI();
    if (typeof renderThreeTrackCheckup === 'function') renderThreeTrackCheckup();
    if (typeof renderDeepReviewPanel === 'function') renderDeepReviewPanel();
    if (typeof showToast === 'function') {
      showToast(`已将个人「日常+弹性」月度目标更新为 ¥${upgMoney(num, 0)}（${upgVarTargetSourceLabel(num, yr)}）`, 'success');
    }
  };

  window.upgOpenRemindersModal = function () {
    const remList = upgGetActiveReminders();
    const old = document.getElementById('upgRemModal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'upgRemModal';
    modal.innerHTML = `
      <div class="modal" style="max-width:520px;">
        <div class="card-header-flex">
          <h3>⏰ 管理现金流节点提醒</h3>
          <button onclick="document.getElementById('upgRemModal').remove()" style="background:none;border:none;font-size:20px;cursor:pointer;">✕</button>
        </div>
        <div style="margin:12px 0;">
          ${remList.map((r, i) => `
            <div class="upg-rem-row">
              <span><strong>${escapeHtml(r.date)}</strong> · ${escapeHtml(r.title)}（¥${upgMoney(r.amount, 0)}）</span>
              <button class="btn btn-outline btn-sm" style="color:#e53e3e;" onclick="upgDelReminder(${i})">移除</button>
            </div>`).join('') || '<p class="upg-sub">暂无提醒，可在下方新增。</p>'}
        </div>
        <div class="upg-modal-grid-rem">
          <input id="upgNrDate" type="date" style="padding:8px;border:1px solid #cbd5e0;border-radius:8px;" />
          <input id="upgNrTitle" type="text" placeholder="事项（如：季度房租）" style="padding:8px;border:1px solid #cbd5e0;border-radius:8px;" />
          <input id="upgNrAmt" type="number" placeholder="金额" style="padding:8px;border:1px solid #cbd5e0;border-radius:8px;" />
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:14px;">
          <button class="btn btn-outline btn-sm" onclick="document.getElementById('upgRemModal').remove()">关闭</button>
          <button class="btn btn-primary btn-sm" onclick="upgAddReminder()">＋ 添加提醒</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  };

  window.upgAddReminder = function () {
    const date = document.getElementById('upgNrDate')?.value;
    const title = (document.getElementById('upgNrTitle')?.value || '').trim();
    const amount = Number(document.getElementById('upgNrAmt')?.value) || 0;
    if (!date || !title) return showToast('请填写日期和事项名称', 'error');
    const list = upgGetActiveReminders().slice();
    list.push({ date, title, amount });
    list.sort((a, b) => a.date.localeCompare(b.date));
    upgSavePrefs({ reminders: list });
    upgOpenRemindersModal();
    renderOverviewCockpit();
  };

  window.upgDelReminder = function (idx) {
    const list = upgGetActiveReminders().slice();
    list.splice(idx, 1);
    upgSavePrefs({ reminders: list });
    upgOpenRemindersModal();
    renderOverviewCockpit();
  };

  // ==================== 4. 升级 2：真实高频快捷按钮 + 多行批量粘贴自动分类查重 ====================
  const UPG_RULES = [
    { re: /(代账|零申报|备案|入驻|推广|投放|claude|deepseek|api|云服务器|课程|软件|配音|代理|订阅)/i, catName: '创业购置', scope: 'business', reason: '匹配经营/推广/软件规则', conf: 'high' },
    { re: /(房租|季度房租)/i, catName: '房租', scope: 'personal', reason: '房租支出', conf: 'high' },
    { re: /(社保)/i, catName: '社保', scope: 'personal', reason: '个人自缴社保', conf: 'high' },
    { re: /(电费|水费|燃气|物业|话费|短信|宽带|电话卡|流量)/i, catName: '水电煤气话费物业费', scope: 'personal', reason: '水电气通信费', conf: 'high' },
    { re: /(买菜|生鲜|超市|鸡蛋|牛奶|水果|麦片|牙膏|清洗剂|包装袋|垃圾袋|保鲜膜|卫生巾|纸巾|洗衣液|调料|快递|闪送)/i, catName: '生活费', scope: 'personal', reason: '买菜/日用耗材规则', conf: 'high' },
    { re: /(打车|顺风车|地铁|公交|交通卡|高铁|铁路|停车|火车票)/i, catName: '交通', scope: 'personal', reason: '日常出行交通', conf: 'high' },
    { re: /(外卖|堂食|奶茶|咖啡|披萨|简餐|餐馆|聚餐)/i, catName: '餐饮_外食/卖', scope: 'personal', reason: '外食/外卖/现制饮品', conf: 'high' },
    { re: /(中医|挂号|中药|医院|药|B超|核磁|健身|私教|羽毛球|按摩|SPA|足疗|足道|泡脚)/i, catName: '身体健康类', scope: 'personal', reason: '就医/健身/身体维护', conf: 'high' },
    { re: /(（赠）|\(赠\)|送朋友|随手送|赠书|红包|赞赏)/i, catName: '朋友_赠礼', scope: 'personal', reason: '主动赠送/红包', conf: 'medium' },
    { re: /(生日)/i, catName: '朋友_生日礼物', scope: 'personal', reason: '生日礼物', conf: 'high' },
    { re: /(家电|厨电|显示器|电视|家具|四件套|键盘|收纳)/i, catName: '备用金', scope: 'personal', reason: '耐用品/家居设备', conf: 'high' },
    { re: /(电影|游戏|演出|鲜花|网盘|会员|闲鱼)/i, catName: '小零用', scope: 'personal', reason: '日常小零用规则', conf: 'medium' },
    { re: /(机票|旅游|酒店|景点|门票)/i, catName: '旅行', scope: 'personal', reason: '旅行支出', conf: 'high' }
  ];

  function upgSmartClassify(itemText) {
    const clean = String(itemText || '').trim();
    if (!clean || typeof categories === 'undefined' || !categories.length) return null;

    // 1. 历史同名高频多数票（平手按最新日期）
    const matches = (typeof expenses !== 'undefined' ? expenses : []).filter(e => (e.item || '').trim().toLowerCase() === clean.toLowerCase());
    if (matches.length) {
      const votes = {};
      for (const e of matches) {
        const sc = upgScope(e);
        const k = `${e.categoryId}|${sc}`;
        if (!votes[k]) votes[k] = { count: 0, latest: e.date, catId: e.categoryId, scope: sc };
        votes[k].count++;
        if (e.date > votes[k].latest) votes[k].latest = e.date;
      }
      const win = Object.values(votes).sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest))[0];
      const c = categories.find(x => String(x.id) === String(win.catId));
      if (c) return { categoryId: c.id, categoryName: c.name, type: c.type, scope: win.scope, reason: `历史高频（${win.count}次，最近 ${win.latest}）`, conf: 'high' };
    }

    // 2. 命中通用类目规则
    for (const r of UPG_RULES) {
      if (r.re.test(clean)) {
        const c = categories.find(x => x.name === r.catName) || categories.find(x => x.name.includes(r.catName.slice(0, 2)));
        if (c) return { categoryId: c.id, categoryName: c.name, type: c.type, scope: r.scope, reason: r.reason, conf: r.conf };
      }
    }

    const fb = categories.find(x => x.name === '生活费') || categories[0];
    return { categoryId: fb.id, categoryName: fb.name, type: fb.type, scope: 'personal', reason: '未命中明确规则，建议核对', conf: 'low' };
  }

  function renderSmartQuickButtons() {
    const container = document.getElementById('quickButtons');
    if (!container || typeof expenses === 'undefined') return;
    // 只有当真实历史账本>=20笔时，动态追加“我的高频”快捷标签（同时保留原版 QUICK_ITEMS 测试兼容性！）
    if (expenses.length < 20) return;

    const freq = {};
    const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 500);
    for (const e of sorted) {
      const name = (e.item || '').trim();
      if (!name || name.length > 12 || name.includes('社保') || name.includes('房租')) continue;
      if (!freq[name]) freq[name] = { name, count: 0, categoryId: e.categoryId, scope: upgScope(e), lastAmt: e.amount };
      freq[name].count++;
    }
    const top10 = Object.values(freq).sort((a, b) => b.count - a.count).slice(0, 10);
    if (!top10.length) return;

    window.__upgTopPresets = top10;
    container.innerHTML = top10.map((p, idx) =>
      `<button type="button" class="quick-btn" onclick="upgApplySmartPreset(${idx})" title="已记录 ${p.count} 次 · 点击仅填入表单">✨ ${escapeHtml(p.name)}</button>`
    ).join('');
  }

  window.upgApplySmartPreset = function (idx) {
    const p = (window.__upgTopPresets || [])[idx];
    if (!p) return;
    if (typeof selectCategory === 'function') selectCategory(Number(p.categoryId));
    const itemEl = document.getElementById('expenseItem');
    const amtEl = document.getElementById('expenseAmount');
    const scopeEl = document.getElementById('expenseScope');
    if (itemEl) itemEl.value = p.name;
    if (scopeEl) scopeEl.value = p.scope === 'business' ? 'business' : '';
    if (amtEl) { amtEl.value = ''; amtEl.focus(); }
    if (typeof showToast === 'function') showToast(`已套用「${p.name}」类目与归属，请输入金额后保存`, 'success');
  };

  function ensureBatchPanel() {
    const quickSec = document.querySelector('#expenseForm .quick-input-section');
    if (!quickSec || document.getElementById('upgBatchBox')) return;

    const details = document.createElement('details');
    details.id = 'upgBatchBox';
    details.className = 'upg-batch-box';
    details.innerHTML = `
      <summary>
        <span>📋 多行批量粘贴记账（自动匹配类目 ＋ 云端查重防重录）</span>
        <span class="upg-tag upg-tag-purple">手写本录账神器 ▾</span>
      </summary>
      <p class="upg-sub" style="margin-top:8px;">支持一次粘贴多行：<code>12月1日 买菜 45.8</code> 或 <code>12-01 买菜 45.8</code>，省略日期自动承接上一行。</p>
      <textarea id="upgBatchText" placeholder="例如：&#10;12月1日 买菜 45.8&#10;奶茶 16&#10;打车 18.5&#10;12月2日 软件订阅 99"></textarea>
      <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary btn-sm" onclick="upgRunBatchParse()">🔍 智能分类并查重</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="upgFillBatchDemo()">填入测试示例</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="upgClearBatch()">清空</button>
      </div>
      <div id="upgBatchResult"></div>
    `;
    quickSec.insertAdjacentElement('afterend', details);
  }

  window.upgFillBatchDemo = function () {
    const ta = document.getElementById('upgBatchText');
    if (ta) ta.value = '12月1日 买菜 45.8\n牙膏 29.9\n奶茶 16\n打车 18.5\n软件订阅 99';
  };

  window.upgClearBatch = function () {
    upgBatchRows = [];
    const ta = document.getElementById('upgBatchText');
    if (ta) ta.value = '';
    const res = document.getElementById('upgBatchResult');
    if (res) res.innerHTML = '';
  };

  window.upgRunBatchParse = function () {
    const raw = document.getElementById('upgBatchText')?.value || '';
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const curYear = new Date().getFullYear();
    let lastDate = localDateString();
    upgBatchRows = [];

    for (const line of lines) {
      let text = line.replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim();
      let dt = lastDate;
      const mFull = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s+(.+)$/);
      const mShort = text.match(/^(\d{1,2})[-/.](\d{1,2})\s+(.+)$/);
      const mCN = text.match(/^(\d{1,2})月(\d{1,2})日?\s+(.+)$/);
      if (mFull) { dt = `${mFull[1]}-${mFull[2].padStart(2, '0')}-${mFull[3].padStart(2, '0')}`; text = mFull[4].trim(); }
      else if (mShort) { dt = `${curYear}-${mShort[1].padStart(2, '0')}-${mShort[2].padStart(2, '0')}`; text = mShort[3].trim(); }
      else if (mCN) { dt = `${curYear}-${mCN[1].padStart(2, '0')}-${mCN[2].padStart(2, '0')}`; text = mCN[3].trim(); }
      lastDate = dt;

      const mAmt = text.match(/^(.+?)\s+[¥￥]?(-?\d+(?:\.\d{1,2})?)元?$/);
      if (!mAmt) continue;
      const item = mAmt[1].trim();
      const amount = Math.round(Number(mAmt[2]) * 100) / 100;
      if (!item || !Number.isFinite(amount) || amount <= 0) continue;

      const cls = upgSmartClassify(item);
      const isDup = (typeof expenses !== 'undefined' ? expenses : []).some(
        e => e.date === dt && (e.item || '').trim() === item && Math.round(e.amount * 100) === Math.round(amount * 100)
      );
      upgBatchRows.push({
        date: dt, item, amount,
        categoryId: cls.categoryId, categoryName: cls.categoryName, type: cls.type,
        scope: cls.scope, reason: cls.reason, conf: cls.conf,
        isDup, included: !isDup
      });
    }
    renderBatchTable();
  };

  function renderBatchTable() {
    const box = document.getElementById('upgBatchResult');
    if (!box) return;
    if (!upgBatchRows.length) {
      box.innerHTML = '<p class="upg-sub" style="margin-top:10px; color:#c05621;">未识别出有效行，请确认每行末尾为金额（如：12月1日 买菜 45.8）。</p>';
      return;
    }
    const sel = upgBatchRows.filter(r => r.included);
    const dups = upgBatchRows.filter(r => r.isDup).length;
    const sum = sel.reduce((s, r) => s + r.amount, 0);
    box.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:12px;">
        <span style="font-size:14px;">待入账 <strong>${sel.length}</strong> 笔 · 合计 <strong style="color:#5a67d8;">¥${upgMoney(sum)}</strong>（已自动跳过重复 ${dups} 笔）</span>
        <button type="button" class="btn btn-primary btn-sm" onclick="upgCommitBatch()" ${sel.length ? '' : 'disabled'}>🚀 一键原子导入这 ${sel.length} 笔</button>
      </div>
      <div class="rv-table-wrap">
        <table class="upg-batch-table">
          <thead><tr><th>选</th><th>日期</th><th>摘要</th><th>金额</th><th>类目</th><th>归属</th><th>匹配依据</th></tr></thead>
          <tbody>
            ${upgBatchRows.map((r, i) => `
              <tr class="${r.isDup ? 'is-dup' : r.conf === 'low' ? 'is-warn' : ''}">
                <td><input type="checkbox" ${r.included ? 'checked' : ''} onchange="upgToggleBatchRow(${i}, this.checked)" /></td>
                <td style="white-space:nowrap;">${escapeHtml(r.date)}</td>
                <td><strong>${escapeHtml(r.item)}</strong></td>
                <td style="white-space:nowrap;">¥${upgMoney(r.amount)}</td>
                <td>
                  <select style="padding:4px 6px;border:1px solid #cbd5e0;border-radius:6px;font-size:12px;" onchange="upgBatchCat(${i}, this.value)">
                    ${categories.map(c => `<option value="${c.id}" ${String(c.id) === String(r.categoryId) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
                  </select>
                </td>
                <td>
                  <select style="padding:4px 6px;border:1px solid #cbd5e0;border-radius:6px;font-size:12px;" onchange="upgBatchScope(${i}, this.value)">
                    <option value="personal" ${r.scope === 'personal' ? 'selected' : ''}>个人</option>
                    <option value="business" ${r.scope === 'business' ? 'selected' : ''}>创业</option>
                  </select>
                </td>
                <td style="font-size:12px; color:#718096;">${r.isDup ? '<span class="upg-tag upg-tag-red">已存在跳过</span>' : escapeHtml(r.reason)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  window.upgToggleBatchRow = function (i, v) { if (upgBatchRows[i]) { upgBatchRows[i].included = v; renderBatchTable(); } };
  window.upgBatchCat = function (i, catId) {
    const c = categories.find(x => String(x.id) === String(catId));
    if (c && upgBatchRows[i]) { upgBatchRows[i].categoryId = c.id; upgBatchRows[i].categoryName = c.name; upgBatchRows[i].type = c.type; upgBatchRows[i].conf = 'high'; }
  };
  window.upgBatchScope = function (i, sc) { if (upgBatchRows[i]) upgBatchRows[i].scope = sc; };

  window.upgCommitBatch = async function () {
    const items = upgBatchRows.filter(r => r.included).map(r => ({
      id: crypto.randomUUID(),
      date: r.date,
      item: r.item,
      amount: r.amount,
      categoryId: Number(r.categoryId),
      categoryName: r.categoryName,
      type: r.type,
      budgetScope: r.scope
    }));
    if (!items.length) return;
    if (upgSandboxMode) {
      expenses.unshift(...items);
      upgPersistSandboxState();
      upgClearBatch();
      init();
      showToast(`沙盒模式：已批量试录 ${items.length} 笔（已存本地沙盒缓存，不改云端）`, 'success');
      return;
    }
    try {
      const payload = { version: 'v5', user: currentUser, expenses: items };
      const ok = await performSafeImport(payload, '追加');
      if (ok) upgClearBatch();
    } catch (e) {
      showToast('批量导入未完成：' + e.message, 'error');
    }
  };

  // ==================== 5. 升级 3：财富页「三年 200 万小金库阶梯 + 缓冲垫水位 + 年度收入三台阶」 ====================
  function renderThreeYearRoadmap() {
    const anchor = document.getElementById('assetsMilestonesCard');
    if (!anchor || typeof assets === 'undefined') return;

    let box = document.getElementById('upgRoadmapCard');
    if (!box) {
      box = document.createElement('section');
      box.id = 'upgRoadmapCard';
      anchor.insertAdjacentElement('afterend', box);
    }

    const prefs = upgGetPrefs();
    let liquidCash = 0, investVal = 0, gross = 0, debt = 0;
    for (const a of assets) {
      const v = Number(a.value) || 0;
      if (a.typeId === 'debt') { debt += Math.abs(v); continue; }
      gross += v;
      if (a.typeId === 'liquid' || upgIsMoneyMarketAsset(a)) liquidCash += v;
      if (a.typeId === 'invest') investVal += v;
    }
    const netWorth = gross - debt;
    const base = (prefs.customBaseFund != null && Number(prefs.customBaseFund) > 0) ? Number(prefs.customBaseFund) : Math.max(0, netWorth);
    const rate = (Number(prefs.expectedReturn) || 10) / 100;
    const fv3 = base * Math.pow(1 + rate, 3);
    const gap = Math.max(0, prefs.target2029 - fv3);
    const mult = rate > 0 ? (Math.pow(1 + rate, 2.5) + Math.pow(1 + rate, 1.5) + Math.pow(1 + rate, 0.5)) : 3;
    const yearlyNeed = gap / mult;
    const pct2M = Math.min(100, (base / prefs.target2029) * 100);
    const bufOk = liquidCash >= prefs.bufferTarget;

    box.className = 'upg-panel-purple';
    box.innerHTML = `
      <div class="upg-head">
        <div>
          <div class="upg-title">🏆 三年财富规划（100万 → 142万 → 200万）</div>
          <div class="upg-sub">实时联动当前净资产 ¥${upgMoney(base)}（已完成目标的 ${pct2M.toFixed(1)}%） · 预期年化 ${(rate * 100).toFixed(0)}%</div>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <span class="upg-tag ${bufOk ? 'upg-tag-green' : 'upg-tag-orange'}">${bufOk ? '✅ 应急备用金充足' : `⚠️ 流动资金 ¥${upgMoney(liquidCash, 0)}（建议留 ¥3–5万应急备用）`}</span>
          <button type="button" class="btn btn-sm" style="background:rgba(255,255,255,0.2); color:#fff; border:1px solid rgba(255,255,255,0.35);" onclick="upgOpenRoadmapSettings()">⚙️ 调参</button>
        </div>
      </div>

      <div style="font-size:14px; opacity:0.94; margin-bottom:14px;">
        不动现有投资底仓，3 年后现有资产预计自然增长至 <strong>¥${upgMoney(fv3, 0)}</strong>；未来 3 年平均每年净存 <strong>¥${upgMoney(yearlyNeed, 0)}</strong>（月均 <strong>¥${upgMoney(yearlyNeed / 12, 0)}</strong>）即可达成目标。
      </div>

      <div class="upg-grid-4">
        <div class="upg-glass-card">
          <div style="font-size:12px; opacity:0.85;">当前净资产</div>
          <div style="font-size:20px; font-weight:700; margin:3px 0;">¥${(base / 10000).toFixed(2)}万</div>
          <div style="font-size:12px; opacity:0.85;">距阶段1差 ¥${upgMoney(Math.max(0, prefs.target2027 - base), 0)}</div>
        </div>
        <div class="upg-glass-card">
          <div style="font-size:12px; opacity:0.85;">第1年目标</div>
          <div style="font-size:20px; font-weight:700; margin:3px 0;">¥${(prefs.target2027 / 10000).toFixed(0)}万</div>
          <div style="font-size:12px; opacity:0.85;">稳控日常开销 + 持续储蓄</div>
        </div>
        <div class="upg-glass-card">
          <div style="font-size:12px; opacity:0.85;">第2年目标</div>
          <div style="font-size:20px; font-weight:700; margin:3px 0;">¥${(prefs.target2028 / 10000).toFixed(0)}万</div>
          <div style="font-size:12px; opacity:0.85;">收入增长 + 复利滚雪球</div>
        </div>
        <div class="upg-glass-card">
          <div style="font-size:12px; opacity:0.85;">第3年目标</div>
          <div style="font-size:20px; font-weight:700; margin:3px 0;">¥${(prefs.target2029 / 10000).toFixed(0)}万</div>
          <div style="font-size:12px; opacity:0.85;">稳健配置 + 守住长期资产</div>
        </div>
      </div>
    `;
  }

  window.upgOpenRoadmapSettings = function () {
    const p = upgGetPrefs();
    document.getElementById('upgRmModal')?.remove();
    const m = document.createElement('div');
    m.className = 'modal-overlay';
    m.id = 'upgRmModal';
    m.innerHTML = `
      <div class="modal" style="max-width:480px;">
        <div class="card-header-flex">
          <h3>⚙️ 调整三年 200 万推演参数</h3>
          <button onclick="document.getElementById('upgRmModal').remove()" style="background:none;border:none;font-size:20px;cursor:pointer;">✕</button>
        </div>
        <div class="upg-modal-grid-2">
          <div><label style="font-size:12px;color:#718096;">自定义起点（留空自动读净资产）</label><input id="upgRmBase" type="number" value="${p.customBaseFund ?? ''}" style="width:100%;padding:8px;border:1px solid #cbd5e0;border-radius:8px;margin-top:4px;" /></div>
          <div><label style="font-size:12px;color:#718096;">预期年化收益率（%）</label><input id="upgRmRate" type="number" step="0.5" value="${p.expectedReturn}" style="width:100%;padding:8px;border:1px solid #cbd5e0;border-radius:8px;margin-top:4px;" /></div>
          <div><label style="font-size:12px;color:#718096;">应急备用金目标（元）</label><input id="upgRmBuf" type="number" value="${p.bufferTarget}" style="width:100%;padding:8px;border:1px solid #cbd5e0;border-radius:8px;margin-top:4px;" /></div>
          <div><label style="font-size:12px;color:#718096;">2029最终目标（元）</label><input id="upgRm29" type="number" value="${p.target2029}" style="width:100%;padding:8px;border:1px solid #cbd5e0;border-radius:8px;margin-top:4px;" /></div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:16px;">
          <button class="btn btn-outline btn-sm" onclick="document.getElementById('upgRmModal').remove()">取消</button>
          <button class="btn btn-primary btn-sm" onclick="upgSaveRoadmapSettings()">保存并重算</button>
        </div>
      </div>`;
    document.body.appendChild(m);
  };

  window.upgSaveRoadmapSettings = function () {
    const raw = (document.getElementById('upgRmBase')?.value || '').trim();
    upgSavePrefs({
      customBaseFund: raw ? Number(raw) : null,
      expectedReturn: Number(document.getElementById('upgRmRate')?.value) || 10,
      bufferTarget: Number(document.getElementById('upgRmBuf')?.value) || 40000,
      target2029: Number(document.getElementById('upgRm29')?.value) || 2000000
    });
    document.getElementById('upgRmModal')?.remove();
    renderThreeYearRoadmap();
    showToast('三年规划已更新', 'success');
  };

  // 收支总览页注入「年度收入三台阶」
  function renderIncomeMilestones() {
    const page = document.getElementById('page-income');
    if (!page || typeof incomes === 'undefined') return;
    const yrSel = document.getElementById('incomeYearSelect');
    const yr = (yrSel && yrSel.value) || localDateString().slice(0, 4);
    const yrIncs = incomes.filter(i => i.date.startsWith(yr));
    const total = yrIncs.reduce((s, i) => s + Number(i.amount || 0), 0);

    let box = document.getElementById('upgIncomeMilestones');
    if (!box) {
      box = document.createElement('div');
      box.id = 'upgIncomeMilestones';
      const header = page.querySelector('.income-header');
      if (header) header.insertAdjacentElement('afterend', box);
      else page.prepend(box);
    }

    const pct = Math.min(100, (total / 240000) * 100);
    box.className = 'upg-panel';
    box.innerHTML = `
      <div class="upg-head">
        <div>
          <div class="upg-title">🎯 ${escapeHtml(yr)}年 收入三台阶进度</div>
          <div class="upg-sub">已登记 ${yrIncs.length} 笔，合计 <strong style="color:#5a67d8;">¥${upgMoney(total)}</strong></div>
        </div>
      </div>
      <div class="upg-bar" style="height:10px;"><div class="upg-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
      <div class="upg-grid-3" style="margin-top:12px;">
        <div class="upg-subcard">
          <div style="font-size:12px; color:#718096;">台阶1 · 日常生活够花线</div>
          <div style="font-size:20px; font-weight:700; margin:3px 0;">¥120,000 / 年</div>
          <div style="font-size:12px; color:${total >= 120000 ? '#0f6e56' : '#718096'};">${total >= 120000 ? '✅ 已达成（月入1万生活全包）' : `还差 ¥${upgMoney(120000 - total, 0)}`}</div>
        </div>
        <div class="upg-subcard">
          <div style="font-size:12px; color:#718096;">台阶2 · 全年收支打平线</div>
          <div style="font-size:20px; font-weight:700; margin:3px 0;">¥180,000 / 年</div>
          <div style="font-size:12px; color:${total >= 180000 ? '#0f6e56' : '#c05621'};">${total >= 180000 ? '✅ 已达成（含社保保费不用动基金）' : `已完成 ${(total / 180000 * 100).toFixed(1)}%，还差 ¥${upgMoney(180000 - total, 0)}`}</div>
        </div>
        <div class="upg-subcard">
          <div style="font-size:12px; color:#718096;">台阶3 · 每月净存5,000元线</div>
          <div style="font-size:20px; font-weight:700; margin:3px 0;">¥240,000 / 年</div>
          <div style="font-size:12px; color:#718096;">${total >= 240000 ? '🏆 已达成（全年净存6万+）' : `已完成 ${(total / 240000 * 100).toFixed(1)}%，还差 ¥${upgMoney(240000 - total, 0)}`}</div>
        </div>
      </div>
    `;
  }

  // ==================== 6. 升级 4 (M3)：三轨预算体检 + 24类目/归属口径对齐 ====================
  const UPG_MED_STRICT_RE = /(^药$|中医|挂号|医院|就医|问诊|检查|B超|彩超|核磁|牙套|牙科|药品|买药|药费|药膏|胶囊|眼药水|感冒药|消炎|理疗|散结贴|三伏贴|泡脚药包|看体质|专家号)/i;
  const UPG_MED_FULL_RE = /(^药$|中医|挂号|医院|就医|问诊|检查|B超|彩超|核磁|牙套|牙科|药品|买药|药费|药膏|胶囊|眼药水|感冒药|消炎|理疗|散结贴|三伏贴|泡脚药包|看体质|专家号|刮痧)/i;
  const UPG_SPA_GYM_RE = /(瑜伽|普拉提|推拿|按摩|SPA|足道|健身|私教|羽毛球|乒乓球)/i;
  const UPG_UTILITY_PULSE_RE = /(地暖|宽带)/i;
  const UPG_COFFEE_RE = /(coffee|tims|咖啡|奶茶|古茗|星巴克|瑞幸|喜茶|霸王茶姬|柠檬茶)/i;
  const UPG_TAXI_RE = /(打车|顺风车|网约车|出租车|滴滴|高德)/i;

  let upgCheckupYear = null;
  let upgIncludePhysioInMedical = true;

  function upgMergedBudgetCats(year) {
    const bList = typeof rvBudget === 'function' ? rvBudget(year) : null;
    const bMap = new Map((bList || []).map(c => [String(c.id), c]));
    return (typeof categories !== 'undefined' ? categories : []).map(c => {
      const m = bMap.get(String(c.id));
      return {
        ...c,
        yearly: m ? Number(m.yearly) : 0,
        monthly: m && m.monthly != null ? Number(m.monthly) : null,
        note: m && m.note ? String(m.note) : '',
        hasBudgetYear: !!bList,
        isMissingInBudgetYear: !m
      };
    });
  }

  function upgCatReturnsCents(catId, year, scopeFilter = null) {
    if (typeof rvFundRows !== 'function') return 0;
    return rvFundRows()
      .filter(r => r.kind === 'return' && r.date && r.date.startsWith(String(year)) && Number(r.categoryId) === Number(catId) && (!scopeFilter || upgScope(r) === scopeFilter))
      .reduce((s, r) => s + Math.round((Number(r.amount) || 0) * 100), 0);
  }

  function upgSumExpensesCents(rows) {
    return rows.reduce((s, e) => s + Math.round((Number(e.amount) || 0) * 100), 0);
  }

  function upgIsMedicalExpense(e) {
    const item = String(e.item || '');
    if (upgIncludePhysioInMedical) return UPG_MED_FULL_RE.test(item);
    return UPG_MED_STRICT_RE.test(item) && !/按摩/i.test(item);
  }

  function upgComputeThreeTrackData(year) {
    const yrStr = String(year);
    const mergedCats = upgMergedBudgetCats(year);
    const catById = new Map(mergedCats.map(c => [Number(c.id), c]));
    const yrExps = (typeof expenses !== 'undefined' ? expenses : []).filter(e => e.date && e.date.startsWith(yrStr));
    const activeMonthsSet = new Set(yrExps.map(e => e.date.slice(0, 7)));
    const activeMonthsCount = Math.max(1, activeMonthsSet.size);
    const sortedMonths = Array.from(activeMonthsSet).sort();
    const latestYM = sortedMonths.length ? sortedMonths[sortedMonths.length - 1] : `${yrStr}-01`;

    const personalExps = yrExps.filter(e => upgScope(e) === 'personal');
    const businessExps = yrExps.filter(e => upgScope(e) === 'business');

    // Health id=11 split
    const healthRows = personalExps.filter(e => Number(e.categoryId) === 11);
    const healthMedRows = healthRows.filter(upgIsMedicalExpense);
    const healthElaRows = healthRows.filter(e => !upgIsMedicalExpense(e));
    const healthSpaRows = healthElaRows.filter(e => UPG_SPA_GYM_RE.test(String(e.item || '')) && !/中医/i.test(String(e.item || '')));
    const healthGearRows = healthElaRows.filter(e => !healthSpaRows.includes(e));

    // Utility id=2 split
    const utilRows = personalExps.filter(e => Number(e.categoryId) === 2);
    const utilPulseRows = utilRows.filter(e => UPG_UTILITY_PULSE_RE.test(String(e.item || '')));
    const utilSteadyRows = utilRows.filter(e => !UPG_UTILITY_PULSE_RE.test(String(e.item || '')));
    const utilSmsRows = utilSteadyRows.filter(e => /(短信)/i.test(String(e.item || '')));
    const utilPhoneRows = utilSteadyRows.filter(e => !utilSmsRows.includes(e) && /(话费|电话卡|手机|流量|WiFi|联通|移动|电信|广电)/i.test(String(e.item || '')));
    const utilWaterElecRows = utilSteadyRows.filter(e => !utilSmsRows.includes(e) && !utilPhoneRows.includes(e));

    const buildRow = (id, label, rows, opts = {}) => {
      const cat = catById.get(id) || { id, name: label, yearly: 0, isMissingInBudgetYear: true, hasBudgetYear: false };
      const retCents = opts.ignoreReturns ? 0 : upgCatReturnsCents(id, year, opts.scopeFilter || null);
      const ytd = Math.round((upgSumExpensesCents(rows) - retCents)) / 100;
      const latestRows = rows.filter(e => e.date && e.date.startsWith(latestYM));
      const latestAmt = Math.round(upgSumExpensesCents(latestRows)) / 100;
      const monthlyAvg = ytd / activeMonthsCount;
      const yearlyBudget = opts.customYearlyBudget != null ? opts.customYearlyBudget : (cat.hasBudgetYear ? Number(cat.yearly || 0) : 0);
      const monthlyTarget = yearlyBudget > 0 ? yearlyBudget / 12 : 0;

      // Peak month analysis
      const byMonth = {};
      for (const e of rows) {
        const m = e.date.slice(0, 7);
        byMonth[m] = (byMonth[m] || 0) + Number(e.amount || 0);
      }
      const peakEntry = Object.entries(byMonth).sort((a, b) => b[1] - a[1])[0] || null;
      const peakPct = peakEntry && ytd > 0 ? (peakEntry[1] / ytd) * 100 : 0;
      const maxSingle = rows.slice().sort((a, b) => Number(b.amount) - Number(a.amount))[0] || null;

      return {
        id, label: label || cat.name, rows: rows.slice().sort((a, b) => b.date.localeCompare(a.date)),
        count: rows.length, ytd, latestAmt, monthlyAvg, yearlyBudget, monthlyTarget,
        hasBudgetYear: cat.hasBudgetYear, isMissingInBudgetYear: cat.isMissingInBudgetYear,
        peakMonth: peakEntry ? peakEntry[0] : null,
        peakAmt: peakEntry ? peakEntry[1] : 0,
        peakPct,
        maxSingle,
        note: opts.note || ''
      };
    };

    // 板块二（可变支出 · 日常+弹性）之月频日常习惯（6项）
    const diningCat = catById.get(9);
    const diningYearly = diningCat && diningCat.hasBudgetYear ? Number(diningCat.yearly || 0) : 0;
    const diningNote = diningCat && diningCat.hasBudgetYear
      ? `${yrStr} 年度预算 ¥${upgMoney(diningYearly, 0)}（月均 ¥${upgMoney(diningYearly / 12, 0)}）`
      : `${yrStr} 年度预算：未设`;
    const track1 = [
      buildRow(6, '生活费', personalExps.filter(e => Number(e.categoryId) === 6), { scopeFilter: 'personal', note: '买菜与日用消耗' }),
      buildRow(9, '餐饮_外食/卖', personalExps.filter(e => Number(e.categoryId) === 9), { scopeFilter: 'personal', note: diningNote }),
      buildRow(7, '交通', personalExps.filter(e => Number(e.categoryId) === 7), { scopeFilter: 'personal', note: '地铁/打车/顺风车' }),
      buildRow(17, '美容美妆美发', personalExps.filter(e => Number(e.categoryId) === 17), { scopeFilter: 'personal', note: '护肤/理发/美妆' }),
      buildRow(20, '小零用', personalExps.filter(e => Number(e.categoryId) === 20), { scopeFilter: 'personal', note: '零星日杂/网盘会员等' }),
      buildRow(11, '身体健康类 · 运动/SPA/补剂', healthElaRows, {
        ignoreReturns: true,
        customYearlyBudget: catById.get(11)?.hasBudgetYear ? Number(catById.get(11).yearly || 0) : 0,
        note: `健身/球类/SPA ${healthSpaRows.length}笔 ¥${upgMoney(upgSumExpensesCents(healthSpaRows) / 100)} · 器械补剂 ${healthGearRows.length}笔 ¥${upgMoney(upgSumExpensesCents(healthGearRows) / 100)}（与必要就医共用身体健康类预算）`
      })
    ];

    // 板块二（可变支出 · 日常+弹性）之按年封顶大额弹性（10项）
    const cat21BizRows = businessExps.filter(e => Number(e.categoryId) === 21);
    const cat21BizAmt = Math.round(upgSumExpensesCents(cat21BizRows)) / 100;
    const track2Ids = [14, 12, 13, 15, 10, 16, 19, 21, 8, 18];
    const track2 = track2Ids.map(id => buildRow(id, catById.get(id)?.name || `类目${id}`, personalExps.filter(e => Number(e.categoryId) === id), {
      scopeFilter: 'personal',
      note: (id === 21 && cat21BizRows.length > 0) ? `已单独剥离 ${cat21BizRows.length} 笔归属创业的支出 ¥${upgMoney(cat21BizAmt)}` : ''
    }));

    // 板块一：刚性支出（完全对应记账页个人刚性 6 项）+ 必要就医单独单列
    const rentDepInfo = upgInferRentDeposit();
    const rentNote = rentDepInfo && rentDepInfo.date.startsWith(yrStr)
      ? `固定房租支出（${rentDepInfo.date.slice(5)} 含可退押金 ¥${upgMoney(rentDepInfo.amount, 0)}）`
      : '固定房租支出';
    const track3 = [
      buildRow(1, '房租', personalExps.filter(e => Number(e.categoryId) === 1), { scopeFilter: 'personal', note: rentNote }),
      buildRow(2, '水电煤气话费物业费', utilRows, {
        scopeFilter: 'personal',
        note: `日常水电燃气 ${utilWaterElecRows.length}笔 ¥${upgMoney(upgSumExpensesCents(utilWaterElecRows) / 100)} · 话费WiFi ${utilPhoneRows.length}笔 ¥${upgMoney(upgSumExpensesCents(utilPhoneRows) / 100)} · 银行短信 ${utilSmsRows.length}笔 ¥${upgMoney(upgSumExpensesCents(utilSmsRows) / 100)}${utilPulseRows.length ? ` · 含地暖宽带等 ¥${upgMoney(upgSumExpensesCents(utilPulseRows) / 100)}` : ''}`
      }),
      buildRow(24, '社保', personalExps.filter(e => Number(e.categoryId) === 24), { scopeFilter: 'personal', note: '每月固定个人自缴社保' }),
      buildRow(4, '保险_基础', personalExps.filter(e => Number(e.categoryId) === 4), { scopeFilter: 'personal', note: '年度基础保障类保费' }),
      buildRow(5, '保险_中端', personalExps.filter(e => Number(e.categoryId) === 5), { scopeFilter: 'personal', note: '年度医疗/重疾等中端保费' }),
      buildRow(23, '贷款－车贷', personalExps.filter(e => Number(e.categoryId) === 23), { scopeFilter: 'personal', note: '固定贷款类目' }),
      buildRow(11, '身体健康类 · 必要就医/中药（单列）', healthMedRows, {
        ignoreReturns: true,
        customYearlyBudget: 0,
        note: '挂号/买药/体检随访/中医调理（属于刚需看病，不按乱花钱算）'
      })
    ];

    // 创业支出（独立核算）
    const bizCatIds = [...new Set(businessExps.map(e => Number(e.categoryId)))].sort((a, b) => (a === 3 ? -1 : b === 3 ? 1 : a === 22 ? -1 : b === 22 ? 1 : a - b));
    if (!bizCatIds.includes(3)) bizCatIds.unshift(3);
    if (!bizCatIds.includes(22)) bizCatIds.push(22);
    const track4 = bizCatIds.map(id => {
      const catBizRows = businessExps.filter(e => Number(e.categoryId) === id);
      const overrideDesc = catBizRows.map(e => `${e.item} ¥${upgMoney(e.amount, Math.abs(Number(e.amount) - Math.round(Number(e.amount))) < 0.001 ? 0 : 2)}`).join(' + ');
      const bizCatObj = catById.get(id);
      const bizHasBudget = !!(bizCatObj && bizCatObj.hasBudgetYear);
      const bizYearly = bizHasBudget ? Number(bizCatObj.yearly || 0) : 0;
      const bizBudgetNote = bizHasBudget
        ? `${yrStr} 年度预算 ¥${upgMoney(bizYearly, 0)}/年`
        : `${yrStr} 年度预算：未设`;
      return buildRow(id, id === 21 ? '备用金（记在创业名下）' : (catById.get(id)?.name || `类目${id}`), catBizRows, {
        scopeFilter: 'business',
        customYearlyBudget: id === 21 ? 0 : undefined,
        note: id === 21
          ? `记在备用金但归属创业${overrideDesc ? '（' + overrideDesc + '）' : ''}`
          : (id === 3 ? bizBudgetNote : id === 22 ? `${bizBudgetNote}（独立核算）` : `归属创业单笔${overrideDesc ? '（' + overrideDesc + '）' : ''}`)
      });
    });

    // Totals
    const track1Ytd = track1.reduce((s, r) => s + r.ytd, 0);
    const track1Latest = track1.reduce((s, r) => s + r.latestAmt, 0);
    const track1MonthCap = track1.filter(r => r.monthlyTarget > 0).reduce((s, r) => s + r.monthlyTarget, 0);
    const track2Ytd = track2.reduce((s, r) => s + r.ytd, 0);
    const track2Cap = track2.reduce((s, r) => s + r.yearlyBudget, 0);
    const track2Latest = track2.reduce((s, r) => s + r.latestAmt, 0);
    const track3Ytd = track3.reduce((s, r) => s + r.ytd, 0);
    const track3PureRigidYtd = track3.filter(r => r.id !== 11).reduce((s, r) => s + r.ytd, 0);
    const track3PureRigidLatest = track3.filter(r => r.id !== 11).reduce((s, r) => s + r.latestAmt, 0);
    const track4Ytd = track4.reduce((s, r) => s + r.ytd, 0);
    const track4Count = businessExps.length;
    const track4Latest = Math.round(upgSumExpensesCents(businessExps.filter(e => e.date.startsWith(latestYM)))) / 100;

    return {
      year: yrStr, activeMonthsCount, latestYM, mergedCats,
      track1, track2, track3, track4,
      healthMedRows, healthElaRows, healthSpaRows, healthGearRows,
      utilPulseRows, utilSteadyRows, utilWaterElecRows, utilPhoneRows, utilSmsRows,
      totals: { track1Ytd, track1Latest, track1MonthCap, track2Ytd, track2Cap, track2Latest, track3Ytd, track3PureRigidYtd, track3PureRigidLatest, track4Ytd, track4Count, track4Latest }
    };
  }

  window.upgOpenCheckupDrilldown = function (trackKey, catId) {
    const yr = upgCheckupYear || localDateString().slice(0, 4);
    const data = upgComputeThreeTrackData(yr);
    let title = '明细核对';
    let rows = [];
    let extraDesc = '';
    if (trackKey === 'health_split') {
      title = `身体健康类：必要就医 vs 运动/SPA 明细 (${yr})`;
      rows = [...data.healthMedRows.map(e => ({ ...e, _sub: '必要就医/中药' })), ...data.healthElaRows.map(e => ({ ...e, _sub: '运动/SPA/补剂' }))].sort((a, b) => b.date.localeCompare(a.date));
      extraDesc = `必要就医 ${data.healthMedRows.length} 笔 ¥${upgMoney(upgSumExpensesCents(data.healthMedRows) / 100)} · 运动/SPA/补剂 ${data.healthElaRows.length} 笔 ¥${upgMoney(upgSumExpensesCents(data.healthElaRows) / 100)}`;
    } else if (trackKey === 'util_split') {
      title = `水电煤气话费物业费分类明细 (${yr})`;
      const steadySubLabel = e => data.utilSmsRows.includes(e)
        ? '日常刚性 · 银行短信'
        : data.utilPhoneRows.includes(e)
          ? '日常刚性 · 话费/WiFi'
          : '日常刚性 · 水电燃气';
      rows = [...data.utilPulseRows.map(e => ({ ...e, _sub: '大额项 · 地暖/宽带' })), ...data.utilSteadyRows.map(e => ({ ...e, _sub: steadySubLabel(e) }))].sort((a, b) => b.date.localeCompare(a.date));
      extraDesc = `地暖/宽带等大额项 ${data.utilPulseRows.length} 笔 ¥${upgMoney(upgSumExpensesCents(data.utilPulseRows) / 100)} · 日常水电通信 ${data.utilSteadyRows.length} 笔 ¥${upgMoney(upgSumExpensesCents(data.utilSteadyRows) / 100)}（水电燃气 ${data.utilWaterElecRows.length}笔 ¥${upgMoney(upgSumExpensesCents(data.utilWaterElecRows) / 100)} · 话费/WiFi ${data.utilPhoneRows.length}笔 ¥${upgMoney(upgSumExpensesCents(data.utilPhoneRows) / 100)} · 银行短信 ${data.utilSmsRows.length}笔 ¥${upgMoney(upgSumExpensesCents(data.utilSmsRows) / 100)}）`;
    } else {
      const list = data[trackKey] || [];
      const row = list.find(r => Number(r.id) === Number(catId));
      if (row) {
        title = `${row.label} · ${yr} 明细`;
        rows = row.rows;
        extraDesc = `${row.count} 笔 · 累计 ¥${upgMoney(row.ytd)}${row.note ? ' · ' + row.note : ''}`;
      }
    }
    document.getElementById('upgDrillModal')?.remove();
    const m = document.createElement('div');
    m.className = 'modal-overlay';
    m.id = 'upgDrillModal';
    m.innerHTML = `
      <div class="modal" style="max-width:680px; max-height:82vh; display:flex; flex-direction:column;">
        <div class="card-header-flex">
          <h3>${escapeHtml(title)}</h3>
          <button type="button" onclick="document.getElementById('upgDrillModal').remove()" style="background:none;border:none;font-size:20px;cursor:pointer;">✕</button>
        </div>
        <p class="upg-sub" style="margin:6px 0 10px; font-size:12px;">${escapeHtml(extraDesc)}</p>
        <div class="rv-table-wrap" style="overflow-y:auto; max-height:58vh;">
          <table class="upg-track-table upg-m4-card-table">
            <thead><tr><th>日期</th><th>摘要</th>${trackKey.endsWith('_split') ? '<th>细分类型</th>' : ''}<th>归属</th><th class="num">金额</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map(e => `
                <tr>
                  <td data-label="日期" style="white-space:nowrap;">${escapeHtml(e.date)}</td>
                  <td data-label="摘要" data-full="1"><strong>${escapeHtml(e.item || '未命名')}</strong></td>
                  ${trackKey.endsWith('_split') ? `<td data-label="细分"><span class="upg-tag ${e._sub.includes('就医') || e._sub.includes('大额') ? 'upg-tag-blue' : 'upg-tag-purple'}">${escapeHtml(e._sub)}</span></td>` : ''}
                  <td data-label="归属"><span class="upg-tag ${upgScope(e) === 'business' ? 'upg-tag-purple' : 'upg-tag-green'}">${upgScope(e) === 'business' ? '创业' : '个人'}</span></td>
                  <td data-label="金额" class="num"><strong>¥${upgMoney(e.amount)}</strong></td>
                </tr>`).join('') : '<tr><td colspan="5" style="text-align:center;color:#718096;">暂无记录</td></tr>'}
            </tbody>
          </table>
        </div>
        <div style="display:flex; justify-content:flex-end; margin-top:12px;">
          <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('upgDrillModal').remove()">关闭</button>
        </div>
      </div>`;
    document.body.appendChild(m);
  };

  window.upgSetCheckupYear = function (yr) {
    upgCheckupYear = String(yr);
    renderThreeTrackCheckup();
  };

  window.upgTogglePhysioMedical = function (checked) {
    upgIncludePhysioInMedical = !!checked;
    renderThreeTrackCheckup();
  };

  function renderThreeTrackCheckup() {
    const page = document.getElementById('page-checkup');
    if (!page || typeof expenses === 'undefined') return;

    document.getElementById('upgCheckupBundles')?.remove();
    const availYears = typeof rvYears === 'function' ? rvYears() : [Number(localDateString().slice(0, 4))];
    if (!upgCheckupYear || !availYears.includes(Number(upgCheckupYear))) {
      const curY = upgCurYear();
      const hasCur = expenses.some(e => e.date && e.date.startsWith(String(curY)));
      const lastY = Number(upgLatestActiveMonth().slice(0, 4));
      upgCheckupYear = String(hasCur || !availYears.includes(lastY) ? curY : lastY);
    }
    const data = upgComputeThreeTrackData(upgCheckupYear);
    const t = data.totals;
    const latestYM = data.latestYM;
    const latestCmp = upgVarCompare(latestYM);

    // 11月（或最新活跃月）个人日常+弹性汇总（100%对齐记账页16项）
    const latestVarExclMed = (data.track1.reduce((s, r) => s + r.latestAmt, 0) +
      [12, 13, 14, 15, 10, 16, 19, 21, 8, 18].reduce((s, id) => {
        const row = data.track2.find(x => Number(x.id) === id);
        return s + (row ? row.latestAmt : 0);
      }, 0));
    const latestMedAmt = Math.round(upgSumExpensesCents(data.healthMedRows.filter(e => e.date && e.date.startsWith(latestYM)))) / 100;
    const latestFullVar = Math.round((latestVarExclMed + latestMedAmt) * 100) / 100;
    const latestGifts = [12, 13, 14, 15].reduce((s, id) => {
      const row = data.track2.find(x => Number(x.id) === id);
      return s + (row ? row.latestAmt : 0);
    }, 0);
    const julyGifts = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && e.date.startsWith(`${data.year}-07`) && [12, 13, 14, 15].includes(Number(e.categoryId)) && upgScope(e) === 'personal')
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const latestSpaEla = data.track1.find(r => Number(r.id) === 11)?.latestAmt || 0;
    const latestSpaRows = data.healthSpaRows.filter(e => e.date && e.date.startsWith(latestYM));
    const latestSpaAmt = Math.round(upgSumExpensesCents(latestSpaRows)) / 100;
    const latestMonthNum = Number(latestYM.slice(5));
    const medAmount = Math.round(upgSumExpensesCents(data.healthMedRows)) / 100;
    const crossBizYtd = data.track4.filter(r => r.id !== 3 && r.id !== 22).reduce((s, r) => s + r.ytd, 0);
    const latestTaxiRows = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && e.date.startsWith(latestYM) && upgScope(e) === 'personal' && UPG_TAXI_RE.test(String(e.item || '')));
    const latestTaxiAmt = Math.round(upgSumExpensesCents(latestTaxiRows)) / 100;
    const septTaxiRows = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && e.date.startsWith(`${data.year}-09`) && upgScope(e) === 'personal' && UPG_TAXI_RE.test(String(e.item || '')));
    const septTaxiAmt = Math.round(upgSumExpensesCents(septTaxiRows)) / 100;

    // 更新顶部原生概览卡片的全量 24 类目汇总
    const ovCard = page.querySelector('.overview-card');
    if (ovCard) {
      const mergedBudgetTotal = data.mergedCats.reduce((s, c) => s + (c.hasBudgetYear ? Number(c.yearly || 0) : 0), 0);
      const yrTotalSpent = Math.round(upgSumExpensesCents(expenses.filter(e => e.date && e.date.startsWith(data.year))) - data.mergedCats.reduce((s, c) => s + upgCatReturnsCents(c.id, data.year), 0)) / 100;
      const strongs = ovCard.querySelectorAll('.overview-grid strong');
      if (strongs.length >= 3) {
        strongs[0].textContent = `¥${upgMoney(mergedBudgetTotal)}`;
        strongs[1].textContent = `¥${upgMoney(yrTotalSpent)}`;
        strongs[2].textContent = `¥${upgMoney(Math.abs(mergedBudgetTotal - yrTotalSpent))}`;
        const label = strongs[2].parentElement?.querySelector?.('p');
        if (label) label.textContent = yrTotalSpent > mergedBudgetTotal ? '超出年度预算' : '年度剩余';
        const head = ovCard.querySelector('h3');
        if (head) head.textContent = Number(data.year) === upgCurYear() ? `${data.year} 年 · 截至 ${localDateString()}` : `${data.year} 年 · 全年`;
      }
      const oldNaive = ovCard.nextElementSibling;
      if (oldNaive && oldNaive.classList.contains('rv-section') && !oldNaive.id) {
        oldNaive.style.display = 'none';
      }
    }

    let box = document.getElementById('upgThreeTrackCheckup');
    if (!box) {
      box = document.createElement('div');
      box.id = 'upgThreeTrackCheckup';
      if (ovCard) ovCard.insertAdjacentElement('afterend', box);
      else page.appendChild(box);
    }

    const renderTrack1Status = r => {
      if (!r.hasBudgetYear || r.monthlyTarget <= 0) return `<span class="upg-tag upg-tag-purple">参考记录</span>`;
      const ratio = r.monthlyAvg / r.monthlyTarget;
      if (ratio <= 0.9) return `<span class="upg-tag upg-tag-green">🟢 达标 ${(ratio * 100).toFixed(0)}%</span>`;
      if (ratio <= 1.05) return `<span class="upg-tag upg-tag-orange">🟠 接近上限 ${(ratio * 100).toFixed(0)}%</span>`;
      return `<span class="upg-tag upg-tag-red">🔴 偏高 ${(ratio * 100).toFixed(0)}%</span>`;
    };

    const renderTrack2Status = r => {
      if (!r.hasBudgetYear || r.yearlyBudget <= 0) return `<span class="upg-tag upg-tag-purple">未设上限</span>`;
      const ratio = r.ytd / r.yearlyBudget;
      if (ratio <= 0.8) return `<span class="upg-tag upg-tag-green">🟢 还有余量 ${(ratio * 100).toFixed(0)}%</span>`;
      if (ratio <= 1.0) return `<span class="upg-tag upg-tag-orange">🟠 快到上限 ${(ratio * 100).toFixed(0)}%</span>`;
      if (r.latestAmt <= 100 && r.id === 14) return `<span class="upg-tag upg-tag-orange">🟠 全年已超 · 近月收住了</span>`;
      return `<span class="upg-tag upg-tag-red">🔴 已超预算 ${(ratio * 100).toFixed(0)}%</span>`;
    };

    box.innerHTML = `
      <div class="upg-panel">
        <div class="upg-head">
          <div>
            <div class="upg-title">🩺 预算体检（${escapeHtml(data.year)} 年 · 对齐记账两大板块）</div>
            <div class="upg-sub">按你的记账逻辑分开看：板块一是「刚性固定（含房租/水电通信/社保/保险）」，板块二是「日常+弹性（按月频和按年封顶分开看）」，创业单独列示</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <label style="font-size:14px; display:inline-flex; align-items:center; gap:6px;">
              查看年份
              <select onchange="upgSetCheckupYear(this.value)" style="padding:5px 10px; border:1px solid #cbd5e0; border-radius:8px; font-size:14px;">
                ${availYears.map(y => `<option value="${y}" ${String(y) === data.year ? 'selected' : ''}>${y} 年</option>`).join('')}
              </select>
            </label>
          </div>
        </div>

        <!-- 顶部板块总览卡 -->
        <div class="upg-track-pills">
          <div class="upg-pill-card is-purple">
            <div class="upg-pill-label">可变 · 月频日常习惯 (${escapeHtml(latestYM)})</div>
            <div class="upg-pill-val">¥${upgMoney(t.track1Latest)}</div>
            <div class="upg-pill-sub">
              <span class="upg-pill-sub-line">生活/外食/交通/美容/零用/运动SPA</span>
              <span class="upg-pill-sub-line"><span class="upg-nowrap">全年 ¥${upgMoney(t.track1Ytd)}</span> · <span class="upg-nowrap">月均 ¥${upgMoney(t.track1Ytd / data.activeMonthsCount)}</span></span>
            </div>
          </div>
          <div class="upg-pill-card">
            <div class="upg-pill-label">可变 · 按年看的大额弹性 (${escapeHtml(data.year)})</div>
            <div class="upg-pill-val">¥${upgMoney(t.track2Ytd)}</div>
            <div class="upg-pill-sub">
              <span class="upg-pill-sub-line"><span class="upg-nowrap">全年预算 ¥${upgMoney(t.track2Cap, 0)}</span></span>
              <span class="upg-pill-sub-line"><span class="upg-nowrap">最近月(${escapeHtml(latestYM)}) ¥${upgMoney(t.track2Latest)}</span></span>
            </div>
          </div>
          <div class="upg-pill-card">
            <div class="upg-pill-label">刚性固定支出 (${escapeHtml(data.year)})</div>
            <div class="upg-pill-val">¥${upgMoney(t.track3PureRigidYtd)}</div>
            <div class="upg-pill-sub">
              <span class="upg-pill-sub-line"><span class="upg-nowrap">含房租/水电通信/社保/商保</span></span>
              <span class="upg-pill-sub-line"><span class="upg-nowrap">另单列必要就医 ¥${upgMoney(medAmount)}</span></span>
            </div>
          </div>
          <div class="upg-pill-card">
            <div class="upg-pill-label">创业支出 · 单独看 (${escapeHtml(data.year)})</div>
            <div class="upg-pill-val">¥${upgMoney(t.track4Ytd)}</div>
            <div class="upg-pill-sub">
              <span class="upg-pill-sub-line">${t.track4Count} 笔${crossBizYtd > 0 ? ` · <span class="upg-nowrap">含其他类目归创业 ¥${upgMoney(crossBizYtd, Math.abs(crossBizYtd - Math.round(crossBizYtd)) < 0.001 ? 0 : 2)}</span>` : ''}</span>
              <span class="upg-pill-sub-line"><span class="upg-nowrap">最近月(${escapeHtml(latestYM)}) ¥${upgMoney(t.track4Latest)}</span></span>
            </div>
          </div>
        </div>

        <!-- 近期消费变化对照条 -->
        <div class="upg-nov-banner">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
            <strong>📋 近期消费变化对照（${escapeHtml(latestYM)} 对比之前月份）</strong>
            ${latestCmp.counted <= latestCmp.target ? `<span class="upg-tag upg-tag-green">日常+弹性在 ¥${upgMoney(latestCmp.target, 0)} 目标内</span>` : `<span class="upg-tag upg-tag-red">⚠️ 本月日常+弹性超过 ¥${upgMoney(latestCmp.target, 0)} 目标</span>`}
          </div>
          <div class="upg-inflection-grid">
            <div class="upg-inflection-card">
              <div class="upg-inflection-lbl">🎯 日常+弹性合计</div>
              <div class="upg-inflection-val">¥${upgMoney(latestFullVar)}</div>
              <div class="upg-inflection-sub">不含就医为 <span class="upg-nowrap">¥${upgMoney(latestVarExclMed)}</span> · ${latestCmp.counted <= latestCmp.target ? `在 <span class="upg-nowrap">¥${upgMoney(latestCmp.target, 0)}</span> 目标内` : `超出 <span class="upg-nowrap">¥${upgMoney(latestCmp.target, 0)}</span> 目标`}</div>
            </div>
            <div class="upg-inflection-card">
              <div class="upg-inflection-lbl">🎁 人情礼物合计</div>
              <div class="upg-inflection-val">¥${upgMoney(latestGifts)}</div>
              <div class="upg-inflection-sub">${julyGifts > 0 ? `7 月曾花 <span class="upg-nowrap">¥${upgMoney(julyGifts, 0)}</span>，这个月少花了很多` : '本月礼物开销很少'}</div>
            </div>
            <div class="upg-inflection-card">
              <div class="upg-inflection-lbl">🧘 运动 / SPA / 补剂</div>
              <div class="upg-inflection-val">¥${upgMoney(latestSpaEla)}</div>
              <div class="upg-inflection-sub">${latestMonthNum}月 ${latestSpaRows.length === 0 ? '没办新卡也没做 SPA' : `共 ${latestSpaRows.length} 笔 <span class="upg-nowrap">¥${upgMoney(latestSpaAmt)}</span>`}</div>
            </div>
            <div class="upg-inflection-card">
              <div class="upg-inflection-lbl">🚕 打车 / 顺风车</div>
              <div class="upg-inflection-val">${latestTaxiRows.length} 笔 · ¥${upgMoney(latestTaxiAmt)}</div>
              <div class="upg-inflection-sub">${septTaxiRows.length > 0 ? (latestTaxiAmt <= septTaxiAmt ? `比 9 月（${septTaxiRows.length}笔 <span class="upg-nowrap">¥${upgMoney(septTaxiAmt)}</span>）少了不少` : `9 月为 ${septTaxiRows.length}笔 <span class="upg-nowrap">¥${upgMoney(septTaxiAmt)}</span>`) : '本月打车控制得不错'}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 板块二前半：可变支出 · 每月都会花的日常习惯 -->
      <section class="upg-track-card">
        <div class="upg-head">
          <div>
            <div class="upg-title">🟢 可变支出 · 每月日常习惯（6项） <span class="upg-tag upg-tag-purple">按活跃 ${data.activeMonthsCount} 个月看月均</span></div>
            <div class="upg-sub">每月都会稳定发生的可变支出：生活费、外食、交通、美容、小零用，以及身体健康类里的运动/SPA/补剂</div>
          </div>
        </div>
        <div class="rv-table-wrap">
          <table class="upg-track-table upg-m4-card-table upg-checkup-card-table">
            <thead>
              <tr>
                <th>类目</th>
                <th class="num">年预算</th>
                <th class="num">月均参考</th>
                <th class="num">今年累计</th>
                <th class="num">月均实付</th>
                <th class="num">${escapeHtml(latestYM)}</th>
                <th>状态</th>
                <th>明细</th>
              </tr>
            </thead>
            <tbody>
              ${data.track1.map(r => `
                <tr>
                  <td data-label="类目" data-full="1">
                    <strong>${escapeHtml(r.label)}</strong>（${r.count}笔）
                    ${r.note ? `<div class="upg-row-sub">${escapeHtml(r.note)}</div>` : ''}
                  </td>
                  <td data-label="年预算" class="num">${r.hasBudgetYear ? '¥' + upgMoney(r.yearlyBudget, 0) : '未设'}</td>
                  <td data-label="月均参考" class="num">${r.monthlyTarget > 0 ? '¥' + upgMoney(r.monthlyTarget, 0) : '—'}</td>
                  <td data-label="今年累计" class="num"><strong>¥${upgMoney(r.ytd)}</strong></td>
                  <td data-label="月均实付" class="num"><strong>¥${upgMoney(r.monthlyAvg)}</strong></td>
                  <td data-label="${escapeHtml(latestYM)}" class="num">¥${upgMoney(r.latestAmt)}</td>
                  <td data-label="状态">${renderTrack1Status(r)}</td>
                  <td data-label="操作" data-full="1"><button type="button" class="upg-drill-btn" onclick="${r.id === 11 ? `upgOpenCheckupDrilldown('health_split', 11)` : `upgOpenCheckupDrilldown('track1', ${r.id})`}">明细</button></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- 板块二后半：可变支出 · 按年看的大额弹性 -->
      <section class="upg-track-card">
        <div class="upg-head">
          <div>
            <div class="upg-title">🟠 可变支出 · 按年看的大额弹性（10项） <span class="upg-tag upg-tag-orange">不看月均，只看全年额度</span></div>
            <div class="upg-sub">礼物、旅行、服装、买大件、家政体检等不是每个月都花的开销，直接看全年剩余额度和哪个月花得最多</div>
          </div>
        </div>
        <div class="rv-table-wrap">
          <table class="upg-track-table upg-m4-card-table upg-checkup-card-table">
            <thead>
              <tr>
                <th>类目</th>
                <th class="num">年预算</th>
                <th class="num">今年累计</th>
                <th class="num">剩余 / 超出</th>
                <th>花得最多的月份</th>
                <th class="num">${escapeHtml(latestYM)}</th>
                <th>状态</th>
                <th>明细</th>
              </tr>
            </thead>
            <tbody>
              ${data.track2.map(r => {
                const diff = r.yearlyBudget - r.ytd;
                const peakText = r.peakMonth ? `${r.peakMonth.slice(5)}月 ¥${upgMoney(r.peakAmt, 0)} (${r.peakPct.toFixed(1)}%)` : '暂无支出';
                const maxSource = r.maxSingle && diff < 0 ? `最大一笔：${r.maxSingle.date.slice(5)} ${r.maxSingle.item} ¥${upgMoney(r.maxSingle.amount, 0)}` : '';
                return `
                  <tr>
                    <td data-label="类目" data-full="1">
                      <strong>${escapeHtml(r.label)}</strong>（${r.count}笔）
                      ${(r.note || maxSource) ? `<div class="upg-row-sub">${escapeHtml([r.note, maxSource].filter(Boolean).join(' · '))}</div>` : ''}
                    </td>
                    <td data-label="年预算" class="num">${r.hasBudgetYear ? '¥' + upgMoney(r.yearlyBudget, 0) : '未设'}</td>
                    <td data-label="今年累计" class="num"><strong>¥${upgMoney(r.ytd)}</strong></td>
                    <td data-label="剩余/超出" class="num" style="color:${diff < 0 ? '#c53030' : '#0f6e56'};"><strong>${diff < 0 ? '超 ¥' + upgMoney(-diff) : '余 ¥' + upgMoney(diff)}</strong></td>
                    <td data-label="最多月份" data-full="1"><span style="font-size:12px;">${escapeHtml(peakText)}</span></td>
                    <td data-label="${escapeHtml(latestYM)}" class="num">¥${upgMoney(r.latestAmt)}</td>
                    <td data-label="状态">${renderTrack2Status(r)}</td>
                    <td data-label="操作" data-full="1"><button type="button" class="upg-drill-btn" onclick="upgOpenCheckupDrilldown('track2', ${r.id})">明细</button></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- 板块一：刚性固定支出 + 必要就医单列 -->
      <section class="upg-track-card is-isolated">
        <div class="upg-head">
          <div>
            <div class="upg-title">🔵 刚性固定支出 ＋ 必要就医（对应记账页「刚性」6项） <span class="upg-tag upg-tag-blue">固定必花 · 只做提前留钱</span></div>
            <div class="upg-sub">房租、水电煤气话费物业费、社保、基础/中端保险、车贷，加上看病买药的必要就医，不和弹性消费混在一起算超支</div>
          </div>
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <label style="font-size:12px; color:#4a5568; display:inline-flex; align-items:center; gap:4px; cursor:pointer;">
              <input type="checkbox" ${upgIncludePhysioInMedical ? 'checked' : ''} onchange="upgTogglePhysioMedical(this.checked)" />
              就医含中医推拿/刮痧（${data.healthMedRows.length}笔 ¥${upgMoney(medAmount)}）
            </label>
            <button type="button" class="upg-drill-btn" onclick="upgOpenCheckupDrilldown('health_split', 11)">🔍 看就医 vs 运动明细</button>
          </div>
        </div>
        <div class="rv-table-wrap">
          <table class="upg-track-table upg-m4-card-table upg-checkup-card-table">
            <thead>
              <tr>
                <th>刚性 / 必要就医项目</th>
                <th class="num">年预算</th>
                <th class="num">今年累计</th>
                <th class="num">按 12 个月平摊</th>
                <th class="num">${escapeHtml(latestYM)}</th>
                <th>归类</th>
                <th>明细</th>
              </tr>
            </thead>
            <tbody>
              ${data.track3.map(r => `
                <tr>
                  <td data-label="项目" data-full="1">
                    <strong>${escapeHtml(r.label)}</strong>（${r.count}笔）
                    ${r.note ? `<div class="upg-row-sub">${escapeHtml(r.note)}</div>` : ''}
                  </td>
                  <td data-label="年预算" class="num">${r.isMissingInBudgetYear ? '<span class="upg-tag upg-tag-purple">未单设</span>' : (r.yearlyBudget > 0 ? '¥' + upgMoney(r.yearlyBudget, 0) : '¥0')}</td>
                  <td data-label="今年累计" class="num"><strong>¥${upgMoney(r.ytd)}</strong></td>
                  <td data-label="按月平摊" class="num">¥${upgMoney(r.ytd / 12, 0)}/月</td>
                  <td data-label="${escapeHtml(latestYM)}" class="num">¥${upgMoney(r.latestAmt)}</td>
                  <td data-label="归类"><span class="upg-tag upg-tag-blue">${r.id === 11 ? '必要就医' : '刚性固定'}</span></td>
                  <td data-label="操作" data-full="1">${r.id === 2
                    ? `<div style="display:inline-flex;gap:6px;flex-wrap:nowrap;"><button type="button" class="upg-drill-btn" onclick="upgOpenCheckupDrilldown('util_split', 2)">明细</button><button type="button" class="upg-drill-btn" onclick="upgJumpToRadar()">📡 扣费</button></div>`
                    : `<button type="button" class="upg-drill-btn" onclick="${r.id === 11 ? `upgOpenCheckupDrilldown('health_split', 11)` : `upgOpenCheckupDrilldown('track3', ${r.id})`}">明细</button>`}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- 创业支出单独看 -->
      <section class="upg-track-card is-business">
        <div class="upg-head">
          <div>
            <div class="upg-title">🚀 创业支出（单独核算） <span class="upg-tag upg-tag-purple">不混入个人生活费</span></div>
            <div class="upg-sub">包含公司代账费、创业购置${crossBizYtd > 0 ? `，以及其他类目里标为创业的支出（¥${upgMoney(crossBizYtd)}）` : ''}，和个人开销完全分开记</div>
          </div>
        </div>
        <div class="rv-table-wrap">
          <table class="upg-track-table upg-m4-card-table upg-checkup-card-table">
            <thead>
              <tr>
                <th>创业类目</th>
                <th class="num">年预算</th>
                <th class="num">今年累计</th>
                <th class="num">${escapeHtml(latestYM)}</th>
                <th>备注建议</th>
                <th>明细</th>
              </tr>
            </thead>
            <tbody>
              ${data.track4.map(r => `
                <tr>
                  <td data-label="创业类目" data-full="1">
                    <strong>${escapeHtml(r.label)}</strong>（${r.count}笔）
                    ${r.note ? `<div class="upg-row-sub">${escapeHtml(r.note)}</div>` : ''}
                  </td>
                  <td data-label="年预算" class="num">${r.yearlyBudget > 0 ? '¥' + upgMoney(r.yearlyBudget, 0) : '其他类目'}</td>
                  <td data-label="今年累计" class="num"><strong>¥${upgMoney(r.ytd)}</strong></td>
                  <td data-label="${escapeHtml(latestYM)}" class="num">¥${upgMoney(r.latestAmt)}</td>
                  <td data-label="备注建议" data-full="1"><span style="font-size:12px; color:#4a5568;">${(r.id === 22 || r.id === 3) ? (r.hasBudgetYear ? `${escapeHtml(data.year)} 年度预算 ¥${upgMoney(r.yearlyBudget, 0)}/年` : `${escapeHtml(data.year)} 年度预算：未设`) : '单笔单独统计'}</span></td>
                  <td data-label="操作" data-full="1"><button type="button" class="upg-drill-btn" onclick="upgOpenCheckupDrilldown('track4', ${r.id})">明细</button></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  // 原生 #budgetList 与 #dashboardBudgetProgress 左连接补齐 24 类目 + 归属说明
  function patchBudgetStatusAlignment() {
    ensureBudgetYearSelectId();
    const host = document.getElementById('budgetList');
    if (!host || typeof categories === 'undefined' || typeof expenses === 'undefined') return;
    const year = typeof scopeBudgetYear !== 'undefined' ? scopeBudgetYear : new Date().getFullYear();
    const merged = upgMergedBudgetCats(year);
    const hasYearBudget = merged.some(c => c.hasBudgetYear);
    const hasAnyNote = hasYearBudget && merged.some(c => c.note || c.monthly != null);
    const table = host.querySelector('.rv-table');
    const thead = host.querySelector('.rv-table thead');
    const tbody = host.querySelector('.rv-table tbody');
    if (!tbody) return;
    if (table && table.classList) table.classList.add('upg-budget-list-table');

    if (thead) {
      thead.innerHTML = hasAnyNote
        ? '<tr><th>类目</th><th>年度预算</th><th>明细 / 怎么定的</th><th>净付款</th><th>年度剩余</th></tr>'
        : '<tr><th>类目</th><th>年度预算</th><th>净付款</th><th>年度剩余</th></tr>';
    }

    tbody.innerHTML = merged.map(c => {
      const catRows = expenses.filter(e => e.date && e.date.startsWith(String(year)) && Number(e.categoryId) === Number(c.id));
      const retCents = upgCatReturnsCents(c.id, year);
      const amount = Math.round((upgSumExpensesCents(catRows) - retCents)) / 100;
      const budgetCell = !hasYearBudget
        ? '未知'
        : c.isMissingInBudgetYear
          ? '<span class="upg-tag upg-tag-purple">年度预算未设</span>'
          : (typeof scopeMoney === 'function' ? scopeMoney(c.yearly) : `¥${upgMoney(c.yearly)}`);
      const sp = upgCatSplit(c);
      const splitHint = hasYearBudget && sp.split
        ? (sp.monthly > 0
            ? `<div class="upg-row-sub">每月 ¥${upgMoney(sp.monthly, 0)} × 12${sp.fixed > 0 ? ` + 每年 ¥${upgMoney(sp.fixed, 0)}` : ''}</div>`
            : (Number(c.yearly) > 0 ? '<div class="upg-row-sub">每年固定</div>' : ''))
        : '';
      const remCell = !hasYearBudget
        ? '—'
        : c.isMissingInBudgetYear
          ? '<span style="font-size:12px;color:#718096;">按实付追踪</span>'
          : (typeof scopeMoney === 'function' ? scopeMoney(Number(c.yearly) - amount) : `¥${upgMoney(Number(c.yearly) - amount)}`);

      let scopeHint = '';
      if (Number(c.id) === 21) {
        const pAmt = Math.round(upgSumExpensesCents(catRows.filter(e => upgScope(e) === 'personal'))) / 100;
        const bAmt = Math.round(upgSumExpensesCents(catRows.filter(e => upgScope(e) === 'business'))) / 100;
        if (bAmt > 0) scopeHint = `<div class="upg-row-sub">个人 ¥${upgMoney(pAmt)} · 创业单笔覆盖 ¥${upgMoney(bAmt)}</div>`;
      }
      const noteCell = hasAnyNote
        ? `<td data-label="明细 / 怎么定的" class="upg-budget-note-cell${c.note ? '' : ' is-empty'}">${c.note ? escapeHtml(c.note) : '<span style="color:#a0aec0;">—</span>'}</td>`
        : '';
      return `<tr>
        <td data-label="类目"><button class="text-button" onclick="rvCategoryRecords(${Number(c.id)},${year})">${escapeHtml(c.name)}</button>${scopeHint}</td>
        <td data-label="年度预算">${budgetCell}${splitHint}</td>
        ${noteCell}
        <td data-label="净付款">${typeof scopeMoney === 'function' ? scopeMoney(amount) : '¥' + upgMoney(amount)}</td>
        <td data-label="年度剩余">${remCell}</td>
      </tr>`;
    }).join('');
  }

  function patchDashboardBudgetAlignment() {
    const box = document.getElementById('dashboardBudgetProgress');
    if (!box || typeof categories === 'undefined' || typeof expenses === 'undefined') return;
    const year = new Date().getFullYear();
    const merged = upgMergedBudgetCats(year);
    const rows = merged.map(c => {
      const catRows = expenses.filter(e => e.date && e.date.startsWith(String(year)) && Number(e.categoryId) === Number(c.id));
      const spent = Math.round((upgSumExpensesCents(catRows) - upgCatReturnsCents(c.id, year))) / 100;
      const yearly = Number(c.yearly || 0);
      return { ...c, spent, yearly, percent: yearly > 0 ? (spent / yearly) * 100 : (spent > 0 ? 100 : 0) };
    }).sort((a, b) => {
      if (a.yearly > 0 && b.yearly > 0) return b.percent - a.percent;
      if (a.yearly > 0) return -1;
      if (b.yearly > 0) return 1;
      return b.spent - a.spent;
    }).slice(0, 4);
    box.innerHTML = rows.map(c => `
      <div class="progress-item">
        <div class="progress-label">
          <span>${escapeHtml(c.name)}</span>
          <span>${scopeMoney(c.spent)} / ${c.isMissingInBudgetYear ? '未设预算' : scopeMoney(c.yearly)}</span>
        </div>
        <div class="progress-bar">
          <div class="progress-fill ${c.percent > 100 ? 'red' : c.percent > 80 ? 'yellow' : 'green'}" style="width:${Math.max(0, Math.min(c.percent, 100))}%"></div>
        </div>
      </div>`).join('') + `<button class="btn btn-outline btn-sm" onclick="switchPage('budget')">查看全部年度预算 (24类目)</button>`;
  }

  // ==================== 7. 升级 5 (M3)：全动态月度/季度/年度复盘体系 + 笔记与外部 AI 导出 ====================
  function upgComputeYearHabitBenchmarks(yearStr) {
    const yrExps = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && e.date.startsWith(String(yearStr)) && upgScope(e) === 'personal');
    const activeMonths = Array.from(new Set(yrExps.map(e => e.date.slice(0, 7)))).sort();
    const mCount = Math.max(1, activeMonths.length);
    const rangeLabel = activeMonths.length
      ? (activeMonths.length === 1
        ? `${Number(activeMonths[0].slice(5))}月`
        : `${Number(activeMonths[0].slice(5))}–${Number(activeMonths[activeMonths.length - 1].slice(5))}月均`)
      : `${yearStr}年月均`;

    const calcHabit = (filterFn) => {
      const rows = yrExps.filter(filterFn);
      const totalAmt = Math.round(upgSumExpensesCents(rows)) / 100;
      const byMonth = {};
      for (const r of rows) {
        const ym = r.date.slice(0, 7);
        if (!byMonth[ym]) byMonth[ym] = { ym, count: 0, cents: 0 };
        byMonth[ym].count += 1;
        byMonth[ym].cents += Math.round((Number(r.amount) || 0) * 100);
      }
      const peakEntry = Object.values(byMonth).sort((a, b) => b.cents - a.cents)[0] || null;
      const latestYM = activeMonths[activeMonths.length - 1] || '';
      const latestRec = latestYM && byMonth[latestYM]
        ? { ym: latestYM, count: byMonth[latestYM].count, amount: byMonth[latestYM].cents / 100 }
        : { ym: latestYM, count: 0, amount: 0 };
      return {
        totalCount: rows.length,
        totalAmt,
        avgCount: rows.length / mCount,
        avgAmt: totalAmt / mCount,
        peak: peakEntry ? { ym: peakEntry.ym, count: peakEntry.count, amount: peakEntry.cents / 100 } : null,
        latest: latestRec
      };
    };

    return {
      year: String(yearStr),
      activeMonths,
      mCount,
      rangeLabel,
      coffee: calcHabit(e => UPG_COFFEE_RE.test(String(e.item || ''))),
      dining: calcHabit(e => Number(e.categoryId) === 9),
      taxi: calcHabit(e => UPG_TAXI_RE.test(String(e.item || ''))),
      gifts: calcHabit(e => [12, 13, 14, 15].includes(Number(e.categoryId)))
    };
  }

  function upgGetNotesMap() {
    const key = (upgSandboxMode || upgIsSandboxUrl())
      ? upgSbxKey('notes')
      : ('finance_upg_notes_' + upgSandboxUser());
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function upgSaveNoteForPeriod(periodKey, text) {
    const key = (upgSandboxMode || upgIsSandboxUrl())
      ? upgSbxKey('notes')
      : ('finance_upg_notes_' + upgSandboxUser());
    const map = upgGetNotesMap();
    if (String(text || '').trim()) map[periodKey] = String(text);
    else delete map[periodKey];
    try {
      localStorage.setItem(key, JSON.stringify(map));
    } catch (e) {
      console.warn('save note error:', e);
    }
    return map;
  }

  window.upgSaveMonthNote = function (periodKey) {
    const el = document.getElementById('upgMonthNoteInput');
    if (!el) return;
    upgSaveNoteForPeriod(periodKey, el.value);
    const badge = document.getElementById('upgNoteSavedBadge');
    if (badge) {
      badge.textContent = '✅ 已保存至本地浏览器缓存（刷新保留）';
      badge.className = 'upg-tag upg-tag-green';
    }
    if (typeof showToast === 'function') showToast(`${periodKey} 个人复盘笔记已保存（仅存本地）`, 'success');
  };

  function upgComputePeriodStats(start, end, scopeFilter = '') {
    const exps = (typeof expenses !== 'undefined' ? expenses : []).filter(e => e.date && e.date >= start && e.date <= end && (!scopeFilter || upgScope(e) === scopeFilter));
    const incs = (typeof incomes !== 'undefined' ? incomes : []).filter(i => i.date && i.date >= start && i.date <= end);
    const totalInc = Math.round(incs.reduce((s, i) => s + Math.round((Number(i.amount) || 0) * 100), 0)) / 100;

    // 严格按记账页的两大板块：个人刚性（房租/水电通信/社保/商保/车贷） vs 个人日常+弹性（16项可变），创业单独统计
    let social = 0, biz = 0, bizCount = 0, rent = 0, util = 0, ins = 0, carLoan = 0, personalVar = 0, totalExp = 0;
    for (const e of exps) {
      const amtC = Math.round((Number(e.amount) || 0) * 100);
      totalExp += amtC;
      const sc = upgScope(e);
      if (sc === 'business') { biz += amtC; bizCount++; continue; }
      const cid = Number(e.categoryId);
      if (cid === 24) social += amtC;
      else if (cid === 1) rent += amtC;
      else if (cid === 2) util += amtC;
      else if (cid === 4 || cid === 5) ins += amtC;
      else if (cid === 23) carLoan += amtC;
      else personalVar += amtC;
    }
    const personalRigidFixed = (social + rent + util + ins + carLoan) / 100;
    const personalNonSocial = (totalExp - biz - social) / 100;
    const controlled = personalVar / 100;
    const totalExpYuan = totalExp / 100;
    const netCashflow = Math.round((totalInc - totalExpYuan) * 100) / 100;

    // 常见消费习惯（个人口径）
    const pRows = exps.filter(e => upgScope(e) === 'personal');
    const coffeeRows = pRows.filter(e => UPG_COFFEE_RE.test(String(e.item || '')));
    const diningRows = pRows.filter(e => Number(e.categoryId) === 9);
    const taxiRows = pRows.filter(e => UPG_TAXI_RE.test(String(e.item || '')));
    const giftRows = pRows.filter(e => [12, 13, 14, 15].includes(Number(e.categoryId)));
    const leakRows = exps.filter(e => {
      const item = String(e.item || '');
      if (Number(e.categoryId) === 2 && /短信/i.test(item) && Number(e.amount) <= 5) return false;
      return /(忘记取消|没注意|逾期|罚款|会员|网盘)/i.test(item);
    });
    const spaRows = pRows.filter(e => Number(e.categoryId) === 11 && UPG_SPA_GYM_RE.test(String(e.item || '')) && !/中医/i.test(String(e.item || '')));

    const top8 = exps.slice().sort((a, b) => Number(b.amount) - Number(a.amount)).slice(0, 8);
    return {
      exps, incs, count: exps.length,
      totalInc,
      totalExp: totalExpYuan,
      social: social / 100,
      biz: biz / 100,
      bizCount,
      rent: rent / 100,
      util: util / 100,
      ins: ins / 100,
      carLoan: carLoan / 100,
      personalRigidFixed,
      personalNonSocial,
      controlled,
      netCashflow,
      habits: {
        coffee: { count: coffeeRows.length, amount: Math.round(upgSumExpensesCents(coffeeRows)) / 100 },
        dining: { count: diningRows.length, amount: Math.round(upgSumExpensesCents(diningRows)) / 100 },
        taxi: { count: taxiRows.length, amount: Math.round(upgSumExpensesCents(taxiRows)) / 100 },
        gifts: { count: giftRows.length, amount: Math.round(upgSumExpensesCents(giftRows)) / 100, maxSingle: giftRows.slice().sort((a, b) => Number(b.amount) - Number(a.amount))[0] || null }
      },
      leakRows,
      spaRows,
      top8
    };
  }

  function upgYoYCheck(ym, scopeFilter = '') {
    const prevYM = `${Number(ym.slice(0, 4)) - 1}-${ym.slice(5, 7)}`;
    const prevRows = (typeof expenses !== 'undefined' ? expenses : []).filter(e => e.date && e.date.startsWith(prevYM) && (!scopeFilter || upgScope(e) === scopeFilter));
    const prevVerified = typeof rvMonthStatus === 'function' ? rvMonthStatus(prevYM).verified : false;
    if (prevRows.length === 0 && !prevVerified) {
      return { hasData: false, prevYM, text: `去年同期 (${prevYM})：没有记录（不做同比）` };
    }
    const prevAmt = Math.round(upgSumExpensesCents(prevRows)) / 100;
    return { hasData: true, prevYM, prevAmt, text: `去年同期 (${prevYM})：¥${upgMoney(prevAmt)}（${prevRows.length} 笔${prevVerified ? ' · 已核对' : ' · 待核对'}）` };
  }

  function upgBuildSmartActions(stats, afterRentBuffer, yrBench) {
    const actions = [];
    const bench = yrBench || upgComputeYearHabitBenchmarks(localDateString().slice(0, 4));
    const investAsset = upgPrimaryInvestAsset();
    const investName = investAsset?.name || '长期投资底仓';
    if (stats.leakRows.length > 0) {
      const leakSum = Math.round(upgSumExpensesCents(stats.leakRows)) / 100;
      actions.push(`抽空检查并关掉本月发现的 ${stats.leakRows.length} 笔自动扣费/滞纳项（共 ¥${upgMoney(leakSum)}，比如 ${stats.leakRows[0].item}）。`);
    }
    const actYear = stats.exps?.[0]?.date ? stats.exps[0].date.slice(0, 4) : upgCurYear();
    const diningRef = upgDiningMonthlyRef(actYear);
    if (stats.habits.dining.amount > diningRef) {
      actions.push(`本月外食外卖花了 ¥${upgMoney(stats.habits.dining.amount)}（${stats.habits.dining.count} 笔），比今年月均预算 ¥${upgMoney(diningRef, 0)} 高出 ¥${upgMoney(stats.habits.dining.amount - diningRef)}，下个月外食慢慢往今年月均预算 ¥${upgMoney(diningRef, 0)} 靠拢。`);
    }
    if (stats.habits.gifts.maxSingle && Number(stats.habits.gifts.maxSingle.amount) > 500) {
      actions.push(`本月有一笔偏大的礼物「${stats.habits.gifts.maxSingle.item}」¥${upgMoney(stats.habits.gifts.maxSingle.amount)}，下个月送礼尽量控制在 ¥300–500 以内。`);
    }
    if (stats.spaRows.length > 0) {
      const spaSum = Math.round(upgSumExpensesCents(stats.spaRows)) / 100;
      actions.push(`本月健身/SPA 花了 ¥${upgMoney(spaSum)}（${stats.spaRows.length} 笔），先把手上已有的卡用完，暂时不办新卡。`);
    }
    if (bench.taxi.avgAmt > 0 && stats.habits.taxi.amount > bench.taxi.avgAmt * 1.15) {
      actions.push(`本月打车/顺风车花了 ¥${upgMoney(stats.habits.taxi.amount)}（${stats.habits.taxi.count} 笔），高于本年月均 ¥${upgMoney(bench.taxi.avgAmt)}，下个月短途尽量多坐地铁。`);
    }
    if (afterRentBuffer < 30000) {
      actions.push(`扣掉下期房租后手头备用金剩 ¥${upgMoney(afterRentBuffer)}（低于 3 万），先暂缓买大件、补足现金，尽量不动${investName}。`);
    }
    if (actions.length < 3) {
      const varTarget = upgMonthlyVarTarget(actYear);
      const defaults = [
        `守好${investName}尽量不动，同时手里常备 3–5 万流动资金用来应急和付房租。`,
        `每月个人日常+弹性尽量控制在 ¥${upgMoney(varTarget, 0)} 目标以内，结余优先留给大额固定支出。`,
        '每周日花 3 分钟顺手对一下记账和自动续费，别漏记也别忘了关不用的会员。'
      ];
      for (const d of defaults) {
        if (actions.length < 3) actions.push(d);
      }
    }
    return actions.slice(0, 3);
  }

  window.upgOpenPromptModal = function (periodKey, start, end, scopeFilter) {
    const isYearMode = /^\d{4}$/.test(String(periodKey || ''));
    const yrStr = String(periodKey || localDateString()).slice(0, 4);
    const stats = upgComputePeriodStats(start, end, scopeFilter);
    const yrBench = upgComputeYearHabitBenchmarks(yrStr);
    const notesMap = upgGetNotesMap();
    const noteText = (document.getElementById('upgMonthNoteInput')?.value ?? notesMap[periodKey] ?? '').trim();

    const nw = typeof assetTotals === 'function' ? assetTotals().net : 0;
    const liq = upgGetLiquidStats();
    const cashNow = upgCashNow(liq.total);
    const lent = (typeof assets !== 'undefined' ? assets : []).filter(a => a.id === 'lent' || a.typeId === 'receivable').reduce((s, a) => s + (Number(a.value) || 0), 0);
    const primaryInvest = upgPrimaryInvestAsset();
    const nextRent = upgInferNextRent();
    const afterRent = Math.round((cashNow.now - (nextRent.hasRent ? nextRent.amount : 0)) * 100) / 100;
    const varTarget = upgMonthlyVarTarget(yrStr);
    const diningRef = upgDiningMonthlyRef(yrStr);
    const refYear = upgBudgetForYear(yrStr).year;
    const pCmp = /^\d{4}-\d{2}$/.test(String(periodKey || '')) ? upgVarCompare(periodKey) : null;
    const varNote = pCmp && pCmp.split
      ? `其中每月都花的 ¥${upgMoney(pCmp.counted)}，对比每月 ¥${upgMoney(varTarget, 0)} 目标；旅行、礼物等按全年额度看的 ¥${upgMoney(pCmp.annualMonth)}，今年已用 ¥${upgMoney(pCmp.annualYtd, 0)} / ¥${upgMoney(pCmp.annualBudget, 0)}`
      : `对比当前每月 ¥${upgMoney(varTarget, 0)} 目标`;

    const scopeName = scopeFilter === 'personal' ? '仅个人' : scopeFilter === 'business' ? '仅创业' : '全部账本';
    const top8Lines = stats.top8.length
      ? stats.top8.map((e, i) => `  ${i + 1}. ${e.date} | ${e.item} | ¥${upgMoney(e.amount)} | ${e.categoryName} (${upgScope(e) === 'business' ? '创业' : '个人'})`).join('\n')
      : '  （本期间暂无支出记录）';

    let annualExtra = '';
    if (isYearMode && typeof upgComputeAnnualYearStats === 'function') {
      const yrData = upgComputeAnnualYearStats(periodKey, scopeFilter);
      annualExtra = [
        ``,
        `【年度覆盖情况与月均汇总】`,
        `- 数据覆盖：${yrData.coverage.text}`,
        `- 有记账月份平均总支出：¥${upgMoney(yrData.activeMonthlyAvgExp)} / 月 · 日常+弹性月均：¥${upgMoney(yrData.activeMonthlyAvgCtrl)} / 月`,
        `- 收入构成${scopeFilter ? '（全部账本参考）' : ''}：总进账 ¥${upgMoney(yrData.totalInc)}（主业/副业 ¥${upgMoney(yrData.selfEarnedInc)} · 其他/转账 ¥${upgMoney(yrData.transferInc)}）`,
        scopeFilter
          ? `- 收支结余：单口径筛选（${scopeName}）下不跨口径计算净结余`
          : `- 同口径收支结余：${upgFmtCurrency(yrData.matchedNet, 2, true)}${yrData.matchedSavingRate !== null ? `（储蓄率 ${yrData.matchedSavingRate.toFixed(1)}%）` : '（当年收入记录不全，不算全年储蓄率）'}`
      ].join('\n');
    }

    const mmfPart = liq.hasMmf ? `活期 ¥${upgMoney(liq.bank)} · 含${liq.mmfName} ¥${upgMoney(liq.mmf)}` : `活期 ¥${upgMoney(liq.bank)}`;
    const rentPart = nextRent.hasRent ? `，付完 ${nextRent.date.slice(5)} ¥${upgMoney(nextRent.amount, 0)} 房租后余 ¥${upgMoney(afterRent)}` : '';
    const liquidLine = `- 流动资金：约 ¥${upgMoney(cashNow.now)}（${cashNow.regDate ? `${cashNow.regDate} 登记：` : ''}${mmfPart}${rentPart}）`;

    const summaryStr = [
      `请帮我看看我在【${periodKey}】（范围：${scopeName}，时间 ${start} ~ ${end}）的真实记账数据，用平实直白的话给我复盘一下，并结合我的长期存钱目标提几点具体建议：`,
      ``,
      `一、两大板块支出与收入汇总`,
      `- 期间总支出：¥${upgMoney(stats.totalExp)}（${stats.count} 笔）`,
      `- 个人日常+弹性（可变支出）：¥${upgMoney(stats.controlled)}（${varNote}）`,
      `- 个人刚性固定：¥${upgMoney(stats.personalRigidFixed)}（房租 ¥${upgMoney(stats.rent)} · 水电通信 ¥${upgMoney(stats.util)} · 社保 ¥${upgMoney(stats.social)} · 商保 ¥${upgMoney(stats.ins)}${stats.carLoan > 0 ? ` · 车贷 ¥${upgMoney(stats.carLoan)}` : ''}）`,
      `- 创业支出：¥${upgMoney(stats.biz)}`,
      scopeFilter
        ? `- 期间总收入（参考）：¥${upgMoney(stats.totalInc)}`
        : `- 期间总收入：¥${upgMoney(stats.totalInc)} | 收支净结余：${upgFmtCurrency(stats.netCashflow, 2, true)}`,
      annualExtra,
      ``,
      `二、常见消费习惯（个人）`,
      `- 咖啡奶茶：${stats.habits.coffee.count} 笔 ¥${upgMoney(stats.habits.coffee.amount)}（${yrStr}年${yrBench.rangeLabel} ${yrBench.coffee.avgCount.toFixed(2)}笔 / ¥${upgMoney(yrBench.coffee.avgAmt)}）`,
      `- 外食外卖：${stats.habits.dining.count} 笔 ¥${upgMoney(stats.habits.dining.amount)}（${yrStr}年${yrBench.rangeLabel} ${yrBench.dining.avgCount.toFixed(2)}笔 / ¥${upgMoney(yrBench.dining.avgAmt)}，${refYear}年预算 ¥${upgMoney(diningRef, 0)}/月）`,
      `- 打车网约车：${stats.habits.taxi.count} 笔 ¥${upgMoney(stats.habits.taxi.amount)}（${yrStr}年${yrBench.rangeLabel} ${yrBench.taxi.avgCount.toFixed(2)}笔 / ¥${upgMoney(yrBench.taxi.avgAmt)}）`,
      `- 人情礼物合计：${stats.habits.gifts.count} 笔 ¥${upgMoney(stats.habits.gifts.amount)}（${yrStr}年${yrBench.rangeLabel} ¥${upgMoney(yrBench.gifts.avgAmt)}）`,
      ``,
      `三、本期金额最大的前 8 笔支出`,
      top8Lines,
      ``,
      `四、当前资产与流动资金`,
      `- 总净资产：¥${upgMoney(nw)}`,
      `- ${primaryInvest ? primaryInvest.name : '长期投资资产'}：${primaryInvest ? '¥' + upgMoney(primaryInvest.value) : '—'}`,
      liquidLine,
      `- 借出款（待收回）：¥${upgMoney(lent)}`,
      ``,
      `五、我自己的${isYearMode ? '年度' : '本月'}笔记`,
      noteText || '（暂未填写）',
      ``,
      `请用大白话直接告诉我：1）${isYearMode ? '这一年' : '这个月'}哪里花得偏多或容易忽略？2）哪些地方做得不错值得继续保持？3）接下来最实用的 3 个小调整建议。`
    ].filter(x => x !== '').join('\n');

    document.getElementById('upgAiPromptModal')?.remove();
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'upgAiPromptModal';
    modal.innerHTML = `
      <div class="modal" style="max-width:680px; max-height:85vh; display:flex; flex-direction:column;">
        <div class="card-header-flex">
          <h3>📋 外部 AI 复盘数据摘要（${escapeHtml(periodKey)}）</h3>
          <button type="button" onclick="document.getElementById('upgAiPromptModal').remove()" style="background:none;border:none;font-size:20px;cursor:pointer;">✕</button>
        </div>
        <div class="upg-ai-helper">💡 <strong>使用说明</strong>：网站内不直接聊天。下方已为您整理好结构化账单数据并自动复制，直接粘贴到 <strong>豆包 / DeepSeek / ChatGPT</strong> 等外部 AI 对话框提问即可。</div>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin:4px 0 8px; flex-wrap:wrap;">
          <span id="upgPromptCopyStatus" class="upg-tag upg-tag-purple">正在为您复制到剪贴板...</span>
        </div>
        <textarea id="upgAiPromptText" style="width:100%; min-height:300px; padding:12px; border:1.5px solid #cbd5e0; border-radius:10px; font-size:14px; line-height:1.55; box-sizing:border-box; resize:vertical;">${escapeHtml(summaryStr)}</textarea>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
          <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('upgAiPromptModal').remove()">关闭</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="upgCopyPromptText(true, true)">📋 复制并关闭</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    upgCopyPromptText(false);
  };

  window.upgCopyPromptText = async function (showDoneToast = true, closeAfter = false) {
    const ta = document.getElementById('upgAiPromptText');
    const st = document.getElementById('upgPromptCopyStatus');
    if (!ta) {
      if (closeAfter) document.getElementById('upgAiPromptModal')?.remove();
      return;
    }
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(ta.value);
        copied = true;
      }
    } catch {}
    if (!copied) {
      try {
        ta.select();
        copied = document.execCommand('copy');
      } catch {}
    }
    if (copied) {
      if (st) { st.textContent = '✅ 已自动复制到剪贴板，去外部 AI 对话框粘贴即可'; st.className = 'upg-tag upg-tag-green'; }
      if (showDoneToast && typeof showToast === 'function') showToast('已复制外部 AI 复盘数据摘要', 'success');
    } else {
      if (st) { st.textContent = '⚠️ 请全选下方文本手动复制后，粘贴到外部 AI 提问'; st.className = 'upg-tag upg-tag-orange'; }
      if (showDoneToast && typeof showToast === 'function') showToast('请手动全选下方文本复制', 'info');
    }
    if (closeAfter) document.getElementById('upgAiPromptModal')?.remove();
  };

  function upgIsTransferIncome(i) {
    if (!i) return false;
    return i.type === '转账' || /(往来转账|外部支持|转账|转入|借款|垫付|代付)/i.test(String(i.item || ''));
  }

  function upgYearCoverage(yearStr, expRows, incRows) {
    const todayYM = localDateString().slice(0, 7);
    const curYear = Number(todayYM.slice(0, 4));
    const yrNum = Number(yearStr);
    const expMonthsSet = new Set(expRows.map(e => e.date.slice(0, 7)));
    const incMonthsSet = new Set(incRows.map(i => i.date.slice(0, 7)));
    const expMonths = Array.from(expMonthsSet).sort();
    const incMonths = Array.from(incMonthsSet).sort();
    const lastExpectedMonth = yrNum < curYear ? 12 : Math.max(1, Number(todayYM.slice(5, 7)));
    const missingClosedExp = [];
    for (let m = 1; m <= lastExpectedMonth; m++) {
      const ym = `${yearStr}-${String(m).padStart(2, '0')}`;
      const verified = typeof rvMonthStatus === 'function' ? rvMonthStatus(ym).verified : false;
      if (ym < todayYM && !expMonthsSet.has(ym) && !verified) {
        missingClosedExp.push(m);
      }
    }
    const formatRanges = nums => {
      if (!nums.length) return '无';
      const ranges = [];
      let s = nums[0], p = nums[0];
      for (let i = 1; i < nums.length; i++) {
        if (nums[i] === p + 1) p = nums[i];
        else { ranges.push(s === p ? `${s}月` : `${s}–${p}月`); s = p = nums[i]; }
      }
      ranges.push(s === p ? `${s}月` : `${s}–${p}月`);
      return ranges.join('、');
    };
    const expNums = expMonths.map(x => Number(x.slice(5, 7)));
    const incNums = incMonths.map(x => Number(x.slice(5, 7)));
    const expRangeLabel = formatRanges(expNums);
    const incRangeLabel = formatRanges(incNums);
    const hasCurrentUnrecorded = yrNum === curYear && !expMonthsSet.has(todayYM);

    const noIncMeansZero = !!(typeof rvRecordingPolicy === 'function' && rvRecordingPolicy().noIncomeEntryMeansZero);
    let text = '';
    let shortBadge = '';
    let isWarn = false;
    if (expMonths.length === 12 && incMonths.length === 12) {
      text = `支出 1–12月完整（${expRows.length}笔）· 收入 1–12月完整（${incRows.length}笔）`;
      shortBadge = '1–12月完整';
    } else if (expMonths.length === 12 && incMonths.length < 12 && (yrNum < curYear || !noIncMeansZero)) {
      text = `支出 1–12月完整（${expRows.length}笔）· 收入仅记 ${incMonths.length} 个月（${incRangeLabel}），收支差额非全年真实亏损`;
      shortBadge = `支出12月 · 收入仅${incMonths.length}月`;
      isWarn = true;
    } else if (expMonths.length === 12 && incMonths.length < 12) {
      text = `支出 1–12月完整（${expRows.length}笔）· 收入记 ${incRangeLabel}（${incRows.length}笔，按约定未记收入即无进账）`;
      shortBadge = '1–12月（按约定未记收入即无进账）';
      isWarn = false;
    } else if (missingClosedExp.length > 0 && yrNum < curYear) {
      text = `支出仅记 ${expRangeLabel}（${expRows.length}笔，缺 ${formatRanges(missingClosedExp)}）· 收入记 ${incRangeLabel}（${incRows.length}笔）`;
      shortBadge = `支出仅${expRangeLabel}（缺${formatRanges(missingClosedExp)}）`;
      isWarn = true;
    } else {
      const ongoingNote = hasCurrentUnrecorded ? `，${Number(todayYM.slice(5, 7))}月暂未入账` : '';
      text = !expRows.length ? '还没有记录' : `截至 ${expRangeLabel}（${expRows.length}笔${ongoingNote}）· 按约定未新增收入即无进账`;
      shortBadge = expRows.length ? `截至 ${expRangeLabel}${ongoingNote}` : '还没有记录';
      isWarn = missingClosedExp.length > 0;
    }

    return {
      expMonths,
      incMonths,
      expMonthsSet,
      incMonthsSet,
      missingClosedExp,
      expRangeLabel,
      incRangeLabel,
      shortBadge,
      text,
      isWarn,
      incomeIncomplete: yrNum < curYear && incMonths.length <= 6
    };
  }

  function upgComputeAnnualYearStats(yearStr, scopeFilter = '') {
    const allExps = typeof expenses !== 'undefined' ? expenses : [];
    const allIncs = typeof incomes !== 'undefined' ? incomes : [];
    const yrExpsAll = allExps.filter(e => e.date && e.date.startsWith(yearStr));
    const yrExps = scopeFilter ? yrExpsAll.filter(e => upgScope(e) === scopeFilter) : yrExpsAll;
    const yrIncs = allIncs.filter(i => i.date && i.date.startsWith(yearStr));

    const coverage = upgYearCoverage(yearStr, yrExpsAll, yrIncs);
    const stats = upgComputePeriodStats(`${yearStr}-01-01`, `${yearStr}-12-31`, scopeFilter);
    const activeMonths = Math.max(1, coverage.expMonths.length);

    let totalIncC = 0, transferIncC = 0, salaryBonusC = 0, sideBizC = 0, matchedIncC = 0;
    for (const i of yrIncs) {
      const c = Math.round((Number(i.amount) || 0) * 100);
      totalIncC += c;
      if (upgIsTransferIncome(i)) transferIncC += c;
      else if (i.type === '工资' || i.type === '奖金') salaryBonusC += c;
      else sideBizC += c;
      if (coverage.expMonthsSet.has(i.date.slice(0, 7))) matchedIncC += c;
    }
    const selfEarnedIncC = totalIncC - transferIncC;
    const totalExpC = Math.round(stats.totalExp * 100);
    const recordedNetC = totalIncC - totalExpC;
    const matchedNetC = matchedIncC - totalExpC;
    const matchedSavingRate = !coverage.incomeIncomplete && matchedIncC > 0
      ? (matchedNetC / matchedIncC) * 100
      : null;

    const todayYM = localDateString().slice(0, 7);
    const months12 = Array.from({ length: 12 }, (_, idx) => {
      const m = String(idx + 1).padStart(2, '0');
      const ym = `${yearStr}-${m}`;
      const mExps = yrExps.filter(e => e.date.startsWith(ym));
      const mIncs = yrIncs.filter(i => i.date.startsWith(ym));
      let expC = 0, ctrlC = 0, rigidC = 0, bizC = 0;
      for (const e of mExps) {
        const c = Math.round((Number(e.amount) || 0) * 100);
        expC += c;
        if (upgScope(e) === 'business') { bizC += c; continue; }
        const cid = Number(e.categoryId);
        if ([1, 2, 4, 5, 23, 24].includes(cid)) rigidC += c;
        else ctrlC += c;
      }
      const incC = mIncs.reduce((s, i) => s + Math.round((Number(i.amount) || 0) * 100), 0);
      const isFuture = ym > todayYM;
      const isMissingClosed = mExps.length === 0 && ym < todayYM && !(typeof rvMonthStatus === 'function' && rvMonthStatus(ym).verified);
      return {
        ym,
        label: `${idx + 1}月`,
        expCount: mExps.length,
        totalExp: expC / 100,
        controlled: ctrlC / 100,
        rigid: rigidC / 100,
        biz: bizC / 100,
        incTotal: incC / 100,
        net: (incC - expC) / 100,
        hasExp: mExps.length > 0,
        isFuture,
        isMissingClosed
      };
    });

    // Top 8 categories with peak month
    const byCat = new Map();
    for (const e of yrExps) {
      const cid = Number(e.categoryId);
      const name = (typeof categories !== 'undefined' ? categories : []).find(c => Number(c.id) === cid)?.name || e.categoryName || `类目${cid}`;
      if (!byCat.has(cid)) byCat.set(cid, { id: cid, name, cents: 0, count: 0, byMonth: {} });
      const rec = byCat.get(cid);
      const c = Math.round((Number(e.amount) || 0) * 100);
      rec.cents += c;
      rec.count += 1;
      const ym = e.date.slice(0, 7);
      rec.byMonth[ym] = (rec.byMonth[ym] || 0) + c;
    }
    const topCategories = Array.from(byCat.values())
      .sort((a, b) => b.cents - a.cents)
      .slice(0, 8)
      .map(c => {
        const ytd = c.cents / 100;
        const pct = totalExpC > 0 ? (c.cents / totalExpC) * 100 : 0;
        const peak = Object.entries(c.byMonth).sort((a, b) => b[1] - a[1])[0] || null;
        return {
          id: c.id,
          name: c.name,
          count: c.count,
          ytd,
          pct,
          peakMonth: peak ? peak[0] : null,
          peakPct: peak && c.cents > 0 ? (peak[1] / c.cents) * 100 : 0
        };
      });

    const pRows = yrExpsAll.filter(e => upgScope(e) === 'personal');
    const clothRows = pRows.filter(e => Number(e.categoryId) === 16);
    const travelRows = pRows.filter(e => Number(e.categoryId) === 19);

    return {
      year: yearStr,
      coverage,
      stats,
      activeMonths: coverage.expMonths.length,
      activeMonthlyAvgExp: stats.totalExp / activeMonths,
      activeMonthlyAvgCtrl: stats.controlled / activeMonths,
      totalInc: totalIncC / 100,
      selfEarnedInc: selfEarnedIncC / 100,
      transferInc: transferIncC / 100,
      salaryBonusInc: salaryBonusC / 100,
      sideBizInc: sideBizC / 100,
      matchedInc: matchedIncC / 100,
      recordedNet: recordedNetC / 100,
      matchedNet: matchedNetC / 100,
      matchedSavingRate,
      months12,
      topCategories,
      clothSummary: { count: clothRows.length, amount: upgSumExpensesCents(clothRows) / 100 },
      travelSummary: { count: travelRows.length, amount: upgSumExpensesCents(travelRows) / 100 }
    };
  }

  window.upgSetReportMode = function (nextMode) {
    const modeEl = document.getElementById('reportMode');
    if (!modeEl) return;
    modeEl.value = nextMode;
    if (typeof initReportMonthSelector === 'function') initReportMonthSelector();
    if (typeof renderReport === 'function') renderReport();
  };

  window.upgSetReportYear = function (yrStr) {
    const modeEl = document.getElementById('reportMode');
    const monthEl = document.getElementById('reportMonth');
    if (modeEl && modeEl.value !== 'year') {
      modeEl.value = 'year';
      if (typeof initReportMonthSelector === 'function') initReportMonthSelector();
    }
    if (monthEl) {
      const targetVal = `${yrStr}-01`;
      if (!Array.from(monthEl.options).some(o => o.value === targetVal)) {
        const opt = document.createElement('option');
        opt.value = targetVal;
        opt.textContent = `${yrStr} 年`;
        monthEl.appendChild(opt);
      }
      monthEl.value = targetVal;
    }
    if (typeof renderReport === 'function') renderReport();
  };

  window.upgOpenAnnualReviewFromYearly = function () {
    const yrEl = document.getElementById('yearSelect');
    const chosenYr = (yrEl && yrEl.value) ? String(yrEl.value) : String(upgCurYear());
    if (typeof switchAnalysisTab === 'function') switchAnalysisTab('report');
    window.upgSetReportYear(chosenYr);
  };

  function renderAnnualDeepReview(panel, yearStr, range, scope, savedNote) {
    const allYears = Array.from(new Set([
      upgCurYear(), 2023,
      ...(typeof rvYears === 'function' ? rvYears() : [])
    ])).sort((a, b) => b - a).map(String);

    const activeYear = allYears.includes(yearStr) ? yearStr : allYears[0];
    const yearsMap = {};
    for (const y of allYears) {
      yearsMap[y] = upgComputeAnnualYearStats(y, scope);
    }
    const yr = yearsMap[activeYear];
    const fmtShortAmt = v => upgMoney(v, Math.abs(v - Math.round(v)) < 0.001 ? 0 : 2);
    const maxMonthExp = Math.max(1, ...yr.months12.map(m => m.totalExp));
    const scopeName = scope === 'personal' ? '个人账本' : scope === 'business' ? '创业账本' : '全部账本';
    const isScoped = scope !== '';

    const yearPillsHtml = allYears.map(y => {
      const d = yearsMap[y];
      return `<button type="button" class="upg-year-pill-btn ${y === activeYear ? 'is-active' : ''}" onclick="upgSetReportYear('${y}')">${y}年（${escapeHtml(d.coverage.shortBadge)}）</button>`;
    }).join('');

    const incSubHtml = isScoped
      ? '收入未拆个人/创业，仅作全部账本参考'
      : yr.transferInc > 0
        ? `工作与副业/退回 <span class="upg-nowrap">¥${upgMoney(yr.selfEarnedInc)}</span> · 外部转账 <span class="upg-nowrap">¥${upgMoney(yr.transferInc)}</span>`
        : yr.salaryBonusInc > 0
          ? `主业 <span class="upg-nowrap">¥${upgMoney(yr.salaryBonusInc, 0)}</span> · 副业/其他 <span class="upg-nowrap">¥${upgMoney(yr.sideBizInc, 0)}</span>`
          : `${yr.coverage.incRangeLabel}入账`;

    const netLabelStr = isScoped
      ? `${scopeName}净结余`
      : yr.coverage.incomeIncomplete
        ? '已记收支差额'
        : yr.coverage.missingClosedExp.length > 0
          ? '同月份收支结余'
          : '年度净结余';
    const netValueStr = isScoped
      ? '不跨口径'
      : yr.coverage.incomeIncomplete
        ? upgFmtCurrency(yr.recordedNet, 2, true)
        : upgFmtCurrency(yr.matchedNet, 2, true);
    const netSubStr = isScoped
      ? '单看个人或创业时不与总收入相减，切回「全部」可看结余'
      : yr.coverage.incomeIncomplete
        ? `收入仅记 ${yr.coverage.incMonths.length} 个月（${yr.coverage.incRangeLabel}），差额不代表全年真实亏损`
        : yr.coverage.missingClosedExp.length > 0
          ? `同月份(${yr.coverage.expRangeLabel})结余率 ${yr.matchedSavingRate !== null ? yr.matchedSavingRate.toFixed(1) + '%' : '—'} · 全年差额 ${upgFmtCurrency(yr.recordedNet, 2, true)}`
          : `储蓄率 ${yr.matchedSavingRate !== null ? yr.matchedSavingRate.toFixed(1) + '%' : '—'}`;

    const varTarget = upgMonthlyVarTarget(activeYear);
    const yearBudget = upgBudgetForYear(activeYear);
    const yearSplit = upgIsSplitBudget(yearBudget.cats);
    const yearVarBudget = yearBudget.cats.filter(upgIsVarCat).reduce((s, c) => s + (Number(c.yearly) || 0), 0);
    const rigidSubHtml = upgRenderRigidSub(yr.stats, fmtShortAmt);

    const scopeBannerHtml = isScoped
      ? `<div class="upg-scope-notice">🔎 当前仅查看<strong>${scopeName}</strong>：支出与 4 年对比表仅统计${scopeName}记录；因收入未拆分个人/创业，已隐藏净结余，切回「全部」可看完整收支结余。</div>`
      : '';

    panel.innerHTML = `
      ${scopeBannerHtml}
      <div class="upg-review-hero">
        <div class="upg-head">
          <div>
            <div class="upg-title">📊 ${escapeHtml(activeYear)} 年度复盘（${scopeName}）</div>
            <div class="upg-sub">按你记账页的两大板块（刚性固定 vs 日常+弹性）实时汇总，创业支出单独列示</div>
          </div>
          <button type="button" class="btn btn-sm" style="background:#ffffff;color:#4c51bf;font-weight:700;" onclick="upgOpenPromptModal('${escapeHtml(activeYear)}','${activeYear}-01-01','${activeYear}-12-31','${escapeHtml(scope)}')">📋 导出给外部 AI 复盘</button>
        </div>

        <div class="upg-year-pills">${yearPillsHtml}</div>

        <div class="upg-coverage-strip">
          <span class="upg-coverage-pill ${yr.coverage.isWarn ? 'is-warn' : 'is-ok'}">📌 记录范围：${escapeHtml(yr.coverage.text)}</span>
          <span class="upg-coverage-pill">有记账月数：${yr.activeMonths} 个月（月均总支出 ¥${upgMoney(yr.activeMonthlyAvgExp)}）</span>
        </div>

        <div class="upg-review-kpis">
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">${isScoped ? scopeName + '支出' : '年度已记总支出'} (${yr.stats.count}笔)</div>
            <div class="upg-review-kpi-val">¥${upgMoney(yr.stats.totalExp)}</div>
            <div class="upg-review-kpi-sub">有账 ${yr.activeMonths} 月均 ¥${upgMoney(yr.activeMonthlyAvgExp)}/月</div>
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">个人日常 + 弹性（可变）</div>
            <div class="upg-review-kpi-val">¥${upgMoney(yr.stats.controlled)}</div>
            <div class="upg-review-kpi-sub">月均 ¥${upgMoney(yr.activeMonthlyAvgCtrl)}/月（${yearSplit ? `全年预算 ¥${upgMoney(yearVarBudget, 0)}` : `对比 ¥${upgMoney(varTarget, 0)} 目标`}）</div>
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">个人刚性固定（6项）</div>
            <div class="upg-review-kpi-val">¥${upgMoney(yr.stats.personalRigidFixed)}</div>
            ${rigidSubHtml}
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">创业支出 (${yr.stats.bizCount}笔)</div>
            <div class="upg-review-kpi-val">¥${upgMoney(yr.stats.biz)}</div>
            <div class="upg-review-kpi-sub">占${isScoped ? scopeName : '总'}支出 ${yr.stats.totalExp > 0 ? ((yr.stats.biz / yr.stats.totalExp) * 100).toFixed(1) : '0.0'}%</div>
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">${isScoped ? '全部账本参考收入' : '年度总收入'} (${yr.stats.incs.length}笔)</div>
            <div class="upg-review-kpi-val">¥${upgMoney(yr.totalInc)}</div>
            <div class="upg-review-kpi-sub">${incSubHtml}</div>
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">${netLabelStr}</div>
            <div class="upg-review-kpi-val">${netValueStr}</div>
            <div class="upg-review-kpi-sub">${netSubStr}</div>
          </div>
        </div>
      </div>

      <!-- Block 2: 2023–2026 四年横向对比表 -->
      <div class="upg-panel">
        <div class="upg-head">
          <div>
            <div class="upg-title">📅 2023–${upgCurYear()} 年收支对比（点年份可切换详单）</div>
            <div class="upg-sub">如实区分 2023（收入仅 4 个月）和 2025（支出仅 1–10 月，按 10 个月算月均）；${upgCurYear()} 年截至 ${upgLatestActiveMonth().startsWith(String(upgCurYear())) ? Number(upgLatestActiveMonth().slice(5)) + ' 月' : '目前还没有记录'}</div>
          </div>
        </div>
        <div class="rv-table-wrap">
          <table class="upg-track-table upg-m4-card-table upg-annual-table">
            <thead>
              <tr>
                <th>年份与记录范围</th>
                <th class="num">${isScoped ? scopeName + '支出' : '总支出'}（月均）</th>
                <th class="num">日常+弹性（月均）</th>
                <th class="num">刚性固定</th>
                <th class="num">创业支出</th>
                <th class="num">${isScoped ? '已记总收入（参考）' : '已记总收入'}</th>
                <th class="num">${isScoped ? '结余（切回全部看）' : '结余 / 储蓄率'}</th>
              </tr>
            </thead>
            <tbody>
              ${allYears.map(y => {
                const d = yearsMap[y];
                const netCell = isScoped
                  ? `<span style="color:#718096;">不跨口径</span><div class="upg-row-sub">切回「全部」查看</div>`
                  : d.coverage.incomeIncomplete
                    ? `<span style="color:#c05621;">${upgFmtCurrency(d.recordedNet, 2, true)}</span><div class="upg-row-sub">收入仅${d.coverage.incMonths.length}个月 · 不算亏损率</div>`
                    : d.coverage.missingClosedExp.length > 0
                      ? `<strong style="color:#0f6e56;">${upgFmtCurrency(d.matchedNet, 2, true)}</strong> (${d.matchedSavingRate !== null ? d.matchedSavingRate.toFixed(1) + '%' : '—'})<div class="upg-row-sub">同月份1–10月 · 全年差额 ${upgFmtCurrency(d.recordedNet, 2, true)}</div>`
                      : `<strong style="color:${d.matchedNet >= 0 ? '#0f6e56' : '#c53030'};">${upgFmtCurrency(d.matchedNet, 2, true)}</strong>${d.matchedSavingRate !== null ? ` (${d.matchedSavingRate.toFixed(1)}%)` : ''}`;
                const incSub = d.transferInc > 0
                  ? `工作副业 ¥${upgMoney(d.selfEarnedInc, 0)} · 转账 ¥${upgMoney(d.transferInc, 0)}`
                  : `${d.stats.incs.length}笔 (${d.coverage.incRangeLabel})`;
                return `
                  <tr class="${y === activeYear ? 'is-active-year' : ''}">
                    <td data-label="年份与范围" data-full="1">
                      <button type="button" class="upg-annual-row-btn" onclick="upgSetReportYear('${y}')">${y} 年 ${y === activeYear ? '✓ 当前' : '→'}</button>
                      <div class="upg-row-sub">${escapeHtml(d.coverage.shortBadge)}</div>
                    </td>
                    <td data-label="总支出" class="num"><strong>¥${upgMoney(d.stats.totalExp)}</strong><div class="upg-row-sub">${d.stats.count}笔 · ÷${d.activeMonths} = ¥${upgMoney(d.activeMonthlyAvgExp, 0)}/月</div></td>
                    <td data-label="日常+弹性" class="num"><strong>¥${upgMoney(d.stats.controlled)}</strong><div class="upg-row-sub">月均 ¥${upgMoney(d.activeMonthlyAvgCtrl, 0)}</div></td>
                    <td data-label="刚性固定" class="num">¥${upgMoney(d.stats.personalRigidFixed)}<div class="upg-row-sub">房租/水电/社保/保费</div></td>
                    <td data-label="创业支出" class="num">¥${upgMoney(d.stats.biz)}<div class="upg-row-sub">${d.stats.bizCount}笔</div></td>
                    <td data-label="已记收入" class="num"><strong>¥${upgMoney(d.totalInc)}</strong><div class="upg-row-sub">${incSub}</div></td>
                    <td data-label="结余" class="num">${netCell}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Block 3: 12个月走势 & Top类目/习惯 -->
      <div class="upg-grid-2">
        <div class="upg-review-section">
          <h4>📈 ${escapeHtml(activeYear)} 年 12 个月支出变化（缺失月标「未记录」）</h4>
          <div class="upg-sub" style="margin-bottom:6px;">绿柱：${yearSplit ? '每月都花的项目' : '日常+弹性'} ≤¥${upgMoney(varTarget, 0)} · 紫柱：日常+弹性 · 浅蓝顶层：刚性固定（房租/水电通信/社保/保险/车贷）</div>
          <div class="upg-year-months-grid">
            ${yr.months12.map(m => {
              if (m.isMissingClosed || (!m.hasExp && !m.isFuture && activeYear === '2025')) {
                return `
                  <div class="upg-ym-col is-missing" title="${m.ym}: 未记录支出">
                    <div class="upg-ym-track" style="justify-content:center;align-items:center;"><span style="font-size:12px;color:#718096;">缺</span></div>
                    <div class="upg-ym-lbl">${escapeHtml(m.label)}</div>
                    <div class="upg-ym-amt" style="color:#718096;">未记录</div>
                  </div>`;
              }
              if (!m.hasExp) {
                return `
                  <div class="upg-ym-col is-missing" title="${m.ym}: 暂无支出">
                    <div class="upg-ym-track" style="justify-content:center;align-items:center;"><span style="font-size:12px;color:#a0aec0;">—</span></div>
                    <div class="upg-ym-lbl">${escapeHtml(m.label)}</div>
                    <div class="upg-ym-amt" style="color:#718096;">${m.isFuture ? '未开始' : '暂未记'}</div>
                  </div>`;
              }
              const totH = Math.max(8, Math.round((m.totalExp / maxMonthExp) * 100));
              const rigidH = m.totalExp > 0 ? Math.round((m.rigid / m.totalExp) * totH) : 0;
              const ctrlH = Math.max(4, totH - rigidH);
              const pass = (yearSplit ? upgVarCompare(m.ym).counted : m.controlled) <= varTarget;
              return `
                <div class="upg-ym-col" title="${m.ym}: 总支出 ¥${upgMoney(m.totalExp)}（日常+弹性 ¥${upgMoney(m.controlled)}，刚性 ¥${upgMoney(m.rigid)}）">
                  <div class="upg-ym-track">
                    ${rigidH > 0 ? `<div class="upg-ym-bar-rigid" style="height:${rigidH}%"></div>` : ''}
                    <div class="upg-ym-bar-ctrl ${pass ? 'is-pass' : ''}" style="height:${ctrlH}%"></div>
                  </div>
                  <div class="upg-ym-lbl">${escapeHtml(m.label)}</div>
                  <div class="upg-ym-amt">¥${m.totalExp >= 10000 ? (m.totalExp / 10000).toFixed(1) + '万' : upgMoney(m.totalExp, 0)}</div>
                </div>`;
            }).join('')}
          </div>
        </div>

        <div class="upg-review-section">
          <h4>🏷️ ${escapeHtml(activeYear)} 年花得最多的 8 个类目与日常习惯</h4>
          <div class="rv-table-wrap">
            <table class="upg-track-table" style="margin-top:4px;">
              <thead><tr><th>类目</th><th class="num">全年合计</th><th class="num">占比 / 最高月份</th></tr></thead>
              <tbody>
                ${yr.topCategories.length ? yr.topCategories.map(c => `
                  <tr>
                    <td><strong>${escapeHtml(c.name)}</strong> <span class="upg-row-sub">(${c.count}笔)</span></td>
                    <td class="num"><strong>¥${upgMoney(c.ytd)}</strong></td>
                    <td class="num">${c.pct.toFixed(1)}%${c.peakMonth ? ` · ${c.peakMonth.slice(5)}月(${c.peakPct.toFixed(0)}%)` : ''}</td>
                  </tr>`).join('') : '<tr><td colspan="3" style="text-align:center;color:#718096;">暂无记录</td></tr>'}
              </tbody>
            </table>
          </div>
          <div style="margin-top:10px; display:flex; flex-wrap:wrap; gap:6px;">
            <span class="upg-tag upg-tag-purple">☕ 咖啡 ${yr.stats.habits.coffee.count}笔 ¥${upgMoney(yr.stats.habits.coffee.amount, 0)}</span>
            <span class="upg-tag upg-tag-purple">🍜 外食 ${yr.stats.habits.dining.count}笔 ¥${upgMoney(yr.stats.habits.dining.amount, 0)}</span>
            <span class="upg-tag upg-tag-purple">🚕 打车 ${yr.stats.habits.taxi.count}笔 ¥${upgMoney(yr.stats.habits.taxi.amount, 0)}</span>
            <span class="upg-tag upg-tag-orange">🎁 人情 ${yr.stats.habits.gifts.count}笔 ¥${upgMoney(yr.stats.habits.gifts.amount, 0)}</span>
            <span class="upg-tag upg-tag-blue">👗 服装 ${yr.clothSummary.count}笔 ¥${upgMoney(yr.clothSummary.amount, 0)}</span>
            <span class="upg-tag upg-tag-blue">✈️ 旅行 ${yr.travelSummary.count}笔 ¥${upgMoney(yr.travelSummary.amount, 0)}</span>
          </div>
        </div>
      </div>

      ${renderNotesAndPromptCard(activeYear, `${activeYear}-01-01`, `${activeYear}-12-31`, scope, savedNote)}
    `;
  }

  function renderDeepReviewPanel() {
    const page = document.getElementById('page-report');
    const reportContent = document.getElementById('reportContent');
    if (!page || !reportContent || typeof expenses === 'undefined') return;

    // 1. 保留月初空月快捷跳转条 & 渲染快捷复盘周期胶囊
    document.getElementById('upgReportJump')?.remove();
    const mode = document.getElementById('reportMode')?.value || 'month';
    const scope = document.getElementById('reportScope')?.value || '';
    const sel = document.getElementById('reportMonth');
    const selVal = sel?.value || localDateString().slice(0, 7);

    const ctrl = page.querySelector('.report-controls');
    if (ctrl) {
      let modeBar = document.getElementById('upgReportModePills');
      if (!modeBar) {
        modeBar = document.createElement('div');
        modeBar.id = 'upgReportModePills';
        modeBar.className = 'upg-mode-pills';
        ctrl.insertAdjacentElement('afterend', modeBar);
      }
      modeBar.innerHTML = `
        <button type="button" class="upg-m4-filter-btn ${mode === 'month' ? 'is-active' : ''}" onclick="upgSetReportMode('month')">📋 月度复盘</button>
        <button type="button" class="upg-m4-filter-btn ${mode === 'quarter' ? 'is-active' : ''}" onclick="upgSetReportMode('quarter')">📆 季度复盘</button>
        <button type="button" class="upg-m4-filter-btn ${mode === 'year' ? 'is-active' : ''}" onclick="upgSetReportMode('year')">📊 年度复盘 (2023–${upgCurYear()})</button>
      `;
    }

    if (mode === 'month' && sel) {
      const hasRecs = expenses.some(e => e.date && e.date.startsWith(selVal));
      if (!hasRecs) {
        const latest = upgLatestActiveMonth();
        if (latest && latest !== selVal) {
          const bar = document.createElement('div');
          bar.id = 'upgReportJump';
          bar.style.cssText = 'margin:8px 0 12px; padding:10px 14px; background:#f3f4ff; border:1px solid #d6dcff; border-radius:10px; display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:14px; color:#4c51bf; flex-wrap:wrap;';
          bar.innerHTML = `<span>💡 ${escapeHtml(selVal.replace('-', '年'))}月暂未录入账单，是否直接查看最近完整月份？</span>
            <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('reportMonth').value='${latest}'; renderReport();">查看 ${escapeHtml(latest.replace('-', '年'))}月复盘 →</button>`;
          const anchorEl = document.getElementById('upgReportModePills') || ctrl;
          if (anchorEl) anchorEl.insertAdjacentElement('afterend', bar);
        }
      }
    }

    // 2. 挂载在 #reportContent 之前（保持 #reportContent 之后兄弟位留给 M4-1 #upgSubscriptionRadar）
    let panel = document.getElementById('upgDeepReviewPanel');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'upgDeepReviewPanel';
      reportContent.insertAdjacentElement('beforebegin', panel);
    }

    // 折叠原生 #reportContent 里的重复/次要区块并保留 #reportContent 与相邻 #upgSubscriptionRadar 兄弟结构（不改动 review.js，保证 54/54 回归零风险）
    const nativeSections = reportContent.querySelectorAll('.rv-section');
    nativeSections.forEach(sec => {
      if (sec.querySelector('h3')?.textContent?.trim() === '本期复盘') {
        sec.style.display = 'none';
      }
    });
    if (reportContent.children.length > 0 && !reportContent.querySelector('#upgNativeReportDetails')) {
      const details = document.createElement('details');
      details.id = 'upgNativeReportDetails';
      details.className = 'upg-native-details';
      const summary = document.createElement('summary');
      summary.textContent = '📋 展开原账类目明细、大额 Top 5 与账本核对状态';
      details.appendChild(summary);
      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'upg-native-report-body';
      while (reportContent.firstChild) {
        bodyWrap.appendChild(reportContent.firstChild);
      }
      details.appendChild(bodyWrap);
      reportContent.appendChild(details);
    }

    const range = typeof rvReportRange === 'function' ? rvReportRange() : { start: `${selVal}-01`, end: `${selVal}-31`, mode };
    const stats = upgComputePeriodStats(range.start, range.end, scope);
    const notesMap = upgGetNotesMap();
    const periodKey = mode === 'month' ? selVal : mode === 'quarter' ? `${selVal.slice(0, 4)}-Q${Math.ceil(Number(selVal.slice(5, 7)) / 3)}` : selVal.slice(0, 4);
    const savedNote = notesMap[periodKey] || '';

    const liq = upgGetLiquidStats();
    const cashNow = upgCashNow(liq.total);
    const liquidMmf = cashNow.now; // 登记余额减去之后记的账，和首页、现金流同一口径
    const nextRent = upgInferNextRent();
    const nextRentAmt = nextRent.hasRent ? nextRent.amount : 0;
    const afterRentBuffer = Math.round((liquidMmf - nextRentAmt) * 100) / 100;

    const varTarget = upgMonthlyVarTarget(selVal.slice(0, 4));
    const varCmp = mode === 'month' ? upgVarCompare(selVal) : null;
    const ctrlAmt = varCmp && varCmp.split ? varCmp.counted : stats.controlled;
    const ctrlName = varCmp && varCmp.split ? '每月都花的日常+弹性' : '个人日常+弹性';
    const fmtShortAmt = v => upgMoney(v, Math.abs(v - Math.round(v)) < 0.001 ? 0 : 2);
    const upgNormalizeReviewItem = item => {
      if (item && typeof item === 'object') {
        return {
          title: String(item.title || '').trim(),
          metric: String(item.metric || '').trim(),
          badge: String(item.badge || '').trim(),
          isNeutral: !!item.isNeutral,
          summary: String(item.summary || '').trim(),
          detail: String(item.detail || '').trim()
        };
      }
      const raw = String(item || '').trim();
      if (!raw) return { title: '', metric: '', badge: '', isNeutral: false, summary: '', detail: '' };
      let title = '';
      let rest = raw;
      const colonIdx = raw.search(/[：:]/);
      if (colonIdx > 0 && colonIdx <= 24) {
        title = raw.slice(0, colonIdx).trim();
        rest = raw.slice(colonIdx + 1).trim();
      }
      const amtMatch = rest.match(/([+−-]?¥[\d,]+(?:\.\d+)?)/);
      const metric = amtMatch ? amtMatch[1] : '';
      let summary = rest;
      let detail = '';
      const semiIdx = rest.indexOf('；');
      if (semiIdx > 0 && semiIdx < rest.length - 1) {
        summary = rest.slice(0, semiIdx).trim();
        detail = rest.slice(semiIdx + 1).trim();
      }
      if (!title) {
        const commaIdx = summary.search(/[，；。]/);
        if (commaIdx > 0 && commaIdx <= 32) {
          title = summary.slice(0, commaIdx).trim();
          const tail = summary.slice(commaIdx + 1).trim();
          summary = tail || '';
        } else {
          title = summary;
          summary = '';
        }
      }
      return { title, metric, badge: '', isNeutral: false, summary, detail };
    };
    const upgSplitMetricDisplay = (metricStr, badgeStr) => {
      let metric = String(metricStr || '').trim();
      let pill = String(badgeStr || '').trim();
      if (!pill && metric) {
        const trailMatch = metric.match(/^(.+?)\s*[（(]([^）)]+)[）)]$/);
        if (trailMatch) {
          metric = trailMatch[1].trim();
          pill = trailMatch[2].trim();
        } else {
          const leadMatch = metric.match(/^([\u4e00-\u9fa5A-Za-z0-9+/·-]{2,8})\s+([+−-]?¥[\d,.]+.*)$/);
          if (leadMatch && !/赠礼|SPA/.test(leadMatch[1])) {
            pill = leadMatch[1].trim();
            metric = leadMatch[2].trim();
          }
        }
      }
      return { metric, pill };
    };
    const upgRenderStructuredCards = (items, kind = 'highlight') => {
      const baseCls = kind === 'bleed' ? 'upg-bleed-list' : 'upg-highlight-list';
      const layoutCls = items.length === 1 ? ' is-single' : items.length === 3 ? ' is-three' : '';
      return `<div class="${baseCls}${layoutCls}">${items.map(raw => {
        const it = upgNormalizeReviewItem(raw);
        const cardCls = it.isNeutral
          ? 'upg-highlight-card is-info'
          : (kind === 'bleed' ? 'upg-highlight-card is-bleed' : 'upg-highlight-card');
        const disp = upgSplitMetricDisplay(it.metric, it.badge);
        const pillHtml = disp.pill ? `<span class="upg-insight-pill">${escapeHtml(disp.pill)}</span>` : '';
        const metricHtml = disp.metric ? `<div class="upg-highlight-metric">${escapeHtml(disp.metric)}</div>` : '';
        const detailHtml = it.detail
          ? `<details class="upg-insight-more"><summary>查看明细</summary><div class="upg-highlight-detail">${escapeHtml(it.detail)}</div></details>`
          : '';
        return `
          <div class="${cardCls}">
            <div class="upg-highlight-head">
              <div class="upg-highlight-title-wrap">
                <span class="upg-insight-dot" aria-hidden="true"></span>
                <div class="upg-highlight-title">${escapeHtml(it.title)}</div>
              </div>
              ${pillHtml}
            </div>
            ${metricHtml}
            ${it.summary ? `<div class="upg-highlight-summary">${escapeHtml(it.summary)}</div>` : ''}
            ${detailHtml}
          </div>
        `;
      }).join('')}</div>`;
    };

    // 年度复盘完整视图（2023–2026）
    if (mode === 'year') {
      renderAnnualDeepReview(panel, selVal.slice(0, 4), range, scope, savedNote);
      return;
    }

    // 季度模式视图
    if (mode === 'quarter') {
      const periodLabel = `${selVal.slice(0, 4)} 年第 ${Math.ceil(Number(selVal.slice(5, 7)) / 3)} 季度`;
      const prevYearText = (() => {
        const py = String(Number(selVal.slice(0, 4)) - 1);
        const pExps = expenses.filter(e => e.date && e.date.startsWith(py) && (!scope || upgScope(e) === scope));
        return pExps.length ? `去年同年度已记录 ${pExps.length} 笔 ¥${upgMoney(upgSumExpensesCents(pExps) / 100)}（部分月份未核对或缺失）` : `去年同期 (${py})：没有记录（不做同比）`;
      })();
      panel.innerHTML = `
        <div class="upg-review-hero">
          <div class="upg-head">
            <div>
              <div class="upg-title">📊 ${escapeHtml(periodLabel)} 汇总（${scope === 'personal' ? '个人账本' : scope === 'business' ? '创业账本' : '全部账本'}）</div>
              <div class="upg-sub">${escapeHtml(range.start)} ~ ${escapeHtml(range.end)} · 按你的记账两大板块（刚性固定 vs 日常+弹性）汇总</div>
            </div>
            <button type="button" class="btn btn-sm" style="background:#ffffff;color:#4c51bf;font-weight:700;" onclick="upgOpenPromptModal('${escapeHtml(periodKey)}','${escapeHtml(range.start)}','${escapeHtml(range.end)}','${escapeHtml(scope)}')">📋 导出给外部 AI 复盘</button>
          </div>
          <div class="upg-review-kpis">
            <div class="upg-review-kpi"><div class="upg-review-kpi-label">期间总支出 (${stats.count}笔)</div><div class="upg-review-kpi-val">¥${upgMoney(stats.totalExp)}</div></div>
            <div class="upg-review-kpi"><div class="upg-review-kpi-label">个人日常 + 弹性（可变）</div><div class="upg-review-kpi-val">¥${upgMoney(stats.controlled)}</div></div>
            <div class="upg-review-kpi">
              <div class="upg-review-kpi-label">个人刚性固定（6项）</div>
              <div class="upg-review-kpi-val">¥${upgMoney(stats.personalRigidFixed)}</div>
              ${upgRenderRigidSub(stats, fmtShortAmt)}
            </div>
            <div class="upg-review-kpi">
              <div class="upg-review-kpi-label">创业支出 (${stats.bizCount}笔)</div>
              <div class="upg-review-kpi-val">¥${upgMoney(stats.biz)}</div>
              <div class="upg-review-kpi-sub">单独列示${stats.totalExp > 0 ? ` · 占总支出 ${((stats.biz / stats.totalExp) * 100).toFixed(1)}%` : ''}</div>
            </div>
            <div class="upg-review-kpi"><div class="upg-review-kpi-label">期间总收入 (${stats.incs.length}笔)</div><div class="upg-review-kpi-val">¥${upgMoney(stats.totalInc)}</div></div>
            <div class="upg-review-kpi"><div class="upg-review-kpi-label">期间净结余</div><div class="upg-review-kpi-val">${upgFmtCurrency(stats.netCashflow, 2, true)}</div></div>
          </div>
          <div class="upg-yoy-guard">🛡️ ${escapeHtml(prevYearText)}</div>
        </div>
        ${renderNotesAndPromptCard(periodKey, range.start, range.end, scope, savedNote)}
      `;
      return;
    }

    // 单口径筛选视图（mode === 'month' && scope !== ''）
    if (scope !== '') {
      const yoy = upgYoYCheck(selVal, scope);
      const scopeName = scope === 'personal' ? '个人账本' : '创业账本';
      panel.innerHTML = `
        <div class="upg-scope-notice">
          🔎 当前仅查看<strong>${scopeName}</strong>，已收起全账本月度点评。切回「全部」可查看完整月度复盘。
        </div>
        <div class="upg-review-hero">
          <div class="upg-head">
            <div>
              <div class="upg-title">📌 ${escapeHtml(selVal)} · ${scopeName}明细汇总</div>
              <div class="upg-sub">共 ${stats.count} 笔支出</div>
            </div>
            <button type="button" class="btn btn-sm" style="background:#ffffff;color:#4c51bf;font-weight:700;" onclick="upgOpenPromptModal('${escapeHtml(selVal)}','${escapeHtml(range.start)}','${escapeHtml(range.end)}','${escapeHtml(scope)}')">📋 导出给外部 AI 复盘</button>
          </div>
          <div class="upg-review-kpis">
            <div class="upg-review-kpi"><div class="upg-review-kpi-label">${scopeName}支出</div><div class="upg-review-kpi-val">¥${upgMoney(stats.totalExp)}</div></div>
            <div class="upg-review-kpi"><div class="upg-review-kpi-label">${scope === 'personal' ? '日常 + 弹性（可变）' : '创业支出笔数'}</div><div class="upg-review-kpi-val">${scope === 'personal' ? '¥' + upgMoney(stats.controlled) : stats.count + ' 笔'}</div></div>
            <div class="upg-review-kpi"><div class="upg-review-kpi-label">${scope === 'personal' ? '个人刚性固定' : '最大单笔'}</div><div class="upg-review-kpi-val">${scope === 'personal' ? '¥' + upgMoney(stats.personalRigidFixed) : (stats.top8[0] ? '¥' + upgMoney(stats.top8[0].amount) : '¥0.00')}</div></div>
          </div>
          <div class="upg-yoy-guard">🛡️ ${escapeHtml(yoy.text)}</div>
        </div>
        ${scope === 'personal' ? renderMicroHabitsSection(stats, selVal) : ''}
        ${renderNotesAndPromptCard(selVal, range.start, range.end, scope, savedNote)}
      `;
      return;
    }

    // 全口径月度视图（mode === 'month' && scope === ''）—— 100% 由已登录真实账本动态计算
    const diningRef = upgDiningMonthlyRef(selVal.slice(0, 4));
    const yrBench = upgComputeYearHabitBenchmarks(selVal.slice(0, 4));
    const yoy = upgYoYCheck(selVal, '');
    const smartActions = upgBuildSmartActions(stats, afterRentBuffer, yrBench);
    const monthLabel = `${selVal.replace('-', '年')}月`;
    const headline = stats.count === 0
      ? `${monthLabel}暂时还没有记账，开始记账后这里会自动汇总`
      : (ctrlAmt <= varTarget && stats.netCashflow > 0
        ? `${monthLabel}开销控制得很稳，日常+弹性在目标内，本月整体净结余为正`
        : `${monthLabel}汇总：${ctrlName} ¥${upgMoney(ctrlAmt)}（${ctrlAmt <= varTarget ? `在 ¥${upgMoney(varTarget, 0)} 目标以内` : `超出 ¥${upgMoney(varTarget, 0)} 目标 ¥${upgMoney(ctrlAmt - varTarget)}`}）`);

    const highlightsList = [];
    const bleedsList = [];
    const socEst = upgInferSocialMonthly();
    const primaryInvest = upgPrimaryInvestAsset();

    if (stats.count === 0) {
      highlightsList.push({
        title: '流动资金充足',
        badge: liq.hasMmf ? `含${liq.mmfName}` : '现金充足',
        metric: `¥${upgMoney(liquidMmf)}`,
        summary: nextRentAmt > 0
          ? `付完下期房租 ¥${upgMoney(nextRentAmt, 0)} 后还剩 ¥${upgMoney(afterRentBuffer)}，足够日常应急。`
          : `当前流动资金 ¥${upgMoney(liquidMmf)}，日常应急现金充足。`,
        detail: liq.hasMmf ? `活期账户 ¥${upgMoney(liq.bank)} + ${liq.mmfName} ¥${upgMoney(liq.mmf)}，合计 ¥${upgMoney(liquidMmf)}。` : ''
      });
      highlightsList.push({
        title: '本月还没产生大额开销',
        badge: '状态不错',
        metric: '¥0.00',
        summary: '本月暂未记入新开销，有空顺手检查一下不常用的自动续费。'
      });
      if (nextRentAmt > 0 && afterRentBuffer < 30000) {
        bleedsList.push({
          title: '留意即将到期的固定房租',
          badge: '待付固定',
          metric: `¥${upgMoney(nextRentAmt, 0)}`,
          isNeutral: true,
          summary: `付完 ${nextRent.date.slice(5)} 房租 ¥${upgMoney(nextRentAmt, 0)} 后备用金剩 ¥${upgMoney(afterRentBuffer)}（低于 3 万），记得多留活期。`
        });
      } else if (nextRentAmt > 0 || socEst > 0) {
        const fixedSoon = nextRentAmt + socEst;
        bleedsList.push({
          title: '提前看一眼本月固定开销',
          badge: '待付固定',
          metric: `约 ¥${upgMoney(fixedSoon, 0)}`,
          isNeutral: true,
          summary: `扣掉待付房租与社保约 ¥${upgMoney(fixedSoon, 0)} 后，手里还有约 ¥${upgMoney(Math.max(0, liquidMmf - fixedSoon))} 备用金。`
        });
      }
      bleedsList.push({
        title: '顺手查一下自动续费',
        badge: '日常提醒',
        metric: '待核对',
        isNeutral: true,
        summary: '记得看看云盘、视频和工具会员有没有关掉不常用的自动续费，避免白扣月费。'
      });
    } else {
      // 亮点 1：日常+弹性达标或正结余
      if (ctrlAmt <= varTarget) {
        const savedAmt = varTarget - ctrlAmt;
        const incParts = stats.incs.slice(0, 3).map(i => `${i.date.slice(5)} ${i.item || i.type || '收入'} ¥${upgMoney(i.amount)}`).join('、');
        highlightsList.push({
          title: '日常+弹性支出达标',
          badge: stats.netCashflow > 0 ? '本月净结余' : '在预算内',
          metric: stats.netCashflow > 0 ? upgFmtCurrency(stats.netCashflow, 2, true) : `¥${upgMoney(ctrlAmt)}`,
          summary: `${varCmp && varCmp.split ? '每月都花的项目' : ''}实花 ¥${upgMoney(ctrlAmt)}，比 ¥${upgMoney(varTarget, 0)} 目标省 ¥${upgMoney(savedAmt)}${stats.totalInc > 0 ? `；本月进账 ¥${upgMoney(stats.totalInc, 0)}` : ''}。`,
          detail: `个人日常+弹性 ¥${upgMoney(stats.controlled)}，个人刚性固定 ¥${upgMoney(stats.personalRigidFixed)}，创业支出 ¥${upgMoney(stats.biz)}${incParts ? `；收入明细：${incParts}` : ''}。`
        });
      } else if (stats.totalInc > 0 && stats.netCashflow > 0) {
        highlightsList.push({
          title: '本月收入覆盖支出，净结余为正',
          badge: '本月净结余',
          metric: upgFmtCurrency(stats.netCashflow, 2, true),
          summary: `本月进账 ¥${upgMoney(stats.totalInc)}，扣掉全部支出 ¥${upgMoney(stats.totalExp)} 后仍有结余。`,
          detail: stats.incs.slice(0, 4).map(i => `${i.date.slice(5)} ${i.item || i.type || '收入'} ¥${upgMoney(i.amount)}`).join('、')
        });
      }

      // 亮点 2：人情礼物 & 健身 SPA 克制
      const spaSum = Math.round(upgSumExpensesCents(stats.spaRows)) / 100;
      const healthRowsMonth = stats.exps.filter(e => upgScope(e) === 'personal' && Number(e.categoryId) === 11);
      if (stats.habits.gifts.amount <= 200 && stats.spaRows.length === 0) {
        const peakGift = yrBench.gifts.peak;
        const giftCompare = peakGift && peakGift.ym !== selVal && peakGift.amount > stats.habits.gifts.amount * 3
          ? `（远低于 ${Number(peakGift.ym.slice(5))} 月 ¥${upgMoney(peakGift.amount, 0)}）`
          : '';
        highlightsList.push({
          title: '人情和美容健身花得很少',
          badge: '大额享乐归零',
          metric: `赠礼 ¥${fmtShortAmt(stats.habits.gifts.amount)} · SPA ¥0`,
          summary: `人情礼物仅花 ¥${fmtShortAmt(stats.habits.gifts.amount)}${giftCompare}，本月没办健身卡也没做 SPA。`,
          detail: healthRowsMonth.length
            ? `身体健康类合计 ¥${upgMoney(upgSumExpensesCents(healthRowsMonth) / 100)}：${healthRowsMonth.slice(0, 4).map(e => `${e.item} ¥${upgMoney(e.amount)}`).join('、')}。`
            : '本月身体健康类无新增办卡或高价护理记录。'
        });
      } else if (stats.habits.dining.amount <= diningRef && stats.habits.dining.count > 0) {
        highlightsList.push({
          title: '外食和外卖控制得不错',
          badge: `共 ${stats.habits.dining.count} 笔`,
          metric: `¥${upgMoney(stats.habits.dining.amount)}`,
          summary: `外食控制在 ¥${upgMoney(diningRef, 0)} 月均预算以内，多在家吃省下不少钱。`
        });
      }

      // 亮点 3：打车克制 + 生活费平稳
      const livingRows = stats.exps.filter(e => upgScope(e) === 'personal' && Number(e.categoryId) === 6);
      const livingAmt = Math.round(upgSumExpensesCents(livingRows)) / 100;
      const peakTaxi = yrBench.taxi.peak;
      if (stats.habits.taxi.amount <= Math.max(yrBench.taxi.avgAmt, 200)) {
        const taxiCmp = peakTaxi && peakTaxi.ym !== selVal && peakTaxi.amount > stats.habits.taxi.amount * 1.5
          ? `较 ${Number(peakTaxi.ym.slice(5))} 月（${peakTaxi.count} 笔 ¥${upgMoney(peakTaxi.amount, 0)}）少了很多，`
          : '';
        const topLiving = livingRows.slice().sort((a, b) => Number(b.amount) - Number(a.amount)).slice(0, 2).map(e => `${e.item} ¥${upgMoney(e.amount)}`).join('、');
        highlightsList.push({
          title: '打车变少，日常节奏很稳',
          badge: `打车 ${stats.habits.taxi.count} 笔`,
          metric: `¥${upgMoney(stats.habits.taxi.amount)}`,
          summary: `打车${taxiCmp}买菜日用 ¥${upgMoney(livingAmt, 0)}，创业支出 ¥${upgMoney(stats.biz)}。`,
          detail: `生活费共 ${livingRows.length} 笔 ¥${upgMoney(livingAmt)}${topLiving ? `（大笔如 ${topLiving}）` : ''}；创业支出 ${stats.bizCount} 笔 ¥${upgMoney(stats.biz)}。`
        });
      }

      // 亮点 4：应急备用金充足
      if (liquidMmf > 0 && afterRentBuffer >= 30000 && highlightsList.length < 4) {
        highlightsList.push({
          title: '应急备用金已经留够',
          badge: nextRentAmt > 0 ? '付房租后余' : '流动资金',
          metric: `¥${upgMoney(afterRentBuffer)}`,
          summary: nextRentAmt > 0
            ? `流动资金合计 ¥${upgMoney(liquidMmf)}，付完下期房租 ¥${upgMoney(nextRentAmt, 0)} 后仍有充足备用。`
            : `当前流动资金合计 ¥${upgMoney(liquidMmf)}，日常应急现金充足。`,
          detail: `活期 ¥${upgMoney(liq.bank)}${liq.hasMmf ? ` + ${liq.mmfName} ¥${upgMoney(liq.mmf)}` : ''}${primaryInvest ? `；${primaryInvest.name} 市值 ¥${upgMoney(primaryInvest.value)}` : ''}。`
        });
      }

      if (!highlightsList.length) {
        highlightsList.push({
          title: `本月已完整记录 ${stats.count} 笔支出`,
          badge: '最大单笔',
          metric: `¥${upgMoney(stats.top8[0]?.amount || 0)}`,
          summary: `花得最多的一笔是「${stats.top8[0]?.item || '—'}」，账目清晰方便下月调整。`,
          detail: stats.top8.slice(0, 4).map(e => `${e.date.slice(5)} ${e.item} ¥${upgMoney(e.amount)}`).join('、')
        });
      }

      // 注意项 1：超出日常+弹性月度目标
      if (ctrlAmt > varTarget) {
        const topVar = stats.exps
          .filter(e => upgScope(e) === 'personal' && ![1, 2, 4, 5, 23, 24].includes(Number(e.categoryId)))
          .sort((a, b) => Number(b.amount) - Number(a.amount))
          .slice(0, 4);
        bleedsList.push({
          title: '日常+弹性超出月度目标',
          badge: `超 ¥${upgMoney(ctrlAmt - varTarget, 0)}`,
          metric: `¥${upgMoney(ctrlAmt)}`,
          summary: `高于当前 ¥${upgMoney(varTarget, 0)} 目标，看看大额弹性项里哪些可以收一收。`,
          detail: topVar.length ? `最大几笔：${topVar.map(e => `${e.date.slice(5)} ${e.item} ¥${upgMoney(e.amount)}`).join('、')}。` : ''
        });
      }

      // 注意项 2：自动续费 / 滞纳项
      if (stats.leakRows.length > 0) {
        const leakSum = Math.round(upgSumExpensesCents(stats.leakRows)) / 100;
        bleedsList.push({
          title: '自动扣费或滞纳项要顺手查一下',
          badge: `待核对 ${stats.leakRows.length} 笔`,
          metric: `¥${upgMoney(leakSum)}`,
          summary: `本月检测到 ${stats.leakRows.length} 笔疑似自动续费或滞纳扣款，抽空核对清理一下。`,
          detail: stats.leakRows.map(x => `${x.date.slice(5)} ${x.item} ¥${upgMoney(x.amount)}`).join('、') + '。'
        });
      }

      // 注意项 3：外食和外卖高于当年月均预算
      if (stats.habits.dining.amount > diningRef) {
        const diningDiff = stats.habits.dining.amount - diningRef;
        const diningTop = stats.exps
          .filter(e => upgScope(e) === 'personal' && Number(e.categoryId) === 9)
          .sort((a, b) => Number(b.amount) - Number(a.amount))
          .slice(0, 3);
        bleedsList.push({
          title: '外食和外卖还是稍微偏高',
          badge: `共 ${stats.habits.dining.count} 笔`,
          metric: `¥${upgMoney(stats.habits.dining.amount)}`,
          summary: `比今年月均预算 ¥${upgMoney(diningRef, 0)} 高出 ¥${upgMoney(diningDiff)}，下个月可以多在家做饭。`,
          detail: `含咖啡奶茶 ${stats.habits.coffee.count} 笔 ¥${upgMoney(stats.habits.coffee.amount)}${diningTop.length ? `；大额如 ${diningTop.map(e => `${e.item} ¥${upgMoney(e.amount)}`).join('、')}` : ''}。`
        });
      }

      // 注意项 4：大额礼物或健身/SPA 集中支出
      if (stats.habits.gifts.amount > 1000 && bleedsList.length < 4) {
        bleedsList.push({
          title: '本月人情礼物花得偏高',
          badge: `共 ${stats.habits.gifts.count} 笔`,
          metric: `¥${upgMoney(stats.habits.gifts.amount)}`,
          summary: stats.habits.gifts.maxSingle
            ? `单笔最大「${stats.habits.gifts.maxSingle.item}」¥${upgMoney(stats.habits.gifts.maxSingle.amount)}，后续尽量控制单笔上限。`
            : '本月送礼开销偏多，下个月可以适当控制额度。'
        });
      } else if (spaSum > 800 && bleedsList.length < 4) {
        bleedsList.push({
          title: '健身与护理办卡支出偏多',
          badge: `共 ${stats.spaRows.length} 笔`,
          metric: `¥${upgMoney(spaSum)}`,
          summary: '先把已办的卡和课程用完，用完前尽量不叠加新办卡。',
          detail: stats.spaRows.slice(0, 4).map(e => `${e.date.slice(5)} ${e.item} ¥${upgMoney(e.amount)}`).join('、') + '。'
        });
      }

      if (liquidMmf > 0 && afterRentBuffer < 30000 && bleedsList.length < 4) {
        bleedsList.push({
          title: '备用金偏紧（低于 3 万）',
          badge: '付房租后余',
          metric: `¥${upgMoney(afterRentBuffer)}`,
          summary: '扣掉下期房租后手头现金不到 3 万，先少买大件，免得临时要动基金。'
        });
      }
    }

    const safeBleedsList = bleedsList.length ? bleedsList : [{ title: '本月整体比较稳，没有明显超支项', badge: '状态不错', metric: '无异常', isNeutral: true, summary: '继续保持记账和偶尔检查自动续费就好。' }];
    const allBleedsNeutral = safeBleedsList.every(x => x && x.isNeutral);
    const guardLiquidNote = liq.hasMmf ? `（含${liq.mmfName} ¥${upgMoney(liq.mmf)}）` : '';
    const guardRentNote = nextRentAmt > 0 ? ` · 付${nextRent.date.slice(5)}房租后余 ¥${upgMoney(afterRentBuffer)}` : '';

    panel.innerHTML = `
      <div class="upg-review-hero">
        <div class="upg-head">
          <div>
            <div class="upg-title">
              📋 月度复盘 · ${escapeHtml(monthLabel)}
              <span class="upg-tag" style="background:rgba(255,255,255,0.22);color:#fff;">按刚性 / 日常+弹性实时汇总</span>
            </div>
            <div style="font-size:14px; font-weight:600; margin-top:6px; color:#fff;">${escapeHtml(headline)}</div>
          </div>
          <button type="button" class="btn btn-sm" style="background:#ffffff;color:#4c51bf;font-weight:700;" onclick="upgOpenPromptModal('${escapeHtml(selVal)}','${escapeHtml(range.start)}','${escapeHtml(range.end)}','')">📋 导出给外部 AI 复盘</button>
        </div>

        <div class="upg-review-kpis">
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">本月总支出 (${stats.count}笔)</div>
            <div class="upg-review-kpi-val">¥${upgMoney(stats.totalExp)}</div>
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">个人日常 + 弹性（可变）</div>
            <div class="upg-review-kpi-val">¥${upgMoney(stats.controlled)}</div>
            <div class="upg-review-kpi-sub">${varCmp && varCmp.split ? `每月项目 ¥${upgMoney(ctrlAmt, 0)} / 目标 ¥${upgMoney(varTarget, 0)} · 全年额度项目 ¥${upgMoney(varCmp.annualMonth, 0)}` : `目标 ¥${upgMoney(varTarget, 0)}/月`}</div>
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">个人刚性固定（6项）</div>
            <div class="upg-review-kpi-val">¥${upgMoney(stats.personalRigidFixed)}</div>
            ${upgRenderRigidSub(stats, fmtShortAmt)}
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">创业支出 (${stats.bizCount}笔)</div>
            <div class="upg-review-kpi-val">¥${upgMoney(stats.biz)}</div>
            <div class="upg-review-kpi-sub">单独列示${stats.totalExp > 0 ? ` · 占总支出 ${((stats.biz / stats.totalExp) * 100).toFixed(1)}%` : ''}</div>
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">本月收入 (${stats.incs.length}笔)</div>
            <div class="upg-review-kpi-val">¥${upgMoney(stats.totalInc)}</div>
          </div>
          <div class="upg-review-kpi">
            <div class="upg-review-kpi-label">本月净结余</div>
            <div class="upg-review-kpi-val">${upgFmtCurrency(stats.netCashflow, 2, true)}</div>
          </div>
        </div>

        <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:10px;">
          <div class="upg-yoy-guard">🛡️ ${escapeHtml(yoy.text)}</div>
          <div class="upg-yoy-guard">🏦 当前流动资金 ¥${upgMoney(liquidMmf)}${escapeHtml(guardLiquidNote)}${escapeHtml(guardRentNote)}</div>
        </div>
      </div>

      <div class="upg-review-section">
        <div class="upg-review-section-head">
          <h4>✅ 本月做得不错的地方</h4>
          <span class="upg-section-count is-positive">共 ${highlightsList.length} 项</span>
        </div>
        ${upgRenderStructuredCards(highlightsList, 'highlight')}
      </div>

      <div class="upg-review-section">
        <div class="upg-review-section-head">
          <h4>📌 本月需要注意的地方</h4>
          <span class="upg-section-count ${allBleedsNeutral ? 'is-neutral' : 'is-warn'}">${allBleedsNeutral ? '常规提醒' : `共 ${safeBleedsList.length} 项`}</span>
        </div>
        ${upgRenderStructuredCards(safeBleedsList, 'bleed')}
      </div>

      ${renderMicroHabitsSection(stats, selVal)}

      <div class="upg-review-footer-grid">
        <div class="upg-review-section">
          <div class="upg-review-section-head">
            <h4>📝 下个月的 3 个小提醒</h4>
            <span class="upg-section-count is-neutral">行动清单</span>
          </div>
          <ol class="upg-action-steps">
            ${smartActions.map((a, idx) => `<li><span class="upg-action-num">${idx + 1}</span><span>${escapeHtml(a)}</span></li>`).join('')}
          </ol>
        </div>

        ${renderNotesAndPromptCard(selVal, range.start, range.end, '', savedNote)}
      </div>
    `;
  }

  function renderMicroHabitsSection(stats, selVal) {
    const yrStr = String(selVal || localDateString()).slice(0, 4);
    const diningRef = upgDiningMonthlyRef(yrStr);
    const refYear = upgBudgetForYear(yrStr).year;
    const bench = upgComputeYearHabitBenchmarks(yrStr);
    const latestLbl = bench.coffee.latest.ym ? `${Number(bench.coffee.latest.ym.slice(5))}月参考` : '最近月参考';
    return `
      <div class="upg-review-section">
        <div class="upg-review-section-head">
          <h4>🔍 常见消费习惯对比</h4>
          <span class="upg-section-count">对比 ${escapeHtml(yrStr)} 年${escapeHtml(bench.rangeLabel)}与 ${refYear} 预算</span>
        </div>
        <div class="upg-habit-grid">
          <div class="upg-habit-card">
            <div class="upg-habit-lbl">☕ 咖啡奶茶</div>
            <div class="upg-habit-val"><span class="upg-nowrap">${stats.habits.coffee.count} 笔</span> · <span class="upg-nowrap">¥${upgMoney(stats.habits.coffee.amount)}</span></div>
            <div class="upg-habit-meta">
              <div class="upg-habit-meta-line"><span>${escapeHtml(bench.rangeLabel)}</span><span class="upg-nowrap">${bench.coffee.avgCount.toFixed(2)}笔 / ¥${upgMoney(bench.coffee.avgAmt)}</span></div>
              <div class="upg-habit-meta-line"><span>${escapeHtml(latestLbl)}</span><span class="upg-nowrap">${bench.coffee.latest.count}笔 / ¥${upgMoney(bench.coffee.latest.amount)}</span></div>
            </div>
          </div>
          <div class="upg-habit-card">
            <div class="upg-habit-lbl">🍜 外食外卖</div>
            <div class="upg-habit-val" style="color:${stats.habits.dining.amount > diningRef ? '#c53030' : '#0f6e56'};"><span class="upg-nowrap">${stats.habits.dining.count} 笔</span> · <span class="upg-nowrap">¥${upgMoney(stats.habits.dining.amount)}</span></div>
            <div class="upg-habit-meta">
              <div class="upg-habit-meta-line"><span>${escapeHtml(bench.rangeLabel)}</span><span class="upg-nowrap">${bench.dining.avgCount.toFixed(2)}笔 / ¥${upgMoney(bench.dining.avgAmt)}</span></div>
              <div class="upg-habit-meta-line"><span>${refYear}预算/月</span><span class="upg-nowrap">¥${upgMoney(diningRef, 0)}</span></div>
            </div>
          </div>
          <div class="upg-habit-card">
            <div class="upg-habit-lbl">🚕 打车网约车</div>
            <div class="upg-habit-val" style="color:${bench.taxi.avgAmt > 0 && stats.habits.taxi.amount > bench.taxi.avgAmt ? '#c05621' : '#0f6e56'};"><span class="upg-nowrap">${stats.habits.taxi.count} 笔</span> · <span class="upg-nowrap">¥${upgMoney(stats.habits.taxi.amount)}</span></div>
            <div class="upg-habit-meta">
              <div class="upg-habit-meta-line"><span>${escapeHtml(bench.rangeLabel)}</span><span class="upg-nowrap">${bench.taxi.avgCount.toFixed(2)}笔 / ¥${upgMoney(bench.taxi.avgAmt)}</span></div>
              <div class="upg-habit-meta-line"><span>${escapeHtml(latestLbl)}</span><span class="upg-nowrap">${bench.taxi.latest.count}笔 / ¥${upgMoney(bench.taxi.latest.amount)}</span></div>
            </div>
          </div>
          <div class="upg-habit-card">
            <div class="upg-habit-lbl">🎁 人情礼物合计</div>
            <div class="upg-habit-val" style="color:${stats.habits.gifts.amount > 500 ? '#c53030' : '#0f6e56'};"><span class="upg-nowrap">${stats.habits.gifts.count} 笔</span> · <span class="upg-nowrap">¥${upgMoney(stats.habits.gifts.amount)}</span></div>
            <div class="upg-habit-meta">
              <div class="upg-habit-meta-line"><span>${escapeHtml(bench.rangeLabel)}</span><span class="upg-nowrap">¥${upgMoney(bench.gifts.avgAmt)}</span></div>
              <div class="upg-habit-meta-line"><span>建议上限</span><span class="upg-nowrap">单笔 ≤ ¥500</span></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderNotesAndPromptCard(periodKey, start, end, scope, savedNote) {
    const isYr = /^\d{4}$/.test(String(periodKey || ''));
    return `
      <div class="upg-note-box">
        <div class="upg-review-section-head" style="margin-bottom:4px;">
          <h4 style="margin:0; font-size:15px; font-weight:700; color:#1e293b;">✍️ 我的 ${escapeHtml(periodKey)} 复盘笔记</h4>
          <span id="upgNoteSavedBadge" class="upg-section-count ${savedNote ? 'is-positive' : 'is-neutral'}">${savedNote ? '✅ 已存本地' : '仅存本地浏览器'}</span>
        </div>
        <textarea id="upgMonthNoteInput" placeholder="随手记下${isYr ? '今年' : '这个月'}的心得、触发消费的原因，或下个月想提醒自己的事...">${escapeHtml(savedNote)}</textarea>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:12px;">
          <button type="button" class="btn btn-primary btn-sm" onclick="upgSaveMonthNote('${escapeHtml(periodKey)}')">💾 保存${isYr ? '年度' : '本月'}笔记</button>
          <span class="upg-sub">右上角「导出给外部 AI 复盘」会自动带入这段笔记</span>
        </div>
      </div>
    `;
  }

  // ==================== 8. 升级 5：历史记录弹窗多维筛选（月份+类目+大额+导出CSV） ====================
  function enhanceHistoryModal() {
    const modal = document.getElementById('historyModal');
    if (!modal || modal.dataset.upgEnhanced) return;
    modal.dataset.upgEnhanced = '1';
    const box = modal.querySelector('.modal');
    if (box) box.style.maxWidth = '740px';

    const filters = modal.querySelector('.scope-filters');
    if (filters) {
      const extra = document.createElement('div');
      extra.className = 'upg-hist-tools';
      extra.innerHTML = `
        <select id="upgHistMonth" onchange="renderHistoryInModal()">
          <option value="">全部月份</option>
          ${Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map(m => `<option value="${m}">${Number(m)}月</option>`).join('')}
        </select>
        <select id="upgHistCat" onchange="renderHistoryInModal()">
          <option value="">全部类目</option>
          ${categories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
        <label style="font-size:14px; display:inline-flex; align-items:center; gap:4px; cursor:pointer;">
          <input type="checkbox" id="upgHistLarge" onchange="renderHistoryInModal()" /> 仅看大额 ≥¥1,000
        </label>
        <button type="button" class="btn btn-outline btn-sm" onclick="upgExportHistoryCSV()" style="margin-left:auto;">⬇️ 导出筛选 CSV</button>
      `;
      filters.insertAdjacentElement('afterend', extra);
    }
  }

  window.upgExportHistoryCSV = function () {
    const rows = window.__upgLastHistoryFiltered || [];
    if (!rows.length) return showToast('当前筛选结果为空', 'warning');
    const data = [['日期', '摘要', '金额', '类目', '归属'], ...rows.map(e => [e.date, e.item, e.amount, e.categoryName, upgScope(e) === 'business' ? '创业' : '个人'])];
    const csv = '\uFEFF' + data.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `筛选消费明细_${localDateString()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  function refreshIncomeChartsSafe() {
    requestAnimationFrame(() => {
      try {
        if (window.incomeCompareInst) {
          window.incomeCompareInst.stop();
          window.incomeCompareInst.resize();
          window.incomeCompareInst.update('none');
        }
      } catch {}
    });
  }

  if (typeof window.Chart !== 'undefined' && window.Chart.defaults) {
    window.Chart.defaults.animation = false;
  }

  // ==================== 9. 无损 Hook 原版渲染函数（不破坏任何原逻辑与回归测试） ====================
  function installHooks() {
    if (typeof window.renderScopeBudgets === 'function') {
      const orig = window.renderScopeBudgets;
      window.renderScopeBudgets = function () {
        const r = orig.apply(this, arguments);
        try { ensureBudgetYearSelectId(); } catch (e) { console.warn('upg scope id:', e); }
        return r;
      };
    }
    if (typeof window.renderDashboard === 'function') {
      const orig = window.renderDashboard;
      window.renderDashboard = function () {
        const r = orig.apply(this, arguments);
        try {
          ensureBudgetYearSelectId();
          renderDashboardHeroExtras();
          renderOverviewCockpit();
          patchDashboardKPI();
          patchDashboardBudgetAlignment();
        } catch (e) { console.warn('upg overview:', e); }
        return r;
      };
    }
    if (typeof window.renderDashboardBudget === 'function') {
      const orig = window.renderDashboardBudget;
      window.renderDashboardBudget = function () {
        const r = orig.apply(this, arguments);
        try { patchDashboardBudgetAlignment(); } catch (e) { console.warn('upg dash budget:', e); }
        return r;
      };
    }
    if (typeof window.renderQuickButtons === 'function') {
      const orig = window.renderQuickButtons;
      window.renderQuickButtons = function () {
        const r = orig.apply(this, arguments);
        try { renderSmartQuickButtons(); ensureBatchPanel(); } catch (e) { console.warn('upg quick:', e); }
        return r;
      };
    }
    if (typeof window.renderAssets === 'function') {
      const orig = window.renderAssets;
      window.renderAssets = function () {
        const r = orig.apply(this, arguments);
        try {
          renderThreeYearRoadmap();
          renderReceivablesLedger();
          renderCashflowCalendar();
          requestAnimationFrame(() => { try { window.categoryTrendChartInst?.resize?.(); } catch {} });
        } catch (e) { console.warn('upg assets m4:', e); }
        return r;
      };
    }
    if (typeof window.renderBudgetStatus === 'function') {
      const orig = window.renderBudgetStatus;
      window.renderBudgetStatus = function () {
        const r = orig.apply(this, arguments);
        try {
          patchBudgetStatusAlignment();
          renderBudget2027Builder();
        } catch (e) { console.warn('upg budget status:', e); }
        return r;
      };
    }
    if (typeof window.renderIncomeTable === 'function') {
      const orig = window.renderIncomeTable;
      window.renderIncomeTable = function () {
        const r = orig.apply(this, arguments);
        try {
          renderIncomeMilestones();
          refreshIncomeChartsSafe();
        } catch (e) { console.warn('upg income:', e); }
        return r;
      };
    }
    for (const fnName of ['renderCheckup', 'renderBudgetCheckup']) {
      if (typeof window[fnName] === 'function') {
        const orig = window[fnName];
        window[fnName] = function () {
          const r = orig.apply(this, arguments);
          try { renderThreeTrackCheckup(); } catch (e) { console.warn('upg checkup:', e); }
          return r;
        };
      }
    }
    if (typeof window.switchPage === 'function') {
      const orig = window.switchPage;
      window.switchPage = function (pageName) {
        const r = orig.apply(this, arguments);
        if (pageName === 'checkup') {
          try { renderThreeTrackCheckup(); } catch (e) { console.warn('upg checkup switch:', e); }
        } else if (pageName === 'assets') {
          try { renderReceivablesLedger(); renderCashflowCalendar(); } catch (e) { console.warn('upg assets switch:', e); }
        } else if (pageName === 'income') {
          try { renderIncomeMilestones(); refreshIncomeChartsSafe(); } catch (e) { console.warn('upg income switch:', e); }
        } else if (pageName === 'budget') {
          try { renderBudget2027Builder(); ensureBudgetYearSelectId(); } catch (e) { console.warn('upg budget switch:', e); }
        } else if (pageName === 'report') {
          try { renderSubscriptionRadar(); } catch (e) { console.warn('upg report switch:', e); }
        }
        return r;
      };
    }
    if (typeof window.renderReport === 'function') {
      const orig = window.renderReport;
      window.renderReport = function () {
        const r = orig.apply(this, arguments);
        try {
          renderDeepReviewPanel();
          renderSubscriptionRadar();
        } catch (e) { console.warn('upg report:', e); }
        return r;
      };
    }
    if (typeof window.renderYearlyStats === 'function') {
      const orig = window.renderYearlyStats;
      window.renderYearlyStats = function () {
        const r = orig.apply(this, arguments);
        try {
          const page = document.getElementById('page-yearly');
          if (page) {
            let bridge = document.getElementById('upgYearlyBridge');
            if (!bridge) {
              bridge = document.createElement('div');
              bridge.id = 'upgYearlyBridge';
              bridge.className = 'upg-yearly-bridge';
              const summaryEl = document.getElementById('yearSummary');
              if (summaryEl) summaryEl.insertAdjacentElement('beforebegin', bridge);
              else page.prepend(bridge);
            }
            bridge.innerHTML = `
              <span>💡 想看 <strong>2023–${upgCurYear()} 年收支对比</strong>（按刚性固定 vs 日常+弹性两大板块汇总）和历年变化？</span>
              <button type="button" class="btn btn-primary btn-sm" onclick="upgOpenAnnualReviewFromYearly()">查看年度复盘 →</button>
            `;
          }
        } catch (e) { console.warn('upg yearly bridge:', e); }
        return r;
      };
    }
    if (typeof window.showHistoryInRecord === 'function') {
      const orig = window.showHistoryInRecord;
      window.showHistoryInRecord = function () {
        const r = orig.apply(this, arguments);
        try { enhanceHistoryModal(); } catch (e) { console.warn('upg hist:', e); }
        return r;
      };
    }
    if (typeof window.renderHistoryInModal === 'function') {
      const orig = window.renderHistoryInModal;
      window.renderHistoryInModal = function () {
        const monthVal = document.getElementById('upgHistMonth')?.value || '';
        const catVal = document.getElementById('upgHistCat')?.value || '';
        const largeOnly = !!document.getElementById('upgHistLarge')?.checked;
        if (!monthVal && !catVal && !largeOnly) {
          const r = orig.apply(this, arguments);
          window.__upgLastHistoryFiltered = expenses;
          return r;
        }
        const keyword = document.getElementById('historySearchKeyword')?.value?.toLowerCase() || '';
        const scopeVal = document.getElementById('historyScope')?.value || '';
        const yearVal = document.getElementById('historyScopeYear')?.value || '';
        let filtered = expenses.filter(e => {
          if (!scopeMatches(e, scopeVal)) return false;
          if (yearVal && !e.date.startsWith(yearVal)) return false;
          if (monthVal && e.date.slice(5, 7) !== monthVal) return false;
          if (catVal && String(e.categoryId) !== String(catVal)) return false;
          if (largeOnly && Number(e.amount) < 1000) return false;
          if (keyword && !e.item?.toLowerCase().includes(keyword) && !e.categoryName?.toLowerCase().includes(keyword)) return false;
          return true;
        }).sort((a, b) => b.date.localeCompare(a.date));
        window.__upgLastHistoryFiltered = filtered;
        const totalEl = document.getElementById('historyScopeTotal');
        if (totalEl) totalEl.textContent = `共 ${filtered.length} 笔，${scopeMoney(filtered.reduce((s, e) => s + e.amount, 0))}（显示最近 100 笔，可导出全部 CSV）`;
        const slice = filtered.slice(0, 100);
        const listEl = document.getElementById('historyModalList');
        if (!listEl) return;
        listEl.innerHTML = slice.length ? slice.map(e => `
          <div class="recent-tx-item" style="position:relative;">
            <div class="recent-tx-icon expense">💸</div>
            <div class="recent-tx-info" style="flex:1; min-width:0;">
              <div class="tx-name">${escapeHtml(e.item || '未命名')}</div>
              <div class="tx-date">${escapeHtml(e.date)} · ${escapeHtml(e.categoryName || '未分类')} · ${BUDGET_SCOPE_LABELS[expenseBudgetScope(e)]}</div>
            </div>
            <div class="recent-tx-amount expense" style="margin-right:8px;">-¥${e.amount.toLocaleString()}</div>
            <div style="display:flex; gap:4px; flex-shrink:0;">
              <button onclick="editExpense('${e.id}')" style="background:none;border:1px solid #e2e8f0;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:14px;" title="编辑">✏️</button>
              <button onclick="deleteExpenseFromHistory('${e.id}')" style="background:none;border:1px solid #fed7d7;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:14px;" title="删除">🗑️</button>
            </div>
          </div>`).join('') : '<div style="text-align:center;color:var(--gray-500);padding:30px;">暂无匹配记录</div>';
      };
    }
  }

  // ==================== 10. 仅 localhost 可用的全链路沙盒隔离 (?sandbox=1) ====================
  function upgUpdateSandboxBanner() {
    const mainApp = document.getElementById('mainApp');
    if (!mainApp) return;
    let bar = document.getElementById('upgSandboxBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'upgSandboxBar';
      bar.className = 'upg-sandbox-bar';
      mainApp.prepend(bar);
    }
    const nw = typeof assetTotals === 'function' ? assetTotals().net : 0;
    const badge = upgSandboxDirty
      ? '<span class="upg-tag upg-tag-orange">含本地试算修改（仅存浏览器缓存）</span>'
      : '<span class="upg-tag upg-tag-green">本地只读沙盒基线</span>';
    bar.innerHTML = `
      <span>🧪 <strong>本地沙盒预览模式</strong>：已载入 <strong>${expenses.length}</strong> 笔支出、<strong>${incomes.length}</strong> 笔收入、<strong>${categories.length}</strong> 类目 · 净资产 <strong>¥${upgMoney(nw)}</strong>（全链路沙盒隔离，<strong>绝不修改线上或原始 JSON</strong>）</span>
      <span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${badge}
        <button type="button" class="btn btn-outline btn-sm" onclick="upgResetSandbox()">🧹 重置沙盒试算</button>
      </span>
    `;
  }

  function upgBuildSandboxPortableState() {
    return {
      version: 'v5',
      user: upgSandboxUser(),
      exportedAt: new Date().toISOString(),
      categories: rvCopy(categories),
      expenses: rvCopy(expenses),
      incomes: rvCopy(incomes),
      goals: rvCopy(goals),
      assets: rvCopy(assets),
      assetHistory: rvCopy(assetHistory),
      assetTypes: rvCopy(ASSET_TYPES),
      monthlyExpenseOverrides: rvCopy(monthlyExpenseOverrides || {}),
      bucketMap: rvCopy(BUCKET_MAP || {}),
      reviewData: rvCopy(reviewData || {})
    };
  }

  function upgPersistSandboxState() {
    if (!upgSandboxMode) return;
    normalizeFinanceData();
    const state = {
      savedAt: new Date().toISOString(),
      user: upgSandboxUser(),
      expenses,
      incomes,
      assets,
      assetHistory,
      categories,
      goals,
      reviewData,
      ASSET_TYPES,
      bucketMap: BUCKET_MAP || {},
      monthlyExpenseOverrides: monthlyExpenseOverrides || {},
      recentCats: Array.isArray(window.__upgSandboxRecentCats) ? window.__upgSandboxRecentCats : []
    };
    try {
      localStorage.setItem(upgSbxKey('state'), JSON.stringify(state));
      upgSandboxDirty = true;
      upgUpdateSandboxBanner();
    } catch (e) {
      console.error('Sandbox persist error:', e);
    }
  }
  window.upgPersistSandboxState = upgPersistSandboxState;

  function upgApplySandboxOverlay() {
    try {
      const raw = localStorage.getItem(upgSbxKey('state'));
      if (!raw) {
        upgSandboxDirty = false;
        window.__upgSandboxRecentCats = [];
        return false;
      }
      const s = JSON.parse(raw);
      if (Array.isArray(s.categories)) categories = s.categories;
      if (Array.isArray(s.expenses)) expenses = s.expenses;
      if (Array.isArray(s.incomes)) incomes = s.incomes;
      if (Array.isArray(s.goals)) goals = s.goals;
      if (Array.isArray(s.assets)) assets = s.assets;
      if (Array.isArray(s.assetHistory)) assetHistory = s.assetHistory;
      if (Array.isArray(s.ASSET_TYPES)) ASSET_TYPES = s.ASSET_TYPES;
      if (s.monthlyExpenseOverrides && typeof s.monthlyExpenseOverrides === 'object') monthlyExpenseOverrides = s.monthlyExpenseOverrides;
      if (s.bucketMap && typeof s.bucketMap === 'object') BUCKET_MAP = s.bucketMap;
      if (s.reviewData && typeof s.reviewData === 'object') reviewData = s.reviewData;
      window.__upgSandboxRecentCats = Array.isArray(s.recentCats) ? s.recentCats : [];
      normalizeFinanceData();
      upgSandboxDirty = true;
      return true;
    } catch (e) {
      console.warn('Sandbox overlay read error:', e);
      return false;
    }
  }

  window.upgResetSandbox = async function () {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('finance_sbx_')) keysToRemove.push(k);
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
    upgSandboxDirty = false;
    window.__upgSandboxRecentCats = [];
    await tryLocalSandboxBoot(true);
    if (typeof showToast === 'function') showToast('已重置为本地原始沙盒基线', 'success');
  };

  function installSandboxGuards() {
    if (upgSandboxGuardsInstalled) return;
    upgSandboxGuardsInstalled = true;

    // 0. 阻断任何 Supabase 网络调用与 window.onload 自动写缓存
    if (typeof db !== 'undefined' && db) {
      db.from = function (table) {
        throw new Error(`沙盒模式已拦截云端表操作：${table}`);
      };
      db.rpc = async function (fn) {
        throw new Error(`沙盒模式已拦截云端 RPC：${fn}`);
      };
      if (db.auth) {
        db.auth.getSession = async () => ({ data: { session: null }, error: null });
        db.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
      }
    }

    // 1. 切断非沙盒 localStorage 配置备份
    window.saveConfigLocalBackup = function () {
      if (!upgSandboxMode) return;
      upgPersistSandboxState();
    };

    // 2. 最近使用类目读写隔离
    window.getRecentCategories = function () {
      return Array.isArray(window.__upgSandboxRecentCats) ? window.__upgSandboxRecentCats : [];
    };
    window.trackRecentCategory = function (catId) {
      let recent = window.getRecentCategories().filter(id => id !== catId);
      recent.unshift(catId);
      window.__upgSandboxRecentCats = recent.slice(0, 5);
      upgPersistSandboxState();
    };

    // 3. 支出 CRUD 与云端写入全隔离 + UUID 归一化
    window.saveExpense = async function () {
      const date = document.getElementById('expenseDate')?.value;
      const item = (document.getElementById('expenseItem')?.value || '').trim();
      const amount = parseFloat(document.getElementById('expenseAmount')?.value);
      if (!rvDateOK(date) || !item || !rvAmountOK(amount) || amount === 0 || !selectedCategory) {
        showToast('请填写完整信息', 'error');
        return;
      }
      const cat = categories.find(c => c.id === selectedCategory);
      if (!cat) { showToast('请选择有效类目', 'error'); return; }
      const expense = {
        id: crypto.randomUUID(),
        date,
        item: cleanText(item, 160),
        amount,
        categoryId: selectedCategory,
        categoryName: cleanText(cat.name, 80),
        type: cleanText(cat.type, 20),
        budgetScope: readExpenseScope('expenseScope')
      };
      expenses.unshift(expense);
      window.trackRecentCategory(selectedCategory);
      upgPersistSandboxState();
      document.getElementById('expenseItem').value = '';
      document.getElementById('expenseAmount').value = '';
      selectedCategory = null;
      const scopeEl = document.getElementById('expenseScope');
      if (scopeEl) scopeEl.value = '';
      updateScopeDefault('expenseScope', null);
      renderCategoryGrid();
      renderBudgetStatus();
      renderMonthOverview();
      renderCheckinCalendar();
      renderHistory();
      window.renderDashboard();
      showToast(`沙盒试录成功 ¥${amount}（仅存本地）`, 'success');
    };

    window.saveExpenseToCloud = async function (expense) {
      if (!expense) return false;
      expense.item = cleanText(expense.item, 160);
      expense.categoryName = cleanText(expense.categoryName || '', 80);
      expense.type = cleanText(expense.type || '', 20);
      if (typeof expense.id !== 'string' || !/^[0-9a-f]{8}-/i.test(expense.id)) {
        expense.id = crypto.randomUUID();
      }
      expense.pending = false;
      upgPersistSandboxState();
      setSyncStatus('synced');
      return true;
    };

    window.saveEditExpense = async function (id) {
      if (reviewData.funds?.[id]) {
        showToast('此记录关联保证金／预付资金，请先核对并撤销资金分类再修改', 'warning');
        return;
      }
      const expense = expenses.find(e => String(e.id) === String(id));
      if (!expense) return;
      const date = document.getElementById('editDate')?.value;
      const item = cleanText((document.getElementById('editItem')?.value || '').trim(), 160);
      const amount = Number(document.getElementById('editAmount')?.value);
      const categoryId = Number(document.getElementById('editCategory')?.value);
      const cat = categories.find(c => c.id === categoryId);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !item || !Number.isFinite(amount) || amount === 0 || !cat) {
        showToast('请填写有效的日期、项目、非零金额和类目', 'error');
        return;
      }
      Object.assign(expense, {
        date,
        item,
        amount,
        categoryId,
        categoryName: cat.name,
        type: cat.type,
        budgetScope: readExpenseScope('editScope')
      });
      upgPersistSandboxState();
      closeEditModal();
      renderHistory();
      if (document.getElementById('historyModal')) window.renderHistoryInModal();
      renderBudgetStatus();
      window.renderDashboard();
      setSyncStatus('synced');
      showToast('沙盒已更新（仅本地）', 'success');
    };

    window.deleteExpenseFromCloud = async function (id) {
      if (reviewData.funds?.[id]) {
        showToast('此记录关联保证金／预付资金，请先在资产页核对并撤销资金分类', 'warning');
        return false;
      }
      upgPersistSandboxState();
      setSyncStatus('synced');
      return true;
    };

    window.deleteExpense = async function (id) {
      if (!confirm('确定删除这条沙盒记录吗？（仅影响本地试算）')) return;
      if (reviewData.funds?.[id]) {
        showToast('此记录关联保证金／预付资金，请先在资产页核对并撤销资金分类', 'warning');
        return;
      }
      expenses = expenses.filter(e => String(e.id) !== String(id));
      upgPersistSandboxState();
      renderHistory();
      renderBudgetStatus();
      renderCompareCards();
      window.renderDashboard();
      showToast('沙盒已删除（仅本地）', 'success');
    };

    window.deleteExpenseFromHistory = async function (id) {
      if (!confirm('确定要删除这条沙盒记录吗？（仅影响本地试算）')) return;
      if (reviewData.funds?.[id]) {
        showToast('此记录关联保证金／预付资金，请先在资产页核对并撤销资金分类', 'warning');
        return;
      }
      expenses = expenses.filter(e => String(e.id) !== String(id));
      upgPersistSandboxState();
      window.renderHistoryInModal();
      renderHistory();
      renderBudgetStatus();
      window.renderDashboard();
      showToast('沙盒已删除（仅本地）', 'success');
    };

    // 4. 收入 / 资产 / 目标 / 复盘 / 配置写入全隔离
    window.saveIncome = async function () {
      const date = document.getElementById('incomeDate')?.value;
      const item = cleanText((document.getElementById('incomeItem')?.value || '').trim(), 160);
      const raw = document.getElementById('incomeAmount')?.value;
      const type = cleanText(document.getElementById('incomeType')?.value, 40);
      if (!rvDateOK(date) || !item || !rvAmountOK(raw) || Number(raw) <= 0) {
        showToast('请填写有效日期、项目和正数金额（最多两位小数）', 'error');
        return;
      }
      incomes.unshift({ id: 'inc_' + crypto.randomUUID(), date, item, amount: Number(raw), type });
      upgPersistSandboxState();
      document.getElementById('incomeItem').value = '';
      document.getElementById('incomeAmount').value = '';
      renderMonthOverview();
      window.renderDashboard();
      if (typeof window.renderIncomeTable === 'function') window.renderIncomeTable();
      showToast('沙盒收入已保存（仅本地）', 'success');
    };

    window.saveIncomeEdit = async function (id) {
      const date = document.getElementById('editIncomeDate')?.value;
      const type = cleanText(document.getElementById('editIncomeType')?.value, 40);
      const item = cleanText(document.getElementById('editIncomeItem')?.value, 160);
      const amount = parseFloat(document.getElementById('editIncomeAmount')?.value);
      if (!rvDateOK(date) || !rvAmountOK(amount) || amount <= 0) {
        showToast('请填写完整信息', 'error');
        return;
      }
      const index = incomes.findIndex(i => String(i.id) === String(id));
      if (index !== -1) {
        incomes[index] = { ...incomes[index], date, type, item, amount };
        upgPersistSandboxState();
        window.renderIncomeTable();
        window.renderDashboard();
        closeIncomeEditModal();
        showToast('沙盒收入已更新（仅本地）', 'success');
      }
    };

    window.deleteIncome = async function (id) {
      if (!confirm('确定删除这条沙盒收入记录？（仅影响本地试算）')) return;
      incomes = incomes.filter(i => String(i.id) !== String(id));
      upgPersistSandboxState();
      window.renderIncomeTable();
      window.renderDashboard();
      showToast('沙盒收入已删除（仅本地）', 'success');
    };

    window.saveUpdatedAssets = async function () {
      const selectedMonth = document.getElementById('assetMonth')?.value;
      const now = localDateString().slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth || '') || selectedMonth > now) {
        showToast('请选择有效且已开始的月份', 'error');
        return;
      }
      const details = {};
      let cents = 0;
      for (const type of ASSET_TYPES) {
        for (const item of type.items) {
          const raw = document.getElementById('asset_' + item.id)?.value;
          if (!rvAmountOK(raw) || Number(raw) < 0) {
            showToast('请核对「' + item.name + '」金额；空白不能当作零', 'error');
            return;
          }
          details[item.id] = Number(raw);
          cents += rvCents(raw) * (bucketOf(type.id) === 'debt' ? -1 : 1);
        }
      }
      if (!Object.keys(details).length || !Number.isSafeInteger(cents)) {
        showToast('没有有效的资产金额', 'error');
        return;
      }
      const date = new Date().toISOString();
      if (selectedMonth === now) {
        for (const type of ASSET_TYPES) {
          for (const item of type.items) {
            const value = { ...item, typeId: type.id, value: details[item.id], updateTime: date };
            const a = assets.find(x => x.id === item.id);
            if (a) Object.assign(a, value); else assets.push(value);
          }
        }
      }
      assetHistory.push({ id: crypto.randomUUID(), month: selectedMonth, total: cents / 100, date, details });
      upgPersistSandboxState();
      closeUpdateAssetsModal();
      window.renderAssets();
      window.renderDashboard();
      showToast('沙盒资产快照已保存（仅本地）', 'success');
    };

    window.rvSave = async function (next, nextCategories = null) {
      try { rvValidate(next, expenses); } catch (e) { showToast(e.message, 'error'); return false; }
      reviewData = next;
      if (nextCategories) categories = nextCategories;
      upgPersistSandboxState();
      renderBudgetStatus();
      window.renderReport();
      window.renderDashboard();
      renderSettings();
      rvPut('recordPending', rvPendingUI());
      rvPut('assetFunds', rvFundsUI());
      showToast('沙盒复盘/预算配置已保存（仅本地）', 'success');
      return true;
    };

    window.saveBucketMap = function () {
      upgPersistSandboxState();
    };

    window.saveGoal = async function () {
      const name = cleanText((document.getElementById('goalName')?.value || '').trim(), 100);
      const raw = document.getElementById('goalAmount')?.value;
      const deadline = document.getElementById('goalDeadline')?.value;
      if (!name || !rvAmountOK(raw) || Number(raw) <= 0 || (deadline && !rvDateOK(deadline))) {
        showToast('请填写有效目标名称、金额和日期', 'error');
        return;
      }
      goals.push({ id: crypto.randomUUID(), name, targetAmount: Number(raw), currentAmount: 0, deadline: deadline || null });
      upgPersistSandboxState();
      closeGoalModal();
      renderGoals();
      renderDashboardGoals();
      showToast('沙盒目标已保存（仅本地）', 'success');
    };

    window.deleteGoal = async function (index) {
      if (!confirm('确定删除这个沙盒目标吗？')) return;
      goals.splice(index, 1);
      upgPersistSandboxState();
      renderGoals();
      renderDashboardGoals();
      showToast('沙盒目标已删除（仅本地）', 'success');
    };

    window.saveMonthExpense = async function (year, month) {
      const amount = parseFloat(document.getElementById('editCellAmount')?.value) || 0;
      const key = `${year}-${month}`;
      if (amount > 0) monthlyExpenseOverrides[key] = amount;
      else delete monthlyExpenseOverrides[key];
      upgPersistSandboxState();
      closeIncomeEditModal();
      window.renderIncomeTable();
      showToast('沙盒已保存月度支出覆盖（仅本地）', 'success');
    };

    window.executeMigration = async function () {
      const orphanList = window._migrationOrphans;
      if (!orphanList || orphanList.length === 0) return;
      const mappings = [];
      orphanList.forEach((o, idx) => {
        const select = document.getElementById(`migrate_${idx}`);
        const newCatId = parseInt(select.value);
        const newCat = categories.find(c => c.id === newCatId);
        mappings.push({
          oldId: o.oldId,
          oldName: o.oldName,
          newId: newCatId,
          newName: newCat?.name || '未知',
          newType: newCat?.type || '弹性',
          count: o.records.length
        });
      });
      const summary = mappings.map(m => `${cleanText(m.oldName, 80)}(${m.count}笔) → ${cleanText(m.newName, 80)}`).join('\n');
      if (!confirm(`确认在沙盒执行以下迁移映射？\n\n${summary}`)) return;
      let totalMigrated = 0;
      for (const m of mappings) {
        expenses.forEach(e => {
          if (e.categoryId === m.oldId) {
            e.categoryId = m.newId;
            e.categoryName = m.newName;
            e.type = m.newType;
            totalMigrated++;
          }
        });
      }
      upgPersistSandboxState();
      renderBudgetStatus();
      renderCategoryGrid();
      renderHistory();
      const panel = document.getElementById('migrationPanel');
      if (panel) {
        panel.innerHTML = `
          <div style="background: var(--green-100); border-radius: 12px; padding: 20px; text-align: center;">
            <div style="font-size: 28px; margin-bottom: 10px;">🎉</div>
            <h4 style="color: var(--success);">沙盒迁移完成！</h4>
            <p style="font-size: 14px; color: var(--gray-600); margin-top: 8px;">成功迁移 <strong>${totalMigrated}</strong> 条记录（仅存本地沙盒）</p>
          </div>
        `;
      }
      window._migrationOrphans = null;
      showToast(`沙盒已迁移 ${totalMigrated} 条记录（仅本地）`, 'success');
    };

    // 5. 同步 / 导入 / 备份 / 账号危险操作全隔离
    window.syncAllToCloud = async function () {
      upgPersistSandboxState();
      setSyncStatus('synced');
      return true;
    };

    window.syncData = async function () {
      init();
      showToast('沙盒模式已加载本地基线，无需云端同步', 'info');
    };

    window.performSafeImport = async function (data, mode) {
      try {
        const plan = buildImportPlan(data, upgBuildSandboxPortableState(), mode);
        const text = `${mode}沙盒预览\n支出 ${expenses.length} → ${plan.result.expenses.length} 条\n收入 ${incomes.length} → ${plan.result.incomes.length} 条\n\n仅写入本地沙盒缓存，绝不修改云端。确认执行？`;
        if (!confirm(text)) return false;
        categories = plan.result.categories;
        expenses = plan.result.expenses;
        incomes = plan.result.incomes;
        goals = plan.result.goals;
        assets = plan.result.assets;
        assetHistory = plan.result.assetHistory;
        ASSET_TYPES = plan.result.assetTypes;
        monthlyExpenseOverrides = plan.result.monthlyExpenseOverrides || {};
        BUCKET_MAP = plan.result.bucketMap || {};
        reviewData = plan.result.reviewData || {};
        upgPersistSandboxState();
        init();
        showToast(`沙盒导入完成，当前共 ${expenses.length} 条支出（仅本地）`, 'success');
        return true;
      } catch (e) {
        showToast('沙盒导入失败：' + e.message, 'error');
        return false;
      }
    };

    window.restoreAutoBackup = async function () {
      showToast('沙盒模式下禁用自动快照恢复，请使用顶部「🧹 重置沙盒试算」', 'warning');
      return false;
    };

    window.showCloudHistory = async function () {
      showToast('沙盒模式下不可读取线上云端修改记录', 'info');
    };

    window.useCloudBackup = async function () {
      showToast('沙盒模式下不可读取线上云端备份', 'info');
    };

    window.exportCloudBackup = async function () {
      downloadJSON(upgBuildSandboxPortableState(), `财务沙盒快照_${cleanText(upgSandboxUser(), 80)}_${localDateString()}.json`);
      showToast('已导出当前沙盒试算快照 JSON（不涉及云端）', 'success');
    };

    window.deleteAccount = async function () {
      showToast('沙盒模式下禁止删除线上账号', 'warning');
    };
  }

  async function tryLocalSandboxBoot(forceClean = false) {
    if (!upgIsSandboxUrl()) return;

    try {
      const resp = await fetch('/sandbox_data.json', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      upgSandboxMode = true;
      installSandboxGuards();

      currentUser = data.user || '本地预览';
      categories = data.categories || [];
      expenses = data.expenses || [];
      incomes = data.incomes || [];
      goals = data.goals || [];
      assets = data.assets || [];
      assetHistory = data.assetHistory || [];
      ASSET_TYPES = data.assetTypes || ASSET_TYPES;
      monthlyExpenseOverrides = data.monthlyExpenseOverrides || {};
      BUCKET_MAP = data.bucketMap || {};
      reviewData = data.reviewData || {};
      normalizeFinanceData();

      if (!forceClean) {
        upgApplySandboxOverlay();
      } else {
        upgSandboxDirty = false;
        window.__upgSandboxRecentCats = [];
      }

      document.getElementById('loginPage')?.classList.add('hidden');
      document.getElementById('profilePage')?.classList.add('hidden');
      document.getElementById('mainApp')?.classList.remove('hidden');
      const disp = document.getElementById('displayUser');
      if (disp) disp.textContent = currentUser + ' · 本地预览';
      const sync = document.getElementById('syncStatus');
      if (sync) { sync.textContent = '🧪 沙盒隔离（零云端写入）'; }

      upgUpdateSandboxBanner();
      init();
      // 补渲染一次所有子页挂载点
      if (forceClean) {
        upgRadarFilter = 'all';
        upgShowReceivableForm = false;
        if (typeof scopeBudgetYear !== 'undefined') scopeBudgetYear = new Date().getFullYear();
      }
      renderDashboardHeroExtras();
      renderOverviewCockpit();
      patchDashboardKPI();
      patchDashboardBudgetAlignment();
      if (typeof window.renderBudgetStatus === 'function') window.renderBudgetStatus();
      else { patchBudgetStatusAlignment(); renderBudget2027Builder(); }
      renderSmartQuickButtons();
      ensureBatchPanel();
      renderThreeYearRoadmap();
      renderReceivablesLedger();
      renderCashflowCalendar();
      renderIncomeMilestones();
      if (typeof window.renderBudgetCheckup === 'function') window.renderBudgetCheckup();
      else renderThreeTrackCheckup();
      if (typeof window.renderReport === 'function') window.renderReport();
      else { renderDeepReviewPanel(); renderSubscriptionRadar(); }
    } catch (e) {
      console.error('Sandbox boot error:', e);
    }
  }

  // ==================== 11. M4 四大延伸模块（隐形订阅雷达 / 押金借出款台账 / 12月防割肉日历 / 2027预算草稿箱） ====================
  function upgExtKey(suffix) {
    return (upgSandboxMode || upgIsSandboxUrl())
      ? upgSbxKey(suffix)
      : ('finance_upg_' + suffix + '_' + upgSandboxUser());
  }

  function upgExtGet(suffix, fallback) {
    try {
      const raw = localStorage.getItem(upgExtKey(suffix));
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function upgExtSet(suffix, value) {
    try {
      localStorage.setItem(upgExtKey(suffix), JSON.stringify(value));
      if (upgSandboxMode) {
        upgSandboxDirty = true;
        upgUpdateSandboxBanner();
      }
    } catch (e) {
      console.warn('upgExtSet error:', suffix, e);
    }
    return value;
  }

  window.upgJumpToRadar = function () {
    if (typeof switchPage === 'function') switchPage('report');
    setTimeout(() => document.getElementById('upgSubscriptionRadar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  window.upgJumpToReceivables = function () {
    if (typeof switchPage === 'function') switchPage('assets');
    setTimeout(() => document.getElementById('upgReceivablesLedger')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  window.upgJumpToCashflow = function () {
    if (typeof switchPage === 'function') switchPage('assets');
    setTimeout(() => document.getElementById('upgCashflowCalendar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  // -------------------- M4-1：隐形订阅与周期扣费雷达 (#upgSubscriptionRadar) --------------------
  let upgRadarFilter = 'all';

  const UPG_RADAR_RULES = [
    {
      id: 'auto_renew_forgotten', group: 'high_risk', groupLabel: '容易忘关 / 自动续费',
      title: '疑似遗忘或自动续费扣款', scopeYear: 'all',
      match: e => /(忘记取消|没注意|自动续费)/i.test(String(e.item || '')),
      defaultStatus: '待巡检',
      advice: '检查支付宝/微信/应用商店免密支付，关闭不再使用的连续包月或包年授权。'
    },
    {
      id: 'cloud_drive', group: 'high_risk', groupLabel: '容易忘关 / 自动续费',
      title: '网盘 / 云存储订阅', scopeYear: 'all',
      match: e => /(网盘|云盘|icloud|onedrive)/i.test(String(e.item || '')),
      defaultStatus: '待巡检',
      advice: '确认是否多平台重复付费，不常用的网盘及时取消自动续费。'
    },
    {
      id: 'banksms', group: 'telecom_member', groupLabel: '日常通信与会员',
      title: '银行动账短信提醒', scopeYear: 'cur',
      match: e => Number(e.categoryId) === 2 && /短信/i.test(String(e.item || '')),
      defaultStatus: '保留必需',
      advice: '正常必扣的银行动账短信提醒，方便及时核对收支。'
    },
    {
      id: 'multisim', group: 'telecom_member', groupLabel: '日常通信与会员',
      title: '手机话费与随身 WiFi', scopeYear: 'cur',
      match: e => Number(e.categoryId) === 2 && /(话费|电话卡|手机|WiFi|流量)/i.test(String(e.item || '')),
      defaultStatus: '待巡检',
      advice: '定期核查副卡月租与闲置流量卡，注销不再使用的副卡可省下固定月费。'
    },
    {
      id: 'broadband', group: 'telecom_member', groupLabel: '日常通信与会员',
      title: '居家宽带费用', scopeYear: 'cur',
      match: e => /宽带/i.test(String(e.item || '')),
      defaultStatus: '保留必需',
      advice: '居家办公刚需，换房或到期时可按需办理移机或择优续费。'
    },
    {
      id: 'ecom_vip', group: 'telecom_member', groupLabel: '日常通信与会员',
      title: '电商购物会员', scopeYear: 'cur',
      match: e => /(plus|88会员|88vip|山姆会员|电商会员)/i.test(String(e.item || '')),
      defaultStatus: '待巡检',
      advice: '仅保留返利大于年费的电商会员，避免为了凑免邮反而多买。'
    },
    {
      id: 'media_vip', group: 'telecom_member', groupLabel: '日常通信与会员',
      title: '影音 / 工具 / 娱乐会员', scopeYear: 'cur',
      match: e => /(电视|视频|爱奇艺|优酷|腾讯|芒果|B站|会员|VIP|剪辑|剪映|翻译|游戏)/i.test(String(e.item || '')) && !/网盘|云盘/i.test(String(e.item || '')),
      defaultStatus: '待巡检',
      advice: '影音与娱乐会员按需保留主力 1 家，停掉低频续费。'
    },
    {
      id: 'network_tool', group: 'biz_saas', groupLabel: '工作软件 / 工具服务',
      title: '网络代理与基础工具年费', scopeYear: 'cur',
      match: e => /(梯子|代理|VPN|域名|主机)/i.test(String(e.item || '')),
      defaultStatus: '保留必需',
      advice: '保留主力年付方案，避免叠加重复购买备用节点。'
    },
    {
      id: 'llm_ai', group: 'biz_saas', groupLabel: '工作软件 / 工具服务',
      title: 'AI 订阅与算力充值', scopeYear: 'cur',
      match: e => /(claude|gemini|openai|chatgpt|deepseek|智谱|AI|算力|画界)/i.test(String(e.item || '')),
      defaultStatus: '待巡检',
      advice: '按实际在用项目保留主力工具，余额用完前尽量不在多平台提前囤值。'
    },
    {
      id: 'biz_saas', group: 'biz_saas', groupLabel: '工作软件 / 工具服务',
      title: '云服务 / 店铺与效率软件', scopeYear: 'cur',
      match: e => /(云服务器|腾讯云|阿里云|软件|管家|ERP|SaaS|订阅)/i.test(String(e.item || '')),
      defaultStatus: '待巡检',
      advice: '若某项目或店铺已停止运营，记得同步取消关联工具续费。'
    },
    {
      id: 'equip_lease', group: 'biz_saas', groupLabel: '工作软件 / 工具服务',
      title: '设备租赁（含已退租项）', scopeYear: 'cur',
      match: e => /(租电脑|设备租赁|电脑租赁|退租)/i.test(String(e.item || '')),
      defaultStatus: '已取消',
      advice: '定期复核按月租赁的硬件设备，不需要时及时退租可省下持续月租。'
    }
  ];

  function upgScanRadarItems() {
    const allExps = (typeof expenses !== 'undefined' ? expenses : []).slice().sort((a, b) => b.date.localeCompare(a.date));
    const latestYr = allExps.length ? allExps[0].date.slice(0, 4) : localDateString().slice(0, 4);
    const expsCur = allExps.filter(e => e.date && e.date.startsWith(latestYr));
    const activeMonths = Math.max(1, new Set(expsCur.map(e => e.date.slice(0, 7))).size);
    const savedStatuses = upgExtGet('radar', {});
    const usedIdsCur = new Set();
    const usedIdsAll = new Set();

    return UPG_RADAR_RULES.map(rule => {
      const rowsCur = [];
      for (const e of expsCur) {
        const key = String(e.id || `${e.date}|${e.item}|${e.amount}`);
        if (usedIdsCur.has(key)) continue;
        if (rule.match(e)) {
          usedIdsCur.add(key);
          rowsCur.push(e);
        }
      }
      const rowsAll = [];
      for (const e of allExps) {
        const key = String(e.id || `${e.date}|${e.item}|${e.amount}`);
        if (usedIdsAll.has(key)) continue;
        if (rule.match(e)) {
          usedIdsAll.add(key);
          rowsAll.push(e);
        }
      }

      const sumCur = Math.round(upgSumExpensesCents(rowsCur)) / 100;
      const sumAll = Math.round(upgSumExpensesCents(rowsAll)) / 100;
      const monthsHit = new Set(rowsCur.map(e => e.date.slice(0, 7))).size;
      const estAnnual = rowsCur.length > 0
        ? (monthsHit >= 2 ? Math.round((sumCur / activeMonths) * 12) : Math.round(sumCur))
        : (rowsAll.length > 0 ? Math.round(Number(rowsAll[0].amount) || 0) : 0);

      const hasReturn = rule.id === 'equip_lease' && rowsCur.some(e => /退租/i.test(String(e.item || '')));
      const defaultSt = rule.id === 'equip_lease' ? (hasReturn ? '已取消' : '待巡检') : rule.defaultStatus;
      const status = savedStatuses[rule.id] || defaultSt;

      const scopes = new Set(rowsCur.map(e => upgScope(e) === 'business' ? '创业' : '个人'));
      const latestDate = (rowsCur[0] || rowsAll[0])?.date || '—';
      const subDetail = rowsCur.length > 0
        ? `最近 ${latestDate} · ${rowsCur.length} 笔${scopes.size ? ' · ' + Array.from(scopes).join('/') : ''}`
        : (rowsAll.length > 0 ? `历史命中 ${latestDate} ¥${upgMoney(rowsAll[0].amount)}（${latestYr} 暂无新扣费）` : '暂无记录');

      return {
        ...rule,
        latestYr,
        rows26: rowsCur,
        rowsAll,
        count26: rowsCur.length,
        countAll: rowsAll.length,
        sum26: sumCur,
        sumAll,
        estAnnual,
        status,
        subDetail
      };
    }).filter(item => item.countAll > 0);
  }

  window.upgSetRadarStatus = function (ruleId, status) {
    const map = upgExtGet('radar', {});
    map[ruleId] = status;
    upgExtSet('radar', map);
    renderSubscriptionRadar();
    if (typeof showToast === 'function') showToast(`订阅巡检状态已更新为「${status}」（仅存本地）`, 'success');
  };

  window.upgSetRadarFilter = function (filterKey) {
    upgRadarFilter = filterKey;
    renderSubscriptionRadar();
  };

  window.upgOpenRadarDrilldown = function (ruleId) {
    const item = upgScanRadarItems().find(x => x.id === ruleId);
    if (!item) return;
    const rows = item.rowsAll;
    document.getElementById('upgRadarModal')?.remove();
    const m = document.createElement('div');
    m.className = 'modal-overlay';
    m.id = 'upgRadarModal';
    m.innerHTML = `
      <div class="modal" style="max-width:680px; max-height:82vh; display:flex; flex-direction:column;">
        <div class="card-header-flex">
          <h3>📡 ${escapeHtml(item.title)} · 原账明细</h3>
          <button type="button" onclick="document.getElementById('upgRadarModal').remove()" style="background:none;border:none;font-size:20px;cursor:pointer;">✕</button>
        </div>
        <p class="upg-sub" style="margin:6px 0 10px;">${escapeHtml(String(item.latestYr))} 命中 ${item.count26} 笔 ¥${upgMoney(item.sum26)} · 全历史 ${item.countAll} 笔 ¥${upgMoney(item.sumAll)} · ${escapeHtml(item.advice)}</p>
        <div class="rv-table-wrap" style="overflow-y:auto; max-height:56vh;">
          <table class="upg-track-table upg-m4-card-table">
            <thead><tr><th>日期</th><th>摘要</th><th>类目</th><th>有效归属</th><th class="num">金额</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map(e => `
                <tr>
                  <td data-label="日期" style="white-space:nowrap;">${escapeHtml(e.date)}</td>
                  <td data-label="摘要" data-full="1"><strong>${escapeHtml(e.item || '')}</strong></td>
                  <td data-label="类目">${escapeHtml(e.categoryName || '')}</td>
                  <td data-label="有效归属"><span class="upg-tag ${upgScope(e) === 'business' ? 'upg-tag-purple' : 'upg-tag-green'}">${upgScope(e) === 'business' ? '创业' : '个人'}</span></td>
                  <td data-label="金额" class="num"><strong>¥${upgMoney(e.amount)}</strong></td>
                </tr>`).join('') : '<tr><td colspan="5" style="text-align:center;color:#718096;">暂无命中记录</td></tr>'}
            </tbody>
          </table>
        </div>
        <div style="display:flex; justify-content:flex-end; margin-top:12px;">
          <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('upgRadarModal').remove()">关闭</button>
        </div>
      </div>`;
    document.body.appendChild(m);
  };

  function renderSubscriptionRadar() {
    const page = document.getElementById('page-report');
    const reportContent = document.getElementById('reportContent');
    if (!page || !reportContent || typeof expenses === 'undefined') return;

    let box = document.getElementById('upgSubscriptionRadar');
    if (!box) {
      box = document.createElement('section');
      box.id = 'upgSubscriptionRadar';
      reportContent.insertAdjacentElement('afterend', box);
    } else if (reportContent.nextElementSibling !== box) {
      reportContent.insertAdjacentElement('afterend', box);
    }

    const items = upgScanRadarItems();
    const total26Sum = items.reduce((s, x) => s + x.sum26, 0);
    const total26Count = items.reduce((s, x) => s + x.count26, 0);
    const pendingItems = items.filter(x => x.status === '待巡检');
    const pendingAnnual = pendingItems.reduce((s, x) => s + x.estAnnual, 0);
    const cancelledItems = items.filter(x => x.status === '已取消');
    const cancelledAnnual = cancelledItems.reduce((s, x) => s + x.estAnnual, 0);
    const keptItems = items.filter(x => x.status === '保留必需');
    const keptAnnual = keptItems.reduce((s, x) => s + x.estAnnual, 0);

    const visibleItems = items.filter(x => {
      if (upgRadarFilter === 'all') return true;
      if (upgRadarFilter === 'pending') return x.status === '待巡检';
      return x.group === upgRadarFilter;
    });

    const statuses = [
      { key: '待巡检', cls: 'st-warn' },
      { key: '保留必需', cls: 'st-keep' },
      { key: '已取消', cls: 'st-ok' },
      { key: '已忽略', cls: 'st-muted' }
    ];

    box.className = 'upg-m4-panel';
    const highRiskCount = items.filter(x => x.group === 'high_risk').length;
    const telecomCount = items.filter(x => x.group === 'telecom_member').length;
    const bizSaasCount = items.filter(x => x.group === 'biz_saas').length;
    box.innerHTML = `
      <div class="upg-head">
        <div>
          <div class="upg-title">📡 自动续费与周期扣费清单 <span class="upg-tag upg-tag-purple">自动扫描账本</span></div>
          <div class="upg-sub">汇总 ${escapeHtml(String(items[0]?.latestYr || upgCurYear()))} 年的周期扣费、忘记关的自动续费、多卡话费、视频会员和创业软件（巡检状态仅存本地）</div>
        </div>
      </div>

      <div class="upg-m4-pills">
        <div class="upg-pill-card is-purple">
          <div class="upg-pill-label">本年周期扣费合计</div>
          <div class="upg-pill-val">¥${upgMoney(total26Sum)}</div>
          <div class="upg-pill-sub">${items.length} 类 · 共 ${total26Count} 笔（自动扫描账本）</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">待核查项目 (${pendingItems.length}类)</div>
          <div class="upg-pill-val" style="color:#c05621;">¥${upgMoney(pendingAnnual, 0)}/年</div>
          <div class="upg-pill-sub">还没核对的项目全年合计，不等于能省下的钱</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">已取消 / 省下的年费 (${cancelledItems.length}类)</div>
          <div class="upg-pill-val" style="color:#0f6e56;">¥${upgMoney(cancelledAnnual, 0)}/年</div>
          <div class="upg-pill-sub">已终止或手动标为已取消项</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">确认保留的必需项 (${keptItems.length}类)</div>
          <div class="upg-pill-val">¥${upgMoney(keptAnnual, 0)}/年</div>
          <div class="upg-pill-sub">宽带 / 银行短信 / 常用工具等必需服务</div>
        </div>
      </div>

      <div class="upg-m4-filters">
        <button type="button" class="upg-m4-filter-btn ${upgRadarFilter === 'all' ? 'is-active' : ''}" onclick="upgSetRadarFilter('all')">全部 (${items.length})</button>
        <button type="button" class="upg-m4-filter-btn ${upgRadarFilter === 'high_risk' ? 'is-active' : ''}" onclick="upgSetRadarFilter('high_risk')">🔴 容易忘关 (${highRiskCount})</button>
        <button type="button" class="upg-m4-filter-btn ${upgRadarFilter === 'telecom_member' ? 'is-active' : ''}" onclick="upgSetRadarFilter('telecom_member')">📱 通信与会员 (${telecomCount})</button>
        <button type="button" class="upg-m4-filter-btn ${upgRadarFilter === 'biz_saas' ? 'is-active' : ''}" onclick="upgSetRadarFilter('biz_saas')">🚀 创业软件 (${bizSaasCount})</button>
        <button type="button" class="upg-m4-filter-btn ${upgRadarFilter === 'pending' ? 'is-active' : ''}" onclick="upgSetRadarFilter('pending')">⏳ 只看待核查 (${pendingItems.length})</button>
      </div>

      <div class="rv-table-wrap">
        <table class="upg-track-table upg-m4-card-table">
          <thead>
            <tr>
              <th>扣费项目 / 巡检建议</th>
              <th>分组</th>
              <th class="num">${escapeHtml(String(items[0]?.latestYr || upgCurYear()))} 实付</th>
              <th class="num">年化估算</th>
              <th>巡检状态</th>
              <th>明细</th>
            </tr>
          </thead>
          <tbody>
            ${visibleItems.map(item => `
              <tr class="${item.group === 'high_risk' && item.status === '待巡检' ? 'upg-m4-row-warn' : ''}">
                <td data-label="项目" data-full="1">
                  <strong>${escapeHtml(item.title)}</strong>
                  <div class="upg-row-sub">${escapeHtml(item.subDetail)}</div>
                  <div class="upg-row-sub" style="color:#4a5568;">💡 ${escapeHtml(item.advice)}</div>
                </td>
                <td data-label="分组"><span class="upg-tag ${item.group === 'high_risk' ? 'upg-tag-red' : item.group === 'biz_saas' ? 'upg-tag-purple' : 'upg-tag-blue'}">${escapeHtml(item.groupLabel)}</span></td>
                <td data-label="实付" class="num"><div class="upg-m4-val-stack"><strong>¥${upgMoney(item.sum26)}</strong><div class="upg-row-sub">${item.count26} 笔</div></div></td>
                <td data-label="年化估算" class="num"><strong>¥${upgMoney(item.estAnnual, 0)}/年</strong></td>
                <td data-label="巡检状态" data-full="1">
                  <div class="upg-m4-status-group">
                    ${statuses.map(st => `<button type="button" class="upg-m4-status-btn ${st.cls} ${item.status === st.key ? 'is-active' : ''}" onclick="upgSetRadarStatus('${item.id}','${st.key}')">${st.key}</button>`).join('')}
                  </div>
                </td>
                <td data-label="明细"><button type="button" class="upg-drill-btn" onclick="upgOpenRadarDrilldown('${item.id}')">明细 (${item.countAll})</button></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // -------------------- M4-2：待收回押金与借出款台账 (#upgReceivablesLedger) --------------------
  let upgShowReceivableForm = false;

  function upgBuildReceivablesState() {
    const store = upgExtGet('deposits', { overrides: {}, custom: [] });
    const overrides = store.overrides || {};
    const custom = Array.isArray(store.custom) ? store.custom : [];
    const allExps = typeof expenses !== 'undefined' ? expenses : [];
    const allIncs = typeof incomes !== 'undefined' ? incomes : [];
    const curYr = allExps.length ? allExps.map(e => e.date || '').sort().at(-1).slice(0, 4) : localDateString().slice(0, 4);
    const prevYr = String(Number(curYr) - 1);

    const lentAsset = (typeof assets !== 'undefined' ? assets : []).find(a => a.id === 'lent' || a.typeId === 'receivable');
    const lentVal = lentAsset ? Math.max(0, Number(lentAsset.value || 0)) : 0;
    const rentDep = upgInferRentDeposit();

    const depositExpsCur = allExps
      .filter(e => e.date && e.date.startsWith(curYr) && /保证金/i.test(String(e.item || '')))
      .sort((a, b) => b.date.localeCompare(a.date));

    const depositExpsPrev = allExps
      .filter(e => e.date && e.date.startsWith(prevYr) && /保证金/i.test(String(e.item || '')))
      .sort((a, b) => b.date.localeCompare(a.date));

    const recentRefund = allIncs
      .filter(i => i.date && i.date.startsWith(curYr) && /押金|保证金/i.test(String(i.item || '')))
      .sort((a, b) => b.date.localeCompare(a.date))[0] || null;

    const baseSeeds = [];
    if (lentVal > 0) {
      baseSeeds.push({
        id: 'rec_lent',
        date: (lentAsset?.updateTime || localDateString()).slice(0, 10),
        title: `${lentAsset?.name || '借出的钱'}（直连资产借出款）`,
        kind: '借出款',
        amount: lentVal,
        expectedDate: '分期/到期回款',
        note: '收回后优先补充备用金或长期投资，不把借出款当日常可用现金。',
        isCustom: false
      });
    }
    if (rentDep && rentDep.amount > 0) {
      baseSeeds.push({
        id: 'rec_rent_dep',
        date: rentDep.date,
        title: `房租可退押金（按首期 ¥${upgMoney(rentDep.totalPaid, 0)} 差额识别）`,
        kind: '租房押金',
        amount: rentDep.amount,
        expectedDate: rentDep.expectedDate,
        note: '原付款保留在房租支出内，不改写账本总支出；退租时核对收回。',
        isCustom: false
      });
    }
    depositExpsCur.forEach((e, idx) => {
      baseSeeds.push({
        id: 'rec_store_' + (e.id || idx),
        date: e.date,
        title: `${e.item}（保证金备忘）`,
        kind: '店铺保证金',
        amount: Number(e.amount || 0),
        expectedDate: '关店/退保后',
        note: '已计入原账支出，不改写总支出统计；关店或解绑后申请退回原卡。',
        isCustom: false
      });
    });

    const mergedRows = [...baseSeeds, ...custom.map(c => ({ ...c, isCustom: true }))].map(row => {
      const ov = overrides[row.id] || {};
      const status = ov.status || row.status || '待收回';
      const recovered = ov.recovered != null ? Math.min(row.amount, Math.max(0, Number(ov.recovered) || 0)) : (status === '已收回' ? row.amount : 0);
      const expectedDate = ov.expectedDate != null ? ov.expectedDate : row.expectedDate;
      const outstanding = (status === '已收回' || status === '已核销') ? 0 : Math.max(0, Math.round((row.amount - recovered) * 100) / 100);
      return { ...row, status, recovered, expectedDate, outstanding };
    });

    return { rows: mergedRows, depositExpsPrev, recentRefund, curYr, prevYr };
  }

  window.upgUpdateReceivable = function (id, patch) {
    const store = upgExtGet('deposits', { overrides: {}, custom: [] });
    store.overrides = store.overrides || {};
    const state = upgBuildReceivablesState();
    const row = state.rows.find(r => r.id === id);
    const cur = store.overrides[id] || {};
    const next = { ...cur, ...patch };
    if (patch.status === '已收回' && row && (next.recovered == null || next.recovered === 0)) {
      next.recovered = row.amount;
    } else if (patch.status === '待收回' && patch.recovered === undefined && cur.recovered === row?.amount) {
      next.recovered = 0;
    }
    if (patch.recovered != null && row) {
      const rec = Math.max(0, Math.min(row.amount, Number(patch.recovered) || 0));
      next.recovered = rec;
      if (rec >= row.amount && next.status !== '已核销') next.status = '已收回';
      else if (rec < row.amount && next.status === '已收回') next.status = '待收回';
    }
    store.overrides[id] = next;
    upgExtSet('deposits', store);
    renderReceivablesLedger();
  };

  window.upgToggleReceivableForm = function () {
    upgShowReceivableForm = !upgShowReceivableForm;
    renderReceivablesLedger();
  };

  window.upgAddReceivable = function () {
    const date = document.getElementById('upgRecDate')?.value || localDateString();
    const title = (document.getElementById('upgRecTitle')?.value || '').trim();
    const kind = document.getElementById('upgRecKind')?.value || '押金备忘';
    const amount = Math.round((Number(document.getElementById('upgRecAmt')?.value) || 0) * 100) / 100;
    const expectedDate = (document.getElementById('upgRecExpDate')?.value || '').trim() || '待定';
    const note = (document.getElementById('upgRecNote')?.value || '').trim() || '新增应收备忘（仅存本机浏览器，不改写总支出）';
    if (!title || !Number.isFinite(amount) || amount <= 0) {
      if (typeof showToast === 'function') showToast('请填写事项名称和正数金额', 'error');
      return;
    }
    const store = upgExtGet('deposits', { overrides: {}, custom: [] });
    store.custom = Array.isArray(store.custom) ? store.custom : [];
    store.custom.unshift({
      id: 'rec_custom_' + Date.now(),
      date,
      title: cleanText ? cleanText(title, 120) : title,
      kind,
      amount,
      expectedDate,
      note: cleanText ? cleanText(note, 200) : note
    });
    upgExtSet('deposits', store);
    upgShowReceivableForm = false;
    renderReceivablesLedger();
    if (typeof showToast === 'function') showToast(`已新增应收备忘「${title}」¥${upgMoney(amount)}（仅存本地）`, 'success');
  };

  window.upgDeleteCustomReceivable = function (id) {
    const store = upgExtGet('deposits', { overrides: {}, custom: [] });
    store.custom = (store.custom || []).filter(c => c.id !== id);
    if (store.overrides) delete store.overrides[id];
    upgExtSet('deposits', store);
    renderReceivablesLedger();
  };

  function renderReceivablesLedger() {
    const page = document.getElementById('page-assets');
    if (!page || typeof assets === 'undefined') return;

    let box = document.getElementById('upgReceivablesLedger');
    const anchor = page.querySelector('.assets-detail-grid') || document.getElementById('upgRoadmapCard');
    if (!box) {
      box = document.createElement('section');
      box.id = 'upgReceivablesLedger';
      if (anchor) anchor.insertAdjacentElement('afterend', box);
      else page.appendChild(box);
    }

    const { rows, depositExpsPrev, recentRefund, curYr, prevYr } = upgBuildReceivablesState();
    const totalPending = rows.reduce((s, r) => s + r.outstanding, 0);
    const totalRecovered = rows.reduce((s, r) => s + r.recovered, 0);
    const lentRow = rows.find(r => r.id === 'rec_lent');
    const lentAmt = lentRow ? lentRow.outstanding : 0;
    const depositsPending = rows.filter(r => r.id !== 'rec_lent').reduce((s, r) => s + r.outstanding, 0);
    const sumPrev = Math.round(upgSumExpensesCents(depositExpsPrev)) / 100;
    const statuses = [
      { key: '待收回', cls: 'st-warn' },
      { key: '催收中', cls: 'st-danger' },
      { key: '已收回', cls: 'st-ok' },
      { key: '已核销', cls: 'st-muted' }
    ];

    box.className = 'upg-m4-panel';
    box.innerHTML = `
      <div class="upg-head">
        <div>
          <div class="upg-title">🧾 待收回押金与借出款清单 <span class="upg-tag upg-tag-purple">备忘追踪，不改动账本总支出</span></div>
          <div class="upg-sub">自动联动资产里的「借出的钱」、房租押金和账本里的保证金记录，方便记着收回（状态仅存本机）</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" onclick="upgToggleReceivableForm()">${upgShowReceivableForm ? '收起表单' : '+ 新增押金/应收备忘'}</button>
      </div>

      <div class="upg-m4-pills">
        <div class="upg-pill-card is-purple">
          <div class="upg-pill-label">待收回总计</div>
          <div class="upg-pill-val">¥${upgMoney(totalPending)}</div>
          <div class="upg-pill-sub">外借 ¥${upgMoney(lentAmt, 0)} + 押金/保证金 ¥${upgMoney(depositsPending, 0)}</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">借出的钱</div>
          <div class="upg-pill-val">¥${upgMoney(lentAmt)}</div>
          <div class="upg-pill-sub">收回后优先存进长期资产或备用金</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">房租押金 ＋ 保证金</div>
          <div class="upg-pill-val">¥${upgMoney(depositsPending)}</div>
          <div class="upg-pill-sub">共 ${rows.filter(r => r.id !== 'rec_lent').length} 项待核对押金/保证金</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">已收回 / 已核销金额</div>
          <div class="upg-pill-val" style="color:#0f6e56;">¥${upgMoney(totalRecovered)}</div>
          <div class="upg-pill-sub">${recentRefund ? `已入账退款：${escapeHtml(recentRefund.date.slice(5))} +¥${upgMoney(recentRefund.amount)}` : '收回后可在下表登记金额'}</div>
        </div>
      </div>

      ${upgShowReceivableForm ? `
        <div class="upg-m4-form-box">
          <div style="font-size:14px; font-weight:700; margin-bottom:10px; color:#2d3748;">➕ 新增待收回押金 / 应收备忘（不写入支出流水）</div>
          <div class="upg-m4-sim-grid">
            <div class="upg-m4-field"><label>发生日期</label><input id="upgRecDate" type="date" class="upg-m4-input" value="${localDateString()}" /></div>
            <div class="upg-m4-field"><label>事项名称</label><input id="upgRecTitle" type="text" class="upg-m4-input" placeholder="如：新租押金 / 客户待结款" /></div>
            <div class="upg-m4-field"><label>类型</label>
              <select id="upgRecKind" class="upg-m4-input">
                <option value="租房押金">租房押金</option>
                <option value="店铺保证金">店铺保证金</option>
                <option value="借出款">借出款</option>
                <option value="其他应收">其他应收</option>
              </select>
            </div>
            <div class="upg-m4-field"><label>应收金额（元）</label><input id="upgRecAmt" type="number" step="0.01" min="0" class="upg-m4-input" placeholder="500" /></div>
            <div class="upg-m4-field"><label>预计收回时间</label><input id="upgRecExpDate" type="text" class="upg-m4-input" placeholder="如：退租时 / 具体日期" /></div>
            <div class="upg-m4-field"><label>备忘说明</label><input id="upgRecNote" type="text" class="upg-m4-input" placeholder="回收路径或备注" /></div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:10px;">
            <button type="button" class="btn btn-outline btn-sm" onclick="upgToggleReceivableForm()">取消</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="upgAddReceivable()">保存备忘</button>
          </div>
        </div>` : ''}

      <div class="rv-table-wrap">
        <table class="upg-track-table upg-m4-card-table">
          <thead>
            <tr>
              <th>事项 / 规则备忘</th>
              <th>类型</th>
              <th class="num">应收金额</th>
              <th class="num">已收回 (可改)</th>
              <th class="num">待收余额</th>
              <th>预计收回</th>
              <th>状态跟进</th>
            </tr>
          </thead>
          <tbody>
            ${rows.length ? rows.map(r => `
              <tr class="${r.status === '催收中' ? 'upg-m4-row-warn' : ''}">
                <td data-label="事项" data-full="1">
                  <strong>${escapeHtml(r.title)}</strong>
                  <div class="upg-row-sub">${escapeHtml(r.date)} · ${escapeHtml(r.note)}</div>
                </td>
                <td data-label="类型"><span class="upg-tag ${r.kind === '借出款' ? 'upg-tag-purple' : r.kind === '租房押金' ? 'upg-tag-blue' : 'upg-tag-orange'}">${escapeHtml(r.kind)}</span></td>
                <td data-label="应收金额" class="num"><strong>¥${upgMoney(r.amount)}</strong></td>
                <td data-label="已收回" class="num">
                  <input type="number" step="0.01" min="0" max="${r.amount}" class="upg-m4-input-sm" value="${r.recovered}" onchange="upgUpdateReceivable('${escapeHtml(r.id)}', { recovered: this.value })" aria-label="已收回金额" />
                </td>
                <td data-label="待收余额" class="num"><strong style="color:${r.outstanding > 0 ? '#5a67d8' : '#0f6e56'};">¥${upgMoney(r.outstanding)}</strong></td>
                <td data-label="预计收回"><span style="font-size:12px;">${escapeHtml(r.expectedDate || '待定')}</span></td>
                <td data-label="状态跟进" data-full="1">
                  <div class="upg-m4-status-group">
                    ${statuses.map(st => `<button type="button" class="upg-m4-status-btn ${st.cls} ${r.status === st.key ? 'is-active' : ''}" onclick="upgUpdateReceivable('${escapeHtml(r.id)}', { status: '${st.key}' })">${st.key}</button>`).join('')}
                    ${r.isCustom ? `<button type="button" class="upg-m4-status-btn st-danger" onclick="upgDeleteCustomReceivable('${escapeHtml(r.id)}')">删除</button>` : ''}
                  </div>
                </td>
              </tr>`).join('') : '<tr><td colspan="7" style="text-align:center;color:#718096;">暂无待收回押金或借出款记录，可点右上角新增备忘</td></tr>'}
          </tbody>
        </table>
      </div>

      ${(depositExpsPrev.length > 0 || recentRefund) ? `
      <details class="upg-native-details" style="margin-top:12px;">
        <summary>📜 历史备忘参考（${escapeHtml(prevYr)}保证金 ¥${upgMoney(sumPrev)}${recentRefund ? ` · ${escapeHtml(curYr)}已退押金 ¥${upgMoney(recentRefund.amount)}` : ''}）</summary>
        <div style="margin-top:10px; font-size:14px; color:#4a5568; line-height:1.6;">
          ${recentRefund ? `<div>✅ <strong>已收回参照</strong>：${escapeHtml(recentRefund.date)} ${escapeHtml(recentRefund.item)} +¥${upgMoney(recentRefund.amount)}（已入收入账本）。</div>` : ''}
          ${depositExpsPrev.length ? `<div style="margin-top:6px;">📁 <strong>${escapeHtml(prevYr)} 历史保证金（已计入历史支出）</strong>：合计 ${depositExpsPrev.length} 笔 <strong>¥${upgMoney(sumPrev)}</strong></div>
          <ul class="upg-action-list" style="margin-top:6px;">
            ${depositExpsPrev.map(e => `<li>${escapeHtml(e.date)} · ${escapeHtml(e.item)} · ¥${upgMoney(e.amount)}</li>`).join('')}
          </ul>` : ''}
        </div>
      </details>` : ''}
    `;
  }

  // -------------------- M4-3：未来 12 个月大额现金流日历 (#upgCashflowCalendar) --------------------
  // 最近一次社保实际扣款；当年预算填了每月社保就用预算
  function upgSocialForYear(year) {
    const { cats } = upgBudgetForYear(year);
    const c = cats.find(x => Number(x.id) === 24);
    if (c && c.monthly != null && Number(c.monthly) > 0) return Number(c.monthly);
    const rows = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && Number(e.categoryId) === 24 && upgScope(e) === 'personal' && Number(e.amount) > 0)
      .sort((m, n) => n.date.localeCompare(m.date));
    if (!rows.length) return 0;
    const ym = rows[0].date.slice(0, 7);
    return Math.round(upgSumExpensesCents(rows.filter(e => e.date.startsWith(ym)))) / 100;
  }

  const upgIsBroadband = e => Number(e.categoryId) === 2 && /宽带/i.test(String(e.item || '')) && Number(e.amount) >= 300;

  // 基础开销（按预算）：日常+弹性、创业购置、水电通信。宽带年费、保险、房租、社保单独列在当月，不重复算
  function upgBudgetBurn(year) {
    const { cats } = upgBudgetForYear(year);
    const since = upgAddMonthsDate(localDateString(), -12);
    const broadband = (typeof expenses !== 'undefined' ? expenses : [])
      .filter(e => e.date && e.date >= since && upgIsBroadband(e)).reduce((t, e) => t + Number(e.amount), 0);
    const yearly = cats.reduce((t, c) => {
      const id = Number(c.id);
      if (upgIsVarCat(c) || id === 22) return t + (Number(c.yearly) || 0);
      if (id === 2) return t + Math.max(0, (Number(c.yearly) || 0) - broadband);
      return t;
    }, 0);
    return Math.round(yearly / 12);
  }

  // 基础开销（按实际）：最近 12 个完整月份的中位数，避免被个别大额月份带偏
  function upgActualBurn() {
    const cur = localDateString().slice(0, 7);
    const from = upgAddMonthsDate(cur + '-01', -12).slice(0, 7);
    const by = {};
    for (const e of (typeof expenses !== 'undefined' ? expenses : [])) {
      const ym = String(e.date || '').slice(0, 7);
      if (ym < from || ym >= cur) continue;
      by[ym] = by[ym] || 0;
      if ([1, 3, 4, 5, 23, 24].includes(Number(e.categoryId)) || upgIsBroadband(e)) continue;
      by[ym] += Number(e.amount) || 0;
    }
    return Math.round(upgMedian(Object.values(by)));
  }

  function upgDefaultCashflowSim() {
    const rentInfo = upgInferNextRent();
    const nextYear = Number(upgAddMonthsDate(localDateString(), 6).slice(0, 4));
    const { cats } = upgBudgetForYear(nextYear);
    const rentCat = cats.find(c => Number(c.id) === 1);
    const planned = rentCat && rentCat.monthly != null ? Number(rentCat.monthly) : 0;
    return {
      simVersion: 3,
      monthlyIncome: 0,
      burnBasis: upgIsSplitBudget(cats) ? 'budget' : 'actual',
      livingBurn: null,
      newRentMonthly: planned > 0 ? planned : (rentInfo.hasRent && rentInfo.monthlyEst > 0 ? Math.round(rentInfo.monthlyEst) : 4000),
      includeOldDeposit: true,
      includeLargestMidIns: true,
      lentRecovery: 0
    };
  }

  function upgGetCashflowSim() {
    const def = upgDefaultCashflowSim();
    const saved = upgExtGet('cashflow_sim', null);
    if (!saved || typeof saved !== 'object') return def;
    if (Number(saved.simVersion || 0) < 3) {
      // 旧版把 6000 / 6500 / 8700 这类默认值存了下来，换成新的自动估算；自己填过的金额保留
      const old = Math.round(Number(saved.livingBurn) || 0);
      const isOldDefault = old <= 0 || [6000, 6500, 8700].includes(old);
      const { livingBurn, ...rest } = saved;
      return { ...def, ...rest, simVersion: 3, burnBasis: isOldDefault ? def.burnBasis : 'custom', livingBurn: isOldDefault ? null : old };
    }
    return { ...def, ...saved };
  }

  function upgBurnForYear(sim, year) {
    if (sim.burnBasis === 'custom' && Number(sim.livingBurn) > 0) return Number(sim.livingBurn);
    if (sim.burnBasis === 'actual') return upgActualBurn() || upgBudgetBurn(year);
    return upgBudgetBurn(year);
  }

  // 登记余额那天之后又花的、又进的，从余额里扣掉或加上，得到现在大概还有多少
  function upgCashNow(total) {
    const times = (typeof assets !== 'undefined' ? assets : [])
      .filter(a => (a.typeId === 'liquid' || upgIsMoneyMarketAsset(a)) && a.updateTime)
      .map(a => { const d = new Date(a.updateTime); return Number.isNaN(d.getTime()) ? '' : localDateString(d); })
      .filter(Boolean).sort();
    const regDate = times[times.length - 1] || '';
    if (!regDate) return { regDate: '', spent: 0, got: 0, now: total };
    const today = localDateString();
    const within = e => e.date && e.date > regDate && e.date <= today;
    const spent = Math.round(upgSumExpensesCents((typeof expenses !== 'undefined' ? expenses : []).filter(within))) / 100;
    const got = Math.round(upgSumExpensesCents((typeof incomes !== 'undefined' ? incomes : []).filter(within))) / 100;
    return { regDate, spent, got, now: Math.round((total - spent + got) * 100) / 100 };
  }

  const UPG_CASH_SAFE = 30000; // 和首页、复盘页用同一条线

  function upgComputeCashflow12M(sim) {
    const allAssets = typeof assets !== 'undefined' ? assets : [];
    const allExps = typeof expenses !== 'undefined' ? expenses : [];
    const liq = upgGetLiquidStats();
    const bank = liq.bank;
    const mmf = liq.mmf;
    const cashNow = upgCashNow(liq.total);
    const startCash = cashNow.now;
    const investAsset = upgPrimaryInvestAsset();
    const investVal = investAsset ? Number(investAsset.value || 0) : 0;
    const investName = investAsset?.name || '长期投资底仓';
    const lentAsset = allAssets.find(a => a.id === 'lent' || a.typeId === 'receivable');
    const lentMax = lentAsset ? Math.max(0, Math.round(Number(lentAsset.value) || 0)) : 50000;

    const nextRent = upgInferNextRent();
    const rentDep = upgInferRentDeposit();
    const rentM = Math.max(0, Number(sim.newRentMonthly) || (nextRent.monthlyEst || 4000));
    const inc = Math.max(0, Number(sim.monthlyIncome) || 0);
    const lentRec = Math.max(0, Number(sim.lentRecovery ?? sim.lentRecoveryMar) || 0);
    const includeDep = sim.includeOldDeposit !== false && sim.includeOldDepositMar !== false;
    const includeMidIns = sim.includeLargestMidIns !== false && sim.includeMidInsFeb !== false;

    const todayStr = localDateString();
    const startYear = Number(todayStr.slice(0, 4));
    const startMonth = Number(todayStr.slice(5, 7));
    const oneYrAgo = upgAddMonthsDate(todayStr, -12);

    // 从最近 12 个月已登录账单动态推导年度固定续费节点（基础/中端保险、代账费、宽带年费）
    const annualRigidMap = {};
    const midInsRows = allExps
      .filter(e => e.date && e.date >= oneYrAgo && Number(e.categoryId) === 5 && Number(e.amount) > 0)
      .sort((a, b) => Number(b.amount) - Number(a.amount));
    const largestMidIns = midInsRows[0] || null;

    const addNode = (ym, label, amount) => {
      if (!annualRigidMap[ym]) annualRigidMap[ym] = [];
      annualRigidMap[ym].push({ t: label, a: Math.round(amount * 100) / 100 });
    };

    const annualCandidates = allExps.filter(e => {
      if (!e.date || e.date < oneYrAgo) return false;
      const cid = Number(e.categoryId);
      if (cid === 4 || cid === 5 || cid === 3) return Number(e.amount) >= 100;
      if (upgIsBroadband(e)) return true;
      return false;
    });
    for (const e of annualCandidates) {
      const nextDt = upgAddMonthsDate(e.date, 12);
      const nextYM = nextDt.slice(0, 7);
      if (largestMidIns && e.id === largestMidIns.id && !includeMidIns) continue;
      const cid = Number(e.categoryId);
      const lbl = cid === 5 ? `${nextDt.slice(5)} 中端保险续期`
        : cid === 4 ? `${nextDt.slice(5)} 基础保险续期`
          : cid === 3 ? `${nextDt.slice(5)} 公司代账费`
            : `${nextDt.slice(5)} 宽带年费`;
      addNode(nextYM, lbl, -Math.abs(Number(e.amount) || 0));
    }

    // 动态推算未来 12 个月每月的房租与社保节点
    const cadence = nextRent.hasRent ? nextRent.cadenceMonths : 3;
    const rentMonths = new Set();
    if (nextRent.hasRent && nextRent.date) {
      let cursor = nextRent.date;
      for (let k = 0; k < 14; k++) {
        rentMonths.add(cursor.slice(0, 7));
        cursor = upgAddMonthsDate(cursor, cadence);
      }
    }
    const depYM = rentDep ? rentDep.expectedDate.slice(0, 7) : '';

    const specs = Array.from({ length: 12 }, (_, idx) => {
      const d = new Date(startYear, startMonth - 1 + idx, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = `${String(d.getMonth() + 1).padStart(2, '0')}月`;
      const nodes = [];
      if (nextRent.hasRent && rentMonths.has(ym)) {
        if (idx === 0 && nextRent.date.slice(0, 7) === ym) {
          nodes.push({ t: `${nextRent.date.slice(5)} 本期房租`, a: -nextRent.amount });
        } else {
          const isRenewMonth = depYM && ym === depYM;
          if (isRenewMonth) {
            nodes.push({ t: `续租/换房季付(¥${upgMoney(rentM, 0)}/月)`, a: -(rentM * cadence) });
          } else {
            nodes.push({ t: `${cadence >= 3 ? '季度房租' : '月度房租'}(¥${upgMoney(rentM, 0)}×${cadence})`, a: -(rentM * cadence) });
          }
        }
      }
      if (depYM && ym === depYM && includeDep && rentDep) {
        nodes.push({ t: '退旧房租押金', a: rentDep.amount });
      }
      if (lentRec > 0 && ((depYM && ym === depYM) || (!depYM && idx === 3))) {
        nodes.push({ t: '收回部分借出款', a: lentRec });
      }
      if (annualRigidMap[ym]) {
        nodes.push(...annualRigidMap[ym]);
      }
      const soc = upgSocialForYear(d.getFullYear());
      const socPaid = allExps.some(e => e.date && e.date.startsWith(ym) && Number(e.categoryId) === 24);
      if (soc > 0 && !socPaid) {
        nodes.push({ t: `${label}社保`, a: -soc });
      }
      return { ym, label, nodes };
    });

    // 本月已经过去的日子不再重复扣
    const daysInMonth = new Date(startYear, startMonth, 0).getDate();
    const firstShare = Math.round(((daysInMonth - Number(todayStr.slice(8, 10))) / daysInMonth) * 1000) / 1000;

    let cur = startCash;
    let curZero = startCash;
    const rows = specs.map((sp, idx) => {
      const rigidNet = Math.round(sp.nodes.reduce((s, n) => s + n.a, 0) * 100) / 100;
      const open = cur;
      const share = idx === 0 ? firstShare : 1;
      const burn = Math.round(upgBurnForYear(sim, Number(sp.ym.slice(0, 4))) * share);
      const incM = Math.round(inc * share);
      const end = Math.round((open + incM - burn + rigidNet) * 100) / 100;
      const endAtZero = Math.round((curZero - burn + rigidNet) * 100) / 100;
      cur = end;
      curZero = endAtZero;
      const alert = end < 0
        ? { cls: 'upg-tag-red', rowCls: 'upg-m4-row-danger', barCls: 'is-red', text: '🔴 现金不足' }
        : end < UPG_CASH_SAFE
          ? { cls: 'upg-tag-orange', rowCls: 'upg-m4-row-warn', barCls: 'is-warn', text: '🟠 偏紧 <¥3万' }
          : { cls: 'upg-tag-green', rowCls: '', barCls: 'is-ok', text: '🟢 够用' };
      return { ...sp, idx, open, inc: incM, burn, rigidNet, end, endAtZero, alert };
    });

    const firstRed = rows.find(r => r.end < 0) || null;
    const firstRedAtZero = rows.find(r => r.endAtZero < 0) || null;
    const minIncomeFirstDip = firstRedAtZero ? Math.ceil(-firstRedAtZero.endAtZero / Math.max(0.1, firstRedAtZero.idx + firstShare)) : 0;
    const minIncomeFullYear = Math.ceil(Math.max(0, ...rows.map((r, i) => -r.endAtZero / Math.max(0.1, i + firstShare))));
    const lowest = rows.reduce((m, r) => (r.end < m.end ? r : m), rows[0]);

    return {
      bank, mmf, mmfName: liq.mmfName, startCash, cashNow, lowest,
      nextRent, rentDep, largestMidIns, lentMax,
      afterNextRent: Math.round((startCash - (nextRent.hasRent ? nextRent.amount : 0)) * 100) / 100,
      investVal, investName, rows, firstRed, firstRedAtZero, minIncomeFirstDip, minIncomeFullYear
    };
  }

  window.upgUpdateCashflowSim = function (patch) {
    const next = { ...upgGetCashflowSim(), ...patch, simVersion: 3 };
    if ('livingBurn' in patch) next.burnBasis = 'custom';
    upgExtSet('cashflow_sim', next);
    renderCashflowCalendar();
  };

  window.upgSetBurnBasis = function (basis) {
    upgExtSet('cashflow_sim', { ...upgGetCashflowSim(), burnBasis: basis === 'actual' ? 'actual' : 'budget', livingBurn: null, simVersion: 3 });
    renderCashflowCalendar();
  };

  window.upgResetCashflowSim = function () {
    upgExtSet('cashflow_sim', null);
    renderCashflowCalendar();
  };

  function renderCashflowCalendar() {
    const page = document.getElementById('page-assets');
    if (!page || typeof assets === 'undefined') return;

    let box = document.getElementById('upgCashflowCalendar');
    const anchor = document.getElementById('upgReceivablesLedger') || page.querySelector('.assets-detail-grid');
    if (!box) {
      box = document.createElement('section');
      box.id = 'upgCashflowCalendar';
      if (anchor) anchor.insertAdjacentElement('afterend', box);
      else page.appendChild(box);
    }

    const sim = upgGetCashflowSim();
    const calc = upgComputeCashflow12M(sim);
    const fullBurns = calc.rows.slice(1).map(r => r.burn);
    const burnAvg = Math.round(fullBurns.reduce((t, v) => t + v, 0) / Math.max(1, fullBurns.length));
    const basisText = sim.burnBasis === 'custom' ? '自己填的金额' : sim.burnBasis === 'actual' ? '最近 12 个月实际的中间水平' : '按年度预算';
    const maxAbs = Math.max(calc.startCash, ...calc.rows.map(r => Math.abs(r.end)), 1);
    const rangeLabel = calc.rows.length ? `${calc.rows[0].ym} ~ ${calc.rows[calc.rows.length - 1].ym}` : '未来 12 个月';
    const firstDipSub = calc.firstRedAtZero
      ? `过 ${Number(calc.firstRedAtZero.ym.slice(5))} 月需月入 ≥¥${upgMoney(calc.minIncomeFirstDip, 0)} · 稳过全年需 ≥¥${upgMoney(calc.minIncomeFullYear, 0)}/月`
      : '按当前参数全年现金都够用，不用动基金';
    const includeDepChecked = sim.includeOldDeposit !== false && sim.includeOldDepositMar !== false;
    const includeMidChecked = sim.includeLargestMidIns !== false && sim.includeMidInsFeb !== false;
    const lentValSim = Number(sim.lentRecovery ?? sim.lentRecoveryMar) || 0;

    box.className = 'upg-m4-panel';
    box.innerHTML = `
      <div class="upg-head">
        <div>
          <div class="upg-title">📅 未来 12 个月大额现金流日历（${escapeHtml(rangeLabel)}） <span class="upg-tag upg-tag-purple">按历史固定支出自动推算</span></div>
          <div class="upg-sub">算法：月末现金 = 月初现金 + 预计新进账 − 基础开销（吃住行、水电话费、礼物旅行、创业）− 当月房租、保险、社保等固定支出。本月只算剩下的日子。</div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn ${sim.burnBasis === 'budget' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="upgSetBurnBasis('budget')">按预算估</button>
          <button type="button" class="btn ${sim.burnBasis === 'actual' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="upgSetBurnBasis('actual')">按实际花销估</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="upgResetCashflowSim()">↺ 恢复默认试算</button>
        </div>
      </div>

      <div class="upg-m4-pills">
        <div class="upg-pill-card is-purple">
          <div class="upg-pill-label">现在大概还有（流动资金）</div>
          <div class="upg-pill-val">${upgFmtCurrency(calc.startCash)}</div>
          <div class="upg-pill-sub">${calc.cashNow.regDate ? `${escapeHtml(calc.cashNow.regDate.slice(5))} 登记 ¥${upgMoney(calc.bank + calc.mmf, 0)}，之后花了 ¥${upgMoney(calc.cashNow.spent, 0)}${calc.cashNow.got > 0 ? `、进账 ¥${upgMoney(calc.cashNow.got, 0)}` : ''}` : `活期 ¥${upgMoney(calc.bank, 0)}`}${calc.nextRent.hasRent ? ` · 下期房租后余 ¥${upgMoney(calc.afterNextRent, 0)}` : ''}</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">🔒 ${escapeHtml(calc.investName)}</div>
          <div class="upg-pill-val">¥${upgMoney(calc.investVal)}</div>
          <div class="upg-pill-sub">长期投资底仓 · 尽量不因房租/保费临时卖出</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">最早出现现金缺口的月份</div>
          <div class="upg-pill-val" style="color:${calc.firstRed ? '#c53030' : '#0f6e56'};">${calc.firstRed ? `${calc.firstRed.ym} (${upgFmtCurrency(calc.firstRed.end)})` : '全年够用'}</div>
          <div class="upg-pill-sub">${calc.firstRed ? '按当前参数，这个月现金会不够用' : '按当前参数，全年现金都够周转'}</div>
        </div>
        <div class="upg-pill-card">
          <div class="upg-pill-label">不动底仓所需最低月进账</div>
          <div class="upg-pill-val" style="color:#5a67d8;">¥${upgMoney(calc.minIncomeFullYear, 0)}/月</div>
          <div class="upg-pill-sub">${firstDipSub}</div>
        </div>
      </div>

      <div class="upg-m4-notice ${calc.firstRed ? 'is-danger' : 'is-ok'}">
        ${calc.firstRed
          ? `⚠️ <strong>现金提醒</strong>：按目前试算（每月进账 ¥${upgMoney(sim.monthlyIncome, 0)}、基础开销 ¥${upgMoney(burnAvg, 0)}/月、预估月租 ¥${upgMoney(sim.newRentMonthly, 0)}），流动资金会在 <strong>${calc.firstRed.ym}</strong> 降到 <strong>${upgFmtCurrency(calc.firstRed.end)}</strong>。只要月均新进账达到 <strong>¥${upgMoney(calc.minIncomeFullYear, 0)}</strong>（或收回部分借出款/调整大额支出），全年就不用动长期投资。`
          : calc.lowest.end < UPG_CASH_SAFE
            ? `🟠 <strong>全年够付，但会偏紧</strong>：最少的时候是 <strong>${calc.lowest.ym}</strong>，只剩 <strong>${upgFmtCurrency(calc.lowest.end)}</strong>，低于 3 万的备用线。`
            : `✅ <strong>现金够用</strong>：按当前试算，未来 12 个月手头现金都在 3 万以上，不用为了付房租或保费临时卖出长期投资。`}
      </div>

      <div class="upg-m4-sim-grid">
        <div class="upg-m4-field">
          <label>预计每月新进账（元/月）：<strong>¥${upgMoney(sim.monthlyIncome, 0)}</strong></label>
          <input type="range" min="0" max="35000" step="500" value="${sim.monthlyIncome}" oninput="upgUpdateCashflowSim({ monthlyIncome: Number(this.value) })" />
          <input type="number" min="0" max="200000" step="100" class="upg-m4-input" value="${sim.monthlyIncome}" onchange="upgUpdateCashflowSim({ monthlyIncome: Number(this.value) || 0 })" />
        </div>
        <div class="upg-m4-field">
          <label>每月基础开销（元/月）：<strong>¥${upgMoney(burnAvg, 0)}</strong>（${basisText}）</label>
          <input type="range" min="2000" max="20000" step="100" value="${burnAvg}" oninput="upgUpdateCashflowSim({ livingBurn: Number(this.value) })" />
          <input type="number" min="0" max="50000" step="100" class="upg-m4-input" value="${burnAvg}" onchange="upgUpdateCashflowSim({ livingBurn: Number(this.value) || 0 })" />
        </div>
        <div class="upg-m4-field">
          <label>换房后预估月租（试算用，元/月）：<strong>¥${upgMoney(sim.newRentMonthly, 0)}</strong>（季付 ¥${upgMoney(sim.newRentMonthly * 3, 0)}）</label>
          <input type="range" min="2000" max="8000" step="100" value="${sim.newRentMonthly}" oninput="upgUpdateCashflowSim({ newRentMonthly: Number(this.value) })" />
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            ${[3500, 4000, 4500, 6000].map(r => `<button type="button" class="upg-m4-status-btn st-keep ${Number(sim.newRentMonthly) === r ? 'is-active' : ''}" onclick="upgUpdateCashflowSim({ newRentMonthly: ${r} })">¥${r}</button>`).join('')}
          </div>
        </div>
        <div class="upg-m4-field">
          <label>预计收回部分借出款补位（元）</label>
          <input type="number" min="0" max="${calc.lentMax}" step="1000" class="upg-m4-input" value="${lentValSim}" onchange="upgUpdateCashflowSim({ lentRecovery: Math.max(0, Number(this.value) || 0) })" />
        </div>
        ${(calc.rentDep || calc.largestMidIns) ? `
        <div class="upg-m4-field" style="justify-content:center;">
          ${calc.rentDep ? `
          <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
            <input type="checkbox" ${includeDepChecked ? 'checked' : ''} onchange="upgUpdateCashflowSim({ includeOldDeposit: this.checked })" />
            计入 ${escapeHtml(calc.rentDep.expectedDate.slice(0, 7))} 旧押金退回 +¥${upgMoney(calc.rentDep.amount, 0)}
          </label>` : ''}
          ${calc.largestMidIns ? `
          <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
            <input type="checkbox" ${includeMidChecked ? 'checked' : ''} onchange="upgUpdateCashflowSim({ includeLargestMidIns: this.checked })" />
            计入 ${escapeHtml(upgAddMonthsDate(calc.largestMidIns.date, 12).slice(0, 7))} 中端保险续缴 −¥${upgMoney(calc.largestMidIns.amount, 0)}
          </label>` : ''}
        </div>` : ''}
      </div>

      <!-- 12 个月水位条形直观图 -->
      <div class="upg-m4-waterfall-strip" aria-label="12个月流动水位趋势">
        ${calc.rows.map(r => {
          const hPct = Math.max(8, Math.min(100, Math.round((Math.abs(r.end) / maxAbs) * 100)));
          return `
            <div class="upg-m4-wf-col" title="${r.ym}: 结余 ${upgFmtCurrency(r.end)}">
              <div class="upg-m4-wf-track"><div class="upg-m4-wf-bar ${r.alert.barCls}" style="height:${hPct}%"></div></div>
              <div class="upg-m4-wf-lbl">${escapeHtml(r.label)}</div>
            </div>`;
        }).join('')}
      </div>

      <div class="rv-table-wrap">
        <table class="upg-track-table upg-m4-card-table upg-cashflow-table">
          <thead>
            <tr>
              <th>月份</th>
              <th class="num">期初流动现金</th>
              <th class="num">预计新进账</th>
              <th class="num">基础生活扣除</th>
              <th>当月大额刚性节点</th>
              <th class="num">刚性净额</th>
              <th class="num">月末结余</th>
              <th>警戒状态</th>
            </tr>
          </thead>
          <tbody>
            ${calc.rows.map(r => `
              <tr class="${r.alert.rowCls}">
                <td data-label="月份"><strong>${escapeHtml(r.ym)}</strong></td>
                <td data-label="期初现金" class="num">${upgFmtCurrency(r.open)}</td>
                <td data-label="预计进账" class="num" style="color:#0f6e56;">+¥${upgMoney(r.inc)}</td>
                <td data-label="基础生活" class="num">−¥${upgMoney(r.burn)}</td>
                <td data-label="刚性节点" data-full="1">
                  ${r.nodes.length ? r.nodes.map(n => `<span class="upg-tag ${n.a >= 0 ? 'upg-tag-green' : 'upg-tag-purple'}" style="margin:2px 4px 2px 0;">${escapeHtml(n.t)} ${n.a >= 0 ? '+' : '−'}¥${upgMoney(Math.abs(n.a), n.a % 1 === 0 ? 0 : 2)}</span>`).join('') : '<span class="upg-sub">无特殊节点</span>'}
                </td>
                <td data-label="刚性净额" class="num">${r.rigidNet >= 0 ? '+' : '−'}¥${upgMoney(Math.abs(r.rigidNet))}</td>
                <td data-label="月末结余" class="num"><strong style="color:${r.end < 0 ? '#c53030' : r.end < UPG_CASH_SAFE ? '#c05621' : '#0f6e56'};">${upgFmtCurrency(r.end)}</strong></td>
                <td data-label="警戒状态"><span class="upg-tag ${r.alert.cls}">${r.alert.text}</span></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // -------------------- 年度预算编辑（每月金额 × 12 + 每年固定金额 · #upgBudget2027Builder） --------------------
  window.upgToggle2027DraftBox = function (isOpen) {
    upg2027DraftOpen = !!isOpen;
  };
  const UPG_PLAN_RIGID_IDS = [1, 2, 24, 5, 4, 23];
  const UPG_PLAN_LIVING_IDS = [6, 9, 7, 11, 17, 16, 19, 12, 14, 13, 15, 10, 20, 21, 8, 18];
  const UPG_PLAN_BIZ_IDS = [3, 22];
  // 一年只付几次的类目，沿用旧预算时放在「每年固定」
  const UPG_PLAN_YEARLY_IDS = [3, 4, 5, 8, 10, 12, 13, 14, 15, 16, 17, 18, 19];
  const upgCents2 = v => Math.round((Number(v) || 0) * 100) / 100;

  // 10 月起编辑下一年的预算，其余月份编辑当年
  function upgPlanYear() {
    const t = localDateString();
    return Number(t.slice(0, 4)) + (Number(t.slice(5, 7)) >= 10 ? 1 : 0);
  }

  function upgPlanFromCats(cats) {
    const items = {};
    for (const c of cats) {
      const yearly = upgCents2(c.yearly);
      const n = String(c.note || '').trim();
      if (c.monthly != null) {
        const sp = upgCatSplit(c);
        items[String(c.id)] = { m: upgCents2(sp.monthly), f: sp.fixed, n };
      } else if (UPG_PLAN_YEARLY_IDS.includes(Number(c.id))) {
        items[String(c.id)] = { m: 0, f: yearly, n };
      } else {
        const m = Math.floor(yearly / 12);
        items[String(c.id)] = { m, f: upgCents2(yearly - m * 12), n };
      }
    }
    return items;
  }

  function upgDefault2027Draft() {
    const year = upgPlanYear();
    const saved = typeof rvState === 'function' ? rvState().budgetYears?.[String(year)] : null;
    const items = upgPlanFromCats(saved ? saved.current : upgBudgetForYear(year - 1).cats);
    if (!saved && !(items['24']?.m > 0 || items['24']?.f > 0)) {
      const soc = upgSocialForYear(year - 1);
      if (soc > 0) items['24'] = { m: soc, f: 0, n: '' };
    }
    return { preset: saved ? 'saved' : 'base', items };
  }

  const upgDraftKey = () => 'budget_draft_' + upgPlanYear();

  function upgGet2027Draft() {
    const def = upgDefault2027Draft();
    const saved = upgExtGet(upgDraftKey(), null);
    if (!saved || typeof saved.items !== 'object') return def;
    const merged = { ...def.items };
    for (const [k, v] of Object.entries(saved.items)) {
      merged[k] = { m: 0, f: 0, n: '', ...(def.items[k] || {}), ...(v || {}) };
    }
    return { preset: saved.preset || 'custom', items: merged };
  }

  window.upgApply2027Preset = function (presetKey) {
    const base = upgDefault2027Draft();
    if (presetKey === 'reset') {
      upgExtSet(upgDraftKey(), null);
      renderBudget2027Builder();
      return;
    }
    const rate = presetKey === 'tight15' ? 0.85 : presetKey === 'tight25' ? 0.75 : 1;
    const items = { ...base.items };
    if (rate !== 1) {
      for (const id of UPG_PLAN_LIVING_IDS) {
        const it = base.items[String(id)];
        if (it) items[String(id)] = { m: Math.round(it.m * rate), f: Math.round(it.f * rate), n: it.n || '' };
      }
    }
    upgExtSet(upgDraftKey(), { preset: presetKey, items });
    renderBudget2027Builder();
  };

  // mode: monthly = 每月金额；fixed = 每年固定金额；note = 明细/怎么定的
  window.upgUpdate2027Cat = function (catId, mode, rawVal) {
    const cur = upgGet2027Draft();
    const it = { m: 0, f: 0, n: '', ...(cur.items[String(catId)] || {}) };
    if (mode === 'note') {
      it.n = String(rawVal || '').trim().slice(0, 200);
    } else {
      it[mode === 'fixed' ? 'f' : 'm'] = Math.max(0, upgCents2(rawVal));
    }
    cur.items[String(catId)] = it;
    upgExtSet(upgDraftKey(), { preset: 'custom', items: cur.items });
    renderBudget2027Builder();
  };

  window.upgCommit2027Budget = async function () {
    if (typeof categories === 'undefined' || !categories.length || typeof rvSave !== 'function') return;
    const year = upgPlanYear();
    const key = String(year);
    const draft = upgGet2027Draft();
    const planned = categories.map(c => {
      const it = draft.items[String(c.id)] || { m: 0, f: 0, n: '' };
      const note = String(it.n || '').trim().slice(0, 200);
      return {
        id: Number(c.id),
        name: c.name,
        type: c.type,
        budgetScope: c.budgetScope || (Number(c.id) === 3 || Number(c.id) === 22 ? 'business' : 'personal'),
        monthly: upgCents2(it.m),
        yearly: upgCents2(it.m * 12 + it.f),
        ...(note ? { note } : {})
      };
    });
    const total = upgCents2(planned.reduce((t, c) => t + c.yearly, 0));
    if (!confirm(`把 ${year} 年预算保存到云端？\n\n全年合计 ¥${upgMoney(total, 0)}\n${year - 1} 年的预算和所有账目不受影响。`)) return;

    const next = rvCopy(rvState());
    const existing = next.budgetYears[key];
    if (!existing) {
      next.budgetYears[key] = { createdAt: new Date().toISOString(), original: rvCopy(planned), current: rvCopy(planned), history: [] };
    } else {
      const before = upgCents2((existing.current || []).reduce((t, c) => t + Number(c.yearly || 0), 0));
      existing.current = rvCopy(planned);
      existing.history = Array.isArray(existing.history) ? existing.history : [];
      existing.history.push({ at: new Date().toISOString(), categoryId: 1, name: `${year} 年预算更新`, before, after: total, reason: '在年度预算里整体更新' });
    }

    // 编辑的是当年预算时，类目里的全年金额一起更新
    const nextCats = year === upgCurYear()
      ? categories.map(c => ({ ...c, yearly: planned.find(x => x.id === Number(c.id))?.yearly ?? c.yearly }))
      : null;
    const ok = await rvSave(next, nextCats);
    if (!ok) return;
    upgExtSet(upgDraftKey(), null);
    if (typeof setScopeBudgetYear === 'function') setScopeBudgetYear(year);
    renderBudget2027Builder();
    renderCashflowCalendar();
    if (typeof renderCategoryGrid === 'function') renderCategoryGrid();
    if (typeof showToast === 'function') showToast(`已保存 ${year} 年预算，全年 ¥${upgMoney(total, 0)}`, 'success');
  };

  function renderBudget2027Builder() {
    const page = document.getElementById('page-budget');
    const budgetList = document.getElementById('budgetList');
    if (!page || !budgetList || typeof categories === 'undefined') return;

    let box = document.getElementById('upgBudget2027Builder');
    if (!box) {
      box = document.createElement('section');
      box.id = 'upgBudget2027Builder';
      budgetList.insertAdjacentElement('afterend', box);
    } else if (box.previousElementSibling !== budgetList) {
      budgetList.insertAdjacentElement('afterend', box);
    }

    const year = upgPlanYear();
    const draft = upgGet2027Draft();
    const catMap = new Map(categories.map(c => [Number(c.id), c]));
    const row = (c, groupName) => {
      const it = draft.items[String(c.id)] || { m: 0, f: 0, n: '' };
      return { id: Number(c.id), name: c.name, groupName, monthly: upgCents2(it.m), fixed: upgCents2(it.f), yearly: upgCents2(it.m * 12 + it.f), note: String(it.n || '') };
    };
    const pick = (ids, g) => ids.map(id => catMap.get(id)).filter(Boolean).map(c => row(c, g));
    const covered = new Set([...UPG_PLAN_RIGID_IDS, ...UPG_PLAN_LIVING_IDS, ...UPG_PLAN_BIZ_IDS]);
    const rigid = pick(UPG_PLAN_RIGID_IDS, '刚性固定');
    const living = pick(UPG_PLAN_LIVING_IDS, '日常+弹性');
    const biz = pick(UPG_PLAN_BIZ_IDS, '创业支出');
    const extra = categories.filter(c => !covered.has(Number(c.id))).map(c => row(c, '其他类目'));
    const allRows = [...rigid, ...living, ...biz, ...extra];
    const sum = (rows, k) => upgCents2(rows.reduce((t, r) => t + r[k], 0));
    const monthlyAll = sum(allRows, 'monthly');
    const fixedAll = sum(allRows, 'fixed');
    const yearlyAll = sum(allRows, 'yearly');
    const isSaved = !!(typeof rvState === 'function' && rvState().budgetYears?.[String(year)]);
    const hasDraft = !!upgExtGet(upgDraftKey(), null);
    const state = hasDraft
      ? '<span class="upg-tag upg-tag-orange">有改动，还没保存</span>'
      : isSaved ? '<span class="upg-tag upg-tag-green">已保存</span>' : '<span class="upg-tag upg-tag-orange">还没保存</span>';

    box.className = 'upg-m4-panel upg-draft-2027-panel';
    box.innerHTML = `
      <details class="upg-draft-2027-details"${upg2027DraftOpen ? ' open' : ''} ontoggle="upgToggle2027DraftBox(this.open)">
        <summary class="upg-draft-2027-summary">
          <span class="upg-draft-2027-title">🗓️ ${year} 年预算 · 全年 ¥${upgMoney(yearlyAll, 0)}</span>
          ${state}
        </summary>
        <div class="upg-draft-2027-body">
          <div class="upg-head">
            <div class="upg-sub">每月都花的填「每月」，会自动 × 12；一年只付几次的（保险、旅行、礼物等）填「每年固定」，不摊到每月。</div>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              ${hasDraft ? `<button type="button" class="btn btn-outline btn-sm" onclick="upgApply2027Preset('reset')">放弃改动</button>` : ''}
              <button type="button" class="btn btn-primary btn-sm" onclick="upgCommit2027Budget()">保存 ${year} 年预算</button>
            </div>
          </div>

          <div class="upg-m4-pills">
            <div class="upg-pill-card is-purple">
              <div class="upg-pill-label">全年合计</div>
              <div class="upg-pill-val">¥${upgMoney(yearlyAll, 0)}</div>
              <div class="upg-pill-sub">¥${upgMoney(monthlyAll, 0)} × 12 + ¥${upgMoney(fixedAll, 0)}</div>
            </div>
            <div class="upg-pill-card">
              <div class="upg-pill-label">每月合计</div>
              <div class="upg-pill-val">¥${upgMoney(monthlyAll, 0)}</div>
              <div class="upg-pill-sub">刚性 ¥${upgMoney(sum(rigid, 'monthly'), 0)} · 日常+弹性 ¥${upgMoney(sum(living, 'monthly'), 0)} · 创业 ¥${upgMoney(sum(biz, 'monthly'), 0)}</div>
            </div>
            <div class="upg-pill-card">
              <div class="upg-pill-label">每年固定合计</div>
              <div class="upg-pill-val">¥${upgMoney(fixedAll, 0)}</div>
              <div class="upg-pill-sub">保险、旅行、礼物等，全年另外留</div>
            </div>
          </div>

          ${isSaved ? '' : `<div class="upg-m4-presets">
            <button type="button" class="upg-m4-filter-btn ${draft.preset === 'base' ? 'is-active' : ''}" onclick="upgApply2027Preset('base')">沿用 ${year - 1} 年</button>
            <button type="button" class="upg-m4-filter-btn ${draft.preset === 'tight15' ? 'is-active' : ''}" onclick="upgApply2027Preset('tight15')">日常+弹性减 15%</button>
            <button type="button" class="upg-m4-filter-btn ${draft.preset === 'tight25' ? 'is-active' : ''}" onclick="upgApply2027Preset('tight25')">日常+弹性减 25%</button>
          </div>`}

          <div class="rv-table-wrap" style="margin-top:10px;">
            <table class="upg-track-table upg-m4-card-table">
              <thead>
                <tr><th>类目</th><th>板块</th><th class="num">每月（× 12）</th><th class="num">每年固定</th><th class="num">全年预算</th><th>明细 / 怎么定的</th></tr>
              </thead>
              <tbody>
                ${allRows.map(r => `
                  <tr>
                    <td data-label="类目"><strong>${r.id}. ${escapeHtml(r.name)}</strong></td>
                    <td data-label="板块"><span class="upg-tag ${r.groupName.includes('创业') ? 'upg-tag-purple' : r.groupName.includes('刚性') ? 'upg-tag-blue' : 'upg-tag-green'}">${escapeHtml(r.groupName)}</span></td>
                    <td data-label="每月（× 12）" class="num">
                      <input type="number" step="0.01" min="0" class="upg-m4-input-sm" value="${r.monthly || ''}" placeholder="—" onchange="upgUpdate2027Cat(${r.id}, 'monthly', this.value)" aria-label="${escapeHtml(r.name)}每月预算" />
                    </td>
                    <td data-label="每年固定" class="num">
                      <input type="number" step="0.01" min="0" class="upg-m4-input-sm" value="${r.fixed || ''}" placeholder="—" onchange="upgUpdate2027Cat(${r.id}, 'fixed', this.value)" aria-label="${escapeHtml(r.name)}每年固定预算" />
                    </td>
                    <td data-label="全年预算" class="num"><strong>¥${upgMoney(r.yearly, 0)}</strong></td>
                    <td data-label="明细 / 怎么定的">
                      <input type="text" maxlength="200" class="upg-m4-input-note" value="${escapeHtml(r.note)}" placeholder="填写构成明细或怎么定的" onchange="upgUpdate2027Cat(${r.id}, 'note', this.value)" aria-label="${escapeHtml(r.name)}明细说明" />
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    `;
  }

  installHooks();
  if (upgIsSandboxUrl()) {
    window.onload = async function () {};
    upgSandboxMode = true;
    installSandboxGuards();
  }
  window.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => tryLocalSandboxBoot(false), 120);
  });
})();

// All amounts are integer won. Only presentation functions round to thousands.
const salesPeriods = new Map();
let salesReady = false;
let manualReady = false;
let manualState = {};
let activePeriod = '';
let unsubscribeSales = null;
let unsubscribeManual = null;

function monthKey(year, month) {
  return year + '-' + String(month).padStart(2, '0');
}

function manualId(period) {
  // Retain access to the original 2026 documents and adjusted targets.
  return period.startsWith('2026-') ? 'month_' + Number(period.slice(5)) : period;
}

function projectedState(sales, manual) {
  if (!sales) return {...manual};
  const state = {...manual, goal_hanlim:sales.goals.hanlim, goal_pfizer:sales.goals.pfizer, goal_eyes:sales.goals.eyes};
  let hanlim = 0, eyes = 0;
  if (sales.closed) {
    for (const unit of ['jeyak', 'ms', 'eyes']) {
      for (const field of ['jeonil', 'maljil', 'return']) state['d_'+unit+'_'+field] = 0;
    }
  }
  for (const row of sales.days) {
    if (sales.closed && row.day === sales.closeDay) {
      state.d_jeyak_maljil = row.pharma;
      state.d_ms_maljil = row.ms + row.pfizer;
      state.d_eyes_maljil = row.eyes;
    } else {
      hanlim += row.pharma + row.ms + row.pfizer;
      eyes += row.eyes;
    }
  }
  state.pt_hanrim = hanlim;
  state.pt_eyes = eyes;
  return state;
}

function goalsFor(month) {
  return salesPeriods.get(activePeriod)?.goals ||
    {hanlim:manualState.goal_hanlim || 0, pfizer:manualState.goal_pfizer || 0, eyes:manualState.goal_eyes || 0};
}

function editLock() {
  const sales = salesPeriods.get(activePeriod);
  const disabled = !salesReady || !manualReady || !!sales?.closed;
  document.querySelectorAll('#pane-edit input').forEach(el => {
    el.disabled = disabled || (!!sales && ['eg_pt_hanrim','eg_pt_eyes'].includes(el.id));
  });
  document.getElementById('save-btn').disabled = disabled;
  document.getElementById('erp-status').textContent = !salesReady || !manualReady ? '자료 확인 중' :
    sales?.closed ? 'ERP 마감 실적이 반영된 월입니다. 재집계 시 자동 갱신됩니다.' :
    sales ? '전일 총계 · ERP '+sales.through+' 기준' : 'ERP 집계 전';
  document.querySelectorAll('#pane-edit label').forEach(el => {
    if (['말일','마감일 순실적'].includes(el.textContent)) el.textContent = sales?.closed ? '마감일 순실적' : '말일';
  });
}

function renderClosing() {
  editLock();
  if (!salesReady || !manualReady) return;
  const month = Number(activePeriod.slice(5)), sales = salesPeriods.get(activePeriod);
  const state = projectedState(sales, manualState);
  savedData = Object.keys(state).length ? {[month]:state} : {};
  loadMonthGoals();
  updateDashboard(month);
  if (sales?.closed) {
    for (const unit of ['jeyak','ms','eyes']) {
      for (const key of ['jeonil','maljil','return']) {
        document.getElementById('ed_'+unit+'_'+key).value = fmtNum(state['d_'+unit+'_'+key]);
      }
    }
  }
  document.getElementById('cur-month-text').textContent = activePeriod;
  const when = [sales?.publishedAt,manualState.updatedAt].filter(t=>t?.toMillis).sort((a,b)=>b.toMillis()-a.toMillis())[0];
  document.getElementById('last-update').textContent = when ? when.toDate().toLocaleString('ko-KR') : '—';
  revealDashboardOnce();
}

function switchPeriod(key) {
  activePeriod = key;
  document.getElementById('month-select').value = Number(key.slice(5));
  document.getElementById('period-select').value = key;
  if (unsubscribeManual) unsubscribeManual();
  manualReady = false;
  manualState = {};
  savedData = {};
  resetDashboardDisplay(Number(key.slice(5)));
  document.getElementById('cur-month-text').textContent = key;
  document.getElementById('last-update').textContent = '—';
  editLock();
  unsubscribeManual = db.collection('dashboardState').doc(manualId(key)).onSnapshot(doc => {
    if (activePeriod !== key) return;
    manualState = doc.exists ? doc.data() : {};
    manualReady = true;
    renderClosing();
  }, () => {
    if (activePeriod !== key) return;
    manualReady = false;
    editLock();
    document.getElementById('erp-status').textContent='마감 입력 자료를 불러오지 못했습니다. 새로고침해 주세요.';
  });
}

function updateSalesFrame() {
  const frame = document.getElementById('sales-frame');
  const year = activePeriod.slice(0,4);
  if (frame?.contentWindow?.loadSalesData) {
    frame.contentWindow.loadSalesData([...salesPeriods.values()].filter(s=>s.period.startsWith(year+'-')),activePeriod);
  }
}

function startSalesDashboard() {
  if (unsubscribeSales) return;
  unsubscribeSales = db.collection('salesMonths').onSnapshot(snapshot => {
    const previous = salesPeriods.get(activePeriod)?.digest;
    salesPeriods.clear();
    snapshot.forEach(doc => salesPeriods.set(doc.id,doc.data()));
    salesReady = true;
    const now = new Date(), current = monthKey(now.getFullYear(),now.getMonth()+1);
    const periods = new Set([...salesPeriods.keys(),current,...Array.from({length:12},(_,i)=>monthKey(2026,i+1))]);
    if (activePeriod) periods.add(activePeriod);
    const selector=document.getElementById('period-select');
    selector.replaceChildren(...[...periods].sort().reverse().map(key => new Option(key,key)));
    if (!activePeriod) switchPeriod([...salesPeriods.keys()].sort().at(-1) || current);
    else if (previous !== salesPeriods.get(activePeriod)?.digest) renderClosing();
    selector.value=activePeriod;
    updateSalesFrame();
  }, () => {
    salesReady=false;
    editLock();
    revealDashboardOnce();
    document.getElementById('erp-status').textContent='ERP 실적을 불러오지 못했습니다. 새로고침해 주세요.';
  });
}

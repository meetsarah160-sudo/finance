const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const crypto = require('node:crypto');
const source = [...fs.readFileSync(__dirname + '/index.html', 'utf8').matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]).filter(s => s.trim()).join('\n')+'\n'+fs.readFileSync(__dirname+'/review.js','utf8');
const clone = x => JSON.parse(JSON.stringify(x));
function harness(overrides = {}) {
  const row = {id:'config-1',user_id:'test',owner_id:'owner',updated_at:'2026-01-01T00:00:00Z', categories:[],assets_data:[{id:'bank',typeId:'liquid',name:'bank',value:100}],asset_history:[{date:'2026-01-01',month:'2026-01',total:100}], asset_types:[],expense_overrides:{},bucket_map:{},incomes_data:[{id:'old-income',date:'2026-01-01',item:'legacy',type:'工资',amount:100}],goals_data:[{id:'old-goal',name:'goal',targetAmount:1000,currentAmount:0,deadline:''}],...overrides};
  const tables = {user_configs:[row],expenses:[],incomes:[{id:'partial-table-income',date:'2026-02-01',amount:5}],goals:[]};
  const writes=[], toasts=[], cache=new Map();let failure=false;
  const db={from(table){let op='select',payload,filters=[],range;const query={
    select(){return query;},eq(k,v){filters.push(r=>r[k]===v);return query;},is(k,v){filters.push(r=>r[k]===v);return query;},order(){return query;},range(a,b){range=[a,b];return query;},
    upsert(p){op='upsert';payload=p;return query;},update(p){op='update';payload=p;return query;},insert(p){op='insert';payload=p;return query;},delete(){op='delete';return query;},
    maybeSingle(){return resolve(true);},single(){return resolve(true);},then(a,b){return resolve(false).then(a,b);}
  };async function resolve(single){
    if(failure)return {error:{message:'simulated network failure'}};
    let rows=tables[table].filter(r=>filters.every(f=>f(r)));
    if(op!=='select'){
      writes.push({table,op,payload:clone(payload||{})});
      if(op==='update')rows.forEach(r=>Object.assign(r,clone(payload),{updated_at:new Date().toISOString()}));
      if(op==='upsert'){const old=tables[table].find(r=>r.id===payload.id);if(old)rows=[];else {const r=clone(payload);tables[table].push(r);rows=[r];}}
      if(op==='insert'){const r={id:crypto.randomUUID(),...clone(payload)};tables[table].push(r);rows=[r];}
    }
    if(range)rows=rows.slice(range[0],range[1]+1);
    if(single && rows.length!==1)return {data:null,error:rows.length?{message:'multiple rows'}:(op==='select'||op==='upsert')?null:{message:'conflict: no matching revision'}};
    return {data:clone(single?rows[0]:rows),error:null};
  }return query;}};
  const elem={value:'',style:{},classList:{add(){},remove(){},contains(){return false;}},addEventListener(){},getContext(){return {}},options:[]};
  const context=vm.createContext({console,crypto,Date,setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){},localStorage:{getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},window:{supabase:{createClient:()=>db},addEventListener(){}},document:{getElementById:()=>elem,querySelectorAll:()=>[],querySelector:()=>elem,addEventListener(){},documentElement:{style:{}}},navigator:{},location:{},confirm:()=>true});
  vm.runInContext(source,context);
  vm.runInContext(`authUserId='owner';currentUser='test';init=()=>initAssets();autoBackupToIndexedDB=async()=>{};setSyncStatus=s=>window.status=s;showToast=(m,t)=>window.toasts.push({m,t});`,context);
  context.window.toasts=toasts;
  return {run:s=>vm.runInContext(s,context),tables,writes,cache,toasts,setFailure:v=>failure=v};
}
test('cloud history survives init, and hydration never writes',async()=>{const h=harness();await h.run('loadDataFromCloud()');assert.equal(h.run('assetHistory.length'),1);assert.equal(h.writes.length,0);assert.equal(h.run('incomes[0].id'),'old-income');assert.ok(h.cache.has('finance_asset_history_test'));});
test('empty cloud arrays do not resurrect stale local data',async()=>{const h=harness({assets_data:[],asset_history:[],incomes_data:[],goals_data:[]});h.cache.set('finance_asset_history_test','[{"total":999}]');await h.run('loadDataFromCloud()');assert.equal(h.run('assetHistory.length+assets.length+incomes.length+goals.length'),0);});
test('new income preserves full config history after reload without writing legacy table',async()=>{const h=harness();await h.run('loadDataFromCloud()');assert.equal(await h.run(`incomes.push({id:'new-income',date:'2026-10-11',item:'new',type:'工资',amount:20});saveIncomeToCloud(incomes.at(-1))`),true);await h.run('loadDataFromCloud()');assert.equal(h.run('incomes.length'),2);assert.equal(h.run('assetHistory.length'),1);assert.ok(h.writes.every(w=>w.table==='user_configs'));});
test('deleting final income stays deleted on reload despite legacy table',async()=>{const h=harness();await h.run('loadDataFromCloud()');assert.equal(await h.run('incomes=[];deleteIncomeFromCloud("old-income")'),true);await h.run('loadDataFromCloud()');assert.equal(h.run('incomes.length'),0);});
test('stale revision refuses overwrite and retains pending backup',async()=>{const h=harness();await h.run('loadDataFromCloud()');h.tables.user_configs[0].updated_at='2030-01-01';h.tables.user_configs[0].asset_history.push({month:'2030-01'});assert.equal(await h.run('syncAllToCloud()'),false);assert.equal(h.tables.user_configs[0].asset_history.length,2);assert.ok(h.cache.has('finance_pending_config_test'));});
test('failed load cannot save empty configuration',async()=>{const h=harness();h.setFailure(true);assert.equal(await h.run('loadDataFromCloud()'),false);h.setFailure(false);assert.equal(await h.run('syncAllToCloud()'),false);assert.equal(h.writes.length,0);});
test('config writes are serialized with revision returned by each update',async()=>{const h=harness();await h.run('loadDataFromCloud()');const results=await h.run(`Promise.all([syncAllToCloud(),syncAllToCloud()])`);assert.deepEqual(Array.from(results),[true,true]);});
test('refresh failure does not show sync success',async()=>{const h=harness();await h.run('loadDataFromCloud()');h.setFailure(true);await h.run('syncData()');assert.ok(!h.toasts.some(t=>t.m==='已从云端刷新'));});
test('local date does not use the previous UTC calendar date',()=>{const h=harness();assert.equal(h.run(`localDateString(new Date(2026,9,11,0,1))`),'2026-10-11');});
test('default asset groups preserve investment classification',()=>{const h=harness();assert.equal(h.run('bucketOf("invest")'),'invest');assert.equal(h.run('bucketOf("protect")'),'invest');assert.equal(h.run('BUCKET_MAP.invest="invalid";bucketOf("invest")'),'invest');});
test('net worth subtracts positive debt balances',()=>{const h=harness();h.run('BUCKET_MAP.loan="debt";assets=[{typeId:"liquid",value:1000},{typeId:"loan",value:300}]');assert.equal(h.run('assetTotals().net'),700);assert.equal(h.run('assetTotals().gross'),1000);});
test('category deletion cannot break historical references',async()=>{const h=harness();await h.run('loadDataFromCloud()');h.run('categories=[{id:1,name:"used",yearly:100},{id:9,name:"unused",yearly:100},{id:12,name:"keep",yearly:100}];expenses=[{id:"e",categoryId:1,date:"2026-01-01",amount:10}]');await h.run('deleteCategory(0)');assert.equal(h.run('categories.length'),3);h.run('renderSettings=renderCategoryGrid=renderBudgetTip=renderBudgetStatus=renderDashboard=renderReport=()=>{}');await h.run('deleteCategory(1)');assert.equal(h.run('categories[1].id'),12);});
test('editing legacy income updates the authoritative config',async()=>{const h=harness();await h.run('loadDataFromCloud()');h.run('renderIncomeTable=closeIncomeEditModal=()=>{};document.getElementById=id=>({value:({editIncomeDate:"2026-03-01",editIncomeType:"工资",editIncomeItem:"edited",editIncomeAmount:"123"})[id]})');await h.run('saveIncomeEdit("old-income")');await h.run('loadDataFromCloud()');assert.equal(h.run('incomes[0].amount'),123);assert.equal(h.run('incomes[0].item'),'edited');});

function importFixture(){return {version:'v5',user:'test',categories:[{id:1,name:'food',type:'日常',yearly:100}],expenses:[],incomes:[],goals:[],assets:[],assetHistory:[],assetTypes:[],monthlyExpenseOverrides:{},bucketMap:{}};}
test('receivables are in net worth but never available cash',()=>{const h=harness();h.run('assets=[{typeId:"liquid",value:100},{typeId:"pending",value:900},{typeId:"other",value:30}]');assert.equal(h.run('assetTotals().net'),1030);assert.equal(h.run('assetBuckets().liquid'),100);assert.equal(h.run('assetBuckets().receivable'),930);});
test('missing months suppress averages instead of assuming zero',()=>{const h=harness();h.run('expenses=[{date:"2026-09-01",amount:600}];incomes=[{date:"2026-09-01",amount:1200}]');assert.equal(h.run('cashflowWindow(new Date(2026,9,11)).avgExp'),null);assert.equal(h.run('cashflowWindow(new Date(2026,9,11)).missing.length'),5);});
test('shared six-month window excludes partial current month',()=>{const h=harness();h.run('expenses=[];incomes=[];for(let m=4;m<=9;m++){expenses.push({date:`2026-${String(m).padStart(2,"0")}-01`,amount:100});incomes.push({date:`2026-${String(m).padStart(2,"0")}-01`,amount:200});}expenses.push({date:"2026-10-01",amount:9999})');assert.equal(h.run('cashflowWindow(new Date(2026,9,11)).avgExp'),100);assert.equal(h.run('cashflowWindow(new Date(2026,9,11)).avgInc'),200);});
test('validates every imported row before any write',()=>{const h=harness();const fixture=importFixture();fixture.expenses=[{date:'2026-10-01',item:'ok',amount:1,categoryId:1},{date:'2026-02-30',item:'bad',amount:2,categoryId:1}];assert.throws(()=>h.run(`validateBackup(${JSON.stringify(fixture)},true)`),/第 2 条/);assert.equal(h.writes.length,0);});
test('append deduplicates within file and preserves existing records',()=>{const h=harness();const base=importFixture();const row={id:1,date:'2026-10-01',item:'new',amount:10,categoryId:1,type:'日常'};const data={user:'test',expenses:[row,row]};const plan=h.run(`buildImportPlan(${JSON.stringify(data)},${JSON.stringify(base)},'追加')`);assert.equal(plan.result.expenses.length,1);assert.match(plan.result.expenses[0].id,/^[0-9a-f-]{36}$/);});
test('partial overwrite and foreign profile imports fail closed',()=>{const h=harness();const base=JSON.stringify(importFixture());assert.throws(()=>h.run(`buildImportPlan({expenses:[]},${base},'覆盖')`),/categories/);assert.throws(()=>h.run(`buildImportPlan({user:'other'},${base},'追加')`),/其他账本/);});
test('category ID collision fails rather than misclassifying expenses',()=>{const h=harness();assert.throws(()=>h.run(`buildImportPlan({categories:[{id:1,name:'rent',yearly:1}]},${JSON.stringify(importFixture())},'追加')`),/不同名称/);});
test('expense retry uses same ID and inserts exactly once',async()=>{const h=harness();await h.run('loadDataFromCloud()');h.run('expenses=[{id:123,date:"2026-10-11",item:"retry",amount:1,categoryId:1}];');assert.equal(await h.run('saveExpenseToCloud(expenses[0])'),true);const id=h.run('expenses[0].id');assert.equal(await h.run('saveExpenseToCloud(expenses[0])'),true);assert.equal(h.tables.expenses.length,1);assert.equal(h.run('expenses[0].id'),id);});
test('category reset refuses to invalidate historical references',async()=>{const h=harness();h.run('categories=[{id:999,name:"custom",yearly:100}];expenses=[{categoryId:999,categoryName:"custom"}]');await h.run('resetToDefaultCategories()');assert.equal(h.run('categories[0].id'),999);assert.equal(h.writes.length,0);});

test('22 legacy categories inherit agreed scopes without rewriting history or budgets',async()=>{
  const categories=Array.from({length:22},(_,i)=>({id:i+1,name:'category '+(i+1),type:'日常',yearly:100}));
  const h=harness({categories});await h.run('loadDataFromCloud()');
  assert.equal(h.run('categories.filter(c=>categoryBudgetScope(c)==="business").map(c=>c.id).join(",")'),'3,22');
  assert.equal(h.run('scopeSummary(2026).personal.budget'),2000);
  assert.equal(h.run('scopeSummary(2026).business.budget'),200);
  assert.deepEqual(h.tables.user_configs[0].categories,categories);assert.equal(h.writes.length,0);
});
test('single-entry overrides move spending only; refunds, totals, and annual boundaries stay correct',()=>{
  const h=harness();h.run(`categories=[{id:7,yearly:100},{id:22,yearly:200}];expenses=[
    {id:'a',date:'2026-01-01',amount:30,categoryId:7,budgetScope:'business'},
    {id:'b',date:'2026-02-01',amount:40,categoryId:22,budgetScope:'personal'},
    {id:'c',date:'2026-03-01',amount:-10,categoryId:22},
    {id:'d',date:'2025-01-01',amount:999,categoryId:22}];`);
  assert.equal(h.run('scopeSummary(2026).personal.spent'),40);
  assert.equal(h.run('scopeSummary(2026).business.spent'),20);
  assert.equal(h.run('scopeSummary(2026).personal.budget'),100);
  h.run('expenses[0].budgetScope=null');assert.equal(h.run('scopeSummary(2026).personal.spent'),70);
});
test('new explicit scope survives save and cloud reload, retry remains idempotent',async()=>{
  const h=harness();await h.run('loadDataFromCloud()');h.run(`expenses=[{id:123,date:'2026-10-11',item:'business taxi',amount:25,categoryId:7,budgetScope:'business'}]`);
  await h.run('saveExpenseToCloud(expenses[0])');await h.run('saveExpenseToCloud(expenses[0])');await h.run('loadDataFromCloud()');
  assert.equal(h.tables.expenses.length,1);assert.equal(h.run('expenses[0].budgetScope'),'business');
});
test('portable cloud backups and both import modes retain explicit scope',()=>{
  const h=harness(),base=importFixture();base.expenses=[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',date:'2026-01-01',item:'taxi',amount:10,type:'日常',categoryId:1,budgetScope:'business'}];
  for(const mode of ['追加','覆盖']){
    const plan=h.run(`buildImportPlan(${JSON.stringify(base)},${JSON.stringify(base)},'${mode}')`);
    assert.equal(plan.result.expenses[0].budgetScope,'business');
  }
  const old=clone(base);delete old.expenses[0].budgetScope;
  assert.equal(h.run(`buildImportPlan(${JSON.stringify(old)},${JSON.stringify(base)},'覆盖').result.expenses[0].budgetScope`),'business');
  old.expenses[0].budgetScope=null;
  assert.equal(h.run(`buildImportPlan(${JSON.stringify(old)},${JSON.stringify(base)},'覆盖').result.expenses[0].budgetScope`),null);
  assert.equal(h.run(`portableCloudState({config:{user_id:'test'},expenses:[{id:'x',budget_scope:'business'}]}).expenses[0].budgetScope`),'business');
  assert.throws(()=>h.run(`validateBackup({expenses:[{date:'2026-01-01',amount:1,item:'x',budgetScope:'wrong'}]})`),/归属无效/);
});
test('scope edit is atomic and failure/stale rows do not change local ledger',async()=>{
  const h=harness({categories:[{id:7,name:'交通',type:'日常',yearly:6000}]});
  const row={id:'row',owner_id:'owner',user_id:'test',date:'2026-10-11',item:'taxi',amount:25,category_id:7,category_name:'交通',type:'日常',budget_scope:null};
  h.tables.expenses.push(clone(row));await h.run('loadDataFromCloud()');
  h.run(`renderHistory=renderBudgetStatus=renderDashboard=closeEditModal=()=>{};document.getElementById=id=>id==='historyModal'?null:({value:({editDate:'2026-10-11',editItem:'taxi',editAmount:'25',editCategory:'7',editScope:'business'})[id]})`);
  h.setFailure(true);await h.run(`saveEditExpense('row')`);assert.equal(h.run('expenses[0].budgetScope'),null);
  h.setFailure(false);await h.run(`saveEditExpense('row')`);assert.equal(h.run('expenses[0].budgetScope'),'business');
  assert.equal(h.tables.expenses[0].amount,25);assert.equal(h.tables.expenses[0].category_id,7);
  h.tables.expenses[0].amount=30;h.run(`document.getElementById=id=>id==='historyModal'?null:({value:({editDate:'2026-10-11',editItem:'taxi',editAmount:'25',editCategory:'7',editScope:'personal'})[id]})`);
  await h.run(`saveEditExpense('row')`);assert.equal(h.run('expenses[0].budgetScope'),'business');assert.equal(h.tables.expenses[0].amount,30);
});

test('annual snapshots are independent; absent historical budget is unknown',()=>{const h=harness();h.run(`categories=[{id:1,yearly:100}];reviewData={budgetYears:{2025:{original:[{id:1,yearly:90}],current:[{id:1,yearly:120}],history:[]}}}`);assert.equal(h.run('scopeSummary(2025).personal.budget'),120);assert.equal(h.run('rvBudget(2024)'),null);assert.equal(h.run('categories[0].yearly'),100);});
test('annual and quarterly ranges cap at today; prior leap day is clamped',()=>{const h=harness();assert.equal(h.run(`rvRange('year',2026,1,'2026-10-12').end`),'2026-10-12');assert.equal(h.run(`rvRange('quarter',2026,3,'2026-10-12').start`),'2026-07-01');assert.equal(h.run(`rvRange('quarter',2026,3,'2026-10-12').end`),'2026-09-30');assert.equal(h.run(`rvPreviousYear({start:'2024-02-01',end:'2024-02-29'}).end`),'2023-02-28');});
test('missing month is not zero; percentages require both sides reconciled',()=>{const h=harness();h.run(`expenses=[{id:'x',date:'2026-09-01',amount:100,categoryId:1}];reviewData={}`);assert.equal(h.run(`rvMonthStatus('2025-09').verified`),false);assert.equal(h.run(`rvComparison({start:'2026-09-01',end:'2026-09-30'}).percent`),null);});
test('expense edit or pending amount invalidates reconciled month',()=>{const h=harness();h.run(`expenses=[{id:'x',date:'2026-09-01',amount:100,categoryId:1}];reviewData=rvState();reviewData.months['2026-09']={fingerprint:rvFingerprint('2026-09')};`);assert.equal(h.run(`rvMonthStatus('2026-09').verified`),true);h.run('expenses[0].amount=101');assert.equal(h.run(`rvMonthStatus('2026-09').verified`),false);h.run(`reviewData.pending.push({id:'p',date:'2026-09-16',item:'金额未知'});reviewData.months['2026-09'].fingerprint=rvFingerprint('2026-09')`);assert.equal(h.run(`rvMonthStatus('2026-09').verified`),false);});
function fundSetup(h){h.run(`categories=[{id:22,name:'business',yearly:1000}];expenses=[{id:'fund',date:'2026-08-01',item:'prepaid',amount:500,categoryId:22}];reviewData=rvState();reviewData.funds.fund={kind:'prepayment',sourceSignature:rvExpenseSignature(expenses[0]),events:[{id:'use',date:'2026-09-01',amount:100,kind:'use',note:'statement'},{id:'return',date:'2026-09-02',amount:50,kind:'return',note:'refund'}]};`);}
test('prepayment, consumption, and return are counted once across periods and scopes',()=>{const h=harness();fundSetup(h);assert.equal(h.run(`rvMetrics({start:'2026-01-01',end:'2026-12-31'},'business').cash`),450);assert.equal(h.run(`rvMetrics({start:'2026-01-01',end:'2026-12-31'},'business').consumption`),100);assert.equal(h.run(`rvMetrics({start:'2026-09-01',end:'2026-09-30'}).cash`),-50);assert.equal(h.run(`rvMetrics({start:'2026-08-01',end:'2026-08-31'}).consumption`),0);assert.equal(h.run(`scopeSummary(2026).business.spent`),450);assert.equal(h.run('expenses[0].amount'),500);});
test('fund validation rejects overdraw, missing source, changed principal, and duplicate event IDs',()=>{const h=harness();fundSetup(h);assert.doesNotThrow(()=>h.run('rvValidate(reviewData,expenses)'));h.run('reviewData.funds.fund.events[0].amount=501');assert.throws(()=>h.run('rvValidate(reviewData,expenses)'),/不能超过/);fundSetup(h);h.run('expenses[0].amount=499');assert.throws(()=>h.run('rvValidate(reviewData,expenses)'),/已变化/);assert.throws(()=>h.run('rvValidate(reviewData,[])'),/已变化/);fundSetup(h);h.run(`reviewData.funds.fund.events[1].id='use'`);assert.throws(()=>h.run('rvValidate(reviewData,expenses)'),/无效/);});
test('linked fund source cannot be deleted through any cloud deletion path',async()=>{const h=harness();fundSetup(h);assert.equal(await h.run(`deleteExpenseFromCloud('fund')`),false);assert.equal(h.writes.length,0);});
test('review settings survive reload without hydration writes',async()=>{const h=harness({review_data:{pending:[{id:'p',date:'2026-09-16',item:'taxi'}]}});await h.run('loadDataFromCloud()');assert.equal(h.run('reviewData.pending.length'),1);assert.equal(h.writes.length,0);await h.run('syncAllToCloud()');await h.run('loadDataFromCloud()');assert.equal(h.run('reviewData.pending[0].item'),'taxi');});
test('failed review save rolls back visible config and leaves pending recovery copy',async()=>{const h=harness();await h.run('loadDataFromCloud()');h.setFailure(true);assert.equal(await h.run(`rvSave({...rvState(),pending:[{id:'p',date:'2026-09-16',item:'taxi'}]})`),false);assert.equal(h.run('rvState().pending.length'),0);assert.ok(h.cache.has('finance_pending_config_test'));});
test('budget adjustment retains original and survives cloud reload; stale update cannot overwrite',async()=>{const h=harness({categories:[{id:1,name:'food',yearly:100}]});await h.run('loadDataFromCloud()');h.run('renderSettings=renderBudgetStatus=renderReport=renderDashboard=()=>{}');assert.equal(await h.run(`rvChangeBudget(new Date().getFullYear(),1,120,'annual adjustment')`),true);await h.run('loadDataFromCloud()');assert.equal(h.run('reviewData.budgetYears[new Date().getFullYear()].original[0].yearly'),100);assert.equal(h.run('categories[0].yearly'),120);h.tables.user_configs[0].updated_at='2099-01-01';assert.equal(await h.run(`rvChangeBudget(new Date().getFullYear(),1,200,'conflict')`),false);assert.equal(h.run('categories[0].yearly'),120);});
test('legacy overwrite preserves review data, conflicting append refuses silently dropping review changes',()=>{const h=harness();const base=importFixture();base.reviewData={pending:[{id:'p',date:'2026-09-16',item:'taxi'}]};const old=importFixture();const p=h.run(`buildImportPlan(${JSON.stringify(old)},${JSON.stringify(base)},'覆盖')`);assert.deepEqual(clone(p.config.review_data),base.reviewData);assert.throws(()=>h.run(`buildImportPlan({reviewData:{pending:[]}},${JSON.stringify(base)},'追加')`),/不合并/);});

// Regression coverage for simplification: financial semantics and failure recovery.
test('calendar trend windows exclude stale rows, handle year boundary and empty ranges',()=>{
 const h=harness(),rows=[{month:'2024-01',total:1},{month:'2025-11',total:2},{month:'2025-12',total:3},{month:'2026-01',total:4},{month:'2026-03',total:5}];
 assert.equal(h.run(`rvTrendRows(${JSON.stringify(rows)},'3M','2026-01-15').map(x=>x.month).join(',')`),'2025-11,2025-12,2026-01');
 assert.equal(h.run(`rvTrendRows(${JSON.stringify(rows)},'3M','2026-10-12').length`),0);
 assert.equal(h.run(`rvTrendRows(${JSON.stringify(rows)},'ALL','2026-01-15').length`),4);
 assert.match(h.run('rvTrendDelta([{total:100},{total:70}])'),/−¥30\.00.*-30\.0%/);
 assert.equal(h.run('rvTrendDelta([])'),'—');assert.match(h.run('rvTrendDelta([{total:5}])'),/仅一条/);
});
test('current month report has no close-month action or repeated unknown table',()=>{
 const h=harness();h.run(`categories=[{id:1,name:'food',yearly:100}];expenses=[{id:'x',date:localDateString(),amount:10,categoryId:1,item:'food'}];`);
 const html=h.run(`rvReview({...rvRange('month',new Date().getFullYear(),new Date().getMonth()+1),mode:'month'})`);
 assert.match(html,/进行中/);assert.doesNotMatch(html,/onclick="rvReconcile/);assert.doesNotMatch(html,/每月付款/);assert.match(html,/去年同期缺少记录/);assert.match(html,/¥10\.00/);
});
test('quarter report produces per-month rows and no fabricated historical expense zeros',()=>{
 const h=harness();h.run(`categories=[{id:1,name:'food',yearly:100}];expenses=[{id:'x',date:'2026-09-01',amount:10,categoryId:1,item:'food'}];`);
 const html=h.run(`rvReview({...rvRange('quarter',2026,3,'2026-10-12'),mode:'quarter'})`);
 assert.match(html,/每月付款/);assert.match(html,/2026-07<\/td><td>未记录/);assert.doesNotMatch(html,/去年同期<\/th>/);
});
test('declared no-income and carry-forward policy survives reload and backup',async()=>{
 const policy={noIncomeEntryMeansZero:true,assetsCarryForward:true};const h=harness({review_data:{recordingPolicy:policy},incomes_data:[]});await h.run('loadDataFromCloud()');
 assert.equal(h.run('rvRecordingPolicy().noIncomeEntryMeansZero'),true);await h.run('syncAllToCloud()');await h.run('loadDataFromCloud()');
 assert.deepEqual(clone(h.run('configPayload().review_data.recordingPolicy')),policy);assert.equal(h.run('incomes.length'),0);assert.equal(h.run('assets[0].value'),100);
});
function assetFixture(){const h=harness({asset_types:[{id:'liquid',name:'cash',items:[{id:'bank',name:'bank'}]}]});return h;}
function assetForm(h,value,month=null){h.run(`document.getElementById=id=>({value:id==='assetMonth'?${month?JSON.stringify(month):'localDateString().slice(0,7)'}:${JSON.stringify(value)}});renderAssets=renderDashboard=closeUpdateAssetsModal=()=>{}`);}
test('blank, negative and excessive precision asset amounts never write or change a balance',async()=>{
 for(const value of ['', '-1','1.234','NaN']){const h=assetFixture();await h.run('loadDataFromCloud()');assetForm(h,value);await h.run('saveUpdatedAssets()');assert.equal(h.run('assets[0].value'),100);assert.equal(h.run('assetHistory.length'),1);assert.equal(h.writes.length,0);}
});
test('failed snapshot save restores all balances and history and retains recovery copy',async()=>{
 const h=assetFixture();await h.run('loadDataFromCloud()');assetForm(h,'0');h.setFailure(true);await h.run('saveUpdatedAssets()');assert.equal(h.run('assets[0].value'),100);assert.equal(h.run('assetHistory.length'),1);assert.ok(h.cache.has('finance_pending_config_test'));assert.equal(h.run('assetWriteBusy'),false);
});
test('historical snapshot appends without rewriting current balances or older snapshots',async()=>{
 const h=assetFixture();await h.run('loadDataFromCloud()');assetForm(h,'55.25','2025-12');await h.run('saveUpdatedAssets()');await h.run('loadDataFromCloud()');assert.equal(h.run('assets[0].value'),100);assert.equal(h.run('assetHistory[0].total'),100);assert.equal(h.run('assetHistory.at(-1).total'),55.25);
});
test('explicit zero current balance is supported and snapshot is appended once',async()=>{
 const h=assetFixture();await h.run('loadDataFromCloud()');assetForm(h,'0');await h.run('Promise.all([saveUpdatedAssets(),saveUpdatedAssets()])');await h.run('loadDataFromCloud()');assert.equal(h.run('assets[0].value'),0);assert.equal(h.run('assetHistory.length'),2);assert.equal(h.run('assetHistory[0].total'),100);
});
test('snapshot delete failure restores history',async()=>{
 const h=assetFixture();await h.run('loadDataFromCloud()');h.setFailure(true);await h.run(`deleteAssetHistoryEntry('legacy_2026-01-01')`);assert.equal(h.run('assetHistory.length'),1);
});
test('unsaved asset type draft cannot leak into other config saves',async()=>{
 const h=assetFixture();await h.run('loadDataFromCloud()');h.run(`assetTypeDraft=rvCopy(ASSET_TYPES);assetTypeDraft[0].items.push({id:'draft',name:'draft'})`);await h.run('syncAllToCloud()');assert.equal(h.tables.user_configs[0].asset_types[0].items.length,1);
 h.setFailure(true);await h.run('saveAssetTypes()');assert.equal(h.run('ASSET_TYPES[0].items.length'),1);assert.equal(h.run('assets.length'),1);
});
test('failed new income keeps form and source income unchanged',async()=>{
 const h=harness();await h.run('loadDataFromCloud()');h.run(`document.getElementById=id=>({value:({incomeDate:'2026-10-12',incomeItem:'new',incomeAmount:'10',incomeType:'工资'})[id]})`);h.setFailure(true);await h.run('saveIncome()');assert.equal(h.run('incomes.length'),1);assert.equal(h.run('incomes[0].id'),'old-income');assert.ok(h.cache.has('finance_pending_config_test'));
});
test('failed income and goal deletions do not appear to succeed locally',async()=>{
 const h=harness();await h.run('loadDataFromCloud()');h.setFailure(true);await h.run(`deleteIncome('old-income')`);assert.equal(h.run('incomes.length'),1);await h.run('deleteGoal(0)');assert.equal(h.run('goals.length'),1);
});
test('category additions start with no invented budget and retain original annual budget',async()=>{
 const h=harness({categories:[{id:1,name:'food',yearly:100,type:'日常'}]});await h.run('loadDataFromCloud()');h.run('renderCategoryGrid=renderBudgetTip=renderBudgetStatus=renderSettings=renderReport=renderDashboard=()=>{}');await h.run('addCategory()');assert.equal(h.run('categories[1].yearly'),0);assert.equal(h.run('reviewData.budgetYears[new Date().getFullYear()].original[0].yearly'),100);assert.equal(h.run('scopeSummary(new Date().getFullYear()).personal.budget'),100);
});

test('restored quick-entry buttons only prepare a form, never insert an expense',()=>{
 const h=harness();h.run(`const formFields={expenseItem:{value:''},expenseAmount:{value:''}};document.getElementById=id=>formFields[id];selectCategory=()=>{};expenses=[];quickRecord(0);`);assert.equal(h.run(`document.getElementById('expenseItem').value`),'咖啡');assert.equal(h.run(`document.getElementById('expenseAmount').value`),25);assert.equal(h.run('expenses.length'),0);assert.equal(h.writes.length,0);
});
test('restored annual summary labels missing history unknown, not zero or Infinity',()=>{
 const h=harness();h.run(`const fields={yearSelect:{value:'2024'},yearSummary:{},yearGrid:{},yearCategoryRank:{}};document.getElementById=id=>fields[id];expenses=[];categories=[];renderYearlyStats();`);const html=h.run(`document.getElementById('yearSummary').innerHTML`);assert.match(html,/未知/);assert.doesNotMatch(html,/Infinity|NaN|¥0\.00/);assert.match(h.run(`document.getElementById('yearGrid').innerHTML`),/未知/);
});
test('restored dashboard goal progress uses canonical goal amounts',()=>{
 const h=harness();h.run(`const el={};document.getElementById=()=>el;goals=[{name:'test',targetAmount:200,currentAmount:50}];renderDashboardGoals();`);assert.match(h.run(`document.getElementById('dashboardGoalsProgress').innerHTML`),/25%/);
});

// ==================== Isolated upgrade.js 2026-budget-alignment tests ====================
const upgradeSource = fs.readFileSync(__dirname + '/upgrade.js', 'utf8');

function build2026CategoriesFixture() {
  return [
    { id: 1, name: '房租', type: '刚性', yearly: 64000, budgetScope: 'personal' },
    { id: 2, name: '水电煤气话费物业费', type: '刚性', yearly: 2800, budgetScope: 'personal' },
    { id: 3, name: '公司代账费', type: '刚性', yearly: 9000, budgetScope: 'business' },
    { id: 4, name: '保险_基础', type: '刚性', yearly: 15673, budgetScope: 'personal' },
    { id: 5, name: '保险_中端', type: '刚性', yearly: 20000, budgetScope: 'personal' },
    { id: 6, name: '生活费', type: '日常', yearly: 24000, budgetScope: 'personal' },
    { id: 7, name: '交通', type: '日常', yearly: 6000, budgetScope: 'personal' },
    { id: 8, name: '家政', type: '弹性', yearly: 1400, budgetScope: 'personal' },
    { id: 9, name: '餐饮_外食/卖', type: '弹性', yearly: 6000, budgetScope: 'personal' },
    { id: 10, name: '社交social', type: '弹性', yearly: 4000, budgetScope: 'personal' },
    { id: 11, name: '身体健康类', type: '弹性', yearly: 8000, budgetScope: 'personal' },
    { id: 12, name: '朋友_生日礼物', type: '弹性', yearly: 5000, budgetScope: 'personal' },
    { id: 13, name: '朋友_节日礼物', type: '弹性', yearly: 2000, budgetScope: 'personal' },
    { id: 14, name: '朋友_赠礼', type: '弹性', yearly: 2000, budgetScope: 'personal' },
    { id: 15, name: '家人', type: '弹性', yearly: 5000, budgetScope: 'personal' },
    { id: 16, name: '服装鞋帽', type: '弹性', yearly: 6000, budgetScope: 'personal' },
    { id: 17, name: '美容美妆美发', type: '弹性', yearly: 6000, budgetScope: 'personal' },
    { id: 18, name: '体检', type: '弹性', yearly: 2000, budgetScope: 'personal' },
    { id: 19, name: '旅行', type: '弹性', yearly: 15000, budgetScope: 'personal' },
    { id: 20, name: '小零用', type: '弹性', yearly: 6000, budgetScope: 'personal' },
    { id: 21, name: '备用金', type: '弹性', yearly: 6000, budgetScope: 'personal' },
    { id: 22, name: '创业购置', type: '弹性', yearly: 5000, budgetScope: 'business' },
    { id: 23, name: '贷款－车贷', type: '刚性', yearly: 0, budgetScope: 'personal' },
    { id: 24, name: '社保', type: '刚性', yearly: 0, budgetScope: 'personal' }
  ];
}

// 固定「今天」，避免测试结果随真实日期变化
class FixedDate extends Date {
  constructor(...args) { if (args.length) super(...args); else super(2026, 11, 3, 12); }
  static now() { return new Date(2026, 11, 3, 12).getTime(); }
}
function upgradeHarness(opts = {}) {
  const byId = new Map();
  const cache = new Map(Object.entries(opts.storage || {}));
  const toasts = [];
  function makeEl(tag = 'div', id = '') {
    let _id = id;
    let _html = '';
    const classes = new Set();
    const el = {
      tagName: String(tag).toUpperCase(),
      children: [],
      parentElement: null,
      style: {},
      dataset: {},
      value: '',
      textContent: '',
      options: [],
      get innerHTML() { return _html; },
      set innerHTML(val) {
        _html = String(val ?? '');
        for (const m of _html.matchAll(/<textarea[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)) {
          const child = makeEl('textarea', m[1]);
          child.value = m[2];
        }
        for (const m of _html.matchAll(/<input[^>]*\bid="([^"]+)"[^>]*>/g)) {
          const child = makeEl('input', m[1]);
          const vmMatch = m[0].match(/\bvalue="([^"]*)"/);
          if (vmMatch) child.value = vmMatch[1];
        }
      },
      get id() { return _id; },
      set id(v) {
        if (_id && byId.get(_id) === el) byId.delete(_id);
        _id = String(v || '');
        if (_id) byId.set(_id, el);
      },
      get firstChild() { return el.children[0] || null; },
      get previousElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx > 0 ? el.parentElement.children[idx - 1] : null;
      },
      get nextElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 && idx < el.parentElement.children.length - 1 ? el.parentElement.children[idx + 1] : null;
      },
      set className(cls) {
        classes.clear();
        String(cls || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
      },
      get className() { return [...classes].join(' '); },
      classList: {
        add(...xs) { xs.forEach(x => classes.add(x)); },
        remove(...xs) { xs.forEach(x => classes.delete(x)); },
        contains(x) { return classes.has(x); },
        toggle(x, force) {
          if (force === true) { classes.add(x); return true; }
          if (force === false) { classes.delete(x); return false; }
          if (classes.has(x)) { classes.delete(x); return false; }
          classes.add(x); return true;
        }
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        el.children.push(child);
        if (child.id) byId.set(child.id, child);
        return child;
      },
      prepend(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        el.children.unshift(child);
        if (child.id) byId.set(child.id, child);
        return child;
      },
      insertAdjacentElement(pos, child) {
        if (!child || !el.parentElement) return child;
        if (child.parentElement) child.remove();
        const siblings = el.parentElement.children;
        const idx = siblings.indexOf(el);
        const insertAt = pos === 'afterend' ? idx + 1 : idx;
        siblings.splice(Math.max(0, insertAt), 0, child);
        child.parentElement = el.parentElement;
        if (child.id) byId.set(child.id, child);
        return child;
      },
      remove() {
        if (el.parentElement) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
        }
        if (_id && byId.get(_id) === el) byId.delete(_id);
      },
      addEventListener() {},
      getContext() { return {}; },
      scrollIntoView() {},
      closest() { return null; },
      querySelector(sel) {
        if (!sel) return null;
        if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
        if (sel.startsWith('.')) {
          const cls = sel.slice(1);
          return el.children.find(c => c.classList.contains(cls)) || null;
        }
        return null;
      },
      querySelectorAll(sel) {
        if (!sel || !sel.startsWith('.')) return [];
        const cls = sel.slice(1);
        return el.children.filter(c => c.classList.contains(cls));
      }
    };
    if (_id) byId.set(_id, el);
    return el;
  }

  const body = makeEl('body', 'docBody');
  const pageDashboard = makeEl('div', 'page-dashboard');
  const upgOverviewCockpit = makeEl('div', 'upgOverviewCockpit');
  pageDashboard.appendChild(upgOverviewCockpit);

  const pageCheckup = makeEl('div', 'page-checkup');
  const checkupOv = makeEl('div', 'checkupOv');
  checkupOv.className = 'overview-card';
  pageCheckup.appendChild(checkupOv);

  const pageReport = makeEl('div', 'page-report');
  const reportControls = makeEl('div', 'reportControls');
  reportControls.className = 'report-controls';
  const reportMode = makeEl('select', 'reportMode'); reportMode.value = 'month';
  const reportScope = makeEl('select', 'reportScope'); reportScope.value = '';
  const reportMonth = makeEl('select', 'reportMonth'); reportMonth.value = opts.reportMonth || '2026-11';
  const reportContent = makeEl('div', 'reportContent');
  pageReport.appendChild(reportControls);
  pageReport.appendChild(reportMode);
  pageReport.appendChild(reportScope);
  pageReport.appendChild(reportMonth);
  pageReport.appendChild(reportContent);

  const pageBudget = makeEl('div', 'page-budget');
  const annualScopeBudget = makeEl('div', 'annualScopeBudget');
  const budgetList = makeEl('div', 'budgetList');
  pageBudget.appendChild(annualScopeBudget);
  pageBudget.appendChild(budgetList);

  const pageAssets = makeEl('div', 'page-assets');
  const upgReceivablesLedger = makeEl('section', 'upgReceivablesLedger');
  pageAssets.appendChild(upgReceivablesLedger);

  [pageDashboard, pageCheckup, pageReport, pageBudget, pageAssets].forEach(p => body.appendChild(p));
  makeEl('div', 'syncStatus');
  makeEl('div', 'displayUser');

  const dummyParent = makeEl('div', '');
  const dummyElem = makeEl('div', '');
  dummyElem.parentElement = dummyParent;
  const locationObj = { hostname: '127.0.0.1', search: '?sandbox=1' };
  const docObj = {
    body,
    getElementById: id => byId.get(id) || (/^upg/.test(id) ? null : dummyElem),
    createElement: tag => makeEl(tag),
    querySelector: sel => sel.startsWith('#') ? (byId.get(sel.slice(1)) || null) : null,
    querySelectorAll: () => [],
    addEventListener() {},
    documentElement: { style: {} }
  };

  const context = vm.createContext({
    console, crypto, Date: FixedDate, Math, Number, String, Array, Object, Set, Map, JSON, RegExp, Error, URL, URLSearchParams, Intl,
    setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {},
    requestAnimationFrame(fn) { if (typeof fn === 'function') fn(); },
    localStorage: {
      getItem: k => cache.has(k) ? cache.get(k) : null,
      setItem: (k, v) => cache.set(k, String(v)),
      removeItem: k => cache.delete(k)
    },
    document: docObj,
    navigator: {},
    location: locationObj,
    confirm: () => true,
    Chart: function Chart() { return { destroy() {}, resize() {}, update() {}, stop() {} }; }
  });
  context.window = context;
  context.location = locationObj;
  context.addEventListener = () => {};
  context.toasts = toasts;
  context.supabase = { createClient: () => ({}) };

  vm.runInContext(source, context);
  vm.runInContext(`
    currentUser = 'demo_user';
    showToast = (m, t) => window.toasts.push({ m, t });
  `, context);

  const cats = opts.categories || build2026CategoriesFixture();
  const exps = opts.expenses || [
    { id: 'e0a', date: '2026-03-02', item: '季度房租含押金', amount: 24000, categoryId: 1, categoryName: '房租', type: '刚性', budgetScope: 'personal' },
    { id: 'e0b', date: '2026-06-05', item: '季度房租', amount: 18000, categoryId: 1, categoryName: '房租', type: '刚性', budgetScope: 'personal' },
    { id: 'e0c', date: '2026-09-05', item: '季度房租', amount: 18000, categoryId: 1, categoryName: '房租', type: '刚性', budgetScope: 'personal' },
    { id: 'e0d', date: '2026-02-14', item: '中端医疗保险', amount: 20000, categoryId: 5, categoryName: '保险_中端', type: '刚性', budgetScope: 'personal' },
    { id: 'e1', date: '2026-11-10', item: '外食午饭', amount: 1100, categoryId: 9, categoryName: '餐饮_外食/卖', type: '弹性', budgetScope: 'personal' },
    { id: 'e2', date: '2026-11-12', item: '买菜日用', amount: 3900, categoryId: 6, categoryName: '生活费', type: '日常', budgetScope: 'personal' },
    { id: 'e3', date: '2026-11-15', item: '社保', amount: 2000, categoryId: 24, categoryName: '社保', type: '刚性', budgetScope: 'personal' },
    { id: 'e4', date: '2026-11-18', item: '水电费', amount: 350, categoryId: 2, categoryName: '水电煤气话费物业费', type: '刚性', budgetScope: 'personal' },
    { id: 'e5', date: '2026-11-20', item: '个体户账务', amount: 380, categoryId: 3, categoryName: '公司代账费', type: '刚性', budgetScope: 'business' }
  ];
  const incs = opts.incomes || [
    { id: 'i1', date: '2026-11-28', item: '月度收入', type: '工资', amount: 25000 }
  ];
  const assetsData = opts.assets || [
    { id: 'bank', typeId: 'liquid', name: '活期银行卡', value: 40000 },
    { id: 'mmf', typeId: 'invest', name: '货币钱包', value: 15000 },
    { id: 'fund', typeId: 'invest', name: '指数基金', value: 300000 }
  ];
  const reviewDataInit = opts.reviewData || {
    version: 1,
    budgetYears: {
      '2026': { createdAt: '2026-01-01T00:00:00Z', original: cats, current: cats, history: [] }
    },
    months: {},
    pending: [],
    funds: {}
  };

  vm.runInContext(`
    categories = ${JSON.stringify(cats)};
    expenses = ${JSON.stringify(exps)};
    incomes = ${JSON.stringify(incs)};
    assets = ${JSON.stringify(assetsData)};
    reviewData = ${JSON.stringify(reviewDataInit)};
  `, context);

  vm.runInContext(upgradeSource, context);

  return {
    run: s => vm.runInContext(s, context),
    window: context,
    byId,
    cache,
    toasts
  };
}

test('upgrade.js: default monthly variable target is 8700 and migrates stale 6000/6500 caches while preserving custom targets', () => {
  // 1. Fresh state defaults to 8700
  const fresh = upgradeHarness();
  fresh.run('window.renderDashboard()');
  const overviewFresh = fresh.byId.get('upgOverviewCockpit').innerHTML;
  assert.match(overviewFresh, /目标 ¥8,700/);
  assert.match(overviewFresh, /2026 原年度预算 16 项月均/);

  // 2. Stale legacy 6000 & 6500 caches (without varTargetVersion >= 2) auto-migrate to 8700
  for (const staleVal of [6000, 6500]) {
    const legacy = upgradeHarness({
      storage: {
        'finance_sbx_demo_user_prefs': JSON.stringify({ varMonthlyTarget: staleVal, capPreMove: staleVal })
      }
    });
    legacy.run('window.renderDashboard()');
    const html = legacy.byId.get('upgOverviewCockpit').innerHTML;
    assert.match(html, /目标 ¥8,700/);
    const migratedPrefs = JSON.parse(legacy.cache.get('finance_sbx_demo_user_prefs'));
    assert.equal(migratedPrefs.varTargetVersion, 2);
    assert.equal(migratedPrefs.varTargetMode, 'budget2026');
    assert.equal(migratedPrefs.varMonthlyTarget, null);
  }

  // 3. Explicit custom target (e.g. 7200) is preserved across migration & modal application
  const custom = upgradeHarness({
    storage: {
      'finance_sbx_demo_user_prefs': JSON.stringify({ varMonthlyTarget: 7200, capPreMove: 7200 })
    }
  });
  custom.run('window.renderDashboard()');
  assert.match(custom.byId.get('upgOverviewCockpit').innerHTML, /目标 ¥7,200/);
  assert.match(custom.byId.get('upgOverviewCockpit').innerHTML, /自定义月度目标/);

  // 4. Target modal shows 2026 default recommendation and excludes 6000/6500 preset cards
  fresh.run('window.upgOpenVarTargetModal()');
  const modalHtml = fresh.byId.get('upgVarTargetModal').innerHTML;
  assert.match(modalHtml, /2026 原年度预算月均（默认推荐）/);
  assert.match(modalHtml, /¥8,700\/月/);
  assert.doesNotMatch(modalHtml, /2027 新计划精确加总|10-31 规划|6,500/);

  // 5. Applying custom value updates cockpit and saves varTargetVersion: 2
  fresh.run('window.upgApplyVarTarget(7500)');
  assert.match(fresh.byId.get('upgOverviewCockpit').innerHTML, /目标 ¥7,500/);
  const savedCustom = JSON.parse(fresh.cache.get('finance_sbx_demo_user_prefs'));
  assert.equal(savedCustom.varTargetMode, 'custom');
  assert.equal(savedCustom.varTargetVersion, 2);
  assert.equal(savedCustom.varMonthlyTarget, 7500);
});

test('upgrade.js: dining benchmark aligns to 2026 budget (¥500/月) across 2026-11 review, auto-bleed, and AI prompt', () => {
  const h = upgradeHarness({ reportMonth: '2026-11' });
  h.run('window.renderReport()');
  const reviewHtml = h.byId.get('upgDeepReviewPanel').innerHTML;
  assert.match(reviewHtml, /比今年月均预算 ¥500 高出 ¥600\.00/);
  assert.match(reviewHtml, /外食慢慢往今年月均预算 ¥500 靠拢/);
  assert.match(reviewHtml, /2026预算\/月.*¥500/);
  assert.doesNotMatch(reviewHtml, /明年每月 ¥600|2027目标|2027 新计划|¥6,500/);

  // AI prompt modal uses 2026 budget ¥500/月
  h.run(`window.upgOpenPromptModal('2026-11', '2026-11-01', '2026-11-30', '')`);
  const promptText = h.byId.get('upgAiPromptText').value;
  assert.match(promptText, /2026年预算 ¥500\/月/);
  assert.doesNotMatch(promptText, /2027目标 ¥600/);

  // Another month auto-bleed compares dynamically against 500
  const autoH = upgradeHarness({
    reportMonth: '2026-12',
    expenses: [
      { id: 'd1', date: '2026-12-01', item: '外卖', amount: 650, categoryId: 9, categoryName: '餐饮_外食/卖', type: '弹性', budgetScope: 'personal' }
    ]
  });
  autoH.run('window.renderReport()');
  const autoHtml = autoH.byId.get('upgDeepReviewPanel').innerHTML;
  assert.match(autoHtml, /比今年月均预算 ¥500 高出 ¥150\.00/);
  assert.doesNotMatch(autoHtml, /明年每月 ¥600/);
});

test('upgrade.js: checkup business notes align to 2026 budget (¥9,000 & ¥5,000) and 2027 builder folds after budgetList', () => {
  const h = upgradeHarness();
  h.run('window.renderBudgetCheckup()');
  const checkupHtml = h.byId.get('upgThreeTrackCheckup').innerHTML;
  assert.match(checkupHtml, /2026 年度预算 ¥6,000（月均 ¥500）/);
  assert.match(checkupHtml, /2026 年度预算 ¥9,000\/年/);
  assert.match(checkupHtml, /2026 年度预算 ¥5,000\/年/);
  assert.doesNotMatch(checkupHtml, /2027 预计 ¥3,000|2027 建议控制在 ¥6,000|2027 建议控制在 ¥600/);

  h.run('window.renderBudgetStatus()');
  const builderEl = h.byId.get('upgBudget2027Builder');
  assert.ok(builderEl);
  assert.equal(builderEl.previousElementSibling.id, 'budgetList');
  assert.match(builderEl.innerHTML, /<details class="upg-draft-2027-details" ontoggle=/);
  assert.doesNotMatch(builderEl.innerHTML, /<details class="upg-draft-2027-details" open/);
  assert.match(builderEl.innerHTML, /年预算 · 全年 ¥/);
  assert.match(builderEl.innerHTML, /还没保存/);
  assert.match(builderEl.innerHTML, /每月（× 12）/);
});

test('upgrade.js: cashflow calendar replaces stale default burn, switches basis, and derives recurring nodes dynamically', () => {
  const h = upgradeHarness({
    storage: {
      'finance_sbx_demo_user_cashflow_sim': JSON.stringify({ livingBurn: 6000, newRentMonthly: 4000 })
    }
  });
  h.run('window.renderAssets()');
  const cfHtml = h.byId.get('upgCashflowCalendar').innerHTML;
  assert.match(cfHtml, /每月基础开销（元\/月）/);
  assert.doesNotMatch(cfHtml, /自己填的金额/);
  assert.match(cfHtml, /按预算估/);
  assert.match(cfHtml, /换房后预估月租（试算用，元\/月）/);
  assert.doesNotMatch(cfHtml, /🔗 同步 2027 预算|2027 新租目标月租/);
  // Dynamically inferred from authenticated ledger history
  assert.match(cfHtml, /12-05 本期房租/);
  assert.match(cfHtml, /02-14 中端保险续期/);
  assert.match(cfHtml, /2027-03 旧押金退回 \+¥6,000/);

  // 手动填写后可一键切回按预算估：16 项 104,400 + 创业 5,000 + 水电通信（扣掉单列的宽带）
  h.run('window.upgUpdateCashflowSim({ livingBurn: 5500 })');
  assert.match(h.byId.get('upgCashflowCalendar').innerHTML, /<strong>¥5,500<\/strong>/);
  h.run(`window.upgSetBurnBasis('budget')`);
  assert.match(h.byId.get('upgCashflowCalendar').innerHTML, /（按年度预算）/);
  assert.doesNotMatch(h.byId.get('upgCashflowCalendar').innerHTML, /<strong>¥5,500<\/strong>（自己填的金额）/);
});

test('upgrade.js: budget with monthly/fixed split commits exact totals and drives the matching year only', async () => {
  const h = upgradeHarness();
  h.run(`
    globalThis.confirm = () => true;
    globalThis.__saved = null;
    rvSave = async (next) => { reviewData = next; globalThis.__saved = next; return true; };
    window.renderBudgetStatus();
  `);
  const Y = 2027;
  for (const c of build2026CategoriesFixture()) h.run(`window.upgUpdate2027Cat(${c.id}, 'monthly', 0); window.upgUpdate2027Cat(${c.id}, 'fixed', 0)`);
  h.run(`window.upgUpdate2027Cat(3, 'fixed', 2900); window.upgUpdate2027Cat(6, 'monthly', 1800); window.upgUpdate2027Cat(9, 'monthly', 1000); window.upgUpdate2027Cat(21, 'monthly', 500); window.upgUpdate2027Cat(21, 'fixed', 4000)`);
  await h.run('window.upgCommit2027Budget()');
  const saved = JSON.parse(h.run(`JSON.stringify(__saved.budgetYears['${Y}'].current)`));
  const get = id => saved.find(c => c.id === id);
  assert.equal(get(3).yearly, 2900);
  assert.equal(get(6).yearly, 21600);
  assert.equal(get(21).yearly, 10000);
  assert.equal(get(21).monthly, 500);
  assert.equal(saved.reduce((t, c) => t + c.yearly, 0), 2900 + 21600 + 12000 + 10000);
  // 2026 年预算原样不动
  assert.equal(h.run(`reviewData.budgetYears['2026'].current.find(c => c.id === 9).yearly`), 6000);
});

test('review.js: adding or removing a category keeps the year budget amounts', () => {
  const h = upgradeHarness();
  h.run(`
    reviewData.budgetYears['2027'] = { createdAt: '', original: [], current: categories.map(c => ({ ...c, yearly: c.id === 6 ? 21600 : c.yearly, ...(c.id === 6 ? { monthly: 1800 } : {}) })), history: [] };
  `);
  const c6 = JSON.parse(h.run(`JSON.stringify(rvBudget(2027).find(c => c.id === 6))`));
  assert.equal(c6.yearly, 21600);
  assert.equal(h.run(`rvYearly(categories.find(c => c.id === 6), 2027)`), 21600);
  assert.equal(h.run(`rvYearly(categories.find(c => c.id === 6), 2026)`), 24000);
  h.run(`globalThis.__c = { yearly: 21600, monthly: 1800 }; rvSetYearly(__c, 12000)`);
  assert.equal(h.run('__c.monthly * 12 <= __c.yearly'), true);
});

test('upgrade.js: v2 prefs omitting varTargetMode preserves positive varMonthlyTarget, dynamic dining & checkup year react live, and pre-hydration cashflow_sim does not lock stale sum', () => {
  // 1. { varMonthlyTarget: 7200, varTargetVersion: 2 } without varTargetMode resolves to 7200 (custom)
  const v2OmitMode = upgradeHarness({
    storage: {
      'finance_sbx_demo_user_prefs': JSON.stringify({ varMonthlyTarget: 7200, varTargetVersion: 2 })
    }
  });
  v2OmitMode.run('window.renderDashboard()');
  const v2Html = v2OmitMode.byId.get('upgOverviewCockpit').innerHTML;
  assert.match(v2Html, /目标 ¥7,200/);
  assert.match(v2Html, /自定义月度目标/);

  // 2. Dynamic cat 9 budget edit (6000 -> 7200) updates 2026-11 dining comparison & action
  const dynDining = upgradeHarness({ reportMonth: '2026-11' });
  dynDining.run(`
    categories.find(c => c.id === 9).yearly = 7200;
    reviewData.budgetYears['2026'].current.find(c => c.id === 9).yearly = 7200;
    window.renderReport();
  `);
  const dynReviewHtml = dynDining.byId.get('upgDeepReviewPanel').innerHTML;
  assert.match(dynReviewHtml, /比今年月均预算 ¥600 高出 ¥500\.00/);
  assert.match(dynReviewHtml, /外食慢慢往今年月均预算 ¥600 靠拢/);

  // 3. Checkup year switch (2025) reflects 2025 年度预算 instead of hardcoded 2026
  dynDining.run(`window.upgSetCheckupYear('2025')`);
  const checkup2025Html = dynDining.byId.get('upgThreeTrackCheckup').innerHTML;
  assert.match(checkup2025Html, /2025 年度预算/);
  assert.doesNotMatch(checkup2025Html, /2026 年度预算/);

  // 4. Pre-hydration cashflow_sim (categories.length < 24) does not lock 8200 once 24 categories hydrate
  const preCats = build2026CategoriesFixture().slice(0, 22).map(c => c.id === 19 ? { ...c, yearly: 9000 } : c);
  const preHydration = upgradeHarness({
    categories: preCats,
    reviewData: { version: 1, budgetYears: {}, months: {}, pending: [], funds: {} },
    storage: {
      'finance_sbx_demo_user_cashflow_sim': JSON.stringify({ livingBurn: 6000, newRentMonthly: 4000 })
    }
  });
  preHydration.run('window.renderAssets()');
  assert.match(preHydration.byId.get('upgCashflowCalendar').innerHTML, /每月基础开销/);
  const preCache = JSON.parse(preHydration.cache.get('finance_sbx_demo_user_cashflow_sim'));
  assert.equal(preCache.livingBurn, 6000);
  assert.equal(preCache.simVersion, undefined);

  // Hydrate full 24 backup categories -> the estimate stays live, nothing gets locked in storage
  const fullCats = build2026CategoriesFixture();
  preHydration.run(`
    categories = ${JSON.stringify(fullCats)};
    reviewData.budgetYears['2026'] = { createdAt: '2026-01-01T00:00:00Z', original: categories, current: categories, history: [] };
    window.renderAssets();
  `);
  assert.doesNotMatch(preHydration.byId.get('upgCashflowCalendar').innerHTML, /自己填的金额/);
  const postCache = JSON.parse(preHydration.cache.get('finance_sbx_demo_user_cashflow_sim'));
  assert.equal(postCache.simVersion, undefined);
});

test('public repository files contain zero hardcoded personal names, medical history, card digits, or private balances', () => {
  const files = ['index.html', 'review.js', 'review.css', 'upgrade.js', 'upgrade.css'];
  // Patterns constructed dynamically so the test file itself never embeds literal private identifiers
  const forbidden = new RegExp([
    ['\u738b', '\u6167'].join(''),
    ['\u5c0f', '\u738b'].join(''),
    ['Ja', 'son'].join(''),
    ['\u4e73', '\u817a'].join(''),
    ['\u80bf', '\u7624'].join(''),
    ['\u95ee', '\u5b89'].join(''),
    ['\u6d59', '\u4e00'].join(''),
    ['\u5929', '\u5f18'].join(''),
    ['\u5f18', '\u94b1\u5305'].join(''),
    ['\u5f18', '\u8fd0\u5b9d'].join(''),
    ['\u7eb3', '\u65af\u8fbe\u514b'].join(''),
    ['47', '93'].join(''),
    ['620', '303'].join(''),
    ['788', '168'].join(''),
    ['724', '859'].join(''),
    ['334', '179'].join(''),
    ['67', '598'].join('')
  ].join('|'), 'i');
  for (const name of files) {
    const content = fs.readFileSync(__dirname + '/' + name, 'utf8');
    const hit = content.match(forbidden);
    assert.equal(hit, null, `Public file ${name} leaked private pattern: ${hit && hit[0]}`);
  }
});

function authCallbackHarness({ hash = '', search = '', session = null, fireEarlyEvent = null } = {}) {
  const loc = { origin: 'https://example.github.io', pathname: '/finance/', hash, search };
  const notices = { innerHTML: '', style: {}, hidden: true, classList: { add(c) { if (c === 'hidden') notices.hidden = true; }, remove(c) { if (c === 'hidden') notices.hidden = false; }, contains(c) { return c === 'hidden' ? notices.hidden : false; } } };
  const modals = new Map();
  const toasts = [];
  const replacedUrls = [];
  let authCb = null;
  let profilePickerCalls = 0;
  const db = {
    auth: {
      onAuthStateChange(cb) {
        authCb = cb;
        if (fireEarlyEvent) cb(fireEarlyEvent, session);
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async getSession() { return { data: { session }, error: null }; },
      async setSession() { return { data: { session }, error: null }; },
      async verifyOtp() { return { data: { session }, error: session ? null : { message: 'otp_expired' } }; }
    },
    from() { return { select() { return this; } }; }
  };
  const makeNode = () => ({ value: '', style: {}, innerHTML: '', textContent: '', classList: { add() {}, remove() {}, contains() { return false; } }, querySelector() { return null; }, addEventListener() {}, remove() {} });
  const cache = new Map();
  const context = vm.createContext({
    console, crypto, Date, URLSearchParams,
    setTimeout(fn) { fn(); }, clearTimeout() {}, setInterval() {}, clearInterval() {},
    localStorage: { getItem: k => cache.get(k) || null, setItem: (k, v) => cache.set(k, v), removeItem: k => cache.delete(k) },
    history: { replaceState(_s, _t, u) { replacedUrls.push(u); loc.hash = ''; loc.search = ''; } },
    window: {
      location: loc,
      supabase: {
        createClient() {
          // Simulate supabase-js v2.75.0 stripping URL hash during _initialize() BEFORE window.onload
          loc.hash = '';
          return db;
        }
      },
      addEventListener() {}
    },
    document: {
      body: { appendChild(el) { if (el && el.id) modals.set(el.id, el); } },
      createElement() { const el = makeNode(); el.remove = () => { if (el.id) modals.delete(el.id); }; return el; },
      getElementById(id) {
        if (id === 'loginAuthNotice') return notices;
        if (modals.has(id)) return modals.get(id);
        return null;
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {},
      documentElement: { style: {} }
    },
    navigator: {}, location: loc, confirm: () => true
  });
  vm.runInContext(source, context);
  context.showToast = (m, t) => toasts.push({ m, t });
  context.afterAuthEnterProfilePicker = async () => { profilePickerCalls += 1; };
  return { context, loc, notices, modals, toasts, replacedUrls, getAuthCb: () => authCb, getProfilePickerCalls: () => profilePickerCalls };
}

test('password recovery captures hash before createClient strips it and opens recovery modal instead of profile picker', async () => {
  const h = authCallbackHarness({
    hash: '#access_token=tok_abc&refresh_token=ref_def&type=recovery',
    session: { user: { id: 'uid-1', email: 'demo@example.com' } },
    fireEarlyEvent: 'PASSWORD_RECOVERY'
  });
  // Confirm createClient stripped window.location.hash before window.onload ran
  assert.equal(h.loc.hash, '');
  assert.ok(h.modals.has('recoveryPasswordModal'));
  await h.context.window.onload();
  assert.ok(h.modals.has('recoveryPasswordModal'));
  assert.equal(h.getProfilePickerCalls(), 0);
  assert.match(h.modals.get('recoveryPasswordModal').innerHTML, /demo@example\.com/);
});

test('expired or invalid recovery link shows visible notice on login page instead of silent blank form', async () => {
  const h = authCallbackHarness({
    hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    session: null
  });
  assert.equal(h.loc.hash, '');
  await h.context.window.onload();
  assert.equal(h.notices.hidden, false);
  assert.match(h.notices.innerHTML, /已过期|已失效/);
  assert.ok(h.toasts.some(t => t.t === 'error' && /过期|失效/.test(t.m)));
  assert.ok(h.replacedUrls.includes('https://example.github.io/finance/'));
  assert.equal(h.modals.has('recoveryPasswordModal'), false);
});

test('password visibility toggle switches input type and button state across login, change-password, and recovery modals', () => {
  const h = authCallbackHarness({});
  const input = { type: 'password' };
  const attrs = {};
  const btn = { textContent: '显示', setAttribute(k, v) { attrs[k] = v; } };
  h.context.document.getElementById = (id) => (id === 'newPassword' ? input : null);
  h.context.togglePasswordVisibility('newPassword', btn);
  assert.equal(input.type, 'text');
  assert.equal(btn.textContent, '隐藏');
  assert.equal(attrs['aria-pressed'], 'true');
  h.context.togglePasswordVisibility('newPassword', btn);
  assert.equal(input.type, 'password');
  assert.equal(btn.textContent, '显示');
  assert.equal(attrs['aria-pressed'], 'false');

  // Verify HTML markup in modals includes toggle buttons for all password inputs
  const html = fs.readFileSync(__dirname + '/index.html', 'utf8');
  assert.match(html, /togglePasswordVisibility\('loginPassword', this\)/);
  assert.match(html, /togglePasswordVisibility\('oldPassword', this\)/);
  assert.match(html, /togglePasswordVisibility\('newPassword', this\)/);
  assert.match(html, /togglePasswordVisibility\('newPassword2', this\)/);
  assert.match(html, /togglePasswordVisibility\('recoveryNewPassword', this\)/);
  assert.match(html, /togglePasswordVisibility\('recoveryNewPassword2', this\)/);
});

test('upgrade.js: budget breakdown notes persist on commit and render in budget table & editor', async () => {
  const h = upgradeHarness();
  h.run(`
    globalThis.confirm = () => true;
    globalThis.__saved = null;
    rvSave = async (next) => { reviewData = next; globalThis.__saved = next; return true; };
    window.renderBudgetStatus();
  `);
  h.run(`
    window.upgUpdate2027Cat(2, 'monthly', 450);
    window.upgUpdate2027Cat(2, 'fixed', 1500);
    window.upgUpdate2027Cat(2, 'note', '450×12，冬天取暖另加 1,500');
  `);
  await h.run('window.upgCommit2027Budget()');
  const savedCat2 = JSON.parse(h.run(`JSON.stringify(__saved.budgetYears['2027'].current.find(c => c.id === 2))`));
  assert.equal(savedCat2.yearly, 6900);
  assert.equal(savedCat2.monthly, 450);
  assert.equal(savedCat2.note, '450×12，冬天取暖另加 1,500');

  // Verify editor markup renders the note input cleanly
  const editorHtml = h.byId.get('upgBudget2027Builder').innerHTML;
  assert.match(editorHtml, /明细 \/ 怎么定的/);
  assert.match(editorHtml, /450×12，冬天取暖另加 1,500/);

  // Verify #budgetList table renders the note column when switched to 2027
  h.run(`
    const thead = { innerHTML: '' };
    const tbody = { innerHTML: '' };
    document.getElementById('budgetList').querySelector = (sel) => sel.includes('thead') ? thead : tbody;
    globalThis.__bHead = thead;
    globalThis.__bBody = tbody;
    scopeBudgetYear = 2027;
    window.renderBudgetStatus();
  `);
  assert.match(h.run('__bHead.innerHTML'), /明细 \/ 怎么定的/);
  assert.match(h.run('__bBody.innerHTML'), /450×12，冬天取暖另加 1,500/);
  assert.match(h.run('__bBody.innerHTML'), /每月 ¥450 × 12 \+ 每年 ¥1,500/);
  assert.match(h.run('__bBody.innerHTML'), /data-label="明细 \/ 怎么定的"/);
  assert.match(h.run('__bBody.innerHTML'), /data-label="年度剩余"/);
});

test('mobile ergonomics: upgrade.css sets 16px inputs to prevent iOS zoom and turns budget table into cards on narrow screens', () => {
  const css = fs.readFileSync(__dirname + '/upgrade.css', 'utf8');
  assert.match(css, /@media\s*\(max-width:\s*768px\)/);
  assert.match(css, /font-size:\s*16px\s*!important/);
  assert.match(css, /#budgetList\s+\.upg-budget-list-table\s+tr/);
  assert.doesNotMatch(css, /#budgetList\s+\.rv-table\s+td:nth-child\(n\+2\)/);
  assert.match(css, /#budgetList\s+\.upg-budget-list-table\s+td\s*\{[\s\S]*white-space:\s*normal\s*!important/);
});

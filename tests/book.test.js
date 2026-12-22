// 預約頁檢查：node tests/book.test.js（在 book 資料夾）或 node book/tests/book.test.js（在主 repo）
// 1. holidays.js 的 HOLIDAYS／COVER 格式。打錯時 index.html 會默默略過那一行，病人就約得到停診的時段，所以要在這裡擋。
// 2. 字級下限 12px：手機上 9px、11px 的小字長輩看不清楚。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
process.env.TZ = 'Asia/Taipei'; // 換到別的時區的電腦跑，結果也要一樣

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

// 從 index.html 讀出醫師與排班，跟頁面用同一份設定
function constOf(name) {
  const m = html.match(new RegExp('const ' + name + ' = (\\{[^\\n]*\\});'));
  if (!m) throw new Error('index.html 找不到 const ' + name);
  return vm.runInNewContext('(' + m[1] + ')');
}
const DOCTORS = constOf('DOCTORS');
const DOC = constOf('DOC');
const DOC_NEXT = constOf('DOC_NEXT');
const SESS = { '早診': 'AM', '午診': 'PM', '晚診': 'EVE' };
const NAMES = Object.values(DOCTORS).map(d => d.name);

function realDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
}
// 這一天這一診原本排誰（沒有門診回傳 null）
function scheduled(dt, sess) {
  const c = (dt >= realDate(DOC_NEXT.from) ? DOC_NEXT : DOC)[SESS[sess]][dt.getDay()];
  return DOCTORS[c] ? c : null;
}

function checkHolidays(list) {
  const errs = [];
  const seen = new Set();
  (list || []).forEach(raw => {
    const line = String(raw).trim();
    const where = '停診「' + raw + '」';
    if (seen.has(line)) errs.push(where + '重複');
    seen.add(line);
    const parts = line.split(/\s+/);
    if (parts.length > 2) { errs.push(where + '多了字，格式是「年-月-日」或「年-月-日 早診」'); return; }
    const dt = realDate(parts[0]);
    if (!dt) { errs.push(where + '日期要寫成 2026-12-25 這種格式，而且要是真的日期'); return; }
    if (parts[1] === undefined) return;
    if (!SESS[parts[1]]) { errs.push(where + '診別只能寫早診、午診、晚診'); return; }
    if (!scheduled(dt, parts[1])) errs.push(where + '那天原本就沒有' + parts[1]);
  });
  return errs;
}

function checkCover(list, holidays) {
  const errs = [];
  const off = new Set((holidays || []).map(h => String(h).trim()));
  const seen = new Set();
  (list || []).forEach(raw => {
    const line = String(raw).trim();
    const where = '代診「' + raw + '」';
    const parts = line.split(/\s+/);
    if (parts.length !== 3) { errs.push(where + '格式是「年-月-日 早診 醫師全名」，中間用空格隔開'); return; }
    const [date, sess, who] = parts;
    const dt = realDate(date);
    if (!dt) { errs.push(where + '日期要寫成 2026-12-14 這種格式，而且要是真的日期'); return; }
    if (!SESS[sess]) { errs.push(where + '診別只能寫早診、午診、晚診'); return; }
    const code = Object.keys(DOCTORS).find(k => DOCTORS[k].name === who);
    if (!code) { errs.push(where + '醫師要寫全名：' + NAMES.join('或')); return; }
    const orig = scheduled(dt, sess);
    if (!orig) errs.push(where + '那天原本就沒有' + sess);
    else if (orig === code) errs.push(where + '那一診本來就是' + who);
    if (off.has(date) || off.has(date + ' ' + sess)) errs.push(where + '那一診已經停診，代診不會生效，請刪掉其中一行');
    if (seen.has(date + ' ' + sess)) errs.push(where + '同一診寫了兩次');
    seen.add(date + ' ' + sess);
  });
  return errs;
}

let fail = 0;
function expect(name, ok, detail) {
  if (ok) return;
  fail++;
  console.log('✗ ' + name + (detail ? '\n    ' + detail : ''));
}

// ---- 自我測試：故意打錯的寫法一定要被抓到 ----
const BAD = [
  ['停診寫夜診', checkHolidays(['2026-12-15 夜診'])],
  ['停診日期不存在', checkHolidays(['2026-02-30'])],
  ['停診日期少補零', checkHolidays(['2026-1-1'])],
  ['停診那天原本沒那一診', checkHolidays(['2026-12-13 午診'])], // 週日沒有午診
  ['代診寫夜診', checkCover(['2026-12-14 夜診 李品翰醫師'])],
  ['代診醫師名打錯', checkCover(['2026-12-14 晚診 李品瀚醫師'])],
  ['代診只寫姓', checkCover(['2026-12-14 晚診 李醫師'])],
  ['代診少了醫師', checkCover(['2026-12-14 晚診'])],
  ['代診給原本的醫師', checkCover(['2026-12-14 晚診 林彥廷醫師'])], // 週一晚診本來就是林醫師
  ['代診那一診已停診', checkCover(['2026-12-16 晚診 李品翰醫師'], ['2026-12-16 晚診'])],
  ['新班表：週日沒有早診', checkHolidays(['2027-01-03 早診'])],
  ['新班表：代診給原本的醫師', checkCover(['2027-01-07 早診 李品翰醫師'])], // 2027 起週四早診是李醫師
  ['代診那天整天停診', checkCover(['2026-12-16 晚診 李品翰醫師'], ['2026-12-16'])],
];
BAD.forEach(([name, errs]) => expect('自我測試：' + name + '應該報錯', errs.length > 0));
const GOOD = [
  ['停診整天', checkHolidays(['2026-12-25'])],
  ['停診早診', checkHolidays(['2026-12-13 早診'])],
  ['代診', checkCover(['2026-12-14 晚診 李品翰醫師'])],
];
GOOD.forEach(([name, errs]) => expect('自我測試：' + name + '不該報錯', errs.length === 0, errs.join('；')));

// ---- 檢查真正的 holidays.js ----
const win = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'holidays.js'), 'utf8'), { window: win });
checkHolidays(win.HOLIDAYS).concat(checkCover(win.COVER, win.HOLIDAYS)).forEach(e => expect('holidays.js：' + e, false));

// ---- 字級下限 12px ----
const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [, ''])[1];
[...css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].forEach(m => {
  const line = css.slice(0, m.index).split('\n').length;
  expect('字級 ' + m[1] + 'px 小於 12px（style 第 ' + line + ' 行）', Number(m[1]) >= 12);
});

// ---- 排班與送出訊息：把 index.html 的主程式放進 node 跑，時間固定在 2026-12-14（一）09:30 ----
// 頁面程式碼不改結構，這裡用最小的假 DOM 讓它能執行；停診與代診用下面的固定資料，不受 holidays.js 影響。
function loadPage(opts) {
  const NOW = ((opts && opts.now) || new Date(2026, 11, 14, 9, 30)).getTime();
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(NOW); }
    static now() { return NOW; }
  }
  const noop = () => {};
  function el() {
    const t = { value: '', hidden: false, textContent: '', innerHTML: '', dataset: {}, style: { setProperty: noop },
      classList: { add: noop, remove: noop, toggle: noop, contains: () => false } };
    return new Proxy(t, {
      get: (o, k) => (k in o || typeof k === 'symbol') ? o[k] : () => el(),
      set: (o, k, v) => { o[k] = v; return true; },
    });
  }
  const els = {};
  const document = {
    getElementById: id => els[id] || (els[id] = el()),
    createElement: el, querySelector: el, querySelectorAll: () => [],
    body: el(), addEventListener: noop, write: noop, execCommand: noop, hidden: false, activeElement: null,
  };
  const ctx = {
    Date: FakeDate, document, URLSearchParams,
    location: { search: (opts && opts.search) || '', pathname: '/book/', hash: '' },
    localStorage: { getItem: k => (opts && opts.store && opts.store[k]) || null, setItem: noop, removeItem: noop },
    navigator: { userAgent: (opts && opts.ua) || '', maxTouchPoints: (opts && opts.touch) || 0 }, matchMedia: () => ({ matches: true }),
    setTimeout: noop, setInterval: noop, requestAnimationFrame: noop, addEventListener: noop,
    HOLIDAYS: (opts && opts.holidays) || ['2026-12-25', '2026-12-16 晚診', '2026-12-19'],
    COVER: ['2026-12-21 晚診 李品翰醫師'].concat((opts && opts.cover) || []),
  };
  if (opts && opts.noHolidays) delete ctx.HOLIDAYS; // 模擬 holidays.js 沒載入
  ctx.window = ctx;
  const main = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('===== 設定區 ====='));
  vm.runInNewContext(main + '\nglobalThis.__T = { st, ITEMS, S };', ctx);
  ctx.$ = document.getElementById;
  ctx.item = name => ctx.__T.ITEMS.find(i => i.name === name);
  return ctx;
}

const P = loadPage();
const on = (name, date) => P.sessionsOn(P.item(name), P.parse(date)).join(',');
[
  ['當天早診已過截止時間，只剩午診晚診', on('健保門診', '2026-12-14'), 'PM,EVE'],
  ['週二三診都開', on('健保門診', '2026-12-15'), 'AM,PM,EVE'],
  ['腸胃鏡只排林醫師的診', on('腸胃鏡／痔瘡諮詢', '2026-12-15'), 'AM,PM'],
  ['整天停診', on('健保門診', '2026-12-25'), ''],
  ['只停晚診', on('健保門診', '2026-12-16'), 'AM,PM'],
  ['週日只有早診', on('健保門診', '2026-12-13'), 'AM'],
  ['代診後林醫師的項目約不到', on('腸胃鏡／痔瘡諮詢', '2026-12-21'), ''],
  ['代診後李醫師的項目多了晚診', on('傷口照護', '2026-12-21'), 'AM,PM,EVE'],
  ['代診醫師名字', P.doctorOf('EVE', P.parse('2026-12-21')), '李品翰醫師'],
].forEach(([name, got, want]) => expect('排班：' + name, got === want, '得到「' + got + '」，應該是「' + want + '」'));

// 2027-01-01 起換新班表（YT 2026-12-22）：週日固定休診；週三午診改林醫師；週四早診李醫師，午診、晚診林醫師
{
  const p = loadPage({ now: new Date(2026, 11, 22, 7, 0), holidays: [] });
  const who = (d, item) => p.sessionsOn(p.item(item || '健保門診'), p.parse(d)).map(s => s + p.doctorOf(s, p.parse(d))[0]).join(',');
  [
    ['12/27 週日還有早診', who('2026-12-27'), 'AM林'],
    ['12/31 週四照舊班表', who('2026-12-31'), 'AM林,PM林,EVE李'],
    ['1/1 週五不變', who('2027-01-01'), 'AM林,PM李,EVE李'],
    ['1/2 週六不變', who('2027-01-02'), 'AM李'],
    ['1/3 週日休診', who('2027-01-03'), ''],
    ['1/4 週一不變', who('2027-01-04'), 'AM李,PM李,EVE林'],
    ['1/5 週二不變', who('2027-01-05'), 'AM林,PM林,EVE李'],
    ['12/30 週三照舊班表', who('2026-12-30'), 'AM李,PM李,EVE林'],
    ['1/6 週三午診改林醫師', who('2027-01-06'), 'AM李,PM林,EVE林'],
    ['1/6 腸胃鏡諮詢多了午診', who('2027-01-06', '腸胃鏡／痔瘡諮詢'), 'PM林,EVE林'],
    ['1/7 週四新班表', who('2027-01-07'), 'AM李,PM林,EVE林'],
    ['1/7 腸胃鏡諮詢只有午診晚診', who('2027-01-07', '腸胃鏡／痔瘡諮詢'), 'PM林,EVE林'],
    ['1/7 傷口照護只有早診', who('2027-01-07', '傷口照護'), 'AM李'],
  ].forEach(([name, got, want]) => expect('新班表：' + name, got === want, '得到「' + got + '」，應該是「' + want + '」'));
  expect('時刻表：換班表前新舊都列', html.includes('schedTables()') && p.schedTables().length === 2);
  const after = loadPage({ now: new Date(2027, 0, 1, 7, 0), holidays: [] });
  const t = after.schedTables();
  expect('時刻表：1/1 起只列新班表', t.length === 1 && t[0][1].AM === '-ABAABA', JSON.stringify(t));
  // 週六、週日沒門診的格子都寫「休」，兩天顯示方式一致（YT 2026-12-22）
  const cells = after.$('schedule').innerHTML.split('<div class="time">').slice(1).map(r => r.split('<div class="cell">').slice(1).map(c => c.replace(/<[^>]+>/g, '')).join(''));
  expect('時刻表：週末沒門診的格子都寫休', cells.join(',') === '休李林李李林李,休李林林林李休,休林李林林李休', cells.join(','));
}

// 近期停診公告：整天停診但那天本來只有一診（週六、週日只有早診），寫那一診，不寫「全天」（YT 2026-11-19）
const notice = P.$('notice-list').innerHTML;
[
  ['週六整天停診寫早診', '12月19日（週六）早診，<b>停診</b>'],
  ['平日整天停診寫全天', '12月25日（週五）全天，<b>停診</b>'],
].forEach(([name, want]) => expect('停診公告：' + name, notice.includes(want), '公告內容：' + notice));

// 依序填好表單後比對整段訊息
function msgOf(page, fill) {
  const st = page.__T.st;
  Object.assign(st, { typed: true, isNew: false, item: null, date: null, session: null }, fill.st);
  Object.entries(fill.val || {}).forEach(([id, v]) => { page.$(id).value = v; });
  return page.message();
}
const M = [
  ['複診', msgOf(loadPage(), { st: { item: P.item('健保門診'), date: '2026-12-15', session: 'AM' }, val: { patientName: '王小明' } }),
    '【預約】複診\n姓名：王小明\n項目：健保門診\n時間：12月15日（週二）早診\n醫師：林彥廷醫師'],
  ['初診', msgOf(loadPage(), { st: { isNew: true, item: P.item('傷口照護'), date: '2026-12-21', session: 'EVE' },
    val: { patientName: '王小明', idNumber: 'a123456789', phone: '0912-345-678', bY: '1980', bM: '3', bD: '5', note: '右手割傷' } }),
    '【預約】初診\n姓名：王小明\n項目：傷口照護\n時間：12月21日（週一）晚診\n醫師：李品翰醫師\nＩＤ：A123456789\n生日：1980年3月5日\n（民國69年3月5日）\n手機：0912345678\n備註：右手割傷'],
  ['複診填了生日', msgOf(loadPage(), { st: { item: P.item('健保門診'), date: '2026-12-15', session: 'AM' }, val: { patientName: '王小明', bY: '1980', bM: '3', bD: '5' } }),
    '【預約】複診\n姓名：王小明\n生日：1980年3月5日\n（民國69年3月5日）\n項目：健保門診\n時間：12月15日（週二）早診\n醫師：林彥廷醫師'],
  // YT 2026-11-19：怕病人覺得被追蹤，網址參數一律不帶進訊息，來源只由初診病人自己勾選
  ['網址帶 utm 也不寫進訊息', msgOf(loadPage({ search: '?utm_source=threads&v=1' }), { st: { item: P.item('健保門診'), date: '2026-12-15', session: 'AM' }, val: { patientName: '王小明' } }),
    '【預約】複診\n姓名：王小明\n項目：健保門診\n時間：12月15日（週二）早診\n醫師：林彥廷醫師'],
  ['取消', msgOf(loadPage(), { st: { change: true, action: '取消' }, val: { patientName: '王小明', origDate: '2026-12-15', origSess: 'AM', note: '臨時出差' } }),
    '【取消】\n姓名：王小明\n原預約：12月15日（週二）早診\n備註：臨時出差'],
  ['取消時就算選過項目也不帶', msgOf(loadPage(), { st: { change: true, action: '取消', item: P.item('健保門診'), date: '2026-12-15', session: 'AM' }, val: { patientName: '王小明', origDate: '2026-12-15', origSess: 'AM' } }),
    '【取消】\n姓名：王小明\n原預約：12月15日（週二）早診'],
  ['改約', msgOf(loadPage(), { st: { change: true, action: '改約', item: P.item('健保門診'), date: '2026-12-16', session: 'PM' }, val: { patientName: '王小明', origDate: '2026-12-15', origSess: 'AM', bY: '1980', bM: '3', bD: '5' } }),
    '【改約】\n姓名：王小明\n生日：1980年3月5日\n（民國69年3月5日）\n原預約：12月15日（週二）早診\n改為：健保門診\n時間：12月16日（週三）午診\n醫師：李品翰醫師'],
];
M.push(['改約不記得原預約', msgOf(loadPage(), { st: { change: true, action: '改約', item: P.item('健保門診'), date: '2026-12-16', session: 'PM' }, val: { patientName: '王小明', origDate: 'unknown' } }),
  '【改約】\n姓名：王小明\n原預約：不記得，請櫃台幫我查\n改為：健保門診\n時間：12月16日（週三）午診\n醫師：李品翰醫師']);
M.forEach(([name, got, want]) => expect('送出訊息：' + name, got === want, '得到：\n' + got + '\n  應該是：\n' + want));

// ---- 2026-11-24 第三批：D1 停診資料沒載入、D2 姓名帶入提示、D3 停診代診衝突、O1 類別不預設、O2 原預約選單 ----
const msgs = page => page.missing().map(m => m.msg);
{
  const p = loadPage({ noHolidays: true });
  Object.assign(p.__T.st, { typed: true, item: p.item('健保門診'), date: '2026-12-15', session: 'AM' });
  p.$('patientName').value = '王小明';
  expect('D1：停診資料沒載入要擋送出', msgs(p).some(m => m.includes('停診資料沒載入')), msgs(p).join('；'));
  Object.assign(p.__T.st, { change: true, action: '取消' });
  p.$('origDate').value = '2026-12-15'; p.$('origSess').value = 'AM';
  expect('D1：取消不需要停診資料', msgs(p).length === 0, msgs(p).join('；'));
}
expect('D2：有記住的姓名要顯示提示', loadPage({ store: { 'muzi-book-name': '王小明' } }).$('name-hint').hidden === false);
expect('D2：沒記住姓名不顯示提示', loadPage().$('name-hint').hidden === true);
{
  const n = loadPage({ cover: ['2026-12-16 晚診 李品翰醫師'] }).$('notice-list').innerHTML;
  expect('D3：已停診的那一診不列代診', !n.includes('12月16日（週三）晚診，由'), n);
}
{
  const p = loadPage();
  expect('O1：一開始沒選類別', p.__T.st.typed === false);
  expect('O1：沒選類別要擋送出，而且排第一個', (msgs(p)[0] || '').includes('預約類別'), msgs(p).join('；'));
}
{
  const p = loadPage();
  Object.assign(p.__T.st, { typed: true, change: true, action: '改約', item: p.item('健保門診'), date: '2026-12-16', session: 'PM' });
  p.$('patientName').value = '王小明'; p.$('origDate').value = '2026-12-15';
  expect('O2：原預約選了日期沒選時段要擋', msgs(p).some(m => m.includes('原本預約的時段')), msgs(p).join('；'));
  p.$('origDate').value = 'unknown';
  expect('O2：不記得原預約可以送出', msgs(p).length === 0, msgs(p).join('；'));
}
// 灰字精簡（2026-11-25）：只留 YT 指定的說明字，其他灰色說明拿掉
expect('灰字：頁首只留回覆時間', html.includes('<p class="lead">櫃台會在門診時間，一小時內回覆。</p>'));
expect('灰字：頁首不放流程', !html.includes('class="flow"'));
expect('灰字：類別按鈕不放說明', !/<button[^>]*id="t-(return|new|change)"[^>]*>[^<]*<small>/.test(html));
expect('灰字：改約取消按鈕不放說明', !html.includes('換一個日期或時段'));
{
  const p = loadPage();
  p.$('t-return').onclick();
  expect('灰字：生日旁不放說明', p.$('new-req').textContent === '' && p.$('new-req').hidden === true, p.$('new-req').textContent);
}
['以上資料僅供本診所', '妥善保管。', '按下傳送鈕後，這段內容會自動帶入 LINE 輸入框', '開放 30 天內門診預約。', '07-3739496</a>。']
  .forEach(t => expect('灰字：要保留「' + t + '」', html.includes(t)));

// ---- 2026-12-03：停診公告合併、電腦版排版 ----
{
  const n = loadPage({ holidays: ['2026-12-17 午診', '2026-12-17 晚診', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-26'] }).$('notice-list').innerHTML;
  expect('公告合併：同一天的午診晚診寫成一行', n.includes('12月17日（週四）午診、晚診，<b>停診</b>'), n);
  expect('公告合併：連續整天停診寫成區間', n.includes('12月22日（週二）至 12月24日（週四）全天，<b>停診</b>'), n);
  expect('公告合併：不連續的日子分開寫', n.includes('12月26日（週六）早診，<b>停診</b>'), n);
}
expect('電腦版：寬螢幕改兩欄', html.includes('@media (min-width: 1024px)') && html.includes('<aside class="side"'));
// 電腦沒有螢幕鍵盤，輸入時藏送出列只在手機版生效（寫在 max-width 的 media query 裡）
expect('電腦版：輸入時不藏送出列只限手機', !/^\s{2}body\.typing \.bar \{ display: none; \}/m.test(html));

// 2026-12-03：LINE 電腦版不接受任何 line.me/R/ 或 line:// 指令（跳「LINE應用程式專用功能」），
// 電腦一律改成「複製內容，到 LINE 貼上」，不跳轉；手機、平板維持 oaMessage 帶入
{
  const UA = {
    win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0.0',
    android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  };
  const sendHref = (ua, touch) => {
    const p = loadPage({ ua, touch });
    msgOf(p, { st: { item: p.item('健保門診'), date: '2026-12-15', session: 'AM' }, val: { patientName: '王小明' } });
    p.update();
    return p.$('send').href;
  };
  expect('LINE 連結：Windows 不跳轉', sendHref(UA.win) === '#', sendHref(UA.win));
  expect('LINE 連結：Mac 不跳轉', sendHref(UA.mac) === '#', sendHref(UA.mac));
  expect('LINE 連結：iPad（Mac 外觀＋觸控）用 oaMessage', sendHref(UA.mac, 5).startsWith('https://line.me/R/oaMessage/'), sendHref(UA.mac, 5));
  expect('LINE 連結：iPhone 用 oaMessage', sendHref(UA.iphone).startsWith('https://line.me/R/oaMessage/'));
  expect('LINE 連結：Android 用 oaMessage', sendHref(UA.android).startsWith('https://line.me/R/oaMessage/'));
  {
    const p = loadPage({ ua: UA.win });
    msgOf(p, { st: { item: p.item('健保門診'), date: '2026-12-15', session: 'AM' }, val: { patientName: '王小明' } });
    p.update();
    expect('電腦版：按鈕寫複製', p.$('send').textContent === '複製預約內容', p.$('send').textContent);
  }
  expect('LINE 連結：不再用 line://', !html.includes("'line://'"));
  expect('電腦版：有貼上說明', html.includes('class="desk-only"') && html.includes('木子澄安診所」聊天室'));
}
// 電腦預設顯示 QR code 請病人用手機預約；點小連結才顯示表單（已登入 LINE 電腦版的人走複製流程）
{
  const qrFile = path.join(__dirname, '..', 'qr.svg');
  expect('QR code：qr.svg 存在', fs.existsSync(qrFile));
  if (fs.existsSync(qrFile)) {
    const { make, svg, URL_TEXT } = require('../scripts/make-qr.js');
    expect('QR code：內容是預約頁網址', URL_TEXT === 'https://adigu2025.github.io/book/');
    expect('QR code：檔案與產生器一致（改網址要重跑 scripts/make-qr.js）', fs.readFileSync(qrFile, 'utf8').replace(/\r\n/g, '\n') === svg(make(URL_TEXT).m, '#152831'));
  }
  expect('電腦版：有 QR code 面板', /id="qr-panel"[\s\S]*?src="qr\.svg"/.test(html));
  expect('電腦版：QR 面板有電話', /id="qr-panel"[\s\S]*?tel:073739496[\s\S]*?<\/section>/.test(html));
  expect('電腦版：有「在電腦上填寫」小連結', html.includes('id="deskForm"') && html.includes('在電腦上填寫'));
  expect('電腦版：預設隱藏表單與送出列', /body\.desk:not\(\.desk-form\) \.steps[^{]*#sec-preview[^{]*\.bar[^{]*\{\s*display: none/.test(html));
  expect('電腦版：填表時隱藏 QR 面板', /body\.desk-form #qr-panel\s*\{\s*display: none/.test(html));
  expect('電腦版：小連結切換到填表', html.includes("classList.add('desk-form')"));
  // YT 2026-12-03：小連結要放大、明顯一點（不用灰字，字級至少 17px）
  const dl = (html.match(/\.desk-link \{([^}]*)\}/) || [, ''])[1];
  expect('電腦版：小連結字級至少 17px、不用灰字', Number((dl.match(/font-size: (\d+)px/) || [, 0])[1]) >= 17 && !dl.includes('--label2'), dl);
  // YT 2026-12-07：小連結改橘色。淺色、深色模式下，文字對底色（平常與滑過）都要達 4.5:1
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  const ratio = (a, b) => { const x = [lum(a), lum(b)].sort((p, q) => q - p); return (x[0] + .05) / (x[1] + .05); };
  const vals = name => [...html.matchAll(new RegExp('--' + name + ': (#[0-9A-Fa-f]{6})', 'g'))].map(m => m[1]);
  const [fgL, fgD] = [vals('link-orange'), vals('link-orange-hover-bg')];
  expect('電腦版：小連結用橘色變數', dl.includes('var(--link-orange)'), dl);
  expect('電腦版：小連結滑過底色用變數', /\.desk-link:hover \{ background: var\(--link-orange-hover-bg\)/.test(html));
  expect('電腦版：橘色淺色、深色都有定義', fgL.length >= 2 && fgD.length >= 2, fgL.concat(fgD));
  if (fgL.length >= 2 && fgD.length >= 2) {
    expect('電腦版：橘字對白底 ≥ 4.5', ratio(fgL[0], '#FFFFFF') >= 4.5);
    expect('電腦版：橘字對滑過底色 ≥ 4.5（淺色）', ratio(fgL[0], fgD[0]) >= 4.5);
    expect('電腦版：橘字對深色卡片 ≥ 4.5', ratio(fgL[1], '#1C1C1E') >= 4.5);
    expect('電腦版：橘字對滑過底色 ≥ 4.5（深色）', ratio(fgL[1], fgD[1]) >= 4.5);
  }
}

// 個資告知（2026-12-15）：個資法第 8 條六項，收合在「將傳送的內容」之前，說法要跟實際做法一致
{
  const m = html.match(/<details class="ref" id="sec-privacy">([\s\S]*?)<\/details>/);
  expect('個資告知：有收合區', !!m);
  const t = m ? m[1] : '';
  expect('個資告知：放在送出內容之前', html.indexOf('id="sec-privacy"') < html.indexOf('id="sec-preview"'));
  ['木子澄安診所', '目的', '身分證字號', '查詢、閱覽', '07-3739496', '不填的影響']
    .forEach(w => expect('個資告知：要寫到「' + w + '」', t.includes(w), w));
  expect('個資告知：寫明會複製到剪貼簿（D5 維持現狀）', t.includes('剪貼簿') && html.includes("copyNow(message())"));
  expect('個資告知：寫明姓名存在手機、其他不存', t.includes('姓名') && html.includes("localStorage.setItem(NAME_KEY"));
  expect('個資告知：載入 keep-words 並套用，詞語不跨行', html.includes('src="https://adigu2025.github.io/tools/kit/keep-words.js"') && html.includes("keepWords($('sec-privacy'))"));
  expect('個資告知：內文不用灰字', !/class="body"[^>]*style="[^"]*label2/.test(t) && !t.includes('class="foot"'));
}

// ---- 2026-12-23：預約邏輯、介面與操作最佳化 ----
{
  // 換班表前約到的 1 月週日早診，新班表已經沒有，改約、取消時仍要選得到，否則病人卡在「請選擇原本預約的時段」
  const p = loadPage({ now: new Date(2026, 11, 23, 9, 30), holidays: [] });
  Object.assign(p.__T.st, { typed: true, change: true, action: '取消' });
  p.$('patientName').value = '王小明'; p.$('origDate').value = '2027-01-03'; p.fillOrigSess();
  expect('原預約：換班表前約的週日早診選得到', p.origText() === '1月3日（週日）早診' && msgs(p).length === 0, p.origText() + '｜' + msgs(p).join('；'));
  p.$('origDate').value = '2027-01-06'; p.fillOrigSess();
  expect('原預約：平日三診都列', ['AM', 'PM', 'EVE'].every(s => p.$('origSess').innerHTML.includes('value="' + s + '"')), p.$('origSess').innerHTML);
  const list = loadPage({ now: new Date(2027, 0, 20, 9, 30), holidays: [] }).$('origDate').innerHTML;
  expect('原預約：兩版班表都沒有門診的日期不列', !list.includes('value="2027-02-07"') && list.includes('value="2027-02-08"'));
}
{
  // 換項目：原本選的日期時段還約得到就留著
  const p = loadPage(); const st = p.__T.st;
  const pick = (from, to, date, session) => {
    Object.assign(st, { typed: true, item: p.item(from), date, session, doc: null });
    p.pickItem(p.item(to));
    return [st.item.name, st.date, st.session].join('|');
  };
  [
    ['還約得到，日期時段都留著', pick('健保門診', '減重諮詢', '2026-12-15', 'AM'), '減重諮詢|2026-12-15|AM'],
    ['那天還有診、時段換醫師了，剩兩診要重選', pick('健保門診', '腸胃鏡／痔瘡諮詢', '2026-12-15', 'EVE'), '腸胃鏡／痔瘡諮詢|2026-12-15|'],
    ['那天只剩一診也要重選，不可以悄悄換掉時段', pick('健保門診', '傷口照護', '2026-12-15', 'AM'), '傷口照護|2026-12-15|'],
    ['那天整天都約不到，日期清掉', pick('健保門診', '腸胃鏡／痔瘡諮詢', '2026-12-21', 'AM'), '腸胃鏡／痔瘡諮詢||'],
  ].forEach(([name, got, want]) => expect('換項目：' + name, got === want, '得到「' + got + '」，應該是「' + want + '」'));

  // 窄按鈕換行只能落在詞與詞之間
  const words = n => (p.itemLabel(p.item(n)).match(/<span class="nw">[^<]+<\/span>/g) || []).map(s => s.replace(/<[^>]+>/g, '')).join('|');
  [['健保門診', '健保門診'], ['腸胃鏡／痔瘡諮詢', '腸胃鏡／|痔瘡諮詢'], ['高山症與旅遊醫學', '高山症與|旅遊醫學'], ['其他', '其他|（如超音波）']]
    .forEach(([n, want]) => expect('項目按鈕：「' + n + '」不斷在詞中間', words(n) === want, words(n)));

  // 指定醫師：月曆與時段只列那位醫師的診
  const avail = d => p.availOn(p.parse(d)).join(',');
  Object.assign(st, { item: p.item('健保門診'), date: '2026-12-15', session: 'EVE', doc: null });
  expect('選醫師：不限時三診都列', avail('2026-12-15') === 'AM,PM,EVE', avail('2026-12-15'));
  p.pickDoc('B');
  expect('選醫師：林醫師只剩早診午診', avail('2026-12-15') === 'AM,PM', avail('2026-12-15'));
  expect('選醫師：原本選的不是這位醫師就清掉時段', st.date === '2026-12-15' && st.session === null, st.date + '｜' + st.session);
  expect('填錯的紅框要蓋過「下一步」的框（寫在後面）', html.indexOf('.next .card {') > 0 && html.indexOf('.next .card {') < html.indexOf('.missing .card {'));
  Object.assign(st, { date: '2026-12-15', session: 'AM' }); p.pickDoc('A');
  expect('選醫師：只剩一診也要重選，不可以悄悄換掉時段', st.date === '2026-12-15' && st.session === null, st.date + '｜' + st.session);
  p.pickDoc('B');
  expect('選醫師：代診算實際看診的醫師', avail('2026-12-21') === '', avail('2026-12-21'));
  st.item = p.item('傷口照護');
  expect('選醫師：只有一位醫師看的項目不受影響', avail('2026-12-15') === 'EVE', avail('2026-12-15'));
}
{
  // 手機自動填入常是 +886 開頭，中文輸入法會打出全形
  const p = loadPage();
  [['0912-345-678', '0912345678'], ['+886912345678', '0912345678'], ['+886 912 345 678', '0912345678'], ['+886 0912-345-678', '0912345678'], ['８８６９１２３４５６７８', '0912345678'], ['０９１２３４５６７８', '0912345678'], ['(09)12345678', '0912345678'], ['0212345678', '0212345678']]
    .forEach(([v, want]) => { p.$('phone').value = v; expect('手機：' + v, p.phoneVal() === want, p.phoneVal()); });
  p.$('idNumber').value = 'ａ１２３４５６７８９';
  expect('證件：全形轉半形', p.idVal() === 'A123456789', p.idVal());
  const max = Number((html.match(/id="phone"[^>]*maxlength="(\d+)"/) || [, 0])[1]);
  expect('手機：欄位長度放得下「+886 0912-345-678」，不會被截斷', max >= 17, String(max));
}
{
  // 手機時區不在台灣（出國中、時區設錯）也要用台灣時間算
  process.env.TZ = 'America/New_York';
  const p = loadPage({ now: new Date(Date.UTC(2026, 11, 14, 23, 30)), holidays: [] }); // 台灣 12/15 07:30
  const got = [p.ymd(p.days()[0]), p.sessionsOn(p.item('健保門診'), p.parse('2026-12-15')).join(',')].join('｜');
  process.env.TZ = 'Asia/Taipei';
  expect('時區：在國外打開也用台灣時間', got === '2026-12-15｜PM,EVE', got);
}
{
  // 底部摘要與送出鈕
  const p = loadPage(); const st = p.__T.st;
  p.update();
  expect('下一步：一開始提示選類別', p.$('send').textContent === '下一步：選擇預約類別', p.$('send').textContent);
  expect('摘要：還沒選之前不佔位置', p.$('summary').hidden === true);
  Object.assign(st, { typed: true, isNew: true }); p.$('phone').value = '0912';
  const all = p.missing();
  expect('下一步：每一項缺漏都有短標籤', all.length > 0 && all.every(m => m.todo && m.todo.length <= 10), JSON.stringify(all.map(m => m.todo)));
  p.$('patientName').value = '王小明'; p.update();
  expect('下一步：填完姓名換成選項目', p.$('send').textContent === '下一步：選擇預約項目', p.$('send').textContent);

  // 格式錯誤：輸入中不顯示，離開欄位才顯示
  expect('錯誤：輸入中不顯示', p.$('new-err').hidden === true);
  st.left.add('phone'); p.update();
  expect('錯誤：離開欄位後就地顯示', p.$('new-err').hidden === false && p.$('new-err').textContent.includes('09 開頭共 10 碼'), p.$('new-err').textContent);

  Object.assign(st, { isNew: false, item: p.item('其他'), date: '2026-12-15', session: 'AM' });
  p.$('otherPurpose').value = '想做腹部超音波，最近右上腹悶痛'; p.update();
  expect('摘要：長的看診目的不擠掉日期', p.$('sumText').textContent === '其他・12/15（二）早診・林醫師', p.$('sumText').textContent);
  Object.assign(p.__T.st, { item: p.item('腸胃鏡／痔瘡諮詢') }); p.update();
  expect('摘要：只有一位醫師看的項目不寫醫師，375px 才放得下', p.$('sumText').textContent === '腸胃鏡／痔瘡諮詢・12/15（二）早診', p.$('sumText').textContent);
  expect('送出：填完才是傳送鈕', !p.$('send').textContent.includes('下一步'), p.$('send').textContent);

  Object.assign(st, { change: true, action: '取消', expired: true });
  p.$('origDate').value = '2026-12-16'; p.$('origSess').value = 'AM'; p.update();
  expect('取消：摘要不帶先前選的新時段', p.$('sumText').textContent === '取消 12月16日（週三）早診', p.$('sumText').textContent);
  expect('取消：不顯示時段過期', p.$('status').hidden === true, p.$('status').textContent);
}
{
  const p = loadPage({ noHolidays: true });
  p.update();
  expect('停診資料沒載入：一打開就提示，不等填完', p.$('status').hidden === false && p.$('status').textContent.includes('停診資料沒載入'), p.$('status').textContent);
}
// 版面：公告與時刻表排在項目之後、日期之前，不把步驟切斷
expect('版面：公告排在預約項目之後', /#sec-item, #sec-other \{ order: 1; \}/.test(css) && /#notice, #sec-schedule \{ order: 2; \}/.test(css));
expect('版面：第一個看得到的欄位上方沒有分隔線', css.includes('.row:not([hidden]) ~ .row::before') && !css.includes('.row + .row::before'));
expect('版面：沒填完的送出鈕不用半透明', !/\.send\.incomplete \{[^}]*opacity/.test(css));
// 對比：文字對底色至少 4.5:1，淺色、深色都算（停用的灰色日期不算）
{
  const block = re => Object.fromEntries([...((css.match(re) || [, ''])[1]).matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const light = block(/:root \{([\s\S]*?)\n  \}/);
  const dark = block(/:root\[data-theme="dark"\] \{([\s\S]*?)\n  \}/);
  const auto = block(/:root:not\(\[data-theme="light"\]\) \{([\s\S]*?)\n    \}/);
  expect('配色：兩份深色設定一致', JSON.stringify(dark) === JSON.stringify(auto));
  const rgba = s => s[0] === '#' ? [1, 3, 5].map(i => parseInt(s.substr(i, 2), 16)).concat(1) : s.match(/[\d.]+/g).map(Number);
  const over = (top, base) => { const [a, b] = [rgba(top), base]; return [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])); };
  const lum = c => { const v = c.map(x => x / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
  // [文字, 疊在上面的底色由下往上]
  const PAIRS = [['label2', 'bg'], ['label2', 'card'], ['label2', 'card', 'fill'], ['ret-text', 'card'], ['ret-text', 'card', 'ret-soft'], ['new-text', 'card'], ['new-text', 'card', 'new-soft'],
    ['ret-text', 'bg', 'ret-soft'], ['new-text', 'bg', 'new-soft'], ['on', 'ret'], ['on', 'new'], ['on', 'doc-a'], ['on', 'doc-b'], ['send-text', 'send'], ['sched-note', 'bg'], ['sched-note', 'card'], ['blue', 'bg'], ['red', 'bg'], ['red', 'card']];
  [['淺色', light], ['深色', Object.assign({}, light, dark)]].forEach(([mode, v]) => PAIRS.forEach(([fg, ...bgs]) => {
    const base = bgs.reduce((acc, b) => over(v[b], acc), [255, 255, 255]);
    const [x, y] = [lum(over(v[fg], base)), lum(base)].sort((a, b) => b - a);
    const r = (x + .05) / (y + .05);
    expect('對比（' + mode + '）：' + fg + ' 對 ' + bgs.join('＋') + ' 至少 4.5', r >= 4.5, r.toFixed(2));
  }));
  expect('對比：醫師圓點的字跟著深色模式換色', /\.dot \{[^}]*color: var\(--on\)/.test(css));
  expect('對比：週幾標頭與「休」不用最淺的灰', !/\.cal-head span \{[^}]*--label3/.test(css) && /\.day-off small \{[^}]*--label2/.test(css));
}

if (fail) { console.log(fail + ' 項沒過'); process.exit(1); }
console.log('預約頁檢查全部通過（停診 ' + (win.HOLIDAYS || []).length + ' 筆、代診 ' + (win.COVER || []).length + ' 筆）');

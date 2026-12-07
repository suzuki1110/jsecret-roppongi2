// Code.gs をGoogleのサービスの模擬環境で動かすテスト（node gas/test/run-tests.js）
// ※ 本番サーバーには上げないファイル
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
function env(opts = {}) {
  const rows = [], mails = [], cache = {}, props = Object.assign({ NOTIFY_TO: 'store@example.com' }, opts.props || {});
  let mailFail = opts.mailFail || 0;
  const sheet = {
    appendRow: r => rows.push(r.slice()), getLastRow: () => rows.length,
    getRange: (r, c, nr = 1, nc = 1) => ({
      setValue: v => { rows[r - 1][c - 1] = v; },
      getValue: () => rows[r - 1][c - 1],
      getValues: () => Array.from({ length: nr }, (_, i) => rows[r - 1 + i].slice(c - 1, c - 1 + nc)),
    }),
    setFrozenRows() {}, deleteRow: r => rows.splice(r - 1, 1),
  };
  const ctx = {
    console, Date, JSON, Number, String, Object, Math,
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null) }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => (rows.length ? sheet : null), insertSheet: () => sheet }) },
    MailApp: { sendEmail: m => { if (mailFail > 0) { mailFail--; throw new Error('Service invoked too many times'); } mails.push(m); } },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    Utilities: { formatDate: d => d.toISOString() },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType: () => JSON.parse(s) }) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyHours: () => ({ create() {} }), everyDays: () => ({ atHour: () => ({ create() {} }) }) }) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8'), ctx);
  return { ctx, rows, mails, props };
}
const good = { name: '山田 太郎', organization: '', email: 'taro@example.jp', tel: '090-1234-5678', date: '2027-01-20',
  time: '19:00〜21:00', people: '25', course: 'スタンダードコース', purpose: '誕生日会・記念日', viewing: '希望しない',
  message: 'よろしくお願いします', agree: true, website: '', elapsed_ms: 15000, page: 'https://j-secret.jp/contact.html' };
const post = (e, d) => e.ctx.doPost({ postData: { contents: JSON.stringify(d) } });
const results = [];
function t(name, fn) { try { fn(); results.push(['OK', name]); } catch (err) { results.push(['NG', name + ' : ' + err.message]); } }

t('正常な送信：1行記録・店舗へ通知・返信先がお客様', () => {
  const e = env(); const r = post(e, good);
  assert.deepStrictEqual(r, { ok: true });
  assert.strictEqual(e.rows.length, 2);                         // 見出し＋1行
  assert.ok(String(e.rows[1][13]).startsWith('通知済み'));
  assert.strictEqual(e.mails.length, 1);
  assert.strictEqual(e.mails[0].to, 'store@example.com');
  assert.strictEqual(e.mails[0].replyTo, 'taro@example.jp');
  assert.ok(e.mails[0].body.includes('よろしくお願いします'));
});
t('自動返信は既定で送らない／AUTO_REPLY=true で定型文のみ送る', () => {
  const e1 = env(); post(e1, good); assert.strictEqual(e1.mails.length, 1);
  const e2 = env({ props: { AUTO_REPLY: 'true', REPLY_DAYS: '2' } }); post(e2, good);
  assert.strictEqual(e2.mails.length, 2);
  assert.strictEqual(e2.mails[1].to, 'taro@example.jp');
  assert.ok(!e2.mails[1].body.includes('よろしくお願いします'));  // 入力内容を返さない
});
t('迷惑送信（見えない欄に入力）：記録も通知もしない', () => {
  const e = env(); const r = post(e, Object.assign({}, good, { website: 'http://spam' }));
  assert.deepStrictEqual(r, { ok: true }); assert.strictEqual(e.rows.length, 0); assert.strictEqual(e.mails.length, 0);
});
t('迷惑送信（表示から3秒未満）：記録も通知もしない', () => {
  const e = env(); post(e, Object.assign({}, good, { elapsed_ms: 800 }));
  assert.strictEqual(e.rows.length, 0); assert.strictEqual(e.mails.length, 0);
});
t('必須未入力・同意なし・メール形式・電話番号・文字数超過を拒否', () => {
  const e = env();
  assert.strictEqual(post(e, Object.assign({}, good, { name: '' })).error, 'required');
  assert.strictEqual(post(e, Object.assign({}, good, { agree: false })).error, 'consent');
  assert.strictEqual(post(e, Object.assign({}, good, { email: 'abc' })).error, 'email');
  assert.strictEqual(post(e, Object.assign({}, good, { tel: '12345' })).error, 'tel');
  assert.strictEqual(post(e, Object.assign({}, good, { message: 'あ'.repeat(2001) })).error, 'too_long');
  assert.strictEqual(e.rows.length, 0);
});
t('壊れたデータ：拒否', () => {
  const e = env(); assert.strictEqual(e.ctx.doPost({ postData: { contents: '{not json' } }).error, 'bad_request');
});
t('数式の実行防止：「=」で始まる入力は文字として保存', () => {
  const e = env(); post(e, Object.assign({}, good, { message: '=IMPORTXML("http://x","//a")' }));
  assert.ok(e.rows[1][11].startsWith("'="));
});
t('メール送信失敗：記録は残り「通知失敗」→ 再送処理で「通知済み」', () => {
  const e = env({ mailFail: 1 }); const r = post(e, good);
  assert.deepStrictEqual(r, { ok: true });
  assert.ok(String(e.rows[1][13]).startsWith('通知失敗'));
  e.ctx.retryUnsent();
  assert.ok(String(e.rows[1][13]).startsWith('通知済み')); assert.strictEqual(e.mails.length, 1);
});
t('通知先が未設定：記録は残り「通知失敗：通知先が未設定」', () => {
  const e = env({ props: { NOTIFY_TO: '' } }); post(e, good);
  assert.strictEqual(e.rows[1][13], '通知失敗：通知先が未設定'); assert.strictEqual(e.mails.length, 0);
});
t('大量送信：上限（10分20件）を超えた分は記録のみ、後で再送', () => {
  const e = env({ props: { RATE_LIMIT_PER_10MIN: '3' } });
  for (let i = 0; i < 5; i++) post(e, good);
  assert.strictEqual(e.mails.length, 3);
  assert.strictEqual(e.rows.filter(r => String(r[13]).startsWith('上限超過')).length, 2);
});
t('保存期間を過ぎた行を削除', () => {
  const e = env({ props: { RETENTION_DAYS: '30' } }); post(e, good); post(e, good);
  e.rows[1][0] = new Date(Date.now() - 40 * 864e5);
  e.ctx.purgeOld(); assert.strictEqual(e.rows.length, 2);       // 見出し＋新しい1行
});
results.forEach(r => console.log(r[0], r[1]));
const ng = results.filter(r => r[0] === 'NG').length;
console.log(`\n${results.length}件中 ${results.length - ng}件 合格`); process.exit(ng ? 1 : 0);

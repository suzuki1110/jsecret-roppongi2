/**
 * J.secret 予約・お問い合わせ受付（Google Apps Script）
 *
 * 動き：フォームの送信を受け取り → 入力を再検査 → スプレッドシートに1行記録 → 店舗へ通知メール
 *       記録を先に行うため、メール送信に失敗しても内容は失われない（未通知の行は1時間ごとに再送）。
 *
 * 設定（スクリプトプロパティ。コードには書かない）
 *   NOTIFY_TO            通知先メールアドレス（必須。カンマ区切りで複数可）
 *   AUTO_REPLY           お客様への自動返信を送るなら "true"（既定：送らない）
 *   AUTO_REPLY_NAME      自動返信の差出人名（例：J.secret 六本木）
 *   REPLY_DAYS           自動返信に書く「◯営業日以内にご連絡」の日数（例：2）
 *   RETENTION_DAYS       記録の保存日数。過ぎた行は毎日自動削除（未設定なら削除しない）
 *   RATE_LIMIT_PER_10MIN 10分あたりの通知上限（既定：20）。超えた分は記録のみ
 *
 * 初回だけ setup() を実行すると、記録用シートと自動処理（再送・期限切れ削除）が作られる。
 */

var SHEET_NAME = '受付一覧';
var HEADERS = ['受付日時', 'お名前', '会社名・団体名', 'メールアドレス', '電話番号', '利用希望日', '利用希望時間',
  '利用人数', '希望コース', '利用目的', '下見希望', 'お問い合わせ内容', '同意', '通知状態', '送信元ページ'];
var COL_STATUS = 14; // 「通知状態」の列番号（1始まり）
var LIMITS = { name: 50, organization: 100, email: 254, tel: 20, date: 10, time: 50, people: 10,
  course: 50, purpose: 50, viewing: 10, message: 2000, page: 300 };

// ---------- 受信 ----------
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var data = parseBody_(e);
    if (!data) return json_({ ok: false, error: 'bad_request' });

    // 迷惑送信：人には見えない欄に入力がある／表示から3秒未満 → 記録も通知もせず成功を返す
    if (data.website || Number(data.elapsed_ms) < 3000) return json_({ ok: true });

    var err = validate_(data);
    if (err) return json_({ ok: false, error: err });

    var props = PropertiesService.getScriptProperties();
    var sheet = sheet_();
    var row = [new Date(), data.name, data.organization, data.email, data.tel, data.date, data.time,
      data.people, data.course, data.purpose, data.viewing, data.message, data.agree ? '同意' : '', '未通知', data.page];
    sheet.appendRow(row.map(safeCell_));
    var rowIndex = sheet.getLastRow();

    if (overRateLimit_(props)) {
      sheet.getRange(rowIndex, COL_STATUS).setValue('上限超過（未通知）');
    } else {
      notify_(sheet, rowIndex, props);
      autoReply_(data, props);
    }
    return json_({ ok: true });
  } catch (ex) {
    console.error(ex);
    return json_({ ok: false, error: 'server_error' });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

// 動作確認用（ブラウザでURLを開くと ok が返る）
function doGet() {
  return json_({ ok: true, service: 'jsecret-reserve' });
}

// ---------- 入力の検査 ----------
function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return null;
  var raw;
  try { raw = JSON.parse(e.postData.contents); } catch (ex) { return null; }
  if (!raw || typeof raw !== 'object') return null;
  var out = {};
  Object.keys(LIMITS).forEach(function (k) { out[k] = String(raw[k] == null ? '' : raw[k]).trim(); });
  out.page = out.page.slice(0, LIMITS.page); // 送信元URLは長くても切り詰めて記録
  out.agree = raw.agree === true;
  out.website = String(raw.website || '');
  out.elapsed_ms = Number(raw.elapsed_ms || 0);
  return out;
}

function validate_(d) {
  if (!d.name || !d.email || !d.tel || !d.message) return 'required';
  if (!d.agree) return 'consent';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return 'email';
  var digits = d.tel.replace(/[^\d]/g, '');
  if (!/^[\d\-\s()+]+$/.test(d.tel) || digits.length < 10 || digits.length > 11) return 'tel';
  for (var k in LIMITS) { if (d[k] && d[k].length > LIMITS[k]) return 'too_long'; }
  return '';
}

// 「=」「+」「-」「@」で始まる入力を、数式ではなく文字として保存する
function safeCell_(v) {
  if (typeof v !== 'string') return v;
  var s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

// ---------- 通知 ----------
function notify_(sheet, rowIndex, props) {
  var to = (props.getProperty('NOTIFY_TO') || '').trim();
  var status;
  if (!to) {
    status = '通知失敗：通知先が未設定';
  } else {
    var values = sheet.getRange(rowIndex, 1, 1, HEADERS.length).getValues()[0];
    var body = HEADERS.map(function (h, i) {
      var v = values[i] instanceof Date ? Utilities.formatDate(values[i], 'Asia/Tokyo', 'yyyy/MM/dd HH:mm') : String(values[i]);
      return '■' + h + '\n' + v.replace(/^'/, '');
    }).filter(function (line) { return line.indexOf('■通知状態') !== 0; }).join('\n\n');
    try {
      MailApp.sendEmail({
        to: to,
        subject: '【J.secret】予約・お問い合わせ（' + values[1] + ' 様）',
        body: '予約フォームから新しいお問い合わせがありました。\nこのメールに返信すると、お客様へ直接返信できます。\n\n' + body,
        replyTo: String(values[3]).replace(/^'/, ''),
        name: 'J.secret 予約フォーム'
      });
      status = '通知済み ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'MM/dd HH:mm');
    } catch (ex) {
      status = '通知失敗：' + String(ex && ex.message || ex).slice(0, 80);
    }
  }
  sheet.getRange(rowIndex, COL_STATUS).setValue(status);
  return status.indexOf('通知済み') === 0;
}

// お客様への自動返信（定型文のみ。入力内容は返さない＝第三者への迷惑メールに悪用されない）
function autoReply_(data, props) {
  if (props.getProperty('AUTO_REPLY') !== 'true') return;
  var name = props.getProperty('AUTO_REPLY_NAME') || 'J.secret 六本木';
  var days = props.getProperty('REPLY_DAYS') || '2';
  try {
    MailApp.sendEmail({
      to: data.email,
      subject: '【' + name + '】お問い合わせを受け付けました',
      body: 'お問い合わせありがとうございます。\n内容を確認のうえ、' + days + '営業日以内に担当者よりご連絡いたします。\n\n' +
        'このメールは送信専用です。お心当たりのない場合は破棄してください。\n\n' + name,
      name: name
    });
  } catch (ex) { console.error(ex); }
}

function overRateLimit_(props) {
  var limit = Number(props.getProperty('RATE_LIMIT_PER_10MIN') || 20);
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get('rate10') || 0) + 1;
  cache.put('rate10', String(n), 600);
  return n > limit;
}

// ---------- 自動処理 ----------
// 1時間ごと：未通知・通知失敗の行を再送
function retryUnsent() {
  var sheet = sheet_();
  var last = sheet.getLastRow();
  if (last < 2) return;
  var statuses = sheet.getRange(2, COL_STATUS, last - 1, 1).getValues();
  var props = PropertiesService.getScriptProperties();
  for (var i = 0; i < statuses.length; i++) {
    var s = String(statuses[i][0]);
    if (s === '未通知' || s.indexOf('通知失敗') === 0 || s.indexOf('上限超過') === 0) notify_(sheet, i + 2, props);
  }
}

// 毎日：保存期間を過ぎた行を削除
function purgeOld() {
  var days = Number(PropertiesService.getScriptProperties().getProperty('RETENTION_DAYS') || 0);
  if (!days) return;
  var sheet = sheet_();
  var limit = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  for (var r = sheet.getLastRow(); r >= 2; r--) {
    var d = sheet.getRange(r, 1).getValue();
    if (d instanceof Date && d < limit) sheet.deleteRow(r);
  }
}

// 初回のみ手動で実行：記録用シートと自動処理を作成
function setup() {
  sheet_();
  var names = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  if (names.indexOf('retryUnsent') < 0) ScriptApp.newTrigger('retryUnsent').timeBased().everyHours(1).create();
  if (names.indexOf('purgeOld') < 0) ScriptApp.newTrigger('purgeOld').timeBased().everyDays(1).atHour(4).create();
}

// ---------- 共通 ----------
function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

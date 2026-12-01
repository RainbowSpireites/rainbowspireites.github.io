/**
 * Rainbow Spireites: fill in "Places taken" on the Inclusive football tab from Square.
 *
 * Every 10 minutes this asks Square for paid orders and counts, for each game,
 * how many places have been bought under that game's "Square item name".
 * It writes only numbers and a short status to the sheet, never anyone's name
 * or email, because the sheet is public.
 *
 * Square access is READ-ONLY: the script signs in to Square with OAuth and asks
 * only for ORDERS_READ and MERCHANT_PROFILE_READ (to list your locations). It
 * checks the key it gets and refuses to run if Square granted anything more.
 *
 * Setup (once, signed in as rainbowspireites@gmail.com): see apps-script/README.md.
 * You type two things into Project Settings > Script properties: SQUARE_APP_ID
 * and SQUARE_APP_SECRET. The script stores Square's keys there itself.
 * Never paste any of them into the code or the spreadsheet.
 */

var SHEET_ID = '1qUcwl_ctR8bc25xAzP043tOMaJaVQEJNFvHphTH-ACo';
var TAB = 'Inclusive football';
var SQUARE_BASE = 'https://connect.squareup.com';
var SQUARE_API = SQUARE_BASE + '/v2';
var SQUARE_VERSION = '2024-01-18';
var SCOPES = ['ORDERS_READ', 'MERCHANT_PROFILE_READ'];
var LOOKBACK_DAYS = 120;   // orders older than this are ignored
var TIME_ZONE = 'Europe/London';

/** Step 1: run this, then open the link it prints in the Execution log. */
function connectSquare() {
  appId_(); appSecret_();
  var state = ScriptApp.newStateToken().withMethod('squareCallback').withTimeout(3600).createToken();
  var url = SQUARE_BASE + '/oauth2/authorize?client_id=' + encodeURIComponent(appId_()) +
    '&scope=' + SCOPES.join('+') + '&session=false&state=' + encodeURIComponent(state);
  Logger.log('Square app > OAuth > Production Redirect URL must be exactly:\n' + redirectUri_());
  Logger.log('Then open this link (within 1 hour), sign in to Square and click Allow:\n' + url);
}

/** Square sends you back here after you click Allow. */
function squareCallback(request) {
  var p = (request && request.parameter) || {};
  if (p.error) return page_('Square connection cancelled: ' + (p.error_description || p.error));
  if (!p.code) return page_('Square did not send a code. Run connectSquare again.');
  try {
    saveTokens_(tokenRequest_({ grant_type: 'authorization_code', code: p.code, redirect_uri: redirectUri_() }));
    checkReadOnly_();
    return page_('Square is connected with read-only access. You can close this tab and run setup.');
  } catch (e) {
    return page_('Could not connect to Square: ' + e.message);
  }
}

/** Step 2: run once after connecting: checks access, adds the 10-minute schedule, and does a first sync. */
function setup() {
  checkReadOnly_();
  stopSync();
  ScriptApp.newTrigger('syncPlacesTaken').timeBased().everyMinutes(10).create();
  syncPlacesTaken();
}

/** Stop the automatic updates (Square stays connected). */
function stopSync() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncPlacesTaken') ScriptApp.deleteTrigger(t);
  });
}

/** Stop everything and cancel the script's Square access. */
function disconnectSquare() {
  stopSync();
  var props = PropertiesService.getScriptProperties();
  var at = props.getProperty('SQUARE_ACCESS_TOKEN');
  if (at) {
    UrlFetchApp.fetch(SQUARE_BASE + '/oauth2/revoke', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Client ' + appSecret_(), 'Square-Version': SQUARE_VERSION },
      payload: JSON.stringify({ client_id: appId_(), access_token: at })
    });
  }
  ['SQUARE_ACCESS_TOKEN', 'SQUARE_REFRESH_TOKEN', 'SQUARE_EXPIRES_AT'].forEach(function (k) { props.deleteProperty(k); });
  Logger.log('Disconnected from Square.');
}

function syncPlacesTaken() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try { sync_(); } finally { lock.releaseLock(); }
}

function sync_() {
  var sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
  if (!sheet) throw new Error('No tab called "' + TAB + '"');
  var values = sheet.getDataRange().getDisplayValues();
  if (values.length < 2) return;

  var col = columns_(values[0], {
    date: 'Date', taken: 'Places taken', item: 'Square item name',
    other: 'Other bookings', status: 'Square check'
  });
  var now = new Date();
  var stamp = Utilities.formatDate(now, TIME_ZONE, 'd MMM HH:mm');

  var games = [];
  for (var r = 1; r < values.length; r++) {
    var name = String(values[r][col.item] || '').trim();
    var date = parseDate_(values[r][col.date]);
    games.push({ row: r, key: norm_(name), name: name, date: date });
  }

  // The same item name on two upcoming games would be counted twice: flag it instead.
  var seen = {};
  games.forEach(function (g) { if (g.key) seen[g.key] = (seen[g.key] || 0) + 1; });

  var counts;
  try {
    counts = paidPlacesByName_(new Date(now.getTime() - LOOKBACK_DAYS * 864e5));
  } catch (e) {
    // Leave the counts alone and say what went wrong.
    games.forEach(function (g) { if (g.key) sheet.getRange(g.row + 1, col.status + 1).setValue(text_('Could not reach Square (' + stamp + '): ' + e.message)); });
    throw e;
  }

  games.forEach(function (g) {
    if (!g.key) return;
    var status;
    if (seen[g.key] > 1) {
      status = 'Two games use this Square item name. Give each game its own name.';
    } else {
      var other = parseInt(values[g.row][col.other], 10) || 0;
      var paid = countFor_(counts, g.key, g.date);
      sheet.getRange(g.row + 1, col.taken + 1).setValue(text_(String(paid + other)));
      status = paid + ' paid through Square' + (other ? ' + ' + other + ' other' : '') + ' · checked ' + stamp;
    }
    sheet.getRange(g.row + 1, col.status + 1).setValue(text_(status));
  });
}

/* ---------- Square ---------- */

function prop_(k, help) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  if (!v) throw new Error(help);
  return v.trim();
}
function appId_() { return prop_('SQUARE_APP_ID', 'Add SQUARE_APP_ID in Project Settings > Script properties'); }
function appSecret_() { return prop_('SQUARE_APP_SECRET', 'Add SQUARE_APP_SECRET in Project Settings > Script properties'); }
function redirectUri_() { return 'https://script.google.com/macros/d/' + ScriptApp.getScriptId() + '/usercallback'; }

function tokenRequest_(body) {
  body.client_id = appId_();
  body.client_secret = appSecret_();
  var res = UrlFetchApp.fetch(SQUARE_BASE + '/oauth2/token', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'Square-Version': SQUARE_VERSION }, payload: JSON.stringify(body)
  });
  var json = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() >= 300 || !json.access_token) {
    throw new Error((json.errors && json.errors[0] && (json.errors[0].detail || json.errors[0].code)) || json.message || ('HTTP ' + res.getResponseCode()));
  }
  return json;
}

function saveTokens_(t) {
  var props = PropertiesService.getScriptProperties();
  var save = { SQUARE_ACCESS_TOKEN: t.access_token, SQUARE_EXPIRES_AT: t.expires_at || '' };
  if (t.refresh_token) save.SQUARE_REFRESH_TOKEN = t.refresh_token;
  props.setProperties(save);
}

/** A current access key, renewed automatically when it has under 7 days left (Square keys last 30 days). */
function token_() {
  var props = PropertiesService.getScriptProperties();
  var at = props.getProperty('SQUARE_ACCESS_TOKEN');
  if (!at) throw new Error('Square is not connected yet: run connectSquare');
  var exp = Date.parse(props.getProperty('SQUARE_EXPIRES_AT') || '');
  if (!exp || exp - Date.now() < 7 * 864e5) {
    var rt = props.getProperty('SQUARE_REFRESH_TOKEN');
    if (!rt) throw new Error('Square access has expired: run connectSquare again');
    saveTokens_(tokenRequest_({ grant_type: 'refresh_token', refresh_token: rt }));
    at = props.getProperty('SQUARE_ACCESS_TOKEN');
  }
  return at;
}

/** Refuse to run with a key that can do more than read orders and locations. */
function checkReadOnly_() {
  var res = UrlFetchApp.fetch(SQUARE_BASE + '/oauth2/token/status', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token_(), 'Square-Version': SQUARE_VERSION }, payload: '{}'
  });
  var json = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() >= 300) throw new Error('Could not check Square access: ' + ((json.errors && json.errors[0] && json.errors[0].detail) || res.getResponseCode()));
  var extra = (json.scopes || []).filter(function (s) { return SCOPES.indexOf(s) < 0; });
  if (extra.length) throw new Error('Square granted more than read-only access (' + extra.join(', ') + '). Run disconnectSquare, then connectSquare again.');
}

function page_(msg) {
  var safe = String(msg).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;padding:24px">' + safe + '</p>');
}

function square_(method, path, body) {
  var opts = {
    method: method,
    headers: { Authorization: 'Bearer ' + token_(), 'Square-Version': SQUARE_VERSION },
    muteHttpExceptions: true
  };
  if (body) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(body); }
  var res = UrlFetchApp.fetch(SQUARE_API + path, opts);
  var code = res.getResponseCode();
  var json = JSON.parse(res.getContentText() || '{}');
  if (code >= 300) {
    var msg = (json.errors && json.errors[0] && (json.errors[0].detail || json.errors[0].code)) || ('HTTP ' + code);
    throw new Error(msg);
  }
  return json;
}

/**
 * Returns { normalisedItemName: [ {at: Date, qty: number}, ... ] } for every paid
 * line item since `since`, with refunded/returned quantities taken off.
 */
function paidPlacesByName_(since) {
  var locs = (square_('get', '/locations').locations || [])
    .filter(function (l) { return l.status === 'ACTIVE'; })
    .map(function (l) { return l.id; });
  var out = {};
  // Square searches at most 10 locations at a time.
  for (var i = 0; i < locs.length; i += 10) {
    var cursor = null;
    do {
      var body = {
        location_ids: locs.slice(i, i + 10),
        limit: 500,
        query: {
          filter: {
            state_filter: { states: ['OPEN', 'COMPLETED'] },
            date_time_filter: { created_at: { start_at: since.toISOString() } }
          },
          sort: { sort_field: 'CREATED_AT', sort_order: 'ASC' }
        }
      };
      if (cursor) body.cursor = cursor;
      var page = square_('post', '/orders/search', body);
      (page.orders || []).forEach(function (o) { addOrder_(out, o); });
      cursor = page.cursor;
    } while (cursor);
  }
  return out;
}

function addOrder_(out, o) {
  // Only orders that have actually been paid for.
  if (!o.tenders || !o.tenders.length) return;
  var at = new Date(o.created_at);
  var qty = {};
  (o.line_items || []).forEach(function (li) {
    var k = norm_(li.name);
    if (k) qty[k] = (qty[k] || 0) + (parseFloat(li.quantity) || 0);
  });
  (o.returns || []).forEach(function (ret) {
    (ret.return_line_items || []).forEach(function (li) {
      var k = norm_(li.name);
      if (k && qty[k]) qty[k] = Math.max(0, qty[k] - (parseFloat(li.quantity) || 0));
    });
  });
  // A refund with no itemised return: if it covers the whole order, drop the order.
  var total = o.total_money ? o.total_money.amount : 0;
  var refunded = (o.refunds || []).filter(function (f) { return f.status !== 'REJECTED' && f.status !== 'FAILED'; })
    .reduce(function (s, f) { return s + ((f.amount_money && f.amount_money.amount) || 0); }, 0);
  if (!(o.returns && o.returns.length) && total > 0 && refunded >= total) return;
  Object.keys(qty).forEach(function (k) {
    if (qty[k] > 0) (out[k] = out[k] || []).push({ at: at, qty: qty[k] });
  });
}

/** Paid places for one game: purchases made up to the end of the game's day. */
function countFor_(counts, key, date) {
  var end = date ? new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1) : null;
  return (counts[key] || []).reduce(function (s, p) {
    return (!end || p.at < end) ? s + p.qty : s;
  }, 0);
}

/* ---------- helpers ---------- */

/** The sheet is public: whatever we write must stay plain text, never a formula. */
function text_(s) { s = String(s).slice(0, 300); return /^[=+\-@]/.test(s) ? "'" + s : s; }

function norm_(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

function columns_(head, want) {
  var h = head.map(function (x) { return String(x).toLowerCase().replace(/[^a-z0-9]/g, ''); });
  var out = {};
  Object.keys(want).forEach(function (k) {
    var i = h.indexOf(want[k].toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (i < 0) throw new Error('The ' + TAB + ' tab needs a "' + want[k] + '" column in row 1');
    out[k] = i;
  });
  return out;
}

/** dd/mm/yyyy, yyyy-mm-dd or "5 Dec 2026" (UK order, like the website). */
function parseDate_(s) {
  s = String(s || '').trim().replace(/(\d)(st|nd|rd|th)\b/gi, '$1').replace(/,/g, ' ').replace(/\s+/g, ' ');
  var m, M = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return new Date(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/))) return new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]);
  if ((m = s.match(/(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})/i)) && M[m[2].toLowerCase()] !== undefined) return new Date(+m[3], M[m[2].toLowerCase()], +m[1]);
  return null;
}

/**
 * Rainbow Spireites: fill in "Places taken" on the 5-a-side tab from Square.
 *
 * Every 10 minutes this asks Square for paid orders and counts, for each game,
 * how many places have been bought under that game's "Square item name".
 * It writes only numbers and a short status to the sheet, never anyone's name
 * or email, because the sheet is public.
 *
 * Setup (once, signed in as rainbowspireites@gmail.com): see apps-script/README.md.
 * The Square access token lives in this project's Script properties as
 * SQUARE_TOKEN. Never paste it into the code or the spreadsheet.
 */

var SHEET_ID = '1qUcwl_ctR8bc25xAzP043tOMaJaVQEJNFvHphTH-ACo';
var TAB = '5-a-side';
var SQUARE_API = 'https://connect.squareup.com/v2';
var SQUARE_VERSION = '2024-01-18';
var LOOKBACK_DAYS = 120;   // orders older than this are ignored
var TIME_ZONE = 'Europe/London';

/** Run this once by hand: checks the token, adds the 10-minute schedule, and does a first sync. */
function setup() {
  token_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncPlacesTaken') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncPlacesTaken').timeBased().everyMinutes(10).create();
  syncPlacesTaken();
}

/** Stop the automatic updates. */
function stopSync() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncPlacesTaken') ScriptApp.deleteTrigger(t);
  });
}

function syncPlacesTaken() {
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

function token_() {
  var t = PropertiesService.getScriptProperties().getProperty('SQUARE_TOKEN');
  if (!t) throw new Error('Add your Square access token in Project Settings > Script properties as SQUARE_TOKEN');
  return t.trim();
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

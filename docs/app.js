(function () {
  'use strict';

  var STORAGE_KEY = 'calendar.events.v2';
  var CALENDARS_KEY = 'calendar.calendars.v1';
  var THEME_KEY = 'calendar.theme.v1';
  var LEGACY_KEY = 'calendar.events.v1';

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  var HOUR_H = 48;

  var VIEW_NAMES = { month: 'Month', week: 'Week', day: 'Day', agenda: 'Agenda' };

  var REMINDERS = { '5': '5 minutes before', '15': '15 minutes before', '30': '30 minutes before', '60': '1 hour before', '1440': '1 day before' };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function toKey(y, m, d) { return y + '-' + pad2(m + 1) + '-' + pad2(d); }
  function dateToKey(date) { return toKey(date.getFullYear(), date.getMonth(), date.getDate()); }
  function parseKey(key) { var p = key.split('-'); return { y: +p[0], m: +p[1] - 1, d: +p[2] }; }
  function keyToDate(key) { var p = parseKey(key); return new Date(p.y, p.m, p.d); }
  function todayKey() { return dateToKey(new Date()); }
  function addDaysKey(key, n) { var d = keyToDate(key); d.setDate(d.getDate() + n); return dateToKey(d); }
  function addMonthsKey(key, n) {
    var p = parseKey(key);
    var first = new Date(p.y, p.m + n, 1);
    var dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return toKey(first.getFullYear(), first.getMonth(), Math.min(p.d, dim));
  }
  function addYearsKey(key, n) { return addMonthsKey(key, n * 12); }

  function buildMonth(year, month) {
    var first = new Date(year, month, 1);
    var start = new Date(year, month, 1 - ((first.getDay() + 6) % 7));
    var cells = [];
    for (var i = 0; i < 42; i++) {
      var dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      cells.push({ date: dt, key: dateToKey(dt), inMonth: dt.getMonth() === month });
    }
    return cells;
  }

  function buildWeek(anchorKey) {
    var d = keyToDate(anchorKey);
    var start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
    var cells = [];
    for (var i = 0; i < 7; i++) {
      var dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      cells.push({ date: dt, key: dateToKey(dt) });
    }
    return cells;
  }

  function minutesOf(t) {
    if (!t) return null;
    var p = t.split(':');
    return (+p[0]) * 60 + (+p[1]);
  }
  function timeOf(min) {
    min = ((min % 1440) + 1440) % 1440;
    return pad2(Math.floor(min / 60)) + ':' + pad2(min % 60);
  }

  function isoWeekNumber(date) {
    var d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    var day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  }

  function tint(color, alpha) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(color));
    if (!m) return color;
    var n = parseInt(m[1], 16);
    return 'rgba(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + alpha + ')';
  }

  function weekdayColumn(date) { return (date.getDay() + 6) % 7; }

  function sortEvents(list) {
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      var ta = a.start || '99:99';
      var tb = b.start || '99:99';
      if (ta !== tb) return ta < tb ? -1 : 1;
      var na = a.title || '';
      var nb = b.title || '';
      if (na !== nb) return na < nb ? -1 : 1;
      return 0;
    });
  }

  function formatLong(key) {
    var p = parseKey(key);
    var d = new Date(p.y, p.m, p.d);
    return WEEKDAYS_LONG[d.getDay()] + ', ' + MONTHS[p.m] + ' ' + p.d + ', ' + p.y;
  }
  function formatShort(key) {
    var p = parseKey(key);
    return MONTHS_SHORT[p.m] + ' ' + p.d;
  }

  function repeatLabel(rep) {
    if (!rep || !rep.freq || rep.freq === 'none') return 'Does not repeat';
    var n = Math.max(1, rep.interval || 1);
    var base = rep.freq === 'daily' ? (n === 1 ? 'Daily' : 'Every ' + n + ' days')
      : rep.freq === 'weekly' ? (n === 1 ? 'Weekly' : 'Every ' + n + ' weeks')
      : rep.freq === 'monthly' ? (n === 1 ? 'Monthly' : 'Every ' + n + ' months')
      : rep.freq === 'yearly' ? (n === 1 ? 'Yearly' : 'Every ' + n + ' years')
      : 'Does not repeat';
    return base + (rep.until ? ' until ' + rep.until : '');
  }

  function reminderLabel(v) { return REMINDERS[v] || v || 'None'; }

  function repeatOccurrences(ev, fromKey, toKey) {
    var rep = ev.repeat || { freq: 'none' };
    var freq = rep.freq || 'none';
    var interval = Math.max(1, rep.interval || 1);
    var until = rep.until || '';
    var out = [];
    if (freq === 'none') {
      if (ev.date >= fromKey && ev.date <= toKey) out.push(ev.date);
      return out;
    }
    var n = 0;
    var guard = 0;
    while (guard < 10000) {
      var cur;
      if (freq === 'daily') cur = addDaysKey(ev.date, n * interval);
      else if (freq === 'weekly') cur = addDaysKey(ev.date, n * interval * 7);
      else if (freq === 'monthly') cur = addMonthsKey(ev.date, n * interval);
      else if (freq === 'yearly') cur = addYearsKey(ev.date, n * interval);
      else break;
      if (cur > toKey) break;
      if (cur >= fromKey && (!until || cur <= until)) out.push(cur);
      if (until && cur >= until) break;
      n++;
      guard++;
    }
    return out;
  }

  function eventOccurrences(ev, fromKey, toKey) {
    return repeatOccurrences(ev, fromKey, toKey).map(function (key) {
      var s = ev.allDay ? 0 : (minutesOf(ev.start) || 0);
      var e = ev.allDay ? 1440 : (minutesOf(ev.end) || 0);
      if (e <= s) e = s + 60;
      return { key: key, startMin: s, endMin: e, allDay: !!ev.allDay, event: ev };
    });
  }

  var CALENDAR_COLORS = [
    '#f44336', '#e91e63', '#9c27b0', '#673ab7', '#6d5ae0',
    '#3f51b5', '#2196f3', '#03a9f4', '#00bcd4', '#009688',
    '#2f9e6e', '#4caf50', '#8bc34a', '#cddc39', '#ffeb3b',
    '#ffc107', '#e8890c', '#ff5722', '#795548', '#607d8b'
  ];

  function defaultCalendars() {
    return [
      { id: 'personal', name: 'Personal', color: '#6d5ae0', visible: true },
      { id: 'work', name: 'Work', color: '#2f9e6e', visible: true },
      { id: 'family', name: 'Family', color: '#e8890c', visible: true }
    ];
  }

  function unfoldIcs(text) {
    var lines = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var out = [];
    lines.forEach(function (line) {
      if ((line.charAt(0) === ' ' || line.charAt(0) === '\t') && out.length) {
        out[out.length - 1] += line.slice(1);
      } else {
        out.push(line);
      }
    });
    return out;
  }

  function parseIcsLine(line) {
    var inQuotes = false;
    var colon = -1;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === ':' && !inQuotes) { colon = i; break; }
    }
    if (colon === -1) return null;
    var head = line.slice(0, colon);
    var value = line.slice(colon + 1);
    var semi = head.indexOf(';');
    var name = (semi === -1 ? head : head.slice(0, semi)).trim().toUpperCase();
    var params = {};
    if (semi !== -1) {
      head.slice(semi + 1).split(';').forEach(function (p) {
        var eq = p.indexOf('=');
        if (eq !== -1) params[p.slice(0, eq).trim().toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
      });
    }
    return { name: name, params: params, value: value };
  }

  function icsUnescape(text) {
    return String(text)
      .replace(/\\n/gi, '\n')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\\\\/g, '\\');
  }

  function parseIcsDateTime(value) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(String(value).trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2] - 1, d = +m[3];
    if (mo < 0 || mo > 11 || d < 1 || d > 31) return null;
    if (!m[4]) return { date: toKey(y, mo, d), time: '', allDay: true };
    var hh = +m[4], mi = +m[5], ss = +m[6] || 0;
    if (m[7] === 'Z') {
      var dt = new Date(Date.UTC(y, mo, d, hh, mi, ss));
      return { date: dateToKey(dt), time: pad2(dt.getHours()) + ':' + pad2(dt.getMinutes()), allDay: false };
    }
    return { date: toKey(y, mo, d), time: pad2(hh) + ':' + pad2(mi), allDay: false };
  }

  function parseIcsDurationMs(value) {
    var m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(value).trim().toUpperCase());
    if (!m || (!m[1] && !m[2] && !m[3] && !m[4] && !m[5])) return null;
    return (((+(m[1] || 0) * 7 + +(m[2] || 0)) * 24 + +(m[3] || 0)) * 60 + +(m[4] || 0)) * 60000 + (+(m[5] || 0)) * 1000;
  }

  function parseIcsRrule(value) {
    var parts = {};
    String(value).split(';').forEach(function (p) {
      var eq = p.indexOf('=');
      if (eq !== -1) parts[p.slice(0, eq).trim().toUpperCase()] = p.slice(eq + 1);
    });
    var freq = String(parts.FREQ || 'none').toLowerCase();
    if (['daily', 'weekly', 'monthly', 'yearly'].indexOf(freq) === -1) freq = 'none';
    var until = '';
    if (parts.UNTIL) {
      var u = parseIcsDateTime(parts.UNTIL);
      if (u) until = u.date;
    }
    return { freq: freq, interval: Math.max(1, parseInt(parts.INTERVAL, 10) || 1), until: until };
  }

  function icsEventToApp(cur) {
    var s = cur.dtstart;
    if (!s || cur.cancelled) return null;
    var ev = {
      uid: cur.uid || '',
      title: (cur.title || '').trim() || 'Event',
      date: s.date,
      start: '',
      end: '',
      allDay: !!s.allDay,
      location: (cur.location || '').trim(),
      notes: (cur.notes || '').trim(),
      reminder: '',
      repeat: cur.repeat || { freq: 'none', interval: 1, until: '' }
    };
    if (s.allDay) return ev;
    ev.start = s.time || '00:00';
    var endTime = null;
    if (cur.dtend && !cur.dtend.allDay) {
      endTime = cur.dtend.date === s.date ? cur.dtend.time : '23:59';
    } else if (cur.duration) {
      var ms = parseIcsDurationMs(cur.duration);
      if (ms != null) {
        var base = keyToDate(s.date);
        var mins = minutesOf(ev.start) || 0;
        var dt = new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.floor(mins / 60), mins % 60);
        dt = new Date(dt.getTime() + ms);
        endTime = dateToKey(dt) === s.date ? pad2(dt.getHours()) + ':' + pad2(dt.getMinutes()) : '23:59';
      }
    }
    var sm = minutesOf(ev.start);
    var em = minutesOf(endTime);
    if (em == null || em <= sm) em = sm + 60;
    ev.end = timeOf(em);
    return ev;
  }

  function parseIcs(text) {
    var name = '';
    var events = [];
    var cur = null;
    unfoldIcs(text).forEach(function (line) {
      if (!line) return;
      var upper = line.toUpperCase();
      if (upper === 'BEGIN:VEVENT') { cur = { repeat: { freq: 'none', interval: 1, until: '' } }; return; }
      if (upper === 'END:VEVENT') {
        if (cur) {
          var ev = icsEventToApp(cur);
          if (ev) events.push(ev);
        }
        cur = null;
        return;
      }
      var p = parseIcsLine(line);
      if (!p) return;
      if (!cur) {
        if (p.name === 'X-WR-CALNAME') name = icsUnescape(p.value).trim();
        return;
      }
      switch (p.name) {
        case 'UID': cur.uid = p.value.trim(); break;
        case 'SUMMARY': cur.title = icsUnescape(p.value); break;
        case 'DTSTART': cur.dtstart = parseIcsDateTime(p.value); break;
        case 'DTEND': cur.dtend = parseIcsDateTime(p.value); break;
        case 'DURATION': cur.duration = p.value; break;
        case 'RRULE': cur.repeat = parseIcsRrule(p.value); break;
        case 'LOCATION': cur.location = icsUnescape(p.value); break;
        case 'DESCRIPTION': cur.notes = icsUnescape(p.value); break;
        case 'STATUS': cur.cancelled = p.value.trim().toUpperCase() === 'CANCELLED'; break;
      }
    });
    return { name: name, events: events };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      STORAGE_KEY: STORAGE_KEY,
      CALENDARS_KEY: CALENDARS_KEY,
      THEME_KEY: THEME_KEY,
      LEGACY_KEY: LEGACY_KEY,
      HOUR_H: HOUR_H,
      pad2: pad2,
      toKey: toKey,
      dateToKey: dateToKey,
      parseKey: parseKey,
      keyToDate: keyToDate,
      todayKey: todayKey,
      addDaysKey: addDaysKey,
      addMonthsKey: addMonthsKey,
      addYearsKey: addYearsKey,
      buildMonth: buildMonth,
      buildWeek: buildWeek,
      minutesOf: minutesOf,
      timeOf: timeOf,
      sortEvents: sortEvents,
      formatLong: formatLong,
      formatShort: formatShort,
      repeatLabel: repeatLabel,
      reminderLabel: reminderLabel,
      repeatOccurrences: repeatOccurrences,
      eventOccurrences: eventOccurrences,
      defaultCalendars: defaultCalendars,
      CALENDAR_COLORS: CALENDAR_COLORS,
      unfoldIcs: unfoldIcs,
      parseIcsLine: parseIcsLine,
      icsUnescape: icsUnescape,
      parseIcsDateTime: parseIcsDateTime,
      parseIcsDurationMs: parseIcsDurationMs,
      parseIcsRrule: parseIcsRrule,
      icsEventToApp: icsEventToApp,
      parseIcs: parseIcs
    };
    return;
  }

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function uid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  var events = loadJSON(STORAGE_KEY, []);
  var calendars = loadJSON(CALENDARS_KEY, null) || defaultCalendars();
  var theme = loadJSON(THEME_KEY, '') || 'dark';

  function migrateLegacy() {
    var raw = null;
    try { raw = localStorage.getItem(LEGACY_KEY); } catch (e) { return; }
    if (!raw) return;
    try {
      var old = JSON.parse(raw);
      var changed = false;
      Object.keys(old || {}).forEach(function (k) {
        (old[k] || []).forEach(function (o) {
          var start = o.time || '';
          events.push({
            id: o.id || uid(),
            title: o.title || 'Event',
            calendarId: 'personal',
            date: k,
            start: start,
            end: start ? timeOf(minutesOf(start) + 60) : '',
            allDay: !start,
            location: '',
            notes: '',
            reminder: '',
            repeat: { freq: 'none', interval: 1, until: '' }
          });
          changed = true;
        });
      });
      if (changed) saveJSON(STORAGE_KEY, events);
      localStorage.removeItem(LEGACY_KEY);
    } catch (e) {}
  }

  var today = todayKey();
  var state = { view: 'month', cursor: today, selected: today, editing: null };
  var pendingColor = '#6d5ae0';
  var paletteTarget = null;
  var pendingDeleteId = null;
  var renamingId = null;
  var urlStatusTimer = null;

  var els = {
    viewLabel: document.getElementById('viewLabel'),
    prevBtn: document.getElementById('prevBtn'),
    todayBtn: document.getElementById('todayBtn'),
    nextBtn: document.getElementById('nextBtn'),
    newEventBtn: document.getElementById('newEventBtn'),
    themeToggle: document.getElementById('themeToggle'),
    viewMonth: document.getElementById('viewMonth'),
    viewWeek: document.getElementById('viewWeek'),
    viewDay: document.getElementById('viewDay'),
    viewAgenda: document.getElementById('viewAgenda'),
    viewMenu: document.getElementById('viewMenu'),
    viewMenuBtn: document.getElementById('viewMenuBtn'),
    viewMenuLabel: document.getElementById('viewMenuLabel'),
    tzLabel: document.getElementById('tzLabel'),
    miniMonth: document.getElementById('miniMonth'),
    calendarList: document.getElementById('calendarList'),
    newCalName: document.getElementById('newCalName'),
    newCalColorBtn: document.getElementById('newCalColorBtn'),
    calColorPop: document.getElementById('calColorPop'),
    calColorGrid: document.getElementById('calColorGrid'),
    addCalBtn: document.getElementById('addCalBtn'),
    newCalUrl: document.getElementById('newCalUrl'),
    addCalUrlBtn: document.getElementById('addCalUrlBtn'),
    calUrlStatus: document.getElementById('calUrlStatus'),
    mainView: document.getElementById('mainView'),
    eventModal: document.getElementById('eventModal'),
    evModalTitle: document.getElementById('evModalTitle'),
    eventForm: document.getElementById('eventForm'),
    evTitle: document.getElementById('evTitle'),
    evCalendar: document.getElementById('evCalendar'),
    evCalDot: document.getElementById('evCalDot'),
    evDate: document.getElementById('evDate'),
    evAllDay: document.getElementById('evAllDay'),
    evStart: document.getElementById('evStart'),
    evEnd: document.getElementById('evEnd'),
    evLocation: document.getElementById('evLocation'),
    evNotes: document.getElementById('evNotes'),
    evReminder: document.getElementById('evReminder'),
    evRepeat: document.getElementById('evRepeat'),
    evRepeatInterval: document.getElementById('evRepeatInterval'),
    evRepeatUntil: document.getElementById('evRepeatUntil'),
    evDelete: document.getElementById('evDelete'),
    evCancel: document.getElementById('evCancel'),
    detailModal: document.getElementById('detailModal'),
    detBody: document.getElementById('detBody'),
    detEdit: document.getElementById('detEdit'),
    detDelete: document.getElementById('detDelete'),
    detClose: document.getElementById('detClose'),
    calDelModal: document.getElementById('calDelModal'),
    calDelText: document.getElementById('calDelText'),
    calDelConfirm: document.getElementById('calDelConfirm'),
    calDelCancel: document.getElementById('calDelCancel')
  };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  function calendarById(id) {
    for (var i = 0; i < calendars.length; i++) if (calendars[i].id === id) return calendars[i];
    return calendars[0];
  }
  function colorOf(ev) { var c = calendarById(ev.calendarId); return c ? c.color : '#6d5ae0'; }
  function isVisible(ev) { var c = calendarById(ev.calendarId); return !c || c.visible !== false; }

  function occurrencesBetween(fromKey, toKey) {
    var out = [];
    events.forEach(function (ev) {
      if (!isVisible(ev)) return;
      eventOccurrences(ev, fromKey, toKey).forEach(function (occ) { out.push(occ); });
    });
    out.sort(function (a, b) {
      if (a.key !== b.key) return a.key < b.key ? -1 : 1;
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return a.startMin - b.startMin;
    });
    return out;
  }

  function sortOccs(list) {
    return list.slice().sort(function (a, b) {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return a.startMin - b.startMin;
    });
  }

  function layoutDay(occs) {
    var sorted = occs.slice().sort(function (a, b) {
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      return b.endMin - a.endMin;
    });
    var clusters = [];
    sorted.forEach(function (o) {
      var cl = null;
      for (var i = 0; i < clusters.length; i++) {
        if (clusters[i].end > o.startMin) { cl = clusters[i]; break; }
      }
      if (!cl) { cl = { end: 0, items: [] }; clusters.push(cl); }
      cl.end = Math.max(cl.end, o.endMin);
      cl.items.push(o);
    });
    clusters.forEach(function (cl) {
      var colEnds = [];
      cl.items.forEach(function (o) {
        var col = 0;
        while (col < colEnds.length && colEnds[col] > o.startMin) col++;
        if (col === colEnds.length) colEnds.push(0);
        colEnds[col] = o.endMin;
        o._col = col;
      });
      var n = Math.max(1, colEnds.length);
      cl.items.forEach(function (o) {
        o.leftPct = (o._col / n) * 100;
        o.widthPct = 100 / n;
      });
    });
    return sorted;
  }

  function periodLabel() {
    var c = state.cursor;
    if (state.view === 'month') {
      var p = parseKey(c);
      return MONTHS[p.m] + ' ' + p.y;
    }
    if (state.view === 'day') return formatLong(c);
    if (state.view === 'week') {
      var w = buildWeek(c);
      var a = w[0].key;
      var b = w[6].key;
      var pa = parseKey(a);
      var pb = parseKey(b);
      if (pa.y === pb.y && pa.m === pb.m) return formatShort(a) + ' – ' + pad2(pb.d) + ', ' + pb.y;
      if (pa.y === pb.y) return formatShort(a) + ' – ' + formatShort(b) + ', ' + pb.y;
      return formatShort(a) + ', ' + pa.y + ' – ' + formatShort(b) + ', ' + pb.y;
    }
    return 'Agenda';
  }

  function render() {
    els.viewLabel.textContent = periodLabel();
    var map = { month: els.viewMonth, week: els.viewWeek, day: els.viewDay, agenda: els.viewAgenda };
    Object.keys(map).forEach(function (v) {
      map[v].className = 'view-btn' + (state.view === v ? ' active' : '');
    });
    if (els.viewMenuLabel) els.viewMenuLabel.textContent = VIEW_NAMES[state.view];
    renderMini();
    renderCalendars();
    renderMain();
  }

  function renderMini() {
    var p = parseKey(state.cursor);
    var weekKeys = null;
    if (state.view === 'week') {
      weekKeys = {};
      buildWeek(state.cursor).forEach(function (d) { weekKeys[d.key] = true; });
    }
    els.miniMonth.innerHTML = '';
    var head = el('div', 'mm-head');
    head.appendChild(el('span', 'mm-title', MONTHS[p.m] + ' ' + p.y));
    var prev = el('button', 'mm-nav', '\u2039');
    prev.type = 'button';
    prev.title = 'Previous month';
    prev.setAttribute('aria-label', 'Previous month');
    prev.addEventListener('click', function () { shiftMini(-1); });
    head.appendChild(prev);
    var next = el('button', 'mm-nav', '\u203a');
    next.type = 'button';
    next.title = 'Next month';
    next.setAttribute('aria-label', 'Next month');
    next.addEventListener('click', function () { shiftMini(1); });
    head.appendChild(next);
    els.miniMonth.appendChild(head);
    var grid = el('div', 'mm-grid');
    grid.appendChild(el('div', 'mm-corner'));
    var todayCol = weekdayColumn(new Date());
    WEEKDAYS.forEach(function (w, i) {
      grid.appendChild(el('div', 'mm-wd' + (i === todayCol ? ' is-today' : ''), w.charAt(0)));
    });
    buildMonth(p.y, p.m).forEach(function (cell, idx) {
      if (idx % 7 === 0) grid.appendChild(el('div', 'mm-wn', String(isoWeekNumber(cell.date))));
      var c = el('div', 'mm-cell'
        + (cell.inMonth ? '' : ' outside')
        + (cell.key === today ? ' today' : '')
        + (cell.key === state.selected ? ' selected' : '')
        + (weekKeys && weekKeys[cell.key] ? ' in-week' : ''));
      c.textContent = String(cell.date.getDate());
      c.dataset.key = cell.key;
      c.addEventListener('click', function () {
        state.cursor = cell.key;
        state.selected = cell.key;
        render();
      });
      grid.appendChild(c);
    });
    els.miniMonth.appendChild(grid);
  }

  function shiftMini(delta) {
    state.cursor = addMonthsKey(state.cursor, delta);
    render();
  }

  function renderCalendars() {
    els.calendarList.innerHTML = '';
    calendars.forEach(function (c, i) {
      var row = el('div', 'cal-item');
      var swatch = el('button', 'cal-swatch');
      swatch.type = 'button';
      swatch.style.background = c.color;
      swatch.title = 'Change color';
      swatch.setAttribute('aria-label', 'Change color of ' + c.name);
      swatch.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        togglePalette({ mode: 'cal', id: c.id }, swatch);
      });
      var name = el('span', 'cal-name', c.name);
      name.title = 'Click to rename' + (c.url ? ' (subscribed from ' + c.url + ')' : '');
      name.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        renamingId = c.id;
        render();
      });
      var toggle = el('input', 'cal-toggle');
      toggle.type = 'checkbox';
      toggle.checked = c.visible !== false;
      toggle.title = 'Show/hide';
      toggle.style.backgroundColor = c.visible === false ? 'transparent' : c.color;
      toggle.style.borderColor = c.visible === false ? c.color : 'transparent';
      toggle.addEventListener('change', function () {
        calendars[i].visible = toggle.checked;
        saveJSON(CALENDARS_KEY, calendars);
        render();
      });
      row.appendChild(swatch);
      if (renamingId === c.id) {
        var input = el('input', 'cal-name-input');
        input.type = 'text';
        input.maxLength = 40;
        input.value = c.name;
        input.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            if (e.preventDefault) e.preventDefault();
            commitRename(c, input);
          } else if (e.key === 'Escape') {
            renamingId = null;
            render();
          }
        });
        input.addEventListener('blur', function () { commitRename(c, input); });
        row.appendChild(input);
        if (input.focus) input.focus();
      } else {
        row.appendChild(name);
      }
      row.appendChild(toggle);
      if (c.url) {
        var ref = el('button', 'cal-refresh', '↻');
        ref.type = 'button';
        ref.title = 'Refresh from URL';
        ref.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          refreshUrlCalendar(c, { announce: true });
        });
        row.appendChild(ref);
      }
      if (calendars.length > 1) {
        var del = el('button', 'cal-del', '×');
        del.type = 'button';
        del.title = 'Delete calendar';
        del.addEventListener('click', function () { requestDeleteCalendar(c.id); });
        row.appendChild(del);
      }
      els.calendarList.appendChild(row);
    });
  }

  function addCalendar() {
    var name = (els.newCalName.value || '').trim();
    if (!name) return;
    calendars.push({ id: uid(), name: name, color: pendingColor, visible: true });
    els.newCalName.value = '';
    saveJSON(CALENDARS_KEY, calendars);
    render();
  }

  function setUrlStatus(msg, isError) {
    if (!els.calUrlStatus) return;
    if (urlStatusTimer && typeof clearTimeout === 'function') clearTimeout(urlStatusTimer);
    urlStatusTimer = null;
    els.calUrlStatus.textContent = msg || '';
    els.calUrlStatus.hidden = !msg;
    els.calUrlStatus.className = 'cal-url-status' + (isError ? ' error' : '');
    if (msg && typeof setTimeout === 'function') {
      urlStatusTimer = setTimeout(function () {
        els.calUrlStatus.className += ' fade';
        urlStatusTimer = setTimeout(function () {
          els.calUrlStatus.hidden = true;
          els.calUrlStatus.className = 'cal-url-status' + (isError ? ' error' : '');
          urlStatusTimer = null;
        }, 600);
      }, 3000);
    }
  }

  function urlHost(url) {
    var m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url);
    return m ? m[1] : '';
  }

  function calendarByUrl(url) {
    for (var i = 0; i < calendars.length; i++) if (calendars[i].url === url) return calendars[i];
    return null;
  }

  function importUrlEvents(cal, parsed) {
    events = events.filter(function (e) { return e.calendarId !== cal.id; });
    parsed.events.forEach(function (pe) {
      events.push({
        id: uid(),
        title: pe.title,
        calendarId: cal.id,
        date: pe.date,
        start: pe.allDay ? '' : pe.start,
        end: pe.allDay ? '' : pe.end,
        allDay: pe.allDay,
        location: pe.location,
        notes: pe.notes,
        reminder: '',
        repeat: pe.repeat
      });
    });
    saveJSON(STORAGE_KEY, events);
  }

  function fetchIcs(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (text) { return parseIcs(text); });
  }

  function refreshUrlCalendar(cal, opts) {
    opts = opts || {};
    return fetchIcs(cal.url).then(function (parsed) {
      importUrlEvents(cal, parsed);
      saveJSON(CALENDARS_KEY, calendars);
      render();
      if (opts.announce) setUrlStatus('Refreshed "' + cal.name + '" (' + parsed.events.length + ' events)', false);
      return parsed.events.length;
    }).catch(function (err) {
      if (opts.announce) setUrlStatus('Refresh failed: ' + (err && err.message ? err.message : err), true);
      else if (typeof console !== 'undefined' && console.warn) console.warn('Calendar sync failed for ' + cal.url, err);
      return -1;
    });
  }

  function addCalendarFromUrl() {
    var url = (els.newCalUrl.value || '').trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      setUrlStatus('Enter a valid http(s) calendar URL (.ics)', true);
      return;
    }
    setUrlStatus('Loading ' + url + ' …', false);
    var existing = calendarByUrl(url);
    fetchIcs(url).then(function (parsed) {
      var cal = existing;
      if (!cal) {
        var name = (els.newCalName.value || '').trim() || parsed.name || urlHost(url) || 'Calendar';
        cal = { id: uid(), name: name, color: pendingColor, visible: true, url: url };
        calendars.push(cal);
        saveJSON(CALENDARS_KEY, calendars);
      }
      importUrlEvents(cal, parsed);
      els.newCalUrl.value = '';
      els.newCalName.value = '';
      render();
      setUrlStatus((existing ? 'Refreshed "' : 'Added "') + cal.name + '" (' + parsed.events.length + ' events)', false);
    }).catch(function (err) {
      setUrlStatus('Could not load calendar: ' + (err && err.message ? err.message : err)
        + '. The server must allow cross-origin requests (CORS).', true);
    });
  }

  function commitRename(c, input) {
    if (renamingId !== c.id) return;
    renamingId = null;
    var name = (input.value || '').trim();
    if (name && name !== c.name) {
      c.name = name;
      saveJSON(CALENDARS_KEY, calendars);
    }
    render();
  }

  function requestDeleteCalendar(id) {
    if (calendars.length <= 1) return;
    var target = calendarById(id);
    var fallback = null;
    for (var i = 0; i < calendars.length; i++) {
      if (calendars[i].id !== id) { fallback = calendars[i]; break; }
    }
    if (!target) return;
    pendingDeleteId = id;
    if (target.url) {
      var n = events.filter(function (e) { return e.calendarId === id; }).length;
      els.calDelText.textContent = 'Unsubscribe from "' + target.name + '"? Its ' + n + ' event' + (n === 1 ? '' : 's') + ' will be removed.';
    } else {
      if (!fallback) return;
      els.calDelText.textContent = 'Delete calendar "' + target.name + '"? Its events will move to "' + fallback.name + '".';
    }
    els.calDelModal.hidden = false;
  }

  function closeCalDel() {
    els.calDelModal.hidden = true;
    pendingDeleteId = null;
  }

  function confirmDeleteCalendar() {
    var id = pendingDeleteId;
    closeCalDel();
    if (!id || calendars.length <= 1) return;
    var target = calendarById(id);
    calendars = calendars.filter(function (c) { return c.id !== id; });
    if (target && target.url) {
      events = events.filter(function (ev) { return ev.calendarId !== id; });
    } else {
      var fallback = calendars[0].id;
      events.forEach(function (ev) { if (ev.calendarId === id) ev.calendarId = fallback; });
    }
    saveJSON(CALENDARS_KEY, calendars);
    saveJSON(STORAGE_KEY, events);
    render();
  }

  function togglePalette(target, anchor) {
    if (!els.calColorPop.hidden && paletteTarget && paletteTarget.mode === target.mode && paletteTarget.id === target.id) {
      closePalette();
    } else {
      openPalette(target, anchor);
    }
  }

  function openPalette(target, anchor) {
    paletteTarget = target;
    renderPalette();
    els.calColorPop.hidden = false;
    var pop = els.calColorPop;
    if (anchor && typeof anchor.getBoundingClientRect === 'function') {
      var r = anchor.getBoundingClientRect();
      var vw = (typeof window !== 'undefined' && window.innerWidth) || 1024;
      var vh = (typeof window !== 'undefined' && window.innerHeight) || 768;
      var pw = pop.offsetWidth || 180;
      var ph = pop.offsetHeight || 150;
      pop.style.top = Math.max(8, Math.min(r.bottom + 6, vh - ph - 8)) + 'px';
      pop.style.left = Math.max(8, Math.min(r.left, vw - pw - 8)) + 'px';
    }
  }

  function closePalette() {
    els.calColorPop.hidden = true;
    paletteTarget = null;
  }

  function renderPalette() {
    els.calColorGrid.innerHTML = '';
    var current = paletteTarget && paletteTarget.mode === 'cal'
      ? (calendarById(paletteTarget.id) || {}).color
      : pendingColor;
    CALENDAR_COLORS.forEach(function (color) {
      var s = el('button', 'pal-swatch' + (color === current ? ' selected' : ''));
      s.type = 'button';
      s.style.background = color;
      s.title = color;
      s.setAttribute('aria-label', 'Color ' + color);
      s.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        applyPaletteColor(color);
      });
      els.calColorGrid.appendChild(s);
    });
  }

  function applyPaletteColor(color) {
    if (!paletteTarget) { closePalette(); return; }
    if (paletteTarget.mode === 'cal') {
      var c = calendarById(paletteTarget.id);
      if (c) {
        c.color = color;
        saveJSON(CALENDARS_KEY, calendars);
      }
      closePalette();
      render();
    } else {
      pendingColor = color;
      els.newCalColorBtn.style.background = color;
      closePalette();
    }
  }

  function renderMain() {
    els.mainView.innerHTML = '';
    if (state.view === 'month') renderMonthView();
    else if (state.view === 'week') renderTimeView(buildWeek(state.cursor));
    else if (state.view === 'day') renderTimeView([{ date: keyToDate(state.cursor), key: state.cursor }]);
    else renderAgendaView();
  }

  function renderMonthView() {
    var p = parseKey(state.cursor);
    var cells = buildMonth(p.y, p.m);
    var byKey = {};
    occurrencesBetween(cells[0].key, cells[41].key).forEach(function (o) {
      (byKey[o.key] = byKey[o.key] || []).push(o);
    });
    var wrap = el('div', 'month-grid');
    wrap.appendChild(el('div', 'wk-corner'));
    var todayCol = weekdayColumn(new Date());
    WEEKDAYS.forEach(function (w, i) {
      wrap.appendChild(el('div', 'weekday-h' + (i === todayCol ? ' is-today' : ''), w));
    });
    cells.forEach(function (cell, idx) {
      if (idx % 7 === 0) wrap.appendChild(el('div', 'wk-num', String(isoWeekNumber(cell.date))));
      var c = el('div', 'm-cell'
        + (cell.inMonth ? '' : ' outside')
        + (cell.key === today ? ' today' : '')
        + (cell.key === state.selected ? ' selected' : ''));
      c.dataset.key = cell.key;
      c.appendChild(el('span', 'dnum', String(cell.date.getDate())));
      var list = sortOccs(byKey[cell.key] || []);
      list.slice(0, 3).forEach(function (o) {
        var color = colorOf(o.event);
        var chip;
        if (o.allDay) {
          chip = el('div', 'chip allday', o.event.title);
          chip.style.background = color;
        } else {
          chip = el('div', 'chip timed', timeOf(o.startMin) + ' ' + o.event.title);
          chip.style.backgroundImage = 'radial-gradient(circle at 5px 50%, ' + color + ' 0 3.5px, transparent 4px)';
        }
        chip.title = o.event.title;
        chip.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          openDetail(o.event);
        });
        c.appendChild(chip);
      });
      if (list.length > 3) c.appendChild(el('div', 'more', '+' + (list.length - 3) + ' more'));
      c.addEventListener('click', function () {
        state.selected = cell.key;
        state.cursor = cell.key;
        state.view = 'day';
        render();
      });
      wrap.appendChild(c);
    });
    els.mainView.appendChild(wrap);
  }

  function renderTimeView(days) {
    var byKey = {};
    occurrencesBetween(days[0].key, days[days.length - 1].key).forEach(function (o) {
      (byKey[o.key] = byKey[o.key] || []).push(o);
    });
    var wrap = el('div', 'week-wrap');
    var cols = '56px repeat(' + days.length + ', 1fr)';

    var head = el('div', 'wg-head');
    head.style.gridTemplateColumns = cols;
    head.appendChild(el('div', 'wg-corner'));
    days.forEach(function (d) {
      var h = el('div', 'wg-day-h'
        + (d.key === today ? ' today' : '')
        + (d.key === state.selected ? ' selected' : ''));
      h.appendChild(el('div', 'wg-wd', WEEKDAYS[(d.date.getDay() + 6) % 7]));
      h.appendChild(el('div', 'wg-num', String(d.date.getDate())));
      h.addEventListener('click', function () {
        state.cursor = d.key;
        state.selected = d.key;
        if (state.view === 'week') state.view = 'day';
        render();
      });
      head.appendChild(h);
    });
    wrap.appendChild(head);

    var ad = el('div', 'wg-allday');
    ad.style.gridTemplateColumns = cols;
    ad.appendChild(el('div', 'wg-corner'));
    days.forEach(function (d) {
      var cell = el('div', 'wg-allday-cell');
      sortOccs(byKey[d.key] || []).filter(function (o) { return o.allDay; }).forEach(function (o) {
        var chip = el('div', 'chip', o.event.title);
        chip.style.background = colorOf(o.event);
        chip.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          openDetail(o.event);
        });
        cell.appendChild(chip);
      });
      ad.appendChild(cell);
    });
    wrap.appendChild(ad);

    var body = el('div', 'wg-body');
    var times = el('div', 'wg-times');
    for (var h = 0; h < 24; h++) {
      times.appendChild(el('div', 'wg-hour', pad2(h) + ':00'));
    }
    body.appendChild(times);

    var colsEl = el('div', 'wg-cols');
    colsEl.style.gridTemplateColumns = 'repeat(' + days.length + ', 1fr)';
    days.forEach(function (d) {
      var col = el('div', 'wg-col');
      col.dataset.key = d.key;
      col.style.height = (24 * HOUR_H) + 'px';
      for (var hh = 0; hh < 24; hh++) {
        (function (hour) {
          var s = el('div', 'wg-slot');
          s.addEventListener('click', function (e) {
            var rect = col.getBoundingClientRect ? col.getBoundingClientRect() : { top: 0 };
            var y = (e && typeof e.clientY === 'number' ? e.clientY : hour * HOUR_H) - rect.top;
            var h2 = Math.min(23, Math.max(0, Math.floor(y / HOUR_H)));
            openEventModal({ date: d.key, start: timeOf(h2 * 60), end: timeOf((h2 + 1) * 60) });
          });
          col.appendChild(s);
        })(hh);
      }
      layoutDay((byKey[d.key] || []).filter(function (o) { return !o.allDay; })).forEach(function (o) {
        var b = el('div', 'ev-block', timeOf(o.startMin) + ' – ' + timeOf(o.endMin) + ' ' + o.event.title);
        b.style.background = tint(colorOf(o.event), 0.28);
        b.style.borderLeftColor = colorOf(o.event);
        b.style.top = (o.startMin / 60 * HOUR_H) + 'px';
        b.style.height = Math.max(20, (o.endMin - o.startMin) / 60 * HOUR_H - 2) + 'px';
        b.style.left = 'calc(' + o.leftPct + '% + 2px)';
        b.style.width = 'calc(' + o.widthPct + '% - 4px)';
        b.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          openDetail(o.event);
        });
        col.appendChild(b);
      });
      if (d.key === today) {
        var now = new Date();
        var line = el('div', 'now-line');
        line.style.top = ((now.getHours() * 60 + now.getMinutes()) / 60 * HOUR_H) + 'px';
        col.appendChild(line);
      }
      colsEl.appendChild(col);
    });
    body.appendChild(colsEl);
    wrap.appendChild(body);
    els.mainView.appendChild(wrap);
  }

  function renderAgendaView() {
    var from = state.cursor < today ? today : state.cursor;
    var to = addDaysKey(from, 60);
    var occs = occurrencesBetween(from, to);
    var wrap = el('div', 'agenda-wrap');
    if (!occs.length) wrap.appendChild(el('div', 'agenda-empty', 'No upcoming events.'));
    var lastKey = '';
    occs.forEach(function (o) {
      if (o.key !== lastKey) {
        lastKey = o.key;
        wrap.appendChild(el('div', 'ag-day', formatLong(o.key)));
      }
      var row = el('div', 'ag-row');
      row.appendChild(el('span', 'ag-time', o.allDay ? 'All day' : timeOf(o.startMin) + ' – ' + timeOf(o.endMin)));
      var dot = el('span', 'cal-dot');
      dot.style.background = colorOf(o.event);
      row.appendChild(dot);
      row.appendChild(el('span', 'ag-title', o.event.title));
      row.appendChild(el('span', 'ag-cal', calendarById(o.event.calendarId).name));
      row.addEventListener('click', function () { openDetail(o.event); });
      wrap.appendChild(row);
    });
    els.mainView.appendChild(wrap);
  }

  function rebuildCalendarOptions(selectedId) {
    els.evCalendar.innerHTML = '';
    calendars.forEach(function (c) {
      if (c.url && c.id !== selectedId) return;
      var o = el('option', '', c.name);
      o.value = c.id;
      o.style.color = c.color;
      els.evCalendar.appendChild(o);
    });
    var def = null;
    for (var i = 0; i < calendars.length; i++) {
      if (!calendars[i].url) { def = calendars[i].id; break; }
    }
    els.evCalendar.value = selectedId || def || (calendars[0] && calendars[0].id);
    updateCalDot();
  }

  function updateCalDot() {
    var c = calendarById(els.evCalendar.value);
    if (c) els.evCalDot.style.background = c.color;
  }

  function updateTimeFields() {
    var d = !!els.evAllDay.checked;
    els.evStart.disabled = d;
    els.evEnd.disabled = d;
  }

  function openEventModal(defaults, existing) {
    state.editing = existing || null;
    defaults = defaults || {};
    els.evModalTitle.textContent = existing ? 'Edit event' : 'New event';
    els.evTitle.value = existing ? existing.title : (defaults.title || '');
    els.evDate.value = existing ? existing.date : (defaults.date || state.selected);
    els.evAllDay.checked = existing ? !!existing.allDay : !!defaults.allDay;
    els.evStart.value = existing ? existing.start : (defaults.start || '09:00');
    els.evEnd.value = existing ? existing.end : (defaults.end || '10:00');
    els.evLocation.value = existing ? (existing.location || '') : '';
    els.evNotes.value = existing ? (existing.notes || '') : '';
    els.evReminder.value = existing ? (existing.reminder || '') : '';
    var rep = existing ? existing.repeat : (defaults.repeat || { freq: 'none', interval: 1, until: '' });
    els.evRepeat.value = (rep && rep.freq) || 'none';
    els.evRepeatInterval.value = String(Math.max(1, (rep && rep.interval) || 1));
    els.evRepeatUntil.value = (rep && rep.until) || '';
    els.evDelete.style.display = existing ? '' : 'none';
    rebuildCalendarOptions(existing ? existing.calendarId : (defaults.calendarId || 'personal'));
    updateTimeFields();
    els.eventModal.hidden = false;
    if (els.evTitle.focus) els.evTitle.focus();
  }

  function closeModals() {
    els.eventModal.hidden = true;
    els.detailModal.hidden = true;
    state.editing = null;
  }

  function onSave(e) {
    if (e && e.preventDefault) e.preventDefault();
    var title = (els.evTitle.value || '').trim();
    if (!title) return;
    var allDay = !!els.evAllDay.checked;
    var start = allDay ? '' : (els.evStart.value || '09:00');
    var end = allDay ? '' : (els.evEnd.value || '');
    if (!allDay) {
      var s = minutesOf(start);
      var en = minutesOf(end);
      if (s == null) s = 9 * 60;
      if (en == null || en <= s) en = s + 60;
      start = timeOf(s);
      end = timeOf(en);
    }
    var freq = els.evRepeat.value || 'none';
    var rep = freq === 'none'
      ? { freq: 'none', interval: 1, until: '' }
      : { freq: freq, interval: Math.max(1, parseInt(els.evRepeatInterval.value, 10) || 1), until: els.evRepeatUntil.value || '' };
    var ev = {
      id: state.editing ? state.editing.id : uid(),
      title: title,
      calendarId: els.evCalendar.value || 'personal',
      date: els.evDate.value || state.selected,
      start: start,
      end: end,
      allDay: allDay,
      location: (els.evLocation.value || '').trim(),
      notes: (els.evNotes.value || '').trim(),
      reminder: els.evReminder.value || '',
      repeat: rep
    };
    var found = false;
    for (var k = 0; k < events.length; k++) {
      if (events[k].id === ev.id) { events[k] = ev; found = true; break; }
    }
    if (!found) events.push(ev);
    saveJSON(STORAGE_KEY, events);
    closeModals();
    render();
  }

  function deleteEvent(id) {
    events = events.filter(function (e) { return e.id !== id; });
    saveJSON(STORAGE_KEY, events);
    closeModals();
    render();
  }

  function openDetail(ev) {
    var c = calendarById(ev.calendarId);
    var readOnly = !!(c && c.url);
    els.detEdit.style.display = readOnly ? 'none' : '';
    els.detDelete.style.display = readOnly ? 'none' : '';
    state.editing = ev;
    els.detBody.innerHTML = '';
    els.detBody.appendChild(el('h3', 'det-title', ev.title));
    var when = formatLong(ev.date) + (ev.allDay ? ' · All day' : ' · ' + (ev.start || '00:00') + ' – ' + (ev.end || ''));
    els.detBody.appendChild(el('div', 'det-row', when));
    els.detBody.appendChild(el('div', 'det-row', 'Calendar: ' + (c ? c.name : '')));
    els.detBody.appendChild(el('div', 'det-row', repeatLabel(ev.repeat)));
    els.detBody.appendChild(el('div', 'det-row', 'Reminder: ' + reminderLabel(ev.reminder)));
    if (ev.location) els.detBody.appendChild(el('div', 'det-row', 'Location: ' + ev.location));
    if (ev.notes) els.detBody.appendChild(el('div', 'det-row det-notes', ev.notes));
    els.detailModal.hidden = false;
  }

  function shiftPeriod(delta) {
    if (state.view === 'month') state.cursor = addMonthsKey(state.cursor, delta);
    else if (state.view === 'week') state.cursor = addDaysKey(state.cursor, 7 * delta);
    else if (state.view === 'day') state.cursor = addDaysKey(state.cursor, delta);
    else state.cursor = addDaysKey(state.cursor, 30 * delta);
    state.selected = state.cursor;
    render();
  }

  function setView(v) {
    state.view = v;
    setViewMenu(false);
    render();
  }

  function setViewMenu(open) {
    if (!els.viewMenu || !els.viewMenuBtn) return;
    els.viewMenu.hidden = !open;
    els.viewMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function goToday() {
    var t = todayKey();
    state.cursor = t;
    state.selected = t;
    render();
  }

  var THEME_ICONS = {
    dark: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">'
      + '<path d="M13.6 12.5A6.2 6.2 0 0 1 7.5 3.2 6.8 6.8 0 1 0 13.6 12.5Z" fill="currentColor"/></svg>',
    light: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">'
      + '<circle cx="10" cy="10" r="3.6" fill="currentColor"/>'
      + '<g stroke="currentColor" stroke-width="1.5" stroke-linecap="round">'
      + '<path d="M10 2.3v1.9M10 15.8v1.9M2.3 10h1.9M15.8 10h1.9M4.6 4.6l1.3 1.3M14.1 14.1l1.3 1.3M15.4 4.6l-1.3 1.3M5.9 14.1l-1.3 1.3"/>'
      + '</g></svg>'
  };

  function applyTheme(t) {
    theme = t;
    document.documentElement.dataset.theme = t;
    els.themeToggle.innerHTML = THEME_ICONS[t] || THEME_ICONS.dark;
    saveJSON(THEME_KEY, t);
  }

  function renderTimezone() {
    if (!els.tzLabel || typeof Intl === 'undefined' || !Intl.DateTimeFormat) return;
    var zone = '';
    try { zone = new Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { zone = ''; }
    var off = -new Date().getTimezoneOffset();
    var abs = Math.abs(off);
    var hours = Math.floor(abs / 60);
    var mins = abs % 60;
    var gmt = 'GMT' + (off < 0 ? '-' : '+') + hours + (mins ? ':' + pad2(mins) : '');
    els.tzLabel.textContent = zone ? gmt + ' \u00b7 ' + zone : gmt;
  }

  els.prevBtn.addEventListener('click', function () { shiftPeriod(-1); });
  els.nextBtn.addEventListener('click', function () { shiftPeriod(1); });
  els.todayBtn.addEventListener('click', goToday);
  els.newEventBtn.addEventListener('click', function () {
    openEventModal({ date: state.selected, start: '09:00', end: '10:00' });
  });
  els.themeToggle.addEventListener('click', function () { applyTheme(theme === 'dark' ? 'light' : 'dark'); });
  els.viewMonth.addEventListener('click', function () { setView('month'); });
  els.viewWeek.addEventListener('click', function () { setView('week'); });
  els.viewDay.addEventListener('click', function () { setView('day'); });
  els.viewAgenda.addEventListener('click', function () { setView('agenda'); });
  if (els.viewMenuBtn) {
    els.viewMenuBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      setViewMenu(!!(els.viewMenu && els.viewMenu.hidden));
    });
  }
  els.eventForm.addEventListener('submit', onSave);
  els.evAllDay.addEventListener('change', updateTimeFields);
  els.evCalendar.addEventListener('change', updateCalDot);
  els.addCalBtn.addEventListener('click', addCalendar);
  els.addCalUrlBtn.addEventListener('click', addCalendarFromUrl);
  els.newCalUrl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      if (e.preventDefault) e.preventDefault();
      addCalendarFromUrl();
    }
  });
  els.newCalUrl.addEventListener('input', function () { setUrlStatus('', false); });
  els.newCalColorBtn.addEventListener('click', function (e) {
    if (e && e.stopPropagation) e.stopPropagation();
    togglePalette({ mode: 'new' }, els.newCalColorBtn);
  });
  document.addEventListener('click', function (e) {
    if (!els.viewMenu || !els.viewMenuBtn || els.viewMenu.hidden) return;
    var node = e && e.target;
    if (node && els.viewMenuBtn.contains && els.viewMenuBtn.contains(node)) return;
    if (node && els.viewMenu.contains && els.viewMenu.contains(node)) return;
    setViewMenu(false);
  });
  document.addEventListener('click', function (e) {
    if (els.calColorPop.hidden) return;
    var t = e && e.target;
    if (t && typeof els.calColorPop.contains === 'function' && els.calColorPop.contains(t)) return;
    closePalette();
  });
  els.newCalName.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      if (e.preventDefault) e.preventDefault();
      addCalendar();
    }
  });
  els.evCancel.addEventListener('click', closeModals);
  els.evDelete.addEventListener('click', function () { if (state.editing) deleteEvent(state.editing.id); });
  els.detEdit.addEventListener('click', function () {
    var ev = state.editing;
    closeModals();
    if (ev) openEventModal(null, ev);
  });
  els.detDelete.addEventListener('click', function () { if (state.editing) deleteEvent(state.editing.id); });
  els.detClose.addEventListener('click', closeModals);
  els.calDelConfirm.addEventListener('click', confirmDeleteCalendar);
  els.calDelCancel.addEventListener('click', closeCalDel);
  els.calDelModal.addEventListener('click', function (e) { if (e.target === els.calDelModal) closeCalDel(); });
  els.eventModal.addEventListener('click', function (e) { if (e.target === els.eventModal) closeModals(); });
  els.detailModal.addEventListener('click', function (e) { if (e.target === els.detailModal) closeModals(); });

  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape') { closeModals(); closePalette(); closeCalDel(); setViewMenu(false); return; }
    if (e.key === 'ArrowLeft') shiftPeriod(-1);
    else if (e.key === 'ArrowRight') shiftPeriod(1);
  });

  migrateLegacy();
  if (typeof fetch === 'function') {
    calendars.forEach(function (c) { if (c.url) refreshUrlCalendar(c, {}); });
  }
  applyTheme(theme);
  renderTimezone();
  els.newCalColorBtn.style.background = pendingColor;
  render();
})();

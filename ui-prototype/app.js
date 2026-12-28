/* StayDesk – Room Booking interactive prototype.
   Plain JavaScript, no build step. All data lives in localStorage. */
'use strict';

(function () {
  /* =====================================================================
     Icons (inline SVG, always shown with a text label)
     ===================================================================== */
  const ICONS = {
    home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    bed: '<path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
    card: '<rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/>',
    rupee: '<path d="M6 3h12"/><path d="M6 8h12"/><path d="M6 13l8.5 8"/><path d="M6 13h3"/><path d="M9 13c6.667 0 6.667-10 0-10"/>',
    settings: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    swap: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
    list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    walk: '<circle cx="13" cy="4" r="2"/><path d="M7 21l3-7 3 2v5"/><path d="M10 14l1-5 4 3 3 1"/><path d="M8 9l3-1"/>'
  };
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICONS[name] || '') + '</svg>';
  }

  /* =====================================================================
     Small utilities
     ===================================================================== */
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  function inr(n) {
    const v = Math.round(Number(n) || 0);
    return (v < 0 ? '-' : '') + '₹' + Math.abs(v).toLocaleString('en-IN');
  }
  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function parseDate(s) { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return iso(d); }
  function today() { return iso(new Date()); }
  function nightsBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }
  function validDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(parseDate(s)); }
  function fmtD(s) { return parseDate(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); }
  function fmtDW(s) { return parseDate(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); }
  function fmtDY(s) { return parseDate(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function fmtLong(s) { return parseDate(s).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
  function fmtStamp(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  }
  function fmtTime(t) {
    const p = String(t || '12:00').split(':').map(Number);
    const d = new Date(2000, 0, 1, p[0], p[1] || 0);
    return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  }
  function relDay(s) {
    const n = nightsBetween(today(), s);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    return fmtDW(s);
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function phoneFmt(p) { p = String(p || ''); return p.length === 10 ? p.slice(0, 5) + ' ' + p.slice(5) : p; }
  function normPhone(s) {
    let d = String(s || '').replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return d;
  }
  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  }
  function nowStamp() { return new Date().toISOString(); }
  function stampOn(dayOffset, hh, mm) {
    const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(hh, mm || 0, 0, 0); return d.toISOString();
  }
  function toInt(v) { const s = String(v == null ? '' : v).trim(); return /^-?\d+$/.test(s) ? parseInt(s, 10) : NaN; }
  function cssEscape(s) { return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/"/g, '\\"'); }

  /* =====================================================================
     Demo data
     ===================================================================== */
  const STORE_KEY = 'staydesk-prototype-v1';
  const DATA_VERSION = 1;
  let db = null;

  function seed() {
    const T = today();
    const d = (n) => addDays(T, n);
    const roomTypes = [
      { id: 'rt-std', name: 'Standard', rate: 1800, capacity: 2 },
      { id: 'rt-dlx', name: 'Deluxe', rate: 2500, capacity: 3 },
      { id: 'rt-fam', name: 'Family Suite', rate: 3800, capacity: 4 }
    ];
    const R = (number, typeId, floor, extra) => Object.assign({
      id: 'r' + number, number: String(number), typeId,
      rate: roomTypes.find((t) => t.id === typeId).rate,
      floor, maintenance: false, maintenanceNote: '', notes: ''
    }, extra || {});
    const rooms = [
      R(101, 'rt-std', 'Ground', { notes: 'Garden facing' }),
      R(102, 'rt-std', 'Ground'),
      R(103, 'rt-dlx', 'Ground', { notes: 'Wheelchair accessible' }),
      R(104, 'rt-dlx', 'Ground'),
      R(105, 'rt-std', 'Ground'),
      R(201, 'rt-dlx', 'First', { notes: 'Balcony with valley view' }),
      R(202, 'rt-dlx', 'First'),
      R(203, 'rt-fam', 'First', { notes: 'Two double beds' }),
      R(204, 'rt-std', 'First', { maintenance: true, maintenanceNote: 'AC repair – technician visiting' }),
      R(205, 'rt-fam', 'First', { notes: 'Balcony, two double beds' })
    ];
    const G = (n, name, phone, city, preferences) => ({ id: 'g' + n, name, phone, city, preferences: preferences || '' });
    const guests = [
      G(1, 'Rajesh Kumar', '9876543210', 'Bengaluru', 'Prefers ground floor'),
      G(2, 'Priya Sharma', '9845012345', 'Mumbai', 'Vegetarian breakfast'),
      G(3, 'Anil Mehta', '9822334455', 'Ahmedabad'),
      G(4, 'Sneha Iyer', '9840156789', 'Chennai', 'Early check-in if possible'),
      G(5, 'Vikram Singh', '9829098765', 'Jaipur', 'Travelling with 2 children'),
      G(6, 'Kavya Reddy', '9949123456', 'Hyderabad'),
      G(7, 'Mohammed Irfan', '9847011223', 'Kochi', 'Quiet room away from road'),
      G(8, 'Ananya Das', '9830045678', 'Kolkata'),
      G(9, 'Suresh Patil', '9823456701', 'Pune', 'Needs parking for car'),
      G(10, 'Deepa Nair', '9895067890', 'Thiruvananthapuram'),
      G(11, 'Arjun Malhotra', '9811223344', 'New Delhi'),
      G(12, 'Lakshmi Venkatesh', '9886012345', 'Mysuru', 'Extra pillows')
    ];
    const P = (amount, method, day, note, by) => ({
      id: 'p' + Math.random().toString(36).slice(2, 9), date: d(day), amount, method, note: note || '', by: by || 'Ravi Kumar'
    });
    // roomNos: one room number, or an array for a multi-room booking. rate: one rate, or an array matching roomNos.
    const B = (id, guestN, roomNos, inOff, outOff, status, rate, payments, extra) => {
      const created = stampOn(Math.min(inOff - 3, -1), 10, 15);
      const nos = [].concat(roomNos), rates = [].concat(rate);
      const b = Object.assign({
        id: 'BK-' + id, guestId: 'g' + guestN,
        rooms: nos.map((n, i) => ({ roomId: 'r' + n, rate: rates[i] != null ? rates[i] : rates[0] })),
        checkIn: d(inOff), checkOut: d(outOff), adults: 2, kids: 0,
        status, source: 'advance', notes: '', createdAt: created,
        payments: payments || [], log: [{ at: created, text: 'Booking created', by: 'Ravi Kumar' }]
      }, extra || {});
      if (status === 'checked_in' || status === 'checked_out') b.log.push({ at: stampOn(inOff, 12, 40), text: 'Guest checked in', by: 'Ravi Kumar' });
      if (status === 'checked_out') b.log.push({ at: stampOn(outOff, 10, 30), text: 'Guest checked out', by: 'Ravi Kumar' });
      return b;
    };
    const bookings = [
      B(1001, 1, 101, -2, 1, 'checked_in', 1800, [P(2000, 'Cash', -2, 'Paid at check-in')], { adults: 1 }),
      B(1002, 2, 103, -1, 0, 'checked_in', 2500, [P(2500, 'UPI', -1, 'GPay ref 4471')]),
      B(1003, 3, 201, -3, 0, 'checked_in', 2500, [P(5000, 'Card', -3, 'HDFC card')], { adults: 3 }),
      B(1004, 4, 102, 0, 2, 'confirmed', 1800, [P(1000, 'UPI', -5, 'Advance')], { notes: 'Early check-in requested' }),
      B(1005, 5, 203, 0, 3, 'confirmed', 3800, [P(3000, 'Card', -7, 'Advance')], { adults: 2, kids: 2, notes: 'Extra mattress for children' }),
      B(1006, 6, [202, 205], 1, 3, 'confirmed', [2500, 3800], [], { adults: 4, kids: 2, notes: 'Family of six · two rooms side by side if possible' }),
      B(1007, 7, 104, 2, 5, 'pending', 2500, [], { notes: 'Will confirm after train ticket' }),
      B(1008, 8, 101, 3, 5, 'confirmed', 1800, [P(1800, 'Bank Transfer', -4, 'NEFT')]),
      B(1009, 9, 105, -5, -2, 'checked_out', 1800, [P(4000, 'Cash', -5, 'Paid at check-in')]),
      B(1010, 10, 205, -4, -1, 'checked_out', 3800, [P(5000, 'UPI', -4), P(6400, 'Card', -1, 'Final settlement')], { adults: 2, kids: 2 }),
      B(1011, 11, 202, -6, -4, 'cancelled', 2500, [P(2500, 'UPI', -12, 'Advance'), P(-1875, 'UPI', -8, 'Refund after cancellation')], {
        cancel: { on: d(-8), charge: 625, percent: 25, label: '24 to 72 hours before check-in', basis: 'first_night', reason: 'Change of travel plans', waived: false }
      }),
      B(1012, 12, 103, 4, 6, 'confirmed', 2500, [P(2500, 'Bank Transfer', -2, 'IMPS')], { notes: 'Extra pillows' }),
      B(1013, 2, 104, -20, -18, 'checked_out', 2500, [P(5000, 'UPI', -18)])
    ];
    bookings.find((b) => b.id === 'BK-1003').source = 'walkin';
    // Sample bill adjustments: an extra charge on a current stay, and a discount for a regular guest
    const bx = bookings.find((b) => b.id === 'BK-1001');
    bx.extras = [{ id: 'x1', label: 'Extra breakfast (2 days)', amount: 300, date: d(-1), by: 'Ravi Kumar' }];
    bx.log.push({ at: stampOn(-1, 9, 20), text: 'Extra charge added: Extra breakfast (2 days) ₹300', by: 'Ravi Kumar' });
    const bd = bookings.find((b) => b.id === 'BK-1012');
    bd.discount = { type: 'percent', value: 10, reason: 'Regular guest' };
    bd.log.push({ at: stampOn(-2, 11, 0), text: 'Discount 10% (Regular guest)', by: 'Meera Joshi' });
    bookings.find((b) => b.id === 'BK-1011').log.push({ at: stampOn(-8, 16, 5), text: 'Booking cancelled · charge ₹625', by: 'Meera Joshi' });
    bookings.forEach((b) => b.payments.forEach((p) => {
      if (p.amount > 0) b.log.push({ at: stampOn(nightsBetween(T, p.date), 13, 0), text: 'Payment received ' + inr(p.amount) + ' (' + p.method + ')', by: p.by });
      else b.log.push({ at: stampOn(nightsBetween(T, p.date), 13, 0), text: 'Refund paid ' + inr(-p.amount) + ' (' + p.method + ')', by: p.by });
    }));
    bookings.forEach((b) => b.log.sort((a, c) => a.at.localeCompare(c.at)));

    return {
      version: DATA_VERSION,
      seededOn: T,
      counters: { booking: 1013, guest: 12, user: 3 },
      currentUserId: 'u1',
      settings: {
        property: {
          name: 'Green Valley Residency',
          address: '12, Coffee Estate Road, Madikeri, Coorg, Karnataka 571201',
          phone: '08272 228456',
          checkInTime: '12:00',
          checkOutTime: '11:00'
        },
        roomTypes,
        cancellation: {
          basis: 'first_night',
          rules: [{ hours: 72, percent: 0 }, { hours: 24, percent: 25 }, { hours: 0, percent: 50 }],
          noShowPercent: 100
        },
        permissions: { manageRooms: false, editRates: true, cancelBookings: true, waiveCharges: false }
      },
      users: [
        { id: 'u1', name: 'Meera Joshi', role: 'owner', phone: '9880012345' },
        { id: 'u2', name: 'Ravi Kumar', role: 'receptionist', phone: '9741023456' },
        { id: 'u3', name: 'Fatima Shaikh', role: 'receptionist', phone: '9632045678' }
      ],
      rooms, guests, bookings
    };
  }

  function load() {
    try { db = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { db = null; }
    if (!db || db.version !== DATA_VERSION || !Array.isArray(db.rooms)) { db = seed(); save(); return; }
    let migrated = false;
    db.bookings.forEach((b) => {
      if (b.adults == null) { b.adults = Math.max(1, b.guests || 1); b.kids = 0; delete b.guests; migrated = true; }
      if (b.kids == null) { b.kids = 0; migrated = true; }
      // Older saved data had one room per booking (roomId + rate). Convert to the rooms list.
      if (!Array.isArray(b.rooms)) { b.rooms = [{ roomId: b.roomId, rate: b.rate }]; delete b.roomId; delete b.rate; migrated = true; }
    });
    if (migrated) save();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch (e) { /* storage full or blocked: prototype keeps working in memory */ }
  }

  /* =====================================================================
     Domain logic
     ===================================================================== */
  const ACTIVE = ['pending', 'confirmed', 'checked_in'];
  const roomById = (id) => db.rooms.find((r) => r.id === id);
  const guestById = (id) => db.guests.find((g) => g.id === id) || { id, name: 'Unknown guest', phone: '', city: '' };
  const bookingById = (id) => db.bookings.find((b) => b.id === id);
  const typeById = (id) => db.settings.roomTypes.find((t) => t.id === id);
  const typeName = (r) => (typeById(r.typeId) || {}).name || 'Room';
  const capacityOf = (r) => (typeById(r.typeId) || {}).capacity || 2;
  const roomNo = (id) => { const r = roomById(id); return r ? r.number : '—'; };
  const currentUser = () => db.users.find((u) => u.id === db.currentUserId) || db.users[0];
  const isOwner = () => currentUser().role === 'owner';
  const can = (key) => isOwner() || !!db.settings.permissions[key];
  const roleLabel = (role) => (role === 'owner' ? 'Owner / Manager' : 'Receptionist');
  const byCheckIn = (a, b) => a.checkIn.localeCompare(b.checkIn);
  const sortedRooms = () => db.rooms.slice().sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));

  /* A booking holds one or more rooms (same guest, same dates). Each room line has its own nightly rate. */
  function lines(b) { return b.rooms || []; }
  function roomIds(b) { return lines(b).map((l) => l.roomId); }
  function hasRoom(b, id) { return lines(b).some((l) => l.roomId === id); }
  function nightly(b) { return lines(b).reduce((s, l) => s + l.rate, 0); }
  const byRoomNo = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
  function roomsLabel(b) { return roomIds(b).map(roomNo).sort(byRoomNo).join(', '); }
  function roomsText(b) { return (lines(b).length > 1 ? 'Rooms ' : 'Room ') + roomsLabel(b); }
  function capacityOfIds(ids) { return ids.reduce((s, id) => { const r = roomById(id); return s + (r ? capacityOf(r) : 0); }, 0); }
  function partySize(b) { return (b.adults || 0) + (b.kids || 0); }
  function partyText(b) { return plural(b.adults || 0, 'adult') + ((b.kids || 0) > 0 ? ' · ' + plural(b.kids, 'kid') : ''); }
  function nights(b) { return Math.max(1, nightsBetween(b.checkIn, b.checkOut)); }
  function stayCharges(b) { return nights(b) * nightly(b); }
  /* Bill = room charges + extra charges − discount. A discount can be a fixed ₹ amount or a % of the bill. */
  function extrasTotal(b) { return (b.extras || []).reduce((s, x) => s + x.amount, 0); }
  function discountFor(b, subtotal) {
    const d = b.discount;
    if (!d || !(d.value > 0)) return 0;
    const v = d.type === 'percent' ? Math.round(subtotal * d.value / 100) : d.value;
    return Math.min(v, subtotal);
  }
  function billTotal(b, nightsOverride) {
    const sub = (nightsOverride != null ? nightsOverride : nights(b)) * nightly(b) + extrasTotal(b);
    return sub - discountFor(b, sub);
  }
  function discountLabel(d) { return d.type === 'percent' ? d.value + '%' : inr(d.value); }
  function total(b) { return b.status === 'cancelled' ? ((b.cancel && b.cancel.charge) || 0) : billTotal(b); }
  function paid(b) { return b.payments.reduce((s, p) => s + p.amount, 0); }
  function balance(b) { return total(b) - paid(b); }
  function payStatus(b) {
    const t = total(b), p = paid(b), bal = t - p;
    if (bal < 0) return { key: 'refund', label: 'Refund Due', cls: 'amber' };
    if (t === 0 && p === 0) return { key: 'none', label: 'No Charge', cls: 'gray' };
    if (bal === 0) return { key: 'paid', label: 'Paid', cls: 'green' };
    if (p <= 0) return { key: 'unpaid', label: 'Not Paid', cls: 'red' };
    return { key: 'partial', label: 'Partly Paid', cls: 'amber' };
  }

  /* A checked-in guest keeps the room until they actually check out, even if the planned date has passed. */
  function effectiveEnd(b) {
    if (b.status === 'checked_in') { const t1 = addDays(today(), 1); return b.checkOut > t1 ? b.checkOut : t1; }
    return b.checkOut;
  }
  function conflicts(roomId, start, end, excludeId) {
    return db.bookings.filter((b) => hasRoom(b, roomId) && b.id !== excludeId && ACTIVE.includes(b.status) && b.checkIn < end && start < effectiveEnd(b));
  }
  function unavailableReason(r, start, end, guestCount, excludeId) {
    if (r.maintenance) return 'Under maintenance';
    if (guestCount && capacityOf(r) < guestCount) return 'Fits up to ' + plural(capacityOf(r), 'guest');
    const c = conflicts(r.id, start, end, excludeId)[0];
    if (c) {
      const g = guestById(c.guestId);
      if (c.status === 'checked_in') return 'Occupied by ' + esc(g.name) + ' (check-out ' + fmtD(c.checkOut) + ')';
      return 'Booked by ' + esc(g.name) + ' (' + fmtD(c.checkIn) + ' – ' + fmtD(c.checkOut) + ')';
    }
    return '';
  }
  function roomState(r) {
    const t = today();
    const mine = db.bookings.filter((b) => hasRoom(b, r.id));
    const occ = mine.find((b) => b.status === 'checked_in');
    const res = mine.filter((b) => (b.status === 'pending' || b.status === 'confirmed') && b.checkIn <= t && b.checkOut > t).sort(byCheckIn)[0];
    const next = mine.filter((b) => (b.status === 'pending' || b.status === 'confirmed') && b.checkIn > t).sort(byCheckIn)[0];
    if (r.maintenance) return { key: 'maintenance', booking: null, next };
    if (occ) return { key: 'occupied', booking: occ, next };
    if (res) return { key: 'reserved', booking: res, next };
    return { key: 'available', booking: null, next };
  }
  function roomCounts() {
    const c = { total: db.rooms.length, available: 0, occupied: 0, reserved: 0, maintenance: 0 };
    db.rooms.forEach((r) => { c[roomState(r).key]++; });
    return c;
  }
  function addLog(b, text) { b.log = b.log || []; b.log.push({ at: nowStamp(), text, by: currentUser().name }); }
  function nextBookingId() { db.counters.booking += 1; return 'BK-' + db.counters.booking; }

  /* Cancellation policy (fully driven by settings) */
  function policyRules() {
    return db.settings.cancellation.rules.slice().sort((a, b) => b.hours - a.hours);
  }
  function ruleLabel(rules, i) {
    const r = rules[i];
    if (i === 0) return r.hours === 0 ? 'Any time before check-in' : r.hours + ' hours or more before check-in';
    const upper = rules[i - 1].hours;
    if (r.hours === 0) return 'Less than ' + upper + ' hours before check-in';
    return r.hours + ' to ' + upper + ' hours before check-in';
  }
  function basisLabel(basis) { return basis === 'total' ? 'of the total booking amount' : "of the first night's rate"; }
  function computeCancellation(b) {
    const cp = db.settings.cancellation;
    const rules = policyRules();
    const start = new Date(b.checkIn + 'T' + (db.settings.property.checkInTime || '12:00') + ':00');
    const hoursLeft = (start - new Date()) / 3600000;
    let idx = -1, percent, label;
    if (hoursLeft < 0) { percent = cp.noShowPercent; label = 'After check-in time (no-show)'; }
    else {
      idx = rules.findIndex((r) => hoursLeft >= r.hours);
      if (idx === -1) idx = rules.length - 1;
      if (idx === -1) { percent = 0; label = 'No policy rule'; }
      else { percent = rules[idx].percent; label = ruleLabel(rules, idx); }
    }
    const base = cp.basis === 'total' ? stayCharges(b) : nightly(b);
    const charge = Math.round(base * percent / 100);
    return { hoursLeft, percent, label, charge, base, basis: cp.basis, ruleIndex: idx, noShow: hoursLeft < 0 };
  }
  function policyListHtml(match) {
    const rules = policyRules();
    const cp = db.settings.cancellation;
    const items = rules.map((r, i) => '<li class="' + (match && match.ruleIndex === i && !match.noShow ? 'match' : '') + '"><span>' + esc(ruleLabel(rules, i)) + '</span><b>' + (r.percent === 0 ? 'Free' : r.percent + '% charge') + '</b></li>');
    items.push('<li class="' + (match && match.noShow ? 'match' : '') + '"><span>After check-in time (no-show)</span><b>' + (cp.noShowPercent === 0 ? 'Free' : cp.noShowPercent + '% charge') + '</b></li>');
    return '<ul class="policy-list">' + items.join('') + '</ul><p class="small muted mt-1">Charges are calculated ' + basisLabel(cp.basis) + '.</p>';
  }

  /* =====================================================================
     UI state (filters etc. – not persisted)
     ===================================================================== */
  const ui = {
    rooms: { status: 'all' },
    bookings: { status: 'all', search: '', from: '', to: '' },
    guests: { search: '' },
    payments: { filter: 'due', search: '', date: today() },
    dash: { date: today() },
    settingsTab: 'property'
  };

  /* =====================================================================
     Shared view helpers
     ===================================================================== */
  const ROOM_STATUS = {
    available: { label: 'Available', icon: 'check' },
    reserved: { label: 'Reserved', icon: 'calendar' },
    occupied: { label: 'Occupied', icon: 'user' },
    maintenance: { label: 'Maintenance', icon: 'wrench' }
  };
  const BOOKING_STATUS = {
    pending: { label: 'Pending', cls: 'amber' },
    confirmed: { label: 'Confirmed', cls: 'blue' },
    checked_in: { label: 'Checked In', cls: 'teal' },
    checked_out: { label: 'Checked Out', cls: 'gray' },
    cancelled: { label: 'Cancelled', cls: 'red' }
  };
  const METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

  function statusPill(key) { const s = ROOM_STATUS[key]; return '<span class="status status-' + key + '">' + icon(s.icon) + s.label + '</span>'; }
  function bookingBadge(b) { const s = BOOKING_STATUS[b.status]; return '<span class="badge badge-' + s.cls + '">' + s.label + '</span>'; }
  function payBadge(b) { const s = payStatus(b); return '<span class="badge badge-' + s.cls + '">' + s.label + '</span>'; }
  function balanceText(b) {
    const bal = balance(b);
    if (bal < 0) return '<span class="t-amber">Refund ' + inr(-bal) + '</span>';
    if (bal > 0) return '<span class="t-red">' + inr(bal) + '</span>';
    return '<span class="t-green">' + inr(0) + '</span>';
  }
  /* Itemised bill rows (room, extra charges, discount, total) */
  function billRowsHtml(b) {
    const sub = stayCharges(b) + extrasTotal(b);
    const disc = discountFor(b, sub);
    let h = '';
    lines(b).forEach((l) => {
      const std = roomById(l.roomId);
      h += '<div class="summary-row"><span>Room ' + esc(roomNo(l.roomId)) + (std ? ' · ' + esc(typeName(std)) : '') + '<br><small class="muted">' + plural(nights(b), 'night') + ' × ' + inr(l.rate) +
        (std && std.rate !== l.rate ? ' (standard ' + inr(std.rate) + ')' : '') + '</small></span><strong>' + inr(nights(b) * l.rate) + '</strong></div>';
    });
    (b.extras || []).forEach((x) => { h += '<div class="summary-row"><span>' + esc(x.label) + '</span><strong>' + inr(x.amount) + '</strong></div>'; });
    if (disc > 0) h += '<div class="summary-row"><span>Discount ' + discountLabel(b.discount) + (b.discount.reason ? '<br><small class="muted">' + esc(b.discount.reason) + '</small>' : '') + '</span><strong class="t-green">−' + inr(disc) + '</strong></div>';
    h += '<div class="summary-row total"><span>Bill total</span><strong>' + inr(sub - disc) + '</strong></div>';
    return h;
  }
  function moneyBox(b) {
    const t = total(b), p = paid(b), bal = t - p;
    const cls = bal > 0 ? 'is-due' : bal < 0 ? 'is-refund' : 'is-clear';
    return '<div class="money"><div><span>Total</span><strong>' + inr(t) + '</strong></div><div><span>Paid</span><strong>' + inr(p) + '</strong></div><div class="' + cls + '"><span>' + (bal < 0 ? 'Refund Due' : 'Balance') + '</span><strong>' + inr(Math.abs(bal)) + '</strong></div></div>';
  }
  function emptyState(ic, title, text, btnHtml) {
    return '<div class="empty"><div class="empty-ic">' + icon(ic) + '</div><h4>' + title + '</h4><p>' + (text || '') + '</p>' + (btnHtml || '') + '</div>';
  }
  function fieldError(msg) { return msg ? '<div class="field-error">' + icon('alert') + '<span>' + msg + '</span></div>' : ''; }
  function chip(action, val, label, active, count) {
    return '<button type="button" class="chip' + (active ? ' active' : '') + '" data-action="' + action + '" data-val="' + val + '" aria-pressed="' + active + '">' + label + (count != null ? ' <span class="chip-n">' + count + '</span>' : '') + '</button>';
  }
  function methodChoices(name, selected) {
    return '<div class="choice-grid">' + METHODS.map((m) => '<label class="choice"><input type="radio" name="' + name + '" value="' + m + '"' + (m === selected ? ' checked' : '') + '><span>' + m + '</span></label>').join('') + '</div>';
  }
  /* The single most useful next step for a booking, used in lists. */
  function primaryActionBtn(b, size) {
    const t = today(), sz = size || 'btn-sm';
    if ((b.status === 'pending' || b.status === 'confirmed') && b.checkIn <= t && b.checkOut > t)
      return '<button class="btn ' + sz + ' btn-primary" data-action="check-in" data-id="' + b.id + '">' + icon('login') + 'Check In</button>';
    if (b.status === 'checked_in' && b.checkOut <= t)
      return '<button class="btn ' + sz + ' btn-blue" data-action="check-out" data-id="' + b.id + '">' + icon('logout') + 'Check Out</button>';
    if (b.status !== 'cancelled' && balance(b) > 0)
      return '<button class="btn ' + sz + ' btn-secondary" data-action="receive-payment" data-id="' + b.id + '">' + icon('rupee') + 'Receive Payment</button>';
    if (balance(b) < 0)
      return '<button class="btn ' + sz + ' btn-secondary" data-action="receive-payment" data-id="' + b.id + '">' + icon('rupee') + 'Record Refund</button>';
    return '<button class="btn ' + sz + ' btn-ghost" data-action="open-booking" data-id="' + b.id + '">View Booking</button>';
  }

  /* =====================================================================
     Toasts, modals, drawers, confirmations
     ===================================================================== */
  function toast(msg, type) {
    const root = $('#toast-root');
    const el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'success');
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = icon(type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check') + '<span>' + msg + '</span>';
    root.appendChild(el);
    while (root.children.length > 3) root.firstChild.remove();
    setTimeout(() => { el.classList.add('hide'); setTimeout(() => el.remove(), 300); }, type === 'error' ? 6000 : 4000);
  }

  const modalStack = [];
  function openModal(opts) {
    const kind = opts.kind === 'drawer' ? 'drawer' : 'modal';
    const wrap = document.createElement('div');
    wrap.className = 'overlay' + (kind === 'drawer' ? ' is-drawer' : '');
    const titleId = 'dlg-' + Math.random().toString(36).slice(2, 8);
    wrap.innerHTML =
      '<div class="dialog ' + (kind === 'drawer' ? 'drawer' : 'dialog-' + (opts.size || 'md')) + '" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '" tabindex="-1">' +
      '<div class="dialog-head"><h2 class="dialog-title" id="' + titleId + '">' + (opts.title || '') + '</h2>' +
      '<button type="button" class="icon-btn" data-close aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="dialog-body">' + (opts.body || '') + '</div>' +
      '<div class="dialog-foot">' + (opts.footer || '') + '</div></div>';
    const m = {
      el: wrap, body: $('.dialog-body', wrap), foot: $('.dialog-foot', wrap), titleEl: $('.dialog-title', wrap),
      beforeClose: opts.beforeClose, onClose: opts.onClose, render: null, returnFocus: document.activeElement
    };
    wrap.addEventListener('click', (e) => {
      const c = e.target.closest('[data-close]');
      if (c && wrap.contains(c)) { e.preventDefault(); closeModal(m); }
    });
    $('#modal-root').appendChild(wrap);
    modalStack.push(m);
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => wrap.classList.add('open'));
    setTimeout(() => {
      const f = $('[autofocus]', wrap);
      (f || $('.dialog', wrap)).focus({ preventScroll: true });
    }, 30);
    return m;
  }
  async function closeModal(m, force) {
    m = m || modalStack[modalStack.length - 1];
    if (!m || !modalStack.includes(m)) return;
    if (!force && m.beforeClose) { const ok = await m.beforeClose(); if (!ok) return; }
    const i = modalStack.indexOf(m);
    if (i >= 0) modalStack.splice(i, 1);
    m.el.remove();
    if (!modalStack.length) document.body.classList.remove('no-scroll');
    if (m.returnFocus && document.contains(m.returnFocus)) m.returnFocus.focus({ preventScroll: true });
    if (m.onClose) m.onClose();
  }
  function closeAll() { modalStack.slice().reverse().forEach((m) => closeModal(m, true)); }
  function topModal() { return modalStack[modalStack.length - 1]; }

  /* A drawer/modal whose content is rebuilt whenever data changes. */
  function openLive(opts, build) {
    const m = openModal(opts);
    m.render = () => {
      const r = build();
      if (!r) { closeModal(m, true); return; }
      m.titleEl.innerHTML = r.title;
      const scroll = m.body.scrollTop;
      m.body.innerHTML = r.body;
      m.body.scrollTop = scroll;
      m.foot.innerHTML = r.footer || '';
    };
    m.render();
    return m;
  }

  function collect(root) {
    const data = {};
    $$('input[name], select[name], textarea[name]', root).forEach((el) => {
      if (el.type === 'checkbox') data[el.name] = el.checked;
      else if (el.type === 'radio') { if (el.checked) data[el.name] = el.value; }
      else data[el.name] = el.value;
    });
    return data;
  }
  function choiceDialog(o) {
    return new Promise((resolve) => {
      let result = { value: null, data: {} };
      const footer = o.buttons.map((b, i) => '<button type="button" class="btn ' + (b.cls || 'btn-secondary') + '" data-choice="' + i + '">' + b.text + '</button>').join('');
      const m = openModal({
        title: o.title, size: o.size || 'sm',
        body: '<div class="confirm-msg">' + o.message + '</div>' + (o.extra || ''),
        footer, onClose: () => resolve(result)
      });
      m.foot.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-choice]');
        if (!btn) return;
        const b = o.buttons[+btn.dataset.choice];
        if (b.validate) { const err = b.validate(collect(m.el), m.el); if (err) return; }
        result = { value: b.value, data: collect(m.el) };
        closeModal(m, true);
      });
      if (o.onMount) o.onMount(m.el);
    });
  }
  function confirmDialog(o) {
    return choiceDialog({
      title: o.title, message: o.message, extra: o.extra, onMount: o.onMount, size: o.size,
      buttons: [{ text: o.cancelText || 'Go Back', value: null, cls: 'btn-ghost' }, { text: o.confirmText || 'Yes, Continue', value: true, cls: o.danger ? 'btn-danger' : 'btn-primary', validate: o.validate }]
    }).then((r) => (r.value ? r.data : null));
  }

  /* Field error helpers for normal forms (values stay as typed) */
  function clearErrors(form) {
    $$('.is-invalid', form).forEach((el) => el.classList.remove('is-invalid'));
    $$('.field-error', form).forEach((el) => el.remove());
  }
  function setError(form, name, msg) {
    const el = form.querySelector('[name="' + name + '"]');
    if (!el) { toast(msg, 'error'); return; }
    el.classList.add('is-invalid');
    el.setAttribute('aria-invalid', 'true');
    const holder = el.closest('.field') || el.parentElement;
    holder.insertAdjacentHTML('beforeend', fieldError(msg));
  }
  function focusFirstError(form) { const el = $('.is-invalid', form); if (el) el.focus(); }

  /* =====================================================================
     App chrome & router
     ===================================================================== */
  const NAV = [
    { id: 'dashboard', label: 'Dashboard', short: 'Home', icon: 'home' },
    { id: 'rooms', label: 'Rooms', icon: 'bed' },
    { id: 'bookings', label: 'Bookings', icon: 'calendar' },
    { id: 'guests', label: 'Guests', icon: 'users' },
    { id: 'payments', label: 'Payments', icon: 'rupee' },
    { id: 'settings', label: 'Settings', icon: 'settings', ownerOnly: true }
  ];

  function renderChrome() {
    const items = NAV.filter((n) => !n.ownerOnly || isOwner());
    const p = db.settings.property;
    const u = currentUser();
    $('#sidebar').innerHTML =
      '<div class="brand"><div class="brand-mark">SD</div><div><div class="brand-name">StayDesk</div><div class="brand-prop" title="' + esc(p.name) + '">' + esc(p.name) + '</div></div></div>' +
      '<nav class="side-nav">' + items.map((n) => '<button type="button" class="side-link" data-action="nav" data-href="' + n.id + '" data-nav="' + n.id + '">' + icon(n.icon) + n.label + '</button>').join('') + '</nav>' +
      '<div class="side-foot"><button type="button" class="btn btn-sm" data-action="reset-demo">' + icon('refresh') + 'Reset Demo Data</button><p class="side-note">Prototype only. Data is saved in this browser.</p></div>';
    $('#bottom-nav').innerHTML = items.map((n) => '<button type="button" class="bn-link" data-action="nav" data-href="' + n.id + '" data-nav="' + n.id + '">' + icon(n.icon) + '<span>' + (n.short || n.label) + '</span></button>').join('');
    $('#topbar-actions').innerHTML =
      '<button type="button" class="btn btn-primary btn-book" data-action="new-booking">' + icon('plus') + '<span class="bb-long">Book Room</span><span class="bb-short">Book</span></button>' +
      '<button type="button" class="user-btn" data-action="switch-user" aria-label="Signed in as ' + esc(u.name) + ', ' + roleLabel(u.role) + '. Switch user"><span class="avatar">' + initials(u.name) + '</span><span class="u-text"><span class="u-name">' + esc(u.name) + '</span><span class="u-role">' + roleLabel(u.role) + '</span></span></button>';
    $('#topbar-date').textContent = fmtLong(today());
  }

  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '') || 'dashboard';
    const parts = raw.split('?');
    const segs = parts[0].split('/');
    const q = {};
    new URLSearchParams(parts[1] || '').forEach((v, k) => { q[k] = v; });
    return { page: segs[0] || 'dashboard', id: segs[1] ? decodeURIComponent(segs[1]) : null, q };
  }
  function go(h) { if (location.hash === '#' + h) { render(); window.scrollTo(0, 0); } else location.hash = h; }
  function setHashQuiet(h) { history.replaceState(null, '', '#' + h); }

  const PAGES = {};
  function render() {
    const r = parseHash();
    const fn = PAGES[r.page] || PAGES.dashboard;
    const out = fn(r);
    $('#page-title').textContent = out.title;
    $('#view').innerHTML = out.html;
    document.title = out.title + ' · StayDesk';
    const navId = r.page === 'booking' ? 'bookings' : (PAGES[r.page] ? r.page : 'dashboard');
    $$('[data-nav]').forEach((el) => {
      const on = el.dataset.nav === navId;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    if (out.after) out.after();
  }
  function refresh() {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    modalStack.forEach((m) => { if (m.render) m.render(); });
  }

  /* =====================================================================
     Page: Dashboard
     ===================================================================== */
  PAGES.dashboard = function () {
    const t = today();
    const day = validDate(ui.dash.date) ? ui.dash.date : t;
    const c = roomCounts();
    const u = currentUser();
    const insToday = db.bookings.filter((b) => b.checkIn === t && b.status !== 'cancelled');
    const arrived = insToday.filter((b) => b.status === 'checked_in' || b.status === 'checked_out').length;
    const outsToday = db.bookings.filter((b) => (b.checkOut === t && (b.status === 'checked_in' || b.status === 'checked_out')) || (b.status === 'checked_in' && b.checkOut < t));
    const left = outsToday.filter((b) => b.status === 'checked_out').length;
    const due = db.bookings.filter((b) => balance(b) > 0);
    const dueAmt = due.reduce((s, b) => s + balance(b), 0);
    const h = new Date().getHours();
    const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';

    const stat = (cls, label, value, sub, href, money) =>
      '<button type="button" class="stat ' + cls + '" data-action="nav" data-href="' + href + '"><span class="stat-label">' + label + '</span><span class="stat-value' + (money ? ' stat-money' : '') + '">' + value + '</span><span class="stat-sub">' + sub + '</span></button>';

    const arrivals = db.bookings.filter((b) => b.checkIn === day && b.status !== 'cancelled').sort((a, b) => roomsLabel(a).localeCompare(roomsLabel(b), undefined, { numeric: true }));
    const departures = db.bookings.filter((b) =>
      (b.checkOut === day && (b.status === 'checked_in' || b.status === 'checked_out' || (day > t && (b.status === 'pending' || b.status === 'confirmed')))) ||
      (day === t && b.status === 'checked_in' && b.checkOut < t)
    ).sort((a, b) => roomsLabel(a).localeCompare(roomsLabel(b), undefined, { numeric: true }));

    const arrRow = (b) => {
      const g = guestById(b.guestId), bal = balance(b);
      let side = bookingBadge(b);
      if ((b.status === 'pending' || b.status === 'confirmed') && day === t) side = '<button type="button" class="btn btn-sm btn-primary" data-action="check-in" data-id="' + b.id + '">' + icon('login') + 'Check In</button>';
      return '<div class="list-row" data-action="open-booking" data-id="' + b.id + '" role="button" tabindex="0"><span class="room-chip">' + esc(roomsLabel(b)) + '</span>' +
        '<div class="list-main"><div class="list-title">' + esc(g.name) + (b.status === 'pending' ? ' <span class="badge badge-amber">Pending</span>' : '') + '</div>' +
        '<div class="list-sub">' + plural(nights(b), 'night') + ' · ' + partyText(b) + ' · ' + (bal > 0 ? '<span class="t-red">Balance ' + inr(bal) + '</span>' : 'Fully paid') + '</div></div>' +
        '<div class="list-side">' + side + '</div></div>';
    };
    const depRow = (b) => {
      const g = guestById(b.guestId), bal = balance(b);
      let side = bookingBadge(b);
      if (b.status === 'checked_in' && day === t) side = '<button type="button" class="btn btn-sm btn-blue" data-action="check-out" data-id="' + b.id + '">' + icon('logout') + 'Check Out</button>';
      const overdue = b.status === 'checked_in' && b.checkOut < t;
      return '<div class="list-row" data-action="open-booking" data-id="' + b.id + '" role="button" tabindex="0"><span class="room-chip">' + esc(roomsLabel(b)) + '</span>' +
        '<div class="list-main"><div class="list-title">' + esc(g.name) + (overdue ? ' <span class="badge badge-red">Overdue since ' + fmtD(b.checkOut) + '</span>' : '') + '</div>' +
        '<div class="list-sub">' + (bal > 0 ? '<span class="t-red">Balance due ' + inr(bal) + '</span>' : bal < 0 ? 'Refund due ' + inr(-bal) : 'Fully paid') + '</div></div>' +
        '<div class="list-side">' + side + '</div></div>';
    };
    const dayLabel = day === t ? "Today's" : fmtDW(day);

    const upcoming = db.bookings.filter((b) => (b.status === 'pending' || b.status === 'confirmed') && b.checkIn > t && b.checkIn <= addDays(t, 7)).sort(byCheckIn);
    const recentPays = [];
    db.bookings.forEach((b) => b.payments.forEach((p, i) => recentPays.push({ p, b, i })));
    recentPays.sort((a, b) => b.p.date.localeCompare(a.p.date) || b.i - a.i);

    const tiles = sortedRooms().map((r) => {
      const s = roomState(r);
      const g = s.booking ? guestById(s.booking.guestId) : null;
      const line = s.key === 'occupied' ? esc(g.name) + ' · out ' + fmtD(s.booking.checkOut)
        : s.key === 'reserved' ? esc(g.name) + ' · arriving'
        : s.key === 'maintenance' ? esc(r.maintenanceNote || 'Not in use')
        : (s.next ? 'Next: ' + fmtD(s.next.checkIn) : 'Free');
      return '<button type="button" class="room-tile rc-' + s.key + '" data-action="open-room" data-id="' + r.id + '"><span class="rt-no">' + esc(r.number) + '</span>' + statusPill(s.key) + '<span class="rt-line">' + line + '</span></button>';
    }).join('');

    const html =
      '<div class="welcome"><div><h2>' + greet + ', ' + esc(u.name.split(' ')[0]) + '</h2><p>Here is what needs your attention today.</p></div></div>' +
      '<div class="quick-actions">' +
        '<button type="button" class="qa qa-primary" data-action="new-booking"><span class="qa-ic">' + icon('plus') + '</span><span><strong>Book Room</strong><small>Advance booking</small></span></button>' +
        '<button type="button" class="qa qa-teal" data-action="new-booking" data-type="walkin"><span class="qa-ic">' + icon('walk') + '</span><span><strong>Walk-in Guest</strong><small>Book &amp; check in now</small></span></button>' +
        '<button type="button" class="qa qa-blue" data-action="nav" data-href="bookings?filter=arriving_today"><span class="qa-ic">' + icon('login') + '</span><span><strong>Check In</strong><small>' + plural(insToday.length - arrived, 'guest') + ' waiting</small></span></button>' +
        '<button type="button" class="qa qa-red" data-action="nav" data-href="bookings?filter=departing_today"><span class="qa-ic">' + icon('logout') + '</span><span><strong>Check Out</strong><small>' + plural(outsToday.length - left, 'guest') + ' leaving</small></span></button>' +
        '<button type="button" class="qa qa-amber" data-action="nav" data-href="payments?filter=due"><span class="qa-ic">' + icon('rupee') + '</span><span><strong>Receive Payment</strong><small>' + inr(dueAmt) + ' pending</small></span></button>' +
      '</div>' +
      '<div class="stats">' +
        stat('stat-total', 'Total Rooms', c.total, (c.maintenance ? c.maintenance + ' under maintenance' : 'All in service'), 'rooms') +
        stat('stat-available', 'Available Rooms', c.available, 'Ready to book', 'rooms?status=available') +
        stat('stat-occupied', 'Occupied Rooms', c.occupied, 'Guests staying', 'rooms?status=occupied') +
        stat('stat-reserved', 'Reserved Rooms', c.reserved, 'View reservations', 'bookings?filter=upcoming') +
        stat('stat-in', "Today's Check-ins", insToday.length, arrived + ' arrived', 'bookings?filter=arriving_today') +
        stat('stat-out', "Today's Check-outs", outsToday.length, left + ' checked out', 'bookings?filter=departing_today') +
        stat('stat-pay', 'Pending Payments', inr(dueAmt), plural(due.length, 'booking'), 'payments?filter=due', true) +
      '</div>' +
      '<div class="section"><div class="section-title"><span>Arrivals &amp; departures</span>' +
        '<div class="date-filter"><div class="field mt-0" style="margin:0"><label for="dash-date" class="sr-only">Show date</label><input type="date" id="dash-date" value="' + day + '" data-change="dash-date"></div>' +
        (day !== t ? '<button type="button" class="btn btn-ghost btn-sm" data-action="dash-today">Back to today</button>' : '') + '</div></div>' +
        '<div class="grid-2">' +
          '<div class="card"><div class="card-head"><h3>' + icon('login') + dayLabel + ' Arrivals <span class="count">' + arrivals.length + '</span></h3></div><div class="list">' +
            (arrivals.length ? arrivals.map(arrRow).join('') : emptyState('login', 'No arrivals', day === t ? 'No guests are expected today.' : 'No guests are expected on this date.')) + '</div></div>' +
          '<div class="card"><div class="card-head"><h3>' + icon('logout') + dayLabel + ' Departures <span class="count">' + departures.length + '</span></h3></div><div class="list">' +
            (departures.length ? departures.map(depRow).join('') : emptyState('logout', 'No departures', day === t ? 'No guests are leaving today.' : 'No guests are leaving on this date.')) + '</div></div>' +
        '</div></div>' +
      '<div class="section"><div class="card"><div class="card-head"><h3>' + icon('bed') + 'Room Status</h3><div class="legend"><span><i style="background:var(--green-bar)"></i>Available</span><span><i style="background:var(--blue-bar)"></i>Reserved</span><span><i style="background:var(--red-bar)"></i>Occupied</span><span><i style="background:var(--gray-bar)"></i>Maintenance</span></div></div>' +
        '<div class="room-tiles">' + tiles + '</div></div></div>' +
      '<div class="section grid-2">' +
        '<div class="card"><div class="card-head"><h3>' + icon('calendar') + 'Upcoming Bookings <span class="count">' + upcoming.length + '</span></h3><button type="button" class="btn btn-ghost btn-sm" data-action="nav" data-href="bookings?filter=upcoming">View all</button></div><div class="list">' +
          (upcoming.length ? upcoming.slice(0, 6).map((b) => {
            const g = guestById(b.guestId);
            return '<div class="list-row" data-action="open-booking" data-id="' + b.id + '" role="button" tabindex="0"><span class="room-chip">' + esc(roomsLabel(b)) + '</span><div class="list-main"><div class="list-title">' + esc(g.name) + '</div><div class="list-sub">' + relDay(b.checkIn) + ' · ' + plural(nights(b), 'night') + '</div></div><div class="list-side">' + bookingBadge(b) + '</div></div>';
          }).join('') : emptyState('calendar', 'No upcoming bookings', 'Nothing booked for the next 7 days.', '<button type="button" class="btn btn-primary" data-action="new-booking">' + icon('plus') + 'Book Room</button>')) + '</div></div>' +
        '<div class="card"><div class="card-head"><h3>' + icon('rupee') + 'Recent Payments</h3><button type="button" class="btn btn-ghost btn-sm" data-action="nav" data-href="payments?filter=all">View all</button></div><div class="list">' +
          (recentPays.length ? recentPays.slice(0, 6).map((x) => {
            const g = guestById(x.b.guestId);
            return '<div class="list-row" data-action="open-booking" data-id="' + x.b.id + '" role="button" tabindex="0"><div class="list-main"><div class="list-title">' + esc(g.name) + '</div><div class="list-sub">' + relDay(x.p.date) + ' · ' + esc(x.p.method) + ' · ' + x.b.id + '</div></div><div class="list-side"><span class="list-amount ' + (x.p.amount < 0 ? 't-amber' : 't-green') + '">' + (x.p.amount < 0 ? 'Refund ' + inr(-x.p.amount) : '+' + inr(x.p.amount)) + '</span></div></div>';
          }).join('') : emptyState('rupee', 'No payments yet', 'Payments you receive will appear here.')) + '</div></div>' +
      '</div>';
    return { title: 'Dashboard', html };
  };

  /* =====================================================================
     Page: Rooms
     ===================================================================== */
  function roomCard(r) {
    const s = roomState(r), b = s.booking, t = today();
    const g = b ? guestById(b.guestId) : null;
    let mid = '', dates = '', btn = '';
    if (s.key === 'occupied') {
      const overdue = b.checkOut < t;
      mid = '<div class="rc-guest">' + icon('user') + esc(g.name) + '</div>';
      dates = '<div class="rc-dates"><div><span>Checked in</span><strong>' + fmtD(b.checkIn) + '</strong></div><div class="' + (overdue ? 'overdue' : '') + '"><span>Check-out</span><strong>' + (b.checkOut === t ? 'Today' : fmtD(b.checkOut)) + (overdue ? ' (overdue)' : '') + '</strong></div></div>';
      btn = '<button type="button" class="btn btn-sm btn-blue" data-action="check-out" data-id="' + b.id + '">' + icon('logout') + 'Check Out</button>';
    } else if (s.key === 'reserved') {
      mid = '<div class="rc-guest">' + icon('user') + esc(g.name) + '</div>';
      dates = '<div class="rc-dates"><div><span>Arriving</span><strong>' + (b.checkIn === t ? 'Today' : fmtD(b.checkIn) + ' (late)') + '</strong></div><div><span>Check-out</span><strong>' + fmtD(b.checkOut) + '</strong></div></div>';
      btn = '<button type="button" class="btn btn-sm btn-primary" data-action="check-in" data-id="' + b.id + '">' + icon('login') + 'Check In</button>';
    } else if (s.key === 'maintenance') {
      mid = '<div class="rc-guest is-empty">' + icon('wrench') + esc(r.maintenanceNote || 'Not available for booking') + '</div>';
      dates = '<div class="rc-dates"><div><span>Bookings</span><strong>Paused</strong></div></div>';
      btn = can('manageRooms') ? '<button type="button" class="btn btn-sm btn-secondary" data-action="room-available" data-id="' + r.id + '">' + icon('check') + 'Mark Available</button>' : '';
    } else {
      mid = '<div class="rc-guest is-empty">' + icon('check') + 'Ready for guests</div>';
      dates = '<div class="rc-dates"><div><span>Next booking</span><strong>' + (s.next ? fmtD(s.next.checkIn) + ' · ' + esc(guestById(s.next.guestId).name.split(' ')[0]) : 'None') + '</strong></div></div>';
      btn = '<button type="button" class="btn btn-sm btn-primary" data-action="new-booking" data-room="' + r.id + '">' + icon('plus') + 'Book Room</button>';
    }
    return '<article class="room-card rc-' + s.key + '" data-action="open-room" data-id="' + r.id + '" role="button" tabindex="0" aria-label="Room ' + esc(r.number) + ', ' + ROOM_STATUS[s.key].label + '">' +
      '<div class="rc-head"><div><div class="rc-no">' + esc(r.number) + '</div><div class="rc-type">' + esc(typeName(r)) + ' · ' + plural(capacityOf(r), 'guest') + '</div></div>' + statusPill(s.key) + '</div>' +
      '<div class="rc-body">' + mid + dates + '</div>' +
      '<div class="rc-foot"><div class="rc-price">' + inr(r.rate) + '<small> / night</small></div>' + btn + '</div></article>';
  }

  PAGES.rooms = function (r) {
    const st = ['available', 'reserved', 'occupied', 'maintenance'].includes(r.q.status) ? r.q.status : 'all';
    ui.rooms.status = st;
    const c = roomCounts();
    const list = sortedRooms().filter((rm) => st === 'all' || roomState(rm).key === st);
    const emptyMsg = { available: 'No rooms are free right now.', reserved: 'No rooms are waiting for an arrival today.', occupied: 'No guests are staying right now.', maintenance: 'All rooms are in service.' };
    const html =
      '<div class="page-head"><div><h2>Rooms</h2><p>Tap a room to see its details, bookings and actions.</p></div><div class="page-head-actions">' +
      (isOwner() ? '<button type="button" class="btn btn-secondary" data-action="nav" data-href="settings?tab=prices">' + icon('rupee') + 'Room Prices</button>' : '') +
      (can('manageRooms') ? '<button type="button" class="btn btn-secondary" data-action="add-room">' + icon('plus') + 'Add Room</button>' : '') +
      '<button type="button" class="btn btn-primary" data-action="new-booking">' + icon('plus') + 'Book Room</button></div></div>' +
      '<div class="chips" role="group" aria-label="Filter rooms by status">' +
        chip('room-filter', 'all', 'All Rooms', st === 'all', c.total) +
        chip('room-filter', 'available', 'Available', st === 'available', c.available) +
        chip('room-filter', 'reserved', 'Reserved', st === 'reserved', c.reserved) +
        chip('room-filter', 'occupied', 'Occupied', st === 'occupied', c.occupied) +
        chip('room-filter', 'maintenance', 'Maintenance', st === 'maintenance', c.maintenance) +
      '</div>' +
      (list.length ? '<div class="room-grid">' + list.map(roomCard).join('') + '</div>'
        : '<div class="card">' + emptyState('bed', 'No ' + ROOM_STATUS[st].label.toLowerCase() + ' rooms', emptyMsg[st], '<button type="button" class="btn btn-secondary" data-action="room-filter" data-val="all">Show all rooms</button>') + '</div>');
    return { title: 'Rooms', html };
  };

  /* =====================================================================
     Page: Bookings
     ===================================================================== */
  const BOOKING_FILTERS = [
    ['all', 'All'], ['arriving_today', 'Arriving Today'], ['departing_today', 'Leaving Today'], ['staying', 'Staying Now'],
    ['upcoming', 'Upcoming'], ['pending', 'Needs Confirmation'], ['completed', 'Checked Out'], ['cancelled', 'Cancelled']
  ];
  function bookingFilter(key) {
    const t = today();
    const f = {
      all: () => true,
      arriving_today: (b) => b.checkIn === t && b.status !== 'cancelled',
      departing_today: (b) => (b.checkOut === t && (b.status === 'checked_in' || b.status === 'checked_out')) || (b.status === 'checked_in' && b.checkOut < t),
      staying: (b) => b.status === 'checked_in',
      upcoming: (b) => (b.status === 'pending' || b.status === 'confirmed') && b.checkOut > t,
      pending: (b) => b.status === 'pending',
      completed: (b) => b.status === 'checked_out',
      cancelled: (b) => b.status === 'cancelled'
    };
    return f[key] || f.all;
  }
  function matchesSearch(b, q) {
    if (!q) return true;
    const g = guestById(b.guestId);
    const s = q.toLowerCase().trim();
    const digits = s.replace(/\D/g, '');
    return b.id.toLowerCase().includes(s) || g.name.toLowerCase().includes(s) || roomIds(b).some((id) => roomNo(id).toLowerCase() === s) ||
      (digits.length >= 3 && g.phone.includes(digits)) || roomIds(b).some((id) => ('room ' + roomNo(id)).toLowerCase() === s);
  }
  function bookingRank(b) { return { checked_in: 0, pending: 1, confirmed: 1, checked_out: 2, cancelled: 3 }[b.status]; }
  function sortBookings(list) {
    return list.sort((a, b) => {
      const ra = bookingRank(a), rb = bookingRank(b);
      if (ra !== rb) return ra - rb;
      return ra <= 1 ? a.checkIn.localeCompare(b.checkIn) : b.checkIn.localeCompare(a.checkIn);
    });
  }
  function bookingRow(b) {
    const g = guestById(b.guestId);
    return '<tr class="row-link" data-action="open-booking" data-id="' + b.id + '" tabindex="0">' +
      '<td data-label="Booking"><span class="mono">' + b.id + '</span>' + (b.source === 'walkin' ? '<span class="tag">Walk-in</span>' : '') + '</td>' +
      '<td data-label="Guest"><div><strong>' + esc(g.name) + '</strong><div class="sub">' + phoneFmt(g.phone) + '</div></div></td>' +
      '<td data-label="Room"><strong>' + esc(roomsLabel(b)) + '</strong></td>' +
      '<td data-label="Check-in" class="nowrap">' + fmtD(b.checkIn) + '</td>' +
      '<td data-label="Check-out" class="nowrap">' + fmtD(b.checkOut) + '</td>' +
      '<td data-label="Status">' + bookingBadge(b) + '</td>' +
      '<td data-label="Total" class="num hide-md">' + inr(total(b)) + '</td>' +
      '<td data-label="Paid" class="num hide-md">' + inr(paid(b)) + '</td>' +
      '<td data-label="Balance" class="num">' + balanceText(b) + '</td>' +
      '<td class="td-actions">' + primaryActionBtn(b) + '</td></tr>';
  }
  function bookingsListHtml() {
    const f = ui.bookings;
    let list = db.bookings.filter(bookingFilter(f.status)).filter((b) => matchesSearch(b, f.search));
    if (validDate(f.from)) list = list.filter((b) => b.checkOut >= f.from);
    if (validDate(f.to)) list = list.filter((b) => b.checkIn <= f.to);
    sortBookings(list);
    if (!list.length) {
      const filtered = f.search || f.from || f.to || f.status !== 'all';
      return '<div class="card">' + emptyState('calendar', filtered ? 'No bookings match' : 'No bookings yet',
        filtered ? 'Try a different name, date or filter.' : 'Create the first booking to get started.',
        filtered ? '<button type="button" class="btn btn-secondary" data-action="bk-clear-all">Clear search &amp; filters</button>' : '<button type="button" class="btn btn-primary" data-action="new-booking">' + icon('plus') + 'New Booking</button>') + '</div>';
    }
    return '<p class="small muted" style="margin-bottom:8px">Showing ' + plural(list.length, 'booking') + '</p><div class="table-wrap"><table class="rtable"><thead><tr>' +
      '<th>Booking</th><th>Guest</th><th>Room</th><th>Check-in</th><th>Check-out</th><th>Status</th><th class="num hide-md">Total</th><th class="num hide-md">Paid</th><th class="num">Balance</th><th><span class="sr-only">Action</span></th>' +
      '</tr></thead><tbody>' + list.map(bookingRow).join('') + '</tbody></table></div>';
  }
  PAGES.bookings = function (r) {
    const st = BOOKING_FILTERS.some((x) => x[0] === r.q.filter) ? r.q.filter : 'all';
    ui.bookings.status = st;
    const f = ui.bookings;
    const counts = {};
    BOOKING_FILTERS.forEach((x) => { counts[x[0]] = db.bookings.filter(bookingFilter(x[0])).length; });
    const html =
      '<div class="page-head"><div><h2>Bookings</h2><p>Find a booking by guest name, mobile number, room or booking ID.</p></div><div class="page-head-actions">' +
      '<button type="button" class="btn btn-secondary" data-action="new-booking" data-type="walkin">' + icon('walk') + 'Walk-in Guest</button>' +
      '<button type="button" class="btn btn-primary" data-action="new-booking">' + icon('plus') + 'New Booking</button></div></div>' +
      '<div class="toolbar">' +
        '<div class="field search"><label for="bk-search" class="sr-only">Search bookings</label>' + icon('search') + '<input type="search" id="bk-search" placeholder="Search guest, mobile, room or booking ID" value="' + esc(f.search) + '" data-input="bk-search" autocomplete="off"></div>' +
        '<div class="date-filter"><div class="field"><label for="bk-from">Staying from</label><input type="date" id="bk-from" value="' + esc(f.from) + '" data-change="bk-from"></div>' +
        '<div class="field"><label for="bk-to">to</label><input type="date" id="bk-to" value="' + esc(f.to) + '" data-change="bk-to"></div>' +
        (f.from || f.to ? '<button type="button" class="btn btn-ghost" data-action="bk-clear-dates">Clear dates</button>' : '') + '</div>' +
      '</div>' +
      '<div class="chips" role="group" aria-label="Filter bookings">' + BOOKING_FILTERS.map((x) => chip('bk-filter', x[0], x[1], st === x[0], counts[x[0]])).join('') + '</div>' +
      '<div id="bk-list">' + bookingsListHtml() + '</div>';
    return { title: 'Bookings', html };
  };

  /* =====================================================================
     Page: Booking details
     ===================================================================== */
  PAGES.booking = function (r) {
    const b = bookingById(r.id);
    if (!b) {
      return { title: 'Booking not found', html: '<div class="card">' + emptyState('calendar', 'Booking not found', 'This booking does not exist. It may have been removed by a demo reset.', '<button type="button" class="btn btn-primary" data-action="nav" data-href="bookings">Go to Bookings</button>') + '</div>' };
    }
    const g = guestById(b.guestId), t = today(), bal = balance(b);
    const maintRooms = roomIds(b).map(roomById).filter((r) => r && r.maintenance);
    const P = db.settings.property;
    const open = b.status === 'pending' || b.status === 'confirmed';
    const btn = (action, label, ic, cls) => '<button type="button" class="btn ' + cls + '" data-action="' + action + '" data-id="' + b.id + '">' + icon(ic) + label + '</button>';
    const A = [];
    if (b.status === 'pending') A.push(btn('confirm-booking', 'Confirm Booking', 'check', 'btn-lg btn-primary'));
    if (open) {
      if (b.checkIn <= t && b.checkOut > t) A.push(btn('check-in', 'Check In', 'login', 'btn-lg ' + (b.status === 'pending' ? 'btn-secondary' : 'btn-primary')));
      else if (b.checkIn > t) A.push('<button type="button" class="btn btn-lg btn-secondary" disabled>' + icon('login') + 'Check In from ' + fmtD(b.checkIn) + '</button>');
    }
    if (b.status === 'checked_in') A.push(btn('check-out', 'Check Out', 'logout', 'btn-lg btn-blue'));
    if (bal > 0) A.push(btn('receive-payment', 'Receive Payment', 'rupee', 'btn-lg btn-secondary'));
    if (bal < 0) A.push(btn('receive-payment', 'Record Refund', 'rupee', 'btn-lg btn-secondary'));
    if (b.status === 'checked_in') A.push(btn('extend-stay', 'Extend Stay', 'plus', 'btn-secondary'));
    if (open) A.push(btn('modify-dates', 'Change Dates', 'calendar', 'btn-secondary'));
    if (open || b.status === 'checked_in') A.push(btn('change-room', 'Change Room', 'swap', 'btn-secondary'));
    if (open && can('cancelBookings')) A.push(btn('cancel-booking', 'Cancel Booking', 'x', 'btn-danger-outline'));

    const alerts = [];
    if (b.status === 'checked_in' && b.checkOut < t) alerts.push('<div class="callout callout-error">' + icon('alert') + '<span>Check-out was due on <strong>' + fmtDW(b.checkOut) + '</strong>. Check the guest out, or extend the stay.</span></div>');
    if (b.status === 'checked_in' && b.checkOut === t) alerts.push('<div class="callout callout-info">' + icon('info') + '<span>Guest is due to check out today by ' + fmtTime(P.checkOutTime) + '.</span></div>');
    if (open && b.checkOut <= t) alerts.push('<div class="callout callout-warn">' + icon('alert') + '<span>The guest did not arrive and the stay dates have passed. Change the dates or cancel the booking as a no-show.</span></div>');
    else if (open && b.checkIn < t) alerts.push('<div class="callout callout-warn">' + icon('alert') + '<span>Guest was expected on ' + fmtDW(b.checkIn) + ' and has not checked in yet.</span></div>');
    if (open && b.checkIn === t) alerts.push('<div class="callout">' + icon('info') + '<span>Guest arrives today. Check-in time is ' + fmtTime(P.checkInTime) + '.</span></div>');
    if (b.status === 'pending') alerts.push('<div class="callout callout-warn">' + icon('clock') + '<span>This booking is <strong>not confirmed</strong> yet. The room is held for these dates.</span></div>');
    if (maintRooms.length && (open || b.status === 'checked_in')) alerts.push('<div class="callout callout-error">' + icon('wrench') + '<span>Room ' + maintRooms.map((r) => esc(r.number)).join(', ') + ' is under maintenance. Please change the room.</span></div>');

    const pays = b.payments.slice().reverse();
    const payHistory = pays.length ? '<div class="pay-history">' + pays.map((p) =>
      '<div class="pay-item"><span class="pay-ic' + (p.amount < 0 ? ' refund' : '') + '">' + icon(p.amount < 0 ? 'back' : 'check') + '</span><div class="pay-main"><strong>' + esc(p.method) + (p.amount < 0 ? ' refund' : '') + '</strong><small>' + fmtDY(p.date) + (p.note ? ' · ' + esc(p.note) : '') + (p.by ? ' · by ' + esc(p.by) : '') + '</small></div><span class="pay-amt ' + (p.amount < 0 ? 't-amber' : 't-green') + '">' + (p.amount < 0 ? '-' + inr(-p.amount) : inr(p.amount)) + '</span></div>'
    ).join('') + '</div>' : '<div class="empty-sm">No payments recorded yet.</div>';

    let cancelCard = '';
    if (b.status === 'cancelled' && b.cancel) {
      const cx = b.cancel;
      cancelCard = '<div class="card mt-3"><div class="card-head"><h3>' + icon('x') + 'Cancellation</h3></div><div class="card-body"><dl class="dl">' +
        '<dt>Cancelled on</dt><dd>' + fmtDY(cx.on) + '</dd>' +
        '<dt>Policy applied</dt><dd>' + esc(cx.label) + ' · ' + cx.percent + '% ' + basisLabel(cx.basis) + '</dd>' +
        '<dt>Charge</dt><dd>' + inr(cx.charge) + (cx.waived ? ' (waived)' : '') + '</dd>' +
        '<dt>Reason</dt><dd>' + esc(cx.reason || '—') + '</dd></dl></div></div>';
    }
    const chargesRow = b.status === 'cancelled'
      ? '<div class="summary-row"><span>Original stay</span><strong>' + plural(nights(b), 'night') + ' × ' + inr(nightly(b)) + ' = ' + inr(stayCharges(b)) + '</strong></div><div class="summary-row"><span>Cancellation charge</span><strong>' + inr(total(b)) + '</strong></div>'
      : billRowsHtml(b);
    const canAdjust = b.status !== 'cancelled';
    const billButtons = '<div class="btn-row" style="margin:0 0 14px">' +
      (canAdjust ? '<button type="button" class="btn btn-secondary" data-action="adjust-bill" data-id="' + b.id + '">' + icon('edit') + 'Adjust Bill</button>' : '') +
      '<button type="button" class="btn btn-ghost" data-action="view-bill" data-id="' + b.id + '">' + icon('list') + 'View / Print Bill</button></div>';

    const html =
      '<button type="button" class="back-link" data-action="nav" data-href="bookings">' + icon('back') + 'All Bookings</button>' +
      '<div class="split bd-split"><div class="bd-left">' +
        '<div class="card card-pad bd-main">' +
          '<div class="bd-head"><div><div class="bd-id"><span class="mono">' + b.id + '</span>' + bookingBadge(b) + (b.source === 'walkin' ? '<span class="badge badge-amber">Walk-in</span>' : '<span class="badge badge-gray">Advance booking</span>') + '</div>' +
          '<div class="bd-guest"><button type="button" data-action="open-guest" data-id="' + g.id + '" title="View guest">' + esc(g.name) + '</button></div>' +
          '<div class="bd-meta"><span>Mobile: <strong>' + phoneFmt(g.phone) + '</strong></span><span>' + (lines(b).length > 1 ? 'Rooms <strong>' + esc(roomsLabel(b)) + '</strong>' : 'Room <strong>' + esc(roomsLabel(b)) + '</strong>' + (roomById(lines(b)[0].roomId) ? ' · ' + esc(typeName(roomById(lines(b)[0].roomId))) : '')) + '</span><span>' + partyText(b) + (open || b.status === 'checked_in' ? ' <button type="button" class="link-btn" data-action="edit-party" data-id="' + b.id + '">Change</button>' : '') + '</span></div></div></div>' +
          '<div class="bd-stay"><div class="ds"><span>Check-in</span><strong>' + fmtDW(b.checkIn) + '</strong></div><span class="arrow">' + icon('arrow') + '</span>' +
          '<div class="ds"><span>Check-out</span><strong>' + fmtDW(b.checkOut) + '</strong></div><div class="ds"><span>Stay</span><strong>' + plural(nights(b), 'night') + '</strong></div><div class="ds"><span>Rate</span><strong>' + inr(nightly(b)) + '/night' + (lines(b).length > 1 ? ' (all rooms)' : '') + '</strong></div></div>' +
          (alerts.length ? '<div class="mt-2" style="display:flex;flex-direction:column;gap:8px">' + alerts.join('') + '</div>' : '') +
          (A.length ? '<div class="bd-actions">' + A.join('') + '</div>' : '') +
        '</div>' +
        cancelCard +
        '<div class="card mt-3"><div class="card-head"><h3>Notes &amp; preferences</h3><button type="button" class="btn btn-ghost btn-sm" data-action="edit-notes" data-id="' + b.id + '">' + icon('edit') + 'Edit</button></div><div class="card-body">' +
          (b.notes ? '<p>' + esc(b.notes) + '</p>' : '<p class="muted">No notes for this booking.</p>') +
          (g.preferences ? '<p class="small muted mt-1">Guest preference: ' + esc(g.preferences) + '</p>' : '') + '</div></div>' +
        '<div class="card mt-3"><div class="card-head"><h3>Activity</h3></div><div class="card-body"><ul class="timeline">' +
          (b.log || []).slice().reverse().map((l) => '<li>' + esc(l.text) + '<small>' + fmtStamp(l.at) + (l.by ? ' · ' + esc(l.by) : '') + '</small></li>').join('') + '</ul></div></div>' +
      '</div><div class="bd-pay">' +
        '<div class="card"><div class="card-head"><h3>' + icon('rupee') + 'Payment</h3>' + payBadge(b) + '</div><div class="card-body">' +
          moneyBox(b) +
          '<div class="summary mt-2">' + chargesRow + '</div>' + billButtons +
          (bal > 0 ? '<button type="button" class="btn btn-lg btn-primary btn-block" data-action="receive-payment" data-id="' + b.id + '">' + icon('rupee') + 'Receive Payment</button>' : '') +
          (bal < 0 ? '<button type="button" class="btn btn-lg btn-secondary btn-block" data-action="receive-payment" data-id="' + b.id + '">' + icon('rupee') + 'Record Refund of ' + inr(-bal) + '</button>' : '') +
          '<h4 class="mt-3" style="font-size:15px;margin-bottom:4px">Payment history</h4>' + payHistory +
        '</div></div>' +
      '</div></div>';
    return { title: 'Booking ' + b.id, html };
  };

  /* =====================================================================
     Page: Guests
     ===================================================================== */
  function guestInfo(g) {
    const t = today();
    const bs = db.bookings.filter((b) => b.guestId === g.id);
    const stays = bs.filter((b) => b.status !== 'cancelled');
    const cur = bs.find((b) => b.status === 'checked_in');
    const up = bs.filter((b) => (b.status === 'pending' || b.status === 'confirmed') && b.checkOut > t).sort(byCheckIn)[0];
    const last = bs.filter((b) => b.status === 'checked_out').sort((a, b) => b.checkOut.localeCompare(a.checkOut))[0];
    const due = bs.reduce((s, b) => s + Math.max(0, balance(b)), 0);
    let status = '<span class="muted small">No stays yet</span>';
    if (cur) status = '<span class="badge badge-teal">Staying · ' + esc(roomsText(cur)) + '</span>';
    else if (up) status = '<span class="badge badge-blue">Arriving ' + relDay(up.checkIn) + ' · ' + esc(roomsText(up)) + '</span>';
    else if (last) status = '<span class="muted small">Last stay ' + fmtDY(last.checkIn) + '</span>';
    return { bs, stays, cur, up, last, due, status };
  }
  function guestsListHtml() {
    const q = ui.guests.search.toLowerCase().trim();
    const qd = q.replace(/\D/g, '');
    const list = db.guests.filter((g) => !q || g.name.toLowerCase().includes(q) || (g.city || '').toLowerCase().includes(q) || (qd.length >= 3 && g.phone.includes(qd)))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) {
      return '<div class="card">' + emptyState('users', q ? 'No guest found' : 'No guests yet', q ? 'No guest matches “' + esc(ui.guests.search) + '”.' : 'Guests are added when you make a booking.', '<button type="button" class="btn btn-primary" data-action="add-guest">' + icon('userplus') + 'Add Guest</button>') + '</div>';
    }
    return '<p class="small muted" style="margin-bottom:8px">Showing ' + plural(list.length, 'guest') + '</p><div class="table-wrap"><table class="rtable"><thead><tr><th>Guest</th><th>Mobile</th><th class="num">Bookings</th><th>Current Status</th><th class="num hide-md">Balance</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
      list.map((g) => {
        const info = guestInfo(g);
        return '<tr class="row-link" data-action="open-guest" data-id="' + g.id + '" tabindex="0">' +
          '<td data-label="Guest"><div style="display:flex;align-items:center;gap:10px"><span class="avatar">' + initials(g.name) + '</span><div><strong>' + esc(g.name) + '</strong><div class="sub">' + esc(g.city || '') + '</div></div></div></td>' +
          '<td data-label="Mobile" class="nowrap">' + phoneFmt(g.phone) + '</td>' +
          '<td data-label="Bookings" class="num">' + info.stays.length + '</td>' +
          '<td data-label="Current Status">' + info.status + '</td>' +
          '<td data-label="Balance" class="num hide-md">' + (info.due > 0 ? '<span class="t-red">' + inr(info.due) + '</span>' : '—') + '</td>' +
          '<td class="td-actions"><button type="button" class="btn btn-sm btn-ghost" data-action="open-guest" data-id="' + g.id + '">History</button><button type="button" class="btn btn-sm btn-ghost" data-action="edit-guest" data-id="' + g.id + '">' + icon('edit') + 'Edit</button><button type="button" class="btn btn-sm btn-secondary" data-action="new-booking" data-guest="' + g.id + '">' + icon('plus') + 'Book</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  PAGES.guests = function () {
    const html =
      '<div class="page-head"><div><h2>Guests</h2><p>Search by name, mobile number or city.</p></div><div class="page-head-actions"><button type="button" class="btn btn-primary" data-action="add-guest">' + icon('userplus') + 'Add Guest</button></div></div>' +
      '<div class="toolbar"><div class="field search"><label for="g-search" class="sr-only">Search guests</label>' + icon('search') + '<input type="search" id="g-search" placeholder="Search guest name or mobile number" value="' + esc(ui.guests.search) + '" data-input="g-search" autocomplete="off"></div></div>' +
      '<div id="g-list">' + guestsListHtml() + '</div>';
    return { title: 'Guests', html };
  };

  /* =====================================================================
     Page: Payments
     ===================================================================== */
  const PAY_FILTERS = [['due', 'Balance Due'], ['paid', 'Fully Paid'], ['refund', 'Refund Due'], ['all', 'All Bookings']];
  function payFilter(key) {
    return {
      due: (b) => balance(b) > 0,
      paid: (b) => payStatus(b).key === 'paid',
      refund: (b) => balance(b) < 0,
      all: (b) => total(b) > 0 || b.payments.length > 0
    }[key];
  }
  function paymentsListHtml() {
    const f = ui.payments;
    const list = sortBookings(db.bookings.filter(payFilter(f.filter)).filter((b) => matchesSearch(b, f.search)));
    if (!list.length) {
      const msg = { due: ['No pending balances', 'Every booking is fully paid.'], paid: ['No fully paid bookings', 'Fully paid bookings will appear here.'], refund: ['No refunds due', 'No guest is waiting for a refund.'], all: ['No bookings', 'Bookings with charges will appear here.'] }[f.filter];
      return '<div class="card">' + emptyState('rupee', f.search ? 'No bookings match' : msg[0], f.search ? 'Try a different name or booking ID.' : msg[1]) + '</div>';
    }
    return '<div class="table-wrap"><table class="rtable"><thead><tr><th>Booking</th><th>Guest</th><th>Room</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
      list.map((b) => {
        const g = guestById(b.guestId), bal = balance(b);
        let act = '<button type="button" class="btn btn-sm btn-ghost" data-action="payment-history" data-id="' + b.id + '">' + icon('list') + 'History</button>';
        if (bal > 0) act += '<button type="button" class="btn btn-sm btn-primary" data-action="receive-payment" data-id="' + b.id + '">' + icon('rupee') + 'Receive Payment</button>';
        if (bal < 0) act += '<button type="button" class="btn btn-sm btn-secondary" data-action="receive-payment" data-id="' + b.id + '">Record Refund</button>';
        return '<tr class="row-link" data-action="payment-history" data-id="' + b.id + '" tabindex="0">' +
          '<td data-label="Booking"><span class="mono">' + b.id + '</span><div class="sub">' + BOOKING_STATUS[b.status].label + '</div></td>' +
          '<td data-label="Guest"><strong>' + esc(g.name) + '</strong></td>' +
          '<td data-label="Room">' + esc(roomsLabel(b)) + '</td>' +
          '<td data-label="Total" class="num">' + inr(total(b)) + '</td>' +
          '<td data-label="Paid" class="num">' + inr(paid(b)) + '</td>' +
          '<td data-label="Balance" class="num">' + balanceText(b) + '</td>' +
          '<td data-label="Status">' + payBadge(b) + '</td>' +
          '<td class="td-actions">' + act + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  PAGES.payments = function (r) {
    const fk = PAY_FILTERS.some((x) => x[0] === r.q.filter) ? r.q.filter : 'due';
    ui.payments.filter = fk;
    const t = today();
    const day = validDate(ui.payments.date) ? ui.payments.date : t;
    const all = [];
    db.bookings.forEach((b) => b.payments.forEach((p, i) => all.push({ p, b, i })));
    const todayIn = all.filter((x) => x.p.date === t && x.p.amount > 0).reduce((s, x) => s + x.p.amount, 0);
    const due = db.bookings.filter((b) => balance(b) > 0);
    const dueAmt = due.reduce((s, b) => s + balance(b), 0);
    const refunds = db.bookings.filter((b) => balance(b) < 0);
    const dayList = all.filter((x) => x.p.date === day).sort((a, b) => b.i - a.i);
    const dayNet = dayList.reduce((s, x) => s + x.p.amount, 0);
    const counts = {};
    PAY_FILTERS.forEach((x) => { counts[x[0]] = db.bookings.filter(payFilter(x[0])).length; });

    const html =
      '<div class="page-head"><div><h2>Payments</h2><p>Receive payments and see what each guest still owes.</p></div></div>' +
      '<div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));margin-bottom:22px">' +
        '<button type="button" class="stat stat-available" data-action="pay-date-today"><span class="stat-label">Collected Today</span><span class="stat-value stat-money">' + inr(todayIn) + '</span><span class="stat-sub">' + plural(all.filter((x) => x.p.date === t && x.p.amount > 0).length, 'payment') + '</span></button>' +
        '<button type="button" class="stat stat-pay" data-action="pay-filter" data-val="due"><span class="stat-label">Balance Due</span><span class="stat-value stat-money">' + inr(dueAmt) + '</span><span class="stat-sub">' + plural(due.length, 'booking') + '</span></button>' +
        '<button type="button" class="stat stat-out" data-action="pay-filter" data-val="refund"><span class="stat-label">Refunds Due</span><span class="stat-value stat-money">' + inr(refunds.reduce((s, b) => s - balance(b), 0)) + '</span><span class="stat-sub">' + plural(refunds.length, 'booking') + '</span></button>' +
      '</div>' +
      '<div class="toolbar"><div class="field search"><label for="pay-search" class="sr-only">Search payments</label>' + icon('search') + '<input type="search" id="pay-search" placeholder="Search guest, mobile, room or booking ID" value="' + esc(ui.payments.search) + '" data-input="pay-search" autocomplete="off"></div></div>' +
      '<div class="chips" role="group" aria-label="Filter payments">' + PAY_FILTERS.map((x) => chip('pay-filter', x[0], x[1], fk === x[0], counts[x[0]])).join('') + '</div>' +
      '<div id="pay-list">' + paymentsListHtml() + '</div>' +
      '<div class="section" id="pay-day"><div class="card"><div class="card-head"><h3>' + icon('calendar') + 'Payments on ' + (day === t ? 'Today' : fmtDW(day)) + '</h3>' +
        '<div class="date-filter"><div class="field" style="margin:0"><label for="pay-date" class="sr-only">Payment date</label><input type="date" id="pay-date" value="' + day + '" max="' + t + '" data-change="pay-date"></div></div></div>' +
        '<div class="list">' + (dayList.length ? dayList.map((x) => {
          const g = guestById(x.b.guestId);
          return '<div class="list-row" data-action="open-booking" data-id="' + x.b.id + '" role="button" tabindex="0"><span class="pay-ic' + (x.p.amount < 0 ? ' refund' : '') + '">' + icon(x.p.amount < 0 ? 'back' : 'check') + '</span><div class="list-main"><div class="list-title">' + esc(g.name) + '</div><div class="list-sub">' + x.b.id + ' · ' + esc(x.p.method) + (x.p.note ? ' · ' + esc(x.p.note) : '') + '</div></div><div class="list-side"><span class="list-amount ' + (x.p.amount < 0 ? 't-amber' : 't-green') + '">' + (x.p.amount < 0 ? 'Refund ' + inr(-x.p.amount) : '+' + inr(x.p.amount)) + '</span></div></div>';
        }).join('') + '<div class="list-row" style="cursor:default;background:var(--surface-2)"><div class="list-main"><strong>Net total for the day</strong></div><div class="list-side"><strong class="list-amount">' + inr(dayNet) + '</strong></div></div>'
          : emptyState('rupee', 'No payments on this date', 'Pick another date to see its payments.')) + '</div></div></div>';
    return { title: 'Payments', html };
  };

  /* =====================================================================
     Page: Settings (owner only)
     ===================================================================== */
  const SETTINGS_TABS = [['property', 'Property'], ['prices', 'Room Prices'], ['rooms', 'Room Types'], ['cancel', 'Cancellation Policy'], ['users', 'Users & Roles'], ['demo', 'Demo Data']];
  const PERMS = [
    ['cancelBookings', 'Cancel bookings', 'Cancellation charges follow the policy.'],
    ['editRates', 'Change a guest’s room rate and give discounts', 'Special prices on a booking or bill. Extra charges are always allowed.'],
    ['waiveCharges', 'Waive cancellation charges', 'Cancel without charging the guest.'],
    ['manageRooms', 'Manage rooms', 'Add or edit rooms and mark rooms under maintenance.']
  ];
  function typeRow(t, i) {
    const n = t.id ? db.rooms.filter((r) => r.typeId === t.id).length : 0;
    return `<div class="type-row" data-type-id="${esc(t.id)}">
      <div class="field"><label for="tn-${i}">Room type name</label><input type="text" id="tn-${i}" name="tname" value="${esc(t.name)}" maxlength="40"></div>
      <div class="field"><label for="tr-${i}">Default rate / night</label><div class="input-money"><input type="number" id="tr-${i}" name="trate" min="1" inputmode="numeric" value="${esc(t.rate)}"></div></div>
      <div class="field"><label for="tc-${i}">Max guests</label><input type="number" id="tc-${i}" name="tcap" min="1" max="12" inputmode="numeric" value="${esc(t.capacity)}"></div>
      <div class="row-meta">${t.id ? `<span class="small muted">${plural(n, 'room')}</span>` : '<span class="badge badge-blue">New</span>'}
        ${t.id && n ? `<button type="button" class="btn btn-sm btn-secondary" data-action="apply-type-rate" data-id="${esc(t.id)}">Apply rate to rooms</button>` : ''}
        <button type="button" class="btn btn-sm btn-ghost" data-action="remove-type-row">${icon('trash')}Remove</button></div>
    </div>`;
  }
  function ruleRow(r, i) {
    return `<div class="rule-row">
      <div class="field"><label for="rh-${i}">If cancelled at least … hours before check-in</label><input type="number" id="rh-${i}" name="rhours" min="0" max="720" inputmode="numeric" value="${esc(r.hours)}"></div>
      <div class="field"><label for="rp-${i}">Charge (%)</label><input type="number" id="rp-${i}" name="rpercent" min="0" max="100" inputmode="numeric" value="${esc(r.percent)}"></div>
      <div class="row-meta"><button type="button" class="btn btn-sm btn-ghost" data-action="remove-rule-row">${icon('trash')}Remove</button></div>
    </div>`;
  }
  PAGES.settings = function (route) {
    if (route && route.q.tab && SETTINGS_TABS.some((x) => x[0] === route.q.tab)) ui.settingsTab = route.q.tab;
    if (!isOwner()) {
      return { title: 'Settings', html: '<div class="card">' + emptyState('settings', 'Only the owner can change settings', 'Switch to the owner account to change property details, rates and policies.', '<button type="button" class="btn btn-primary" data-action="switch-user">Switch User</button>') + '</div>' };
    }
    const tab = ui.settingsTab;
    const S = db.settings, P = S.property;
    let body = '';
    if (tab === 'property') {
      body = `<form class="card card-pad settings-card" data-form="property" data-track novalidate>
        <h3>Property information</h3><p class="muted small" style="margin:4px 0 18px">Shown at the top of the app and on guest receipts.</p>
        <div class="field"><label for="sp-name">Property name <span class="req">*</span></label><input type="text" id="sp-name" name="name" value="${esc(P.name)}" maxlength="60"></div>
        <div class="grid-2"><div class="field"><label for="sp-phone">Phone number</label><input type="tel" id="sp-phone" name="phone" value="${esc(P.phone)}" maxlength="20"></div><div></div></div>
        <div class="field"><label for="sp-address">Address</label><textarea id="sp-address" name="address" maxlength="200">${esc(P.address)}</textarea></div>
        <div class="grid-2">
          <div class="field"><label for="sp-in">Check-in time</label><input type="time" id="sp-in" name="checkInTime" value="${esc(P.checkInTime)}"><span class="hint">Also used to calculate cancellation charges.</span></div>
          <div class="field"><label for="sp-out">Check-out time</label><input type="time" id="sp-out" name="checkOutTime" value="${esc(P.checkOutTime)}"></div>
        </div>
        <div class="form-actions"><button type="submit" class="btn btn-primary">${icon('check')}Save Property Details</button></div>
      </form>`;
    } else if (tab === 'prices') {
      body = `<form class="card settings-card" data-form="room-prices" data-track novalidate style="max-width:960px">
        <div class="card-head"><div><h3>Price of each room</h3><p class="muted small" style="margin-top:2px">Price per night used for new bookings. Bookings already made keep their price. To change one guest's price, use <strong>Adjust Bill</strong> on their booking.</p></div></div>
        <div class="table-wrap" style="border:0;border-radius:0;box-shadow:none"><table class="rtable"><thead><tr><th>Room</th><th>Room type</th><th class="num">Type default</th><th style="width:200px">Price per night</th><th><span class="sr-only">Difference</span></th></tr></thead><tbody>
        ${sortedRooms().map((r) => { const t = typeById(r.typeId); const def = t ? t.rate : r.rate; return `<tr data-room-id="${r.id}">
          <td data-label="Room"><span><strong style="font-size:17px">${esc(r.number)}</strong>${r.maintenance ? ' <span class="badge badge-gray">Maintenance</span>' : ''}<span class="sub show-sm"> · ${esc(typeName(r))} · type price ${inr(def)}</span></span></td>
          <td data-label="Room type" class="hide-sm">${esc(typeName(r))} <span class="sub">· up to ${capacityOf(r)}</span></td>
          <td data-label="Type default" class="num hide-sm">${inr(def)}</td>
          <td data-label="Price per night"><div class="input-money" style="width:100%"><label class="sr-only" for="rp-${r.id}">Price per night for room ${esc(r.number)}</label><input type="number" id="rp-${r.id}" name="price" data-default="${def}" min="1" inputmode="numeric" value="${r.rate}"></div></td>
          <td data-label="" class="rp-diff">${priceDiff(r.rate, def)}</td></tr>`; }).join('')}
        </tbody></table></div>
        <div class="card-body" style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;border-top:1px solid var(--border)">
          <button type="button" class="btn btn-ghost" data-action="prices-reset-defaults">${icon('refresh')}Use type default for all rooms</button>
          <button type="submit" class="btn btn-primary btn-lg">${icon('check')}Save Room Prices</button></div>
      </form>`;
    } else if (tab === 'rooms') {
      body = `<form class="card card-pad settings-card" data-form="room-types" data-track novalidate>
        <h3>Room types &amp; default rates</h3>
        <p class="muted small" style="margin:4px 0 6px">The default rate is used for new rooms. Use <strong>Apply rate to rooms</strong> to update existing rooms. Bookings already made keep their price.</p>
        <div id="type-rows">${S.roomTypes.map(typeRow).join('')}</div>
        <button type="button" class="btn btn-secondary mt-2" data-action="add-type-row">${icon('plus')}Add Room Type</button>
        <div class="form-actions"><button type="submit" class="btn btn-primary">${icon('check')}Save Room Types</button></div>
      </form>
      <div class="card settings-card mt-3"><div class="card-head"><h3>Rooms</h3><div class="btn-row" style="margin:0"><button type="button" class="btn btn-sm btn-secondary" data-action="settings-tab" data-val="prices">${icon('rupee')}Set Room Prices</button>${can('manageRooms') ? `<button type="button" class="btn btn-sm btn-secondary" data-action="add-room">${icon('plus')}Add Room</button>` : ''}</div></div><div class="list">
        ${sortedRooms().map((r) => `<div class="list-row" data-action="edit-room" data-id="${r.id}" role="button" tabindex="0"><span class="room-chip">${esc(r.number)}</span><div class="list-main"><div class="list-title">${esc(typeName(r))}</div><div class="list-sub">${esc(r.floor)} floor · up to ${plural(capacityOf(r), 'guest')}</div></div><div class="list-side"><span class="list-amount">${inr(r.rate)}<span class="muted small"> / night</span></span><span class="btn btn-sm btn-ghost">${icon('edit')}Edit</span></div></div>`).join('')}
      </div></div>`;
    } else if (tab === 'cancel') {
      const C = S.cancellation;
      body = `<div class="card card-pad settings-card"><h3 style="margin-bottom:12px">Current cancellation policy</h3>${policyListHtml()}</div>
      <form class="card card-pad settings-card mt-3" data-form="cancel-policy" data-track novalidate>
        <h3>Change the policy</h3><p class="muted small" style="margin:4px 0 16px">Set 0% for free cancellation. The rule with the most hours that still fits is used.</p>
        <div class="field"><label for="cp-basis">Charge is a percentage</label><select id="cp-basis" name="basis"><option value="first_night"${C.basis === 'first_night' ? ' selected' : ''}>of the first night's rate</option><option value="total"${C.basis === 'total' ? ' selected' : ''}>of the total booking amount</option></select></div>
        <div id="rule-rows">${policyRules().map(ruleRow).join('')}</div>
        <button type="button" class="btn btn-secondary mt-2" data-action="add-rule-row">${icon('plus')}Add Rule</button>
        <div class="field mt-3" style="max-width:360px"><label for="cp-noshow">No-show, or cancelled after check-in time: charge (%)</label><input type="number" id="cp-noshow" name="noShow" min="0" max="100" inputmode="numeric" value="${esc(C.noShowPercent)}"></div>
        <div class="form-actions"><button type="submit" class="btn btn-primary">${icon('check')}Save Policy</button></div>
      </form>`;
    } else if (tab === 'users') {
      body = `<div class="card settings-card"><div class="card-head"><h3>Staff</h3><button type="button" class="btn btn-sm btn-primary" data-action="add-user">${icon('userplus')}Add User</button></div><div class="list">
        ${db.users.map((u) => `<div class="list-row" style="cursor:default"><span class="avatar">${initials(u.name)}</span><div class="list-main"><div class="list-title">${esc(u.name)} ${u.id === db.currentUserId ? '<span class="badge badge-teal">You</span>' : ''}</div><div class="list-sub">${roleLabel(u.role)}${u.phone ? ' · ' + phoneFmt(u.phone) : ''}</div></div><div class="list-side"><button type="button" class="btn btn-sm btn-ghost" data-action="edit-user" data-id="${u.id}">${icon('edit')}Edit</button>${u.id !== db.currentUserId ? `<button type="button" class="btn btn-sm btn-ghost" data-action="remove-user" data-id="${u.id}">${icon('trash')}Remove</button>` : ''}</div></div>`).join('')}
      </div></div>
      <div class="card card-pad settings-card mt-3"><h3>What receptionists can do</h3><p class="muted small" style="margin:4px 0 8px">Receptionists can always book rooms, check guests in and out, and receive payments. The owner can do everything. Changes apply immediately.</p>
        ${PERMS.map((p) => `<div class="switch-row"><div><strong>${p[1]}</strong><small>${p[2]}</small></div><label class="switch"><input type="checkbox" data-change="perm" data-perm="${p[0]}" ${S.permissions[p[0]] ? 'checked' : ''} aria-label="${esc(p[1])}"><span></span></label></div>`).join('')}
      </div>`;
    } else {
      body = `<div class="card card-pad settings-card"><h3>Demo data</h3>
        <p class="muted" style="margin:6px 0 16px">This prototype saves everything in this browser (localStorage). Reset to go back to the original sample of 10 rooms, 12 guests and 13 bookings. Sample dates are set around the day you reset.</p>
        <dl class="dl" style="margin-bottom:18px"><dt>Sample data created</dt><dd>${fmtDY(db.seededOn)}</dd><dt>Rooms</dt><dd>${db.rooms.length}</dd><dt>Guests</dt><dd>${db.guests.length}</dd><dt>Bookings</dt><dd>${db.bookings.length}</dd></dl>
        <button type="button" class="btn btn-danger" data-action="reset-demo">${icon('refresh')}Reset Demo Data</button></div>`;
    }
    const html = '<div class="tabs" role="tablist">' + SETTINGS_TABS.map((t) => `<button type="button" role="tab" class="tab${tab === t[0] ? ' active' : ''}" aria-selected="${tab === t[0]}" data-action="settings-tab" data-val="${t[0]}">${t[1]}</button>`).join('') + '</div>' + body;
    return { title: 'Settings', html };
  };

  /* =====================================================================
     Drawers and modals
     ===================================================================== */
  function payHistoryHtml(b) {
    const pays = b.payments.slice().reverse();
    if (!pays.length) return '<div class="empty-sm">No payments recorded yet.</div>';
    return '<div class="pay-history">' + pays.map((p) =>
      `<div class="pay-item"><span class="pay-ic${p.amount < 0 ? ' refund' : ''}">${icon(p.amount < 0 ? 'back' : 'check')}</span><div class="pay-main"><strong>${esc(p.method)}${p.amount < 0 ? ' refund' : ''}</strong><small>${fmtDY(p.date)}${p.note ? ' · ' + esc(p.note) : ''}${p.by ? ' · by ' + esc(p.by) : ''}</small></div><span class="pay-amt ${p.amount < 0 ? 't-amber' : 't-green'}">${p.amount < 0 ? '-' + inr(-p.amount) : inr(p.amount)}</span></div>`
    ).join('') + '</div>';
  }

  function openRoomDrawer(id) {
    openLive({ kind: 'drawer' }, () => {
      const r = roomById(id);
      if (!r) return null;
      const s = roomState(r), b = s.booking, t = today();
      const g = b ? guestById(b.guestId) : null;
      let current = '';
      if (b) {
        const bal = balance(b);
        current = `<div class="drawer-section"><h4>${s.key === 'occupied' ? 'Guest staying now' : 'Guest arriving'}</h4><div class="current-box">
          <div class="cb-name">${esc(g.name)}</div><div class="muted small">${phoneFmt(g.phone)} · ${b.id}</div>
          <div class="rc-dates mt-1"><div><span>Check-in</span><strong>${fmtDW(b.checkIn)}</strong></div><div class="${b.checkOut < t && s.key === 'occupied' ? 'overdue' : ''}"><span>Check-out</span><strong>${fmtDW(b.checkOut)}</strong></div></div>
          <div class="mt-2">${moneyBox(b)}</div>
          <div class="btn-row">
            ${s.key === 'occupied' ? `<button type="button" class="btn btn-blue" data-action="check-out" data-id="${b.id}">${icon('logout')}Check Out</button>` : `<button type="button" class="btn btn-primary" data-action="check-in" data-id="${b.id}">${icon('login')}Check In</button>`}
            ${bal > 0 ? `<button type="button" class="btn btn-secondary" data-action="receive-payment" data-id="${b.id}">${icon('rupee')}Receive Payment</button>` : ''}
            <button type="button" class="btn btn-ghost" data-action="open-booking" data-id="${b.id}">View Booking</button>
          </div></div></div>`;
      } else if (s.key === 'available') {
        current = `<div class="drawer-section"><div class="callout">${icon('check')}<span>This room is free today.${s.next ? ' Next booking starts ' + fmtDW(s.next.checkIn) + '.' : ''}</span></div>
          <div class="btn-row"><button type="button" class="btn btn-lg btn-primary" data-action="new-booking" data-room="${r.id}">${icon('plus')}Book This Room</button><button type="button" class="btn btn-lg btn-secondary" data-action="new-booking" data-room="${r.id}" data-type="walkin">${icon('walk')}Walk-in</button></div></div>`;
      } else {
        current = `<div class="drawer-section"><div class="callout callout-gray">${icon('wrench')}<span><strong>Under maintenance.</strong> ${esc(r.maintenanceNote || '')} This room is not offered for new bookings.</span></div></div>`;
      }
      let statusCtl;
      if (!can('manageRooms')) statusCtl = '<p class="small muted">Only the owner can change the room status.</p>';
      else if (s.key === 'maintenance') statusCtl = `<button type="button" class="btn btn-success btn-block" data-action="room-available" data-id="${r.id}">${icon('check')}Mark as Available (work finished)</button>`;
      else if (s.key === 'occupied') statusCtl = '<p class="small muted">A guest is staying. Check the guest out before putting this room under maintenance.</p>';
      else statusCtl = `<button type="button" class="btn btn-secondary btn-block" data-action="room-maintenance" data-id="${r.id}">${icon('wrench')}Mark Under Maintenance</button>`;

      const rb = db.bookings.filter((x) => hasRoom(x, r.id) && x.status !== 'cancelled');
      const cur = rb.filter((x) => ACTIVE.includes(x.status)).sort(byCheckIn);
      const past = rb.filter((x) => x.status === 'checked_out').sort((a, c) => c.checkIn.localeCompare(a.checkIn));
      const rows = cur.concat(past).slice(0, 10);
      const bookingsHtml = rows.length ? '<div class="list mini-list">' + rows.map((x) => `<div class="list-row" data-action="open-booking" data-id="${x.id}" role="button" tabindex="0"><div class="list-main"><div class="list-title">${esc(guestById(x.guestId).name)}</div><div class="list-sub">${fmtD(x.checkIn)} – ${fmtD(x.checkOut)} · ${x.id}</div></div><div class="list-side">${bookingBadge(x)}</div></div>`).join('') + '</div>' : '<p class="muted small">No bookings for this room yet.</p>';

      const body = `<div class="drawer-hero"><div><div class="big">${esc(r.number)}</div><div class="muted">${esc(typeName(r))} · ${esc(r.floor)} floor</div></div>${statusPill(s.key)}</div>
        ${current}
        <div class="drawer-section"><h4>Room details</h4><dl class="dl"><dt>Room type</dt><dd>${esc(typeName(r))}</dd><dt>Max guests (adults + kids)</dt><dd>${capacityOf(r)}</dd><dt>Price per night</dt><dd>${inr(r.rate)}</dd><dt>Floor</dt><dd>${esc(r.floor)}</dd><dt>Notes</dt><dd>${esc(r.notes || '—')}</dd></dl></div>
        <div class="drawer-section"><h4>Room status</h4>${statusCtl}<p class="small muted mt-1">Reserved and Occupied are set automatically from bookings and check-ins.</p></div>
        <div class="drawer-section"><h4>Bookings for this room</h4>${bookingsHtml}</div>`;
      const footer = (can('manageRooms') ? `<button type="button" class="btn btn-secondary spacer" data-action="edit-room" data-id="${r.id}">${icon('edit')}Edit Room</button>` : '') + '<button type="button" class="btn btn-ghost" data-close>Close</button>';
      return { title: 'Room ' + esc(r.number), body, footer };
    });
  }

  function openGuestDrawer(id) {
    openLive({ kind: 'drawer' }, () => {
      const g = db.guests.find((x) => x.id === id);
      if (!g) return null;
      const info = guestInfo(g);
      const spent = info.bs.reduce((s, b) => s + paid(b), 0);
      const list = info.bs.slice().sort((a, b) => b.checkIn.localeCompare(a.checkIn));
      const hist = list.length ? '<div class="list mini-list">' + list.map((b) => `<div class="list-row" data-action="open-booking" data-id="${b.id}" role="button" tabindex="0"><span class="room-chip">${esc(roomsLabel(b))}</span><div class="list-main"><div class="list-title">${fmtD(b.checkIn)} – ${fmtDY(b.checkOut)}</div><div class="list-sub">${b.id} · ${inr(total(b))}${balance(b) > 0 ? ' · <span class="t-red">Due ' + inr(balance(b)) + '</span>' : ''}</div></div><div class="list-side">${bookingBadge(b)}</div></div>`).join('') + '</div>' : '<p class="muted small">No bookings yet.</p>';
      const body = `<div class="drawer-hero"><div style="display:flex;gap:12px;align-items:center"><span class="avatar" style="width:52px;height:52px;font-size:17px">${initials(g.name)}</span><div><div style="font-size:21px;font-weight:750">${esc(g.name)}</div><div class="muted">${phoneFmt(g.phone)}${g.city ? ' · ' + esc(g.city) : ''}</div></div></div></div>
        <div class="drawer-section">${info.status}</div>
        <div class="drawer-section"><div class="money"><div><span>Stays</span><strong>${info.stays.length}</strong></div><div><span>Total paid</span><strong>${inr(spent)}</strong></div><div class="${info.due > 0 ? 'is-due' : 'is-clear'}"><span>Balance due</span><strong>${inr(info.due)}</strong></div></div></div>
        <div class="drawer-section"><h4>Preferences</h4><p>${g.preferences ? esc(g.preferences) : '<span class="muted">None noted</span>'}</p></div>
        <div class="drawer-section"><h4>Booking history</h4>${hist}</div>`;
      const footer = `<button type="button" class="btn btn-secondary spacer" data-action="edit-guest" data-id="${g.id}">${icon('edit')}Edit Guest</button><button type="button" class="btn btn-primary" data-action="new-booking" data-guest="${g.id}">${icon('plus')}Book Room</button>`;
      return { title: 'Guest', body, footer };
    });
  }

  function openPaymentHistory(id) {
    openLive({ size: 'md' }, () => {
      const b = bookingById(id);
      if (!b) return null;
      const g = guestById(b.guestId), bal = balance(b);
      const body = `<p class="muted" style="margin-bottom:12px">${esc(g.name)} · ${esc(roomsText(b))} · ${fmtD(b.checkIn)} – ${fmtD(b.checkOut)} · ${bookingBadge(b)}</p>${moneyBox(b)}<h4 class="mt-3" style="font-size:15px">Payment history</h4>${payHistoryHtml(b)}`;
      const footer = `<button type="button" class="btn btn-ghost spacer" data-action="open-booking" data-id="${b.id}">View Booking</button>` +
        (bal > 0 ? `<button type="button" class="btn btn-primary" data-action="receive-payment" data-id="${b.id}">${icon('rupee')}Receive Payment</button>` : '') +
        (bal < 0 ? `<button type="button" class="btn btn-secondary" data-action="receive-payment" data-id="${b.id}">Record Refund</button>` : '') +
        (bal === 0 ? '<button type="button" class="btn btn-secondary" data-close>Close</button>' : '');
      return { title: 'Payments · ' + b.id, body, footer };
    });
  }

  function openPaymentModal(id, opts) {
    const b = bookingById(id);
    if (!b) return;
    const bal = balance(b), g = guestById(b.guestId);
    if (bal === 0) { toast('This booking is fully paid. Nothing to collect.', 'info'); return; }
    const refund = bal < 0, max = Math.abs(bal), t = today();
    const half = Math.round(max / 2);
    const body = `<p class="muted" style="margin-bottom:12px">${b.id} · ${esc(g.name)} · ${esc(roomsText(b))}</p>${moneyBox(b)}
      <form id="pay-form" data-form="payment" data-id="${b.id}" novalidate class="mt-3">
        <div class="field"><label for="pm-amount">${refund ? 'Refund amount' : 'Amount received'} <span class="req">*</span></label>
          <div class="input-money"><input type="number" id="pm-amount" name="amount" min="1" step="1" inputmode="numeric" value="${max}" autofocus></div>
          ${!refund && max > 1 ? `<div class="quick-row" style="margin:4px 0 0"><button type="button" class="chip" data-amt="${max}">Full balance ${inr(max)}</button><button type="button" class="chip" data-amt="${half}">Half ${inr(half)}</button></div>` : ''}
        </div>
        <fieldset class="field"><legend>${refund ? 'Refund method' : 'Payment method'}</legend>${methodChoices('method', 'Cash')}</fieldset>
        <div class="grid-2">
          <div class="field"><label for="pm-date">Date</label><input type="date" id="pm-date" name="date" value="${t}" max="${t}"></div>
          <div class="field"><label for="pm-note">Reference / note <span class="muted">(optional)</span></label><input type="text" id="pm-note" name="note" maxlength="80" placeholder="UPI ref, card last 4 digits…"></div>
        </div>
      </form>`;
    const label = (v) => (refund ? 'Save Refund ' : 'Save Payment ') + (v > 0 ? inr(v) : '');
    const footer = `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="pay-form" class="btn btn-primary btn-lg" id="pm-submit">${icon('check')}<span>${label(max)}</span></button>`;
    const m = openModal({ title: refund ? 'Record Refund' : 'Receive Payment', body, footer });
    m.payOpts = opts || {};
    const amt = $('#pm-amount', m.el);
    const upd = () => { $('#pm-submit span', m.el).textContent = label(toInt(amt.value)); };
    amt.addEventListener('input', upd);
    m.body.addEventListener('click', (e) => {
      const c = e.target.closest('[data-amt]');
      if (c) { e.preventDefault(); amt.value = c.dataset.amt; upd(); amt.focus(); }
    });
  }

  function openRoomForm(id) {
    if (!can('manageRooms')) { toast('Only the owner can add or edit rooms.', 'error'); return; }
    const r = id ? roomById(id) : null;
    const types = db.settings.roomTypes;
    const t0 = r ? typeById(r.typeId) || types[0] : types[0];
    const floors = ['Ground', 'First', 'Second', 'Third'];
    if (r && !floors.includes(r.floor)) floors.push(r.floor);
    const body = `<form id="room-form" data-form="room" data-id="${r ? r.id : ''}" novalidate>
      <div class="grid-2">
        <div class="field"><label for="rf-no">Room number <span class="req">*</span></label><input type="text" id="rf-no" name="number" value="${esc(r ? r.number : '')}" maxlength="6" autofocus></div>
        <div class="field"><label for="rf-floor">Floor</label><select id="rf-floor" name="floor">${floors.map((f) => `<option${(r ? r.floor : 'Ground') === f ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="rf-type">Room type</label><select id="rf-type" name="typeId">${types.map((t) => `<option value="${t.id}"${t0 && t0.id === t.id ? ' selected' : ''}>${esc(t.name)} (up to ${t.capacity})</option>`).join('')}</select></div>
        <div class="field"><label for="rf-rate">Price per night <span class="req">*</span></label><div class="input-money"><input type="number" id="rf-rate" name="rate" min="1" inputmode="numeric" value="${r ? r.rate : (t0 ? t0.rate : '')}"></div><span class="hint">Existing bookings keep their price.</span></div>
      </div>
      <div class="field"><label for="rf-notes">Notes <span class="muted">(optional)</span></label><input type="text" id="rf-notes" name="notes" value="${esc(r ? r.notes : '')}" maxlength="80" placeholder="E.g. balcony, garden view"></div>
    </form>`;
    const m = openModal({ title: r ? 'Edit Room ' + esc(r.number) : 'Add Room', body, footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="room-form" class="btn btn-primary">${icon('check')}${r ? 'Save Changes' : 'Add Room'}</button>` });
    const rate = $('#rf-rate', m.el);
    let touched = !!r;
    rate.addEventListener('input', () => { touched = true; });
    $('#rf-type', m.el).addEventListener('change', (e) => { if (!touched) { const t = typeById(e.target.value); if (t) rate.value = t.rate; } });
  }

  function openGuestForm(id) {
    const g = id ? db.guests.find((x) => x.id === id) : null;
    const body = `<form id="guest-form" data-form="guest" data-id="${g ? g.id : ''}" novalidate>
      <div class="field"><label for="gf-name">Full name <span class="req">*</span></label><input type="text" id="gf-name" name="name" value="${esc(g ? g.name : '')}" maxlength="60" autofocus></div>
      <div class="grid-2">
        <div class="field"><label for="gf-phone">Mobile number <span class="req">*</span></label><input type="tel" id="gf-phone" name="phone" value="${esc(g ? g.phone : '')}" inputmode="numeric" maxlength="14" placeholder="10-digit mobile"></div>
        <div class="field"><label for="gf-city">City <span class="muted">(optional)</span></label><input type="text" id="gf-city" name="city" value="${esc(g ? g.city : '')}" maxlength="40"></div>
      </div>
      <div class="field"><label for="gf-pref">Preferences <span class="muted">(optional)</span></label><textarea id="gf-pref" name="preferences" maxlength="200" placeholder="E.g. ground floor, vegetarian food">${esc(g ? g.preferences : '')}</textarea></div>
    </form>`;
    openModal({ title: g ? 'Edit Guest' : 'Add Guest', body, footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="guest-form" class="btn btn-primary">${icon('check')}${g ? 'Save Changes' : 'Add Guest'}</button>` });
  }

  function openUserForm(id) {
    const u = id ? db.users.find((x) => x.id === id) : null;
    const body = `<form id="user-form" data-form="user" data-id="${u ? u.id : ''}" novalidate>
      <div class="field"><label for="uf-name">Name <span class="req">*</span></label><input type="text" id="uf-name" name="name" value="${esc(u ? u.name : '')}" maxlength="60" autofocus></div>
      <div class="field"><label for="uf-phone">Mobile number <span class="muted">(optional)</span></label><input type="tel" id="uf-phone" name="phone" value="${esc(u ? u.phone : '')}" inputmode="numeric" maxlength="14"></div>
      <fieldset class="field"><legend>Role</legend><div class="choice-grid cols-2">
        <label class="choice"><input type="radio" name="role" value="receptionist"${!u || u.role === 'receptionist' ? ' checked' : ''}><span>Receptionist<small>Daily front-desk work</small></span></label>
        <label class="choice"><input type="radio" name="role" value="owner"${u && u.role === 'owner' ? ' checked' : ''}><span>Owner / Manager<small>Full access incl. settings</small></span></label>
      </div></fieldset>
    </form>`;
    openModal({ title: u ? 'Edit User' : 'Add User', size: 'sm', body, footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="user-form" class="btn btn-primary">${icon('check')}${u ? 'Save Changes' : 'Add User'}</button>` });
  }

  function openNotesForm(id) {
    const b = bookingById(id);
    if (!b) return;
    openModal({
      title: 'Notes & preferences', size: 'md',
      body: `<form id="notes-form" data-form="notes" data-id="${b.id}" novalidate><div class="field"><label for="nf-notes">Notes for this booking</label><textarea id="nf-notes" name="notes" maxlength="300" autofocus placeholder="E.g. early check-in, extra bed, airport pickup">${esc(b.notes)}</textarea></div></form>`,
      footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="notes-form" class="btn btn-primary">${icon('check')}Save Notes</button>`
    });
  }

  /* ---------- Room prices helpers ---------- */
  function priceDiff(rate, def) {
    if (!(rate > 0) || rate === def) return '<span class="muted small">Same as type</span>';
    return rate > def ? '<span class="badge badge-amber">+' + inr(rate - def) + '</span>' : '<span class="badge badge-blue">−' + inr(def - rate) + '</span>';
  }
  function updatePriceDiff(inp) {
    const cell = $('.rp-diff', inp.closest('tr'));
    if (cell) cell.innerHTML = priceDiff(toInt(inp.value), +inp.dataset.default);
  }

  /* ---------- Adjust bill (rate for this guest, extra charges, discount) ---------- */
  const EXTRA_PRESETS = ['Extra bed', 'Food', 'Laundry', 'Late check-out'];
  function extraRow(x, i) {
    return `<div class="rule-row extra-row" data-xid="${esc(x.id || '')}">
      <div class="field"><label for="xl-${i}">Item</label><input type="text" id="xl-${i}" name="xlabel" value="${esc(x.label)}" maxlength="50" placeholder="E.g. Extra bed"></div>
      <div class="field"><label for="xa-${i}">Amount</label><div class="input-money"><input type="number" id="xa-${i}" name="xamount" min="1" inputmode="numeric" value="${esc(x.amount)}"></div></div>
      <div class="row-meta"><button type="button" class="btn btn-sm btn-ghost" data-action="remove-extra-row">${icon('trash')}Remove</button></div>
    </div>`;
  }
  /* Reads the Adjust Bill form. Returns the proposed values and any field errors. */
  function readBillForm(f, b) {
    const errs = [];
    const canRate = can('editRates');
    // One price input per room line (name="rate", data-room-id)
    const rooms = lines(b).map((l) => {
      const el = f.querySelector('[name="rate"][data-room-id="' + cssEscape(l.roomId) + '"]');
      let rate = l.rate;
      if (canRate && el) { rate = toInt(el.value); if (!(rate > 0 && rate <= 100000)) errs.push([el, 'Enter a price from ₹1 to ₹1,00,000.']); }
      return { roomId: l.roomId, rate };
    });
    const nightlySum = rooms.reduce((s, l) => s + (l.rate > 0 ? l.rate : 0), 0);
    const extras = [];
    $$('.extra-row', f).forEach((row) => {
      const lEl = $('[name="xlabel"]', row), aEl = $('[name="xamount"]', row);
      const label = lEl.value.trim(), amtRaw = aEl.value.trim();
      if (!label && !amtRaw) return;
      const amount = toInt(amtRaw);
      if (!label) errs.push([lEl, 'Describe the charge.']);
      if (!(amount > 0 && amount <= 100000)) errs.push([aEl, 'Enter ₹1 to ₹1,00,000.']);
      extras.push({ id: row.dataset.xid || '', label, amount: amount > 0 ? amount : 0 });
    });
    let discount = b.discount || null;
    if (canRate) {
      const tEl = $('[name="dtype"]', f), vEl = $('[name="dvalue"]', f), rEl = $('[name="dreason"]', f);
      const raw = vEl.value.trim(), value = raw === '' ? 0 : toInt(raw);
      const sub = nights(b) * nightlySum + extras.reduce((s, x) => s + x.amount, 0);
      if (isNaN(value) || value < 0) errs.push([vEl, 'Enter 0 or more.']);
      else if (tEl.value === 'percent' && value > 100) errs.push([vEl, 'A discount cannot be more than 100%.']);
      else if (tEl.value === 'amount' && value > sub) errs.push([vEl, 'A discount cannot be more than the bill (' + inr(sub) + ').']);
      discount = value > 0 ? { type: tEl.value === 'percent' ? 'percent' : 'amount', value, reason: rEl.value.trim() } : null;
    }
    return { rooms, extras, discount, errs };
  }
  function openBillAdjust(id) {
    const b = bookingById(id);
    if (!b || b.status === 'cancelled') return;
    const g = guestById(b.guestId), canRate = can('editRates');
    const d = b.discount || { type: 'amount', value: '', reason: '' };
    const priceRows = lines(b).map((l, i) => {
      const r = roomById(l.roomId), std = r ? r.rate : l.rate;
      return `<div class="grid-2">
          <div class="field"><label for="bf-rate-${i}">Room ${esc(roomNo(l.roomId))}${r ? ' · ' + esc(typeName(r)) : ''}: price per night</label><div class="input-money"><input type="number" id="bf-rate-${i}" name="rate" data-room-id="${esc(l.roomId)}" min="1" inputmode="numeric" value="${l.rate}"${canRate ? '' : ' readonly'}></div>
            <span class="hint">${canRate ? 'Standard price: ' + inr(std) : 'Only the owner can change the price.'}</span></div>
          ${canRate && std !== l.rate ? `<div class="field"><span class="label">&nbsp;</span><button type="button" class="btn btn-secondary" data-rate-std="${std}" data-target="bf-rate-${i}">Use standard price ${inr(std)}</button></div>` : '<div></div>'}
        </div>`;
    }).join('');
    const body = `<p class="muted" style="margin-bottom:14px">${b.id} · ${esc(g.name)} · ${esc(roomsText(b))} · ${plural(nights(b), 'night')}</p>
      <form id="bill-form" data-form="bill" data-id="${b.id}" novalidate>
        <h4 class="bill-h">1. Room price for this guest</h4>
        ${priceRows}
        <h4 class="bill-h">2. Extra charges</h4>
        <div id="extra-rows">${(b.extras || []).map((x, i) => extraRow(x, i)).join('')}</div>
        <div class="quick-row" style="margin:10px 0 18px"><span class="label">Add:</span>${EXTRA_PRESETS.map((p) => `<button type="button" class="chip" data-action="add-extra-row" data-label="${p}">+ ${p}</button>`).join('')}<button type="button" class="chip" data-action="add-extra-row" data-label="">+ Other</button></div>
        <h4 class="bill-h">3. Discount</h4>
        ${canRate ? `<div class="grid-3">
          <div class="field"><label for="bf-dtype">Discount type</label><select id="bf-dtype" name="dtype"><option value="amount"${d.type === 'amount' ? ' selected' : ''}>Fixed amount (₹)</option><option value="percent"${d.type === 'percent' ? ' selected' : ''}>Percentage of bill (%)</option></select></div>
          <div class="field"><label for="bf-dvalue">Discount</label><input type="number" id="bf-dvalue" name="dvalue" min="0" inputmode="numeric" value="${esc(d.value)}" placeholder="0"></div>
          <div class="field"><label for="bf-dreason">Reason <span class="muted">(optional)</span></label><input type="text" id="bf-dreason" name="dreason" maxlength="60" value="${esc(d.reason)}" placeholder="Regular guest, long stay…"></div>
        </div>` : `<p class="small muted" style="margin-bottom:16px">${b.discount ? 'Discount on this bill: ' + discountLabel(b.discount) + '. ' : ''}Only the owner can give or change discounts.</p>`}
      </form>
      <div id="bill-preview"></div>`;
    const m = openModal({ title: 'Adjust Bill', size: 'lg', body, footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="bill-form" class="btn btn-primary btn-lg">${icon('check')}Save Bill</button>` });
    const f = $('#bill-form', m.el);
    const preview = () => {
      const x = readBillForm(f, b);
      const tmp = Object.assign({}, b, { rooms: x.rooms.map((l) => ({ roomId: l.roomId, rate: l.rate > 0 ? l.rate : 0 })), extras: x.extras, discount: x.discount });
      const before = total(b), after = billTotal(tmp), p = paid(b), bal = after - p;
      $('#bill-preview', m.el).innerHTML = `<div class="summary">${billRowsHtml(tmp)}</div>
        <div class="money"><div><span>Bill was</span><strong>${inr(before)}</strong></div><div><span>Paid</span><strong>${inr(p)}</strong></div><div class="${bal > 0 ? 'is-due' : bal < 0 ? 'is-refund' : 'is-clear'}"><span>${bal < 0 ? 'Refund Due' : 'New Balance'}</span><strong>${inr(Math.abs(bal))}</strong></div></div>`;
    };
    m.el.addEventListener('input', preview);
    m.el.addEventListener('change', preview);
    m.el.addEventListener('click', (e) => {
      const s = e.target.closest('[data-rate-std]');
      if (s) { e.preventDefault(); $('#' + s.dataset.target, f).value = s.dataset.rateStd; preview(); }
    });
    preview();
  }

  function openBillView(id) {
    openLive({ size: 'lg' }, () => {
      const b = bookingById(id);
      if (!b) return null;
      const g = guestById(b.guestId), P = db.settings.property, bal = balance(b);
      const rows = b.status === 'cancelled'
        ? `<div class="summary-row"><span>Booked stay (${plural(nights(b), 'night')} × ${inr(nightly(b))})</span><strong>${inr(stayCharges(b))}</strong></div><div class="summary-row total"><span>Cancellation charge</span><strong>${inr(total(b))}</strong></div>`
        : billRowsHtml(b);
      const body = `<div class="bill-doc">
        <div class="bill-top"><div><div class="bill-prop">${esc(P.name)}</div><div class="muted small">${esc(P.address)}${P.phone ? '<br>Phone: ' + esc(P.phone) : ''}</div></div>
          <div class="bill-ref"><div class="bill-word">${b.status === 'checked_out' ? 'Final Bill' : 'Bill'}</div><div class="small">${b.id}</div><div class="small muted">Date: ${fmtDY(today())}</div></div></div>
        <div class="grid-2 bill-meta">
          <dl class="dl"><dt>Guest</dt><dd>${esc(g.name)}</dd><dt>Mobile</dt><dd>${phoneFmt(g.phone)}</dd>${g.city ? '<dt>City</dt><dd>' + esc(g.city) + '</dd>' : ''}<dt>Guests</dt><dd>${partyText(b)}</dd></dl>
          <dl class="dl"><dt>${lines(b).length > 1 ? 'Rooms' : 'Room'}</dt><dd>${lines(b).map((l) => { const rr = roomById(l.roomId); return esc(roomNo(l.roomId)) + (rr ? ' · ' + esc(typeName(rr)) : ''); }).join('<br>')}</dd><dt>Check-in</dt><dd>${fmtDY(b.checkIn)}</dd><dt>Check-out</dt><dd>${fmtDY(b.checkOut)}</dd><dt>Status</dt><dd>${BOOKING_STATUS[b.status].label}</dd></dl>
        </div>
        <h4 class="bill-h">Charges</h4><div class="summary">${rows}</div>
        <h4 class="bill-h">Payments</h4>${payHistoryHtml(b)}
        <div class="summary mt-2"><div class="summary-row"><span>Total paid</span><strong>${inr(paid(b))}</strong></div>
          <div class="summary-row total"><span>${bal < 0 ? 'Refund due to guest' : 'Balance due'}</span><strong class="${bal > 0 ? 't-red' : ''}">${inr(Math.abs(bal))}</strong></div></div>
        <p class="small muted mt-2" style="text-align:center">Thank you for staying with us.</p></div>`;
      const footer = `<button type="button" class="btn btn-ghost spacer" data-close>Close</button>` +
        (b.status !== 'cancelled' ? `<button type="button" class="btn btn-secondary" data-action="adjust-bill" data-id="${b.id}">${icon('edit')}Adjust Bill</button>` : '') +
        `<button type="button" class="btn btn-primary" data-action="print-bill">${icon('list')}Print Bill</button>`;
      return { title: 'Bill · ' + b.id, body, footer };
    });
  }

  function openPartyForm(id) {
    const b = bookingById(id);
    if (!b || !ACTIVE.includes(b.status)) return;
    const cap = capacityOfIds(roomIds(b));
    openModal({
      title: 'Guests · ' + b.id, size: 'sm',
      body: `<p class="confirm-msg" style="margin-bottom:14px">${esc(roomsText(b))} fit${lines(b).length > 1 ? '' : 's'} up to <strong>${plural(cap, 'person', 'people')}</strong> (adults and kids together).</p>
        <form id="party-form" data-form="party" data-id="${b.id}" novalidate><div class="grid-2">
          <div class="field"><label for="pf-adults">Adults</label><input type="number" id="pf-adults" name="adults" min="1" max="12" inputmode="numeric" value="${b.adults}" autofocus></div>
          <div class="field"><label for="pf-kids">Kids <span class="muted">(under 12)</span></label><input type="number" id="pf-kids" name="kids" min="0" max="12" inputmode="numeric" value="${b.kids || 0}"></div>
        </div></form>`,
      footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="party-form" class="btn btn-primary">${icon('check')}Save</button>`
    });
  }

  function openSwitchUser() {
    openLive({ size: 'sm' }, () => ({
      title: 'Switch User',
      body: '<p class="muted" style="margin-bottom:14px">In the real app each person signs in with their own account. Here you can switch to see what each role can do.</p><div class="user-list">' +
        db.users.map((u) => `<button type="button" class="user-option${u.id === db.currentUserId ? ' current' : ''}" data-action="use-user" data-id="${u.id}"><span class="avatar">${initials(u.name)}</span><span><strong>${esc(u.name)}</strong><small>${roleLabel(u.role)}</small></span>${u.id === db.currentUserId ? '<span class="badge badge-teal" style="margin-left:auto">Current</span>' : ''}</button>`).join('') + '</div>',
      footer: `<button type="button" class="btn btn-ghost spacer" data-action="reset-demo">${icon('refresh')}Reset Demo Data</button><button type="button" class="btn btn-secondary" data-close>Close</button>`
    }));
  }

  /* ---------- Extend stay ---------- */
  function openExtend(id) {
    const b = bookingById(id);
    if (!b || b.status !== 'checked_in') return;
    const t = today();
    const min = addDays(b.checkOut > t ? b.checkOut : t, 1);
    const body = `<p class="confirm-msg" style="margin-bottom:14px">Current check-out: <strong>${fmtDW(b.checkOut)}</strong> · ${esc(roomsText(b))} · ${inr(nightly(b))}/night</p>
      <form id="extend-form" data-form="extend" data-id="${b.id}" novalidate>
        <div class="quick-row" style="margin:0 0 12px"><span class="label">Add:</span>${[1, 2, 3, 5].map((n) => `<button type="button" class="chip" data-add="${n}">+${plural(n, 'night')}</button>`).join('')}</div>
        <div class="field"><label for="ex-out">New check-out date</label><input type="date" id="ex-out" name="checkOut" value="${min}" min="${min}"></div>
      </form><div id="ex-preview"></div>`;
    const m = openModal({ title: 'Extend Stay · ' + esc(guestById(b.guestId).name), body, footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="extend-form" class="btn btn-primary">${icon('check')}Extend Stay</button>` });
    const inp = $('#ex-out', m.el);
    const preview = () => {
      const v = inp.value, el = $('#ex-preview', m.el);
      if (!validDate(v) || v <= b.checkOut) { el.innerHTML = ''; return; }
      const extra = nightsBetween(b.checkOut, v);
      const c = roomIds(b).map((id) => conflicts(id, b.checkOut, v, b.id)[0]).find(Boolean);
      const newTotal = billTotal(b, nightsBetween(b.checkIn, v));
      el.innerHTML = c
        ? `<div class="callout callout-error">${icon('alert')}<span>${esc(roomsText(b))} is booked by <strong>${esc(guestById(c.guestId).name)}</strong> from ${fmtDW(c.checkIn)}. Choose an earlier date, or use <strong>Change Room</strong> to move the guest.</span></div>`
        : `<div class="summary"><div class="summary-row"><span>Extra nights</span><strong>${extra} × ${inr(nightly(b))} = ${inr(extra * nightly(b))}</strong></div><div class="summary-row"><span>New total</span><strong>${inr(newTotal)}</strong></div><div class="summary-row total"><span>New balance</span><strong>${inr(newTotal - paid(b))}</strong></div></div>`;
    };
    inp.addEventListener('change', preview);
    inp.addEventListener('input', preview);
    m.body.addEventListener('click', (e) => {
      const c = e.target.closest('[data-add]');
      if (c) { e.preventDefault(); inp.value = addDays(b.checkOut, +c.dataset.add) < min ? min : addDays(b.checkOut, +c.dataset.add); preview(); }
    });
    preview();
  }

  /* ---------- Modify dates ---------- */
  function openModifyDates(id) {
    const b = bookingById(id);
    if (!b || !(b.status === 'pending' || b.status === 'confirmed')) return;
    const t = today();
    const ci = b.checkIn < t ? t : b.checkIn;
    const co = b.checkOut <= ci ? addDays(ci, nights(b)) : b.checkOut;
    const body = `<p class="confirm-msg" style="margin-bottom:14px">${esc(roomsText(b))} · now ${fmtDW(b.checkIn)} – ${fmtDW(b.checkOut)}</p>
      <form id="dates-form" data-form="dates" data-id="${b.id}" novalidate><div class="grid-2">
        <div class="field"><label for="md-in">Check-in date</label><input type="date" id="md-in" name="checkIn" value="${ci}" min="${t}"></div>
        <div class="field"><label for="md-out">Check-out date</label><input type="date" id="md-out" name="checkOut" value="${co}" min="${addDays(ci, 1)}"></div>
      </div></form><div id="md-preview"></div>`;
    const m = openModal({ title: 'Change Dates · ' + b.id, body, footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" form="dates-form" class="btn btn-primary">${icon('check')}Save New Dates</button>` });
    const fin = $('#md-in', m.el), fout = $('#md-out', m.el);
    const preview = () => {
      const a = fin.value, z = fout.value, el = $('#md-preview', m.el);
      if (validDate(a)) fout.min = addDays(a, 1);
      if (!validDate(a) || !validDate(z) || z <= a) { el.innerHTML = '<div class="callout callout-warn">' + icon('alert') + '<span>Check-out must be after check-in.</span></div>'; return; }
      const why = roomIds(b).map((id) => { const why1 = unavailableReason(roomById(id), a, z, 0, b.id); return why1 ? 'Room ' + esc(roomNo(id)) + ': ' + why1 : ''; }).find(Boolean) || '';
      const n = nightsBetween(a, z);
      el.innerHTML = why
        ? `<div class="callout callout-error">${icon('alert')}<span>${esc(roomsText(b))} is not free for these dates: ${why}. Choose other dates, or use <strong>Change Room</strong>.</span></div>`
        : `<div class="summary"><div class="summary-row"><span>Stay</span><strong>${plural(n, 'night')} × ${inr(nightly(b))}</strong></div><div class="summary-row total"><span>New total</span><strong>${inr(billTotal(b, n))}</strong></div></div><div class="callout mt-1">${icon('check')}<span>${esc(roomsText(b))} is available for these dates.</span></div>`;
    };
    fin.addEventListener('change', () => { if (validDate(fin.value) && (!validDate(fout.value) || fout.value <= fin.value)) fout.value = addDays(fin.value, nights(b)); preview(); });
    fout.addEventListener('change', preview);
    preview();
  }

  /* ---------- Change room ---------- */
  function openChangeRoom(id) {
    const b = bookingById(id);
    if (!b || !ACTIVE.includes(b.status)) return;
    const start = b.status === 'checked_in' ? today() : b.checkIn;
    const end = b.status === 'checked_in' ? effectiveEnd(b) : b.checkOut;
    const mine = roomIds(b);
    const rooms = sortedRooms().filter((r) => !mine.includes(r.id)).map((r) => ({ r, why: unavailableReason(r, start, end, 0, b.id) }));
    const ok = rooms.filter((x) => !x.why), no = rooms.filter((x) => x.why);
    const fromPick = lines(b).length > 1
      ? `<fieldset class="field"><legend>Which room do you want to change?</legend><div class="choice-grid cols-2">${lines(b).map((l, i) => `<label class="choice"><input type="radio" name="fromRoom" value="${esc(l.roomId)}"${i === 0 ? ' checked' : ''}><span>Room ${esc(roomNo(l.roomId))}<small>${inr(l.rate)}/night</small></span></label>`).join('')}</div></fieldset>`
      : `<input type="hidden" name="fromRoom" value="${esc(mine[0])}">`;
    const body = `<p class="confirm-msg" style="margin-bottom:14px">Move <strong>${esc(guestById(b.guestId).name)}</strong> from <strong>${esc(roomsText(b))}</strong> · ${fmtD(start)} – ${fmtD(end)}</p>
      <form id="room-change-form" data-form="change-room" data-id="${b.id}" novalidate>
      ${ok.length ? `${fromPick}<fieldset class="field"><legend>Choose the new room</legend><div class="choice-grid cols-2">${ok.map((x, i) => `<label class="choice"><input type="radio" name="roomId" value="${x.r.id}"${i === 0 ? ' checked' : ''}><span>Room ${esc(x.r.number)}<small>${esc(typeName(x.r))} · up to ${capacityOf(x.r)} · ${inr(x.r.rate)}/night</small></span></label>`).join('')}</div></fieldset>
        <fieldset class="field"><legend>Room price</legend><div class="choice-grid cols-2"><label class="choice"><input type="radio" name="rateMode" value="keep" checked><span>Keep current price<small>Same price per night as before</small></span></label><label class="choice"><input type="radio" name="rateMode" value="new"><span>Use new room's price<small>For the whole stay</small></span></label></div></fieldset>`
        : emptyState('bed', 'No other room is free', 'No other room is available for these dates.')}
      </form>
      ${no.length ? `<details class="unavail"><summary>${plural(no.length, 'room')} not available</summary><ul>${no.map((x) => `<li><b>Room ${esc(x.r.number)}</b><span>${x.why}</span></li>`).join('')}</ul></details>` : ''}`;
    openModal({ title: 'Change Room · ' + b.id, body, footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>` + (ok.length ? `<button type="submit" form="room-change-form" class="btn btn-primary">${icon('swap')}Move Guest</button>` : '') });
  }

  /* ---------- Cancel booking ---------- */
  async function openCancel(id) {
    const b = bookingById(id);
    if (!b || !(b.status === 'pending' || b.status === 'confirmed')) return;
    if (!can('cancelBookings')) { toast('You do not have permission to cancel bookings. Please ask the owner.', 'error'); return; }
    const g = guestById(b.guestId), c = computeCancellation(b), p = paid(b);
    const canWaive = can('waiveCharges') && c.charge > 0;
    const hrs = c.hoursLeft >= 0 ? (c.hoursLeft >= 48 ? Math.floor(c.hoursLeft / 24) + ' days' : Math.max(0, Math.floor(c.hoursLeft)) + ' hours') + ' before check-in' : 'Check-in time has passed';
    const result = (waive) => {
      const charge = waive ? 0 : c.charge, diff = charge - p;
      return `<div class="summary"><div class="summary-row"><span>Cancelling</span><strong>${hrs}</strong></div>
        <div class="summary-row"><span>Charge</span><strong>${waive ? 'Waived' : c.percent + '% ' + basisLabel(c.basis) + ' = ' + inr(c.charge)}</strong></div>
        <div class="summary-row"><span>Already paid</span><strong>${inr(p)}</strong></div>
        <div class="summary-row total"><span>${diff < 0 ? 'Refund to guest' : diff > 0 ? 'Guest still owes' : 'To settle'}</span><strong class="${diff < 0 ? 't-amber' : diff > 0 ? 't-red' : ''}">${inr(Math.abs(diff))}</strong></div></div>`;
    };
    const extra = `<div class="mt-2"><div class="label" style="margin-bottom:6px">Cancellation policy</div>${policyListHtml(c)}</div>
      <div class="mt-2" id="cx-result">${result(false)}</div>
      ${canWaive ? '<label class="check mt-1"><input type="checkbox" name="waive"><span>Waive the cancellation charge</span></label>' : ''}
      <div class="field mt-2"><label for="cx-reason">Reason</label><select id="cx-reason" name="reason"><option>Guest request</option><option>Change of travel plans</option><option>Guest did not arrive (no-show)</option><option>Booked by mistake</option><option>Other</option></select></div>`;
    const d = await confirmDialog({
      title: 'Cancel booking ' + b.id + '?', size: 'md',
      message: `<strong>${esc(g.name)}</strong> · ${esc(roomsText(b))} · ${fmtD(b.checkIn)} – ${fmtD(b.checkOut)}. The room will be released for these dates.`,
      extra, confirmText: 'Cancel Booking', cancelText: 'Keep Booking', danger: true,
      onMount: (el) => { const cb = $('[name="waive"]', el); if (cb) cb.addEventListener('change', () => { $('#cx-result', el).innerHTML = result(cb.checked); }); }
    });
    if (!d) return;
    const b2 = bookingById(id);
    if (!b2 || !(b2.status === 'pending' || b2.status === 'confirmed')) return;
    const waived = !!d.waive && canWaive;
    b2.status = 'cancelled';
    b2.cancel = { on: today(), at: nowStamp(), charge: waived ? 0 : c.charge, percent: waived ? 0 : c.percent, label: c.label, basis: c.basis, reason: d.reason || '', waived };
    addLog(b2, 'Booking cancelled · ' + (waived ? 'charge waived' : 'charge ' + inr(c.charge)) + (d.reason ? ' · ' + d.reason : ''));
    save(); refresh();
    const bal = balance(b2);
    toast(`Booking ${b2.id} cancelled. ${esc(roomsText(b2))} is free again for ${fmtD(b2.checkIn)} – ${fmtD(b2.checkOut)}.` + (bal < 0 ? ` Refund due: ${inr(-bal)}.` : bal > 0 ? ` Guest owes ${inr(bal)}.` : ''));
  }

  /* ---------- Check in / Check out ---------- */
  function doCheckIn(id) {
    const b = bookingById(id);
    if (!b || !(b.status === 'pending' || b.status === 'confirmed')) return;
    const t = today(), g = guestById(b.guestId);
    if (b.checkIn > t) { toast(`This booking starts on ${fmtDW(b.checkIn)}. To check in today, change the booking dates first.`, 'error'); return; }
    if (b.checkOut <= t) { toast('The stay dates for this booking have passed. Change the dates before checking in.', 'error'); return; }
    const badRoom = roomIds(b).map(roomById).find((r) => !r || r.maintenance);
    if (badRoom !== undefined) { toast(`Room ${esc(badRoom ? badRoom.number : '?')} is under maintenance. Use Change Room before check-in.`, 'error'); return; }
    for (const id of roomIds(b)) {
      const occ = db.bookings.find((x) => hasRoom(x, id) && x.status === 'checked_in' && x.id !== b.id);
      if (occ) { toast(`Room ${esc(roomNo(id))} still has ${esc(guestById(occ.guestId).name)} checked in. Check them out first, or change the room.`, 'error'); return; }
    }
    if (b.status === 'pending') addLog(b, 'Booking confirmed at check-in');
    b.status = 'checked_in';
    b.checkedInAt = nowStamp();
    addLog(b, 'Guest checked in');
    save(); refresh();
    const bal = balance(b);
    toast(`${esc(g.name)} checked in to ${esc(roomsText(b))}.` + (bal > 0 ? ` Balance due: ${inr(bal)}.` : ''));
  }

  async function doCheckOut(id) {
    const b = bookingById(id);
    if (!b || b.status !== 'checked_in') return;
    const g = guestById(b.guestId), t = today();
    const actualOut = t > b.checkIn ? t : addDays(b.checkIn, 1);
    const diff = actualOut !== b.checkOut, early = actualOut < b.checkOut;
    const actualNights = nightsBetween(b.checkIn, actualOut);
    const adjTotal = billTotal(b, actualNights), curTotal = billTotal(b), p = paid(b);
    const moneyFor = (adjust) => {
      const tot = adjust ? adjTotal : curTotal, bal = tot - p;
      const cls = bal > 0 ? 'is-due' : bal < 0 ? 'is-refund' : 'is-clear';
      return {
        bal,
        html: `<div class="money"><div><span>Total</span><strong>${inr(tot)}</strong></div><div><span>Paid</span><strong>${inr(p)}</strong></div><div class="${cls}"><span>${bal < 0 ? 'Refund Due' : 'Balance'}</span><strong>${inr(Math.abs(bal))}</strong></div></div>` +
          (bal > 0 ? `<p class="small mt-1 t-red">${inr(bal)} is still unpaid. Receive it now, or check out and collect later. The balance stays on record.</p>` : bal < 0 ? `<p class="small mt-1 t-amber">Guest has paid ${inr(-bal)} more than the bill. Record a refund after check-out.</p>` : '<p class="small mt-1 t-green">Fully paid.</p>')
      };
    };
    let extra = '';
    if (diff) {
      extra += `<label class="check mt-2"><input type="checkbox" name="adjust"${early ? '' : ' checked'}><span>${early
        ? `Guest is leaving early (planned ${fmtD(b.checkOut)}). <strong>Bill only ${plural(actualNights, 'night')}</strong>: ${inr(adjTotal)} instead of ${inr(curTotal)}.`
        : `Guest stayed past the planned check-out (${fmtD(b.checkOut)}). <strong>Bill ${plural(actualNights, 'night')}</strong>: ${inr(adjTotal)} instead of ${inr(curTotal)}.`}</span></label>`;
    }
    extra += '<div class="mt-2" id="co-money"></div>';
    const r = await choiceDialog({
      title: 'Check out ' + esc(g.name) + '?', size: 'md',
      message: `<strong>${esc(roomsText(b))}</strong> · ${fmtD(b.checkIn)} – ${fmtD(actualOut)}`,
      extra,
      buttons: [
        { text: 'Go Back', value: null, cls: 'btn-ghost' },
        { text: icon('rupee') + 'Receive Payment First', value: 'pay', cls: 'btn-secondary' },
        { text: icon('logout') + 'Check Out', value: 'out', cls: 'btn-blue' }
      ],
      onMount: (el) => {
        const cb = $('[name="adjust"]', el);
        const upd = () => {
          const x = moneyFor(cb ? cb.checked : false);
          $('#co-money', el).innerHTML = x.html;
          $('[data-choice="1"]', el).style.display = x.bal > 0 ? '' : 'none';
          $('[data-choice="2"]', el).innerHTML = icon('logout') + (x.bal > 0 ? 'Check Out, Collect Later' : 'Check Out');
        };
        if (cb) cb.addEventListener('change', upd);
        upd();
      }
    });
    if (!r.value) return;
    const b2 = bookingById(id);
    if (!b2 || b2.status !== 'checked_in') return;
    if (diff && r.data.adjust) {
      const old = b2.checkOut;
      b2.checkOut = actualOut;
      addLog(b2, `Check-out date changed from ${fmtD(old)} to ${fmtD(actualOut)} (billed ${plural(actualNights, 'night')})`);
    }
    if (r.value === 'pay') { save(); refresh(); openPaymentModal(id, { onSaved: () => doCheckOut(id) }); return; }
    b2.status = 'checked_out';
    b2.checkedOutAt = nowStamp();
    const bal = balance(b2);
    addLog(b2, 'Guest checked out' + (bal > 0 ? ' · balance ' + inr(bal) + ' pending' : ''));
    save(); refresh();
    toast(`${esc(g.name)} checked out. ${esc(roomsText(b2))} is now available.` + (bal > 0 ? ` Balance ${inr(bal)} is saved as pending.` : bal < 0 ? ` Refund due: ${inr(-bal)}.` : ''));
  }

  async function markMaintenance(id) {
    const r = roomById(id);
    if (!r) return;
    if (!can('manageRooms')) { toast('Only the owner can change room status.', 'error'); return; }
    if (roomState(r).key === 'occupied') { toast(`Room ${esc(r.number)} has a guest staying. Check them out first.`, 'error'); return; }
    const upcoming = db.bookings.filter((b) => hasRoom(b, r.id) && (b.status === 'pending' || b.status === 'confirmed') && b.checkOut > today());
    const extra = `<div class="field mt-2"><label for="mt-note">Reason</label><input type="text" id="mt-note" name="note" maxlength="80" placeholder="E.g. plumbing work, painting"></div>` +
      (upcoming.length ? `<div class="callout callout-warn">${icon('alert')}<span>This room has ${plural(upcoming.length, 'upcoming booking')}. Use <strong>Change Room</strong> on ${upcoming.length === 1 ? 'that booking' : 'each booking'} to move the guest.</span></div>` : '');
    const d = await confirmDialog({ title: `Put Room ${esc(r.number)} under maintenance?`, message: 'The room will not be offered for new bookings until you mark it available again.', extra, confirmText: 'Mark Under Maintenance' });
    if (!d) return;
    r.maintenance = true;
    r.maintenanceNote = (d.note || '').trim() || 'Under maintenance';
    save(); refresh();
    toast(`Room ${esc(r.number)} is now under maintenance.`);
  }

  /* =====================================================================
     Booking wizard: 1 Dates → 2 Room → 3 Guest → 4 Confirm
     ===================================================================== */
  function openBookingWizard(opts) {
    opts = opts || {};
    const t = today();
    const preRoom = opts.roomId && roomById(opts.roomId) ? opts.roomId : null;
    const preGuest = opts.guestId && db.guests.some((g) => g.id === opts.guestId) ? opts.guestId : null;
    const w = {
      step: 1, type: opts.type === 'walkin' ? 'walkin' : 'advance',
      checkIn: t, checkOut: addDays(t, 1), adults: 1, kids: 0,
      sel: preRoom ? [{ roomId: preRoom, rate: roomById(preRoom).rate }] : [], preRoom, guestId: preGuest, guestMode: 'search', search: '',
      ng: { name: '', phone: '', city: '' }, notes: preGuest ? guestById(preGuest).preferences || '' : '',
      advance: '', method: 'Cash', status: 'confirmed',
      errors: {}, dirty: false, dupId: null
    };
    const MAX_PEOPLE = 40;
    const selIds = () => w.sel.map((l) => l.roomId);
    const selNightly = () => w.sel.reduce((sum, l) => sum + (toInt(l.rate) > 0 ? toInt(l.rate) : 0), 0);
    const m = openModal({
      title: '', size: 'lg',
      beforeClose: async () => {
        if (!w.dirty) return true;
        const r = await choiceDialog({ title: 'Discard this booking?', message: 'The details you entered have not been saved.', buttons: [{ text: 'Keep Editing', value: null, cls: 'btn-ghost' }, { text: 'Discard Booking', value: 'discard', cls: 'btn-danger' }] });
        return r.value === 'discard';
      }
    });
    const n = () => (validDate(w.checkIn) && validDate(w.checkOut) ? nightsBetween(w.checkIn, w.checkOut) : 0);

    function stepsHtml() {
      return '<div class="steps">' + ['Dates', 'Room', 'Guest', 'Confirm'].map((label, i) => {
        const k = i + 1;
        const cls = k < w.step ? 'done' : k === w.step ? 'current' : '';
        return k < w.step
          ? `<button type="button" class="step ${cls}" data-wact="goto" data-val="${k}"><span><b>${k}.</b> <span class="st-label">${label}</span></span></button>`
          : `<div class="step ${cls}"${k === w.step ? ' aria-current="step"' : ''}><span><b>${k}.</b> <span class="st-label">${label}</span></span></div>`;
      }).join('') + '</div>';
    }
    function s1() {
      const nn = n(), e = w.errors;
      const okDates = nn > 0 && w.checkIn >= t;
      const free = okDates ? db.rooms.filter((r) => !unavailableReason(r, w.checkIn, w.checkOut, 0)).length : 0;
      return `<div class="seg" role="group" aria-label="Booking type">
          <button type="button" class="seg-btn${w.type === 'advance' ? ' active' : ''}" data-wact="type" data-val="advance" aria-pressed="${w.type === 'advance'}">${icon('calendar')}<span><strong>Advance Booking</strong><small>Guest will arrive later</small></span></button>
          <button type="button" class="seg-btn${w.type === 'walkin' ? ' active' : ''}" data-wact="type" data-val="walkin" aria-pressed="${w.type === 'walkin'}">${icon('walk')}<span><strong>Walk-in Guest</strong><small>Guest is here now. Check in straight away.</small></span></button>
        </div>
        <div class="grid-2">
          <div class="field"><label for="wz-in">Check-in date</label><input type="date" id="wz-in" data-w="checkIn" value="${esc(w.checkIn)}" min="${t}"${w.type === 'walkin' ? ' disabled' : ''} class="${e.checkIn ? 'is-invalid' : ''}">${w.type === 'walkin' ? '<span class="hint">Walk-in guests check in today.</span>' : ''}${fieldError(e.checkIn)}</div>
          <div class="field"><label for="wz-out">Check-out date</label><input type="date" id="wz-out" data-w="checkOut" value="${esc(w.checkOut)}" min="${addDays(validDate(w.checkIn) ? w.checkIn : t, 1)}" class="${e.checkOut ? 'is-invalid' : ''}">${fieldError(e.checkOut)}</div>
        </div>
        <div class="quick-row"><span class="label">Stay:</span>${[1, 2, 3, 4, 7].map((k) => `<button type="button" class="chip${nn === k ? ' active' : ''}" data-wact="nights" data-val="${k}">${plural(k, 'night')}</button>`).join('')}</div>
        <div class="grid-2">
          <div class="field"><span class="label" id="wz-a-label">Adults</span><div class="counter" role="group" aria-labelledby="wz-a-label"><button type="button" data-wact="count" data-val="adults:-1" aria-label="Fewer adults">−</button><output aria-live="polite" id="wz-adults">${w.adults}</output><button type="button" data-wact="count" data-val="adults:1" aria-label="More adults">+</button></div></div>
          <div class="field"><span class="label" id="wz-k-label">Kids <span class="muted">(under 12)</span></span><div class="counter" role="group" aria-labelledby="wz-k-label"><button type="button" data-wact="count" data-val="kids:-1" aria-label="Fewer kids">−</button><output aria-live="polite" id="wz-kids">${w.kids}</output><button type="button" data-wact="count" data-val="kids:1" aria-label="More kids">+</button></div></div>
        </div>${fieldError(e.guests)}
        ${okDates ? `<div class="callout">${icon('info')}<span><strong>${plural(nn, 'night')}</strong> · ${fmtDW(w.checkIn)} to ${fmtDW(w.checkOut)} · <strong>${plural(free, 'room')}</strong> available</span></div>` : ''}`;
    }
    function s2() {
      const nn = n();
      const rooms = sortedRooms().map((r) => ({ r, why: unavailableReason(r, w.checkIn, w.checkOut, 0) }));
      const ok = rooms.filter((x) => !x.why), no = rooms.filter((x) => x.why);
      let note = '';
      const pre = w.preRoom && no.find((x) => x.r.id === w.preRoom);
      if (pre) note = `<div class="callout callout-warn" style="margin-bottom:12px">${icon('alert')}<span>Room ${esc(pre.r.number)} is not available for these dates (${pre.why}). Please choose another room.</span></div>`;
      w.sel = w.sel.filter((l) => ok.some((x) => x.r.id === l.roomId));
      const cap = capacityOfIds(selIds()), need = partySize(w);
      const selBar = w.sel.length
        ? `<div class="callout${cap < need ? ' callout-warn' : ''}" style="margin-bottom:12px">${icon(cap < need ? 'alert' : 'check')}<span><strong>Selected: ${w.sel.length > 1 ? 'Rooms' : 'Room'} ${w.sel.map((l) => esc(roomNo(l.roomId))).join(', ')}</strong> · fits ${plural(cap, 'person', 'people')} · ${inr(selNightly())}/night${cap < need ? `<br>You have ${partyText(w)}. Tap another room to add it.` : ''}</span></div>`
        : `<p class="small muted" style="margin-bottom:10px">Tap one or more rooms. All rooms in one booking share the same dates. If rooms are needed for different dates, make a separate booking for each.</p>`;
      return `<p class="muted" style="margin-bottom:12px">${fmtDW(w.checkIn)} → ${fmtDW(w.checkOut)} · ${plural(nn, 'night')} · ${partyText(w)} <button type="button" class="link-btn" data-wact="goto" data-val="1">Change</button></p>` +
        note + selBar + (w.errors.room ? '<div style="margin-bottom:10px">' + fieldError(w.errors.room) + '</div>' : '') +
        (ok.length ? '<div class="room-options">' + ok.map(({ r }) => `<button type="button" class="room-option${selIds().includes(r.id) ? ' selected' : ''}" data-wact="room" data-val="${r.id}" aria-pressed="${selIds().includes(r.id)}"><span class="ro-top"><span class="ro-no">${esc(r.number)}</span>${selIds().includes(r.id) ? '<span class="status status-reserved">' + icon('check') + 'Selected</span>' : statusPill('available')}</span><span class="ro-type">${esc(typeName(r))}</span><span class="ro-meta">Up to ${plural(capacityOf(r), 'guest')}${r.notes ? ' · ' + esc(r.notes) : ''}</span><span class="ro-price">${inr(r.rate)} <small>/ night · ${inr(r.rate * nn)} total</small></span></button>`).join('') + '</div>'
          : emptyState('bed', 'No rooms free for these dates', 'Try different dates or fewer guests.', '<button type="button" class="btn btn-secondary" data-wact="goto" data-val="1">Change Dates</button>')) +
        (no.length ? `<details class="unavail"><summary>${plural(no.length, 'room')} not available for these dates</summary><ul>${no.map((x) => `<li><b>Room ${esc(x.r.number)}</b><span>${x.why}</span></li>`).join('')}</ul></details>` : '');
    }
    function guestResults() {
      const q = w.search.trim().toLowerCase();
      const qd = q.replace(/\D/g, '');
      let list;
      if (!q) {
        const lastStay = (g) => db.bookings.filter((b) => b.guestId === g.id).reduce((mx, b) => (b.checkIn > mx ? b.checkIn : mx), '');
        list = db.guests.slice().sort((a, b) => lastStay(b).localeCompare(lastStay(a))).slice(0, 5);
      } else {
        list = db.guests.filter((g) => g.name.toLowerCase().includes(q) || (qd.length >= 3 && g.phone.includes(qd))).slice(0, 6);
      }
      if (!list.length) return `<div class="empty-sm">No guest found for “${esc(w.search)}”.<button type="button" class="btn btn-sm btn-primary" data-wact="new-from-search">${icon('userplus')}Add as New Guest</button></div>`;
      return (q ? '' : '<div class="small muted" style="margin-bottom:6px">Recent guests</div>') + list.map((g) => {
        const stays = db.bookings.filter((b) => b.guestId === g.id && b.status !== 'cancelled').length;
        return `<button type="button" class="guest-option" data-wact="guest-pick" data-val="${g.id}"><span class="avatar">${initials(g.name)}</span><span><strong>${esc(g.name)}</strong><small>${phoneFmt(g.phone)}${g.city ? ' · ' + esc(g.city) : ''}</small></span><span class="go-meta">${plural(stays, 'stay')}</span></button>`;
      }).join('');
    }
    function s3() {
      const e = w.errors;
      let html = '';
      if (w.guestId) {
        const g = guestById(w.guestId);
        const stays = db.bookings.filter((b) => b.guestId === g.id && b.status !== 'cancelled').length;
        html += `<div class="selected-guest"><span class="avatar">${initials(g.name)}</span><div class="sg-main"><strong>${esc(g.name)}</strong><small>${phoneFmt(g.phone)}${g.city ? ' · ' + esc(g.city) : ''} · ${plural(stays, 'previous stay')}</small></div><button type="button" class="btn btn-sm btn-secondary" data-wact="guest-clear">Change Guest</button></div>`;
      } else {
        html += `<div class="tabs-inline" role="tablist"><button type="button" role="tab" class="${w.guestMode === 'search' ? 'active' : ''}" aria-selected="${w.guestMode === 'search'}" data-wact="guest-mode" data-val="search">Existing Guest</button><button type="button" role="tab" class="${w.guestMode === 'new' ? 'active' : ''}" aria-selected="${w.guestMode === 'new'}" data-wact="guest-mode" data-val="new">+ New Guest</button></div>`;
        if (w.guestMode === 'search') {
          html += `<div class="field search" style="margin-bottom:10px"><label for="wz-search" class="sr-only">Search guest by name or mobile</label>${icon('search')}<input type="search" id="wz-search" data-w="search" data-autofocus value="${esc(w.search)}" placeholder="Type guest name or mobile number" autocomplete="off" class="${e.guest ? 'is-invalid' : ''}"></div>${fieldError(e.guest)}<div id="wz-results">${guestResults()}</div>`;
        } else {
          html += `<div class="grid-2">
            <div class="field"><label for="wz-ng-name">Full name <span class="req">*</span></label><input type="text" id="wz-ng-name" data-w="ng-name" data-autofocus value="${esc(w.ng.name)}" maxlength="60" autocomplete="off" class="${e.ngName ? 'is-invalid' : ''}">${fieldError(e.ngName)}</div>
            <div class="field"><label for="wz-ng-phone">Mobile number <span class="req">*</span></label><input type="tel" id="wz-ng-phone" data-w="ng-phone" value="${esc(w.ng.phone)}" inputmode="numeric" maxlength="14" placeholder="10-digit mobile" class="${e.ngPhone ? 'is-invalid' : ''}">${fieldError(e.ngPhone)}${w.dupId ? `<button type="button" class="btn btn-sm btn-secondary" data-wact="guest-pick" data-val="${w.dupId}">Use ${esc(guestById(w.dupId).name)}</button>` : ''}</div>
          </div>
          <div class="field"><label for="wz-ng-city">City <span class="muted">(optional)</span></label><input type="text" id="wz-ng-city" data-w="ng-city" value="${esc(w.ng.city)}" maxlength="40"></div>`;
        }
      }
      html += `<div class="field mt-1"><label for="wz-notes">Guest preferences / notes <span class="muted">(optional)</span></label><textarea id="wz-notes" data-w="notes" maxlength="300" placeholder="E.g. early check-in, extra bed, ground floor">${esc(w.notes)}</textarea></div>`;
      return html;
    }
    function moneyPreview() {
      const nn = n();
      const tot = selNightly() * nn;
      const adv = toInt(w.advance) > 0 ? toInt(w.advance) : 0;
      const bal = tot - adv;
      return `<div class="money"><div><span>Total (${plural(nn, 'night')})</span><strong>${inr(tot)}</strong></div><div><span>Paying now</span><strong>${inr(adv)}</strong></div><div class="${bal > 0 ? 'is-due' : 'is-clear'}"><span>Balance${w.type === 'walkin' ? '' : ' later'}</span><strong>${inr(Math.max(0, bal))}</strong></div></div>`;
    }
    function s4() {
      const e = w.errors, P = db.settings.property;
      const g = w.guestId ? guestById(w.guestId) : { name: w.ng.name.trim(), phone: normPhone(w.ng.phone) };
      const canRate = can('editRates');
      return `<div class="summary">
          <div class="summary-row"><span>Guest</span><strong>${esc(g.name)}${w.guestId ? '' : ' <span class="badge badge-blue">New</span>'}<br><span class="muted small">${phoneFmt(g.phone)}</span></strong></div>
          <div class="summary-row"><span>${w.sel.length > 1 ? 'Rooms' : 'Room'}</span><strong>${w.sel.map((l) => { const r = roomById(l.roomId); return 'Room ' + esc(r.number) + ' · ' + esc(typeName(r)); }).join('<br>')}</strong></div>
          <div class="summary-row"><span>Check-in</span><strong>${fmtDW(w.checkIn)}${w.type === 'walkin' ? ' (now)' : ', from ' + fmtTime(P.checkInTime)}</strong></div>
          <div class="summary-row"><span>Check-out</span><strong>${fmtDW(w.checkOut)}, by ${fmtTime(P.checkOutTime)}</strong></div>
          <div class="summary-row"><span>Guests</span><strong>${partyText(w)}</strong></div>
        </div>
        <div class="grid-2">
          <div>${w.sel.map((l, i) => { const r = roomById(l.roomId); const bad = e.rate && !(toInt(l.rate) > 0); return `<div class="field"><label for="wz-rate-${i}">Room ${esc(r.number)}: price per night</label><div class="input-money"><input type="number" id="wz-rate-${i}" data-w="rate" data-room-id="${esc(l.roomId)}" value="${esc(l.rate)}" min="1" inputmode="numeric"${canRate ? '' : ' readonly'} class="${bad ? 'is-invalid' : ''}"></div><span class="hint">${canRate ? 'Standard price: ' + inr(r.rate) : 'Only the owner can change the price.'}</span>${bad ? fieldError(e.rate) : ''}</div>`; }).join('')}</div>
          <div class="field"><label for="wz-adv">${w.type === 'walkin' ? 'Payment received now' : 'Advance payment'}</label><div class="input-money"><input type="number" id="wz-adv" data-w="advance" value="${esc(w.advance)}" min="0" inputmode="numeric" placeholder="0" class="${e.advance ? 'is-invalid' : ''}"></div>
            <div class="quick-row" style="margin:2px 0 0"><button type="button" class="chip" data-wact="adv" data-val="none">None</button><button type="button" class="chip" data-wact="adv" data-val="night">1 night</button><button type="button" class="chip" data-wact="adv" data-val="full">Full amount</button></div>${fieldError(e.advance)}</div>
        </div>
        <fieldset class="field"><legend>Payment method</legend>${methodChoices('wz-method', w.method)}</fieldset>
        ${w.type === 'advance' ? `<fieldset class="field"><legend>Booking status</legend><div class="choice-grid cols-2"><label class="choice"><input type="radio" name="wz-status" value="confirmed"${w.status === 'confirmed' ? ' checked' : ''}><span>Confirmed<small>Guest has confirmed</small></span></label><label class="choice"><input type="radio" name="wz-status" value="pending"${w.status === 'pending' ? ' checked' : ''}><span>Pending<small>Hold the room, confirm later</small></span></label></div></fieldset>` : ''}
        <div id="wz-money">${moneyPreview()}</div>`;
    }
    function footHtml() {
      const back = w.step > 1
        ? `<button type="button" class="btn btn-ghost spacer" data-wact="back">${icon('back')}Back</button>`
        : '<button type="button" class="btn btn-ghost spacer" data-close>Cancel</button>';
      const next = w.step < 4
        ? `<button type="button" class="btn btn-primary btn-lg" data-wact="next">Next: ${['', 'Choose Rooms', 'Guest Details', 'Review &amp; Pay'][w.step]}${w.step === 2 && w.sel.length ? ' (' + plural(w.sel.length, 'room') + ')' : ''}${icon('arrow')}</button>`
        : `<button type="button" class="btn btn-primary btn-lg" data-wact="save">${icon('check')}${w.type === 'walkin' ? 'Book &amp; Check In' : w.status === 'pending' ? 'Save Booking' : 'Confirm Booking'}</button>`;
      return back + next;
    }
    function render() {
      m.titleEl.textContent = w.type === 'walkin' ? 'Walk-in Guest' : 'Book a Room';
      m.body.innerHTML = stepsHtml() + [s1, s2, s3, s4][w.step - 1]();
      m.foot.innerHTML = footHtml();
      m.body.scrollTop = 0;
      const inv = $('.is-invalid', m.body);
      if (inv) inv.focus();
      else if (window.matchMedia('(min-width: 641px)').matches) { const af = $('[data-autofocus]', m.body); if (af) af.focus(); }
    }
    function validate(step) {
      const e = {}, nn = n();
      if (step === 1) {
        if (!validDate(w.checkIn)) e.checkIn = 'Choose a check-in date.';
        else if (w.checkIn < t) e.checkIn = 'Check-in date cannot be in the past.';
        if (!validDate(w.checkOut)) e.checkOut = 'Choose a check-out date.';
        else if (validDate(w.checkIn) && w.checkOut <= w.checkIn) e.checkOut = 'Check-out must be at least one day after check-in.';
        else if (nn > 60) e.checkOut = 'A booking can be up to 60 nights.';
      }
      if (step === 2) {
        if (!w.sel.length) e.room = 'Choose at least one room to continue.';
        else {
          const gone = w.sel.find((l) => unavailableReason(roomById(l.roomId), w.checkIn, w.checkOut, 0));
          if (gone) { e.room = 'Room ' + esc(roomNo(gone.roomId)) + ' is no longer available: ' + unavailableReason(roomById(gone.roomId), w.checkIn, w.checkOut, 0) + '.'; w.sel = w.sel.filter((l) => l !== gone); }
          else if (capacityOfIds(selIds()) < partySize(w)) e.room = 'The selected rooms fit only ' + plural(capacityOfIds(selIds()), 'person', 'people') + '. You have ' + partyText(w) + '. Add another room.';
        }
      }
      if (step === 3 && !w.guestId) {
        w.dupId = null;
        if (w.guestMode === 'search') e.guest = 'Select a guest from the list, or choose “+ New Guest”.';
        else {
          if (w.ng.name.trim().length < 2) e.ngName = 'Enter the guest’s full name.';
          const ph = normPhone(w.ng.phone);
          if (!/^[6-9]\d{9}$/.test(ph)) e.ngPhone = 'Enter a valid 10-digit mobile number.';
          else {
            const dup = db.guests.find((g) => g.phone === ph);
            if (dup) { e.ngPhone = 'This number already belongs to ' + esc(dup.name) + '.'; w.dupId = dup.id; }
          }
        }
      }
      if (step === 4) {
        const rate = w.sel.every((l) => toInt(l.rate) > 0) ? selNightly() : 0;
        if (!(rate > 0)) e.rate = 'Enter a price of at least ₹1.';
        const advRaw = String(w.advance).trim();
        const adv = advRaw === '' ? 0 : toInt(advRaw);
        if (isNaN(adv) || adv < 0) e.advance = 'Enter the amount in whole rupees.';
        else if (rate > 0 && adv > rate * nn) e.advance = 'Payment cannot be more than the total of ' + inr(rate * nn) + '.';
      }
      w.errors = e;
      return !Object.keys(e).length;
    }
    function next() {
      if (!validate(w.step)) { render(); return; }
      w.step += 1;
      render();
    }
    function submitBooking() {
      for (let s = 1; s <= 4; s++) { if (!validate(s)) { w.step = s; render(); toast('Please check the highlighted details.', 'error'); return; } }
      let gid = w.guestId;
      if (!gid) {
        db.counters.guest += 1;
        gid = 'g' + db.counters.guest;
        db.guests.push({ id: gid, name: w.ng.name.trim(), phone: normPhone(w.ng.phone), city: w.ng.city.trim(), preferences: '' });
      }
      const id = nextBookingId(), adv = toInt(w.advance) > 0 ? toInt(w.advance) : 0;
      const b = {
        id, guestId: gid, rooms: w.sel.map((l) => ({ roomId: l.roomId, rate: toInt(l.rate) })), checkIn: w.checkIn, checkOut: w.checkOut, adults: w.adults, kids: w.kids,
        status: w.type === 'walkin' ? 'checked_in' : w.status, source: w.type, notes: w.notes.trim(),
        createdAt: nowStamp(), payments: [], log: []
      };
      addLog(b, w.type === 'walkin' ? 'Walk-in booking created' : 'Booking created (' + (w.status === 'pending' ? 'pending confirmation' : 'confirmed') + ')');
      if (w.type === 'walkin') { b.checkedInAt = nowStamp(); addLog(b, 'Guest checked in'); }
      if (adv > 0) {
        b.payments.push({ id: 'p' + Date.now().toString(36), date: t, amount: adv, method: w.method, note: w.type === 'walkin' ? 'Paid at check-in' : 'Advance', by: currentUser().name });
        addLog(b, 'Payment received ' + inr(adv) + ' (' + w.method + ')');
      }
      db.bookings.push(b);
      save();
      closeModal(m, true);
      go('booking/' + id);
      const g = guestById(gid);
      toast(w.type === 'walkin'
        ? `${esc(g.name)} is checked in to ${esc(roomsText(b))}. Booking ${id} created.`
        : `Booking ${id} ${b.status === 'pending' ? 'saved as pending' : 'confirmed'} for ${esc(g.name)}, ${esc(roomsText(b))}.`);
    }

    m.el.addEventListener('click', (e) => {
      const a = e.target.closest('[data-wact]');
      if (!a || !m.el.contains(a)) return;
      e.preventDefault();
      const v = a.dataset.val;
      switch (a.dataset.wact) {
        case 'type':
          if (w.type !== v) w.dirty = true;
          w.type = v;
          if (v === 'walkin') { const nn = Math.max(1, n()); w.checkIn = t; w.checkOut = addDays(t, nn); }
          w.errors = {}; render(); break;
        case 'nights': w.checkOut = addDays(validDate(w.checkIn) ? w.checkIn : t, +v); w.dirty = true; w.errors = {}; render(); break;
        case 'count': {
          const parts = v.split(':'), key = parts[0], step = +parts[1];
          const nextVal = w[key] + step;
          if (nextVal < (key === 'adults' ? 1 : 0)) break;
          if (step > 0 && partySize(w) >= MAX_PEOPLE) break;
          w[key] = nextVal; w.dirty = true; render(); break;
        }
        case 'room': {
          const r = roomById(v);
          if (selIds().includes(v)) w.sel = w.sel.filter((l) => l.roomId !== v);
          else { w.sel.push({ roomId: v, rate: r.rate }); w.sel.sort((a, c) => byRoomNo(roomNo(a.roomId), roomNo(c.roomId))); }
          w.dirty = true; w.errors = {};
          const keep = m.body.scrollTop; render(); m.body.scrollTop = keep; break;
        }
        case 'next': next(); break;
        case 'back': w.errors = {}; w.step -= 1; render(); break;
        case 'goto': w.errors = {}; w.step = Math.min(w.step, +v); render(); break;
        case 'guest-mode': w.guestMode = v; w.errors = {}; render(); break;
        case 'guest-pick': {
          w.guestId = v; w.errors = {}; w.dupId = null; w.dirty = true;
          const g = guestById(v);
          if (!w.notes && g.preferences) w.notes = g.preferences;
          render(); break;
        }
        case 'guest-clear': w.guestId = null; w.guestMode = 'search'; render(); break;
        case 'new-from-search': {
          const s = w.search.trim();
          w.guestMode = 'new';
          if (/^[\d\s+-]+$/.test(s)) w.ng.phone = s; else w.ng.name = s;
          w.errors = {}; render(); break;
        }
        case 'adv': {
          const rate = selNightly();
          w.advance = v === 'full' ? String(rate * n()) : v === 'night' ? String(rate) : '';
          w.dirty = true;
          const inp = $('#wz-adv', m.el); if (inp) inp.value = w.advance;
          $('#wz-money', m.el).innerHTML = moneyPreview();
          break;
        }
        case 'save': submitBooking(); break;
      }
    });
    m.el.addEventListener('input', (e) => {
      const f = e.target.dataset.w;
      if (!f) return;
      const val = e.target.value;
      if (f !== 'search') w.dirty = true;
      switch (f) {
        case 'search': w.search = val; $('#wz-results', m.el).innerHTML = guestResults(); break;
        case 'ng-name': w.ng.name = val; break;
        case 'ng-phone': w.ng.phone = val; break;
        case 'ng-city': w.ng.city = val; break;
        case 'notes': w.notes = val; break;
        case 'rate': { const l = w.sel.find((x) => x.roomId === e.target.dataset.roomId); if (l) l.rate = val; $('#wz-money', m.el).innerHTML = moneyPreview(); break; }
        case 'advance': w.advance = val; $('#wz-money', m.el).innerHTML = moneyPreview(); break;
      }
    });
    m.el.addEventListener('change', (e) => {
      const el = e.target, f = el.dataset.w;
      if (f === 'checkIn') {
        const keep = Math.max(1, n());
        w.checkIn = el.value; w.dirty = true;
        if (validDate(w.checkIn) && (!validDate(w.checkOut) || w.checkOut <= w.checkIn)) w.checkOut = addDays(w.checkIn, keep);
        w.errors = {}; render();
      } else if (f === 'checkOut') {
        w.checkOut = el.value; w.dirty = true; w.errors = {}; render();
      } else if (el.name === 'wz-method') {
        w.method = el.value; w.dirty = true;
      } else if (el.name === 'wz-status') {
        w.status = el.value; w.dirty = true; m.foot.innerHTML = footHtml();
      }
    });
    m.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.type === 'radio') return;
      if (e.target.dataset.w === 'search') {
        const first = $('#wz-results [data-wact="guest-pick"]', m.el);
        if (first) { e.preventDefault(); first.click(); }
        return;
      }
      e.preventDefault();
      if (w.step < 4) next(); else submitBooking();
    });
    render();
  }

  /* =====================================================================
     Form submit handlers (values stay in the form when validation fails)
     ===================================================================== */
  function modalOf(el) { return modalStack.find((m) => m.el.contains(el)); }
  function markInvalid(el, msg) {
    el.classList.add('is-invalid');
    el.setAttribute('aria-invalid', 'true');
    (el.closest('.field') || el.parentElement).insertAdjacentHTML('beforeend', fieldError(msg));
  }
  function fail(form, name, msg) { setError(form, name, msg); focusFirstError(form); }

  const FORMS = {
    payment(f) {
      const b = bookingById(f.dataset.id);
      if (!b) return;
      const bal = balance(b), refund = bal < 0, max = Math.abs(bal);
      const d = collect(f), amt = toInt(d.amount);
      if (bal === 0) { toast('This booking is already fully paid.', 'info'); closeModal(modalOf(f), true); return; }
      if (!(amt > 0)) return fail(f, 'amount', 'Enter an amount in whole rupees, more than ₹0.');
      if (amt > max) return fail(f, 'amount', refund ? 'Refund cannot be more than ' + inr(max) + '.' : 'This is more than the balance of ' + inr(max) + '.');
      if (!d.method) return toast('Choose a payment method.', 'error');
      if (!validDate(d.date) || d.date > today()) return fail(f, 'date', 'Choose today or an earlier date.');
      b.payments.push({ id: 'p' + Date.now().toString(36), date: d.date, amount: refund ? -amt : amt, method: d.method, note: (d.note || '').trim(), by: currentUser().name });
      addLog(b, (refund ? 'Refund paid ' : 'Payment received ') + inr(amt) + ' (' + d.method + ')');
      save();
      const m = modalOf(f);
      const after = m && m.payOpts && m.payOpts.onSaved;
      closeModal(m, true);
      refresh();
      const nb = balance(b);
      toast(refund ? `Refund of ${inr(amt)} recorded.` : `${inr(amt)} received from ${esc(guestById(b.guestId).name)}. ` + (nb > 0 ? `Balance ${inr(nb)}.` : 'Fully paid.'));
      if (after) after();
    },
    room(f) {
      const d = collect(f), id = f.dataset.id;
      const num = (d.number || '').trim().toUpperCase();
      const rate = toInt(d.rate);
      if (!/^[A-Z0-9-]{1,6}$/.test(num)) return fail(f, 'number', 'Enter a room number using letters or digits (up to 6).');
      if (db.rooms.some((r) => r.number.toUpperCase() === num && r.id !== id)) return fail(f, 'number', 'Room ' + esc(num) + ' already exists.');
      if (!(rate > 0)) return fail(f, 'rate', 'Enter a price of at least ₹1.');
      if (!typeById(d.typeId)) return fail(f, 'typeId', 'Choose a room type.');
      if (id) {
        const r = roomById(id);
        Object.assign(r, { number: num, typeId: d.typeId, rate, floor: d.floor, notes: (d.notes || '').trim() });
        toast('Room ' + esc(num) + ' updated.');
      } else {
        db.rooms.push({ id: 'r' + Date.now().toString(36), number: num, typeId: d.typeId, rate, floor: d.floor, maintenance: false, maintenanceNote: '', notes: (d.notes || '').trim() });
        toast('Room ' + esc(num) + ' added. It is now available for booking.');
      }
      save(); closeModal(modalOf(f), true); refresh();
    },
    guest(f) {
      const d = collect(f), id = f.dataset.id;
      const name = (d.name || '').trim(), ph = normPhone(d.phone);
      let bad = false;
      if (name.length < 2) { setError(f, 'name', 'Enter the guest’s full name.'); bad = true; }
      if (!/^[6-9]\d{9}$/.test(ph)) { setError(f, 'phone', 'Enter a valid 10-digit mobile number.'); bad = true; }
      else {
        const dup = db.guests.find((g) => g.phone === ph && g.id !== id);
        if (dup) { setError(f, 'phone', 'This number already belongs to ' + esc(dup.name) + '.'); bad = true; }
      }
      if (bad) { focusFirstError(f); return; }
      if (id) {
        Object.assign(db.guests.find((g) => g.id === id), { name, phone: ph, city: (d.city || '').trim(), preferences: (d.preferences || '').trim() });
        toast('Guest details saved.');
      } else {
        db.counters.guest += 1;
        db.guests.push({ id: 'g' + db.counters.guest, name, phone: ph, city: (d.city || '').trim(), preferences: (d.preferences || '').trim() });
        toast(esc(name) + ' added to guests.');
      }
      save(); closeModal(modalOf(f), true); refresh();
    },
    user(f) {
      const d = collect(f), id = f.dataset.id;
      const name = (d.name || '').trim(), ph = normPhone(d.phone);
      if (name.length < 2) return fail(f, 'name', 'Enter a name.');
      if (ph && !/^[6-9]\d{9}$/.test(ph)) return fail(f, 'phone', 'Enter a valid 10-digit mobile number, or leave it empty.');
      if (id) {
        const u = db.users.find((x) => x.id === id);
        if (u.role === 'owner' && d.role !== 'owner' && db.users.filter((x) => x.role === 'owner').length === 1) return toast('There must be at least one owner.', 'error');
        Object.assign(u, { name, phone: ph, role: d.role });
      } else {
        db.counters.user += 1;
        db.users.push({ id: 'u' + db.counters.user, name, phone: ph, role: d.role || 'receptionist' });
      }
      save(); closeModal(modalOf(f), true); renderChrome(); refresh();
      toast('User saved.');
    },
    bill(f) {
      const b = bookingById(f.dataset.id);
      if (!b || b.status === 'cancelled') return;
      const x = readBillForm(f, b);
      if (x.errs.length) { x.errs.forEach((e) => markInvalid(e[0], e[1])); focusFirstError(f); return; }
      const before = total(b), changes = [];
      x.rooms.forEach((l) => {
        const old = lines(b).find((o) => o.roomId === l.roomId);
        if (old && old.rate !== l.rate) changes.push('Room ' + roomNo(l.roomId) + ' price ' + inr(old.rate) + ' → ' + inr(l.rate) + ' per night');
      });
      const oldExtras = b.extras || [];
      const extras = x.extras.map((e, i) => {
        const prev = oldExtras.find((o) => o.id && o.id === e.id);
        if (!prev) changes.push('Extra charge added: ' + e.label + ' ' + inr(e.amount));
        else if (prev.label !== e.label || prev.amount !== e.amount) changes.push('Extra charge changed: ' + e.label + ' ' + inr(e.amount));
        return prev ? Object.assign({}, prev, { label: e.label, amount: e.amount }) : { id: 'x' + Date.now().toString(36) + i, label: e.label, amount: e.amount, date: today(), by: currentUser().name };
      });
      oldExtras.forEach((o) => { if (!extras.some((e) => e.id === o.id)) changes.push('Extra charge removed: ' + o.label + ' ' + inr(o.amount)); });
      const od = b.discount, nd = x.discount;
      const same = (!od && !nd) || (od && nd && od.type === nd.type && od.value === nd.value && (od.reason || '') === (nd.reason || ''));
      if (!same) changes.push(nd ? 'Discount ' + discountLabel(nd) + (nd.reason ? ' (' + nd.reason + ')' : '') : 'Discount removed');
      if (!changes.length) { closeModal(modalOf(f), true); toast('No changes to the bill.', 'info'); return; }
      b.rooms = x.rooms; b.extras = extras; b.discount = nd;
      changes.forEach((c) => addLog(b, c));
      addLog(b, 'Bill changed from ' + inr(before) + ' to ' + inr(total(b)));
      save(); closeModal(modalOf(f), true); refresh();
      const bal = balance(b);
      toast('Bill updated to ' + inr(total(b)) + '. ' + (bal > 0 ? 'Balance ' + inr(bal) + '.' : bal < 0 ? 'Refund due ' + inr(-bal) + '.' : 'Fully paid.'));
    },
    'room-prices'(f) {
      let bad = false, changed = 0;
      const vals = $$('input[name="price"]', f).map((inp) => {
        const v = toInt(inp.value);
        if (!(v > 0 && v <= 100000)) { markInvalid(inp, 'Enter ₹1 to ₹1,00,000.'); bad = true; }
        return [inp.closest('tr').dataset.roomId, v];
      });
      if (bad) { focusFirstError(f); toast('Please fix the highlighted prices.', 'error'); return; }
      vals.forEach(([rid, v]) => { const r = roomById(rid); if (r && r.rate !== v) { r.rate = v; changed++; } });
      if (!changed) { toast('No prices were changed.', 'info'); f.dataset.dirty = ''; return; }
      save(); refresh();
      toast('Prices saved for ' + plural(changed, 'room') + '. New bookings will use these prices.');
    },
    party(f) {
      const b = bookingById(f.dataset.id);
      if (!b) return;
      const d = collect(f), a = toInt(d.adults), k = toInt(d.kids);
      if (!(a >= 1 && a <= 12)) return fail(f, 'adults', 'At least 1 adult.');
      if (!(k >= 0 && k <= 12)) return fail(f, 'kids', 'Enter 0 or more.');
      const cap = capacityOfIds(roomIds(b));
      if (a + k > cap) return fail(f, 'kids', esc(roomsText(b)) + ' fit' + (lines(b).length > 1 ? '' : 's') + ' only ' + plural(cap, 'person', 'people') + '. Use Change Room for a bigger room.');
      const old = partyText(b);
      b.adults = a; b.kids = k;
      addLog(b, 'Guests changed from ' + old + ' to ' + partyText(b));
      save(); closeModal(modalOf(f), true); refresh(); toast('Guests updated: ' + partyText(b) + '.');
    },
    notes(f) {
      const b = bookingById(f.dataset.id);
      if (!b) return;
      b.notes = (collect(f).notes || '').trim();
      addLog(b, 'Notes updated');
      save(); closeModal(modalOf(f), true); refresh(); toast('Notes saved.');
    },
    extend(f) {
      const b = bookingById(f.dataset.id);
      if (!b || b.status !== 'checked_in') return;
      const v = collect(f).checkOut, t = today();
      if (!validDate(v) || v <= b.checkOut || v <= t) return fail(f, 'checkOut', 'Choose a date after ' + fmtD(b.checkOut > t ? b.checkOut : t) + '.');
      const c = roomIds(b).map((id) => conflicts(id, b.checkOut, v, b.id)[0]).find(Boolean);
      if (c) return fail(f, 'checkOut', esc(roomsText(b)) + ' has a booking from ' + fmtD(c.checkIn) + '. Choose an earlier date or change the room.');
      const old = b.checkOut, extra = nightsBetween(old, v);
      b.checkOut = v;
      addLog(b, `Stay extended from ${fmtD(old)} to ${fmtD(v)} (+${plural(extra, 'night')})`);
      save(); closeModal(modalOf(f), true); refresh();
      toast(`Stay extended to ${fmtDW(v)}. New balance: ${inr(balance(b))}.`);
    },
    dates(f) {
      const b = bookingById(f.dataset.id);
      if (!b) return;
      const d = collect(f), t = today();
      if (!validDate(d.checkIn) || d.checkIn < t) return fail(f, 'checkIn', 'Check-in cannot be in the past.');
      if (!validDate(d.checkOut) || d.checkOut <= d.checkIn) return fail(f, 'checkOut', 'Check-out must be after check-in.');
      const why = roomIds(b).map((id) => { const why1 = unavailableReason(roomById(id), d.checkIn, d.checkOut, 0, b.id); return why1 ? 'Room ' + roomNo(id) + ': ' + why1 : ''; }).find(Boolean) || '';
      if (why) return fail(f, 'checkOut', 'Room not free for these dates: ' + why + '.');
      const old = fmtD(b.checkIn) + ' – ' + fmtD(b.checkOut);
      b.checkIn = d.checkIn; b.checkOut = d.checkOut;
      addLog(b, `Dates changed from ${old} to ${fmtD(b.checkIn)} – ${fmtD(b.checkOut)}`);
      save(); closeModal(modalOf(f), true); refresh();
      toast(`Dates updated: ${fmtDW(b.checkIn)} – ${fmtDW(b.checkOut)}. New total ${inr(total(b))}.`);
    },
    'change-room'(f) {
      const b = bookingById(f.dataset.id);
      if (!b) return;
      const d = collect(f), r = roomById(d.roomId);
      if (!r) return toast('Choose a room.', 'error');
      const start = b.status === 'checked_in' ? today() : b.checkIn;
      const end = b.status === 'checked_in' ? effectiveEnd(b) : b.checkOut;
      const line = lines(b).find((l) => l.roomId === d.fromRoom) || lines(b)[0];
      if (hasRoom(b, r.id)) return toast('Room ' + esc(r.number) + ' is already in this booking.', 'error');
      const why = unavailableReason(r, start, end, 0, b.id);
      if (why) return toast('Room ' + esc(r.number) + ' is no longer available: ' + why + '.', 'error');
      const newIds = roomIds(b).map((id) => (id === line.roomId ? r.id : id));
      const cap = capacityOfIds(newIds);
      if (cap < partySize(b)) return toast(`After this change the rooms fit only ${plural(cap, 'person', 'people')}, but the booking has ${partyText(b)}. Choose a bigger room.`, 'error');
      const from = roomNo(line.roomId);
      line.roomId = r.id;
      if (d.rateMode === 'new') line.rate = r.rate;
      b.rooms.sort((a, c) => byRoomNo(roomNo(a.roomId), roomNo(c.roomId)));
      addLog(b, `Moved from Room ${from} to Room ${r.number}` + (d.rateMode === 'new' ? ` · price ${inr(r.rate)}/night` : ''));
      save(); closeModal(modalOf(f), true); refresh();
      toast(`Guest moved to Room ${esc(r.number)}. Room ${esc(from)} is released.`);
    },
    property(f) {
      const d = collect(f);
      if (!(d.name || '').trim()) return fail(f, 'name', 'Enter the property name.');
      if (!/^\d{2}:\d{2}$/.test(d.checkInTime || '')) return fail(f, 'checkInTime', 'Enter a check-in time.');
      if (!/^\d{2}:\d{2}$/.test(d.checkOutTime || '')) return fail(f, 'checkOutTime', 'Enter a check-out time.');
      Object.assign(db.settings.property, { name: d.name.trim(), phone: (d.phone || '').trim(), address: (d.address || '').trim(), checkInTime: d.checkInTime, checkOutTime: d.checkOutTime });
      save(); renderChrome(); refresh(); toast('Property details saved.');
    },
    'room-types'(f) {
      const rows = $$('.type-row', f), out = [], names = new Set();
      let bad = false;
      if (!rows.length) return toast('Keep at least one room type.', 'error');
      rows.forEach((row, i) => {
        const nEl = $('[name="tname"]', row), rEl = $('[name="trate"]', row), cEl = $('[name="tcap"]', row);
        const name = nEl.value.trim(), rate = toInt(rEl.value), cap = toInt(cEl.value);
        if (!name) { markInvalid(nEl, 'Enter a name.'); bad = true; }
        else if (names.has(name.toLowerCase())) { markInvalid(nEl, 'This name is already used.'); bad = true; }
        names.add(name.toLowerCase());
        if (!(rate > 0)) { markInvalid(rEl, 'At least ₹1.'); bad = true; }
        if (!(cap >= 1 && cap <= 12)) { markInvalid(cEl, '1 to 12.'); bad = true; }
        out.push({ id: row.dataset.typeId || 'rt-' + Date.now().toString(36) + i, name, rate, capacity: cap });
      });
      if (bad) { focusFirstError(f); toast('Please fix the highlighted fields.', 'error'); return; }
      const keep = new Set(out.map((x) => x.id));
      if (db.settings.roomTypes.some((x) => !keep.has(x.id) && db.rooms.some((r) => r.typeId === x.id))) return toast('A removed room type is still used by rooms.', 'error');
      db.settings.roomTypes = out;
      save(); refresh(); toast('Room types and default rates saved.');
    },
    'cancel-policy'(f) {
      const rows = $$('.rule-row', f), out = [], seen = new Set();
      let bad = false;
      if (!rows.length) return toast('Add at least one rule.', 'error');
      rows.forEach((row) => {
        const hEl = $('[name="rhours"]', row), pEl = $('[name="rpercent"]', row);
        const h = toInt(hEl.value), p = toInt(pEl.value);
        if (!(h >= 0 && h <= 720)) { markInvalid(hEl, 'Enter 0 to 720 hours.'); bad = true; }
        else if (seen.has(h)) { markInvalid(hEl, 'Two rules use the same hours.'); bad = true; }
        seen.add(h);
        if (!(p >= 0 && p <= 100)) { markInvalid(pEl, 'Enter 0 to 100.'); bad = true; }
        out.push({ hours: h, percent: p });
      });
      const ns = toInt(collect(f).noShow);
      if (!(ns >= 0 && ns <= 100)) { setError(f, 'noShow', 'Enter 0 to 100.'); bad = true; }
      if (bad) { focusFirstError(f); toast('Please fix the highlighted fields.', 'error'); return; }
      db.settings.cancellation = { basis: collect(f).basis === 'total' ? 'total' : 'first_night', rules: out.sort((a, b) => b.hours - a.hours), noShowPercent: ns };
      save(); refresh(); toast('Cancellation policy saved. It applies to new cancellations.');
    }
  };

  /* =====================================================================
     Click actions
     ===================================================================== */
  async function guardUnsaved() {
    if (!$('#view form[data-dirty="1"]')) return true;
    const r = await choiceDialog({ title: 'Leave without saving?', message: 'You have changes on this page that are not saved yet.', buttons: [{ text: 'Stay Here', value: null, cls: 'btn-ghost' }, { text: 'Leave Without Saving', value: 'leave', cls: 'btn-danger' }] });
    return r.value === 'leave';
  }
  function resetUiState() {
    ui.bookings = { status: 'all', search: '', from: '', to: '' };
    ui.guests = { search: '' };
    ui.payments = { filter: 'due', search: '', date: today() };
    ui.dash = { date: today() };
  }

  const ACTIONS = {
    async nav(d) { if (!(await guardUnsaved())) return; closeAll(); go(d.href); },
    'new-booking': (d) => openBookingWizard({ type: d.type, roomId: d.room, guestId: d.guest }),
    'open-booking': (d) => { closeAll(); go('booking/' + encodeURIComponent(d.id)); },
    'open-room': (d) => openRoomDrawer(d.id),
    'open-guest': (d) => openGuestDrawer(d.id),
    'check-in': (d) => doCheckIn(d.id),
    'check-out': (d) => doCheckOut(d.id),
    'receive-payment': (d) => openPaymentModal(d.id),
    'payment-history': (d) => openPaymentHistory(d.id),
    'confirm-booking': (d) => {
      const b = bookingById(d.id);
      if (!b || b.status !== 'pending') return;
      b.status = 'confirmed'; addLog(b, 'Booking confirmed');
      save(); refresh(); toast(`Booking ${b.id} is confirmed.`);
    },
    'extend-stay': (d) => openExtend(d.id),
    'modify-dates': (d) => openModifyDates(d.id),
    'change-room': (d) => openChangeRoom(d.id),
    'cancel-booking': (d) => openCancel(d.id),
    'edit-notes': (d) => openNotesForm(d.id),
    'edit-party': (d) => openPartyForm(d.id),
    'room-filter': (d) => { setHashQuiet(d.val === 'all' ? 'rooms' : 'rooms?status=' + d.val); refresh(); },
    'bk-filter': (d) => { setHashQuiet(d.val === 'all' ? 'bookings' : 'bookings?filter=' + d.val); refresh(); },
    'bk-clear-dates': () => { ui.bookings.from = ''; ui.bookings.to = ''; refresh(); },
    'bk-clear-all': () => { ui.bookings.search = ''; ui.bookings.from = ''; ui.bookings.to = ''; setHashQuiet('bookings'); refresh(); },
    'pay-filter': (d) => { setHashQuiet('payments?filter=' + d.val); refresh(); },
    'pay-date-today': () => { ui.payments.date = today(); refresh(); const el = $('#pay-day'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    'dash-today': () => { ui.dash.date = today(); refresh(); },
    'add-room': () => openRoomForm(null),
    'edit-room': (d) => openRoomForm(d.id),
    'room-maintenance': (d) => markMaintenance(d.id),
    'room-available': (d) => {
      const r = roomById(d.id);
      if (!r || !can('manageRooms')) return;
      r.maintenance = false; r.maintenanceNote = '';
      save(); refresh(); toast(`Room ${esc(r.number)} is available for booking again.`);
    },
    'add-guest': () => openGuestForm(null),
    'edit-guest': (d) => openGuestForm(d.id),
    'switch-user': () => openSwitchUser(),
    'use-user': (d) => {
      const u = db.users.find((x) => x.id === d.id);
      if (!u) return;
      db.currentUserId = u.id; save(); closeAll(); renderChrome(); refresh();
      toast(`You are now using the app as ${esc(u.name)} (${roleLabel(u.role)}).`, 'info');
    },
    'reset-demo': async () => {
      const ok = await confirmDialog({ title: 'Reset demo data?', message: 'All bookings, guests, payments and settings will go back to the original sample data. Your changes will be lost.', confirmText: 'Reset Demo Data', danger: true });
      if (!ok) return;
      db = seed(); save(); resetUiState(); ui.settingsTab = 'property';
      closeAll(); renderChrome(); go('dashboard');
      toast('Demo data has been reset.');
    },
    'settings-tab': async (d) => { if (!(await guardUnsaved())) return; ui.settingsTab = d.val; setHashQuiet('settings?tab=' + d.val); refresh(); window.scrollTo(0, 0); },
    'prices-reset-defaults': (d, el) => {
      const f = el.closest('form');
      $$('input[name="price"]', f).forEach((inp) => { inp.value = inp.dataset.default; updatePriceDiff(inp); });
      f.dataset.dirty = '1';
      toast('All prices set to their room type default. Press Save Room Prices to keep them.', 'info');
    },
    'adjust-bill': (d) => openBillAdjust(d.id),
    'view-bill': (d) => openBillView(d.id),
    'add-extra-row': (d, el) => {
      const holder = $('#extra-rows', el.closest('.dialog'));
      holder.insertAdjacentHTML('beforeend', extraRow({ label: d.label || '', amount: '' }, Date.now() % 100000));
      const inp = holder.lastElementChild.querySelector(d.label ? '[name="xamount"]' : '[name="xlabel"]');
      if (inp) inp.focus();
      holder.dispatchEvent(new Event('input', { bubbles: true }));
    },
    'remove-extra-row': (d, el) => {
      const dlg = el.closest('.dialog');
      el.closest('.extra-row').remove();
      $('#extra-rows', dlg).dispatchEvent(new Event('input', { bubbles: true }));
    },
    'print-bill': () => window.print(),
    'add-type-row': (d, el) => {
      const holder = $('#type-rows'); const i = holder.children.length + Date.now() % 1000;
      holder.insertAdjacentHTML('beforeend', typeRow({ id: '', name: '', rate: '', capacity: 2 }, i));
      el.closest('form').dataset.dirty = '1';
      const inp = holder.lastElementChild.querySelector('input'); if (inp) inp.focus();
    },
    'remove-type-row': (d, el) => {
      const row = el.closest('.type-row'), id = row.dataset.typeId;
      const n = id ? db.rooms.filter((r) => r.typeId === id).length : 0;
      if (n) return toast(`${plural(n, 'room')} use this type. Change those rooms to another type first.`, 'error');
      el.closest('form').dataset.dirty = '1';
      row.remove();
    },
    'apply-type-rate': async (d, el) => {
      if (el.closest('form').dataset.dirty === '1') return toast('Save your room type changes first, then apply the rate.', 'error');
      const t = typeById(d.id);
      if (!t) return;
      const rooms = db.rooms.filter((r) => r.typeId === t.id);
      const ok = await confirmDialog({ title: `Apply ${inr(t.rate)} to all ${esc(t.name)} rooms?`, message: `${plural(rooms.length, 'room')} (${rooms.map((r) => esc(r.number)).join(', ')}) will be priced at <strong>${inr(t.rate)}</strong> per night for new bookings. Existing bookings keep their price.`, confirmText: 'Apply Rate' });
      if (!ok) return;
      rooms.forEach((r) => { r.rate = t.rate; });
      save(); refresh(); toast(`${esc(t.name)} rooms now cost ${inr(t.rate)} per night.`);
    },
    'add-rule-row': (d, el) => {
      const holder = $('#rule-rows');
      holder.insertAdjacentHTML('beforeend', ruleRow({ hours: '', percent: '' }, holder.children.length + Date.now() % 1000));
      el.closest('form').dataset.dirty = '1';
      const inp = holder.lastElementChild.querySelector('input'); if (inp) inp.focus();
    },
    'remove-rule-row': (d, el) => { el.closest('form').dataset.dirty = '1'; el.closest('.rule-row').remove(); },
    'add-user': () => openUserForm(null),
    'edit-user': (d) => openUserForm(d.id),
    'remove-user': async (d) => {
      const u = db.users.find((x) => x.id === d.id);
      if (!u) return;
      if (u.role === 'owner' && db.users.filter((x) => x.role === 'owner').length === 1) return toast('There must be at least one owner.', 'error');
      const ok = await confirmDialog({ title: `Remove ${esc(u.name)}?`, message: `${esc(u.name)} will no longer be able to use the app. Past bookings and payments they recorded are kept.`, confirmText: 'Remove User', danger: true });
      if (!ok) return;
      db.users = db.users.filter((x) => x.id !== u.id);
      save(); refresh(); toast(`${esc(u.name)} removed.`);
    }
  };

  /* =====================================================================
     Global event wiring
     ===================================================================== */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = ACTIONS[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    fn(el.dataset, el, e);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalStack.length) { e.preventDefault(); closeModal(topModal()); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-action][tabindex]') && !e.target.matches('input, textarea, select, button')) {
      e.preventDefault();
      e.target.click();
    }
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    const form = el.closest && el.closest('form[data-track]');
    if (form) form.dataset.dirty = '1';
    switch (el.dataset && el.dataset.input) {
      case 'bk-search': ui.bookings.search = el.value; $('#bk-list').innerHTML = bookingsListHtml(); break;
      case 'g-search': ui.guests.search = el.value; $('#g-list').innerHTML = guestsListHtml(); break;
      case 'pay-search': ui.payments.search = el.value; $('#pay-list').innerHTML = paymentsListHtml(); break;
    }
    if (el.name === 'price' && el.closest('form[data-form="room-prices"]')) updatePriceDiff(el);
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    const form = el.closest && el.closest('form[data-track]');
    if (form) form.dataset.dirty = '1';
    switch (el.dataset && el.dataset.change) {
      case 'dash-date': ui.dash.date = el.value || today(); refresh(); break;
      case 'bk-from': ui.bookings.from = el.value; refresh(); break;
      case 'bk-to': ui.bookings.to = el.value; refresh(); break;
      case 'pay-date': ui.payments.date = el.value || today(); refresh(); break;
      case 'perm': {
        db.settings.permissions[el.dataset.perm] = el.checked; save();
        const p = PERMS.find((x) => x[0] === el.dataset.perm);
        toast(`Receptionists ${el.checked ? 'can now' : 'can no longer'}: ${p ? p[1].toLowerCase() : 'do this'}.`);
        break;
      }
    }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target, h = FORMS[f.dataset.form];
    if (!h) return;
    e.preventDefault();
    clearErrors(f);
    h(f);
  });
  window.addEventListener('hashchange', () => {
    modalStack.slice().reverse().forEach((m) => { if (!m.beforeClose) closeModal(m, true); });
    render();
    window.scrollTo(0, 0);
    $('#view').focus({ preventScroll: true });
  });
  window.addEventListener('storage', (e) => { if (e.key === STORE_KEY) { load(); renderChrome(); refresh(); } });

  /* =====================================================================
     Start
     ===================================================================== */
  load();
  renderChrome();
  if (!location.hash) history.replaceState(null, '', '#dashboard');
  render();
  window.StayDesk = { reset: () => { db = seed(); save(); renderChrome(); refresh(); }, get data() { return db; } };
})();

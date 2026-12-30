// Google's events and calendars as this app shows them.
// What is written about an event is taken in up to this length.
const NOTES = 8000;
// The colours Google Calendar draws its calendars and events in now. Its API still names the ones
// from before 2018, so each of those stands for its successor.
const MODERN = {
  '#ac725e': '#795548',
  '#d06b64': '#e67c73',
  '#f83a22': '#d50000',
  '#fa573c': '#f4511e',
  '#ff7537': '#ef6c00',
  '#ffad46': '#f09300',
  '#42d692': '#009688',
  '#16a765': '#0b8043',
  '#7bd148': '#7cb342',
  '#b3dc6c': '#c0ca33',
  '#fbe983': '#e4c441',
  '#fad165': '#f6bf26',
  '#92e1c0': '#33b679',
  '#9fe1e7': '#039be5',
  '#9fc6e7': '#4285f4',
  '#4986e7': '#3f51b5',
  '#9a9cff': '#7986cb',
  '#b99aff': '#b39ddb',
  '#c2c2c2': '#616161',
  '#cabdbf': '#a79b8e',
  '#cca6ac': '#ad1457',
  '#f691b2': '#d81b60',
  '#cd74e6': '#8e24aa',
  '#a47ae2': '#9e69af',
};
const EVENT_COLOURS = {
  1: '#7986cb',
  2: '#33b679',
  3: '#8e24aa',
  4: '#e67c73',
  5: '#f6bf26',
  6: '#f4511e',
  7: '#039be5',
  8: '#616161',
  9: '#3f51b5',
  10: '#0b8043',
  11: '#d50000',
};

/** How far apart two colours look: their distance in CIE Lab. */
const lab = (hex) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value > 0.04045 ? ((value + 0.055) / 1.055) ** 2.4 : value / 12.92;
  });
  const [x, y, z] = [
    (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505,
    0.2126 * r + 0.7152 * g + 0.0722 * b,
    (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089,
  ].map((value) => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116));
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
/** The one of Google's eleven event colours that is nearest to another: [its number, the colour]. */
function nearestColour(hex) {
  const wanted = lab(hex),
    far = (other) => Math.hypot(...lab(other).map((value, index) => value - wanted[index]));
  return Object.entries(EVENT_COLOURS).sort((a, b) => far(a[1]) - far(b[1]))[0];
}
/**
 * A colour as Google takes it. An event of its own has one of eleven there, so another goes over as
 * the nearest of them, with the exact one noted on the event where this app finds it again.
 * `noted` is what the event has noted already.
 */
function colourBody(hex, noted = {}) {
  const [colorId, near] = hex ? nearestColour(hex) : [null],
    exact = !hex || near === hex;
  if (exact && !noted.plammerColor) return { colorId };
  return {
    colorId,
    extendedProperties: {
      private: exact
        ? { plammerColor: null, plammerColorId: null, plammerLabel: null }
        : {
            plammerColor: hex,
            plammerColorId: colorId,
            ...(noted.plammerLabel ? { plammerLabel: null } : {}),
          },
    },
  };
}
/**
 * The colour an event was given itself, '' where it goes by its calendar's. The exact one that was
 * noted counts for as long as Google still has what was sent along with it: changed there since,
 * Google's is the newer choice.
 */
function ownColourOf(item, calendar) {
  const {
      plammerColor = '',
      plammerColorId = '',
      plammerLabel = '',
    } = item.extendedProperties?.private || {},
    label = item.eventLabelId || '';
  if (calendar.labels?.[label]) return calendar.labels[label];
  if (
    /^#[0-9a-f]{6}$/.test(plammerColor) &&
    (label && plammerLabel ? label === plammerLabel : (item.colorId || '') === plammerColorId)
  )
    return plammerColor;
  return EVENT_COLOURS[item.colorId] || '';
}

/** A calendar entry as the renderer shows it. */
function calendarOf(item) {
  return {
    id: item.id,
    title: item.summaryOverride || item.summary || item.id,
    writable: item.accessRole === 'owner' || item.accessRole === 'writer',
    // Only in one of the user's own can colours be added to those Google has.
    mine: item.accessRole === 'owner',
    primary: !!item.primary,
    // Ticked in Google Calendar's own list: what "all calendars" means here too.
    selected: !!item.selected || !!item.primary,
    color: MODERN[item.backgroundColor?.toLowerCase()] || item.backgroundColor || '',
  };
}

/** Google keeps what is written about an event as HTML; here only its words are shown. */
function plain(html) {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(html || '')
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '· ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|(\w+));/g, (all, code, name) =>
      code ? String.fromCodePoint(Math.min(Number(code), 0x10ffff)) : (names[name] ?? all),
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
const dressed = (html) =>
  /<(?!\/?(br|p|div|span)\b)[a-z]/i.test(String(html || '')) || plain(html).length > NOTES;
/** Minutes ahead Google reminds of it; null for the calendar's own setting, -1 for not at all. */
function alertOf(reminders) {
  if (!reminders || reminders.useDefault) return null;
  const popups = (reminders.overrides || []).filter((one) => one.method === 'popup');
  return popups.length ? Math.min(...popups.map((one) => one.minutes)) : -1;
}
const nameOf = (person) => person?.displayName || person?.email || '';
/** Who else comes: neither the user's own copy nor a room is a guest. */
const guestsOf = (item) => (item.attendees || []).filter((one) => !one.self && !one.resource);
/**
 * Why an event can only be looked at here, '' when it can be changed: its calendar is only read
 * ('calendar'), it is somebody else's and the user was invited ('invited'), or it is of a kind
 * Google makes itself, a birthday say ('kind').
 */
function heldBy(item, calendar) {
  if (!calendar.writable) return 'calendar';
  if (item.locked || (item.organizer ? !item.organizer.self : item.attendees?.length))
    return 'invited';
  return item.eventType && item.eventType !== 'default' ? 'kind' : '';
}

/**
 * One Google event as the timeline draws it, or null for events not to show: cancelled ones and
 * invitations the user declined. All-day events run from local midnight, as Google means them.
 */
function eventOf(item, calendar) {
  if (!item || item.status === 'cancelled') return null;
  if (item.attendees?.some((person) => person.self && person.responseStatus === 'declined'))
    return null;
  const allDay = !!item.start?.date;
  const at = (point) =>
    point?.dateTime
      ? Date.parse(point.dateTime)
      : point?.date
        ? new Date(`${point.date}T00:00:00`).getTime()
        : NaN;
  const start = at(item.start),
    end = at(item.end),
    ownColor = ownColourOf(item, calendar);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return {
    id: `google:${calendar.id}:${item.id}`,
    // The same for every day of one that repeats, also after Google cut it in two ("…_R2026…").
    key: `google:${calendar.id}:${(item.recurringEventId || item.id).replace(/_R\d{8}(T\d{6}Z?)?$/, '')}`,
    title: item.summary || '(제목 없음)',
    start,
    end: Math.max(end, start),
    allDay,
    // The account's own calendar is called by its address unless it was given a name.
    calendar: calendar.primary && calendar.title === calendar.id ? 'Google 캘린더' : calendar.title,
    calendarId: calendar.id,
    // Set on events this app made for a time plan, so the plan is not drawn twice.
    planId: item.extendedProperties?.private?.archivePlanId || '',
    place: item.location || '',
    notes: plain(item.description).slice(0, NOTES),
    // What was dressed up in Google, with links or lists, is not written over with plain words.
    notesHeld: dressed(item.description),
    color: ownColor || calendar.color || '',
    ownColor,
    calendarColor: calendar.color || '',
    alert: alertOf(item.reminders),
    guests: guestsOf(item)
      .slice(0, 30)
      .map((one) => ({ name: nameOf(one), answer: one.responseStatus || 'needsAction' })),
    // One day of an event that repeats.
    repeats: !!item.recurringEventId,
    // Whose it is, where it is not the user's own.
    by:
      item.organizer && !item.organizer.self
        ? nameOf(item.organizer)
        : nameOf(!item.creator?.self && item.creator),
    held: heldBy(item, calendar),
    // Which version of it this is: a change is only written over the one that was seen.
    tag: item.etag || '',
  };
}

module.exports = { calendarOf, eventOf, heldBy, colourBody, nearestColour, EVENT_COLOURS };

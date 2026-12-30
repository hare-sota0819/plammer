// What a project's make-up may hold, whoever it comes from. One that arrives in a link was written
// by a stranger, so the page reads it by these rules (src/share-link.ts) and the store does once
// more before it adds anything: what comes out has only the fields named here, within the limits
// the app keeps for the same things typed by hand.
export const LIMITS = {
  name: 60,
  tasks: 300,
  title: 500,
  notes: 20000,
  steps: 30,
  tags: 20,
  tag: 50,
  amount: 100000,
  unit: 8,
};
const refuse = () => {
  throw new Error('구성 내용을 읽을 수 없어요.');
};
// Characters that draw nothing, or turn the line they are in around.
const HIDDEN = /[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g,
  HIDDEN_IN_NOTES = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ufeff]/g;

function line(value, max) {
  if (typeof value !== 'string' || value.length > max * 2) refuse();
  const text = value
    .replace(/[\t\n\r]+/g, ' ')
    .replace(HIDDEN, '')
    .trim();
  if (text.length > max) refuse();
  return text;
}
function list(value, max) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) refuse();
  return value;
}
function whole(value, usual, max) {
  if (value === undefined) return usual;
  if (typeof value !== 'number' || !Number.isFinite(value)) refuse();
  return Math.max(0, Math.min(max, Math.round(value)));
}
function task(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) refuse();
  const title = line(value.title, LIMITS.title),
    notes = value.notes ?? '';
  if (!title || typeof notes !== 'string' || notes.length > LIMITS.notes) refuse();
  return {
    title,
    notes: notes.replace(/\r\n?/g, '\n').replace(HIDDEN_IN_NOTES, ''),
    tags: [...new Set(list(value.tags, LIMITS.tags).map((tag) => line(tag, LIMITS.tag)))].filter(
      Boolean,
    ),
    priority: whole(value.priority, 1, 2),
    progressTotal: whole(value.progressTotal, 0, LIMITS.amount),
    progressUnit: line(value.progressUnit ?? '', LIMITS.unit),
    steps: list(value.steps, LIMITS.steps)
      .map((step) => line(step, LIMITS.title))
      .filter(Boolean),
    dated: value.dated === true,
  };
}
/** The same make-up with nothing in it but what belongs there. Throws when it is not one. */
export function cleanMakeUp(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) refuse();
  const name = line(value.name, LIMITS.name),
    tasks = list(value.tasks, LIMITS.tasks).map(task);
  if (!name || !tasks.length) refuse();
  return {
    name,
    // Without a colour or a picture it can be used as well, so a wrong one is only left out. A
    // picture is one the person chose; the shapes of earlier versions follow the name.
    color:
      typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color)
        ? value.color.toLowerCase()
        : '',
    mark: typeof value.mark === 'string' && /^pic:[a-z]{0,16}$/.test(value.mark) ? value.mark : '',
    tasks,
  };
}

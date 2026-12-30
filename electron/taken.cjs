// Make-ups handed from one person to another: read out in full to be put in a link, and taken in
// from one. Mixed into Store (store.cjs), which saves and loads the person's own.
const { randomUUID } = require('node:crypto');
const { LIMITS, cleanMakeUp } = require('./make-up.mjs');
const { PROJECT_COLOURS } = require('./colours.cjs');

/** What came from elsewhere (Apple Reminders) can be longer than what is typed here may be. */
const fitted = (made) => ({
  ...made,
  tasks: made.tasks.map((task) => ({
    ...task,
    title: task.title.slice(0, LIMITS.title),
    notes: (task.notes || '').slice(0, LIMITS.notes),
  })),
});

const makeUpMethods = {
  /** A saved make-up (`id`), or a project's as it is now (`projectId`). Changes nothing. */
  packTemplate({ id, projectId }) {
    if (id) {
      const template = this.templates().find((one) => one.id === id);
      if (!template) throw new Error('구성을 찾을 수 없어요.');
      return cleanMakeUp(fitted(template));
    }
    return cleanMakeUp(fitted(this.makeUpOf(projectId)));
  },
  /**
   * Adds a make-up that came in a link: as a new project with its tasks in it, or, with `keep`,
   * only to the saved ones. The page has read it already, but what it says is not taken for granted.
   */
  takeTemplate({ pack, keep }) {
    const made = cleanMakeUp(pack);
    if (keep) {
      const all = this.templates();
      if (all.length >= 50) throw new Error('구성은 50개까지 저장할 수 있어요.');
      // Never in the place of one the person saved: a second of the same name gets a number.
      const taken = new Set(all.map((one) => one.name));
      let { name } = made;
      for (let count = 2; taken.has(name); count++)
        name = `${made.name.slice(0, LIMITS.name - String(count).length - 1).trim()} ${count}`;
      const template = { ...made, id: randomUUID(), name, savedAt: Date.now() };
      this.setSetting('templates', [...all, template]);
      return { id: template.id, name };
    }
    return this.within(() => {
      // The colour a new project starts in: the first that no open one has.
      const used = this.projects().filter((project) => !project.archived),
        color =
          made.color ||
          PROJECT_COLOURS.find((one) => !used.some((project) => project.color === one)) ||
          PROJECT_COLOURS[used.length % PROJECT_COLOURS.length];
      const project = this.addProject({ name: made.name, color, mark: made.mark });
      return {
        projectId: project.id,
        name: project.name,
        added: made.tasks.length,
        undated: this.addMakeUpTasks(made.tasks, project.id),
      };
    });
  },
};
module.exports = { makeUpMethods };

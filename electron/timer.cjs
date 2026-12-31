const { randomUUID } = require('node:crypto');
// How long after its end an event can still be said to be going on: a class runs late by minutes.
const LATE = 20 * 60000;
// Without a tick for this long, the app was not there: asleep with the computer, or held up.
const GONE = 60000;
class Timer {
  constructor(
    store,
    {
      now = Date.now,
      onChange = () => {},
      onComplete = () => {},
      overtime = () => false,
      onOvertime = () => {},
    } = {},
  ) {
    this.store = store;
    this.now = now;
    this.onChange = onChange;
    this.onComplete = onComplete;
    this.overtime = overtime;
    this.onOvertime = onOvertime;
    this.load();
  }
  // Takes up the session the store holds, as it was left. Also called when the store has become
  // another space's.
  load() {
    const saved = this.store.getSetting('activeTimer');
    this.state = saved || null;
    // The event's record that was kept last, to go on with: a phone's page is gone in between.
    this.last = this.store.getSetting('lastTimer') || null;
    // Recovery stops at the last persisted heartbeat; never charge offline time.
    if (this.state?.status === 'running') {
      const end = Math.max(
        this.state.segmentStart,
        this.state.lastHeartbeat || this.state.segmentStart,
      );
      this.closeSegment(end);
      this.state.status = 'paused';
      this.state.recovered = true;
      this.persist();
    }
  }
  elapsed(at = this.now()) {
    if (!this.state) return 0;
    const t = this.state;
    const completed = t.segments.reduce((sum, s) => sum + (s.end - s.start) / 1000, 0);
    // On an event it counts no further than the event goes.
    const to = t.until ? Math.min(at, t.until) : at;
    const value =
      completed + (t.status === 'running' ? Math.max(0, to - t.segmentStart) / 1000 : 0);
    return t.mode === 'pomo' ? Math.min(t.targetSeconds, value) : value;
  }
  snapshot() {
    return this.state
      ? { ...this.state, elapsedSeconds: this.elapsed(), serverNow: this.now() }
      : null;
  }
  persist() {
    this.store.setSetting('activeTimer', this.state);
  }
  emit() {
    this.onChange(this.snapshot());
  }
  /**
   * Starts timing a task. For the subject of an event (subjects.cjs) that is on, `event` says which
   * day of it is meant, { id, start, end }: the session is measured freely and ends when that does.
   */
  start(taskId, mode, minutes = 30, { event = null } = {}) {
    const task = this.store.task(taskId);
    if (
      !task ||
      task.archived ||
      task.completed ||
      this.store.projects().find((p) => p.id === task.projectId)?.archived
    )
      throw new Error('진행 중인 업무를 선택해 주세요.');
    if (!['pomo', 'free'].includes(mode)) throw new Error('올바른 측정 모드를 선택해 주세요.');
    if (mode === 'pomo' && (!Number.isInteger(minutes) || minutes < 1 || minutes > 240))
      throw new Error('집중 시간은 1–240분 사이로 지정해 주세요.');
    if (this.state) throw new Error('현재 세션을 종료한 후 새 세션을 시작해 주세요.');
    const now = this.now();
    this.state = {
      id: randomUUID(),
      taskId,
      stepId: this.stepOf(task),
      mode,
      targetSeconds: mode === 'pomo' ? minutes * 60 : 0,
      ...(event ? { event, until: event.end > now ? event.end : 0 } : {}),
      startedAt: now,
      segmentStart: now,
      segments: [],
      lastHeartbeat: now,
      status: 'running',
      recovered: false,
    };
    this.persist();
    this.emit();
    return this.snapshot();
  }
  /** The step chosen for a task, if it is still open. Optional: most sessions have none. */
  stepOf(task) {
    return (task?.steps || []).find((step) => step.id === task.activeStep && !step.done)?.id || '';
  }
  /**
   * What is being timed is another one's now, because its event was changed or it was given a name;
   * or the event goes on for longer.
   */
  aim({ taskId, event }) {
    const t = this.state;
    if (!t) return;
    if (taskId && taskId !== t.taskId) {
      // Whose it was: taking the change back gives it to that one again.
      t.before = t.taskId;
      t.taskId = taskId;
      t.stepId = this.stepOf(this.store.task(taskId));
    }
    if (event && t.event) {
      t.event = event;
      // One that is over by now has been left behind, and goes on without an end.
      t.until = event.end > this.now() ? event.end : 0;
    }
    this.persist();
    this.emit();
  }
  closeSegment(at) {
    const t = this.state;
    if (!t || t.status !== 'running') return;
    const past = t.segments.reduce((sum, s) => sum + (s.end - s.start) / 1000, 0);
    const end =
      t.mode === 'pomo'
        ? Math.min(at, t.segmentStart + Math.max(0, t.targetSeconds - past) * 1000)
        : t.until
          ? Math.min(at, t.until)
          : at;
    if (end > t.segmentStart) t.segments.push({ start: t.segmentStart, end });
    t.segmentStart = null;
  }
  pause() {
    if (!this.state || this.state.status !== 'running') return;
    this.closeSegment(this.now());
    this.state.status = 'paused';
    this.persist();
    this.emit();
  }
  resume() {
    if (!this.state || this.state.status !== 'paused') return;
    const now = this.now();
    this.state.status = 'running';
    this.state.segmentStart = now;
    this.state.lastHeartbeat = now;
    this.state.recovered = false;
    // Gone on with after the event was over: it has no end to go by any more.
    if (this.state.until && this.state.until <= now) this.state.until = 0;
    this.persist();
    this.emit();
  }
  // Says which step the running session is for; '' takes the label off again.
  setStep(stepId) {
    const t = this.state;
    if (!t) return;
    const steps = this.store.task(t.taskId)?.steps || [];
    t.stepId = steps.some((step) => step.id === stepId) ? stepId : '';
    this.persist();
    this.emit();
  }
  stop() {
    if (!this.state) return null;
    const seconds = this.elapsed();
    this.closeSegment(this.now());
    const t = this.state;
    const step = t.stepId
      ? (this.store.task(t.taskId)?.steps || []).find((item) => item.id === t.stepId)
      : null;
    const session = {
      id: t.id,
      taskId: t.taskId,
      stepId: step ? step.id : '',
      stepTitle: step ? step.title : '',
      mode: t.mode,
      targetSeconds: t.targetSeconds,
      startedAt: t.startedAt,
      endedAt: t.segments.at(-1)?.end || this.now(),
      seconds,
      segments: t.segments,
    };
    this.store.saveSessionAndClearTimer(session);
    // Not stored: tells the caller this free session began as a pomodoro that reached its target.
    if (t.overtimeFrom) session.overtimeFrom = t.overtimeFrom;
    // Nor is this: which event it was on, for what follows and for going on with it.
    if (t.event) session.event = t.event;
    this.last = t.event ? { id: t.id, event: t.event } : null;
    this.store.setSetting('lastTimer', this.last);
    this.state = null;
    this.emit();
    return session;
  }
  /** Lets a session go without keeping it: its task is gone. */
  drop() {
    this.state = null;
    this.persist();
    this.emit();
  }
  /**
   * Takes up a session that was just stopped, by mistake say: it goes on from now as the same one,
   * the time between left out like a pause. One that had reached its target goes on without one.
   * One that its event's end had closed, a little while ago, goes on from that end: the event ran
   * late, and all of it was the event.
   */
  reopen(id) {
    if (this.state) throw new Error('지금 재고 있는 세션을 먼저 종료해 주세요.');
    const session = this.store.sessions()[0];
    if (!session || session.id !== id || !['pomo', 'free'].includes(session.mode))
      throw new Error('방금 끝낸 세션만 이어서 잴 수 있어요.');
    const task = this.store.task(session.taskId),
      now = this.now();
    if (!task || task.archived || task.completed)
      throw new Error('진행 중인 업무를 선택해 주세요.');
    if (now - session.endedAt > 3600000)
      throw new Error('끝낸 지 한 시간이 지나서 이어서 잴 수 없어요.');
    const reached = session.mode === 'pomo' && session.seconds >= session.targetSeconds,
      last = this.last?.id === id ? this.last : null,
      event = last?.event || null,
      // Nobody stopped it: its event was over by the calendar, and it is said that it was not.
      // It goes on from there as if it had never been closed, the time between counted.
      whole = !!last?.closed && session.segments.length > 0 && now - session.endedAt <= LATE,
      open = whole ? session.segments.at(-1) : null;
    this.state = {
      id: session.id,
      taskId: session.taskId,
      stepId: session.stepId || '',
      mode: reached ? 'free' : session.mode,
      targetSeconds: reached ? 0 : session.targetSeconds,
      ...(reached ? { overtimeFrom: session.targetSeconds } : {}),
      ...(whole ? { overtimeFrom: Math.round(session.seconds) } : {}),
      ...(event ? { event, until: !whole && event.end > now ? event.end : 0 } : {}),
      startedAt: session.startedAt,
      segmentStart: open ? open.start : now,
      segments: open ? session.segments.slice(0, -1) : session.segments,
      lastHeartbeat: now,
      status: 'running',
      recovered: false,
    };
    this.store.takeSession(id);
    this.persist();
    this.emit();
    return this.snapshot();
  }
  // +5분: a pomodoro can grow up to the 240-minute limit that exported records allow.
  extend(minutes = 5) {
    const t = this.state;
    // An event that runs late: its focus goes on for as long.
    if (t?.until && Number.isInteger(minutes) && minutes > 0 && minutes <= 240) {
      t.until += minutes * 60000;
      this.persist();
      this.emit();
      return this.snapshot();
    }
    if (!t || t.mode !== 'pomo') throw new Error('진행 중인 뽀모도로가 없어요.');
    if (!Number.isInteger(minutes) || minutes < 1 || t.targetSeconds + minutes * 60 > 14400)
      throw new Error('세션은 최대 240분까지 늘릴 수 있어요.');
    t.targetSeconds += minutes * 60;
    this.persist();
    this.emit();
    return this.snapshot();
  }
  // Idle auto-pause ends the segment where the input stopped, not at the moment it was noticed.
  pauseAt(at) {
    const t = this.state;
    if (!t || t.status !== 'running') return;
    this.closeSegment(Math.min(this.now(), Math.max(t.segmentStart, at)));
    t.status = 'paused';
    this.persist();
    this.emit();
  }
  /**
   * The record just kept was closed by its event's end and not by hand: taken up again soon, it
   * goes on from where it was cut, and until then it waits to be seen.
   */
  closedByCalendar() {
    if (!this.last) return;
    this.last.closed = true;
    this.store.setSetting('lastTimer', this.last);
  }
  /** The record that its event's end closed, if that was the last thing the timer did. */
  get endedByEvent() {
    return this.last?.closed ? this.last.id : '';
  }
  tick() {
    if (!this.state || this.state.status !== 'running') return;
    const { mode, until } = this.state,
      over = !!until && this.now() >= until;
    if (over || (mode === 'pomo' && this.elapsed() >= this.state.targetSeconds)) {
      // The event ended while nothing was looking, the computer asleep say: then nobody was there
      // to go on past its end, and what came after is not charged.
      const slept = over && this.now() - (this.state.lastHeartbeat || 0) > GONE;
      // Overtime continues the same session as a free one, which keeps exported records valid.
      if (this.overtime() && !slept) {
        this.state.overtimeFrom = over ? Math.round(this.elapsed()) : this.state.targetSeconds;
        this.state.mode = 'free';
        this.state.targetSeconds = 0;
        if (over) this.state.until = 0;
        this.state.lastHeartbeat = this.now();
        this.persist();
        this.emit();
        this.onOvertime(this.snapshot());
        return;
      }
      const result = this.stop();
      if (over) this.closedByCalendar();
      this.onComplete(result);
      return;
    }
    this.state.lastHeartbeat = this.now();
    this.persist();
    this.emit();
  }
}
module.exports = { Timer };

// A project's make-up sent as a link and taken in again, in the real window.
const { test, expect, _electron: electron } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { Store } = require('../electron/store.cjs');
const brand = require('../electron/brand.cjs');

test('a link made from a project is pasted back in after the project is gone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-share-')),
    store = new Store(path.join(dir, 'focusdesk.sqlite'));
  store.updateProfile({ username: 'Test User' }, { completeOnboarding: true });
  const project = store.addProject({ name: '회로이론', color: '#4f83cc' }),
    task = store.addTask({
      projectId: project.id,
      title: '1장 예습',
      tags: ['예습'],
      notes: '조교님께 질문',
      dueDate: '2030-06-15',
    });
  store.updateTaskExtras(task.id, { steps: [{ title: '읽기' }, { title: '풀기' }] });
  store.addTask({ projectId: project.id, title: '실험 보고서' });
  store.close();
  const app = await electron.launch({
    args: [path.resolve('.')],
    env: { ...process.env, FOCUSDESK_TEST: '1', FOCUSDESK_DATA_DIR: dir },
  });
  try {
    const win = await app.firstWindow(),
      errors = [];
    win.on('pageerror', (error) => errors.push(error.message));
    await expect(win.getByRole('heading', { name: /^\d+월 \d+일/ })).toBeVisible();
    const command = (name, payload) =>
        win.evaluate(([name, payload]) => window.focusdesk.command(name, payload), [name, payload]),
      copied = () => app.evaluate(({ clipboard }) => clipboard.readText()),
      dialog = win.getByRole('dialog'),
      menu = async (item) => {
        await win.locator('.project-row', { hasText: '회로이론' }).click({ button: 'right' });
        await win.getByRole('menuitem', { name: item, exact: true }).click();
      };

    // What goes is shown first, the notes left out unless they are asked for.
    await menu('구성 링크 보내기');
    await expect(dialog.getByText('1장 예습')).toBeVisible();
    await expect(dialog.getByText('풀기')).toBeVisible();
    await expect(dialog.getByText('조교님께 질문')).toHaveCount(0);
    await expect(dialog.getByText('메모가 있는 업무 1개')).toBeVisible();
    await dialog.getByLabel('구성 이름').fill('회로 한 학기');
    await dialog.getByRole('button', { name: '링크 복사' }).click();
    await expect(win.locator('.toast')).toContainText('링크를 복사했어요');
    const plain = await copied();
    expect(plain.startsWith(`${brand.web}#add=1.`)).toBe(true);
    await menu('구성 링크 보내기');
    await dialog.getByLabel('메모 포함').check();
    await expect(dialog.getByText('조교님께 질문')).toBeVisible();
    await dialog.getByRole('button', { name: '링크 복사' }).click();
    await expect.poll(copied).not.toBe(plain);

    await command('project:delete', { id: project.id });
    await win.getByRole('button', { name: '새 프로젝트', exact: true }).click();
    await dialog.getByRole('button', { name: '링크로 받기' }).click();
    const field = dialog.getByLabel('구성 링크');
    await field.fill(`https://example.com/#add=${plain.split('#add=')[1]}`);
    await expect(dialog.getByText('구성 링크가 아니에요')).toBeVisible();
    await field.fill(plain.slice(0, -9));
    await expect(dialog.getByText('잘렸거나 망가졌어요')).toBeVisible();
    // The button reads what was copied.
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), plain);
    await dialog.getByRole('button', { name: '붙여 넣기' }).click();
    await expect(dialog.getByText('회로 한 학기')).toBeVisible();
    await expect(dialog.getByText('조교님께 질문')).toHaveCount(0);
    expect((await command('snapshot')).projects).toEqual([]);
    await dialog.getByRole('button', { name: `내 ${brand.name}에 추가` }).click();
    // The one that had a day asks for its own.
    await expect(win.getByRole('dialog', { name: '날짜 정하기' })).toBeVisible();
    await win.getByRole('button', { name: '나중에 정하기' }).click();
    await expect(win.getByRole('heading', { name: /회로 한 학기/ })).toBeVisible();
    const { projects, tasks } = await command('snapshot');
    expect(projects.map((one) => [one.name, one.color])).toEqual([['회로 한 학기', '#4f83cc']]);
    const ordered = tasks.sort((a, b) => a.position - b.position);
    expect(ordered.map((one) => [one.title, one.notes, one.steps.length])).toEqual([
      ['1장 예습', '', 2],
      ['실험 보고서', '', 0],
    ]);

    // Only kept, it is there for the next project; and it can be sent on from there.
    await win.getByRole('button', { name: '새 프로젝트', exact: true }).click();
    await dialog.getByRole('button', { name: '링크로 받기' }).click();
    await dialog.getByLabel('구성 링크').fill(`받아 봐 ${plain}`);
    await dialog.getByRole('button', { name: '구성으로만 저장' }).click();
    await expect(win.locator('.toast')).toContainText('구성을 저장했어요');
    await win.locator('.project-row').click({ button: 'right' });
    await win.getByRole('menuitem', { name: '구성 불러오기' }).click();
    await dialog.getByRole('button', { name: '회로 한 학기 구성 링크로 보내기' }).click();
    await expect(dialog.getByText('업무 2개 · 단계 2개')).toBeVisible();
    await win.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await win.locator('.toast').getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(async () => (await command('snapshot')).templates.length).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

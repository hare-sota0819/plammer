const { test } = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../src/wave.ts');
/** A timer's block, half full: how high the front of its surface is at each point. */
async function tank(W = 218, H = 44) {
  const { Tank, COLS } = await load();
  const water = new Tank(W, H);
  const run = (seconds) => {
    for (let i = 0; i < seconds * 120; i++) water.step(1 / 120, H / 2);
  };
  const front = (most = 1000) => {
    water.surface(most);
    return [...water.heights.subarray(0, COLS)];
  };
  return { water, run, front, half: H / 2 };
}
const mean = (list) => list.reduce((sum, one) => sum + one, 0) / list.length;

test('water pushed down in one spot goes down there, spreads and comes to rest', async () => {
  const { water, run, front, half } = await tank();
  water.dent(109, 0.3, 10, 6, half);
  run(0.12);
  const hit = front();
  assert.ok(Math.min(...hit) < -2, 'there is a dent');
  assert.ok(Math.abs(hit.indexOf(Math.min(...hit)) - 39.5) < 4, 'where it was pushed');
  assert.ok(Math.max(...hit) > 0.3, 'and the water from it stands up beside it');
  let wall = 0;
  for (let i = 0; i < 50; i++) {
    run(0.02);
    wall = Math.max(wall, Math.abs(front()[0]));
  }
  assert.ok(wall > 0.4, 'it reaches the wall');
  run(6);
  assert.ok(water.stir() < 0.04, 'and it is still again');
});

test('waves neither add water nor take any away', async () => {
  const { water, run, front, half } = await tank();
  water.dent(40, 0.3, 10, 6, half);
  water.dent(180, 0.3, 14, -5, half);
  for (let i = 0; i < 20; i++) {
    run(0.05);
    // The front row alone may stand a little higher or lower; the whole surface may not.
    front();
    const all = [...water.heights];
    assert.ok(Math.abs(mean(all)) < 0.6, `it holds as much after ${i} steps`);
  }
});

test('water lags behind a vessel that is moved, then swings the other way', async () => {
  const { water, run, front, half } = await tank();
  water.shove(160, half);
  run(0.1);
  const lag = front();
  assert.ok(lag[0] > 1 && lag.at(-1) < -1, 'moved to the right it stands up at the left');
  let swung = false;
  for (let i = 0; i < 60 && !swung; i++) {
    run(0.02);
    const now = front();
    swung = now[0] < -0.5 && now.at(-1) > 0.5;
  }
  assert.ok(swung, 'and comes back past level');
});

test('no wave is drawn past the limit it is given, however hard it is struck', async () => {
  const { water, run, front, half } = await tank(36, 60);
  for (let i = 0; i < 12; i++) water.dent(18, 0.3, 5, 9, half);
  for (let i = 0; i < 30; i++) {
    run(0.02);
    assert.ok(front(5).every((height) => Math.abs(height) <= 5 && Number.isFinite(height)));
  }
});

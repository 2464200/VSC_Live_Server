const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "USERFORM", "js", "countdown-core.js"), "utf8");
const context = { window: {}, Date, JSON };
vm.runInNewContext(source, context);

const { CountdownCore } = context.window;
const now = 1704067200000;

test("absolute countdown uses a future deadline", () => {
  const core = new CountdownCore();
  core.configure({ mode: "absolute", deadline: now + 60000 });
  const started = core.start(now);
  assert.equal(started.state, "RUNNING");
  assert.equal(started.remainingMs, 60000);
  assert.equal(core.snapshot(now + 60000).state, "COMPLETED");
});

test("duration countdown pauses and resumes without losing time", () => {
  const core = new CountdownCore();
  core.configure({ mode: "duration", durationMs: 600000 });
  core.start(now);
  const paused = core.pause(now + 120000);
  assert.equal(paused.remainingMs, 480000);
  const resumed = core.resume(now + 300000);
  assert.equal(resumed.remainingMs, 480000);
  assert.equal(resumed.state, "RUNNING");
});

test("time adjustments apply to running countdown", () => {
  const core = new CountdownCore();
  core.configure({ mode: "duration", durationMs: 60000 });
  core.start(now);
  core.adjust(60000, now + 10000);
  assert.equal(core.snapshot(now + 10000).remainingMs, 110000);
});

test("scheduled countdown waits and starts at the configured time", () => {
  const core = new CountdownCore();
  const scheduledStart = Date.now() + 60000;
  core.configure({
    mode: "scheduled",
    scheduledStart,
    scheduledEnd: scheduledStart + 300000,
  });
  assert.equal(core.snapshot(scheduledStart - 1).state, "SCHEDULED");
  assert.equal(core.snapshot(scheduledStart).state, "RUNNING");
});

test("sequence advances to the next event", () => {
  const core = new CountdownCore();
  core.configure({
    mode: "sequence",
    sequence: [
      { name: "Riscaldamento", durationMs: 600000 },
      { name: "Pausa", durationMs: 300000 },
    ],
  });
  core.start(now);
  const next = core.nextSequence(now + 600000);
  assert.equal(next.eventName, "Pausa");
  assert.equal(next.remainingMs, 300000);
});

function test(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

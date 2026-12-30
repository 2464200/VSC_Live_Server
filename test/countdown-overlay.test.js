const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "countdown-overlay.js"), "utf8");

function createOverlay() {
  const dom = new JSDOM("<!doctype html><body></body>", {
    url: "http://localhost:5500/Bordero/pages/bordero.html",
    runScripts: "outside-only",
  });
  dom.window.localStorage.setItem("vsc-countdown-state-v1", JSON.stringify({
    state: "RUNNING",
    remainingMs: 61000,
    deadline: null,
    updatedAt: Date.now(),
  }));
  dom.window.localStorage.setItem("vsc-countdown-mini-v1", JSON.stringify({
    enabled: true,
    hidden: false,
  }));
  dom.window.eval(source);
  return dom;
}

async function run() {
  const dom = createOverlay();
  const overlay = dom.window.document.getElementById("global-countdown-overlay");
  assert.ok(overlay, "the global countdown overlay should be mounted");
  assert.equal(overlay.hidden, false);
  assert.equal(overlay.textContent, "00:01:01");
  dom.window.close();
  console.log("PASS: global countdown overlay follows enabled state");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

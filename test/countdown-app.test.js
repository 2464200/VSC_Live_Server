const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "USERFORM", "pages", "COUNTDOWN.html"), "utf8");
const displayHtml = fs.readFileSync(path.join(root, "USERFORM", "pages", "COUNTDOWN_DISPLAY.html"), "utf8");
const registry = fs.readFileSync(path.join(root, "USERFORM", "js", "userform-registry.js"), "utf8");
const pageScript = fs.readFileSync(path.join(root, "USERFORM", "js", "userform-page.js"), "utf8");
const coreScript = fs.readFileSync(path.join(root, "USERFORM", "js", "countdown-core.js"), "utf8");
const appScript = fs.readFileSync(path.join(root, "USERFORM", "js", "countdown-app.js"), "utf8");

function createPage() {
  const dom = new JSDOM(html, {
    url: "http://localhost:5500/USERFORM/pages/COUNTDOWN.html",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.requestAnimationFrame = () => 1;
      window.cancelAnimationFrame = () => {};
    },
  });
  const routes = [];
  let stopCalls = 0;
  dom.window.electronAPI = {
    windowManager: {
      openSecondaryPage(payload) {
        routes.push(payload.path);
        return Promise.resolve({ success: true });
      },
      stopCountdownPublication() {
        stopCalls += 1;
        return Promise.resolve({ success: true });
      },
      restoreSecondaryPage() {
        return Promise.resolve({ success: true });
      },
    },
  };
  dom.window.confirm = () => true;
  dom.window.eval(registry);
  dom.window.eval(pageScript);
  dom.window.eval(coreScript);
  dom.window.eval(appScript);
  return { dom, routes, getStopCalls: () => stopCalls };
}

function createDisplayPage() {
  const dom = new JSDOM(displayHtml, {
    url: "http://localhost:5500/USERFORM/pages/COUNTDOWN_DISPLAY.html",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    beforeParse(window) {
      const closeWindow = window.close.bind(window);
      window.requestAnimationFrame = () => 1;
      window.cancelAnimationFrame = () => {};
      window.close = () => {
        window.closeCalled = true;
        closeWindow();
      };
    },
  });
  dom.window.eval(coreScript);
  dom.window.eval(appScript);
  return dom;
}

async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
}

async function run() {
  const { dom, routes, getStopCalls } = createPage();
  const window = dom.window;
  const document = window.document;

  document.getElementById("event-name").value = "Stage test";
  document.getElementById("duration-minutes").value = "1";
  document.getElementById("configure-btn").click();
  assert.equal(document.getElementById("countdown-state").textContent, "READY");

  document.getElementById("start-btn").click();
  assert.equal(document.getElementById("countdown-state").textContent, "RUNNING");

  document.getElementById("pause-btn").click();
  assert.equal(document.getElementById("countdown-state").textContent, "PAUSED");

  document.getElementById("resume-btn").click();
  assert.equal(document.getElementById("countdown-state").textContent, "RUNNING");

  document.getElementById("open-public-btn").click();
  await settle();
  assert.equal(routes.at(-1), "/USERFORM/pages/COUNTDOWN_DISPLAY.html");
  assert.equal(document.getElementById("open-public-btn").textContent, "Nascondi al pubblico");

  document.getElementById("open-public-btn").click();
  await settle();
  assert.equal(getStopCalls(), 1);
  assert.equal(JSON.parse(window.localStorage.getItem("vsc-countdown-state-v1")).publicVisible, false);
  assert.equal(document.getElementById("open-public-btn").textContent, "Mostra al pubblico");

  document.getElementById("open-public-btn").click();
  await settle();
  document.getElementById("stop-btn").click();
  await settle();
  assert.equal(getStopCalls(), 2);
  assert.equal(JSON.parse(window.localStorage.getItem("vsc-countdown-state-v1")).publicVisible, false);

  document.getElementById("open-public-btn").click();
  await settle();
  document.getElementById("finish-btn").click();
  await settle();
  assert.equal(getStopCalls(), 3);
  assert.equal(JSON.parse(window.localStorage.getItem("vsc-countdown-state-v1")).publicVisible, false);

  const displayDom = createDisplayPage();
  displayDom.window.document.getElementById("close-countdown-display").click();
  assert.equal(displayDom.window.closeCalled, true);

  console.log("PASS: COUNTDOWN operator controls and public display lifecycle");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

// Run with Playwright and Chrome against a local Flask test server.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

async function testHistory() {
  const root = mkdtempSync(join(tmpdir(), "dice-test-"));
  let context;
  const errors = [];
  async function open(profile) {
    await context?.close();
    context = await chromium.launchPersistentContext(join(root, profile), {
      channel: "chrome", locale: "ko-KR",
    });
    const page = context.pages()[0];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.goto("http://127.0.0.1:5097/");
    return page;
  }
  try {
    let page = await open("a");
    const count = () => page.locator("#history-list li").count();
    async function roll(expression) {
      await page.fill("[name=expression]", expression);
      await page.click(".roll");
      await page.waitForSelector(".roll:enabled");
    }
    await page.click("[data-dice=d8]");
    await page.click(".dice_count [data-step='1']");
    await page.fill("#modifier", "-3");
    assert.equal(await page.inputValue("[name=expression]"), "2d8-3");
    assert.equal(await page.isDisabled("[value=advantage]"), true);
    await page.dblclick("#dice_count");
    assert.equal(await page.inputValue("[name=expression]"), "d8-3");
    assert.equal(await page.isEnabled("[value=advantage]"), true);
    assert.equal(await count(), 0);

    await roll("d6");
    await page.waitForSelector(".stage canvas");
    await page.check("[name=skip_animation]");
    for (let n = 1; n <= 11; n++) await roll("d6+" + n);
    await page.fill("#repeat_count", "3");
    await page.locator("[value=advantage]").check({force:true});
    await roll("d20-2");
    assert.equal(await page.locator("output").count(), 3);
    assert.equal(await page.locator(".chosen").count(), 3);
    await page.click("[aria-controls=settings]");
    await page.selectOption("#language", "en");
    await page.waitForSelector("html[lang=en]");
    assert.equal(await page.inputValue("[name=expression]"), "d20-2");
    assert.equal(await page.isChecked("#settings-skip"), true);
    assert.equal(await page.locator("output").count(), 3);
    assert.equal(await page.locator(".summary strong").textContent(), "1d20-2 × 3 rolls");
    await roll("d7");
    await page.waitForSelector(".error");
    await page.reload();
    assert.equal(await count(), 12);
    assert.equal(await page.locator("#history-list b").last().innerText(), "d6+1");
    page = await open("b");
    assert.equal(await count(), 0);
    await roll("2d8");
    assert.equal(await count(), 1);
    page = await open("a");
    assert.equal(await count(), 12);
    await page.locator("#history-list button").nth(1).click();
    assert.equal(await page.inputValue("[name=expression]"), "d6+11");
    await page.locator("#history-list button").first().click();
    assert.equal(await page.inputValue("#modifier"), "-2");
    assert.equal(await page.inputValue("#repeat_count"), "3");
    assert.equal(await page.inputValue("[name=mode]:checked"), "advantage");
    const otherTab = await context.newPage();
    await otherTab.goto(page.url());
    assert.equal(await otherTab.locator("#history-list li").count(), 12);
    await otherTab.evaluate(() => localStorage.setItem("dice.history.v1", "{"));
    await page.waitForSelector("#history-empty");
    assert.equal(await count(), 0);
    await roll("d6");
    await otherTab.waitForSelector("#history-list li");
    assert.equal(await otherTab.locator("#history-list b").innerText(), "d6");
    await otherTab.close();
    await page.evaluate(() => localStorage.clear());
    await page.goto("http://127.0.0.1:5097/?result=1");
    assert.equal(await count(), 0);
    assert.equal(await page.locator("output").count(), 0);
    await page.addInitScript(() => Object.defineProperty(window, "localStorage", {
      get() { throw new DOMException("Blocked", "SecurityError"); }
    }));
    await page.reload();
    await roll("d6+1");
    await page.waitForSelector("#history-warning");
    await page.waitForSelector(".roll-modifier");
    assert.deepEqual(errors, []);
    console.log("Browser history tests passed");
  } finally {
    await context?.close();
    rmSync(root, {recursive: true, force: true});
  }
}

testHistory();

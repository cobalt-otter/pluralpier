// Run after npm run build:web. Exercise the two shipping pages directly from disk.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const site = "site/index.html";
const portable = "portable/pluralpier.html";
const fixture = name => readFile("examples/festival." + name + ".json", "utf8");
const project = JSON.parse(await fixture("project"));
const patch = JSON.parse(await fixture("patch"));
const output = await fixture("zh-CN.reviewed");
const refund = patch.changes.find(change => change.key === "/tickets/refund");
const file = (text, name = "input.json") => ({
  name, mimeType: "application/json",
  buffer: Buffer.from(Buffer.isBuffer(text) || typeof text === "string" ? text : JSON.stringify(text)),
});
const button = (page, name) => page.getByRole("button", { name, exact: typeof name === "string" });
const field = (page, name) => page.getByLabel(name, { exact: true });
const select = (page, mode) => field(page, "Filter queue").selectOption(mode);
const translation = page => field(page, "Translation");
const approval = page => button(page, "Approve & next");
const close = page => button(page, "Close").click();
const heading = page => page.locator("h1").textContent();
const row = (page, key) => page.locator(".row").filter({ has: page.getByText(key, { exact: true }) });
const open = page => button(page, "Open files").click();

async function download(page, name, expectedFilename) {
  const [result] = await Promise.all([page.waitForEvent("download"), button(page, name).click()]);
  assert.equal(result.suggestedFilename(), expectedFilename);
  return readFile(await result.path(), "utf8");
}
async function patchFile(page) {
  return JSON.parse(await download(page, "Checked patch", "pluralpier.patch.json"));
}
async function openProject(page, text) {
  await open(page);
  await field(page, "Project JSON").setInputFiles(file(text));
  await button(page, "Open project").click();
}
async function checkPatch(page, text) {
  await open(page);
  await button(page, "Patch").click();
  await field(page, "Patch JSON").setInputFiles(file(text));
  await button(page, "Check patch").click();
}
async function fits(page) {
  assert.deepEqual(await page.locator("body, header, footer, #queue, main, .sheet, dialog[open]").evaluateAll(nodes =>
    nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.id || node.tagName)), []);
}

const browser = await chromium.launch();
async function session(path, scenario, viewport = { width: 1280, height: 720 }, touch = false) {
  const context = await browser.newContext({
    offline: true, acceptDownloads: true, serviceWorkers: "block", locale: "en-US",
    viewport, hasTouch: touch, isMobile: touch,
  });
  const page = await context.newPage();
  const failures = [];
  const local = [path, ...(path === site ? ["site/app.css", "site/app.js", "site/mark.svg"] : [])];
  const allowed = new Set(local.map(name => pathToFileURL(name).href));
  context.on("request", request => {
    if (!allowed.has(request.url()) && !/^(blob:|data:)/.test(request.url())) failures.push(request.url());
  });
  page.on("pageerror", error => failures.push(error.stack));
  page.on("console", msg => { if (msg.type() === "error") failures.push(msg.text()); });
  page.on("websocket", socket => failures.push(socket.url()));
  page.setDefaultTimeout(5000);
  try {
    await page.goto(pathToFileURL(path).href);
    assert.equal(await heading(page), refund.key);
    assert.equal(await translation(page).inputValue(), refund.before);
    assert.equal(await page.locator("del").textContent(), "48");
    assert.equal(await page.locator("ins").textContent(), "2");
    assert.equal(await page.locator("[style]").count(), 0);
    await fits(page);
    await scenario(page);
    await fits(page);
    assert.deepEqual(failures, [], "No remote requests, CSP violations or browser errors");
    console.log("ok", path, scenario.name);
  } finally {
    await context.close();
  }
}

async function reviewAndRecover(page) {
  const box = await approval(page).boundingBox();
  assert.ok(box.y + box.height < (await page.locator("footer").boundingBox()).y);
  for (const name of ["Edits 0", "All 48", "Issues 14", "7 errors", "8 warnings"])
    assert.ok(await button(page, name).isVisible(), name);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.ok(await translation(page).evaluate(node => node === document.activeElement));
  await page.keyboard.press("Escape");
  await page.keyboard.press("?");
  assert.ok(await page.getByRole("dialog").isVisible());
  await page.keyboard.press("Escape");
  await translation(page).fill(refund.value);
  assert.equal(await page.locator(".rendered").last().locator("p").textContent(), refund.value);
  await page.keyboard.press("Alt+ArrowDown");
  assert.equal(await heading(page), "/booking/count");
  await page.keyboard.press("Alt+ArrowUp");
  assert.equal(await translation(page).inputValue(), refund.value);
  await button(page, "简体中文").click();
  assert.ok(await button(page, "批准并继续").isVisible());
  assert.equal(await field(page, "译文").inputValue(), refund.value);
  await button(page, "English").click();
  await page.keyboard.press("/");
  const search = field(page, "Search keys or text");
  assert.equal(await search.evaluate(node => node === document.activeElement), true);
  await search.fill("does-not-exist");
  assert.ok(await button(page, "Clear filters").isVisible());
  await search.fill("退款");
  await search.press("Enter");
  assert.equal(await translation(page).inputValue(), refund.value);
  await search.fill("");
  await select(page, "drafts");
  assert.equal(await page.locator(".row").count(), 1);
  await select(page, "all");
  await button(page, "Export").click();
  assert.match(await page.locator("dialog").textContent(), /excluded from downloads/);
  assert.deepEqual((await patchFile(page)).changes, []);
  assert.equal(await download(page, "Updated translation", "zh-CN.reviewed.json"), project.target);
  assert.deepEqual(JSON.parse(await download(page, "Original project", "pluralpier.project.json")), project);
  await close(page);
  await openProject(page, "{");
  await page.getByRole("alert").waitFor();
  await close(page);
  await openProject(page, project);
  await button(page, "Cancel").click();
  assert.equal(await translation(page).inputValue(), refund.value);
  await checkPatch(page, patch);
  assert.match(await page.getByRole("alert").textContent(), /local edit/);
  await close(page);
  await translation(page).press("Control+Enter");
  assert.equal(await heading(page), "/booking/count");
  assert.equal(await approval(page).isDisabled(), true);
  await button(page, "0").click();
  assert.match(await page.locator(".preview").textContent(), /No tickets selected/);
  await button(page, "1").click();
  assert.match(await page.locator(".preview").textContent(), /One ticket selected/);
  await field(page, "count").fill("7");
  await translation(page).fill("{count, plural, other {# 张}}");
  assert.equal(await approval(page).isDisabled(), true);
  assert.equal(await page.locator('[data-issue="selector-mismatch"]').count(), 1);
  await translation(page).fill("{");
  assert.equal(await page.locator('[data-issue="target-syntax"]').count(), 1);
  await translation(page).press("Control+Enter");
  assert.equal(await heading(page), "/booking/count");
  await translation(page).fill("{count, plural, =0 {暂无} other {# 张}}");
  assert.match(await page.locator(".preview").textContent(), /7 张/);
  await approval(page).click();
  assert.equal(await heading(page), "/booking/primary");
  assert.match(await page.locator(".suggestion").textContent(), /Moved from.*reserveButton/);
  await button(page, "Use suggestion").click();
  assert.equal(await translation(page).inputValue(), "预留座位");
  await approval(page).click();
  assert.equal(await heading(page), "/entrance/lost");
  assert.match(await page.locator(".suggestion").textContent(), /Reuse from.*support/);
  await button(page, "Use suggestion").click();
  await approval(page).click();
  await row(page, "/booking/email").click();
  assert.equal(await approval(page).isDisabled(), true);
  assert.equal(await page.locator('[data-issue="missing-argument"]').count(), 1);
  await button(page, "简体中文").click();
  assert.match(await page.locator(".problems").textContent(), /缺少参数.*email/);
  await button(page, "English").click();
  await row(page, "/schedule/day").click();
  await button(page, "sun").click();
  assert.match(await page.locator(".preview").textContent(), /Sunday/);
  await row(page, "/entrance/pass").click();
  assert.match(await page.locator(".problems").textContent(), /腕带/);
  await button(page, "View all (2)").click();
  assert.match(await page.locator("dialog").textContent(), /box office/);
  await close(page);
  await select(page, "orphan");
  assert.equal(await page.locator(".row").count(), 2);
  assert.equal(await heading(page), "/booking/reserveButton");
  await button(page, "Delete orphan").click();
  await button(page, "Cancel").click();
  assert.equal(await page.locator(".row").count(), 2);
  await button(page, "Delete orphan").click();
  await button(page, "Confirm deletion").click();
  assert.equal(await page.locator(".row").count(), 1);
  await button(page, "Export").click();
  const changes = (await patchFile(page)).changes;
  assert.equal(changes.length, 5);
  assert.deepEqual(changes.at(-1), refund);
  assert.equal(changes.find(c => c.key === "/booking/reserveButton").value, null);
  const target = JSON.parse(await download(page, "Updated translation", "zh-CN.reviewed.json"));
  assert.equal(target.booking.reserveButton, undefined);
  assert.equal(target.booking.primary, "预留座位");
  assert.equal(target.common.oldLink, JSON.parse(project.target).common.oldLink);
  await close(page);
  await button(page, "Edits 5").click();
  await page.locator(".change").filter({ hasText: "/booking/reserveButton" }).getByRole("button", { name: "Undo" }).click();
  await close(page);
  assert.equal(await page.locator(".row").count(), 2);
  await select(page, "approved");
  await row(page, refund.key).click();
  assert.equal(await translation(page).isEditable(), false);
  await button(page, "Edit again").click();
  assert.equal(await translation(page).inputValue(), refund.value);
  await button(page, "Discard draft").click();
  await button(page.getByRole("dialog"), "Discard draft").click();
  assert.equal(await translation(page).inputValue(), refund.before);
}

async function exchange(page) {
  await openProject(page, project);
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await checkPatch(page, { ...patch, changes: [...patch.changes.slice(0, -1), { ...refund, before: "unrelated" }] });
  assert.match(await page.getByRole("alert").textContent(), /conflict/);
  await close(page);
  assert.ok(await button(page, "Edits 0").isVisible());
  await checkPatch(page, { ...patch, targetLocale: "fr" });
  assert.match(await page.getByRole("alert").textContent(), /targetLocale/);
  await close(page);
  await checkPatch(page, patch);
  await button(page, "Apply to review").waitFor();
  assert.match(await page.locator("dialog").textContent(), /2 deletions/);
  await button(page, "Cancel").click();
  assert.ok(await button(page, "Edits 0").isVisible());
  await button(page, "Edits 0").click();
  await button(page, "Import patch").click();
  await field(page, "Patch JSON").setInputFiles(file(patch));
  await button(page, "Check patch").click();
  await button(page, "Apply to review").click();
  await button(page, "Edits 14").waitFor();
  for (const name of ["0 errors", "0 warnings", "12 / 46 approved"]) assert.ok(await button(page, name).isVisible(), name);
  await button(page, "Export").click();
  assert.deepEqual(await patchFile(page), patch);
  assert.equal(await download(page, "Updated translation", "zh-CN.reviewed.json"), output);
  await close(page);
  await checkPatch(page, { ...patch, changes: [{ ...refund, value: "autre" }] });
  assert.match(await page.getByRole("alert").textContent(), /local edit/);
  await close(page);
  await openProject(page, { ...project, source: "{}", target: "{}" });
  await button(page, "Discard and open").click();
  assert.ok(await page.getByRole("heading", { name: "Empty catalog" }).isVisible());
}

async function catalogs(page) {
  const snippet = '<img src="https://example.invalid/foreign.png"><script>boom()</script>';
  const source = JSON.stringify({ "a/b~c": "Open {{user.name}} " + snippet, extra: "List" });
  const target = JSON.stringify({ "a/b~c": "Salut {{user.name}}", extra: "Liste" });
  const previous = JSON.stringify({ "a/b~c": "Earlier {{user.name}}" });
  const glossary = [{ source: "Open", target: "Ouvrir" }];
  await open(page);
  await button(page, "Catalogs").click();
  await field(page, "Source locale").fill("en-GB");
  await field(page, "Target locale").fill("fr");
  await field(page, "Message syntax").selectOption("interpolation");
  await field(page, "Translation JSON").setInputFiles(file(target));
  await field(page, "Previous source JSON").setInputFiles(file(previous));
  await field(page, "Glossary JSON").setInputFiles(file(glossary));
  await button(page, "Clear Glossary JSON").click();
  assert.equal(await field(page, "Glossary JSON").inputValue(), "");
  await field(page, "Glossary JSON").setInputFiles(file(glossary));
  await field(page, "Source JSON").setInputFiles(file('{"x":"first","x":"second"}'));
  await button(page, "Create project").click();
  assert.match(await page.getByRole("alert").textContent(), /duplicate/);
  await field(page, "Source JSON").setInputFiles(file(source));
  await button(page, "Create project").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await heading(page), "/a~1b~0c");
  assert.match(await page.locator(".problems").textContent(), /Ouvrir/);
  await field(page, "user.name").fill("Émile");
  assert.ok((await page.locator(".preview").textContent()).includes("Open Émile " + snippet));
  await translation(page).fill("Ouvrir {{wrong}}");
  assert.equal(await approval(page).isDisabled(), true);
  await translation(page).fill("Ouvrir {{user.name}} " + snippet);
  assert.equal(await page.locator("main img, main script").count(), 0);
  await approval(page).click();
  await button(page, "Export").click();
  const edited = JSON.parse(await download(page, "Updated translation", "fr.reviewed.json"));
  assert.equal(edited["a/b~c"], "Ouvrir {{user.name}} " + snippet);
  const original = JSON.parse(await download(page, "Original project", "pluralpier.project.json"));
  assert.deepEqual(original, {
    format: "pluralpier.project/1", syntax: "interpolation", sourceLocale: "en-GB", targetLocale: "fr",
    source, target, previous, glossary,
  });
  await close(page);
}

async function invalidEdits(page) {
  await open(page);
  await field(page, "Project JSON").setInputFiles(file(Buffer.from([0xff, 0x00])));
  await button(page, "Open project").click();
  assert.match(await page.getByRole("alert").textContent(), /UTF-8/);
  await close(page);
  assert.equal(await heading(page), refund.key);
  const nested = {
    ...project, source: '{"a":"Replace","b":"","c":"Ready"}',
    target: '{"a":{"keep":"不可丢失"},"c":"完成"}', previous: "{}",
  };
  await openProject(page, nested);
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await heading(page), "/a");
  await translation(page).fill("替换");
  await approval(page).click();
  assert.match(await page.locator(".problems").textContent(), /target object/);
  assert.equal(await translation(page).inputValue(), "替换");
  await row(page, "/b").click();
  assert.match(await page.locator(".problems").textContent(), /empty translation/);
  await approval(page).click();
  await row(page, "/c").click();
  await approval(page).click();
  await button(page, "Export").click();
  const saved = await patchFile(page);
  assert.deepEqual(saved.changes.map(c => [c.key, c.value]), [["/b", ""], ["/c", "完成"]]);
  assert.equal(saved.changes[1].before, saved.changes[1].value);
  const result = JSON.parse(await download(page, "Updated translation", "zh-CN.reviewed.json"));
  assert.deepEqual(result, { a: { keep: "不可丢失" }, b: "", c: "完成" });
  await close(page);
  await select(page, "drafts");
  assert.equal(await translation(page).inputValue(), "替换");
}

async function largeCatalog(page) {
  const data = Object.fromEntries(Array.from({ length: 3200 }, (_, i) => ["item" + String(i).padStart(4, "0"), "Hello {"]));
  await openProject(page, { ...project, syntax: "plain", source: JSON.stringify(data), target: "{}", previous: "{}" });
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".row").count(), 80);
  await button(page, "Next page").click();
  assert.equal(await heading(page), "/item0080");
  await field(page, "Search keys or text").fill("item3199");
  await translation(page).fill("Bonjour {");
  await approval(page).click();
  await button(page, "Export").click();
  assert.equal((await patchFile(page)).changes[0].key, "/item3199");
  await close(page);
}

async function lineEndings(page) {
  const message = "Hello, {user}\r\nBye\\r\nOne more\rDone";
  const value = "Bonjour, {user}\r\nAu revoir\\r\nEncore\rFin";
  const source = JSON.stringify({ original: message, reuse: message, copy: message });
  const target = JSON.stringify({ original: value });
  await openProject(page, "\uFEFF" + JSON.stringify({ ...project, source, target, previous: "{}" }));
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await row(page, "/original").click();
  assert.match(await page.locator(".preview p").last().innerText(), /Encore\nFin/);
  await translation(page).press("x");
  await button(page, "Edits 1").waitFor();
  await translation(page).press("ControlOrMeta+z");
  assert.ok(await button(page, "Edits 0").isVisible(), "Undo should restore the exact original message");
  await row(page, "/reuse").click();
  await button(page, "Use suggestion").click();
  await approval(page).click();
  await row(page, "/copy").click();
  await button(page, "Copy source").click();
  assert.ok(await page.locator('[data-issue="unchanged"]').isVisible());
  await approval(page).click();
  await row(page, "/original").click();
  await translation(page).fill((await translation(page).inputValue()).replace("Bonjour", "Salut"));
  await button(page, "简体中文").click();
  await button(page, "批准并继续").click();
  await button(page, "English").click();
  await button(page, "Export").click();
  const saved = await patchFile(page);
  const expected = { original: value.replace("Bonjour", "Salut"), copy: message, reuse: value };
  assert.deepEqual(Object.fromEntries(saved.changes.map(c => [c.key.slice(1), c.value])), expected);
  assert.deepEqual(JSON.parse(await download(page, "Updated translation", "zh-CN.reviewed.json")), expected);
}

async function reopenFromFilter(page) {
  await translation(page).fill(refund.value);
  await approval(page).click();
  await select(page, "current");
  await field(page, "Search keys or text").fill("refund");
  assert.equal(await heading(page), refund.key);
  await button(page, "Edit again").click();
  assert.equal(await heading(page), refund.key);
  assert.equal(await translation(page).inputValue(), refund.value);
  assert.ok(await translation(page).isEditable());
  assert.equal(await field(page, "Filter queue").inputValue(), "all");
}

async function rawCatalogs(page) {
  const source = '\uFEFF{"a":"now"}\n';
  const previous = '\uFEFF{"a":"then"}\n';
  const target = '\uFEFF{\r\n  "a": "现在"\r\n}\r\n';
  await open(page);
  await button(page, "Catalogs").click();
  await field(page, "Source JSON").setInputFiles(file(source));
  await field(page, "Translation JSON").setInputFiles(file(target));
  await field(page, "Previous source JSON").setInputFiles(file(previous));
  await field(page, "Glossary JSON").setInputFiles(file('["private-term" not-a-pair]'));
  await button(page, "Create project").click();
  const error = await page.getByRole("alert").textContent();
  assert.match(error, /glossary/i);
  assert.doesNotMatch(error, /private-term|not-a-pair/);
  await field(page, "Glossary JSON").setInputFiles(file("\uFEFF[]"));
  await button(page, "Create project").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await button(page, "Export").click();
  assert.equal(await download(page, "Updated translation", "zh-CN.reviewed.json"), target);
  assert.deepEqual(JSON.parse(await download(page, "Original project", "pluralpier.project.json")),
    { ...project, source, previous, target, glossary: [] });
  await close(page);
  await approval(page).click();
  await button(page, "Export").click();
  assert.equal(await download(page, "Updated translation", "zh-CN.reviewed.json"), target);
  await close(page);
  await button(page, "简体中文").click();
  await button(page, "打开文件").click();
  await field(page, "项目 JSON").setInputFiles(file("{"));
  await button(page, "打开项目").click();
  const cn = await page.getByRole("alert").textContent();
  assert.match(cn, /项目/);
  assert.doesNotMatch(cn, /Invalid|Unexpected/);
}

async function combinedLimits(page) {
  // Two extra characters fit exactly. Undoing a shortening edit can be just
  // as unsafe as adding a longer message when there is no space left.
  page.setDefaultTimeout(20000);
  const source = '{"a":"alpha","b":"beta","c":"gamma","short":"delta"}';
  const target = '{"a":"A","b":"B","c":"C","short":"XYZ"}'.padEnd(8 * 1024 * 1024 - 2);
  await openProject(page, { ...project, source, target, previous: "{}" });
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await translation(page).fill("AAA");
  await approval(page).click();
  await translation(page).fill("BBB");
  await approval(page).click();
  assert.equal(await heading(page), "/b");
  assert.match(await page.locator(".problems").textContent(), /limit/);
  assert.equal(await translation(page).inputValue(), "BBB");
  await checkPatch(page, "\uFEFF" + JSON.stringify({ ...patch, changes: [
    { key: "/c", source: "gamma", previous: null, before: "C", value: "CCC" },
  ] }));
  await button(page, "Apply to review").click();
  assert.match(await page.getByRole("alert").textContent(), /limit/);
  await close(page);
  assert.equal(await heading(page), "/b");
  assert.equal(await translation(page).inputValue(), "BBB");
  assert.ok(await button(page, "1 / 4 approved").isVisible());
  await button(page, "Export").click();
  assert.deepEqual((await patchFile(page)).changes.map(c => c.key), ["/a"]);
  assert.equal(await download(page, "Updated translation", "zh-CN.reviewed.json"), target.replace('"A"', '"AAA"'));
  await close(page);
  await row(page, "/short").click();
  await translation(page).fill("X");
  await approval(page).click();
  await row(page, "/b").click();
  await approval(page).click();
  await row(page, "/short").click();
  await button(page, "Edit again").click();
  assert.equal(await heading(page), "/short");
  assert.match(await page.locator(".problems").textContent(), /limit/);
  assert.ok(await button(page, "3 / 4 approved").isVisible());
  await button(page, "Edits 3").click();
  await page.locator(".change").filter({ hasText: "/short" }).getByRole("button", { name: "Undo" }).click();
  assert.match(await page.getByRole("alert").textContent(), /limit/);
  await button(page, "Withdraw all approvals").click();
  await button(page, "Withdraw approvals").click();
  assert.ok(await button(page, "0 / 4 approved").isVisible());
  await select(page, "drafts");
  assert.equal(await page.locator(".row").count(), 3);
  assert.equal(await translation(page).inputValue(), "X");
}

async function documentLimits(page) {
  // Build synthetic files in the isolated browser to avoid sending 100+ MiB
  // through Playwright's base64 file transport. The application still reads
  // real UTF-8 File objects through its file controls.
  page.setDefaultTimeout(60000);
  async function stage(label, size, offset = null) {
    await field(page, label).evaluate((input, { size, offset }) => {
      const text = "字".repeat(size);
      const keys = Array.from({ length: 1200 }, (_, i) => "m" + String(i).padStart(4, "0"));
      const data = offset === null ? Object.fromEntries(keys.map(key => [key, text])) : {
        format: "pluralpier.patch/1", sourceLocale: "en", targetLocale: "zh-CN", syntax: "plain",
        changes: keys.slice(offset, offset + 600).map(key => ({
          key: "/" + key, source: text, previous: text, before: text, value: text,
        })),
      };
      const files = new DataTransfer();
      files.items.add(new File([JSON.stringify(data)], "large.json", { type: "application/json" }));
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, { size, offset });
  }
  async function load(size) {
    for (const label of ["Source JSON", "Translation JSON", "Previous source JSON"]) await stage(label, size);
    await button(page, "Create project").click();
  }
  await open(page);
  await button(page, "Catalogs").click();
  await field(page, "Message syntax").selectOption("plain");
  await load(6500); // 70.2 MB of UTF-8 strings across three valid catalogs.
  assert.match(await page.getByRole("alert").textContent(), /UTF-8 file size limit/);
  await load(5000);
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  for (const offset of [0, 600]) {
    // Each patch fits by itself. The combined approvals would exceed 64 MiB.
    await open(page);
    await button(page, "Patch").click();
    await stage("Patch JSON", 5000, offset);
    await button(page, "Check patch").click();
    await button(page, "Apply to review").click();
    if (offset) {
      assert.match(await page.getByRole("alert").textContent(), /UTF-8 file size limit/);
      await close(page);
    }
    assert.ok(await button(page, "600 / 1200 approved").isVisible());
  }
  await button(page, "Export").click();
  const saved = await download(page, "Checked patch", "pluralpier.patch.json");
  assert.ok(Buffer.byteLength(saved) <= 64 * 1024 * 1024);
  assert.equal(JSON.parse(saved).changes.length, 600);
}

async function phone(page) {
  await button(page, "简体中文").tap();
  await field(page, "译文").fill(refund.value);
  await button(page, "队列").tap();
  await field(page, "搜索键或文本").fill("booking/count");
  await row(page, "/booking/count").tap();
  await button(page, "0").tap();
  assert.match(await page.locator(".preview").textContent(), /No tickets selected/);
  await button(page, "队列").tap();
  await field(page, "搜索键或文本").fill("refund");
  await row(page, refund.key).tap();
  assert.equal(await field(page, "译文").inputValue(), refund.value);
  await button(page, "批准并继续").tap();
  await button(page, "编辑 1").tap();
  await fits(page);
  await button(page, "关闭").tap();
  await button(page, "导出").tap();
  const result = JSON.parse(await download(page, "已核对的补丁", "pluralpier.patch.json"));
  assert.deepEqual(result.changes, [refund]);
  await button(page, "关闭").tap();
  await page.setViewportSize({ width: 320, height: 568 });
  await fits(page);
  await button(page, "打开文件").tap();
  await button(page, "语言文件").tap();
  await fits(page);
  await button(page, "关闭").tap();
  await button(page, "English").tap();
  assert.equal(await page.locator(".status").innerText().then(s => s.replace(/\s+/g, "")), "77");
}

try {
  for (const path of [site, portable]) await session(path, lineEndings);
  await session(site, reopenFromFilter);
  await session(portable, rawCatalogs);
  await session(site, combinedLimits);
  await session(portable, documentLimits);
  await session(site, reviewAndRecover);
  await session(site, catalogs);
  await session(portable, invalidEdits);
  await session(site, largeCatalog);
  for (const path of [site, portable]) {
    await session(path, exchange);
    await session(path, phone, { width: 390, height: 844 }, true);
  }
} finally {
  await browser.close();
}

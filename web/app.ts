import festival from "../examples/festival.project.json" with { type: "json" };
import { parseProject } from "../src/index.js";
import type { Entry, State } from "../src/index.js";
import { Review } from "./review.js";
import { editor } from "./editor.js";
import { dialog, edits, exportsDialog, openFiles, shortcuts } from "./dialogs.js";
import { announce, button, choose, div, el, icon, named, plural, span, stateText, syntaxText, t } from "./ui.js";

const header = document.getElementById("header")!;
const queue = document.getElementById("queue")!;
const main = document.getElementById("main")!;
const footer = document.getElementById("footer")!;
const mobile = matchMedia("(max-width: 760px)");
const pageSize = 80;
const demo = () => new Review(parseProject(JSON.stringify(festival)));
let review = demo();
let selected = "/tickets/refund";
let filter = "all";
let query = "";
let results: Entry[] = [];
let search: HTMLInputElement;
let current: ReturnType<typeof editor> | undefined;
let count: HTMLElement;
let editBadge: HTMLElement | undefined;

function badge(entry: Entry) {
  const { key, state, issues, reviewed } = entry;
  if (review.drafts.has(key)) return span(t("Draft", "草稿"), "badge draft");
  if (reviewed) return span(t("Approved", "已批准"), "badge reviewed");
  if (state === "current") {
    if (issues.some(issue => issue.severity === "error")) return span(t("Error", "错误"), "badge missing");
    if (issues.length) return span(t("Warning", "警告"), "badge warning");
  }
  return span(stateText(state), "badge " + state);
}
function toggleQueue(show: boolean) {
  document.body.classList.toggle("browsing", show && mobile.matches);
}
function openQueue(focusSearch = false) {
  toggleQueue(true);
  fillRows();
  const active = queue.querySelector<HTMLButtonElement>("[aria-current]");
  if (focusSearch || !active) {
    search.focus();
    search.select();
  } else active.focus();
}
function switchProject(next = demo()) {
  review = next;
  selected = next.filename ? "" : "/tickets/refund";
  filter = "all";
  query = "";
  toggleQueue(false);
  render();
}
function open() {
  openFiles(review, render, switchProject);
}
function clearFilters(key = "") {
  query = "";
  filter = "all";
  selected = key;
  toggleQueue(false);
  render();
}
function showEdits() {
  edits(review, render, clearFilters);
}
function drawHeader() {
  const project = review.filename ?? t("Festival tickets", "艺术节门票");
  const info = div("project line", span(project, "ellipsis"));
  info.title = project;
  if (!review.filename) info.append(span(t("Demo", "示例"), "demo"));
  const lang = button(t("简体中文", "English"), "language", () => {
    document.documentElement.lang = t("zh-CN", "en");
    render();
    header.querySelector<HTMLButtonElement>(".language")?.focus();
  }, "globe");
  lang.lang = t("zh-CN", "en");
  const edit = button(t("Edits", "编辑"), "edits", showEdits, "edit");
  edit.removeAttribute("aria-label");
  count = span(String(review.patch.changes.length + review.drafts.size), "number");
  edit.append(count);
  header.replaceChildren(
    button(t("Skip to editor", "跳到编辑器"), "skip", () => {
      toggleQueue(false);
      (current?.input ?? main).focus();
    }),
    div("line brand", icon("beacon"), span("PluralPier")), info,
    button(t("Open files", "打开文件"), "open", open, "folder"),
    div("line tools push", lang, button(t("Keyboard shortcuts", "快捷键"), "keyboard square", shortcuts, "keyboard", true)),
    edit, button(t("Export", "导出"), "export", () => exportsDialog(review), "download"));
}

function drawFooter() {
  const { summary } = review.report;
  const { sourceLocale, targetLocale, syntax } = review.project;
  const errors = button(t(plural(summary.errors, "error"), `${summary.errors} 个错误`), "link errors", () => setFilter("errors"), "error");
  const warnings = button(t(plural(summary.warnings, "warning"), `${summary.warnings} 个警告`), "link warnings", () => setFilter("warnings"), "alert");
  errors.append(span(String(summary.errors), "compact-count"));
  warnings.append(span(String(summary.warnings), "compact-count"));
  const status = div("line status", errors, warnings);
  status.title = t("Project totals after approvals, before drafts", "批准后的项目统计，不包含草稿");
  const approvals = button(t(`${summary.reviewed} / ${summary.total} approved`, `已批准 ${summary.reviewed} / ${summary.total}`),
    "link totals", () => setFilter("approved"), "checked");
  footer.replaceChildren(
    div("line private", icon("lock"), t("Local session", "本地会话")),
    div("line language-pair", span(sourceLocale), icon("arrow"), span(targetLocale), span(syntaxText(syntax), "syntax")),
    status, approvals);
}

function matches(entry: Entry, mode: string) {
  switch (mode) {
    case "all": return true;
    case "issues": return !!entry.issues.length;
    case "errors": return entry.issues.some(i => i.severity === "error");
    case "warnings": return entry.issues.some(i => i.severity === "warning");
    case "drafts": return review.drafts.has(entry.key);
    case "approved": return entry.reviewed;
    case "suggestions": return !!entry.suggestions.length && !entry.reviewed;
    default: return entry.state === mode;
  }
}
function filtered() {
  const needle = query.toLowerCase().trim();
  return review.report.entries.filter(e => matches(e, filter) &&
    (!needle || [e.key, e.source, e.previous, e.target, review.drafts.get(e.key)]
      .some(text => text?.toLowerCase().includes(needle))));
}
function setFilter(value: string) {
  filter = value;
  render();
}
function filters() {
  const { entries, summary } = review.report;
  const tab = (name: string, title: string, n: number) => {
    const b = button(title, "tab", () => setFilter(name));
    b.removeAttribute("aria-label");
    b.append(span(String(n), "number"));
    b.setAttribute("aria-pressed", String(name === filter));
    return b;
  };
  const states: State[] = ["changed", "missing", "orphan", "current"];
  const choices: [string, string][] = [
    ["all", t("All", "全部")], ["issues", t("Issues", "有问题")],
    ["errors", t("Errors", "错误")], ["warnings", t("Warnings", "警告")],
    ["suggestions", t("Suggestions", "有建议")], ["drafts", t("Drafts", "草稿")],
    ["approved", t("Approved", "已批准")],
    ...states.map((s): [string, string] => [s, stateText(s)]),
  ];
  const counts: Record<string, number> = {
    ...summary.states, all: summary.total, approved: summary.reviewed, drafts: review.drafts.size,
    issues: 0, errors: 0, warnings: 0, suggestions: 0,
  };
  for (const entry of entries) {
    if (entry.issues.length) counts.issues++;
    if (matches(entry, "errors")) counts.errors++;
    if (matches(entry, "warnings")) counts.warnings++;
    if (matches(entry, "suggestions")) counts.suggestions++;
  }
  const items = choices.map(([key, label]): [string, string] => [key, label + " (" + counts[key] + ")"]);
  const select = choose(t("Filter queue", "筛选队列"), items, filter, setFilter);
  const more = filter !== "all" && filter !== "issues";
  const name = more ? choices.find(([key]) => key === filter)![1] : t("Filter", "筛选");
  const pick = el("label", "line pick" + (more ? " active" : ""), icon("filter"), span(name, "ellipsis"), icon("down"), select);
  return div("line filters", tab("all", t("All", "全部"), summary.total),
    tab("issues", t("Issues", "有问题"), counts.issues), pick);
}

function drawQueue() {
  const heading = el("h2", "", t("Review queue", "审核队列"));
  const close = button(t("Back to editor", "返回编辑器"), "square mobile-only push", () => {
    toggleQueue(false);
    main.focus();
  }, "close", true);
  search = named(el("input"), t("Search keys or text", "搜索键或文本"));
  search.type = "search";
  search.autocomplete = "off";
  search.spellcheck = false;
  search.placeholder = t("Search keys or text", "搜索键或文本");
  search.value = query;
  search.oninput = () => {
    query = search.value;
    applyFilter();
  };
  search.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing && selected) {
      event.preventDefault();
      toggleQueue(false);
      (current?.input ?? main).focus();
    }
  };
  const box = div("line search", icon("search"), search, el("kbd", "", "/"));
  queue.replaceChildren(div("queue-head", div("line", heading, close), box, filters()), div("rows"));
  named(queue, heading.textContent!);
}

function row(entry: Entry) {
  const active = selected === entry.key;
  const item = el("button", "row");
  const snippet = entry.source ?? entry.target ?? "";
  const key = el("code", "ellipsis", entry.key);
  key.title = entry.key;
  const content = span(snippet.slice(0, 256) || t("(empty)", "（空）"), "ellipsis");
  content.dir = "auto";
  item.append(div("line", key, badge(entry)), content);
  item.onclick = () => {
    selectEntry(entry.key);
    main.focus({ preventScroll: true });
  };
  if (active) item.setAttribute("aria-current", "true");
  return item;
}
function fillRows() {
  const rows = queue.querySelector<HTMLElement>(".rows")!;
  const index = results.findIndex(e => e.key === selected);
  const page = Math.max(0, Math.floor(index / pageSize));
  const start = page * pageSize;
  const oldPage = rows.dataset.page;
  const top = rows.scrollTop;
  const batch = results.slice(start, start + pageSize).map(row);
  rows.dataset.page = String(page);
  rows.replaceChildren(...batch);
  if (!results.length) rows.append(div("quiet", t("No matching keys", "没有匹配的键")));
  const active = batch[index - start];
  editBadge = active?.querySelector<HTMLElement>(".badge") ?? undefined;
  rows.scrollTop = oldPage === String(page) ? top : 0;
  if (active) {
    const r = rows.getBoundingClientRect(), a = active.getBoundingClientRect();
    if (a.top < r.top) rows.scrollTop += a.top - r.top;
    if (a.bottom > r.bottom) rows.scrollTop += a.bottom - r.bottom;
  }
  queue.querySelector(".pager")?.remove();
  if (results.length > pageSize) {
    const browse = (index: number) => {
      selected = results[index].key;
      fillRows();
      drawMain();
      rows.querySelector<HTMLButtonElement>("[aria-current]")?.focus();
    };
    const back = button(t("Previous page", "上一页"), "square", () => browse(start - pageSize), "left", true);
    const next = button(t("Next page", "下一页"), "square", () => browse(start + pageSize), "right", true);
    back.disabled = !start;
    next.disabled = start + pageSize >= results.length;
    queue.append(div("line pager", span(`${start + 1}–${Math.min(start + pageSize, results.length)} / ${results.length}`), back, next));
  }
}
function move(by: number) {
  const next = results[results.findIndex(e => e.key === selected) + by];
  if (next) {
    const focusEditor = document.activeElement === current?.input;
    selectEntry(next.key);
    if (focusEditor) current?.input.focus();
    else main.focus({ preventScroll: true });
  }
}
function advance(removed: boolean) {
  const index = results.findIndex(e => e.key === selected);
  const next = results.slice(index + 1).find(entry => !entry.reviewed);
  const old = selected;
  selected = next?.key ?? old;
  const inputFocused = document.activeElement === current?.input;
  render();
  if (!next && !results.some(e => e.key === old) && results.length)
    selectEntry(results[Math.min(index, results.length - 1)].key);
  if (inputFocused) current?.input.focus();
  else main.focus({ preventScroll: true });
  announce(removed ? t("Deletion approved · Undo in Edits", "已批准删除 · 可在编辑中撤销") :
    t("Approved · Undo in Edits", "已批准 · 可在编辑中撤销"));
}

function drawMain() {
  const entry = review.index.get(selected);
  const browse = button(t("Queue", "队列"), "secondary mobile-only", () => openQueue(), "list");
  if (!entry) {
    current = undefined;
    const empty = !review.report.entries.length;
    main.replaceChildren(div("empty", browse, icon("beacon"),
      el("h2", "", empty ? t("Empty catalog", "文件中没有键") : t("No matching keys", "没有匹配的键")),
      el("p", "muted", empty ? t("Open a project with at least one string.", "请打开至少有一个字符串的项目。") :
        t("Try another search or clear the filters.", "请尝试其他搜索内容或清除筛选。")),
      empty ? button(t("Open files", "打开文件"), "primary", open, "folder")
        : button(t("Clear filters", "清除筛选"), "secondary", () => clearFilters())));
    return;
  }
  const index = results.findIndex(e => e.key === selected);
  const prev = button(t("Previous key", "上一个键"), "square", () => move(-1), "up", true);
  const next = button(t("Next key", "下一个键"), "square", () => move(1), "down", true);
  prev.disabled = index <= 0;
  next.disabled = index + 1 >= results.length;
  prev.title += " · Alt ↑";
  next.title += " · Alt ↓";
  const pos = selected.lastIndexOf("/") + 1;
  const key = el("h1", "", span(selected.slice(0, pos)), selected.slice(pos));
  key.dir = "ltr";
  const navigation = div("line navigation", span(`${index + 1} / ${results.length}`), prev, next);
  const heading = div("key line", key, badge(entry));
  const head = div("line keybar", browse, heading, navigation);
  current = editor(review, entry, {
    changed() {
      count.textContent = String(review.patch.changes.length + review.drafts.size);
      const status = badge(entry);
      if (editBadge && editBadge.className !== status.className) {
        editBadge.replaceWith(status);
        editBadge = status;
        heading.lastElementChild!.replaceWith(badge(entry));
        const option = queue.querySelector<HTMLOptionElement>('option[value="drafts"]')!;
        option.text = t("Drafts", "草稿") + " (" + review.drafts.size + ")";
      }
    },
    advance,
    redraw: () => {
      // Reopening can turn a current row back into changed or missing.
      if (entry.reviewed && !filtered().some(e => e.key === entry.key)) clearFilters(entry.key);
      else render();
    },
  });
  main.replaceChildren(div("sheet", head, current.body));
  main.scrollTop = 0;
}
function selectEntry(key: string) {
  selected = key;
  toggleQueue(false);
  fillRows();
  drawMain();
}
function applyFilter() {
  results = filtered();
  if (!results.some(e => e.key === selected)) selected = results[0]?.key ?? "";
  fillRows();
  drawMain();
}
function render() {
  document.title = t("PluralPier · Translation review", "PluralPier · 翻译审核");
  drawHeader();
  drawQueue();
  drawFooter();
  applyFilter();
}
window.addEventListener("beforeunload", event => {
  if (review.dirty) {
    event.preventDefault();
    event.returnValue = true;
  }
});
mobile.onchange = () => { toggleQueue(false); fillRows(); };
document.addEventListener("keydown", event => {
  if (dialog.open || event.isComposing || event.defaultPrevented || event.target instanceof HTMLSelectElement) return;
  const key = event.key;
  if (event.altKey && (key === "ArrowDown" || key === "ArrowUp")) {
    event.preventDefault();
    move(key === "ArrowDown" ? 1 : -1);
  } else if (key === "Enter" && (event.ctrlKey || event.metaKey) && !event.repeat &&
      !document.body.classList.contains("browsing") && document.activeElement !== search) {
    event.preventDefault();
    current?.submit();
  } else if (key === "Escape") {
    if (document.body.classList.contains("browsing")) toggleQueue(false);
    main.focus();
  } else if (!event.altKey && !event.ctrlKey && !event.metaKey &&
      !(event.target as Element).matches("input, textarea, select, [contenteditable]")) {
    if (key === "/") { event.preventDefault(); openQueue(true); }
    if (key === "?") { event.preventDefault(); shortcuts(); }
  }
});
render();

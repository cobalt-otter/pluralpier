import { applyPatch, parsePatch, parseProject } from "../src/index.js";
import { serializeDocument } from "../src/exchange.js";
import type { Change, Patch, Syntax } from "../src/index.js";
import {
  announce, button, choose, div, el, errorText, escapeLines, icon, lineHint, named, plural, span, syntaxText, t,
} from "./ui.js";
import { Review } from "./review.js";

export const dialog = document.querySelector<HTMLDialogElement>("#dialog")!;
const close = () => dialog.close();
const note = (s: string) => el("p", "note", s);

function show(title: string, ...content: HTMLElement[]) {
  const heading = el("h2", "", title);
  heading.id = "dialog-title";
  heading.tabIndex = -1;
  dialog.replaceChildren(div("line dialog-header", heading,
    button(t("Close", "关闭"), "square push", close, "close", true)), ...content);
  if (!dialog.open) dialog.showModal();
  heading.focus();
  dialog.scrollTop = 0;
}

function failure(error: unknown) {
  const msg = div("failure", icon("error"),
    div("", el("strong", "", t("No changes made", "未进行任何更改")),
      el("p", "", errorText(error))));
  msg.setAttribute("role", "alert");
  return msg;
}
export function confirmAction(title: string, detail: string, label: string, run: () => void, danger = false) {
  const errors = div();
  show(title, el("p", "statement", detail), errors,
    div("line actions", button(t("Cancel", "取消"), "secondary", close),
      button(label, danger ? "danger" : "primary", () => {
        try {
          run();
          close();
        } catch (e) { errors.replaceChildren(failure(e)); }
      })));
}

export function shortcuts() {
  const keys = [
    ["/", t("Find a key or text", "搜索键或文本")],
    ["Alt ↑ / ↓", t("Previous / next key", "上一个 / 下一个键")],
    ["Ctrl / ⌘ Enter", t("Approve and advance", "批准并前往下一项")],
    ["Esc", t("Leave editor or close window", "退出编辑器或关闭窗口")],
    ["?", t("Keyboard shortcuts", "快捷键")],
  ];
  show(t("Keyboard shortcuts", "快捷键"), ...keys.map(([key, text]) =>
    div("line term", span(text), el("kbd", "push", key))));
}

export function glossary(review: Review) {
  const { glossary = [], sourceLocale, targetLocale } = review.project;
  show(t("Glossary", "术语表"), note(t(
    "Terms are checked against the source and translation. Load a glossary with your files to change these rules.",
    "根据原文和译文检查术语。打开文件时可载入新的术语表。")),
    div("term small-label", sourceLocale, targetLocale),
    ...glossary.map(term => div("term", span(term.source), span(term.target))));
}

const batchSize = 60;
function pages<T>(items: T[], render: (item: T) => HTMLElement, start = 0) {
  const body = div("changes");
  function renderPage(offset: number) {
    const total = items.length;
    body.replaceChildren(...items.slice(offset, offset + batchSize).map(render));
    if (total > batchSize) {
      const back = button(t("Previous page", "上一页"), "square", () =>
        renderPage(offset - batchSize), "left", true);
      const next = button(t("Next page", "下一页"), "square", () =>
        renderPage(offset + batchSize), "right", true);
      back.disabled = !offset;
      next.disabled = offset + batchSize >= total;
      body.append(div("line actions", span(`${offset + 1}–${Math.min(total, offset + batchSize)} / ${total}`), back, next));
    }
    dialog.scrollTop = 0;
  }
  renderPage(Math.max(0, Math.min(start, Math.floor((items.length - 1) / batchSize) * batchSize)));
  return body;
}
function describe(change: Change, draft = false) {
  const kind = draft ? t("Draft", "草稿") :
    change.value === null ? t("Delete", "删除") :
    change.before === null ? t("Add", "新增") :
    change.before === change.value ? t("Confirm", "确认") : t("Update", "修改");
  const row = div("change",
    div("line", el("code", "", change.key), span(kind, "badge push " +
      (draft ? "draft" : change.value === null ? "missing" : "reviewed"))));
  const escaped = [change.source, change.before, change.value].some(value => value?.includes("\r"));
  const show = (text: string) => escaped ? escapeLines(text) : text;
  if (escaped) row.append(el("p", "line-hint", lineHint()));
  if (change.source !== null) row.append(el("p", "muted message", show(change.source)));
  if (change.before !== null && change.before !== change.value)
    row.append(el("p", "removed message", "− " + show(change.before)));
  if (change.value !== null) row.append(el("p", "added message", (change.value === change.before ? "" : "+ ") + show(change.value)));
  return row;
}

export function edits(review: Review, redraw: () => void, jump: (key: string) => void, start = 0) {
  const { patch, drafts, index } = review;
  const items: Change[] = [...drafts].map(([key, value]) => ({ ...index.get(key)!, value }));
  items.push(...patch.changes);
  const title = t("Review edits", "检查编辑");
  const list = pages(items, change => {
    const { key, value } = change;
    const draft = drafts.has(key);
    const row = describe(change, draft);
    const actions = div("line");
    if (value !== null) actions.append(button(t("Go to key", "查看键"), "link", () => {
      close();
      jump(key);
    }, "right"));
    if (!draft) actions.append(button(t("Undo", "撤销"), "link push", () => {
      try {
        review.undo(key);
        redraw();
        edits(review, redraw, jump, Math.floor(items.indexOf(change) / batchSize) * batchSize);
      } catch (e) {
        row.querySelector(".failure")?.remove();
        row.append(failure(e));
      }
    }, "undo"));
    row.append(actions);
    return row;
  }, start);
  const actions = div("line actions", button(t("Import patch", "导入补丁"), "secondary", () => openPatch(review, redraw)),
    button(t("Export", "导出"), "primary", () => exportsDialog(review), "download"));
  if (patch.changes.length) {
    actions.prepend(button(t("Withdraw all approvals", "撤回全部批准"), "link", () => {
      confirmAction(t("Withdraw all approvals?", "撤回全部批准？"),
        t("Return edited translations to drafts, restore deleted keys and remove confirmations. Existing drafts will stay here.",
          "修改的译文将转为草稿，删除的键将恢复，确认记录将清除。现有草稿会保留。"),
        t("Withdraw approvals", "撤回批准"), () => {
          review.withdrawAll();
          redraw();
          announce(t("Approvals withdrawn · Text edits kept as drafts", "已撤回批准 · 修改的译文已保留为草稿"));
        });
    }));
  }
  show(title, note(items.length
    ? t("Only approved edits are included in the patch. Undo restores the original value.",
        "补丁只包含已批准的编辑。撤销会恢复原始值。")
    : t("No edits yet. Start by editing or approving a translation.", "暂无编辑。可先编辑或批准一条译文。")),
    div("line wrap", span(t(`${patch.changes.length} approved`, `已批准 ${patch.changes.length} 项`), "badge reviewed"),
      span(t(plural(drafts.size, "draft"), `${drafts.size} 份草稿`), "badge draft")), list,
    actions);
}

function openPatch(review: Review, redraw: () => void) {
  openFiles(review, redraw, undefined, "patch");
}

function inspectPatch(review: Review, patch: Patch, redraw: () => void) {
  review.inspect(patch);
  const errors = div();
  const deleted = patch.changes.filter(c => c.value === null).length;
  const merge = button(t("Apply to review", "应用到当前审核"), deleted ? "danger" : "primary", () => {
    try {
      review.merge(patch);
      close();
      redraw();
      announce(t("Patch applied · Undo in Edits", "补丁已应用 · 可在编辑中撤销"));
    } catch (e) { errors.replaceChildren(failure(e)); }
  });
  merge.disabled = !patch.changes.length;
  show(t("Review imported patch", "检查导入的补丁"),
    note(t("The patch matches the original files. Verify its contents before adding these approvals to your review.",
           "补丁与原始文件匹配。请先核实内容，再将这些批准项加入当前审核。")),
    div("line wrap", span(t(plural(patch.changes.length, "edit"), `${patch.changes.length} 项编辑`), "badge reviewed"),
      span(t(plural(deleted, "deletion"), `${deleted} 项删除`), "badge " + (deleted ? "missing" : "current"))),
    pages(patch.changes, change => describe(change)), errors,
    div("line actions", button(t("Cancel", "取消"), "secondary", close), merge));
}

function fileField(label: string, optional = false) {
  const input = named(el("input"), label);
  input.type = "file";
  input.accept = ".json,application/json";
  const idle = t("No file chosen", "未选择文件");
  const filename = span(idle, "ellipsis");
  const clear = button(t("Clear ", "清除") + label, "square", () => {
    input.value = "";
    update();
    input.focus();
  }, "close", true);
  function update() {
    const file = input.files?.[0];
    filename.textContent = filename.title = file?.name ?? idle;
    clear.hidden = !file;
  }
  input.onchange = update;
  update();
  const picker = el("label", "line file-pick", span(t("Choose file", "选择文件")), filename, input);
  const field = div("field", span(label + (optional ? t(" (optional)", "（可选）") : "")),
    div("line file-control", picker, clear));
  async function read(catalog = false) {
    const file = input.files?.[0];
    if (!file) {
      if (optional) return undefined;
      throw new Error(t("Choose a file for ", "请选择文件 · ") + label);
    }
    if (file.size > 64 * 1024 * 1024) throw new Error(t("File exceeds 64 MiB", "文件超过 64 MiB"));
    // ignoreBOM=true keeps a leading U+FEFF as part of a raw catalog.
    // Strip it only for the project, patch and glossary wrapper documents.
    try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: catalog }).decode(await file.arrayBuffer()); }
    catch { throw new Error(t("Could not read UTF-8 file", "无法读取 UTF-8 文件") + " · " + label); }
  }
  return { field, input, read };
}
function localeField(label: string, initial: string) {
  const input = named(el("input"), label);
  input.autocomplete = "off";
  input.value = initial;
  return { input, field: el("label", "field", span(label), input) };
}

type Tab = "project" | "files" | "patch";
export function openFiles(review: Review, redraw: () => void, replace?: (next?: Review) => void, initial: Tab = "project") {
  const project = fileField(t("Project JSON", "项目 JSON"));
  const source = fileField(t("Source JSON", "原文 JSON"));
  const target = fileField(t("Translation JSON", "译文 JSON"));
  const previous = fileField(t("Previous source JSON", "旧版原文 JSON"), true);
  const terms = fileField(t("Glossary JSON", "术语表 JSON"), true);
  const patch = fileField(t("Patch JSON", "补丁 JSON"));
  const from = localeField(t("Source locale", "原文语言"), "en");
  const to = localeField(t("Target locale", "译文语言"), "zh-CN");
  const syntaxes: Syntax[] = ["icu", "interpolation", "plain"];
  const syntax = choose(t("Message syntax", "消息语法"), syntaxes.map(m => [m, syntaxText(m)]), "icu", () => {});
  const tabs = div("line tabs"), body = div("file-fields"), errors = div();
  const actions = div("line actions");
  const install = (next?: Review) => {
    const commit = () => { close(); replace!(next); };
    if (review.dirty) {
      confirmAction(t("Replace this session?", "替换当前会话？"),
        t("Opening another project will discard all drafts and approvals in this tab. Export approved edits first if you need them.",
          "打开另一个项目将丢弃本标签页中的所有草稿和批准项。如需保留，请先导出已批准的编辑。"),
        t("Discard and open", "丢弃并打开"), commit, true);
    } else commit();
  };
  async function readFiles() {
    const [sourceText, targetText, oldText, glossaryText] = await Promise.all(
      [source.read(true), target.read(true), previous.read(true), terms.read()]);
    const base = JSON.stringify({
      format: "pluralpier.project/1", sourceLocale: from.input.value.trim(), targetLocale: to.input.value.trim(),
      syntax: syntax.value, source: sourceText, target: targetText, previous: oldText,
    });
    if (glossaryText === undefined) return parseProject(base);
    // Check that the file is a standalone array. Preserve duplicate fields for
    // strict validation, but never display excerpts from a parser exception.
    try {
      if (Array.isArray(JSON.parse(glossaryText)))
        return parseProject(base.slice(0, -1) + ',"glossary":' + glossaryText + "}");
    } catch {
      parseProject(base); // Report an unrelated catalog error if present.
    }
    throw new Error(t(
      "Invalid glossary JSON. Use an array of up to 512 objects with nonempty source and target strings, each up to 256 characters.",
      "术语表 JSON 无效。请使用最多含 512 个对象的数组，每个对象应含非空的 source 和 target 字符串，每项不超过 256 个字符。"));
  }
  function tab(mode: Tab) {
    for (const b of tabs.children) b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.tab === mode));
    errors.replaceChildren();
    if (mode === "project") body.replaceChildren(note(t(
      "A project contains both original catalogs, language settings and any previous source or glossary.",
      "项目包含原始的双语文件、语言设置，以及可选的旧版原文和术语表。")), project.field);
    if (mode === "patch") body.replaceChildren(note(t(
      "Check a patch against the open project. Review each change before applying it in memory.",
      "将补丁与当前项目核对。检查每一项更改后再应用到内存中。")), patch.field);
    if (mode === "files") body.replaceChildren(note(t(
      "Use UTF-8 JSON objects with string leaves. Glossaries use an array of {source, target} pairs.",
      "请使用叶节点均为字符串的 UTF-8 JSON 对象。术语表是由 {source, target} 对象组成的数组。")),
      div("file-grid", from.field, to.field, source.field, target.field, previous.field, terms.field),
      el("label", "field", span(t("Message syntax", "消息语法")), syntax));
    const load = button(mode === "patch" ? t("Check patch", "检查补丁") :
      mode === "project" ? t("Open project", "打开项目") : t("Create project", "创建项目"),
      "primary", async () => {
        load.disabled = true;
        errors.replaceChildren();
        body.inert = tabs.inert = true;
        try {
          if (mode === "patch") {
            const parsed = parsePatch((await patch.read())!);
            if (dialog.open && load.isConnected) inspectPatch(review, parsed, redraw);
          } else {
            const parsed = mode === "project" ? parseProject((await project.read())!) : await readFiles();
            const filename = (mode === "project" ? project : source).input.files?.[0]?.name;
            if (dialog.open && load.isConnected) install(new Review(parsed, filename));
          }
        } catch (e) { errors.replaceChildren(failure(e)); }
        finally {
          load.disabled = false;
          body.inert = tabs.inert = false;
        }
      });
    actions.replaceChildren(load);
    if (replace && mode === "project") actions.prepend(button(t("Open demo", "打开示例"), "link", () => install()));
  }
  if (replace) {
    const options: [Tab, string][] = [["project", t("Project", "项目")], ["files", t("Catalogs", "语言文件")], ["patch", t("Patch", "补丁")]];
    for (const [key, label] of options) {
      const b = button(label, "tab", () => tab(key));
      b.dataset.tab = key;
      tabs.append(b);
    }
  }
  tab(initial);
  show(replace ? t("Open files", "打开文件") : t("Import patch", "导入补丁"), tabs,
    body, errors, note(t("Files stay on this device. Nothing is uploaded.", "所有文件仅在本机处理，不会上传。")), actions);
}

function save(text: string, filename: string) {
  const link = el("a");
  const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function exportsDialog({ project, patch, drafts, report }: Review) {
  const errors = div();
  const choices = div("downloads");
  function download(label: string, name: string, detail: string, get: () => string) {
    const row = button(label, "download", () => {
      try {
        errors.replaceChildren();
        save(get(), name);
      } catch (error) { errors.replaceChildren(failure(error)); }
    }, "download", true);
    row.append(div("", el("strong", "", label), note(detail), el("code", "", name)));
    choices.append(row);
  }
  download(t("Checked patch", "已核对的补丁"), "pluralpier.patch.json",
    t("Approved edits and the original text needed to verify them.", "已批准的编辑及核对所需的原始文本。"), () => {
      applyPatch(project, patch);
      return serializeDocument(patch);
    });
  download(t("Updated translation", "更新后的译文"), project.targetLocale + ".reviewed.json",
    t("Full translation JSON with approved edits applied. Other issues may remain.", "应用批准项后的完整译文 JSON，其他问题仍可能存在。"),
    () => applyPatch(project, patch));
  download(t("Original project", "原始项目"), "pluralpier.project.json",
    t("All input files and settings. Keep the patch separately to resume your review.",
      "所有输入文件和配置。请另存补丁，以便恢复审核进度。"), () => serializeDocument(project));
  show(t("Export", "导出"),
    note(t(`${plural(patch.changes.length, "approved edit")} · ${plural(report.summary.errors, "error")} in the reviewed catalog.`,
      `已批准 ${patch.changes.length} 项编辑 · 审核后的文件仍有 ${report.summary.errors} 个错误。`)),
    drafts.size ? div("warning callout", icon("alert"), span(t(
      `${plural(drafts.size, "draft")} excluded from downloads. Approve drafts before closing this tab.`,
      `${drafts.size} 份草稿仅保留在此标签页，不包含在下载中。关闭前请先批准草稿。`))) : div(),
    choices, errors, note(t("Files may include sensitive text. Share them deliberately.", "文件可能包含敏感文本，请谨慎分享。")));
}

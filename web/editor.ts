import { checkText } from "../src/index.js";
import type { Entry, Issue } from "../src/index.js";
import {
  button, comparison, div, el, errorText, escapeLines, icon, issueText, lineHint, named, restoreLines, span, t,
} from "./ui.js";
import { confirmAction, glossary } from "./dialogs.js";
import { previewPanel } from "./preview.js";
import type { Review } from "./review.js";

function sourceCard(review: Review, entry: Entry) {
  const lang = review.project.sourceLocale;
  const panel = el("section", "paper source");
  function message(title: string, raw: string | DocumentFragment, old: boolean) {
    const p = el("p", "message", raw);
    p.lang = lang;
    p.dir = "auto";
    if (!p.textContent) p.append(span(t("(empty)", "（空）"), "muted"));
    panel.append(div(old ? "old" : "new",
      div("line section-name", icon(old ? "history" : "source"), title, span(lang, "locale push")), p));
  }
  const escaped = entry.source?.includes("\r") || entry.previous?.includes("\r");
  const show = (text: string | null) => escaped && text !== null ? escapeLines(text) : text;
  const previous = show(entry.previous), source = show(entry.source);
  if (source === null) {
    if (previous !== null) message(t("Previous source", "旧版原文"), previous, true);
    panel.append(div("new muted", t("No current source for this key", "当前原文中没有此键")));
  } else if (previous !== null && source !== previous) {
    const [old, current] = comparison(previous, source);
    message(t("Previous source", "旧版原文"), old, true);
    message(t("Current source", "当前原文"), current, false);
  } else {
    message(t("Source", "原文"), source, false);
  }
  if (escaped) panel.append(el("p", "line-hint", lineHint()));
  return panel;
}

function terms(review: Review, entry: Entry) {
  const { glossary: all, sourceLocale } = review.project;
  if (!all?.length) return;
  const fold = (s: string) => s.normalize("NFC").toLocaleLowerCase(sourceLocale);
  const source = fold(entry.source ?? "");
  const matches = all.filter(term => source.includes(fold(term.source)));
  const display = matches.length ? matches : all;
  const box = el("section", "terms",
    div("line section-name", icon("book"), matches.length ? t("Matching terms", "相关术语") : t("Glossary", "术语表"),
      button(t(`View all (${all.length})`, `查看全部 (${all.length})`), "link push", () => glossary(review))));
  for (const term of display.slice(0, 4)) {
    box.append(div("line term", span(term.source), icon("arrow"), span(term.target)));
  }
  return box;
}

interface Events {
  changed: () => void;
  advance: (removed: boolean) => void;
  redraw: () => void;
}
export function editor(review: Review, entry: Entry, events: Events) {
  const { key, state, reviewed } = entry;
  const orphan = state === "orphan";
  const { panel, refresh } = previewPanel(review, entry);
  const right = el("aside", "context", panel);
  const glossary = terms(review, entry);
  if (glossary) right.append(glossary);
  const left = div("editor", sourceCard(review, entry));
  const status = span("", "badge draft");
  const input = named(el("textarea"), t("Translation", "译文"));
  input.lang = review.project.targetLocale;
  input.dir = "auto";
  input.readOnly = reviewed || orphan;
  input.spellcheck = false;
  input.autocomplete = "off";
  input.placeholder = t("Write a translation…", "输入译文…");
  const hint = el("p", "line-hint", lineHint());
  hint.id = "line-hint";
  let escaped = false;
  function display(value: string) {
    escaped = value.includes("\r");
    hint.hidden = !escaped;
    if (escaped) input.setAttribute("aria-describedby", hint.id);
    else input.removeAttribute("aria-describedby");
    input.value = escaped ? escapeLines(value) : value;
  }
  display(review.value(entry));
  input.rows = 4;
  const problems = div("problems");
  problems.setAttribute("aria-live", "polite");
  const actions = div("line wrap editor-actions");
  const reset = button(t("Discard draft", "丢弃草稿"), "link", () => {
    confirmAction(t("Discard draft?", "丢弃草稿？"), key,
      t("Discard draft", "丢弃草稿"), () => {
        review.drafts.delete(key);
        events.redraw();
      }, true);
  }, "undo");
  const approve = button(t("Approve & next", "批准并继续"), "primary push", submit, "check");
  approve.append(el("kbd", "", /Mac/.test(navigator.platform) ? "⌘ ↵" : "Ctrl ↵"));
  approve.setAttribute("aria-keyshortcuts", "Control+Enter Meta+Enter");
  const counter = span("", "count");
  const field = div("input-wrap", input, counter);
  const title = div("line section-name", icon("translate"), t("Translation", "译文"), status,
    span(review.project.targetLocale, "locale push"));
  const card = el("section", "paper translation", title, hint, field, problems, actions);

  function check() {
    let list: Issue[] = entry.issues;
    const draft = review.drafts.has(key);
    status.hidden = !draft;
    status.textContent = t("Draft", "草稿");
    reset.hidden = !draft;
    counter.textContent = String([...review.value(entry)].length);
    counter.title = t("Unicode code points", "Unicode 码点数");
    const addEmpty = state === "missing" && !draft && entry.source === "";
    try {
      if (draft || addEmpty) list = checkText(review.project, entry, review.value(entry));
    } catch (e) {
      approve.disabled = true;
      problems.replaceChildren(div("callout error", icon("error"), errorText(e)));
      return;
    }
    const blocked = list.some(issue => issue.severity === "error");
    approve.disabled = blocked;
    input.setAttribute("aria-invalid", String(blocked));
    const rows = list.map(issue => {
      const severity = issue.severity;
      const row = div("callout " + severity, icon(severity === "error" ? "error" : "alert"),
        span(issueText(issue)));
      row.dataset.issue = issue.code;
      return row;
    });
    if (addEmpty) rows.push(div("callout warning", icon("alert"),
      span(t("Approval adds an empty translation.", "批准后将新增一条空译文。"))));
    if (!rows.length) rows.push(div("callout success", icon("checked"),
      span(t("No issues detected", "未发现问题"))));
    problems.replaceChildren(...rows);
  }
  function submit() {
    if (orphan || reviewed || approve.disabled) return;
    try {
      review.approve(key, review.value(entry));
    } catch (error) {
      problems.replaceChildren(div("callout error", icon("error"),
        span(t("Approval failed", "无法批准") + " · " + errorText(error))));
      return;
    }
    events.advance(false);
  }
  function write(value: string) {
    review.write(entry, value);
    check();
    refresh();
    events.changed();
  }
  input.oninput = () => write(escaped ? restoreLines(input.value) : input.value);
  function use(value: string) {
    const replace = () => {
      display(value);
      write(value);
      input.focus();
    };
    if (review.drafts.has(key) && value !== review.value(entry)) {
      confirmAction(t("Replace this draft?", "替换现有草稿？"), value,
        t("Replace draft", "替换草稿"), replace);
    } else replace();
  }
  if (orphan) {
    actions.append(span(t("Kept unless explicitly removed", "默认保留，需手动删除"), "muted"),
      button(t("Delete orphan", "删除多余译文"), "danger push", () => {
        confirmAction(t("Delete this translation?", "删除此译文？"),
          t(`${key}\n${entry.target}\n\nThis adds a deletion to the patch. Undo it in Edits.`,
            `${key}\n${entry.target}\n\n补丁中将增加一条删除记录。可在「编辑」中撤销。`),
          t("Confirm deletion", "确认删除"), () => {
            review.approve(key, null);
            events.advance(true);
          }, true);
      }, "remove"));
  } else if (reviewed) {
    actions.append(div("line approved", icon("checked"), t("Approved", "已批准")),
      button(t("Edit again", "重新编辑"), "secondary push", () => {
        try {
          review.undo(key, true);
        } catch (error) {
          problems.replaceChildren(div("callout error", icon("error"), span(errorText(error) + " " +
            t("Undo another change first or withdraw all approvals in Edits.",
              "请先撤销其他编辑，或在「编辑」中撤回全部批准。"))));
          return;
        }
        events.redraw();
      }, "edit"));
  } else {
    actions.append(reset, approve);
    const source = entry.source!;
    if (source && (entry.arguments.length || source.includes("\r"))) {
      const copy = button(t("Copy source", "复制原文"), "link", () => use(source), "copy");
      copy.title = t("Use the source as an editable starting point", "用原文作为译文草稿");
      actions.prepend(copy);
    }
    for (const suggestion of entry.suggestions) {
      const hint = suggestion.kind === "moved" ? t("Moved from", "移动自") : t("Reuse from", "复用自");
      const hasCR = suggestion.text.includes("\r");
      left.append(div("suggestion",
        div("line wrap", icon("merge"), hint, el("code", "", suggestion.from)),
        hasCR ? el("p", "line-hint", lineHint()) : "",
        div("line wrap", el("p", "message", hasCR ? escapeLines(suggestion.text) : suggestion.text),
          button(t("Use suggestion", "使用建议"), "secondary push", () => use(suggestion.text), "down"))));
    }
  }
  left.append(card);
  check();
  return { body: div("columns", left, right), submit, input };
}

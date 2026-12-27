import type { Issue, State, Syntax } from "../src/index.js";

export const t = (en: string, zh: string) => document.documentElement.lang === "en" ? en : zh;
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

let timer = 0;
export function announce(text: string) {
  const notice = document.getElementById("notice")!;
  window.clearTimeout(timer);
  notice.textContent = text;
  timer = window.setTimeout(() => notice.replaceChildren(), 3000);
}

export function el<K extends keyof HTMLElementTagNameMap>(
  name: K, cls = "", ...children: (Node | string)[]
) {
  const result = document.createElement(name);
  result.className = cls;
  result.append(...children);
  return result;
}
export const span = (label: string, cls = "") => el("span", cls, label);
export const div = (cls = "", ...children: (Node | string)[]) => el("div", cls, ...children);
export function named<E extends HTMLElement>(node: E, text: string) {
  node.setAttribute("aria-label", text);
  return node;
}

const paths = {
  folder: "M3 19V5h7l2 3h9v3M3 19h16l3-8H6l-3 8Z",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c-5 5-5 13 0 18 5-5 5-13 0-18Z",
  keyboard: "M2 5h20v14H2zM5 9h.2m3.3 0h.2m3.3 0h.2m3.3 0h.2m3.3 0h.2M5 12h.2m3.3 0h.2m3.3 0h.2m3.3 0h.2m3.3 0h.2M8 15h8",
  edit: "M18 13v7H4V6h7m-2 9 1-4 9-9 3 3-9 9-4 1Zm7-10 3 3",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  filter: "M3 7h5m4 0h9M3 17h10m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm5 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  up: "m6 15 6-6 6 6", down: "m6 9 6 6 6-6",
  left: "m15 6-6 6 6 6", right: "m9 6 6 6-6 6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  source: "M4 5h16m-16 5h11M4 15h16M4 20h8",
  history: "M3 5v5h5M4 9a9 9 0 1 1 1 9m7-11v5l3 2",
  translate: "M2 6h12M8 3v3M5 10l6 6m1-10c-1 6-5 10-9 12m9 3 5-12 5 12m-8-4h6",
  eye: "M1.5 12s4-7 10.5-7 10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  book: "M3 5c4-2 6-1 9 0 3-1 5-2 9 0v14c-3-2-6-2-9 0-3-2-6-2-9 0ZM12 5v14",
  check: "m4 12 5 5L20 6",
  checked: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6",
  alert: "m12 3 10 17H2ZM12 9v4m0 3v.1",
  error: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 3v.1",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  close: "M6 6l12 12M6 18 18 6", undo: "m8 5-5 5 5 5M4 10h10a6 6 0 1 1 0 12",
  remove: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.3M3 12h.3M3 18h.3",
  changed: "M3 8h17l-4-4m5 12H4l4 4",
  missing: "M12 6v12m-6-6h12",
  merge: "M5 4v4c0 6 12 2 12 9v3m-4-4 4 4 4-4M5 20v-2c0-2 1-3 3-4m6-4 2-2 1-4",
  copy: "M8 8h12v13H8zM4 16H3V3h12v1",
  file: "M5 3h9l5 5v13H5ZM14 3v6h5m-10 4h6m-6 4h4",
  patch: "M5 3h9l5 5v13H5ZM14 3v6h5m-11 6 3 3 5-6",
};
export type Icon = keyof typeof paths | "beacon" | "harbor";

export function icon(name: Icon) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  if (name === "beacon" || name === "harbor") {
    const use = document.createElementNS(ns, "use");
    use.setAttribute("href", "#" + name);
    svg.setAttribute("class", name);
    svg.setAttribute("viewBox", name === "beacon" ? "0 0 40 40" : "0 0 360 100");
    svg.append(use);
  } else {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", paths[name]);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "icon");
    svg.append(path);
  }
  return svg;
}

export function button(label: string, cls: string, run: () => void, symbol?: Icon, compact = false) {
  const b = named(el("button", cls), label);
  b.type = "button";
  b.addEventListener("click", run);
  if (symbol) b.append(icon(symbol));
  if (compact) b.title = label;
  else b.append(span(label));
  return b;
}
export function choose(label: string, choices: [string, string][], value: string, change: (s: string) => void) {
  const select = named(el("select"), label);
  for (const [key, text] of choices) select.add(new Option(text, key));
  select.value = value;
  select.onchange = () => change(select.value);
  return select;
}

export function stateText(state: State) {
  return { missing: t("Missing", "缺失"), changed: t("Changed", "已变更"), orphan: t("Orphan", "多余"),
    current: t("Current", "无变更") }[state];
}
export function syntaxText(mode: Syntax) {
  return { icu: "ICU", interpolation: t("Interpolation", "插值"), plain: t("Plain text", "纯文本") }[mode];
}
// Textarea values normalize CR and CRLF to LF. Escape all three symbols as
// one reversible alphabet whenever a message contains a carriage return.
export function escapeLines(text: string) {
  return text.replaceAll("\\", "\\\\").replaceAll("\r", "\\r").replaceAll("\n", "\\n");
}
export function restoreLines(text: string) {
  return text.replace(/\\([\\rn])/g, (_, char) => char === "r" ? "\r" : char === "n" ? "\n" : "\\");
}
export const lineHint = () => t(
  "Escaped text · \\r is CR, \\n is LF and \\\\ is one backslash.",
  "转义文本 · \\r 表示回车，\\n 表示换行，\\\\ 表示一个反斜杠。");

// The engine throws plain-text errors. Translate the actionable categories
// for Chinese readers, retaining locations and keys when available.
export function errorText(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error);
  if (document.documentElement.lang === "en" || /^[\p{Script=Han}]/u.test(raw)) return raw;
  const where = raw.match(/ at (\d+):(\d+)/);
  const location = where ? " · 第 " + where[1] + " 行，第 " + where[2] + " 列" : "";
  const key = raw.match(/ at ("\/.*?")\./)?.[1];
  const pointer = key ? " · " + key : "";
  const label = /^(?:Invalid )?previous source\b/.test(raw) ? "旧版原文" :
    /^(?:Invalid )?source\b/.test(raw) ? "原文" : /^(?:Invalid )?target\b/.test(raw) ? "译文" :
    /\bpatch\b/i.test(raw) ? "补丁" : "项目";
  if (/^Patch conflict/.test(raw)) return "补丁冲突，请核对当前项目的原文、旧版原文和译文。" + pointer;
  if (/^Patch \w+ does not match/.test(raw)) return "补丁与项目的语言或消息语法不一致。";
  if (/^Invalid edit/.test(raw)) return "补丁包含未通过检查的译文。" + pointer;
  if (/^(?:Cannot replace|Cannot insert)/.test(raw)) return "无法修改译文的对象层级，请先调整文件结构。" + pointer;
  if (/orphan|delete|No source message/.test(raw)) return "仅可删除多余的译文，新增或修改译文必须有对应的原文。" + pointer;
  if (/^Document is too large/.test(raw)) return "文件超过 64 MiB 的 UTF-8 大小限制，请分批审核。";
  if (/updated target/i.test(raw)) return "合并后的译文超过文件限制，请缩短译文或减少编辑项。";
  if (/glossary/i.test(raw)) return "术语表应为包含非空 source 和 target 字符串的对象数组。";
  if (/duplicate key/i.test(raw)) return label + "中有重复的键。" + location;
  if (/duplicate|conflicting edits/i.test(raw)) return "补丁中存在重复或冲突的修改。";
  if (/limit|exceed|at most/.test(raw)) return "内容超出大小、条目数量或层级限制，请减少内容后重试。";
  if (/language tag/.test(raw)) return "语言标签无效，请使用 en 或 zh-CN 等语言标签。";
  if (/^Syntax/.test(raw)) return "消息语法必须为 icu、interpolation 或 plain。";
  if (/^Invalid .* JSON/.test(raw)) return label + " JSON 格式有误，请检查文件。" + location;
  if (/string or object|string leaves/.test(raw)) return label + "必须是叶节点均为字符串的 JSON 对象。" + pointer;
  if (/unpaired surrogate/.test(raw)) return "文本包含不完整的 Unicode 字符。";
  if (/Pointer/.test(raw)) return "无效的 JSON 指针，请检查键名。";
  return label + "格式有误，请核对文件类型、版本及必需字段。";
}
export function issueText(issue: Issue) {
  const cn: Record<Issue["code"], string> = {
    missing: "缺少译文，请填写后再批准。", changed: "原文已变更，请确认译文仍然准确。",
    orphan: "当前原文中不存在此键。删除前请确认是否仍在使用。", empty: "原文不为空，请填写译文。",
    "source-syntax": "原文语法有误，请修正源文件。", "target-syntax": "译文语法有误，请检查消息格式。",
    "missing-argument": "译文缺少参数", "extra-argument": "译文有多余的参数", "argument-type": "参数类型不一致",
    "tag-mismatch": "富文本标签与原文不一致", "selector-mismatch": "分支选项与原文不一致",
    "offset-mismatch": "复数偏移量与原文不一致", term: "用词与术语表不一致",
    "edge-space": "首尾空格与原文不一致。", unchanged: "译文与原文完全相同。",
  };
  return t(issue.message, cn[issue.code] + (issue.detail ? " · " + issue.detail : ""));
}

// Word diff with a bounded table. For lengthy inputs mark just the changed middle.
export function comparison(previous: string, source: string) {
  const tokenize = (s: string) => s.match(/\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}\p{M}_])+|\s+|./gu) || [];
  const a = tokenize(previous), b = tokenize(source);
  const old = new Set<number>(), current = new Set<number>();
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && a[start] === b[start]) {
    old.add(start); current.add(start++);
  }
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    old.add(--endA); current.add(--endB);
  }
  if ((endA - start + 1) * (endB - start + 1) <= 100_000) {
    const width = endB - start + 1;
    const lcs = new Uint16Array((endA - start + 1) * width);
    for (let i = endA - 1; i >= start; i--) {
      for (let j = endB - 1; j >= start; j--) {
        const k = (i - start) * width + j - start;
        lcs[k] = a[i] === b[j] ? 1 + lcs[k + width + 1] : Math.max(lcs[k + 1], lcs[k + width]);
      }
    }
    let i = start, j = start;
    while (i < endA && j < endB) {
      const k = (i - start) * width + j - start;
      if (a[i] === b[j]) { old.add(i++); current.add(j++); }
      else if (lcs[k + width] > lcs[k + 1]) i++;
      else j++;
    }
  }
  function highlight(parts: string[], same: Set<number>, tag: "del" | "ins") {
    const result = document.createDocumentFragment();
    for (let i = 0; i < parts.length;) {
      const from = i++;
      while (i < parts.length && same.has(i) === same.has(from)) i++;
      const text = parts.slice(from, i).join("");
      result.append(same.has(from) ? text : el(tag, "", text));
    }
    return result;
  }
  return [highlight(a, old, "del"), highlight(b, current, "ins")];
}

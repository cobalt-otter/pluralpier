import { preview } from "../src/index.js";
import type { Entry, Preview, Argument } from "../src/index.js";
import { button, div, el, icon, named, span, syntaxText, t } from "./ui.js";
import type { Review } from "./review.js";

// Preview state never enters a patch. Both messages see the same sample values.
export function previewPanel(review: Review, entry: Entry) {
  const { sourceLocale, targetLocale, syntax } = review.project;
  const samples = review.samples.get(entry.key) ?? Object.create(null);
  const card = div("paper preview", icon("harbor"));
  const controls = div("samples");
  const panel = el("section", "preview-panel",
    div("line section-name", icon("eye"), t("Live preview", "实时预览"), span(syntaxText(syntax), "locale push")),
    card, controls);
  let lastArgs = "";

  function format(raw: string | null, lang: string, values: Preview["values"]) {
    const text = el("p", "message");
    text.lang = lang;
    text.dir = "auto";
    const body = div("rendered", span(lang, "small-label"), text);
    let result: Preview | undefined;
    if (raw === null) {
      text.classList.add("muted");
      text.textContent = t("No message", "暂无消息");
    } else {
      try {
        result = preview(raw, lang, syntax, values);
        // Render a lone CR as a visible break. This presentation string never
        // flows back to the editor, the message checks or the exported files.
        text.textContent = result.text.replace(/\r\n?/g, "\n") || t("(empty)", "（空）");
        if (!result.text) text.classList.add("muted");
      } catch (error) {
        text.classList.add("invalid");
        text.textContent = t("Cannot preview", "无法预览") + " · " + String((error as Error).message);
      }
    }
    return { body, result };
  }
  function sampleInput(arg: Argument, initial: string | number) {
    const numeric = arg.kind !== "select" && arg.kind !== "string";
    const input = named(el("input"), arg.name);
    input.type = numeric ? "number" : "text";
    input.step = "any";
    input.value = String(initial);
    input.autocomplete = "off";
    const hint = {
      string: t("text", "文本"), number: t("number", "数字"), plural: t("plural", "复数"),
      ordinal: t("ordinal", "序数"), select: t("select", "选项"),
      date: t("UTC (ms)", "UTC 毫秒"), time: t("UTC (ms)", "UTC 毫秒"),
    }[arg.kind];
    const row = div("sample-row", el("label", "", div("line", el("code", "", arg.name),
      span(hint, "muted push")), input));
    const presets = div("line wrap presets");
    let values: (number | string)[] = [];
    if (arg.kind === "select") values = arg.options ?? [];
    if (arg.kind === "plural" || arg.kind === "ordinal") {
      const exact = (arg.options ?? []).filter(v => /^=-?\d+$/.test(v)).map(v => Number(v.slice(1)));
      values = [...new Set([0, 1, 2, 5, ...exact])];
    }
    function update() {
      if (numeric && !Number.isFinite(input.valueAsNumber)) {
        delete samples[arg.name];
      } else {
        samples[arg.name] = numeric ? input.valueAsNumber : input.value;
      }
      review.samples.set(entry.key, samples);
      pressed();
      refresh();
    }
    function pressed() {
      for (const b of presets.children) b.setAttribute("aria-pressed", String(input.value === b.textContent));
    }
    if (values.length) {
      for (const value of values) {
        presets.append(button(String(value), "preset", () => { input.value = String(value); update(); }));
      }
      row.append(presets);
      pressed();
    }
    input.oninput = update;
    return row;
  }

  function refresh() {
    const source = format(entry.source, sourceLocale, samples);
    const raw = review.drafts.get(entry.key) ?? entry.target;
    const target = format(raw, targetLocale, Object.assign(Object.create(null), source.result?.values, samples));
    card.replaceChildren(icon("harbor"), source.body, target.body);
    const args = new Map<string, Argument>();
    for (const arg of [...entry.arguments, ...target.result?.arguments ?? []]) {
      const existing = args.get(arg.name);
      if (!existing) args.set(arg.name, arg);
      else if (arg.options) args.set(arg.name, {
        ...existing, options: [...new Set([...existing.options ?? [], ...arg.options])],
      });
    }
    const signature = JSON.stringify([...args.values()]);
    if (lastArgs === signature) return;
    lastArgs = signature;
    controls.replaceChildren();
    if (!args.size) return;
    controls.append(div("line section-name", t("Sample values", "示例值"),
      button(t("Reset", "重置"), "link push", () => {
        for (const key of Object.keys(samples)) delete samples[key];
        lastArgs = "";
        refresh();
      })));
    for (const arg of args.values()) {
      const value = samples[arg.name] ?? source.result?.values[arg.name] ?? target.result?.values[arg.name] ?? "";
      controls.append(sampleInput(arg, value));
    }
  }
  refresh();
  return { panel, refresh };
}

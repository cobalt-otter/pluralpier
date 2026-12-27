import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { IntlMessageFormat } from "intl-messageformat";
import type { Argument, Preview, Syntax } from "../protocol.js";
import { checkLocale, checkSyntax, describe, record, stringField } from "./validation.js";

type Kind = Argument["kind"];
type Values = Preview["values"];
const MAX_ARGUMENTS = 256;
const MAX_TOKENS = 2048;
const MAX_PREVIEW = 1_048_576;
const pluralCategories = new Set(["zero", "one", "two", "few", "many", "other"]);
const priority: Record<Kind, number> = {
  string: 0, select: 1, number: 2, date: 3, time: 3, plural: 4, ordinal: 4,
};

interface Usage {
  kinds: Set<Kind>;
  options: Set<string>;
  selectors: Set<string>;
  offsets: Set<number>;
  groupOffsets: Set<string>;
  occurrences: number;
  kind: Kind;
}

export interface Message {
  uses: Map<string, Usage>;
  tags: Set<string>;
  arguments: Argument[];
}

// Double braces reserve an entire placeholder. Single braces are ordinary text.
// Build the same literal/argument representation used by the ICU visitor.
function interpolate(text: string): MessageFormatElement[] {
  const result: MessageFormatElement[] = [];
  const delimiters = /{{|}}/g;
  let cursor = 0;
  for (let token = delimiters.exec(text); token; token = delimiters.exec(text)) {
    const start = token.index;
    const end = delimiters.exec(text);
    if (token[0] !== "{{" || end?.[0] !== "}}" || text[end.index + 2] === "}") {
      throw new Error(`Unmatched double braces at character ${start + 1}.`);
    }
    const name = text.slice(start + 2, end.index).trim();
    if (!/^[\p{L}\p{M}\p{N}_$-]+(?:\.[\p{L}\p{M}\p{N}_$-]+)*$/u.test(name)) {
      throw new Error(`Invalid interpolation name at character ${start + 1}.`);
    }
    if (start > cursor) result.push({ type: TYPE.literal, value: text.slice(cursor, start) });
    result.push({ type: TYPE.argument, value: name });
    cursor = end.index + 2;
  }
  if (cursor < text.length) result.push({ type: TYPE.literal, value: text.slice(cursor) });
  return result;
}

function icu(text: string, locale: Intl.Locale): MessageFormatElement[] {
  try {
    return parse(text, { locale, captureLocation: true, requiresOtherClause: true });
  } catch (error) {
    if (error instanceof SyntaxError && "location" in error) {
      const { line, column } = (error.location as { start: { line: number; column: number } }).start;
      const reason = error.message.toLowerCase().replaceAll("_", " ");
      throw new Error(`Invalid ICU message at ${line}:${column} (${reason}).`);
    }
    if (error instanceof RangeError) throw new Error("ICU message is too complex or deeply nested.");
    throw new Error("Invalid ICU message or format skeleton.");
  }
}

// The parser can return syntactically valid skeletons that Intl cannot format.
// Check every branch, amortizing repeated skeletons within this locale only.
function checkFormat(el: MessageFormatElement, locale: Intl.Locale, valid: Set<string>) {
  if (el.type !== TYPE.number && el.type !== TYPE.date && el.type !== TYPE.time) return;
  if (el.type === TYPE.number && el.style === "currency") {
    throw new Error("Currency requires a currency code, for example ::currency/USD.");
  }
  if (!el.style || typeof el.style === "string") return;
  const options = el.style.parsedOptions;
  const key = el.type + JSON.stringify(options);
  if (valid.has(key)) return;
  try {
    if (el.type === TYPE.number) {
      new Intl.NumberFormat(locale.toString(), options as Intl.NumberFormatOptions);
    } else {
      new Intl.DateTimeFormat(locale.toString(), { ...options, timeZone: "UTC" });
    }
  } catch {
    const type = el.type === TYPE.number ? "number" : "date/time";
    throw new Error(`Invalid ${type} format for ${describe(el.value)}.`);
  }
  if (valid.size < 512) valid.add(key);
}

export function analyzer(locale: Intl.Locale, syntax: Syntax): (text: string) => Message {
  const validFormats = new Set<string>();
  return text => compile(text, locale, syntax, validFormats);
}

function compile(text: string, locale: Intl.Locale, syntax: Syntax, validFormats: Set<string>):
    Message & { ast: MessageFormatElement[] } {
  const ast: MessageFormatElement[] = syntax === "icu" ? icu(text, locale)
    : syntax === "interpolation" ? interpolate(text) : [{ type: TYPE.literal, value: text }];
  const uses = new Map<string, Usage>();
  const tags = new Set<string>();
  let count = 0;
  function element() {
    if (++count > MAX_TOKENS) throw new Error(`Message exceeds ${MAX_TOKENS} elements.`);
  }

  function walk(elements: MessageFormatElement[], depth: number) {
    if (depth > 64) throw new Error("Message nesting exceeds 64 levels.");
    for (const el of elements) {
      element();
      if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
      if (el.type === TYPE.tag) {
        tags.add(el.value);
        walk(el.children, depth + 1);
        continue;
      }
      checkFormat(el, locale, validFormats);
      const name = el.value;
      const kind = el.type === TYPE.plural ? el.pluralType === "ordinal" ? "ordinal" : "plural"
        : el.type === TYPE.argument ? "string" : el.type === TYPE.select ? "select"
        : el.type === TYPE.number ? "number" : el.type === TYPE.date ? "date" : "time";
      let usage = uses.get(name);
      if (!usage) {
        if (uses.size >= MAX_ARGUMENTS) throw new Error(`Message exceeds ${MAX_ARGUMENTS} arguments.`);
        usage = {
          kinds: new Set(), options: new Set(), selectors: new Set(), offsets: new Set(),
          groupOffsets: new Set(), kind, occurrences: 0,
        };
        uses.set(name, usage);
      }
      // One control per name, but compare *all* uses including unformatted ones.
      if (priority[kind] > priority[usage.kind]) usage.kind = kind;
      usage.kinds.add(kind);
      usage.occurrences++;
      if (el.type !== TYPE.plural && el.type !== TYPE.select) continue;

      // Numeric select keys are reordered by Object.keys. Restore source order.
      const options = Object.entries(el.options).sort((a, b) =>
        a[1].location!.start.offset - b[1].location!.start.offset);
      const required: string[] = [];
      for (const [selector, option] of options) {
        element();
        if (el.type === TYPE.select || selector.startsWith("=")) {
          if (el.type === TYPE.plural && selector !== "=" + Number(selector.slice(1))) {
            throw new Error(`Use a canonical exact plural selector instead of ${describe(selector)}.`);
          }
          required.push(selector);
        } else if (!pluralCategories.has(selector)) {
          throw new Error(`Invalid plural category ${describe(selector)} for ${describe(name)}.`);
        }
        usage.options.add(selector);
        walk(option.value, depth + 1);
      }
      // Keep selector groups separate when the same variable controls several
      // choices. Translators can reorder choices and adapt named plural forms.
      const group = JSON.stringify([kind, required.sort()]);
      usage.selectors.add(group);
      if (el.type === TYPE.plural) {
        if (el.offset < 0) throw new Error(`Negative plural offset for ${describe(name)}.`);
        usage.offsets.add(el.offset);
        usage.groupOffsets.add(JSON.stringify([group, el.offset]));
      }
    }
  }
  walk(ast, 0);
  const args: Argument[] = [];
  for (const [name, { kind, options }] of uses) {
    if (tags.has(name)) throw new Error(`${describe(name)} cannot be both a tag and a value.`);
    args.push(options.size ? { name, kind, options: [...options] } : { name, kind });
  }
  return { ast, uses, tags, arguments: args };
}

function example(arg: Argument, supplied: Values): string | number {
  const { name, kind } = arg;
  const value = Object.hasOwn(supplied, name) ? supplied[name] : undefined;
  if (kind === "string") return value ?? "Alex";
  if (kind === "select") return value ?? arg.options?.[0] ?? "other";
  const date = kind === "date" || kind === "time";
  if (value === undefined) return date ? Date.UTC(2025, 0, 15, 12, 30) : 2;
  const n = typeof value === "string" && !value.trim() ? NaN : Number(value);
  if (!Number.isFinite(n)) throw new Error(`Expected a finite number for ${describe(name)}.`);
  if (date && Number.isNaN(new Date(n).getTime())) throw new Error(`Invalid timestamp for ${describe(name)}.`);
  return n;
}

export function preview(text: string, locale: string, syntax: Syntax, values: Values = {}): Preview {
  stringField(text, "Preview text");
  checkSyntax(syntax);
  const language = checkLocale(locale, "preview locale");
  record(values, "preview values");
  const entries = Object.entries(values);
  if (entries.length > MAX_ARGUMENTS) throw new Error("Too many preview values.");
  for (const [key, value] of entries) {
    stringField(key, "Preview argument");
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error(`Expected a finite number for ${describe(key)}.`);
    } else stringField(value, `Preview value for ${describe(key)}`);
  }

  const message = compile(text, language, syntax, new Set());
  let length = text.length;
  const samples = Object.fromEntries(message.arguments.map(arg => {
    const value = example(arg, values);
    length += String(value).length * message.uses.get(arg.name)!.occurrences;
    return [arg.name, value];
  }));
  if (length > MAX_PREVIEW) throw new Error("Preview expansion is too large.");

  // Only internally created functions can handle tags. No HTML is constructed.
  const data = Object.create(null) as Record<string, string | number | ((parts: string[]) => string)>;
  for (const [name, value] of Object.entries(samples)) data[name] = value;
  for (const tag of message.tags) data[tag] = parts => parts.join("");
  let formatted: string;
  try {
    const formatter = new IntlMessageFormat(message.ast, locale, undefined, {
      formatters: {
        getNumberFormat: (locales, options) => new Intl.NumberFormat(locales, options as Intl.NumberFormatOptions),
        getDateTimeFormat: (locales, options) => new Intl.DateTimeFormat(locales, { ...options, timeZone: "UTC" }),
        getPluralRules: (locales, options) => new Intl.PluralRules(locales, options),
      },
    });
    const result = formatter.format<string>(data);
    formatted = Array.isArray(result) ? result.join("") : result;
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 160) : "Invalid format";
    throw new Error(`Could not format preview. ${reason}`);
  }
  if (formatted.length > MAX_PREVIEW) throw new Error("Preview expansion is too large.");
  return { text: formatted, arguments: message.arguments, values: samples };
}

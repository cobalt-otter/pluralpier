# Review translations in PluralPier

Open `site/index.html` with its neighboring files in place, or open the standalone `portable/pluralpier.html` from a release. Both work from disk in a modern browser. No server, account or translation service is involved. In a source checkout, run `npm ci --ignore-scripts` and `npm run build:web` first.

**Save before you close the tab.** Reviews live in memory. Download the original project and a checked patch to resume later. Approve the drafts you want to keep before exporting. Closing or reloading the tab loses drafts, approvals and preview samples.

## Try the festival review

1. Open the demo at `/tickets/refund`. The previous English message allowed 48 hours. The current message says 2 hours. The translation still says 48. Compare the marked words, update the Chinese text to use 2 and check both messages in **Live preview**.
2. Choose **Approve & next**. Only a person can approve a translation. Approval records a decision even if you keep the text unchanged.
3. At `/booking/count`, try the **0**, **1** and **2** samples. As a starting point, enter this translation and check the empty and nonempty cases before approving.

   ```text
   {count, plural, =0 {尚未选票} other {已选 # 张票}}
   ```

4. At `/booking/primary`, **Use suggestion** copies a translation from the old `/booking/reserveButton` key into a draft. The old key stays in the file. At `/entrance/lost`, the suggestion comes from another current message with identical source text.
5. Open **Edits** to see drafts and approved changes. Use **Go to key** to inspect a translation. **Edit again** withdraws approval and keeps the text for editing. **Undo** in Edits restores the original value, including an orphan queued for deletion.

Switch between English and 简体中文 in the header without changing your project locales. On a phone, the folder opens files, the pencil opens Edits, and the download icon opens Export. Tap **Queue** to search or filter. The preview follows the editor on narrow screens.

## Open your own data

Use **Open files → Project** to read a PluralPier project. To make one from catalogs, choose **Open files → Catalogs**.

- Enter source and target language tags such as `en-GB` and `fr`.
- Choose two strict UTF-8 JSON objects. Each leaf must be a string. An empty translation catalog can contain just `{}`. Arrays, comments and duplicate names are invalid.
- Supply the **previous source** to detect wording changes and moves. It should be the source used for the original translation.
- An optional glossary is a JSON array like `[{"source":"wristband","target":"腕带"}]`. Matching terms appear beside the editor. **View all** shows the full list.
- Select **ICU** for MessageFormat, **Interpolation** for double braces such as `{{user.name}}`, or **Plain text** for literal braces. Then choose **Create project**.

A failed import leaves your session in place. Opening a different project, including the demo, asks before discarding edits. The file picker accepts files up to 64 MiB each. The complete project must also fit in 64 MiB of UTF-8 JSON, including the previous source and glossary. If the three catalogs together are too large, split them into matching groups of keys. See the [engine limits](engine.md#resource-limits) for additional document, catalog and message bounds.

A UTF-8 byte order mark at the start of a catalog is preserved. An updated translation retains the original target file's mark. The browser strips a leading mark from project, patch and glossary wrappers when reading them.

## Work through the queue

Search by key, current or previous source, translation or draft text. Each key is a JSON Pointer. The literal property `cart.total` appears as `/cart.total`, while the nested property appears as `/cart/total`. A slash in a property name becomes `~1` and a tilde becomes `~0`.

The queue puts source changes and missing translations first. Large queues show 80 keys per page. **Issues** counts keys with findings. The footer counts individual errors and warnings, so one key can contribute several findings. Select a footer count to filter. The totals include approvals and exclude pending drafts. The editor checks your draft as you type.

| Filter | Meaning |
| --- | --- |
| Changed | Compare the previous and current source. Review the meaning even when the translation passes every structural check. |
| Missing | The translation key is absent. An existing empty string is a separate case. |
| Orphan | The translation has no current source. Keep it by default. To remove it, choose **Delete orphan**, then confirm. |
| Current | No outstanding source change was detected. There can still be errors or warnings. |
| Errors / Warnings | Errors block approval of the affected key. Warnings call for judgment, including glossary, whitespace and unchanged-copy checks. |
| Suggestions | A matching source can supply a draft. Verify context, tone and terminology before approval. |
| Drafts / Approved | Return to work in progress or revisit approved translations. Deleted orphans appear under **Edits**. |

Long source differences may be shown as one changed span. **Copy source** can seed an editable draft with the original placeholders. Sample values are shared across both preview languages and kept per key. Choose a select label, use a suggested number or type a custom value. Date and time examples use UTC milliseconds since the Unix epoch. Preview renders text only. Browser locale data can affect formatting.

### Messages with carriage returns

When a translation contains a carriage return, the editor switches to **Escaped text**. This prevents the browser from silently converting the message's line endings. The editor shows `\r` for a carriage return, `\n` for a line feed and `\\` for one literal backslash. Keep `\r\n` together to preserve a Windows line break. Pressing Enter inserts a line feed. Live preview uses the decoded text.

Messages with ordinary line feeds alone remain plain, so you can edit them as multiline text. **Use suggestion** and **Copy source** transfer the exact message. The hint above the editor tells you when to use escapes.

## Save, exchange and resume

**Export** offers three independent downloads. None overwrites the input files.

| Download | Contents |
| --- | --- |
| Original project | Original catalogs and settings, plus any previous source and glossary. Save this as the basis for patches. |
| Checked patch | Approved edits, confirmations and explicit deletions with the exact original strings required for verification. |
| Updated translation | Complete target JSON with approved edits applied. Unreviewed keys can still have issues. This file carries no approval history. |

Keep these files private if they contain sensitive text. A patch cannot establish who created it. To resume or inspect someone else's edits, open the original project and choose **Open files → Patch**. Choose **Check patch**, inspect the proposed values and deletion count, then **Apply to review**. Finish by exporting the updated translation when ready.

The engine verifies language tags, syntax, original translations and both source versions at the edited keys. A stale patch, an invalid edit or a conflict with a local draft or different approval stops the whole import. Unrelated work stays in the session. If you see a conflict, check the key and project version before trying again.

Every approval and patch merge checks the combined translation against catalog limits and the complete patch against the 64 MiB UTF-8 limit. Near that limit the browser may save compact JSON. A failed check leaves your previous approvals and drafts intact. You can still download those approvals.

Sometimes a longer translation fits only because another was shortened. Undoing the shorter one alone could exceed the limit. Undo a longer one first, or choose **Edits → Withdraw all approvals** and confirm. This returns text changes to drafts, restores deleted keys and clears confirmations. Existing drafts remain available.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `/` | Focus search outside a text field |
| `Enter` in search | Open the selected translation |
| `Alt ↑` / `Alt ↓` | Previous / next key in the filtered queue |
| `Ctrl Enter` or `⌘ Enter` | Approve and advance when the translation is eligible |
| `Esc` | Leave the editor or close a dialog |
| `?` | Show shortcut help outside a text field |

For format details and validation boundaries, see the [review model](contract.md) and [engine reference](engine.md).

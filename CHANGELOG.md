# Changelog

## 0.16.2

### Fixed

- Types for `require()` under `moduleResolution: node16` and `nodenext`. A CommonJS host read `dist/index.d.ts` as ESM ("Masquerading as ESM"). The build now writes a `.d.cts` twin of every declaration (relative specifiers point at `.cjs`) and `exports["."].require.types` points at `dist/index.d.cts`.

### Changed

- `sideEffects: ["**/*.css"]`: bundlers can tree-shake the JS, while `@dskripchenko/wysiwyg/style.css` is kept. The entry has no import-time side effects.
- `engines.node: ">=20"`, the versions CI runs.
- Dev dependencies updated for `npm audit` (vue 3.5.48, vitest 5, vue-tsc 3). `npm audit --omit=dev` reports 0 vulnerabilities; nothing in the published package changed except the declaration maps. 12 moderate dev-only advisories remain (ReDoS-type, in the `vite-plugin-dts` and `@vue/test-utils` chains). `vite-plugin-dts` 5 was not adopted: it loosens the published `.vue.d.ts` types.

## 0.16.1

### Fixed

- Types under `moduleResolution: node16` and `nodenext` (#28). The published `.d.ts` files re-exported `./X.vue` and used extensionless relative specifiers, which those resolutions do not resolve: a project got TS2307 and TS2834, or, with `skipLibCheck`, every export of the package as `any`. The relative specifiers in the declarations now carry the `.js` extension of the file that exists (`./DskWysiwyg.vue.js`, `./engine/index.js`), which `bundler` resolution reads too.

### Changed

- The declarations of the tests (`dist/__tests__`) are no longer published.

## 0.16.0

### Added

- `bubbleActions` — the host's own buttons at the end of the bubble, after a divider: an icon and a label each (`{ key, label, icon?, run }`). A press keeps the selection; `run({ text, block })` gets the selected text and the index of the top-level block the selection starts in. Without `bubble` the bubble shows the actions alone.
- `blockHandles` — a «+» and a «⋮⋮» grip in the gutter left of the block under the pointer (or with the caret). «+» adds a paragraph below with the slash menu open; dragging the grip (pointer events: mouse, pen, touch) moves the block, with a line where it lands; a click on the grip opens a keyboard-operable menu — move up, move down, duplicate, delete. Each change is one undo step and emits `update:modelValue`. Not in readonly or source mode, nor on screens under 600px; a frameless editor puts the handles in the page's margin. Labels in the new `blocks` group; `--dsk-wysiwyg-handles-gutter`, `--dsk-wysiwyg-drop-color`.
- An open block with a preview is a framed block: a header with the language and the code's first word (`mermaid · stateDiagram-v2`) and a toggle, *Source and preview* / *Preview only*. With the source, the code is beside its preview, which follows typing; under 600px they stack. *Preview only* hides the code until a click on the preview. The stored HTML is unchanged — still a plain code block. Labels in the new `preview` group.
- Co-editing. A `modelValue` changed outside is patched in instead of set: only the top-level blocks that differ are replaced, so a caret in an untouched block stays where it is, and a caret in a replaced block is put back by its block index and offset (`controller.patchContent(html)`). The history is rebased on the patched content — the undo and redo stacks are cleared, so the local undo never takes back a change from outside, and steps before it can no longer be undone.
- `caret` event — `{ block, offset } | null`, the top-level block and the character offset in its text, at most every 100ms; `null` when the editor loses the focus.
- `remoteCarets` — other people's carets drawn in an overlay (`{ id, name, color?, block, offset? }`): a thin line in their colour with the name in a flag above it, a palette colour by `id` when none is given. It never touches the content or the value, and follows typing, resizing and scrolling.
- Controller: `patchContent(html)`, `caretPosition()`, `moveBlock(from, to)`, `duplicateBlock(index)`, `removeBlock(index)`. Types: `BubbleAction`, `RemoteCaret`, `CaretPosition`, `WysiwygBlockLabels`, `WysiwygPreviewLabels`.

### Changed

- The previews follow typing after 250ms instead of 150ms.

## 0.15.0

### Added

- `bubble` — a compact toolbar floating above a non-collapsed selection in the content: `true` for bold, italic, underline, strike, inline code, link, heading 2 and bullet list, or the `ToolbarItem[]` to show. Centred above the selection (below it when there is no room above), kept inside the editor and placed relative to its root, so it follows a scrolling page and a scrolling content. It hides when the selection collapses, leaves the editor, or on Escape, and is not shown in source mode or readonly; a press on its buttons keeps the selection. A dark pill by default, themed through `--dsk-wysiwyg-bubble-bg`, `-fg`, `-border`, `-radius`, `-shadow`, `-hover-bg`, `-active-bg`, `-active-fg`, `-divider` and `-z`; a shade lighter with an edge in the dark theme.
- `frameless` — no border, radius, background or padding around the content, a toolbar without a background, and the page's text colour and size (`.dsk-wysiwyg--frameless`; `--dsk-wysiwyg-frameless-padding` sets the padding back). Fullscreen keeps its own background and padding. A frameless editor has no resize handle.

### Fixed

- Line breaks between blocks in the given HTML (`</p>\n<h2>`) no longer show as empty lines in the content.

## 0.14.1

### Fixed

- Links in the content take the kit's accent (`--uid-accent`) when the host uses `@dskripchenko/ui`, the colour the kit's renderer gives them on a page; without the kit they stay blue. The dark palettes had no link colour of their own, so links stayed dark blue on a dark background: they now fall back to a light blue. `--dsk-wysiwyg-link-color` still overrides both.
- An internal link (`[[note]]`, `a.uid-markdown__wikilink`) is underlined dotted, as the kit draws it, instead of the browser's solid line.

## 0.14.0

### Added

- Block ids. ` ^id` at the end of a paragraph, heading, list item or table cell (letters, digits and dashes, at least one letter) is an island in the editor — `<span data-block-id="id">` — drawn as a quiet `^id` mark that cannot be typed into. It stays at the end of its block: text typed after it goes before it, both on screen and in what the editor gives out. `htmlToMarkdown` writes it back as ` ^id`. The sanitizer turns a trailing ` ^id` in the text, and the attributes `@dskripchenko/ui` 1.30+ puts on a block (`data-block-id`, `id="^id"`), into the island, and keeps `data-block-id` only when it is a valid id.

### Changed

- The development copy of `@dskripchenko/ui` is 1.31 (the peer range stays `^1.0`).

## 0.13.1

### Fixed

- The kit (`@dskripchenko/ui`) is loaded with its exports named at the import (`const { UidIcon } = await import(...)`) instead of read off the module object. A bundler could not tell which parts were used and kept the whole kit in the application: an app using only some components grew by every component of the kit.

## 0.13.0

### Added

- Task lists. `- [ ]` / `- [x]` items are edited as list items with a box to tick (`<li data-checked="true|false">`, the box drawn in the list's gutter): a click on the box ticks or unticks it, `[ ] ` or `[x] ` typed at the start of a list item makes it a task, **Task list** in the slash menu (`/tasks`, `/todo`) turns a list into tasks and back (`chain().taskList()`), and Enter after a task starts an unticked one. `htmlToMarkdown` writes them back as GFM (`- [x] `, `1. [ ] `, nested too). The sanitizer turns a checkbox opening a list item — as Markdown renderers and GitHub write one — into the item's state, and keeps `data-checked` (normalised to `true` / `false`).
- CSS variables for the box: `--dsk-wysiwyg-task-border`, `--dsk-wysiwyg-task-checked`, `--dsk-wysiwyg-task-done`.

## 0.12.0

### Added

- Embedded notes (`![[note]]`, `![[note#heading]]`, as `@dskripchenko/ui` 1.28 draws them) survive the visual mode: `span.uid-markdown__embed[data-embed]` is kept and written back as `![[…]]`, whatever the host drew in it.

## 0.11.0

### Added

- Tags (`#todo`, `#work/urgent`, as `@dskripchenko/ui` 1.27 draws them) survive the visual mode: the sanitizer keeps `span.uid-markdown__tag[data-tag]`, `htmlToMarkdown` writes them back as `#tag` with their characters unescaped.

### Fixed

- A line starting with `#tag` is no longer escaped as if it were a heading: `#` is escaped only before a space or alone.

## 0.10.1

### Changed

- `@dskripchenko/syntax` 0.4: LaTeX code blocks (`latex`, `tex`, `math`) are highlighted.

## 0.10.0

### Added

- TeX formulas, as `@dskripchenko/ui` 1.26 renders them (`$…$`, `$$…$$`): in the visual mode each is an island — `<span data-math="TeX" data-display="inline|block">` — drawn as MathML by `@dskripchenko/math` (now a dependency), not editable inside; a double click edits its TeX (`labels.mathPrompt`), the slash menu's **Formula** inserts one, `insertMath(tex, block)` from code. `htmlToMarkdown` writes them back as `$…$` and `$$` blocks; pasted MathML with its TeX becomes an island, nothing else of it is kept.
- `==highlighted==` text: `<mark>` is kept and written back as `==…==`.

### Fixed

- Dollars and `==` in plain text are escaped only where they would be read as a formula or a highlight: a price ($5 and $10) stays as written.
- A `<br>` closing a paragraph (the browser's placeholder for an empty line) is no longer written as a hard break `\`.

## 0.9.0

### Added

- Internal links (`[[note]]`, `[[note#heading]]`, `[[note|text]]`, as `@dskripchenko/ui` 1.25 renders them) survive the visual mode: the sanitizer keeps `data-wikilink`, `htmlToMarkdown` writes them back as `[[…]]` — with the link's own text only when it was changed — and `[[note]]` typed as text is not escaped.

## 0.8.1

### Fixed

- `htmlToMarkdown` keeps the source's soft line breaks: a paragraph, a list item or a quote wrapped in the file stays wrapped where it was, so a save after an edit in the visual mode changes only the edit (it used to join every wrapped paragraph into one line). A list item's next lines stay indented under its marker.

## 0.8.0

### Changed

- Code blocks and the source view are highlighted through `@dskripchenko/syntax` (now a dependency): some 35 languages and formats instead of eight — Python, Go, Rust, Java, C#, SQL, YAML, shell, diff and others, with their usual aliases (`py`, `yml`, `sh`, `postgresql`) — and nested code read properly (a script inside HTML, a variable inside a string). `highlight(code, language)` and the `dsk-tok-*` classes stay as they were.

## 0.7.0

### Added

- `toolbarTarget` — show the toolbar in the host's own element (or the one a CSS selector finds) instead of above the content: a bar of the application, a floating panel. It stays the editor's toolbar, with the editor's tokens and dark theme, and goes back above the content when the target is not in the document.

## 0.6.0

### Changed
- **`htmlToMarkdown` writes Markdown that converts back to the same
  document.** Text is escaped only where a character would mean markup —
  dots, dashes and brackets stay as written (`1.5`, `a-b`, `(net)` used to
  come out as `1\.5`, `a\-b`, `\(net\)`). Lists nest by indentation and keep
  several paragraphs in an item; tables become GFM tables with the column
  alignment; headings h1–h6; link and image titles; inline code and fences
  with as many backticks as the content needs; `<br>` is a hard break;
  `mark`, `sup`, `sub` stay as HTML. Converting the result once more changes
  nothing.
- **Table cells keep their alignment**: the sanitizer leaves `text-align`
  on `<td>` / `<th>` (and drops the rest of their style).

## 0.5.3 — 2026-10-26

### Changed
- **The toolbar icons are bundled.** The toolbar imports its lucide icons
  directly and the build bundles them (the ISC notice is kept), instead of a
  run-time `import('lucide-vue-next')`: the editor loads from an ESM CDN
  without `lucide-vue-next` in the import map. They still draw through the
  kit's `UidIcon`; without the kit the buttons keep their text symbols.

## 0.5.2 — 2026-10-26

### Fixed
- **Typing after a block change goes into the new block.** Turning a block
  into a heading, a quote, a paragraph or a list (from the slash menu or the
  toolbar) moved its content into a new element but left the selection in the
  detached old one: Chromium then typed into the previous paragraph, WebKit
  outside any block. The selection is now carried over as text offsets, and an
  empty block gets a `<br>` so the caret has a line to stand on. Choosing a
  slash item with Enter on an empty line is the common case.

## 0.5.1 — 2026-10-26

### Added
- **Localisable UI.** The toolbar's titles and aria-label, the slash menu's
  items and hints, the fullscreen and source buttons, the link prompt and the
  placeholder come in English and Russian. `locale` (`'en' | 'ru'`) and
  `labels` (a partial override: `{ placeholder, toolbar: {…}, slash: {…} }`)
  on `DskWysiwyg`, `DskWysiwygToolbar` and `DskWysiwygSlashMenu`. Without a
  `locale` the editor follows the @dskripchenko/ui kit's locale when the kit
  is installed and a provider is above it (`ru*` → Russian, else English).
  The kit stays an optional peer; the editor gains no dependency.
- Exports `wysiwygEn`, `wysiwygRu`, `wysiwygLocales`, `localeFromCode`,
  `resolveLabels` and the types `WysiwygLocale`, `WysiwygLabels`,
  `WysiwygPartialLabels`, `WysiwygToolbarLabels`, `WysiwygSlashLabels`.
- `./package.json` in the package's `exports`.

### Fixed
- The slash menu opens on a query in any script (`/цит`), not only in ASCII
  letters — so a Russian UI filters by its own labels.

### Changed
- With neither a `locale` nor a kit provider the UI is English (it was
  Russian). Pass `locale="ru"` to keep the old strings.

## 0.5.0 — 2026-10-25

### Added
- **Fullscreen.** A `fullscreen` toolbar item (in the default set, after
  `source`) spreads the editor over the window; Escape or the button leaves
  it, the page under it does not scroll, and a wide screen keeps the text in a
  readable column. `setFullscreen(on)`, `toggleFullscreen()` and `fullscreen`
  on the component's ref, the `fullscreen-change` event, and
  `--dsk-wysiwyg-fullscreen-z` for hosts with fixed layers of their own.

## 0.4.0 — 2026-10-25

### Added
- **Live blocks.** A block renderer may answer `{ mount }` instead of
  `{ html }`: the island then holds the host's widget — a form, a request
  builder — which edits the block through `setCode(code)` (one history step,
  one emit). Undo and redo reach the widget through `update(code)`, `destroy`
  runs when the block or the editor goes away, and readonly mounts widgets
  with `editable: false`. Keys, typing, pasting and clicks inside a widget are
  left to it. New types: `BlockMountContext`, `BlockMountHandle`.
- The editor's content styles (paragraphs, code, `pre`, tables, links…) and
  its `white-space: pre-wrap` no longer reach into a live widget.

## 0.3.0 — 2026-10-25

### Added
- **Block previews.** `blockRenderers` — a prop of `DskWysiwyg` and an option
  of `EditorController` — turns a `<pre><code class="language-X">` into what
  it draws: `{ mermaid }` shows a diagram. A click opens the code with a live
  preview under it; Escape or moving the caret out closes it; an `{ error }`
  answer shows the code with the message. Backspace over a shown block deletes
  it with its code. The stored HTML, the history and the markdown export keep
  only the code. The contract is the one of the kit's UidMarkdown
  `blockRenderers`, and the editor gains no dependency.
- **`slashCommands`** — the host's own slash-menu items, after the built-in ones.
- **`insertCodeBlock(language, code?)`** in the chain API.
- Pasted text inside an open preview's code goes in as text, and Enter there
  is a line break of the code.

### Fixed
- `htmlToMarkdown` dropped a code block's language: ` ```mermaid ` came out
  as a bare ` ``` `.

## 0.2.10 — 2026-10-13

### Added
- **`allowedAttributes`** — a prop of `DskWysiwyg`, an option of
  `EditorController` and of `sanitizeHtml`: attributes kept per tag on top of
  the built-in whitelist, e.g. `{ img: ['data-signature'] }`. It applies to the
  content and to pasted HTML; `on*` handlers are never kept.

### Fixed
- **A host's own markers were lost on every content update.** The sanitizer
  strips every `data-*`, and `setContent` runs it each time the `modelValue`
  changes — so an `<img data-signature="…">` the host had placed (and swaps for
  a picture and back) came back from the widget as a plain image. A host now
  lists such attributes in `allowedAttributes`. Without it nothing changes.

## 0.2.9 — 2026-08-17

### Fixed
- **A clean install was impossible: `@vitejs/plugin-vue` 5.x refused vite 7.**
  The first CI run the package ever had said so on `npm ci` — the lockfile in
  the repository held a combination npm would no longer resolve. The plugin is
  now on 6.x.

### Added
- CI: typecheck, tests and build on Node 20 and 22. The package had none, which
  is how a broken install stayed invisible.

### Changed
- The code's comments are in English; the documentation follows the shared
  layout (README and CHANGELOG at the root, translations under `docs/`). No
  behaviour of the widget changed.

## 0.2.8 — 2026-07-28

### Changed
- Documentation: i18n coverage (English by default plus ru/de/zh). The widget
  code is unchanged.

## 0.2.7 — 2026-05-07

### Added
- **Resize handle on the root container** (`<DskWysiwyg>`). The user drags the
  marker in the bottom-right corner and the widget changes height. Min and max
  are set through the `minHeight` (default `'200px'`) and `maxHeight` (default
  `undefined` = unbounded) props. Controlled by the `resizable` prop (default
  `true`).
- In source mode the resize applies to the root container; the textarea/pre
  inside it flex-grow to fill the available space. In readonly mode resizing is
  disabled automatically.

### Breaking
- CSS `min-height`/`max-height` moved from `.dsk-wysiwyg__content` to the root
  `.dsk-wysiwyg`. If the host set the height directly through the
  `.dsk-wysiwyg__content { min-height: ... }` selector, it now has to target
  `.dsk-wysiwyg`. Through the `--dsk-wysiwyg-min-height` /
  `--dsk-wysiwyg-max-height` CSS variables everything works as before.

## 0.2.6 — 2026-05-07

### Added
- **Dark theme support through `data-theme="dark"` / `class="dark"`** on a
  parent element (or `:root`). The editor used to react only to
  `@media (prefers-color-scheme: dark)` and stayed light when the host drives
  the theme from a UI toggle (as laravel-admin does). Now these all work:
  - `[data-theme='dark']` / `:root[data-theme='dark']` (the @dskripchenko/ui
    and laravel-admin convention)
  - `:root.dark` / `[data-theme='dark']` (Tailwind-like conventions)
  - `@media (prefers-color-scheme: dark)` (OS level, through `:where()` so it
    does not beat the host's light override)
  - `[data-theme='light']` forces the light palette back even under an OS dark
    theme.
  - `class="dsk-wysiwyg--dark-theme"` can also be put on the editor itself.
- **Syntax-token colours unified through CSS variables**:
  `--dsk-wysiwyg-tok-{keyword,string,comment,number,tag,attr,function,punct}`.
  The editor and the source overlay used to carry different hard-coded
  palettes; both now follow one theme and the host can override any of the
  eight colours.

## 0.2.5 — 2026-05-07

### Added
- **Syntax highlighting in the source view** (overlay pattern): a `<pre>` with
  highlighted HTML is rendered behind a textarea with transparent text.
  Scrolling is synchronized. Uses the existing `highlight(html, 'html')`. The
  palette is VS-style for a light background: tags (#2563eb), attributes
  (#b45309), strings (#16a34a), comments in italic grey.

## 0.2.4 — 2026-05-07

### Added
- **Beautify in the source view**: switching to source mode formats the HTML
  (newline + 2-space indent between block tags, inline tags stay on one line).
  The contents of `<pre>`/`<code>`/`<script>`/`<style>` are preserved as is.
- **Minify on return/save**: toggling back to WYSIWYG (or emitting v-model live
  from source) passes the HTML through `minifyHtml` — whitespace between block
  tags is dropped and compact HTML reaches the database.
- Public API: `beautifyHtml(html)` and `minifyHtml(html)` are exported.

## 0.2.3 — 2026-05-07

### Added
- **Source-mode toggle** — the `source` toolbar button (FileCode icon)
  switches the editor between WYSIWYG and a raw-HTML editor (a monospace
  textarea). On the way back the HTML passes through `sanitizeHtml()` plus a
  history snapshot. Useful for editing markup directly. Added to the end of the
  default toolbar after undo/redo.

## 0.2.2 — 2026-05-07

### Fixed
- **B5a:** a double Enter in an empty `<li>` now leaves the `<ul>`/`<ol>`
  correctly — it creates a `<p>` right after the list. Chrome would not leave
  the list in our contenteditable context, and the empty `li` stayed behind.
- **B5b:** slash commands (heading/paragraph/blockquote/codeBlock) inside an
  `<li>` now cut the item out of the list, turning it into the requested block
  AFTER the list. If the item was in the middle, the list is split in two.
  Previously the result was `<ul><h2>…</h2></ul>` (invalid HTML).
- **B6:** `getHTML()` now strips zero-width spaces (U+200B) from the output.
  ZWSP is still used in the DOM as a caret target for empty marks and exit
  cursors, but clean HTML goes to the database and to v-model.
- **Bonus:** `setContent()` guarantees at least one `<p><br></p>` block in an
  empty editor. Without it markdown shortcuts (`# `, `- `, …) did not fire on
  the first input in a fresh editor — there was no block ancestor.

### Tests
- 14/14 (was 12) — added checks for `vacuumZwsp` and `setBlockTag` on `li`.

## 0.2.1 — 2026-05-07

### Fixed (after a real-browser smoke run in demo)
- **⌘B/I/U on a collapsed selection** no longer produce a nested
  `<strong><strong>…</strong></strong>` on a repeated press. If the caret is
  already inside an active mark, the toggle now leaves it through a ZWSP text
  node placed after the ancestor.
- **Markdown shortcuts** (`# `, `## `, `- `, `1. `, `> `, ``` `) work in
  Chrome. `markdownShortcuts.blockAncestor` now recognizes `<div>` blocks
  (Chrome's contenteditable creates divs by default).
- **Enter** is handled by our own `handleEnter` in `DskWysiwyg.vue` — a split
  into a new `<p>` without cloning the active inline marks.
  `defaultParagraphSeparator=p` is set on mount as a fallback.
- **The /h2 slash-menu filter** works (fixed as a side effect of the Enter and
  bold fixes; it had been broken by an inherited `<strong>` wrapper).

### Known limitations
- Inside `<ul>/<ol>` a double Enter does not leave the list (Chrome's default
  does not fire in our context). Workaround: place the cursor after the list
  manually. To be resolved in 0.2.2 (B5).
- After a bold toggle zero-width spaces remain in the HTML — invisible, but
  they litter it. To be resolved in 0.2.2 (B6).

## 0.2.0 — 2026-05-02

### Added
- Markdown shortcuts: `# `, `## `, `### `, `- `, `* `, `1. `, `> `, ` ``` ` at
  the start of a block are converted into a heading/list/quote/code block.
- `htmlToMarkdown(html)` — an HTML→MD converter (p, h1-h3, strong/em/u/s, code,
  pre, ul/ol, blockquote, a, img, hr, br).
- Code syntax highlighting: on blur, `<pre><code class="language-X">` blocks
  are highlighted automatically. A token-based regex highlighter; languages:
  js/ts/tsx/jsx/php/html/css/json. Exported as `highlight(code, language)`.
- Tables: insertion and editing through
  `controller.chain().insertTable(rows, cols).run()` plus
  addRow/addColumn/removeRow/removeColumn/removeTable. The `table` toolbar
  button inserts a table or adds a row after the current one depending on
  context.
- Slash-command popup: typing `/` at the start of a block opens a menu with
  heading/list/quote/code/hr/table commands. Arrow/Enter/Esc navigation and a
  query filter.
- Public API: `DskWysiwygSlashMenu` plus the `SlashCommand` type.

### Changed
- The sanitize whitelist is extended:
  `table`/`thead`/`tbody`/`tr`/`th`/`td` plus the `class` attribute on
  `code`/`span` with the `language-` and `dsk-tok-` prefixes.
- Bundle size: ~7 KB → ~12 KB gzip (including all four new extensions, still
  with no peer dependencies).

## 0.1.0 — 2026-05-02

First release. A Vue 3 WYSIWYG on top of contenteditable and the Selection API.
Zero editor dependencies. Inline marks (bold/italic/underline/strike/code),
block formats (h1-h3/p/quote/codeblock), lists (ul/ol), link/image/hr,
sanitize, undo/redo, paste cleanup, hotkeys (⌘B/I/U/Z) and a toolbar with
@dskripchenko/ui icons.

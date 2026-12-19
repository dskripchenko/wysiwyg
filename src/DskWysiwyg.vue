<script setup lang="ts">
/**
 * DskWysiwyg — a Vue 3 WYSIWYG editor without any third-party editor engine.
 *
 * Inside there is a contenteditable div plus an EditorController (see ./engine).
 * The v-model is an HTML string (sanitized).
 *
 * The architecture:
 *   - the toolbar sends commands through `controller.chain()`;
 *   - the editable host emits native `input` events on manual typing;
 *     onInput → a throttled history snapshot → emit update:modelValue;
 *   - selectionchange (on the document) → selectionVersion is incremented →
 *     the toolbar recomputes is-active;
 *   - paste → sanitize the input → insertHTML;
 *   - images: emit('image-request'), the host wires up the upload and then
 *     calls `controller.chain().focus().setImage(url).run()`.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { EditorController, sanitizeHtml, type AllowedAttributes, type BlockRenderers } from './engine'
import { PREVIEW_ATTR, inLiveIsland } from './engine/blockPreviews'
import { blockIndexOf, insertParagraphAfter, type CaretPosition } from './engine/blocks'
import { MATH_ATTR, mathIslandOf } from './engine/mathIslands'
import { applyMarkdownShortcut } from './engine/markdownShortcuts'
import { toggleTask } from './engine/commands'
import { highlight } from './engine/highlight'
import { beautifyHtml, minifyHtml } from './engine/format'
import DskWysiwygToolbar, { type ToolbarItem } from './DskWysiwygToolbar.vue'
import DskWysiwygSlashMenu, { type SlashCommand } from './DskWysiwygSlashMenu.vue'
import DskWysiwygBlockHandles from './DskWysiwygBlockHandles.vue'
import DskWysiwygRemoteCarets from './DskWysiwygRemoteCarets.vue'
import { useWysiwygLabels, type WysiwygLocale, type WysiwygPartialLabels } from './locale'
import type { BubbleAction, RemoteCaret } from './types'

interface Props {
  modelValue?: string
  placeholder?: string
  toolbar?: boolean
  toolbarItems?: ToolbarItem[]
  /**
   * Where the toolbar is shown instead of above the content: an element, or
   * a CSS selector of one in the document — the host's own bar, a floating
   * panel. It stays the editor's toolbar (the same commands and state); it
   * goes back above the content when the target is not there.
   */
  toolbarTarget?: string | HTMLElement
  readonly?: boolean
  minHeight?: string
  maxHeight?: string
  /** Whether the user may change the widget's height (the resize handle below). */
  resizable?: boolean
  /**
   * Attributes of the host's own markers, kept per tag on top of the built-in
   * whitelist — e.g. `{ img: ['data-signature'] }`. Applies to the content
   * and to pasted HTML.
   */
  allowedAttributes?: AllowedAttributes
  /**
   * Code-block languages shown as what they draw — `{ mermaid: renderer }`
   * turns a ```mermaid block into a diagram. The contract is the kit's
   * UidMarkdown blockRenderers; the stored HTML keeps the code.
   */
  blockRenderers?: BlockRenderers
  /** Items added to the slash menu after the built-in ones. */
  slashCommands?: SlashCommand[]
  /**
   * The UI language — 'en' | 'ru'. When unset, the @dskripchenko/ui kit's
   * locale (a provider above the editor; `ru*` gives Russian), else English.
   */
  locale?: WysiwygLocale
  /** Single strings over the language's own: `{ toolbar: { bold: 'Fett' } }`. */
  labels?: WysiwygPartialLabels
  /**
   * A small toolbar floating above a selection in the content: `true` for a
   * default set (bold, italic, underline, strike, inline code, link, heading 2,
   * bullet list), or the items to show. Not shown in source mode or readonly.
   */
  bubble?: ToolbarItem[] | boolean
  /**
   * No frame of its own: no border, radius, background or padding around the
   * content, and a toolbar without a background — the content reads as part
   * of the page around it.
   */
  frameless?: boolean
  /**
   * The host's own buttons at the end of the bubble, after a divider — an
   * icon and a label each. `run` gets the selected text and the index of the
   * top-level block the selection starts in. Shown with the bubble's items,
   * or alone when `bubble` is off.
   */
  bubbleActions?: BubbleAction[]
  /**
   * A «+» and a «⋮⋮» grip in the gutter left of the block under the pointer
   * (or with the caret): «+» adds a block below with the slash menu open; the
   * grip drags the block elsewhere, or, clicked, opens a menu — move up, move
   * down, duplicate, delete. Not in readonly or source mode; hidden on
   * screens narrower than 600px.
   */
  blockHandles?: boolean
  /**
   * Other people's carets, drawn over the content as a thin line in their
   * colour with their name above it — at a top-level block and a character
   * offset within its text. They never touch the content or the value.
   */
  remoteCarets?: RemoteCaret[]
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: '',
  placeholder: undefined,
  locale: undefined,
  labels: undefined,
  toolbar: true,
  toolbarItems: undefined,
  toolbarTarget: undefined,
  readonly: false,
  minHeight: '200px',
  maxHeight: undefined,
  resizable: true,
  allowedAttributes: () => ({}),
  blockRenderers: () => ({}),
  slashCommands: () => [],
  bubble: false,
  frameless: false,
  bubbleActions: () => [],
  blockHandles: false,
  remoteCarets: () => [],
})

const emit = defineEmits<{
  'update:modelValue': [html: string]
  'image-request': []
  'link-request': [currentUrl: string | null]
  ready: [controller: EditorController]
  'fullscreen-change': [fullscreen: boolean]
  /**
   * Where the caret is — the top-level block and the character offset within
   * its text — at most every 100ms; null when the editor has no focus.
   */
  caret: [position: CaretPosition | null]
}>()

const { locale: uiLocale, labels: text, KitLocaleProbe, probeKit } = useWysiwygLabels(props)
/** The placeholder prop wins over the language's own. */
const placeholderText = computed<string>(() => props.placeholder ?? text.value.placeholder)

const rootRef = ref<HTMLElement | null>(null)
const hostRef = ref<HTMLElement | null>(null)
const slashMenuRef = ref<InstanceType<typeof DskWysiwygSlashMenu> | null>(null)
/** Source mode: the raw HTML is shown in a textarea and hostRef is hidden. */
const sourceMode = ref<boolean>(false)
const sourceValue = ref<string>('')
const sourceHighlightRef = ref<HTMLElement | null>(null)
/** The highlighted HTML for the overlay pre under the textarea. The trailing
 *  \n keeps the empty last line so that the pre and the textarea do not
 *  diverge in height. */
const highlightedSource = computed<string>(() => highlight(sourceValue.value + '\n', 'html'))

function onSourceScroll(e: Event): void {
  const ta = e.target as HTMLTextAreaElement
  if (sourceHighlightRef.value) {
    sourceHighlightRef.value.scrollTop = ta.scrollTop
    sourceHighlightRef.value.scrollLeft = ta.scrollLeft
  }
}
/** The state of the slash menu: typing `/` opens the popup. */
const slashOpen = ref<boolean>(false)
const slashQuery = ref<string>('')
const slashTop = ref<number>(0)
const slashLeft = ref<number>(0)
/** The range the `/` was typed on — needed to delete it on a selection. */
let slashRange: Range | null = null
// shallowRef — the EditorController must not be deep-proxied, otherwise Vue
// loses the private fields (the history). The class stays raw.
const controller = shallowRef<EditorController | null>(null)
const selectionVersion = ref<number>(0)
const isEmpty = ref<boolean>(true)

let onSelectionChange: (() => void) | null = null

onMounted(() => {
  if (!hostRef.value) return
  // A hint to Chrome: use <p> rather than <div> when splitting blocks.
  // execCommand is deprecated, but defaultParagraphSeparator is still the only
  // way to influence the default Enter behaviour. Our own handleEnter below
  // intercepts most cases anyway.
  try { document.execCommand('defaultParagraphSeparator', false, 'p') } catch { /* no-op */ }
  const c = new EditorController(hostRef.value, {
    allowedAttributes: props.allowedAttributes,
    blockRenderers: props.blockRenderers,
  })
  // A live block widget edited its code: one history step, one emit.
  c.previews.onCodeChange = (): void => {
    c.history.commit()
    isEmpty.value = c.isEmpty()
    emit('update:modelValue', c.getHTML())
  }
  c.previews.setEditable(! props.readonly)
  c.previews.setLabels(text.value.preview)
  c.setContent(props.modelValue)
  controller.value = c
  isEmpty.value = c.isEmpty()
  emit('ready', c)

  onSelectionChange = (): void => {
    if (! hostRef.value) return
    if (document.activeElement === hostRef.value || hostRef.value.contains(document.activeElement)) {
      selectionVersion.value++
      controller.value?.previews.followSelection(currentRange())
    } else if (bubbleRect.value) {
      hideBubble()
    }
    scheduleCaret()
  }
  document.addEventListener('selectionchange', onSelectionChange)

  // The layout follows the content, the editor's size and its scrolling: the
  // handles, the other people's carets and the open blocks are placed anew.
  if (typeof MutationObserver !== 'undefined') {
    layoutObserver = new MutationObserver(bumpLayout)
    layoutObserver.observe(hostRef.value, { childList: true, subtree: true, characterData: true })
  }
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(onResize)
    resizeObserver.observe(hostRef.value)
  }
  window.addEventListener('resize', onResize)
  window.addEventListener('scroll', bumpLayout, true)
})

onBeforeUnmount(() => {
  if (previewTimer) clearTimeout(previewTimer)
  if (caretTimer) clearTimeout(caretTimer)
  if (onSelectionChange) {
    document.removeEventListener('selectionchange', onSelectionChange)
  }
  layoutObserver?.disconnect()
  resizeObserver?.disconnect()
  window.removeEventListener('resize', onResize)
  window.removeEventListener('scroll', bumpLayout, true)
  controller.value?.destroy()
})

/** Bumped when the layout may have changed; at most once a frame. */
const layoutVersion = ref<number>(0)
let layoutObserver: MutationObserver | null = null
let resizeObserver: ResizeObserver | null = null
let layoutFrame = false
function bumpLayout(): void {
  if (layoutFrame) return
  layoutFrame = true
  const next = (): void => {
    layoutFrame = false
    layoutVersion.value++
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(next)
  else setTimeout(next, 16)
}
function onResize(): void {
  controller.value?.previews.fit()
  bumpLayout()
}

/**
 * The caret event: the position now, then at most one more per 100ms while
 * the selection keeps moving; only a change is reported.
 */
const CARET_THROTTLE = 100
let caretTimer: ReturnType<typeof setTimeout> | null = null
let caretPending = false
let lastCaret: CaretPosition | null = null
function caretNow(): CaretPosition | null {
  const host = hostRef.value
  if (! host || ! controller.value || sourceMode.value) return null
  const active = document.activeElement
  if (active !== host && ! host.contains(active)) return null
  return controller.value.caretPosition()
}
function reportCaret(): void {
  const next = caretNow()
  if (next === lastCaret || (next && lastCaret && next.block === lastCaret.block && next.offset === lastCaret.offset)) return
  lastCaret = next
  emit('caret', next)
}
function scheduleCaret(): void {
  if (caretTimer) {
    caretPending = true
    return
  }
  reportCaret()
  caretTimer = setTimeout(() => {
    caretTimer = null
    if (caretPending) {
      caretPending = false
      reportCaret()
    }
  }, CARET_THROTTLE)
}

watch(() => text.value.preview, (labels) => controller.value?.previews.setLabels(labels))

watch(
  () => props.blockRenderers,
  (next) => controller.value?.previews.setRenderers(next),
)

watch(
  () => props.readonly,
  (readonly) => controller.value?.previews.setEditable(! readonly),
)

/** The previews follow typing, a beat behind: one render per pause, not per key. */
const PREVIEW_DEBOUNCE = 250
let previewTimer: ReturnType<typeof setTimeout> | null = null
function schedulePreviews(): void {
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(() => {
    previewTimer = null
    controller.value?.previews.sync()
  }, PREVIEW_DEBOUNCE)
}

function currentRange(): Range | null {
  const sel = window.getSelection()
  if (! sel || sel.rangeCount === 0 || ! hostRef.value) return null
  const range = sel.getRangeAt(0)
  return hostRef.value.contains(range.startContainer) ? range : null
}

/** A double click on a formula: its TeX asked for and changed; emptied, the formula goes. */
function onDblclick(e: MouseEvent): void {
  if (props.readonly || ! controller.value || ! hostRef.value) return
  const island = mathIslandOf(e.target)
  if (! island || ! hostRef.value.contains(island)) return
  e.preventDefault()
  const tex = window.prompt(text.value.mathPrompt, island.getAttribute(MATH_ATTR) ?? '')
  if (tex === null) return
  if (tex.trim() === '') island.remove()
  else island.setAttribute(MATH_ATTR, tex.trim())
  controller.value.previews.sync()
  controller.value.history.commit()
  emit('update:modelValue', controller.value.getHTML())
}

/** A click on a preview opens its code (not in readonly). */
function onMousedown(e: MouseEvent): void {
  if (props.readonly || ! controller.value || ! hostRef.value) return
  // A task item's box (drawn in the list's gutter, left of the item's text): ticked or unticked.
  const target = e.target as HTMLElement | null
  if (target?.tagName === 'LI' && target.hasAttribute('data-checked') && hostRef.value.contains(target) && e.clientX < target.getBoundingClientRect().left) {
    e.preventDefault()
    toggleTask(target)
    hostRef.value.dispatchEvent(new InputEvent('input', { bubbles: true }))
    return
  }
  // A live block's widget handles its own clicks (its inputs take the focus).
  if (inLiveIsland(e.target)) return
  const island = (e.target as Element | null)?.closest?.(`[${PREVIEW_ATTR}]`)
  if (! island || ! hostRef.value.contains(island)) return
  e.preventDefault()
  hostRef.value.focus()
  controller.value.previews.edit(island as HTMLElement)
}

/** Inserts text at the caret as a text node — inside an open code block. */
function insertTextAtCaret(text: string): void {
  const range = currentRange()
  if (! range) return
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  range.setStartAfter(node)
  range.collapse(true)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  hostRef.value?.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

// A value from outside (another person's edit, say) is patched in: only the
// blocks that differ are replaced, so the caret stays where it is.
watch(
  () => props.modelValue,
  (next) => {
    if (!controller.value) return
    if (next === controller.value.getHTML()) return
    controller.value.patchContent(next)
    isEmpty.value = controller.value.isEmpty()
    scheduleCaret()
  },
)

function onInput(e?: Event): void {
  if (!controller.value || !hostRef.value) return
  // Typing in a live block's widget is the widget's: it reports through setCode.
  if (e && inLiveIsland(e.target)) return
  // Markdown shortcuts: after an input we check whether the block's prefix
  // should be replaced by a heading/list/quote/code block.
  const shortcut = applyMarkdownShortcut(hostRef.value)
  // Backspace over a shown diagram takes its hidden code along.
  if (controller.value.previews.dropOrphanedCode()) controller.value.history.commit()
  // An open block's preview stays as tall as its code while the code grows.
  controller.value.previews.fit()
  schedulePreviews()
  if (shortcut.applied) {
    controller.value.history.commit()
  } else {
    controller.value.history.commitThrottled()
  }
  // Slash-menu detection: we look for `/...` in the current block from the start of the line.
  updateSlashMenu()
  isEmpty.value = controller.value.isEmpty()
  emit('update:modelValue', controller.value.getHTML())
}

/**
 * Updates the slash menu's state from the current caret.
 * It opens the popup when the text of the current block starts with `/` and the
 * caret stands right after the typed `/query`. Otherwise it closes it.
 */
function updateSlashMenu(): void {
  const sel = window.getSelection()
  if (! sel || sel.rangeCount === 0 || ! hostRef.value) {
    closeSlashMenu()
    return
  }
  const range = sel.getRangeAt(0)
  if (! range.collapsed) { closeSlashMenu(); return }
  if (! hostRef.value.contains(range.startContainer)) { closeSlashMenu(); return }
  // We take the current block (li/p/h1/...) and its text up to the caret.
  const blockEl = findBlockAncestor(range.startContainer)
  if (! blockEl) { closeSlashMenu(); return }

  const beforeText = textBeforeCaret(blockEl, range)
  // Any letters: a query in the UI language (`/цит`) filters by the labels.
  const match = beforeText.match(/^\/([\p{L}\p{N}_-]*)$/u)
  if (! match) { closeSlashMenu(); return }

  slashQuery.value = match[1]
  // We remember the range at the end of `/query` — it is deleted on a selection.
  slashRange = document.createRange()
  slashRange.setStart(blockEl, 0)
  slashRange.setEnd(range.endContainer, range.endOffset)

  // The popup is positioned under the caret.
  const rect = caretRect(range)
  if (rect) {
    slashTop.value = rect.bottom + 4
    slashLeft.value = rect.left
  }
  slashOpen.value = true
}

function closeSlashMenu(): void {
  if (! slashOpen.value) return
  slashOpen.value = false
  slashQuery.value = ''
  slashRange = null
}

/** A block counts as empty when its textContent is spaces or ZWSP and there is no img or hr inside. */
function isEmptyBlock(el: HTMLElement): boolean {
  if (el.querySelector('img, hr')) return false
  const text = (el.textContent ?? '').replace(/[​\s]/g, '')
  return text === ''
}

function findBlockAncestor(node: Node): HTMLElement | null {
  let n: Node | null = node
  while (n && n !== hostRef.value) {
    if (n instanceof HTMLElement) {
      const tag = n.tagName.toLowerCase()
      if (['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'td', 'th'].includes(tag)) {
        return n
      }
    }
    n = n.parentNode
  }
  return null
}

function textBeforeCaret(blockEl: HTMLElement, range: Range): string {
  const r = document.createRange()
  r.selectNodeContents(blockEl)
  r.setEnd(range.endContainer, range.endOffset)
  return r.toString()
}

function caretRect(range: Range): DOMRect | null {
  const rects = typeof range.getClientRects === 'function' ? range.getClientRects() : []
  if (rects.length > 0) return rects[0]
  // A collapsed range with no rects — we insert a zero-width span.
  const span = document.createElement('span')
  span.appendChild(document.createTextNode('​'))
  range.insertNode(span)
  const rect = span.getBoundingClientRect()
  span.remove()
  return rect
}

function onSlashSelect(cmd: { apply: (c: EditorController) => void }): void {
  if (! controller.value || ! hostRef.value || ! slashRange) {
    closeSlashMenu()
    return
  }
  // The `/query` text is deleted before the command is applied; the emptied
  // block keeps a <br>, or the caret has no line in it.
  slashRange.deleteContents()
  const block = slashRange.startContainer
  if (block instanceof HTMLElement && (block.textContent ?? '') === '' && !block.querySelector('br, img, hr')) {
    block.appendChild(document.createElement('br'))
  }
  const sel = window.getSelection()
  if (sel) {
    sel.removeAllRanges()
    sel.addRange(slashRange)
  }
  closeSlashMenu()
  cmd.apply(controller.value)
  controller.value.history.commit()
  emit('update:modelValue', controller.value.getHTML())
}

/**
 * Applies the syntax highlight to every <pre><code class="language-X">...</code></pre>
 * block after a blur — it cannot be done on input, since setting innerHTML
 * breaks the caret.
 */
function onBlur(): void {
  if (!hostRef.value || !controller.value) return
  // mousedown.prevent in the slash menu preserves the selection, so closing on
  // blur is safe for it — the choice has already been made.
  closeSlashMenu()
  // The bubble's buttons keep the focus (mousedown.prevent): a blur means the user left.
  hideBubble()
  scheduleCaret()
  controller.value.previews.closeAll()
  const codes = hostRef.value.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')
  let dirty = false
  for (const code of Array.from(codes)) {
    const cls = code.className.match(/language-([\w-]+)/)
    if (! cls) continue
    const lang = cls[1]
    const text = code.textContent ?? ''
    const newHtml = highlight(text, lang)
    if (code.innerHTML !== newHtml) {
      code.innerHTML = newHtml
      dirty = true
    }
  }
  if (dirty) {
    emit('update:modelValue', controller.value.getHTML())
  }
}

/**
 * Toggling between WYSIWYG and raw HTML.
 * - Into source: getHTML() → the textarea, hostRef is hidden.
 * - Back into WYSIWYG: setContent(textarea) with a sanitize and a history
 *   snapshot.
 */
function toggleSource(): void {
  if (! controller.value) return
  if (! sourceMode.value) {
    // In source mode we show beautified HTML, for comfortable reading and editing.
    sourceValue.value = beautifyHtml(controller.value.getHTML())
    sourceMode.value = true
    return
  }
  // Back into WYSIWYG: minify (the whitespace between block tags is collapsed)
  // → setContent (sanitize) → emit. Compact HTML is what reaches the database.
  const compact = minifyHtml(sourceValue.value)
  controller.value.setContent(compact)
  controller.value.history.commit()
  isEmpty.value = controller.value.isEmpty()
  emit('update:modelValue', controller.value.getHTML())
  sourceMode.value = false
}

function onSourceInput(e: Event): void {
  sourceValue.value = (e.target as HTMLTextAreaElement).value
  // In source mode we emit the minified variant — the host sees compact HTML in
  // the v-model even before toggling back. What is visible in the textarea stays
  // beautified (that is controlled by sourceValue).
  emit('update:modelValue', minifyHtml(sourceValue.value))
}

function onPaste(e: ClipboardEvent): void {
  if (!controller.value || !e.clipboardData) return
  if (inLiveIsland(e.target)) return
  const html = e.clipboardData.getData('text/html')
  const text = e.clipboardData.getData('text/plain')
  e.preventDefault()
  // Into an open code block the text goes as text: one block, not a <p> per line.
  if (controller.value.previews.openCodeAt(currentRange())) {
    insertTextAtCaret(text)
    return
  }
  const cleaned = html ? sanitizeHtml(html, { allowedAttributes: props.allowedAttributes }) : escapePlainText(text)
  insertAtCaret(cleaned)
  controller.value.history.commit()
  isEmpty.value = controller.value.isEmpty()
  emit('update:modelValue', controller.value.getHTML())
}

function escapePlainText(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => `<p>${l.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] ?? c))}</p>`)
    .join('')
}

function insertAtCaret(html: string): void {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return
  const range = sel.getRangeAt(0)
  range.deleteContents()
  const tmp = document.createElement('div')
  tmp.innerHTML = html
  const fragment = document.createDocumentFragment()
  while (tmp.firstChild) fragment.appendChild(tmp.firstChild)
  const lastNode = fragment.lastChild
  range.insertNode(fragment)
  if (lastNode) {
    range.setStartAfter(lastNode)
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
  }
}

/**
 * Our own block split for Enter. It divides the current block at the caret and
 * the tail moves into a new <p>. The active inline marks (<strong>/<em>/...) are
 * NOT cloned — the new block starts from a clean state.
 *
 * Returns true when a split happened (host.preventDefault has already been
 * called). False means "let Chrome handle it" (inside a <li>, a <pre>, or with
 * no selection).
 */
function handleEnter(e: KeyboardEvent): boolean {
  if (! hostRef.value || ! controller.value) return false
  const sel = window.getSelection()
  if (! sel || sel.rangeCount === 0) return false
  const range = sel.getRangeAt(0)
  if (! hostRef.value.contains(range.startContainer)) return false

  const block = findBlockAncestor(range.startContainer)
  if (! block) return false
  const tag = block.tagName.toLowerCase()

  // A double Enter inside an empty <li> leaves the list: we create a <p> after
  // the <ul>/<ol> and delete the empty li.
  if (tag === 'li') {
    if (isEmptyBlock(block)) {
      const list = block.parentElement
      if (list && (list.tagName.toLowerCase() === 'ul' || list.tagName.toLowerCase() === 'ol')) {
        e.preventDefault()
        block.remove()
        const p = document.createElement('p')
        p.appendChild(document.createElement('br'))
        list.after(p)
        if (list.children.length === 0) list.remove()
        const r = document.createRange()
        r.setStart(p, 0)
        r.collapse(true)
        sel.removeAllRanges()
        sel.addRange(r)
        hostRef.value.dispatchEvent(new InputEvent('input', { bubbles: true }))
        return true
      }
    }
    // A task item: the next one starts unticked (Chrome would copy the box's state along).
    if (block.hasAttribute('data-checked')) {
      e.preventDefault()
      if (! range.collapsed) range.deleteContents()
      const tail = document.createRange()
      tail.setStart(range.endContainer, range.endOffset)
      tail.setEnd(block, block.childNodes.length)
      const next = document.createElement('li')
      next.setAttribute('data-checked', 'false')
      next.appendChild(tail.extractContents())
      if (next.textContent === '' && ! next.querySelector('img, ul, ol')) next.replaceChildren(document.createElement('br'))
      if (block.textContent === '' && ! block.querySelector('img, ul, ol')) block.replaceChildren(document.createElement('br'))
      block.after(next)
      const r = document.createRange()
      r.setStart(next, 0)
      r.collapse(true)
      sel.removeAllRanges()
      sel.addRange(r)
      hostRef.value.dispatchEvent(new InputEvent('input', { bubbles: true }))
      return true
    }
    // For a non-empty li, let Chrome create the new <li> itself.
    return false
  }

  // Inside a pre/td/th, let Chrome do the splitting itself.
  if (tag === 'pre' || tag === 'td' || tag === 'th') return false

  e.preventDefault()
  if (! range.collapsed) range.deleteContents()

  // Everything after the caret in the block is cut out.
  const tail = document.createRange()
  tail.setStart(range.endContainer, range.endOffset)
  tail.setEnd(block, block.childNodes.length)
  const tailFragment = tail.extractContents()

  // We clean out the purely empty inline wrappers (a <strong></strong> from a
  // mark that has just been closed, say) — only the text content is taken.
  const newBlock = document.createElement('p')
  newBlock.appendChild(tailFragment)
  if (newBlock.childNodes.length === 0 || newBlock.textContent === '') {
    newBlock.replaceChildren(document.createElement('br'))
  }
  block.after(newBlock)

  // The caret goes to the start of newBlock.
  const r = document.createRange()
  r.setStart(newBlock, 0)
  r.collapse(true)
  sel.removeAllRanges()
  sel.addRange(r)

  hostRef.value.dispatchEvent(new InputEvent('input', { bubbles: true }))
  return true
}

function onKeydown(e: KeyboardEvent): void {
  if (!controller.value) return
  // Keys in a live block's widget (its inputs, its shortcuts) stay there.
  if (inLiveIsland(e.target)) return
  // The slash-menu navigation is intercepted before the hotkeys.
  if (slashOpen.value && slashMenuRef.value) {
    if (e.key === 'ArrowDown') { e.preventDefault(); slashMenuRef.value.moveDown(); return }
    if (e.key === 'ArrowUp')   { e.preventDefault(); slashMenuRef.value.moveUp(); return }
    if (e.key === 'Enter')     {
      if (slashMenuRef.value.hasItems()) {
        e.preventDefault()
        slashMenuRef.value.selectActive()
        return
      }
    }
    if (e.key === 'Escape')    { e.preventDefault(); closeSlashMenu(); return }
  }
  // Escape hides the bubble; the next change of the selection brings it back.
  if (e.key === 'Escape' && bubbleRect.value) {
    e.preventDefault()
    hideBubble()
    return
  }
  // Inside an open code block: Enter is a line break of the code, Escape leaves it.
  const openCode = controller.value.previews.openCodeAt(currentRange())
  if (openCode && e.key === 'Escape') {
    e.preventDefault()
    controller.value.previews.leave(openCode)
    return
  }
  if (openCode && e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault()
    // A newline at the very end needs a second one to show as a line.
    const range = currentRange()
    const atEnd = range !== null && range.collapsed
      && (openCode.textContent ?? '').length === textBeforeCaret(openCode, range).length
    insertTextAtCaret(atEnd && ! (openCode.textContent ?? '').endsWith('\n') ? '\n\n' : '\n')
    if (atEnd) {
      const r = currentRange()
      if (r && r.startContainer.nodeType === Node.TEXT_NODE && r.startOffset > 0) {
        r.setStart(r.startContainer, r.startOffset - 1)
        r.collapse(true)
      }
    }
    return
  }
  // Our own Enter handler: it splits the block into a new <p> without cloning
  // the inline marks. Without this Chrome drags the active <strong>/<em>/... into
  // the next line and every new line comes out bold.
  if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (handleEnter(e)) return
  }
  const meta = e.metaKey || e.ctrlKey
  if (!meta) return
  const k = e.key.toLowerCase()
  if (k === 'b') { e.preventDefault(); controller.value.chain().focus().bold().run() }
  else if (k === 'i') { e.preventDefault(); controller.value.chain().focus().italic().run() }
  else if (k === 'u') { e.preventDefault(); controller.value.chain().focus().underline().run() }
  else if (k === 'z' && !e.shiftKey) { e.preventDefault(); controller.value.chain().undo().run(); emit('update:modelValue', controller.value.getHTML()) }
  else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); controller.value.chain().redo().run(); emit('update:modelValue', controller.value.getHTML()) }
}

/**
 * Fullscreen: the editor covers the window — for long texts and wide blocks
 * (diagrams, API widgets). Escape or the button leaves it; the page under it
 * does not scroll meanwhile.
 */
const fullscreen = ref<boolean>(false)
function setFullscreen(next: boolean): void {
  if (fullscreen.value === next) return
  fullscreen.value = next
  document.documentElement.classList.toggle('dsk-wysiwyg-fullscreen-open', next)
  if (next) document.addEventListener('keydown', onFullscreenKeydown)
  else document.removeEventListener('keydown', onFullscreenKeydown)
  emit('fullscreen-change', next)
  if (! sourceMode.value) hostRef.value?.focus()
}
function toggleFullscreen(): void {
  setFullscreen(! fullscreen.value)
}
/** Escape leaves fullscreen — unless something inside used it (the slash menu, an open code block). */
function onFullscreenKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.defaultPrevented) return
  e.preventDefault()
  setFullscreen(false)
}
onBeforeUnmount(() => setFullscreen(false))

/** The element `toolbarTarget` names, once it is in the document; null keeps the toolbar above the content. */
const toolbarHost = shallowRef<HTMLElement | null>(null)
function resolveToolbarHost(): void {
  const target = props.toolbarTarget
  toolbarHost.value = typeof target === 'string' ? (target ? document.querySelector<HTMLElement>(target) : null) : (target ?? null)
}
onMounted(resolveToolbarHost)
watch(() => props.toolbarTarget, resolveToolbarHost)

/**
 * The bubble: a compact toolbar over a non-collapsed selection in the content.
 * It follows the existing selection tracking (selectionVersion) and is placed
 * relative to the root (position: relative), so a scrolling page moves both.
 */
const BUBBLE_ITEMS: ToolbarItem[] = ['bold', 'italic', 'underline', 'strike', 'code', '|', 'link', '|', 'h2', 'bullet-list']
/** The gap between the selection and the bubble, px. */
const BUBBLE_GAP = 8
const bubbleItems = computed<ToolbarItem[] | null>(() => {
  if (props.bubble === true) return BUBBLE_ITEMS
  return Array.isArray(props.bubble) && props.bubble.length > 0 ? props.bubble : null
})
const bubbleRef = ref<HTMLElement | null>(null)
/** The selection's box relative to the root's padding box; null hides the bubble. */
const bubbleRect = ref<{ top: number, bottom: number, center: number } | null>(null)
const bubbleStyle = ref<Record<string, string>>({})
/** The bubble has something to show: its items, the host's actions, or both. */
const bubbleEnabled = computed<boolean>(() => bubbleItems.value !== null || props.bubbleActions.length > 0)
const bubbleShown = computed<boolean>(() => bubbleEnabled.value && bubbleRect.value !== null && ! props.readonly && ! sourceMode.value)

/** A host's action on the selection: its text and the block it starts in. */
function runBubbleAction(action: BubbleAction): void {
  const range = currentRange()
  const host = hostRef.value
  if (! range || ! host) return
  action.run({ text: range.toString(), block: blockIndexOf(host, range.startContainer) })
}

function hideBubble(): void {
  bubbleRect.value = null
}

function updateBubble(): void {
  const root = rootRef.value
  if (! bubbleEnabled.value || props.readonly || sourceMode.value || ! root || ! hostRef.value) { hideBubble(); return }
  const range = currentRange()
  if (! range || range.collapsed || ! hostRef.value.contains(range.endContainer)) { hideBubble(); return }
  // jsdom has no layout for ranges: the box then stays at the root's corner.
  const r = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null
  const box = root.getBoundingClientRect()
  const top = (r?.top ?? box.top) - box.top - root.clientTop
  const bottom = (r?.bottom ?? box.top) - box.top - root.clientTop
  const center = (r ? r.left + r.width / 2 : box.left) - box.left - root.clientLeft
  bubbleRect.value = { top, bottom, center }
  void nextTick(placeBubble)
}

/** Centred above the selection, below it when there is no room above, kept inside the root. */
function placeBubble(): void {
  const rect = bubbleRect.value
  const el = bubbleRef.value
  const root = rootRef.value
  if (! rect || ! el || ! root) return
  const width = el.offsetWidth
  const height = el.offsetHeight
  const left = Math.min(Math.max(0, rect.center - width / 2), Math.max(0, root.clientWidth - width))
  let top = rect.top - height - BUBBLE_GAP
  if (top < 0) top = rect.bottom + BUBBLE_GAP
  top = Math.min(Math.max(0, top), Math.max(0, root.clientHeight - height))
  bubbleStyle.value = { top: `${top}px`, left: `${left}px` }
}

watch(selectionVersion, updateBubble)
watch([() => props.readonly, sourceMode, bubbleEnabled], updateBubble)

/* ------------------------- Block handles ------------------------- */

const handlesShown = computed<boolean>(() => props.blockHandles && ! props.readonly && ! sourceMode.value)

/** «+»: a new paragraph below the block, opened with `/`, so the slash menu shows. */
function onHandleAdd(index: number): void {
  const c = controller.value
  const host = hostRef.value
  if (! c || ! host) return
  host.focus()
  const p = insertParagraphAfter(host, index, '/')
  if (! p?.firstChild) return
  const range = document.createRange()
  range.setStart(p.firstChild, 1)
  range.collapse(true)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  c.previews.sync()
  c.history.commit()
  isEmpty.value = c.isEmpty()
  emit('update:modelValue', c.getHTML())
  updateSlashMenu()
}

/** A block moved, was duplicated or deleted through the handles. */
function onBlocksChange(): void {
  const c = controller.value
  if (! c) return
  isEmpty.value = c.isEmpty()
  emit('update:modelValue', c.getHTML())
}

/** The content scrolls inside a max-height: the bubble follows its selection. */
function onContentScroll(): void {
  if (bubbleRect.value) updateBubble()
}

const wrapStyle = computed(() => ({
  '--dsk-wysiwyg-min-height': props.minHeight,
  '--dsk-wysiwyg-max-height': props.maxHeight ?? 'none',
}))

defineExpose({
  get controller() { return controller.value },
  get fullscreen() { return fullscreen.value },
  setFullscreen,
  toggleFullscreen,
})
</script>

<template>
  <div ref="rootRef" :class="['dsk-wysiwyg', { 'dsk-wysiwyg--readonly': readonly, 'dsk-wysiwyg--empty': isEmpty, 'dsk-wysiwyg--resizable': resizable && !readonly && !fullscreen, 'dsk-wysiwyg--fullscreen': fullscreen, 'dsk-wysiwyg--frameless': frameless, 'dsk-wysiwyg--handles': handlesShown }]" :style="wrapStyle">
    <component :is="KitLocaleProbe" v-if="probeKit" />
    <Teleport :to="toolbarHost ?? 'body'" :disabled="!toolbarHost">
    <DskWysiwygToolbar
      v-if="toolbar && !readonly"
      :class="{ 'dsk-wysiwyg-toolbar--detached': toolbarHost }"
      :controller="controller"
      :items="toolbarItems"
      :selection-version="selectionVersion"
      :source-active="sourceMode"
      :fullscreen-active="fullscreen"
      :locale="uiLocale"
      :labels="labels"
      @toggle-fullscreen="toggleFullscreen"
      @image-request="emit('image-request')"
      @link-request="(url) => emit('link-request', url)"
      @toggle-source="toggleSource"
    />
    </Teleport>
    <div v-if="sourceMode" class="dsk-wysiwyg__source-wrap">
      <!-- eslint-disable vue/no-v-html -- highlight() escapes every token -->
      <pre
        ref="sourceHighlightRef"
        class="dsk-wysiwyg__source-highlight"
        aria-hidden="true"
        v-html="highlightedSource"
      />
      <!-- eslint-enable vue/no-v-html -->
      <textarea
        class="dsk-wysiwyg__source"
        :value="sourceValue"
        :placeholder="placeholderText"
        spellcheck="false"
        @input="onSourceInput"
        @scroll="onSourceScroll"
      />
    </div>
    <div
      v-show="!sourceMode"
      ref="hostRef"
      class="dsk-wysiwyg__content"
      :contenteditable="!readonly"
      :data-placeholder="placeholderText"
      role="textbox"
      aria-multiline="true"
      :spellcheck="true"
      @input="onInput"
      @blur="onBlur"
      @paste="onPaste"
      @keydown="onKeydown"
      @mousedown="onMousedown"
      @dblclick="onDblclick"
      @scroll="onContentScroll"
    />
    <DskWysiwygSlashMenu
      ref="slashMenuRef"
      :open="slashOpen"
      :controller="controller"
      :query="slashQuery"
      :top="slashTop"
      :left="slashLeft"
      :extra="slashCommands"
      :locale="uiLocale"
      :labels="labels"
      @select="onSlashSelect"
      @close="closeSlashMenu"
    />
    <!-- mousedown.prevent: a press on the bubble keeps the focus and the selection in the content. -->
    <div
      v-if="bubbleShown"
      ref="bubbleRef"
      class="dsk-wysiwyg-bubble"
      :style="bubbleStyle"
      @mousedown.prevent
    >
      <DskWysiwygToolbar
        :controller="controller"
        :items="bubbleItems ?? []"
        :selection-version="selectionVersion"
        :source-active="sourceMode"
        :fullscreen-active="fullscreen"
        :locale="uiLocale"
        :labels="labels"
        @toggle-fullscreen="toggleFullscreen"
        @image-request="emit('image-request')"
        @link-request="(url) => emit('link-request', url)"
        @toggle-source="toggleSource"
      >
        <template v-if="bubbleActions.length > 0">
          <span v-if="bubbleItems" class="dsk-wysiwyg-toolbar__divider" />
          <button
            v-for="action in bubbleActions"
            :key="action.key"
            type="button"
            class="dsk-wysiwyg-toolbar__btn dsk-wysiwyg-bubble__action"
            :data-action="action.key"
            @click="runBubbleAction(action)"
          >
            <component :is="action.icon" v-if="action.icon" :size="14" aria-hidden="true" />
            <span>{{ action.label }}</span>
          </button>
        </template>
      </DskWysiwygToolbar>
    </div>
    <DskWysiwygBlockHandles
      v-if="handlesShown"
      :controller="controller"
      :host="hostRef"
      :root="rootRef"
      :labels="text.blocks"
      :selection-version="selectionVersion"
      :layout-version="layoutVersion"
      @add="onHandleAdd"
      @change="onBlocksChange"
    />
    <DskWysiwygRemoteCarets
      v-if="remoteCarets.length > 0 && !sourceMode"
      :carets="remoteCarets"
      :host="hostRef"
      :root="rootRef"
      :layout-version="layoutVersion"
    />
  </div>
</template>

<style src="./style.css"></style>

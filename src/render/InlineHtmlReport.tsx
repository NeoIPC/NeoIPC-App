import renderMathInElement from 'katex/contrib/auto-render'
import 'katex/dist/katex.min.css'
import React, {
    FC,
    useContext,
    useEffect,
    useLayoutEffect,
    useRef,
} from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import {
    paneElement,
    putStep,
    recallStep,
    REPORT_CONTAINER_ID,
    reportTop,
    ReportStepContext,
} from './reportMemory'

// The container id lives in `reportMemory`, beside `reportTop`, which
// measures against it; this module re-exports it, where readers of the
// component expect it.
export { REPORT_CONTAINER_ID } from './reportMemory'

interface InlineHtmlReportProps {
    fragmentHtml: string
}

/**
 * Typeset the LaTeX math the report emits as literal `$$…$$` text.
 *
 * The math originates in gt table footnotes (`md("$$…$$")`), which gt passes
 * through as raw text — and Quarto's `minimal` HTML ships no math renderer of
 * its own (its MathJax loader lives in the stripped `<head>`), so the app
 * renders it here with bundled KaTeX: no CDN, CSP-safe. Only `$$`/`\[`/`\(`
 * delimiters are recognized (not bare `$`) to avoid mis-parsing stray dollar
 * signs in the report body. `throwOnError: false` renders a malformed formula
 * as its source rather than aborting the whole pass.
 */
const typesetMath = (container: HTMLElement): void => {
    try {
        renderMathInElement(container, {
            delimiters: [
                { left: '$$', right: '$$', display: true },
                { left: '\\[', right: '\\]', display: true },
                { left: '\\(', right: '\\)', display: false },
            ],
            throwOnError: false,
        })
    } catch (err) {
        console.error('Failed to typeset report math', err)
    }
}

const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink'

/**
 * The address a link in the report points to: its `href`, or for an SVG link
 * written in the older form, its `xlink:href`. `null` for an `a` without one.
 */
const linkAddress = (link: Element): string | null =>
    link.getAttribute('href') ?? link.getAttributeNS(XLINK_NAMESPACE, 'href')

/**
 * The absolute web address a link leaves the report for, resolved against the
 * document's base URL: `null` for a link to a place in the report, and for
 * every scheme but http(s), which is left to the browser (`mailto:`).
 */
const leavingWebAddress = (address: string): string | null => {
    if (address.startsWith('#')) return null
    let url: URL
    try {
        url = new URL(address, document.baseURI)
    } catch {
        return null
    }
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
}

/**
 * Whether the browser saves the file at the web address `url` rather than
 * following `link` to it: `link` has a `download` attribute, and `url` is of
 * the app's own origin. Browsers ignore the attribute for any other origin
 * and follow such a link like any other.
 */
const isHonouredDownload = (link: Element, url: string): boolean =>
    link.hasAttribute('download') && new URL(url).origin === window.location.origin

/**
 * The element of the report `fragment` names, looked up by id: the text as
 * written first, then percent-decoded.
 */
const findFragmentTarget = (container: HTMLElement, fragment: string): HTMLElement | undefined => {
    const byId = (id: string) =>
        Array.from(container.querySelectorAll<HTMLElement>('[id]')).find((element) => element.id === id)
    const asWritten = byId(fragment)
    if (asWritten) return asWritten
    try {
        return byId(decodeURIComponent(fragment))
    } catch {
        return undefined
    }
}

/**
 * Hand `target` the focus without moving the view. A target that cannot take
 * it gains `tabindex="-1"`, which makes it focusable without adding it to the
 * Tab order, and is focused again. One that takes the focus already, such as
 * the footnote reference a footnote's back-link returns to, keeps its place
 * in that order. Whether the focus arrived is what decides, not `tabIndex`,
 * which reports 0 for some elements that cannot take it, an `a` without
 * `href` among them.
 */
const focusWithoutScroll = (target: HTMLElement): void => {
    target.focus({ preventScroll: true })
    if (document.activeElement !== target) {
        target.setAttribute('tabindex', '-1')
        target.focus({ preventScroll: true })
    }
}

/**
 * Scroll the target of a link to a place in the report into view and hand it
 * the focus, the way a skip link does, so keyboard and screen-reader users
 * continue from there; the browser's own fragment navigation would focus
 * nothing for a section. An arrival whose history entry already says where
 * the pane stands passes `scrollIntoView` as `false` and only takes the
 * focus, so the pane is not moved twice.
 */
const focusFragmentTarget = (
    container: HTMLElement,
    fragment: string,
    scrollIntoView = true,
): void => {
    const target = findFragmentTarget(container, fragment)
    if (!target) return
    if (scrollIntoView) target.scrollIntoView({ block: 'start' })
    focusWithoutScroll(target)
}

/**
 * What a history entry pushed for a followed reference carries. Numbers
 * only: a place in the report is named by an id that could be a patient's,
 * and that id must never reach the address or the saved history — the
 * entry says which link was followed and how far into the report the reader
 * had read before and after, and the reader's Back and Forward find the
 * places again from the rendered report itself. The places are measured
 * from the report's top (`reportTop`), not from the pane's, because what
 * stands above the report — the form, an opened section — can change height
 * while the reader is away. `reportNumber` is the store's (`reportMemory`):
 * an entry names the report it was written for and stands inert on any
 * other.
 */
interface ReportStepState {
    kind: typeof REPORT_STEP_STATE
    linkIndex: number
    fromScroll: number
    toScroll: number
    reportNumber: number
}

const REPORT_STEP_STATE = 'neoipc-report-step'

/**
 * The position of the browser's current entry as the router numbers it, or
 * `null` for an entry the router did not write. The router stores
 * `{usr, key, idx}` with every entry of its own and numbers the entry it
 * starts on when none is stored there, so the number belongs to the entry
 * itself and is exact across reloads, not only within one router's life.
 */
const historyStateIndex = (): number | null => {
    const state: unknown = window.history.state
    if (state !== null && typeof state === 'object' && 'idx' in state) {
        const idx = (state as { idx: unknown }).idx
        return typeof idx === 'number' ? idx : null
    }
    return null
}

/**
 * The router's own key for the current entry, or `null` for an entry the
 * router did not write — the one it started on carries no key. Where the
 * index marks a position that a later push reuses once a forward entry has
 * been discarded, the key names one entry for the session's whole life: the
 * identity a step record belongs to.
 */
const historyStateKey = (): string | null => {
    const state: unknown = window.history.state
    if (state !== null && typeof state === 'object' && 'key' in state) {
        const key = (state as { key: unknown }).key
        return typeof key === 'string' ? key : null
    }
    return null
}

/**
 * Mark the web links present when the report is rendered as opening in a new
 * tab without an opener or a referrer. A click on one is handled by
 * {@link followLink}; the attributes serve the ways of following a link that
 * bypass it, such as the browser's context menu, and a click that a script of
 * the report stops before it reaches the report's container. A link whose
 * `download` attribute the browser honours is left as it is, as it is by
 * {@link followLink}.
 */
const markLeavingLinks = (container: HTMLElement): void => {
    for (const link of Array.from(container.querySelectorAll('a'))) {
        const address = linkAddress(link)
        const leaving = address === null ? null : leavingWebAddress(address)
        if (leaving === null || isHonouredDownload(link, leaving)) continue
        link.setAttribute('target', '_blank')
        const rel = new Set((link.getAttribute('rel') ?? '').split(/\s+/).filter(Boolean))
        rel.add('noopener')
        rel.add('noreferrer')
        link.setAttribute('rel', Array.from(rel).join(' '))
    }
}

/**
 * Render an HTML fragment returned by `fragmentMode=true` from the
 * NeoIPC-Reporting backend. The fragment has no `<html>`/`<head>`/
 * `<body>` wrappers and any `<style>` blocks are already prefix-scoped
 * to `#${REPORT_CONTAINER_ID}`.
 *
 * What the backend can't do for us:
 *
 *   1. Inject the markup. We use `innerHTML` rather than React tree
 *      mounting because the fragment is opaque Quarto output — its
 *      tags / attribute names aren't React-compatible (`class` vs
 *      `className`, `tabindex` vs `tabIndex`, custom widget elements,
 *      etc.) and React would refuse to mount it.
 *   2. Typeset the math the report carries as text (see `typesetMath`).
 *   3. Adapt the links to the app: a link to a place in the report
 *      scrolls there instead of navigating, and a web link that leaves
 *      the report opens in a new tab.
 *   4. Re-execute scripts. Browsers don't execute `<script>` tags
 *      inserted via `innerHTML`; htmlwidgets (plotly, leaflet, DT)
 *      need their bootstraps to run, so we replace each with a fresh
 *      element. External `src` scripts get a load gate so subsequent
 *      inline scripts see their globals.
 *
 * The report shares the app's document; this component is the boundary
 * at which a widget that needs a document of its own would be isolated.
 *
 * The container takes the writing direction of the report's own text, which
 * can be in another language than the app.
 */
const InlineHtmlReport: FC<InlineHtmlReportProps> = ({ fragmentHtml }) => {
    const containerRef = useRef<HTMLDivElement>(null)
    const stepContext = useContext(ReportStepContext)
    const location = useLocation()
    const navigate = useNavigate()
    const navigationType = useNavigationType()

    // The step entries themselves are the store's, keyed by the router's key
    // for each pushed entry; this instance tracks the last entry it observed,
    // by index for adjacency and by key for the record. An entry the reader
    // left a step from carries the number of the step entry they pushed, and
    // the arrival is that departure only where it sits exactly one before the
    // entry observed last. The pair goes together because the router reuses a
    // discarded entry's index for the next push, so the index alone cannot say
    // which entry a stored departure belongs to; the key can.
    const observedIndex = useRef<number | null>(null)
    const observedKey = useRef<string | null>(null)
    // The router gives its first entry no key of its own, so Back to it
    // re-presents the key the page mounted under; the location object
    // identity is what tells a new arrival from a re-render, because the
    // router builds a fresh object for every navigation.
    const appliedLocation = useRef<unknown>(undefined)
    // Whether this instance's first render came on anything but a Back —
    // the arrival that mounted the page, push or replace as it may be, is
    // the one the store's place stands for, and the router only reports
    // POP for the app's very first render, never for a mid-session push.
    const mountedOnPush = useRef(navigationType !== 'POP')

    /**
     * Follow a link in the report without the app losing the report.
     * Delegated from the report's container, so it also covers links the
     * report's own scripts add after it is rendered; an SVG link counts as
     * well, with its address in `href` or `xlink:href`.
     *
     * - A link to a place in the report is followed in place: the app routes
     *   on the URL's fragment (`#/reports/…`), so letting the browser follow
     *   `href="#sec-problem-details-3"` would hand the router a route that
     *   does not exist, and its fallback redirect would unmount the page and
     *   discard the report. Once the page belongs to a rendered report (the
     *   step context), the follow also pushes a history entry for the step —
     *   same address, numbers only — so the browser's Back returns to where
     *   the reader read from and Forward leads to the place again.
     * - A web link that leaves the report, such as a patient's Tracker
     *   Capture dashboard, opens in a new tab: following it in place would
     *   replace the app. The tab is opened here, with the browser's own
     *   navigation cancelled, so each click opens exactly one tab; `noopener`
     *   keeps the opened page from reaching back into the app through
     *   `window.opener`.
     *
     * Both take over a click whatever its modifier keys, and a middle click,
     * which arrives as `auxclick`. For a link to a place in the report that
     * is necessary: a browser left to handle either would open the app's own
     * address in a new tab, which lands on its first page rather than on the
     * report. A web link is treated the same way, so every tab opened for one
     * is opened here with `noopener`. The browser still chooses the kind of
     * tab or window from the modifier keys: Chromium opens a background tab
     * for a Ctrl-click and a new window for a Shift-click, as it does for the
     * link itself.
     *
     * A link with a `download` attribute to an address of the app's own
     * origin is left to the browser, which saves the file rather than showing
     * it in a tab; for any other origin browsers ignore the attribute, so
     * such a link is a web link like any other. Other buttons, and links of
     * any other scheme, are left to the browser, and a click a script of the
     * report has already cancelled is left to that script.
     *
     * The handler reads the router's current location and this instance's
     * entries, which a listener attached once per fragment could not: it is
     * held in a ref and dispatched through a stable shim.
     */
    const followRef = useRef<(event: MouseEvent) => void>(() => {})
    const dispatchFollow = useRef((event: MouseEvent) => followRef.current(event))
        .current
    followRef.current = (event: MouseEvent): void => {
        if (event.defaultPrevented) return
        if (event.type === 'auxclick' && event.button !== 1) return
        const container = event.currentTarget
        if (!(container instanceof HTMLElement) || !(event.target instanceof Element)) return
        const link = event.target.closest('a')
        if (!link || !container.contains(link)) return
        const address = linkAddress(link)
        if (address === null) return

        if (address.startsWith('#')) {
            event.preventDefault()
            const reportNumber = stepContext?.reportNumber
            if (reportNumber === undefined || reportNumber === null) {
                focusFragmentTarget(container, address.slice(1))
                return
            }
            const pane = paneElement()
            const fromAbsolute = pane?.scrollTop ?? 0
            focusFragmentTarget(container, address.slice(1))
            const linkIndex = Array.from(container.querySelectorAll('a')).indexOf(link)
            // The two places of the step are measured from the report's top,
            // not the pane's: the reader can open a section above the report
            // between the step and Back, and then the pane's own numbers lead
            // elsewhere. The report's height above the pane does not move
            // with the pane's scroll — the report's rectangle travels with
            // it — so one reading after the scroll grounds both places.
            const top = pane === null ? 0 : reportTop(pane)
            const fromScroll = fromAbsolute - top
            const toScroll = (pane?.scrollTop ?? fromAbsolute) - top
            const state: ReportStepState = {
                kind: REPORT_STEP_STATE,
                linkIndex,
                fromScroll,
                toScroll,
                reportNumber,
            }
            navigate(
                { pathname: location.pathname, search: location.search },
                { state },
            )
            // The router writes the new entry synchronously, so its own key
            // is already standing in `history.state` here — the identity the
            // departure record belongs to, which no later entry will share.
            const pushedKey = historyStateKey()
            const pushedIndex = historyStateIndex()
            if (pushedKey !== null && pushedIndex !== null && linkIndex >= 0) {
                putStep(pushedKey, {
                    linkIndex,
                    fromScroll,
                    toScroll,
                    reportNumber,
                })
                observedKey.current = pushedKey
                observedIndex.current = pushedIndex
            }
            return
        }
        const leaving = leavingWebAddress(address)
        if (leaving === null || isHonouredDownload(link, leaving)) return
        event.preventDefault()
        window.open(leaving, '_blank', 'noopener,noreferrer')
    }

    // A layout effect on purpose: a page's own layout effects —
    // `useRememberedPane` handing the pane its reading position back —
    // run only after the children's have, and a pane holds a place only
    // once there is content deep enough to reach it. As a passive effect
    // the restore would find the container empty and clamp to its top.
    useLayoutEffect(() => {
        const container = containerRef.current
        if (!container) return

        let cancelled = false
        container.innerHTML = fragmentHtml
        typesetMath(container)
        markLeavingLinks(container)
        container.addEventListener('click', dispatchFollow)
        container.addEventListener('auxclick', dispatchFollow)

        const reExecute = async () => {
            const scripts = Array.from(container.querySelectorAll('script'))
            for (const original of scripts) {
                if (cancelled) return
                await replaceScript(original)
            }
        }

        reExecute().catch((err) => {
            console.error('Failed re-executing report scripts', err)
        })

        return () => {
            cancelled = true
            container.removeEventListener('click', dispatchFollow)
            container.removeEventListener('auxclick', dispatchFollow)
            container.innerHTML = ''
        }
    }, [fragmentHtml, dispatchFollow])

    // Declared after the effect above so the report is in the container by
    // the time an arrival looks a link up in it. The location object
    // identity, noted at `appliedLocation`, is what makes an arrival apply
    // exactly once. The arrival that mounted the page stands aside, at
    // whichever of its renders it arrived: on a Back mount the router
    // itself reports POP there, on a push or replace mount `mountedOnPush`
    // tells it. That arrival is the mount's own, and the page keeps the
    // place its store gave it — an entry replays only within a live mount.
    useEffect(() => {
        if (navigationType !== 'POP') return
        if (appliedLocation.current === location) return
        const fresh =
            !mountedOnPush.current && appliedLocation.current === undefined
        appliedLocation.current = location
        const index = historyStateIndex()
        const key = historyStateKey()
        const observed = observedIndex.current
        const observedAt = observedKey.current
        observedIndex.current = index
        observedKey.current = key

        const container = containerRef.current
        const pane = paneElement()
        const reportNumber = stepContext?.reportNumber ?? null
        // A Back from a step of this very report arrives exactly one entry
        // before the last observed: the reader stands again where they read
        // from, at the reference they followed, and the record of that
        // departure — looked up by the key the entry it was pushed onto
        // carried — decides, whatever state the arrived-at entry itself
        // carries. The key, not the index, because a new push after a Back
        // can reuse a discarded reference entry's index while its record
        // stands; only its own key can never be met by another entry. In a
        // chain of two followed references, the first and the second, the
        // entry between them was pushed by the first and its own state
        // describes the first; a Back onto it undoes the second, it does not
        // replay the first.
        if (
            container !== null &&
            index !== null &&
            observed !== null &&
            observedAt !== null &&
            index === observed - 1
        ) {
            const step = recallStep(observedAt)
            if (step !== undefined && step.reportNumber === reportNumber) {
                const link = Array.from(container.querySelectorAll('a'))[
                    step.linkIndex
                ]
                if (link !== undefined) {
                    if (pane) pane.scrollTop = step.fromScroll + reportTop(pane)
                    focusWithoutScroll(link)
                    return
                }
            }
        }
        const state = location.state as ReportStepState | null
        if (state !== null && typeof state === 'object' && state.kind === REPORT_STEP_STATE) {
            // A fresh remount — Back or a menu visit returning across pages,
            // and the arrival on a mount that has not applied a location yet —
            // stands at the place the reader left it, which the page restored
            // from the store; replaying the reference's own target here would
            // overwrite that place, so the entry moves nothing on such an
            // arrival. Within a live mount, where the store did not restore
            // anything, the entry replays as the reader expects a Forward or
            // a jump inside the report to: the place its reference leads to,
            // and the focus there — without scrolling twice, the pane takes
            // the recorded position.
            if (fresh) return
            if (state.reportNumber !== reportNumber || container === null) return
            const link = Array.from(container.querySelectorAll('a'))[state.linkIndex]
            // An entry that names a link the report does not show — a
            // hand-written entry, or one older than the anchors it was
            // written against — moves nothing: the pane takes a place only
            // where the report itself offers the reference.
            if (link === undefined) return
            const target = linkAddress(link)
            if (pane) pane.scrollTop = state.toScroll + reportTop(pane)
            if (target !== null && target.startsWith('#')) {
                focusFragmentTarget(container, target.slice(1), false)
            }
        }
    }, [navigationType, location, stepContext])

    return <div id={REPORT_CONTAINER_ID} dir="auto" ref={containerRef} />
}

const replaceScript = (original: HTMLScriptElement): Promise<void> => {
    const replacement = document.createElement('script')
    for (const { name, value } of Array.from(original.attributes)) {
        replacement.setAttribute(name, value)
    }
    replacement.text = original.text

    const isExternal = original.hasAttribute('src')
    const gate = isExternal
        ? new Promise<void>((resolve) => {
              const settle = () => resolve()
              replacement.addEventListener('load', settle, { once: true })
              replacement.addEventListener('error', settle, { once: true })
          })
        : Promise.resolve()

    original.parentNode?.replaceChild(replacement, original)
    return gate
}

export default InlineHtmlReport

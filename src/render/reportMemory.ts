import {
    createContext,
    useEffect,
    useLayoutEffect,
    useState,
} from 'react'

/**
 * Container id the backend's fragment-mode transformer prefix-scopes
 * the report's CSS to. Has to match the `container` parameter the
 * backend emits in `Content-Type: text/html; profile="neoipc-fragment";
 * container="#neoipc-rendered-report"`.
 */
export const REPORT_CONTAINER_ID = 'neoipc-rendered-report'

// What the app last showed of each report kind, so that leaving the page and
// coming back — through the browser's Back, a Forward, or the menu — hands
// the reader the same report, the same form values, and the same reading
// position. `reportNumber` comes from a counter shared by all kinds: every
// arriving result and every clearing takes a fresh number, so a history
// entry written for one report can tell, by that number alone, whether the
// page it lands on still shows that report. The app does not reload when the
// session is lost, so the page cannot rely on a fresh document to empty this
// store: the 401 and 403 paths call `forgetAll()` themselves.
/** What the page hands back on arrival: which report, which values, and
 * where the reader had read to. `aux` holds the form's choices that no
 * value carries — the content preset, the benchmark mode — so a returning
 * reader is handed back the form as they left it, not only its values. */
export interface StoredReport {
    reportNumber: number
    values: unknown
    result: unknown
    scroll: number
    aux: Record<string, unknown>
}

const store = new Map<string, StoredReport>()

/** What the reader left behind when they stepped away from a reference. */
export interface StepEntry {
    linkIndex: number
    fromScroll: number
    toScroll: number
    reportNumber: number
}

// What each pushed step entry leads from and to, keyed by the router's
// location key for the entry it was pushed onto. The report page remounts
// when the reader leaves it and Back brings them to a step entry, so the
// entries belong to the session, not to the mount that pushed them. Keys,
// not indices: the router reuses a discarded entry's index for the next
// push, while each push carries a freshly minted key of its own, so a
// record is reached only by the entry it was written for.
const stepEntries = new Map<string, StepEntry>()

/** Record what a pushed step entry leads from and to, by its location key. */
export const putStep = (locationKey: string, entry: StepEntry): void => {
    stepEntries.set(locationKey, entry)
}

/** What the reader left at the entry of this location key, if a step led. */
export const recallStep = (
    locationKey: string | null | undefined
): StepEntry | undefined =>
    locationKey === null || locationKey === undefined
        ? undefined
        : stepEntries.get(locationKey)

// Never reset with the store: history entries written before a `forgetAll()`
// stay in the browser's history, and a number reused after one would make
// such an entry read as live.
let lastReportNumber = 0

/** The last report of this category, or nothing if none was shown. */
export const recall = (categoryId: string): StoredReport | undefined =>
    store.get(categoryId)

/** Record the values the form of this category last held. */
export const putValues = (categoryId: string, values: unknown): void => {
    const entry = store.get(categoryId)
    if (entry) {
        entry.values = values
    } else {
        store.set(categoryId, {
            reportNumber: lastReportNumber,
            values,
            result: null,
            scroll: 0,
            aux: {},
        })
    }
}

/**
 * Record a form choice that no value carries, merged into what the page
 * remembered before: the reader's content preset and benchmark mode belong
 * to the remembered form as much as the values do.
 */
export const putAux = (
    categoryId: string,
    choices: Record<string, unknown>
): void => {
    const entry = store.get(categoryId)
    if (entry) {
        entry.aux = { ...entry.aux, ...choices }
    } else {
        store.set(categoryId, {
            reportNumber: lastReportNumber,
            values: undefined,
            result: null,
            scroll: 0,
            aux: { ...choices },
        })
    }
}

/**
 * Record a result — `null` for a page that stands with no report again —
 * and return the number it was given. A history entry keeps that number to
 * tell whether it still stands on the report it was written for.
 */
export const putResult = (categoryId: string, result: unknown): number => {
    lastReportNumber += 1
    const entry = store.get(categoryId)
    if (entry) {
        entry.result = result
        entry.reportNumber = lastReportNumber
    } else {
        store.set(categoryId, {
            reportNumber: lastReportNumber,
            values: undefined,
            result,
            scroll: 0,
            aux: {},
        })
    }
    return lastReportNumber
}

/**
 * Record how far into the report the reader had read. The place is measured
 * from the report's top (`reportTop`), not from the pane's, so what stands
 * above the report can change height while the reader is away without
 * moving the place back.
 */
export const putScroll = (categoryId: string, scroll: number): void => {
    const entry = store.get(categoryId)
    if (entry) {
        entry.scroll = scroll
    } else {
        store.set(categoryId, {
            reportNumber: lastReportNumber,
            values: undefined,
            result: null,
            scroll,
            aux: {},
        })
    }
}

// The pages that show a report, so the loss of a session reaches them and
// not only the store: a page whose report is gone from the store must not
// go on showing it.
const sessionLossListeners = new Set<() => void>()

/**
 * Call `listener` whenever the store is emptied for the loss of a session,
 * and return the function that stops it again.
 */
export const onSessionLoss = (listener: () => void): (() => void) => {
    sessionLossListeners.add(listener)
    return () => {
        sessionLossListeners.delete(listener)
    }
}

/**
 * Empty the store, as the loss of the session asks. The step entries go
 * with it: the reports they lead through are gone with the store, and the
 * counter goes on, so no history entry that survives can read as live.
 * Mounted pages hear it too and hand their own report back: the data it
 * rendered belongs to a session that is over.
 */
export const forgetAll = (): void => {
    store.clear()
    stepEntries.clear()
    for (const listener of sessionLossListeners) {
        listener()
    }
}

/**
 * Which report the page shows, for the history entries the report's own
 * references push: an entry names the number of the report it was written
 * for, and stands inert on a page showing any other.
 */
export const ReportStepContext = createContext<{
    categoryId: string
    reportNumber: number | null
} | null>(null)

/**
 * The pane the app scrolls — `main`, the scroll container of the app shell —
 * or nothing where no page is mounted.
 */
export const paneElement = (): HTMLElement | null =>
    document.querySelector('main')

/**
 * How far the rendered report begins below the top of the pane's scrolled
 * content, or `0` where the page shows none. A place in the report is kept
 * relative to this rather than as an absolute pane offset, because the form
 * above the report can collapse a section — or gain one — between the reader
 * leaving and returning, which moves the report within the pane without
 * moving the place the reader was reading.
 */
export const reportTop = (pane: HTMLElement): number => {
    const report = document.getElementById(REPORT_CONTAINER_ID)
    if (!report || !report.hasChildNodes()) return 0
    return (
        report.getBoundingClientRect().top -
        pane.getBoundingClientRect().top +
        pane.scrollTop
    )
}

/**
 * Hand the page back the reading position its category last had, and leave
 * the current one behind when the page is left. Both ends carry the place as
 * a distance into the report (`reportTop`), so a form that changed height
 * above the report while the reader was away does not shift where they
 * return to; a place that lands above the document's top leaves the pane at
 * its top, as the browser clamps it there.
 *
 * A layout effect, so an arrival of a followed reference — whose own entry
 * describes a place deeper in the report, restored by `InlineHtmlReport`'s
 * effect — runs afterwards and wins over the stored position.
 */
export const useRememberedPane = (categoryId: string): void => {
    useLayoutEffect(() => {
        const pane = paneElement()
        if (pane) {
            const remembered = recall(categoryId)?.scroll
            pane.scrollTop =
                remembered === undefined ? 0 : remembered + reportTop(pane)
        }
        return () => {
            const left = paneElement()
            if (left) {
                putScroll(categoryId, left.scrollTop - reportTop(left))
            }
        }
    }, [categoryId])
}

/**
 * How often this component has heard of a lost session. A report page gives
 * the number to the form as its React `key`, so each loss remounts the form
 * as on a first visit; since `forgetAll()` has emptied the store by then, the
 * fresh form opens on nothing of the session that is over.
 */
export const useSessionLossCount = (): number => {
    const [count, setCount] = useState(0)
    useEffect(
        () => onSessionLoss(() => setCount((current) => current + 1)),
        [],
    )
    return count
}

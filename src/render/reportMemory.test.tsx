import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { REPORT_CONTAINER_ID } from './InlineHtmlReport'
import {
    forgetAll,
    putResult,
    putScroll,
    putStep,
    putValues,
    recall,
    recallStep,
    reportTop,
    useRememberedPane,
} from './reportMemory'

// Importing the component pulls in KaTeX, whose typesetting these tests do
// not exercise; see the KaTeX note in InlineHtmlReport.test.tsx.
jest.mock('katex/contrib/auto-render', () => ({ __esModule: true, default: jest.fn() }), {
    virtual: true,
})

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

// The store of the last report of each kind, what Back and a menu visit
// hand back. Its numbers tell a history entry whether it still stands on
// the report it was written for; the entry shapes are what
// `InlineHtmlReport.test.tsx` drives through the browser's history.
describe('reportMemory', () => {
    beforeEach(() => {
        forgetAll()
    })

    it('knows nothing of a category nobody has visited', () => {
        expect(recall('reports/validation')).toBeUndefined()
    })

    it('holds the form values a category last showed', () => {
        putValues('reports/validation', { period: '2026-12' })

        expect(recall('reports/validation')).toMatchObject({
            reportNumber: 0,
            values: { period: '2026-12' },
            result: null,
            scroll: 0,
        })
    })

    it('numbers every arriving report above the last, whichever kind it is', () => {
        const first = putResult('reports/validation', {
            fragmentHtml: '<p>first</p>',
        } as never)
        const other = putResult('reports/reference', {
            fragmentHtml: '<p>other</p>',
        } as never)
        const second = putResult('reports/validation', {
            fragmentHtml: '<p>second</p>',
        } as never)

        expect(second).toBeGreaterThan(first)
        expect(second).toBeGreaterThan(other)
        expect(recall('reports/validation')).toMatchObject({
            reportNumber: second,
            result: { fragmentHtml: '<p>second</p>' },
        })
    })

    it('numbers a report that left again, so no entry of the old one remains live', () => {
        const old = putResult('reports/validation', {
            fragmentHtml: '<p>gone</p>',
        } as never)
        const cleared = putResult('reports/validation', null)

        expect(cleared).toBeGreaterThan(old)
        expect(recall('reports/validation')).toMatchObject({
            reportNumber: cleared,
            result: null,
        })
    })

    it('keeps what a merge did not touch', () => {
        putValues('reports/validation', { period: '2026-12' })
        putResult('reports/validation', { fragmentHtml: '<p>x</p>' } as never)
        putScroll('reports/validation', 420)

        expect(recall('reports/validation')).toMatchObject({
            values: { period: '2026-12' },
            result: { fragmentHtml: '<p>x</p>' },
            scroll: 420,
        })
    })

    it('forgets everything, as the loss of the session asks', () => {
        putValues('reports/validation', { period: '2026-12' })
        forgetAll()

        expect(recall('reports/validation')).toBeUndefined()
    })

    it('holds a step record by its entry key, and loses it with the session', () => {
        putStep('k-a', {
            linkIndex: 0,
            fromScroll: 300,
            toScroll: 500,
            reportNumber: 3,
        })

        expect(recallStep('k-a')).toEqual({
            linkIndex: 0,
            fromScroll: 300,
            toScroll: 500,
            reportNumber: 3,
        })
        expect(recallStep('k-b')).toBeUndefined()

        forgetAll()
        expect(recallStep('k-a')).toBeUndefined()
    })
})

// jsdom lays nothing out and gives every rectangle as zero, so the height a
// form loses or gains between leaving and returning has to be stood in for.
// With the pane at the top of the viewport and the report 200 px down — the
// form above it — `reportTop` is 200, and the two positions differ by that.
describe('reportMemory with the report standing below a form', () => {
    const REPORT_TOP = 200
    let pane: HTMLElement
    let report: HTMLDivElement
    // The stand-in is installed on the prototype, as jsdom defines
    // `getBoundingClientRect` there; one installation covers a test that
    // replaces the report element between leaving and returning.
    const originalRect = Element.prototype.getBoundingClientRect

    // A browser's rectangle of the report moves with the pane's scroll, its
    // distance into the scrolled content not so; the stand-in keeps that
    // distance fixed and shifts the rectangle by the pane's `scrollTop`, so
    // the two numbers of `reportTop` answer as they do in a laid-out
    // browser instead of degenerating into one another.
    const installRects = (rects: { pane: number; report: number | null }): void => {
        Element.prototype.getBoundingClientRect = function (
            this: Element
        ): DOMRect {
            const top =
                this === report
                    ? (rects.report ?? 0) - pane.scrollTop
                    : this === pane
                      ? rects.pane
                      : 0
            return {
                top,
                left: 0,
                bottom: 0,
                right: 0,
                width: 0,
                height: 0,
                x: 0,
                y: top,
                toJSON: () => ({}),
            } as DOMRect
        }
    }

    const scrollSetter = (clampToTop: boolean): void => {
        let held = 0
        Object.defineProperty(pane, 'scrollTop', {
            configurable: true,
            get: () => held,
            set: (value: number) => {
                held = clampToTop && value < 0 ? 0 : value
            },
        })
    }

    beforeEach(() => {
        forgetAll()
        pane = document.createElement('main')
        report = document.createElement('div')
        report.id = REPORT_CONTAINER_ID
        report.appendChild(document.createElement('p'))
        scrollSetter(false)
        document.body.appendChild(pane)
        // The report stands inside the pane, as on the app's pages, so the
        // pane's scroll moves the report's rectangle.
        pane.appendChild(report)
        installRects({ pane: 0, report: REPORT_TOP })
    })

    afterEach(() => {
        Element.prototype.getBoundingClientRect = originalRect
        report.remove()
        pane.remove()
    })

    it('names a place in the report by its distance from the report', () => {
        pane.scrollTop = 700

        expect(pane.scrollTop).toBe(700)
        expect(reportTop(pane)).toBe(REPORT_TOP)
    })

    it('hands back the same place in the report when the form above grew', () => {
        scrollSetter(true)
        const Page = () => {
            useRememberedPane('reports/validation')
            return null
        }
        const host = document.createElement('div')
        document.body.appendChild(host)

        // A first visit finds the pane at its top, so the reader's place —
        // the pane at 700 with the report's top at 200 — is taken after the
        // mount. Leaving through the hook's cleanup saves the distance into
        // the report.
        const first = createRoot(host)
        act(() => first.render(<Page />))
        pane.scrollTop = 700
        act(() => first.unmount())

        // The form above the report has meanwhile grown by 300 px.
        installRects({ pane: 0, report: REPORT_TOP + 300 })
        const second = createRoot(host)
        act(() => second.render(<Page />))

        expect(pane.scrollTop).toBe(1000)

        act(() => second.unmount())
        host.remove()
    })

    it('stops the pane at its top when the reader stood above the report', () => {
        scrollSetter(true)
        const Page = () => {
            useRememberedPane('reports/validation')
            return null
        }
        const host = document.createElement('div')
        document.body.appendChild(host)

        // The reader in the form above the report, 150 px short of the
        // report's top — again after the first visit's own top.
        const first = createRoot(host)
        act(() => first.render(<Page />))
        pane.scrollTop = 50
        act(() => first.unmount())

        // The form above has meanwhile collapsed: the saved distance would
        // put the pane above the document's top, which stops at its top.
        installRects({ pane: 0, report: 0 })
        const second = createRoot(host)
        act(() => second.render(<Page />))

        expect(pane.scrollTop).toBe(0)

        act(() => second.unmount())
        host.remove()
    })

    it('is inert without a report, and its absence does not shift the numbers', () => {
        // The container stands but holds nothing — no report rendered yet:
        // the distance is zero without any rectangle being read.
        report.replaceChildren()
        expect(reportTop(pane)).toBe(0)
        report.appendChild(document.createElement('p'))

        scrollSetter(true)
        const Page = () => {
            useRememberedPane('reports/validation')
            return null
        }
        const host = document.createElement('div')
        document.body.appendChild(host)

        // The reader's place, taken after the first visit's own mount. The
        // report is gone before leaving, so the pane number is saved as it
        // stands, and a return without a report puts it back unchanged —
        // neither shifted by a distance that no longer has a report to
        // measure from.
        const first = createRoot(host)
        act(() => first.render(<Page />))
        pane.scrollTop = 700
        report.replaceChildren()
        act(() => first.unmount())

        const second = createRoot(host)
        act(() => second.render(<Page />))

        expect(pane.scrollTop).toBe(700)
        act(() => second.unmount())
        host.remove()

        // And without the container at all, the same zero.
        report.remove()
        expect(reportTop(pane)).toBe(0)
    })
})

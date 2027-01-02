import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import type { NavigateFunction } from 'react-router-dom'
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import InlineHtmlReport, { REPORT_CONTAINER_ID } from './InlineHtmlReport'
import {
    forgetAll,
    putScroll,
    ReportStepContext,
    useRememberedPane,
} from './reportMemory'

// Jest 27 ignores the `exports` map through which KaTeX publishes its
// auto-render entry point; typesetting the report's math is not what these
// tests are about.
jest.mock('katex/contrib/auto-render', () => ({ __esModule: true, default: jest.fn() }), {
    virtual: true,
})

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const FRAGMENT = `
<p><a id="to-details" href="#sec-problem-details-3">See the details.</a></p>
<p><a id="to-nowhere" href="#sec-missing">A reference to nothing.</a></p>
<p><a id="to-escaped" href="#a%20b">A reference written with an escape.</a></p>
<h2 id="sec-problem-details-3">Details</h2>
<h2 id="a%20b">The id as written</h2>
<h2 id="a b">The id decoded</h2>
<p><a id="to-cafe" href="#caf%C3%A9">A reference only its decoded form finds.</a></p>
<h2 id="café">Café</h2>
<p>A claim.<a id="fnref1" href="#fn1" class="footnote-ref">1</a></p>
<ol><li id="fn1">The footnote. <a id="fnback1" href="#fnref1" class="footnote-back">↩︎</a></li></ol>
<p><a id="to-percent" href="#100%">A reference with a malformed escape.</a></p>
<p><a id="to-anchor" href="#bare-anchor">A reference to an anchor without an address.</a></p>
<p><a id="bare-anchor">An anchor without an address</a></p>
<h3><a id="dashboard" href="https://dhis.example/dhis-web-tracker-capture/index.html#/dashboard?tei=T1" rel="external">P1</a></h3>
<p><a id="support" href="mailto:support@example.org">Support</a></p>
<p><a id="table-file" href="tables/problems.csv" download>The problems as a table</a></p>
<p><a id="foreign-file" href="https://example.org/problems.csv" download>The problems elsewhere</a></p>
<svg><a id="figure-source" xlink:href="https://example.org/figure-source"><text id="figure-label">Source</text></a></svg>
`

/**
 * The app's routing reduced to what the report depends on: the page that
 * shows it, and the catch-all redirect to the first page that a fragment the
 * router cannot place leads to. The router takes the app's own future flags,
 * so it updates and resolves routes as the app's does.
 */
const App = () => (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
            <Route path="/reports/validation" element={<InlineHtmlReport fragmentHtml={FRAGMENT} />} />
            <Route path="/reports/partner" element={<p id="first-page">First page</p>} />
            <Route path="*" element={<Navigate to="/reports/partner" replace />} />
        </Routes>
    </HashRouter>
)

/** jsdom follows a link a task after its click; let that and the router run. */
const settle = () =>
    act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
    })

describe('InlineHtmlReport', () => {
    let host: HTMLDivElement
    let root: Root
    let scrolledTo: Element[]
    let opened: jest.SpyInstance

    beforeEach(() => {
        // jsdom lays nothing out, so it has no scrollIntoView of its own.
        scrolledTo = []
        Element.prototype.scrollIntoView = function (this: Element) {
            scrolledTo.push(this)
        }
        // jsdom opens no windows; the tabs a link opens are what is asserted.
        opened = jest.spyOn(window, 'open').mockImplementation(() => null)
        window.location.hash = '#/reports/validation'
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
        act(() => root.render(<App />))
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
        opened.mockRestore()
    })

    const element = (id: string): HTMLElement => {
        const found = Array.from(host.querySelectorAll<HTMLElement>('[id]')).find(
            (candidate) => candidate.id === id
        )
        if (!found) throw new Error(`no element #${id} on the page`)
        return found
    }

    const dispatch = (link: Element, type: 'click' | 'auxclick', button = 0): boolean => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, button })
        act(() => {
            link.dispatchEvent(event)
        })
        return event.defaultPrevented
    }

    // The report can be in another language than the app, which may run the
    // other way; jsdom lays no text out, so the attribute is what it can tell.
    it('takes the writing direction from the report rather than from the app', () => {
        expect(element(REPORT_CONTAINER_ID).getAttribute('dir')).toBe('auto')
    })

    it('keeps the report on screen when a reference to a place in it is followed', async () => {
        act(() => element('to-details').click())
        await settle()

        const target = element('sec-problem-details-3')
        expect(window.location.hash).toBe('#/reports/validation')
        expect(host.querySelector('#first-page')).toBeNull()
        expect(scrolledTo).toEqual([target])
        expect(document.activeElement).toBe(target)
        expect(target.getAttribute('tabindex')).toBe('-1')
    })

    it('keeps the report on screen for a reference whose target is missing too', async () => {
        act(() => element('to-nowhere').click())
        await settle()

        expect(window.location.hash).toBe('#/reports/validation')
        expect(host.querySelector('#first-page')).toBeNull()
        expect(scrolledTo).toEqual([])
    })

    it('follows a middle click on a reference in place, and leaves other buttons alone', () => {
        expect(dispatch(element('to-details'), 'auxclick', 1)).toBe(true)
        expect(document.activeElement).toBe(element('sec-problem-details-3'))
        expect(dispatch(element('to-details'), 'auxclick', 2)).toBe(false)
    })

    it('looks a reference up by id: the text as written first, then percent-decoded', () => {
        dispatch(element('to-escaped'), 'click')

        expect(document.activeElement).toBe(element('a%20b'))
    })

    it('finds a target by the percent-decoded id when no id matches the text as written', () => {
        expect(host.querySelector('[id="caf%C3%A9"]')).toBeNull()

        dispatch(element('to-cafe'), 'click')

        expect(document.activeElement).toBe(element('café'))
    })

    // Pandoc's footnote back-link targets the footnote reference, an `a[href]`
    // that is in the Tab order already; `tabindex="-1"` would take it out.
    it('focuses a target that can take the focus without changing its tabindex', () => {
        dispatch(element('fnback1'), 'click')

        const reference = element('fnref1')
        expect(document.activeElement).toBe(reference)
        expect(reference.hasAttribute('tabindex')).toBe(false)
    })

    // An `a` without `href` reports a tabIndex of 0 but cannot take the focus.
    it('makes a target focusable when the focus does not reach it', () => {
        const anchor = element('bare-anchor')
        expect(anchor.tabIndex).toBe(0)

        dispatch(element('to-anchor'), 'click')

        expect(document.activeElement).toBe(anchor)
        expect(anchor.getAttribute('tabindex')).toBe('-1')
    })

    it('keeps the report on screen for a reference with a malformed escape', async () => {
        const errors: unknown[] = []
        const recordError = (event: ErrorEvent): void => {
            errors.push(event.error)
            event.preventDefault()
        }
        window.addEventListener('error', recordError)
        try {
            expect(dispatch(element('to-percent'), 'click')).toBe(true)
            await settle()
        } finally {
            window.removeEventListener('error', recordError)
        }

        expect(errors).toEqual([])
        expect(window.location.hash).toBe('#/reports/validation')
        expect(host.querySelector('#first-page')).toBeNull()
        expect(scrolledTo).toEqual([])
    })

    it('opens a web link that leaves the report in exactly one new tab, without an opener', () => {
        expect(dispatch(element('dashboard'), 'click')).toBe(true)

        expect(opened.mock.calls).toEqual([
            [
                'https://dhis.example/dhis-web-tracker-capture/index.html#/dashboard?tei=T1',
                '_blank',
                'noopener,noreferrer',
            ],
        ])
    })

    it('opens one new tab for a middle click on a web link, and leaves other buttons alone', () => {
        expect(dispatch(element('dashboard'), 'auxclick', 1)).toBe(true)
        expect(dispatch(element('dashboard'), 'auxclick', 2)).toBe(false)

        expect(opened).toHaveBeenCalledTimes(1)
    })

    it('opens a web link that a report script adds after rendering in a new tab', () => {
        const container = host.querySelector('#neoipc-rendered-report')
        act(() => {
            container?.insertAdjacentHTML(
                'beforeend',
                '<p><a id="added-later" href="https://example.org/added">Added by a script</a></p>'
            )
        })

        expect(dispatch(element('added-later'), 'click')).toBe(true)
        expect(opened).toHaveBeenCalledWith(
            'https://example.org/added',
            '_blank',
            'noopener,noreferrer'
        )
    })

    it('opens an SVG link written with xlink:href in a new tab', () => {
        const label = host.querySelector('[id="figure-label"]')
        if (!label) throw new Error('no SVG link label on the page')

        expect(dispatch(label, 'click')).toBe(true)
        expect(opened).toHaveBeenCalledWith(
            'https://example.org/figure-source',
            '_blank',
            'noopener,noreferrer'
        )
    })

    it('marks the web links present at rendering to open in a new tab, without an opener', () => {
        const dashboard = element('dashboard')

        expect(dashboard.getAttribute('target')).toBe('_blank')
        expect(dashboard.getAttribute('rel')?.split(' ').sort()).toEqual(
            ['external', 'noopener', 'noreferrer']
        )
    })

    it('leaves a click a report script has cancelled to that script', () => {
        const dashboard = element('dashboard')
        const cancel = (event: Event): void => event.preventDefault()
        dashboard.addEventListener('click', cancel)
        try {
            dispatch(dashboard, 'click')
        } finally {
            dashboard.removeEventListener('click', cancel)
        }

        expect(opened).not.toHaveBeenCalled()
    })

    it('leaves a link of another scheme to the browser', () => {
        const support = element('support')

        expect(support.hasAttribute('target')).toBe(false)
        expect(dispatch(support, 'click')).toBe(false)
        expect(opened).not.toHaveBeenCalled()
    })

    // A browser saves the file a `download` link of the document's own origin
    // names; opened in a tab, it would be shown instead and lose its name.
    it('leaves a download link of the app\'s own origin to the browser, which saves the file', () => {
        const tableFile = element('table-file')

        expect(tableFile.hasAttribute('target')).toBe(false)
        expect(tableFile.hasAttribute('rel')).toBe(false)
        expect(dispatch(tableFile, 'click')).toBe(false)
        expect(dispatch(tableFile, 'auxclick', 1)).toBe(false)
        expect(opened).not.toHaveBeenCalled()
    })

    // Browsers ignore `download` across origins and follow the link, which
    // in place would replace the app.
    it('opens a download link of another origin in a new tab, like any web link', () => {
        const foreignFile = element('foreign-file')

        expect(foreignFile.getAttribute('target')).toBe('_blank')
        expect(dispatch(foreignFile, 'click')).toBe(true)
        expect(opened.mock.calls).toEqual([
            ['https://example.org/problems.csv', '_blank', 'noopener,noreferrer'],
        ])
    })
})

// A report page that has run shows a reference to a place in itself; a
// reader who follows it and presses Back expects to stand again where they
// read from, and Forward to reach the place again. Two references to one
// place must not be confused, the address must never carry a fragment that
// could name a patient, and an entry written for a report the reader has
// since replaced must not stir.
describe('InlineHtmlReport under the browser\'s Back and Forward', () => {
    let host: HTMLDivElement
    let pane: HTMLElement
    let root: Root
    // The suite replaces the prototype's `scrollIntoView`; hand it back when
    // done, so a later suite sees what it would without this one.
    const originalScrollIntoView = Element.prototype.scrollIntoView
    // jsdom lays nothing out and gives every rectangle as zero, so the height
    // of a form above the report has to be stood in for. jsdom defines
    // `getBoundingClientRect` on `Element.prototype`, which is where the
    // stand-in goes too.
    const originalRect = Element.prototype.getBoundingClientRect

    // A browser's rectangle of the report moves with the pane's scroll, its
    // distance into the scrolled content not so; the stand-in keeps that
    // distance fixed and shifts the rectangle by the pane's `scrollTop`, so
    // the two numbers a position is measured by answer as they do in a
    // laid-out browser instead of degenerating into one another.
    const installRects = (rects: {
        pane: number
        report: number | null
    }): void => {
        Element.prototype.getBoundingClientRect = function (
            this: Element
        ): DOMRect {
            const report = this.id === REPORT_CONTAINER_ID
            const top = report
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

    // Two links to one section, and a third to a place whose id could name a
    // patient. Each target carries the position its heading would occupy.
    const STEP_FIXTURE = `
<p><a id="l-a" href="#shared">To the section, first way.</a></p>
<p><a id="l-b" href="#shared">To the section, second way.</a></p>
<p><a id="l-patient" href="#patient-P-12345">A patient's place.</a></p>
<h2 id="shared" data-pos="700">The section</h2>
<h2 id="patient-P-12345" data-pos="1000">The patient</h2>
`

    // A way for a test to push a hand-written history state, as a reader who
    // edited the saved history would leave it.
    let navigateTo: NavigateFunction
    const StateWriter = () => {
        navigateTo = useNavigate()
        return null
    }

    // The report as a page shows it: the remembered pane beside it, so a
    // remount hands back the place the reader left.
    const Page = () => {
        useRememberedPane('reports/validation')
        return <InlineHtmlReport fragmentHtml={STEP_FIXTURE} />
    }

    const App = ({ reportNumber }: { reportNumber: number | null }) => (
        <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <StateWriter />
            <ReportStepContext.Provider
                value={{ categoryId: 'reports/validation', reportNumber }}
            >
                <Routes>
                    <Route path="/reports/validation" element={<Page />} />
                    <Route path="/elsewhere" element={<p id="elsewhere-page">Elsewhere</p>} />
                </Routes>
            </ReportStepContext.Provider>
        </HashRouter>
    )

    beforeEach(() => {
        // The scroll pane `main`, with a `scrollTop` that holds a value
        // (jsdom's reads 0 always), and a `scrollIntoView` that moves the
        // pane to the target's own position, as a laid-out browser would.
        pane = document.createElement('main')
        let scroll = 0
        Object.defineProperty(pane, 'scrollTop', {
            configurable: true,
            get: () => scroll,
            set: (value: number) => {
                scroll = value
            },
        })
        document.body.appendChild(pane)
        Element.prototype.scrollIntoView = function (this: Element) {
            const pos = this.getAttribute('data-pos')
            pane.scrollTop = pos === null ? pane.scrollTop : Number(pos)
        }
        window.location.hash = '#/reports/validation'
        // Enter the report on a fresh history entry: the walk must not
        // start on an entry an earlier test's walk left under the reader.
        window.history.replaceState(null, '', window.location.href)
        forgetAll()
        // No form above the report: its top stands at the pane's own top,
        // so a place in the report and a pane number are the same there.
        // A test whose form has a height replaces this.
        installRects({ pane: 0, report: 0 })
        host = document.createElement('div')
        // The page renders inside the pane, as in the app's shell.
        pane.appendChild(host)
        root = createRoot(host)
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
        pane.remove()
        Element.prototype.scrollIntoView = originalScrollIntoView
        Element.prototype.getBoundingClientRect = originalRect
    })

    const element = (id: string): HTMLElement => {
        const found = Array.from(host.querySelectorAll<HTMLElement>('[id]')).find(
            (candidate) => candidate.id === id
        )
        if (!found) throw new Error(`no element #${id} on the page`)
        return found
    }

    const follow = (id: string): void => {
        act(() => {
            element(id).dispatchEvent(
                new MouseEvent('click', { bubbles: true, cancelable: true })
            )
        })
    }

    // A navigation settles on the task after the click, and the router's
    // startTransition can commit a task later still; a few rounds, so a
    // loaded worker is never read before the arrival committed.
    const step = (): Promise<void> =>
        act(async () => {
            for (let round = 0; round < 4; round++) {
                await new Promise((resolve) => setTimeout(resolve, 20))
            }
        })

    it('brings Back to the place the followed reference left from', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 500

        follow('l-a')
        await step()
        expect(pane.scrollTop).toBe(700)

        act(() => window.history.back())
        await step()

        expect(window.location.hash).toBe('#/reports/validation')
        expect(pane.scrollTop).toBe(500)
        expect(document.activeElement).toBe(element('l-a'))
    })

    it('brings Back to the reference that was followed, not its twin above', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 500

        follow('l-b')
        await step()

        act(() => window.history.back())
        await step()

        expect(document.activeElement).toBe(element('l-b'))
    })

    it('brings Forward to the place the reference leads to again', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 500

        follow('l-a')
        await step()
        act(() => window.history.back())
        await step()

        act(() => window.history.forward())
        await step()

        expect(window.location.hash).toBe('#/reports/validation')
        expect(pane.scrollTop).toBe(700)
        expect(document.activeElement).toBe(element('shared'))
    })

    // A place in the report is named by an id that could be a patient's; it
    // must never reach the address bar or the saved history. This holds for
    // the current in-place follow as well, and pins that adding a history
    // entry does not leak it.
    it('keeps what a reference points at out of the address and the history', async () => {
        act(() => root.render(<App reportNumber={1} />))

        follow('l-patient')
        await step()
        expect(window.location.hash).toBe('#/reports/validation')
        expect(JSON.stringify(window.history.state)).not.toMatch('patient-P-12345')
        // The arrival guards read the router's own state; this pins that an
        // entry the router pushed carries its `idx`.
        expect(window.history.state).toEqual(
            expect.objectContaining({ idx: expect.any(Number) })
        )

        act(() => window.history.back())
        await step()
        act(() => window.history.forward())
        await step()
        expect(window.location.hash).toBe('#/reports/validation')
        expect(JSON.stringify(window.history.state)).not.toMatch('patient-P-12345')
    })

    // The menu can carry the reader away and Back bring them to a step entry
    // of a report page that has remounted in between; what the step left
    // behind belongs to the report, not to the mount that pushed it.
    it('brings two Backs home after the reader left the page and returned', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 500

        follow('l-a')
        await step()
        expect(pane.scrollTop).toBe(700)

        // Away to another page and back, the way the menu navigates.
        act(() => {
            window.location.hash = '#/elsewhere'
        })
        await step()
        act(() => {
            window.location.hash = '#/reports/validation'
        })
        await step()

        // Back through the other page — the report remounts, the entries of
        // the step older than this mount are not with it.
        act(() => window.history.back())
        await step()
        expect(host.querySelector('#elsewhere-page')).not.toBeNull()

        // Back onto the step entry: the page remounted, so the place the
        // reader left at 700 stands — the entry's own target is not replayed
        // over a position the reader may have read past. The focus stays
        // where it is: nothing on a remount hands it to the reference.
        act(() => window.history.back())
        await step()
        expect(pane.scrollTop).toBe(700)
        expect(document.activeElement).not.toBe(element('shared'))

        // Back again onto its origin: where the reader followed from,
        // within the live mount, so the record of that departure decides.
        act(() => window.history.back())
        await step()
        expect(window.location.hash).toBe('#/reports/validation')
        expect(pane.scrollTop).toBe(500)
        expect(document.activeElement).toBe(element('l-a'))
    })

    // The reader followed a reference and read on; leaving through the menu
    // and returning by Back must find them at the place they read to, not at
    // the place the reference leads to. On a remount the followed reference
    // is not replayed: the entry's own `toScroll` stands in for the step, but
    // the reader was deeper than the step when they left.
    it('keeps the place the reader left when a return remounts the page', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 500

        follow('l-a')
        await step()
        expect(pane.scrollTop).toBe(700)

        // Reading deeper into the report.
        pane.scrollTop = 1200

        // Away to another page and back, the way the menu navigates.
        act(() => {
            window.location.hash = '#/elsewhere'
        })
        await step()
        act(() => {
            window.location.hash = '#/reports/validation'
        })
        await step()

        // Back through the other page, and Back again onto the step entry:
        // the page remounts, so the place left behind at 1200 stands.
        act(() => window.history.back())
        await step()
        expect(host.querySelector('#elsewhere-page')).not.toBeNull()
        act(() => window.history.back())
        await step()
        expect(pane.scrollTop).toBe(1200)
        expect(document.activeElement).not.toBe(element('shared'))
    })

    // A step is remembered as a place in the report, not as a pane number:
    // a form above the report that changes height between the follow and the
    // Back shifts the report, and the restored place has to shift with it.
    it('restores the place in the report, not the old pane number, when the form above changed height', async () => {
        installRects({ pane: 0, report: 200 })
        act(() => root.render(<App reportNumber={1} />))
        // The reader 300 px into the report.
        pane.scrollTop = 500

        follow('l-a')
        await step()
        // `scrollIntoView` names an absolute pane position, as in a laid-out
        // browser; the place is 500 px into the report.
        expect(pane.scrollTop).toBe(700)

        // The reader closes an open section above the report: its top moves
        // from 200 to 100 px down the pane.
        installRects({ pane: 0, report: 100 })
        act(() => window.history.back())
        await step()

        // The place left was 300 px into the report, now at pane position 400.
        expect(pane.scrollTop).toBe(400)
        expect(document.activeElement).toBe(element('l-a'))
    })

    // The step records belong to the entries, not to the numbers the router
    // gives them: a new push after Back reuses the discarded entry's index,
    // and must not meet the record of the entry that no longer exists.
    it('leaves the record of a step that a new push discarded inert', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 300

        follow('l-a')
        await step()
        expect(pane.scrollTop).toBe(700)

        act(() => window.history.back())
        await step()
        expect(pane.scrollTop).toBe(300)

        // The menu takes the same report again: a plain push over the
        // origin, whose entry now stands where the step's entry was. The
        // click on the menu that does so takes the focus away from the link
        // the Back above had brought there; the programmatic push does not,
        // so the focus is cleared here.
        act(() => {
            ;(document.activeElement as HTMLElement | null)?.blur()
            navigateTo({ pathname: '/reports/validation', search: '' })
        })
        await step()
        pane.scrollTop = 400

        act(() => window.history.back())
        await step()
        act(() => window.history.forward())
        await step()
        act(() => window.history.back())
        await step()

        // Back onto the plain entry: the discarded step's record must not
        // reach through the reused index.
        expect(pane.scrollTop).toBe(400)
        expect(document.activeElement).not.toBe(element('l-a'))
    })

    // A mount arrives with the place the store holds, whoever navigated it
    // into being; from then on the page is live, and a step entry replays
    // its own destination within it. This holds for a page the menu pushed
    // under the reader exactly as for one Back brought them to.
    it('replays the step entry a Back lands on in a page the menu mounted', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 300

        // The reader leaves through the menu and takes it up again: the
        // report page unmounts, and its second mount arrives on a push.
        act(() => navigateTo({ pathname: '/elsewhere', search: '' }))
        await step()
        expect(host.querySelector('#elsewhere-page')).not.toBeNull()
        act(() => navigateTo({ pathname: '/reports/validation', search: '' }))
        await step()

        // The push mount takes the place the store holds, as every mount.
        expect(pane.scrollTop).toBe(300)

        follow('l-a')
        await step()
        expect(pane.scrollTop).toBe(700)

        // The menu over the same report again, which keeps the page
        // mounted. A menu click would take the focus off the link; this
        // programmatic push does not, so the focus is cleared here.
        act(() => {
            ;(document.activeElement as HTMLElement | null)?.blur()
            navigateTo({ pathname: '/reports/validation', search: '' })
        })
        await step()
        // The reader moves up to the form.
        pane.scrollTop = 100

        act(() => window.history.back())
        await step()

        // Back onto the step entry of a page that is live, whoever pushed
        // it into being: the entry replays.
        expect(pane.scrollTop).toBe(700)
        expect(document.activeElement).toBe(element('shared'))
    })

    // A hand-written history entry: the shape of a step entry, naming the
    // report on screen, but a link the report does not show. It moves
    // nothing — an edited entry must not be able to place the pane wherever
    // it likes.
    it('moves nothing for an entry that names a link the report does not show', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 700

        act(() => {
            navigateTo(
                { pathname: '/reports/validation', search: '' },
                {
                    state: {
                        kind: 'neoipc-report-step',
                        linkIndex: 99,
                        fromScroll: 500,
                        toScroll: 1234,
                        reportNumber: 1,
                    },
                }
            )
        })
        await step()
        // A plain entry above it, so Back arrives at the hand-written one.
        act(() => {
            navigateTo({ pathname: '/reports/validation', search: '' })
        })
        await step()
        act(() => window.history.back())
        await step()

        expect(pane.scrollTop).toBe(700)
    })

    it('leaves the entry of a replaced report inert', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 500

        follow('l-a')
        await step()
        // The reader runs a new report on the same route; the entry was
        // written for the one before it.
        act(() => root.render(<App reportNumber={2} />))

        act(() => window.history.back())
        await step()

        expect(pane.scrollTop).not.toBe(500)
        expect(document.activeElement).not.toBe(element('l-a'))
    })

    // A browser can only hold a scroll position once there is content deep
    // enough to reach it: while the report does not stand in the pane, the
    // pane refuses a place beyond its content, as a scroll pane with nothing
    // to scroll clamps to its top. The remembered position must therefore
    // reach the pane only after the report is in it, so the page ends at the
    // place the reader left.
    it('hands the pane its reading position only after the report stands in it', () => {
        let held = 0
        Object.defineProperty(pane, 'scrollTop', {
            configurable: true,
            get: () => held,
            set: (value: number) => {
                const filled =
                    (host.querySelector(`#${REPORT_CONTAINER_ID}`)
                        ?.childElementCount ?? 0) > 0
                held = filled ? value : 0
            },
        })
        putScroll('reports/validation', 700)

        const Page = () => {
            useRememberedPane('reports/validation')
            return <InlineHtmlReport fragmentHtml={STEP_FIXTURE} />
        }
        act(() =>
            root.render(
                <HashRouter
                    future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
                >
                    <Page />
                </HashRouter>
            )
        )

        expect(pane.scrollTop).toBe(700)
    })

    // A chain of two followed references, the first and the second: Back
    // onto the entry between them shows the place the reader left at the
    // second, not the place that reference leads to; Back again shows the
    // place left before the first; Forward walks the arrivals, each entry
    // showing its own place.
    it('shows what each Back left behind, and Forward finds the places again', async () => {
        act(() => root.render(<App reportNumber={1} />))
        pane.scrollTop = 500

        follow('l-a')
        await step()
        expect(pane.scrollTop).toBe(700)

        pane.scrollTop = 900
        follow('l-patient')
        await step()
        expect(pane.scrollTop).toBe(1000)

        act(() => window.history.back())
        await step()
        expect(window.location.hash).toBe('#/reports/validation')
        expect(pane.scrollTop).toBe(900)
        expect(document.activeElement).toBe(element('l-patient'))

        act(() => window.history.back())
        await step()
        expect(pane.scrollTop).toBe(500)
        expect(document.activeElement).toBe(element('l-a'))

        act(() => window.history.forward())
        await step()
        expect(pane.scrollTop).toBe(700)
        expect(document.activeElement).toBe(element('shared'))

        act(() => window.history.forward())
        await step()
        expect(pane.scrollTop).toBe(1000)
        expect(document.activeElement).toBe(element('patient-P-12345'))
    })
})

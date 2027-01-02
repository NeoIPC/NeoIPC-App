import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import ReportResultPanel from './ReportResultPanel'

// Jest 27 ignores the `exports` map through which KaTeX publishes its
// auto-render entry point; typesetting the report's math is not what these
// tests are about. Same mock the InlineHtmlReport suite carries.
jest.mock('katex/contrib/auto-render', () => ({ __esModule: true, default: jest.fn() }), {
    virtual: true,
})

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

describe('ReportResultPanel', () => {
    let host: HTMLDivElement
    let root: Root

    const idle = {
        loading: false,
        elapsedSeconds: 0,
        fragmentHtml: null,
        error: null,
        downloaded: false,
    }

    const renderPanel = (props: Partial<typeof idle> = {}): void => {
        // The panel renders InlineHtmlReport, whose back and forward handling
        // reads the router; the app mounts the panel inside its HashRouter.
        act(() =>
            root.render(
                <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                    <ReportResultPanel {...idle} {...props} />
                </HashRouter>
            )
        )
    }

    const region = (role: 'status' | 'alert'): HTMLElement => {
        const found = host.querySelector<HTMLElement>(`[role="${role}"]`)
        if (!found) throw new Error(`no ${role} region on the page`)
        return found
    }

    beforeEach(() => {
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
    })

    it('mounts both live regions, empty, before any action', () => {
        renderPanel()
        expect(region('status').textContent).toBe('')
        expect(region('alert').textContent).toBe('')
    })

    it('keeps the same status region through loading and announces only the sentence', () => {
        renderPanel()
        const status = region('status')

        renderPanel({ loading: true, elapsedSeconds: 4 })

        expect(region('status')).toBe(status)
        expect(status.textContent).toContain('Rendering report')
        expect(status.textContent).not.toContain('elapsed')
        // The counter stays visible to sight, outside the announced text.
        expect(host.textContent).toContain('elapsed 4s')
    })

    it('keeps the same alert region when rendering fails', () => {
        renderPanel()
        const alert = region('alert')

        renderPanel({ error: new Error('service unavailable') })

        expect(region('alert')).toBe(alert)
        expect(alert.textContent).toContain('Report rendering failed')
        expect(alert.textContent).toContain('service unavailable')
    })

    it('announces a report shown in the page as ready', () => {
        renderPanel()
        const status = region('status')

        renderPanel({ fragmentHtml: '<h1>Report</h1>' })

        expect(region('status')).toBe(status)
        expect(status.textContent).toContain('The report is ready.')
    })

    it('announces a downloaded render as started, without the ready line', () => {
        renderPanel()

        renderPanel({ downloaded: true })

        expect(region('status').textContent).toContain(
            'The download has started.'
        )
        expect(region('status').textContent).not.toContain('The report is ready.')
    })
})

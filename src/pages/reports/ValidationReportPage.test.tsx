import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { HashRouter, Link, Route, Routes } from 'react-router-dom'
import { useAuthorities } from '../../authority/useAuthorities'
import { NeoipcReportingError } from '../../api/neoipcReporting'
import { renderValidationReport } from '../../api/reports'
import OrganisationUnitMultiSelect from '../../forms/fields/OrganisationUnitMultiSelect'
import { REPORT_CONTAINER_ID } from '../../render/InlineHtmlReport'
import { useDhis2PublicBaseUrl } from '../../forms/useDhis2PublicBaseUrl'
import { useReportConfig } from '../../forms/useReportConfig'
import { useValidationRules } from '../../forms/useValidationRules'
import { defaultValues } from '../../forms/ValidationReportForm'
import { forgetAll, recall } from '../../render/reportMemory'
import ValidationReportPage from './ValidationReportPage'

// The form's data comes through these hooks and the picker, the render goes
// to the reporting service; what is under test is what the page keeps of a
// report when the reader leaves and comes back.
jest.mock('../../forms/useReportConfig', () => ({ useReportConfig: jest.fn() }))
jest.mock('../../forms/useValidationRules', () => ({ useValidationRules: jest.fn() }))
jest.mock('../../forms/useDhis2PublicBaseUrl', () => ({
    useDhis2PublicBaseUrl: jest.fn(),
}))
jest.mock('../../authority/useAuthorities', () => ({ useAuthorities: jest.fn() }))
jest.mock('../../forms/fields/OrganisationUnitMultiSelect', () => ({
    __esModule: true,
    default: jest.fn(() => null),
}))
jest.mock('../../api/reports', () => ({
    renderValidationReport: jest.fn(),
    downloadBlob: jest.fn(),
}))
jest.mock('@dhis2/app-runtime', () => ({
    useConfig: () => ({ baseUrl: 'https://dhis.example' }),
}))
// The report's math is not what these tests are about; see the KaTeX note
// in InlineHtmlReport.test.tsx.
jest.mock('katex/contrib/auto-render', () => ({ __esModule: true, default: jest.fn() }), {
    virtual: true,
})

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const mockedRender = renderValidationReport as jest.MockedFunction<
    typeof renderValidationReport
>
const mockedUseReportConfig = useReportConfig as jest.MockedFunction<typeof useReportConfig>
const mockedUseValidationRules = useValidationRules as jest.MockedFunction<
    typeof useValidationRules
>
const mockedUseAuthorities = useAuthorities as jest.MockedFunction<typeof useAuthorities>
const mockedUseDhis2PublicBaseUrl = useDhis2PublicBaseUrl as jest.MockedFunction<
    typeof useDhis2PublicBaseUrl
>

const REPORT_HTML = '<h2 id="report-marker">The rendered report</h2>'

/**
 * The page beside one other and the menu that reaches both, so the reader
 * really leaves through a link and returns through Back or the menu.
 */
const App = () => (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <nav>
            <Link id="menu-partner" to="/reports/partner">
                Partner Report
            </Link>
            <Link id="menu-validation" to="/reports/validation">
                Validation Report
            </Link>
        </nav>
        <Routes>
            <Route path="/reports/validation" element={<ValidationReportPage />} />
            <Route path="/reports/partner" element={<p id="partner-page">Partner</p>} />
        </Routes>
    </HashRouter>
)

describe('ValidationReportPage across Back and the menu', () => {
    let host: HTMLDivElement
    let root: Root
    let pane: HTMLElement
    // jsdom lays nothing out and gives every rectangle as zero, which
    // collapses the distance `reportTop` measures; the stand-in stands the
    // report's top at the pane's own top and lets its rectangle travel with
    // the pane's scroll, as a laid-out browser's would. The place in the
    // report and the pane's own number are then the same, which is what the
    // positions below are named by.
    const originalRect = Element.prototype.getBoundingClientRect
    const installRects = (): void => {
        Element.prototype.getBoundingClientRect = function (
            this: Element
        ): DOMRect {
            const top =
                this.id === REPORT_CONTAINER_ID ? -pane.scrollTop : 0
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

    const settle = (): Promise<void> =>
        act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 20))
        })

    const element = (id: string): HTMLElement => {
        const found = host.querySelector<HTMLElement>(`#${id}`)
        if (!found) throw new Error(`nothing matches #${id} on the page`)
        return found
    }

    const click = (id: string): void => {
        act(() => element(id).click())
    }

    /** The form asks nothing of its defaults, so one press generates. */
    const generate = (): Promise<void> => {
        act(() => host.querySelector('form')?.requestSubmit())
        return settle()
    }

    /** The report the page shows, or nothing. */
    const marker = (): HTMLElement | null => host.querySelector('#report-marker')

    beforeEach(() => {
        forgetAll()
        jest.clearAllMocks()
        mockedUseAuthorities.mockReturnValue({ has: () => true, isAdmin: false })
        mockedUseDhis2PublicBaseUrl.mockReturnValue({ address: null, error: null })
        mockedUseReportConfig.mockReturnValue({
            presets: null,
            locales: ['en'],
            presetsError: null,
            localesError: null,
        })
        mockedUseValidationRules.mockReturnValue({
            rules: [{ id: 1, summary: 'Every infection has an infectious agent.' }],
            error: null,
        })
        mockedRender.mockResolvedValue({ format: 'html', fragmentHtml: REPORT_HTML })
        // The app's scroll pane, with a scrollTop that holds a value, as in
        // the component's step tests.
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
        installRects()
        window.location.hash = '#/reports/validation'
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
        act(() => root.render(<App />))
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
        pane.remove()
        Element.prototype.getBoundingClientRect = originalRect
    })

    it('hands the same report back after the menu and a Back', async () => {
        await generate()
        expect(marker()).not.toBeNull()

        click('menu-partner')
        await settle()
        expect(marker()).toBeNull()

        act(() => window.history.back())
        await settle()

        expect(marker()).not.toBeNull()
        expect(mockedRender).toHaveBeenCalledTimes(1)

        // Forward runs the arrival path the same way Back does; on the other
        // page it must stir nothing, and the next Back must hand back the
        // same report still.
        act(() => window.history.forward())
        await settle()
        expect(marker()).toBeNull()

        act(() => window.history.back())
        await settle()
        expect(marker()).not.toBeNull()
        expect(mockedRender).toHaveBeenCalledTimes(1)
    })

    it('hands the same report back on arrival from the menu, and the place in it', async () => {
        await generate()
        pane.scrollTop = 123

        click('menu-partner')
        await settle()
        // The pane is one element across the whole app, so the place to
        // restore only means something once the trip moved it.
        pane.scrollTop = 55
        click('menu-validation')
        await settle()

        expect(marker()).not.toBeNull()
        expect(pane.scrollTop).toBe(123)
        expect(mockedRender).toHaveBeenCalledTimes(1)
    })

    it('hands the form values back after a trip away and back', async () => {
        await generate()
        const pdf = host.querySelector<HTMLInputElement>('input[name="outputFormat"][value="pdf"]')
        if (!pdf) throw new Error('no Download as PDF radio on the page')
        act(() => pdf.click())
        await settle()

        click('menu-partner')
        await settle()
        act(() => window.history.back())
        await settle()

        // The trip remounted the page, so the assertion must reach the radio
        // the new mount drew, not the detached one it clicked.
        const returned = host.querySelector<HTMLInputElement>(
            'input[name="outputFormat"][value="pdf"]'
        )
        expect(returned).not.toBeNull()
        expect(returned).not.toBe(pdf)
        expect(returned!.checked).toBe(true)
    })

    it('leaves no report to bring back after a run that failed', async () => {
        await generate()
        expect(marker()).not.toBeNull()

        mockedRender.mockRejectedValueOnce(new Error('The service is down.'))
        await generate()
        expect(host.textContent).toContain('The service is down.')
        expect(marker()).toBeNull()

        click('menu-partner')
        await settle()
        act(() => window.history.back())
        await settle()

        expect(marker()).toBeNull()
    })

    // The loss of the session ends the values too: the form stands as on a
    // first visit again, and what the reader edits after it are the only
    // values the memory holds.
    it('empties the form when the session is lost, and a later edit writes only new values', async () => {
        const pdf = host.querySelector<HTMLInputElement>(
            'input[name="outputFormat"][value="pdf"]'
        )
        if (!pdf) throw new Error('no Download as PDF radio on the page')
        act(() => pdf.click())
        await settle()
        expect(recall('reports/validation')?.values).toMatchObject({
            outputFormat: 'pdf',
        })

        mockedRender.mockRejectedValueOnce(
            new NeoipcReportingError({
                status: 401,
                statusText: 'Unauthorized',
                headers: { get: () => null },
                json: async () => ({}),
            } as unknown as Response)
        )
        await generate()

        // The error the run takes from the lost session stays on the page.
        expect(host.textContent).toContain('Report rendering failed')
        // The form comes back as on a first visit: a new node was mounted
        // and the radio the reader clicked stands unchecked.
        const pdfAfter = host.querySelector<HTMLInputElement>(
            'input[name="outputFormat"][value="pdf"]'
        )
        if (!pdfAfter) throw new Error('no Download as PDF radio after the loss')
        expect(pdfAfter).not.toBe(pdf)
        expect(pdfAfter.checked).toBe(false)

        // An edit now writes only the new values: nothing of the lost
        // session stands in the memory behind them.
        act(() => pdfAfter.click())
        await settle()
        expect(recall('reports/validation')?.values).toEqual({
            ...defaultValues,
            outputFormat: 'pdf',
        })
    })
})

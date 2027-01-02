import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { useAppContext } from '../../AppContext'
import { NeoipcReportingError } from '../../api/neoipcReporting'
import { renderReferenceReport } from '../../api/reports'
import { useAuthorities } from '../../authority/useAuthorities'
import { defaultValues } from '../../forms/ReferenceReportForm'
import OrganisationUnitMultiSelect from '../../forms/fields/OrganisationUnitMultiSelect'
import { useOrgUnitNames } from '../../forms/fields/useOrgUnitNames'
import { useReportConfig } from '../../forms/useReportConfig'
import { forgetAll, recall } from '../../render/reportMemory'
import ReferenceReportPage from './ReferenceReportPage'

// The form's data comes through these hooks and the picker, the render goes
// to the reporting service; what is under test is what the page keeps when
// the session is lost.
jest.mock('../../AppContext', () => ({ useAppContext: jest.fn() }))
jest.mock('../../authority/useAuthorities', () => ({ useAuthorities: jest.fn() }))
jest.mock('../../forms/useReportConfig', () => ({ useReportConfig: jest.fn() }))
jest.mock('../../forms/fields/useOrgUnitNames', () => ({ useOrgUnitNames: () => ({}) }))
jest.mock('../../forms/fields/OrganisationUnitMultiSelect', () => ({
    __esModule: true,
    default: jest.fn(() => null),
}))
jest.mock('../../api/reports', () => ({
    renderReferenceReport: jest.fn(),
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

const mockedRender = renderReferenceReport as jest.MockedFunction<
    typeof renderReferenceReport
>
const mockedUseAppContext = useAppContext as jest.MockedFunction<typeof useAppContext>
const mockedUseAuthorities = useAuthorities as jest.MockedFunction<typeof useAuthorities>
const mockedUseReportConfig = useReportConfig as jest.MockedFunction<typeof useReportConfig>

const REPORT_HTML = '<h2 id="report-marker">The rendered report</h2>'

const App = () => (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
            <Route path="/reports/reference" element={<ReferenceReportPage />} />
        </Routes>
    </HashRouter>
)

describe('ReferenceReportPage when the session is lost', () => {
    let host: HTMLDivElement
    let root: Root
    let pane: HTMLElement

    const settle = (): Promise<void> =>
        act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 20))
        })

    /** The form asks nothing of its defaults, so one press generates. */
    const generate = (): Promise<void> => {
        act(() => host.querySelector('form')?.requestSubmit())
        return settle()
    }

    beforeEach(() => {
        forgetAll()
        jest.clearAllMocks()
        mockedUseAuthorities.mockReturnValue({ has: () => true, isAdmin: false })
        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['F_NEOIPC_REPORT'] },
            referenceDataSets: [],
            reloadReferenceDataSets: jest.fn().mockResolvedValue(undefined),
        })
        mockedUseReportConfig.mockReturnValue({
            presets: null,
            locales: ['en'],
            presetsError: null,
            localesError: null,
        })
        mockedRender.mockResolvedValue({ format: 'html', fragmentHtml: REPORT_HTML })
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
        window.location.hash = '#/reports/reference'
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
        act(() => root.render(<App />))
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
        pane.remove()
    })

    // The loss of the session ends the values too: the form stands as on a
    // first visit again, and what the reader edits after it are the only
    // values the memory holds.
    it('empties the form when the session is lost, and a later edit writes only new values', async () => {
        const pdf = host.querySelector<HTMLInputElement>('input[name="outputFormat"][value="pdf"]')
        if (!pdf) throw new Error('no Download as PDF radio on the page')
        act(() => pdf.click())
        await settle()
        expect(recall('reports/reference')?.values).toMatchObject({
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
        const pdfAfter = host.querySelector<HTMLInputElement>('input[name="outputFormat"][value="pdf"]')
        if (!pdfAfter) throw new Error('no Download as PDF radio after the loss')
        expect(pdfAfter).not.toBe(pdf)
        expect(pdfAfter.checked).toBe(false)

        // An edit now writes only the new values: nothing of the lost
        // session stands in the memory behind them.
        act(() => pdfAfter.click())
        await settle()
        expect(recall('reports/reference')?.values).toEqual({
            ...defaultValues,
            outputFormat: 'pdf',
        })
    })
})

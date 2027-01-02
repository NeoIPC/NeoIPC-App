import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { useAppContext } from '../../AppContext'
import { NeoipcReportingError } from '../../api/neoipcReporting'
import { renderPartnerReport } from '../../api/reports'
import { useAuthorities } from '../../authority/useAuthorities'
import OrganisationUnitMultiSelect from '../../forms/fields/OrganisationUnitMultiSelect'
import { useOrgUnitNames } from '../../forms/fields/useOrgUnitNames'
import { defaultValues } from '../../forms/PartnerReportForm'
import { useReportConfig } from '../../forms/useReportConfig'
import { forgetAll, recall } from '../../render/reportMemory'
import PartnerReportPage from './PartnerReportPage'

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
    renderPartnerReport: jest.fn(),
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

const mockedRender = renderPartnerReport as jest.MockedFunction<
    typeof renderPartnerReport
>
const mockedUseAppContext = useAppContext as jest.MockedFunction<typeof useAppContext>
const mockedUseAuthorities = useAuthorities as jest.MockedFunction<typeof useAuthorities>
const mockedUseReportConfig = useReportConfig as jest.MockedFunction<typeof useReportConfig>

const REPORT_HTML = '<h2 id="report-marker">The rendered report</h2>'

const App = () => (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
            <Route path="/reports/partner" element={<PartnerReportPage />} />
        </Routes>
    </HashRouter>
)

describe('PartnerReportPage when the session is lost', () => {
    let host: HTMLDivElement
    let root: Root
    let pane: HTMLElement

    const settle = (): Promise<void> =>
        act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 20))
        })

    const radio = (name: string, value: string): HTMLInputElement => {
        const found = host.querySelector<HTMLInputElement>(
            `input[name="${name}"][value="${value}"]`
        )
        if (!found) throw new Error(`no radio ${name}=${value} on the page`)
        return found
    }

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
        window.location.hash = '#/reports/partner'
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

    // The lost values included a chosen file, the one thing the form could
    // not re-derive on its own: after the loss the form stands as on a first
    // visit, without it, and a later edit carries only what the reader
    // chose again.
    it('empties the chosen file and every other value when the session is lost', async () => {
        act(() => radio('mode', 'dataFile').click())
        await settle()

        const fileInput = host.querySelector<HTMLInputElement>(
            'input[type="file"][name="dataFile"]'
        )
        if (!fileInput) throw new Error('no file input in the upload mode')
        const picked = new File(['{}'], 'partner.json', { type: 'application/json' })
        Object.defineProperty(fileInput, 'files', {
            configurable: true,
            get: () => [picked],
        })
        act(() => fileInput.dispatchEvent(new Event('change', { bubbles: true })))
        await settle()
        expect(recall('reports/partner')?.values).toMatchObject({
            mode: 'dataFile',
            dataFile: picked,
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

        // The error the run takes from the lost session stays on the page,
        // while the form comes back as on a first visit: upload mode off,
        // no file.
        expect(host.textContent).toContain('Report rendering failed')
        expect(
            host.querySelector('input[type="file"][name="dataFile"]')
        ).toBeNull()
        expect(radio('mode', 'online').checked).toBe(true)
        expect(recall('reports/partner')?.values).toEqual(defaultValues)

        // What the reader edits now are the only values the memory holds.
        act(() => radio('mode', 'dataFile').click())
        await settle()
        expect(recall('reports/partner')?.values).toEqual({
            ...defaultValues,
            mode: 'dataFile',
        })
    })
})

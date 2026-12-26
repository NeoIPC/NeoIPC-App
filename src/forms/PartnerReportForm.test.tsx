import i18n from '@dhis2/d2-i18n'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { useAppContext } from '../AppContext'
import { useAuthorities } from '../authority/useAuthorities'
import OrganisationUnitMultiSelect from './fields/OrganisationUnitMultiSelect'
import PartnerReportForm, { PartnerReportFormValues } from './PartnerReportForm'
import { useReportConfig } from './useReportConfig'

// The form's data comes through these hooks and the pickers; what is under
// test is what the form does with it.
jest.mock('../AppContext', () => ({ useAppContext: jest.fn() }))
jest.mock('../authority/useAuthorities', () => ({ useAuthorities: jest.fn() }))
jest.mock('./useReportConfig', () => ({ useReportConfig: jest.fn() }))
jest.mock('./fields/useOrgUnitNames', () => ({ useOrgUnitNames: () => ({}) }))
jest.mock('./fields/OrganisationUnitMultiSelect', () => ({
    __esModule: true,
    default: jest.fn(() => null),
}))

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const mockedUseAppContext = useAppContext as jest.MockedFunction<typeof useAppContext>
const mockedUseAuthorities = useAuthorities as jest.MockedFunction<typeof useAuthorities>
const mockedUseReportConfig = useReportConfig as jest.MockedFunction<typeof useReportConfig>
const mockedPicker = OrganisationUnitMultiSelect as unknown as jest.Mock

describe('PartnerReportForm', () => {
    const initialLanguage = i18n.language
    let host: HTMLDivElement
    let root: Root
    let onSubmit: jest.Mock<void, [PartnerReportFormValues]>

    beforeEach(() => {
        onSubmit = jest.fn()
        mockedUseAuthorities.mockReturnValue({ has: () => true, isAdmin: false })
        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['F_NEOIPC_REPORT'] },
            referenceDataSets: [],
            reloadReferenceDataSets: jest.fn().mockResolvedValue(undefined),
        })
        mockedUseReportConfig.mockReturnValue({
            presets: {},
            locales: ['de', 'en'],
            presetsError: null,
            localesError: null,
        })
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
        i18n.language = initialLanguage
        jest.clearAllMocks()
    })

    /** Render the form with a department picked, which a submission needs. */
    const renderWithDepartment = (): void => {
        act(() => root.render(<PartnerReportForm onSubmit={onSubmit} />))
        const picker = mockedPicker.mock.calls
            .map(([props]) => props)
            .find((props) => props.name === 'unitCodes')
        act(() => picker.onChange(['AT_TEST_TEST']))
    }

    const submit = (): void => {
        act(() => host.querySelector('form')?.requestSubmit())
    }

    const generateButton = (): HTMLButtonElement => {
        const button = host.querySelector<HTMLButtonElement>('button[type="submit"]')
        if (!button) throw new Error('no Generate button on the page')
        return button
    }

    const withLocales = (locales: string[] | null, localesError: Error | null = null): void => {
        mockedUseReportConfig.mockReturnValue({
            presets: {},
            locales,
            presetsError: null,
            localesError,
        })
    }

    const withPresets = (presetsError: Error | null): void => {
        mockedUseReportConfig.mockReturnValue({
            presets: null,
            locales: ['en'],
            presetsError,
            localesError: null,
        })
    }

    const openMoreOptions = (): void => {
        const toggle = Array.from(host.querySelectorAll('button')).find((button) =>
            button.textContent?.includes('More options')
        )
        if (!toggle) throw new Error('no More options section on the page')
        act(() => toggle.click())
    }

    /** A content option the presets govern. */
    const governedCheckbox = (): HTMLInputElement => {
        const box = host.querySelector<HTMLInputElement>('input[name="includeBirthWeightFigure"]')
        if (!box) throw new Error('no content checkbox on the page')
        return box
    }

    it.each([
        ['de-DE', 'de'],
        ['fr', 'en'],
    ])(
        'sends %p as %p for a blank report language',
        (interfaceLanguage, sent) => {
            i18n.language = interfaceLanguage
            renderWithDepartment()

            submit()

            expect(onSubmit).toHaveBeenCalledTimes(1)
            expect(onSubmit.mock.calls[0][0].locale).toBe(sent)
        }
    )

    it('sends no language with the JSON dataset download', () => {
        i18n.language = 'de-DE'
        renderWithDepartment()
        act(() => {
            host.querySelector<HTMLInputElement>('input[name="outputFormat"][value="json"]')?.click()
        })

        submit()

        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0]).toMatchObject({ outputFormat: 'json', locale: '' })
    })

    it('shows Generate as loading, and does not generate, until the report languages load', () => {
        i18n.language = 'de-DE'
        withLocales(null)
        renderWithDepartment()

        expect(generateButton().disabled).toBe(true)
        expect(generateButton().querySelector('[role="progressbar"]')).not.toBeNull()
        act(() => generateButton().click())
        expect(onSubmit).not.toHaveBeenCalled()

        withLocales(['de', 'en'])
        act(() => root.render(<PartnerReportForm onSubmit={onSubmit} />))

        expect(generateButton().disabled).toBe(false)
        act(() => generateButton().click())
        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].locale).toBe('de')
    })

    it('sends no language for a blank report language when the report languages failed to load', () => {
        i18n.language = 'de-DE'
        withLocales(null, new Error('502 Bad Gateway'))
        renderWithDepartment()

        expect(generateButton().disabled).toBe(false)
        act(() => generateButton().click())

        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].locale).toBe('')
    })

    it('falls back to Custom, with the content options unlocked, when the presets failed to load', () => {
        withPresets(new Error('502 Bad Gateway'))
        renderWithDepartment()
        openMoreOptions()

        expect(governedCheckbox().disabled).toBe(false)
        expect(host.textContent).toContain('The content presets could not be loaded')
    })

    it('keeps the content options locked while the presets are loading', () => {
        withPresets(null)
        renderWithDepartment()
        openMoreOptions()

        expect(governedCheckbox().disabled).toBe(true)
        expect(host.textContent).not.toContain('The content presets could not be loaded')
    })

    const statusRegionWith = (text: string): HTMLElement | undefined =>
        Array.from(host.querySelectorAll<HTMLElement>('[role="status"]')).find(
            (region) => region.textContent?.includes(text)
        )

    const alertRegion = (): HTMLElement => {
        const found = host.querySelector<HTMLElement>('[role="alert"]')
        if (!found) throw new Error('no alert region on the page')
        return found
    }

    it('keeps an alert region standing empty before a refused generate, and tells the list through it', () => {
        act(() => root.render(<PartnerReportForm onSubmit={onSubmit} />))

        const region = alertRegion()
        expect(region.textContent).toBe('')

        submit()

        expect(alertRegion()).toBe(region)
        expect(region.getAttribute('aria-atomic')).toBe('false')
        expect(region.textContent).toContain(
            'Please correct the highlighted fields'
        )
    })

    it('re-inserts the refused-generate notice so a second press is announced', () => {
        act(() => root.render(<PartnerReportForm onSubmit={onSubmit} />))
        submit()

        const firstNotice = alertRegion().firstElementChild
        expect(firstNotice).not.toBeNull()

        submit()

        expect(alertRegion().firstElementChild).not.toBe(firstNotice)
    })

    it('keeps one status region through the benchmark choices', () => {
        renderWithDepartment()
        openMoreOptions()

        // No reference datasets exist, so Auto-match has found none.
        const region = statusRegionWith('No benchmark selected')
        expect(region).toBeDefined()

        act(() =>
            host
                .querySelector<HTMLInputElement>(
                    'input[name="benchmarkMode"][value="none"]'
                )
                ?.click()
        )

        const after = statusRegionWith('No benchmark')
        expect(after).toBe(region)
    })

    it('announces an approximate Auto-match through the benchmark region', () => {
        // A dataset whose birth-weight bound differs from the form's open
        // cohort matches only approximately.
        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['F_NEOIPC_REPORT'] },
            referenceDataSets: [
                {
                    id: 'ds1',
                    displayName: 'Narrow cohort',
                    reportingPeriodFrom: '2025-01-01',
                    reportingPeriodTo: '2025-06-30',
                    birthWeightFrom: 800,
                    birthWeightTo: null,
                    gestationalAgeFrom: null,
                    gestationalAgeTo: null,
                    countries: [],
                    includeTestUnits: false,
                    includeNonCorePatients: false,
                    createdAt: '2025-07-01T00:00:00Z',
                },
            ],
            reloadReferenceDataSets: jest.fn().mockResolvedValue(undefined),
        })
        renderWithDepartment()
        openMoreOptions()

        expect(statusRegionWith('Approximate match')).toBeDefined()
    })

    it('says the preset failure under the field, not around the whole field', () => {
        withPresets(new Error('502 Bad Gateway'))
        renderWithDepartment()
        openMoreOptions()

        expect(
            statusRegionWith('The content presets could not be loaded')
        ).toBeDefined()
        // The field itself stands outside the region: a region around the
        // whole field would repeat the control with every notice change.
        const presetLabel = Array.from(host.querySelectorAll('label')).find(
            (label) => label.textContent?.includes('Content preset')
        )
        expect(presetLabel).toBeDefined()
        expect(presetLabel?.closest('[role="status"]')).toBeNull()
    })
})

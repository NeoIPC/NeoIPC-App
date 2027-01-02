import i18n from '@dhis2/d2-i18n'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { useAppContext } from '../AppContext'
import { useAuthorities } from '../authority/useAuthorities'
import OrganisationUnitMultiSelect from './fields/OrganisationUnitMultiSelect'
import PartnerReportForm, {
    defaultValues,
    PartnerReportFormValues,
} from './PartnerReportForm'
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
        (appLanguage, sent) => {
            i18n.language = appLanguage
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

    it('keeps the manual dataset picker off the page while the listing is empty', () => {
        renderWithDepartment()
        openMoreOptions()
        act(() =>
            host
                .querySelector<HTMLInputElement>(
                    'input[name="benchmarkMode"][value="manual"]'
                )
                ?.click()
        )

        expect(statusRegionWith('No reference datasets')).toBeDefined()
        expect(
            Array.from(host.querySelectorAll('label')).find((label) =>
                label.textContent?.includes('Benchmark dataset')
            )
        ).toBeUndefined()

        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['F_NEOIPC_REPORT'] },
            referenceDataSets: [
                {
                    id: 'ds1',
                    displayName: 'Stored set',
                    reportingPeriodFrom: '2025-01-01',
                    reportingPeriodTo: '2025-06-30',
                    birthWeightFrom: null,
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
        act(() => root.render(<PartnerReportForm onSubmit={onSubmit} />))

        expect(
            Array.from(host.querySelectorAll('label')).find((label) =>
                label.textContent?.includes('Benchmark dataset')
            )
        ).toBeDefined()
    })

    /** The saved dataset the listing tests hand to the form. */
    const oneDataSet = (): void => {
        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['F_NEOIPC_REPORT'] },
            referenceDataSets: [
                {
                    id: 'ds1',
                    displayName: 'Stored set',
                    reportingPeriodFrom: '2025-01-01',
                    reportingPeriodTo: '2025-06-30',
                    birthWeightFrom: null,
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
    }

    const benchmarkPickerLabel = (): HTMLLabelElement | undefined =>
        Array.from(host.querySelectorAll('label')).find((label) =>
            label.textContent?.includes('Benchmark dataset')
        )

    it('keeps the upload-mode dataset picker off the page while the listing is empty', () => {
        renderWithDepartment()
        act(() =>
            host
                .querySelector<HTMLInputElement>(
                    'input[name="mode"][value="dataFile"]'
                )
                ?.click()
        )

        expect(statusRegionWith('No reference datasets')).toBeDefined()
        expect(benchmarkPickerLabel()).toBeUndefined()

        oneDataSet()
        act(() => root.render(<PartnerReportForm onSubmit={onSubmit} />))

        expect(benchmarkPickerLabel()).toBeDefined()
        expect(statusRegionWith('No reference datasets')).toBeUndefined()
    })

    it('submits no picked dataset once the listing has come back empty', () => {
        oneDataSet()
        renderWithDepartment()
        openMoreOptions()
        act(() =>
            host
                .querySelector<HTMLInputElement>(
                    'input[name="benchmarkMode"][value="manual"]'
                )
                ?.click()
        )

        // The form must hold the dataset before the listing empties, or
        // the submission below proves nothing about the clear.
        expect(benchmarkPickerLabel()).toBeDefined()
        expect(host.textContent).toContain('Stored set')

        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['F_NEOIPC_REPORT'] },
            referenceDataSets: [],
            reloadReferenceDataSets: jest.fn().mockResolvedValue(undefined),
        })
        act(() => root.render(<PartnerReportForm onSubmit={onSubmit} />))

        submit()
        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].referenceDataFile).toBe('')
    })

    it('submits no upload-mode pick once the listing has come back empty', () => {
        oneDataSet()
        renderWithDepartment()
        openMoreOptions()
        // Start without a benchmark, so the held dataset can only come
        // from the upload-mode picker's own change, not from the
        // automatic match that ran while the form was online. The
        // lookups throw rather than no-op, or a gone radio would leave the
        // automatic match's pick in place while the test still passed.
        const noneRadio = host.querySelector<HTMLInputElement>(
            'input[name="benchmarkMode"][value="none"]'
        )
        if (!noneRadio) throw new Error('no None benchmark choice to start from')
        act(() => noneRadio.click())
        const uploadRadio = host.querySelector<HTMLInputElement>(
            'input[name="mode"][value="dataFile"]'
        )
        if (!uploadRadio) throw new Error('no upload-mode choice to switch to')
        act(() => uploadRadio.click())

        // The picker opens its list through a portal on document.body.
        const toggle = host.querySelector<HTMLElement>(
            '[data-test="dhis2-uicore-select-input"]'
        )
        if (!toggle) throw new Error('no benchmark picker in upload mode')
        act(() => toggle.click())
        const option = Array.from(
            document.body.querySelectorAll<HTMLElement>(
                '[data-test="dhis2-uicore-singleselectoption"]'
            )
        ).find((candidate) => candidate.textContent?.includes('Stored set'))
        if (!option) throw new Error('no stored dataset in the opened picker')
        act(() => option.click())
        expect(toggle.textContent).toContain('Stored set')

        // A data file to upload is what the upload mode submits with.
        const fileInput = host.querySelector<HTMLInputElement>(
            'input[type="file"]'
        )
        if (!fileInput) throw new Error('no data file input in upload mode')
        Object.defineProperty(fileInput, 'files', {
            value: [new File(['{}'], 'partner.json', { type: 'application/json' })],
        })
        act(() => {
            fileInput.dispatchEvent(new Event('change', { bubbles: true }))
        })

        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['F_NEOIPC_REPORT'] },
            referenceDataSets: [],
            reloadReferenceDataSets: jest.fn().mockResolvedValue(undefined),
        })
        act(() => root.render(<PartnerReportForm onSubmit={onSubmit} />))

        submit()
        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].referenceDataFile).toBe('')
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

    // The trip through the report store hands the form its values back;
    // the form must not treat them as freshly typed defaults. A manually
    // picked dataset stands untouched: only Auto mode derives the
    // benchmark, and deriving is what the reader asked for there.
    it('leaves the dataset of the returning reader as it was left', () => {
        oneDataSet()
        act(() =>
            root.render(
                <PartnerReportForm
                    onSubmit={onSubmit}
                    initialValues={{
                        ...defaultValues,
                        unitCodes: ['AT_TEST_TEST'],
                        referenceDataFile: 'ds-remembered',
                    }}
                    initialBenchmarkMode="manual"
                />
            )
        )

        submit()

        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].referenceDataFile).toBe(
            'ds-remembered'
        )
    })

    it('hands back the benchmark mode the returning reader had chosen', () => {
        oneDataSet()
        act(() =>
            root.render(
                <PartnerReportForm
                    onSubmit={onSubmit}
                    initialValues={{
                        ...defaultValues,
                        unitCodes: ['AT_TEST_TEST'],
                        referenceDataFile: 'ds1',
                    }}
                    initialBenchmarkMode="manual"
                />
            )
        )
        openMoreOptions()

        const manualRadio = host.querySelector<HTMLInputElement>(
            'input[name="benchmarkMode"][value="manual"]'
        )
        expect(manualRadio?.checked).toBe(true)
        expect(benchmarkPickerLabel()).toBeDefined()
    })

    it('hands a benchmark-mode change to the page that remembers it', () => {
        const onBenchmarkModeChange = jest.fn()
        act(() =>
            root.render(
                <PartnerReportForm
                    onSubmit={onSubmit}
                    onBenchmarkModeChange={onBenchmarkModeChange}
                />
            )
        )
        openMoreOptions()
        act(() =>
            host
                .querySelector<HTMLInputElement>(
                    'input[name="benchmarkMode"][value="manual"]'
                )
                ?.click()
        )

        expect(onBenchmarkModeChange).toHaveBeenCalledWith('manual')
    })

    /** The closed content-preset selector, by its field's own label. */
    const presetToggle = (): HTMLElement => {
        const label = Array.from(host.querySelectorAll('label')).find((one) =>
            one.textContent?.includes('Content preset')
        )
        if (!label) throw new Error('no Content preset field on the page')
        const toggle =
            label.parentElement?.querySelector<HTMLElement>(
                '[data-test="dhis2-uicore-select-input"]'
            ) ?? undefined
        if (!toggle) throw new Error('no content-preset selector')
        return toggle
    }

    // The preset the reader chose belongs to the remembered form as much
    // as the values do; a selector that says "Default" over the values of
    // another choice misleads whoever presses "Generate report" again. It
    // is handed back as a name: applying it would write its defaults over
    // what the reader left.
    it('hands back the preset the returning reader had chosen, with the values the reader left', () => {
        mockedUseReportConfig.mockReturnValue({
            presets: {
                default: {},
                minimal: { includeBirthWeightFigure: false },
            },
            locales: ['en'],
            presetsError: null,
            localesError: null,
        })
        act(() =>
            root.render(
                <PartnerReportForm
                    onSubmit={onSubmit}
                    initialValues={{
                        ...defaultValues,
                        includeBirthWeightFigure: true,
                    }}
                    initialPreset="minimal"
                />
            )
        )
        openMoreOptions()

        expect(presetToggle().textContent).toContain('Minimal')
        expect(governedCheckbox().checked).toBe(true)
        expect(governedCheckbox().disabled).toBe(true)
    })

    it('falls back to Custom for a remembered preset the service no longer offers', () => {
        mockedUseReportConfig.mockReturnValue({
            presets: { default: {} },
            locales: ['en'],
            presetsError: null,
            localesError: null,
        })
        act(() =>
            root.render(
                <PartnerReportForm
                    onSubmit={onSubmit}
                    initialValues={{
                        ...defaultValues,
                        includeBirthWeightFigure: true,
                    }}
                    initialPreset="full"
                />
            )
        )
        openMoreOptions()

        expect(presetToggle().textContent).toContain('Custom')
        expect(governedCheckbox().checked).toBe(true)
        expect(governedCheckbox().disabled).toBe(false)
    })

    it('hands a preset change to the page that remembers it', () => {
        const onPresetChange = jest.fn()
        mockedUseReportConfig.mockReturnValue({
            presets: { default: {}, minimal: {} },
            locales: ['en'],
            presetsError: null,
            localesError: null,
        })
        act(() =>
            root.render(
                <PartnerReportForm
                    onSubmit={onSubmit}
                    onPresetChange={onPresetChange}
                />
            )
        )
        openMoreOptions()

        act(() => presetToggle().click())
        const option = Array.from(
            document.body.querySelectorAll<HTMLElement>(
                '[data-test="dhis2-uicore-singleselectoption"]'
            )
        ).find((candidate) => candidate.textContent?.includes('Minimal'))
        if (!option) throw new Error('no Minimal preset in the opened selector')
        act(() => option.click())

        expect(onPresetChange).toHaveBeenCalledWith('minimal')
    })
})

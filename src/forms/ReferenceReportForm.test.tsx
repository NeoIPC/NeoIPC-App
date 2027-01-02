import i18n from '@dhis2/d2-i18n'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { useAppContext } from '../AppContext'
import { useAuthorities } from '../authority/useAuthorities'
import OrganisationUnitMultiSelect from './fields/OrganisationUnitMultiSelect'
import ReferenceReportForm, {
    defaultValues,
    ReferenceReportFormValues,
} from './ReferenceReportForm'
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

const mockedUseAppContext = useAppContext as jest.MockedFunction<
    typeof useAppContext
>
const mockedUseAuthorities = useAuthorities as jest.MockedFunction<
    typeof useAuthorities
>
const mockedUseReportConfig = useReportConfig as jest.MockedFunction<
    typeof useReportConfig
>
const mockedPicker = OrganisationUnitMultiSelect as unknown as jest.Mock

describe('ReferenceReportForm', () => {
    const initialLanguage = i18n.language
    let host: HTMLDivElement
    let root: Root
    let onSubmit: jest.Mock<void, [ReferenceReportFormValues]>

    beforeEach(() => {
        onSubmit = jest.fn()
        // An administrator may render from live filters, so the form can be
        // submitted without a stored dataset.
        mockedUseAuthorities.mockReturnValue({ has: () => true, isAdmin: true })
        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['ALL'] },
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

    const render = (): void => {
        act(() => root.render(<ReferenceReportForm onSubmit={onSubmit} />))
    }

    const submit = (): void => {
        act(() => host.querySelector('form')?.requestSubmit())
    }

    const generateButton = (): HTMLButtonElement => {
        const button = host.querySelector<HTMLButtonElement>(
            'button[type="submit"]'
        )
        if (!button) throw new Error('no Generate button on the page')
        return button
    }

    const withLocales = (
        locales: string[] | null,
        localesError: Error | null = null
    ): void => {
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

    const openSection = (title: string): void => {
        const toggle = Array.from(host.querySelectorAll('button')).find(
            (button) => button.textContent?.includes(title)
        )
        if (!toggle) throw new Error(`no ${title} section on the page`)
        act(() => toggle.click())
    }

    /** A content option the presets govern. */
    const governedCheckbox = (): HTMLInputElement => {
        const box = host.querySelector<HTMLInputElement>(
            'input[name="includeBirthWeightFigure"]'
        )
        if (!box) throw new Error('no content checkbox on the page')
        return box
    }

    const setDate = (name: string, value: string): void => {
        const input = host.querySelector<HTMLInputElement>(
            `input[name="${name}"]`
        )
        if (!input) throw new Error(`no date input ${name} on the page`)
        const setValue = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype,
            'value'
        )!.set!
        act(() => {
            setValue.call(input, value)
            input.dispatchEvent(new Event('input', { bubbles: true }))
            // CalendarInput commits a typed date only when the field loses
            // focus — a bubbling `focusout`, which is the native event React
            // delivers as `onBlur` (a plain `blur` event reaches nothing;
            // probed against the package).
            input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
        })
    }

    // The props of the picker last rendered for this field; the pickers
    // stand in for their real ones, and their `onChange` is what a user's
    // choice reaches the form through.
    const pickerProps = (
        name: string
    ): { emptyMeansAll?: boolean; onChange?: (codes: string[]) => void } => {
        const calls = mockedPicker.mock.calls
            .map(([props]) => props)
            .filter((props) => props?.name === name)
        if (calls.length === 0) throw new Error(`no ${name} picker rendered`)
        return calls[calls.length - 1]
    }

    const statusRegionWith = (text: string): HTMLElement | undefined =>
        Array.from(host.querySelectorAll<HTMLElement>('[role="status"]')).find(
            (region) => region.textContent?.includes(text)
        )

    const alertRegion = (): HTMLElement => {
        const found = host.querySelector<HTMLElement>('[role="alert"]')
        if (!found) throw new Error('no alert region on the page')
        return found
    }

    it('falls back to Custom, with the content options unlocked, when the presets failed to load', () => {
        withPresets(new Error('502 Bad Gateway'))
        render()
        openSection('More options')

        expect(governedCheckbox().disabled).toBe(false)
        expect(host.textContent).toContain(
            'The content presets could not be loaded'
        )
    })

    it('keeps the content options locked while the presets are loading', () => {
        withPresets(null)
        render()
        openSection('More options')

        expect(governedCheckbox().disabled).toBe(true)
        expect(host.textContent).not.toContain(
            'The content presets could not be loaded'
        )
    })

    it.each([
        ['de-DE', 'de'],
        ['fr', 'en'],
    ])(
        'sends %p as %p for a blank report language',
        (appLanguage, sent) => {
            i18n.language = appLanguage
            render()

            submit()

            expect(onSubmit).toHaveBeenCalledTimes(1)
            expect(onSubmit.mock.calls[0][0].locale).toBe(sent)
        }
    )

    it('shows Generate as loading, and does not generate, until the report languages load', () => {
        i18n.language = 'de-DE'
        withLocales(null)
        render()

        expect(generateButton().disabled).toBe(true)
        expect(
            generateButton().querySelector('[role="progressbar"]')
        ).not.toBeNull()
        act(() => generateButton().click())
        expect(onSubmit).not.toHaveBeenCalled()

        withLocales(['de', 'en'])
        render()

        expect(generateButton().disabled).toBe(false)
        act(() => generateButton().click())
        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].locale).toBe('de')
    })

    it('sends no language for a blank report language when the report languages failed to load', () => {
        i18n.language = 'de-DE'
        withLocales(null, new Error('502 Bad Gateway'))
        render()

        expect(generateButton().disabled).toBe(false)
        act(() => generateButton().click())

        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].locale).toBe('')
    })

    // Departments of the same name in two hospitals are told apart only by
    // the hospital the label names.
    it('names each department with its hospital in the department filter', () => {
        render()
        act(() => {
            host
                .querySelector<HTMLButtonElement>('button[aria-expanded]')
                ?.click()
        })

        const departmentFilter = mockedPicker.mock.calls
            .map(([props]) => props)
            .find((props) => props.name === 'departmentFilter')
        expect(departmentFilter).toMatchObject({ showParentInLabel: true })
    })

    // An empty department choice stands for every department only while
    // nothing else narrows the report; a saved dataset or a chosen country
    // does, and the picker must not promise all departments then.
    it('withholds the all-departments promise while a saved dataset is selected', () => {
        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['ALL'] },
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
        render()
        openSection('Live-fetch filters')

        expect(pickerProps('departmentFilter').emptyMeansAll).toBeFalsy()
    })

    it('withholds the all-departments promise once a country is selected', () => {
        render()
        openSection('Live-fetch filters')

        expect(pickerProps('departmentFilter').emptyMeansAll).toBeTruthy()

        act(() => pickerProps('countryFilter').onChange?.(['COUNTRY_X']))
        render()

        expect(pickerProps('departmentFilter').emptyMeansAll).toBeFalsy()
    })

    it('announces an empty reference-data listing politely', () => {
        render()

        expect(statusRegionWith('No reference datasets')).toBeDefined()
    })

    it('keeps the dataset picker off the page while the listing is empty', () => {
        render()

        expect(
            host.querySelector('[data-test="referenceDataId"]')
        ).toBeNull()

        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['ALL'] },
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
        render()

        expect(
            host.querySelector('[data-test="referenceDataId"]')
        ).not.toBeNull()
    })

    // The listing is refetched on entry, and that fetch can come back
    // empty after a dataset had been preselected from the one fetched
    // at start-up — the last dataset deleted between the two.
    it('drops the preselected dataset when the listing empties beneath it', () => {
        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['ALL'] },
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
        render()
        submit()

        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].referenceDataId).toBe('ds1')

        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['ALL'] },
            referenceDataSets: [],
            reloadReferenceDataSets: jest.fn().mockResolvedValue(undefined),
        })
        render()
        submit()

        expect(onSubmit).toHaveBeenCalledTimes(2)
        expect(onSubmit.mock.calls[1][0].referenceDataId).toBe('')
    })

    // The preselection is a default offered on the form's first opening.
    // A returning reader is handed their values — a cleared dataset among
    // them is a choice, and a fresh default must not step over it.
    it('keeps a dataset the returning reader cleared, cleared', () => {
        mockedUseAppContext.mockReturnValue({
            me: { id: 'u1', authorities: ['ALL'] },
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
        act(() =>
            root.render(
                <ReferenceReportForm
                    onSubmit={onSubmit}
                    initialValues={{ ...defaultValues }}
                />
            )
        )
        submit()

        expect(onSubmit).toHaveBeenCalledTimes(1)
        expect(onSubmit.mock.calls[0][0].referenceDataId).toBe('')
    })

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
                <ReferenceReportForm
                    onSubmit={onSubmit}
                    initialValues={{
                        ...defaultValues,
                        includeBirthWeightFigure: true,
                    }}
                    initialPreset="minimal"
                />
            )
        )
        openSection('More options')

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
                <ReferenceReportForm
                    onSubmit={onSubmit}
                    initialValues={{
                        ...defaultValues,
                        includeBirthWeightFigure: true,
                    }}
                    initialPreset="full"
                />
            )
        )
        openSection('More options')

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
                <ReferenceReportForm
                    onSubmit={onSubmit}
                    onPresetChange={onPresetChange}
                />
            )
        )
        openSection('More options')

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

    it('keeps an alert region standing empty before a refused generate', () => {
        render()
        openSection('Live-fetch filters')

        const region = alertRegion()
        expect(region.textContent).toBe('')

        setDate('reportingPeriodFrom', '2026-06-01')
        setDate('reportingPeriodTo', '2026-01-01')
        submit()

        expect(alertRegion()).toBe(region)
        expect(region.getAttribute('aria-atomic')).toBe('false')
        expect(region.textContent).toContain(
            'Please correct the highlighted fields'
        )
    })
})

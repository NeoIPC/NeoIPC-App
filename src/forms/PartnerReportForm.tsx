import i18n from '@dhis2/d2-i18n'
import {
    Button,
    Card,
    CheckboxField,
    Field,
    FileInput,
    NoticeBox,
    Radio,
    SingleSelectField,
    SingleSelectOption,
    Tooltip,
} from '@dhis2/ui'
import React, { FC, useEffect, useMemo, useRef, useState } from 'react'
import { useAppContext } from '../AppContext'
import { useAuthorities } from '../authority/useAuthorities'
import LiveRegion from '../components/LiveRegion'
import {
    COUNTRY_GROUP_CODE,
    DEPARTMENT_GROUP_CODE,
    ELIGIBLE_PATIENTS_GROUP_CODE,
    TEST_UNITS_GROUP_CODE,
} from '../config/dhis2Constants'
import CollapsibleSection from './CollapsibleSection'
import DateField from './fields/DateField'
import NumberRangeField from './fields/NumberRangeField'
import OrganisationUnitMultiSelect from './fields/OrganisationUnitMultiSelect'
import {
    OrgUnitRow,
    allCodedUnitsExcluded,
    ancestorCountryCodesForSelection,
    anySelectedInGroup,
} from './fields/orgUnits'
import { useOrgUnitNames } from './fields/useOrgUnitNames'
import PresetSelect, { CUSTOM_PRESET } from './PresetSelect'
import ReferenceDataCard from './ReferenceDataCard'
import ReferenceDataSelect from './ReferenceDataSelect'
import { matchReferenceData, BenchmarkMatch } from './referenceDataMatch'
import type { OutputFormat } from '../api/reports'
import { governedKeys, resolvePresetValues } from './applyPreset'
import { languageLabel } from './languageLabel'
import { withReportLocale } from './reportLocale'
import { hasErrors, validatePartnerReport } from './reportValidation'
import { useReportConfig } from './useReportConfig'
import {
    ConfidenceIntervalMode,
    ConfidenceIntervalModeValues,
    confidenceIntervalModeLabel,
    includeElementKeys,
    includeElementLabel,
} from './enums'
import styles from './formLayout.module.css'

type PartnerReportMode = 'online' | 'dataFile'

/**
 * Mirrors the on-the-wire shape the Partner-Report endpoints accept,
 * minus the file body (carried separately in `dataFile` mode) and the
 * locale override (lives in {@link PartnerReportFormValues.locale}).
 *
 * Drift-checked by `scripts/check-schema-drift.mjs` against the schema
 * snapshot the reporting service publishes for this report.
 */
export interface PartnerReportFormValues {
    mode: PartnerReportMode
    /** dataFile mode only: JSON file body. `null` until the user picks one. */
    dataFile: File | null
    referenceDataFile: string
    /** online mode only: department orgUnit codes to aggregate. */
    unitCodes: string[]
    reportingPeriodFrom: string
    reportingPeriodTo: string
    birthWeightFrom: number | null
    birthWeightTo: number | null
    gestationalAgeFrom: number | null
    gestationalAgeTo: number | null
    includeNonCorePatients: boolean
    includeTestData: boolean
    confidenceIntervals: ConfidenceIntervalMode | ''
    includeIntroductionTexts: boolean
    includeMethodsTexts: boolean
    includeOutlierInterpretation: boolean
    includeValidationSummaryTable: boolean
    includeBirthWeightFigure: boolean
    includeGestationalAgeFigure: boolean
    includeIncidenceDensityTable: boolean
    includeDeviceAssociatedIncidenceDensityTable: boolean
    includeAgentPerInfectionRateTable: boolean
    includeInfectiousAgentDetectionRateTable: boolean
    includeRiskDensityRateTable: boolean
    includeAntibioticUtilisationTable: boolean
    includeSurgicalProcedureRateTable: boolean
    includeResistantPathogenInfectionRateTable: boolean
    includeOrganismResistanceRateTable: boolean
    includeAntibioticResistanceTestRateTable: boolean
    includeSecondaryBsiRateTable: boolean
    locale: string
    outputFormat: OutputFormat
}

/**
 * The form's initial values; the `default` preset restores the
 * content-governing ones among them. A field the request always carries
 * must default to what the report schema declares, or an untouched form
 * would render something other than the report's own default;
 * `formDefaults.test.ts` checks every field with a schema default against
 * these values.
 */
export const defaultValues: PartnerReportFormValues = {
    mode: 'online',
    dataFile: null,
    referenceDataFile: '',
    unitCodes: [],
    reportingPeriodFrom: '',
    reportingPeriodTo: '',
    birthWeightFrom: null,
    birthWeightTo: null,
    gestationalAgeFrom: null,
    gestationalAgeTo: null,
    includeNonCorePatients: false,
    includeTestData: false,
    confidenceIntervals: '',
    includeIntroductionTexts: true,
    includeMethodsTexts: true,
    includeOutlierInterpretation: false,
    includeValidationSummaryTable: true,
    includeBirthWeightFigure: true,
    includeGestationalAgeFigure: true,
    includeIncidenceDensityTable: true,
    includeDeviceAssociatedIncidenceDensityTable: true,
    includeAgentPerInfectionRateTable: true,
    includeInfectiousAgentDetectionRateTable: true,
    includeRiskDensityRateTable: true,
    includeAntibioticUtilisationTable: false,
    includeSurgicalProcedureRateTable: true,
    includeResistantPathogenInfectionRateTable: false,
    includeOrganismResistanceRateTable: false,
    includeAntibioticResistanceTestRateTable: false,
    includeSecondaryBsiRateTable: false,
    locale: '',
    outputFormat: 'html',
}

interface PartnerReportFormProps {
    onSubmit?: (values: PartnerReportFormValues) => void
    /** Disable the submit button and show a loading spinner on it. */
    submitting?: boolean
    /** Values the returning reader left behind, in place of the defaults. */
    initialValues?: PartnerReportFormValues
    /** Called with the values whenever they change, to be remembered. */
    onValuesChange?: (values: PartnerReportFormValues) => void
    /** The content preset the returning reader had chosen, by name —
     * handed back unapplied, since applying it would write its defaults
     * over the values the reader left. */
    initialPreset?: string
    /** Called with the content preset whenever it changes, to be
     * remembered. */
    onPresetChange?: (preset: string) => void
    /** The benchmark mode the returning reader had chosen. */
    initialBenchmarkMode?: 'auto' | 'manual' | 'none'
    /** Called with the benchmark mode whenever it changes, to be
     * remembered. */
    onBenchmarkModeChange?: (mode: 'auto' | 'manual' | 'none') => void
}

const PartnerReportForm: FC<PartnerReportFormProps> = ({
    onSubmit,
    submitting = false,
    initialValues,
    onValuesChange,
    initialPreset,
    onPresetChange,
    initialBenchmarkMode,
    onBenchmarkModeChange,
}) => {
    const { presets, presetsError, locales, localesError } = useReportConfig('partner-report')
    const { referenceDataSets } = useAppContext()
    const { isAdmin } = useAuthorities()
    const countryNames = useOrgUnitNames(COUNTRY_GROUP_CODE)
    const [values, setValues] = useState<PartnerReportFormValues>(
        initialValues ?? defaultValues
    )
    useEffect(() => {
        onValuesChange?.(values)
    }, [values, onValuesChange])
    const [preset, setPreset] = useState<string>(initialPreset ?? 'default')
    useEffect(() => {
        onPresetChange?.(preset)
    }, [preset, onPresetChange])
    // A remembered preset the service no longer offers is no preset: the
    // reader's values stay as they are and the content controls unlock,
    // as they do under Custom. Only the remembered preset is checked; the
    // form's own default always stands, so a listing still loading or an
    // empty map never demotes it.
    const rememberedPreset = useRef<string | undefined>(initialPreset)
    useEffect(() => {
        const remembered = rememberedPreset.current
        if (remembered === undefined) return
        if (presets === null || presetsError !== null) return
        rememberedPreset.current = undefined
        if (remembered !== CUSTOM_PRESET && !(remembered in presets)) {
            setPreset(CUSTOM_PRESET)
        }
    }, [presets, presetsError])
    // Benchmark selection: 'auto' derives the dataset from the partner's
    // settings; 'manual' opens the faceted picker for override.
    const [benchmarkMode, setBenchmarkMode] = useState<
        'auto' | 'manual' | 'none'
    >(initialBenchmarkMode ?? 'auto')
    useEffect(() => {
        onBenchmarkModeChange?.(benchmarkMode)
    }, [benchmarkMode, onBenchmarkModeChange])
    // Enriched department rows from the picker — used to derive the
    // selection's ancestor countries (Auto-match) and eligibility-group
    // membership (the non-core-patients gate) without a second query.
    const [deptRows, setDeptRows] = useState<OrgUnitRow[]>([])
    const [autoMatch, setAutoMatch] = useState<BenchmarkMatch | null>(null)
    // Client-side preconditions are only surfaced after the first Generate
    // attempt, then re-evaluated live as the user fixes each field. The
    // count, not a flag, lets a repeated press re-insert the notice as new
    // content: an unchanged node inside the alert region announces nothing.
    const [submitAttempts, setSubmitAttempts] = useState(0)
    const submitAttempted = submitAttempts > 0
    const errors = useMemo(
        () => (submitAttempted ? validatePartnerReport(values) : {}),
        [submitAttempted, values]
    )

    // Without its presets the form offers only Custom, so the content
    // controls unlock at the values they hold.
    const effectivePreset = presetsError === null ? preset : CUSTOM_PRESET
    const presetLocked = effectivePreset !== CUSTOM_PRESET
    // Only offer a language picker when there is a genuine choice. The
    // backend advertises only render-ready languages (its allowlist), so
    // today this is English alone and the picker is hidden; it reappears
    // automatically once a second language becomes render-ready.
    const hasLanguageChoice = (locales?.length ?? 0) > 1
    // A blank report language is resolved against the locale list, so
    // Generate waits for the list; if the list fails to load, a blank
    // language is left out of the request.
    const localesPending = locales === null && localesError === null

    const deptCountryCodes = useMemo(
        () =>
            ancestorCountryCodesForSelection(
                deptRows,
                values.unitCodes,
                COUNTRY_GROUP_CODE
            ),
        [deptRows, values.unitCodes]
    )
    // Only departments in NEOIPC_ALL_PATIENTS_ELIGIBLE intentionally enrol
    // non-core patients, so the toggle is offered only then.
    const showNonCorePatients = useMemo(
        () =>
            anySelectedInGroup(
                deptRows,
                values.unitCodes,
                ELIGIBLE_PATIENTS_GROUP_CODE
            ),
        [deptRows, values.unitCodes]
    )
    // neoipcr drops test departments unless include_test_data is set — the
    // members of the `TEST_UNITS` group (e.g. AT_TEST_TEST2) and, alike to
    // membership, the departments flagged by the `IsTestunit` attribute on
    // their own — so the picker offers them only when "Include test data" is
    // checked; otherwise one picked alone fails the render and one picked
    // with others is left out of it. Switching the box off reconciles any
    // already-selected test department out of the picker.
    const departmentExcludeGroups = useMemo(
        () => (values.includeTestData ? [] : [TEST_UNITS_GROUP_CODE]),
        [values.includeTestData]
    )
    // When the user's whole department scope is test units (excluded above, and
    // only an admin can turn "Include test data" on) the picker would be
    // silently empty — surface why instead of leaving a blank control.
    const noSelectableDepartments = useMemo(
        () => allCodedUnitsExcluded(deptRows, departmentExcludeGroups),
        [deptRows, departmentExcludeGroups]
    )

    const setField = <K extends keyof PartnerReportFormValues>(key: K) =>
        (value: PartnerReportFormValues[K]) =>
            setValues((prev) => ({ ...prev, [key]: value }))

    // The governed-content defaults (QMD defaults) a non-Custom preset
    // resets to before applying its overrides.
    const governedDefaults = useMemo<Record<string, boolean | string>>(
        () => Object.fromEntries(governedKeys.map((k) => [k, defaultValues[k]])),
        []
    )

    const applyPreset = (name: string): void => {
        setPreset(name)
        if (name === CUSTOM_PRESET) return
        const resolved = resolvePresetValues(presets?.[name] ?? {}, governedDefaults)
        setValues((prev) => ({
            ...prev,
            ...(resolved as Partial<PartnerReportFormValues>),
        }))
    }

    // In Auto mode, keep the benchmark dataset synced to the partner's
    // cohort + countries. Manual mode leaves `referenceDataFile` to the
    // picker (and seeds it from the last Auto pick). dataFile mode has no
    // cohort filters or departments to match on, so Auto is skipped there
    // and the form offers manual selection only.
    useEffect(() => {
        if (benchmarkMode !== 'auto' || values.mode !== 'online') return
        const match = matchReferenceData(referenceDataSets, {
            birthWeightFrom: values.birthWeightFrom,
            birthWeightTo: values.birthWeightTo,
            gestationalAgeFrom: values.gestationalAgeFrom,
            gestationalAgeTo: values.gestationalAgeTo,
            includeNonCorePatients: values.includeNonCorePatients,
            countryCodes: deptCountryCodes,
        })
        setAutoMatch(match)
        setValues((prev) => ({
            ...prev,
            referenceDataFile: match?.dataset.id ?? '',
        }))
    }, [
        benchmarkMode,
        values.mode,
        referenceDataSets,
        values.birthWeightFrom,
        values.birthWeightTo,
        values.gestationalAgeFrom,
        values.gestationalAgeTo,
        values.includeNonCorePatients,
        deptCountryCodes,
    ])

    // The picker stands only while the listing has datasets, so a picked
    // dataset must not outlive the listing: it could then be neither seen
    // nor cleared, and the form would go on submitting a benchmark for a
    // dataset the listing no longer holds. The listing is refetched when
    // the page opens and can come back empty; an empty listing therefore
    // holds an empty selection, in the manual picker and in upload mode
    // alike.
    useEffect(() => {
        if (referenceDataSets.length > 0) return
        setValues((prev) =>
            prev.referenceDataFile === ''
                ? prev
                : { ...prev, referenceDataFile: '' }
        )
    }, [referenceDataSets])

    // Content blocks shared by both layouts: in online mode they sit inside
    // "More options" (secondary to the data-fetch fields), in dataFile mode
    // the data-fetch fields are gone so these are promoted to top-level
    // cards. The section heading is supplied by the caller (an <h3> inside
    // "More options" vs the card's <h2>).
    const patientPopulationFilters = (
        <>
            <h3>{i18n.t('Patient population filters')}</h3>
            <div className={styles.rowTwo}>
                <NumberRangeField
                    name="birthWeight"
                    label={i18n.t('Birth weight (g)')}
                    fromValue={values.birthWeightFrom}
                    toValue={values.birthWeightTo}
                    onFromChange={setField('birthWeightFrom')}
                    onToChange={setField('birthWeightTo')}
                    min={0}
                    max={65535}
                    error={Boolean(errors.birthWeight)}
                    validationText={errors.birthWeight}
                />
                <NumberRangeField
                    name="gestationalAge"
                    label={i18n.t('Gestational age (weeks)')}
                    fromValue={values.gestationalAgeFrom}
                    toValue={values.gestationalAgeTo}
                    onFromChange={setField('gestationalAgeFrom')}
                    onToChange={setField('gestationalAgeTo')}
                    min={0}
                    max={52}
                    error={Boolean(errors.gestationalAge)}
                    validationText={errors.gestationalAge}
                />
            </div>
            {showNonCorePatients && (
                <CheckboxField
                    name="includeNonCorePatients"
                    label={i18n.t('Include non-core patients')}
                    helpText={i18n.t(
                        'A selected department enrols all neonates, not ' +
                            'just the core cohort. Include those non-core ' +
                            'patients in the report.'
                    )}
                    checked={values.includeNonCorePatients}
                    onChange={({ checked }) =>
                        setField('includeNonCorePatients')(checked)
                    }
                />
            )}
        </>
    )

    // dataFile mode has no cohort filters or departments' countries to
    // drive Auto-match (the client never parses the uploaded file), so it
    // offers manual dataset selection only.
    const benchmarkFields = (manualOnly: boolean) =>
        manualOnly ? (
            <>
                {/* ReferenceDataSelect renders only the picker, so the
                    empty-listing notice is this branch's to carry, in a
                    region that stays while its text changes. */}
                <LiveRegion role="status">
                    {referenceDataSets.length === 0 && (
                        <NoticeBox
                            warning
                            title={i18n.t('No reference datasets')}
                        >
                            {i18n.t(
                                'No saved reference datasets are available yet.'
                            )}
                        </NoticeBox>
                    )}
                </LiveRegion>
                {/* An empty picker would add a dead control. */}
                {referenceDataSets.length > 0 && (
                    <ReferenceDataSelect
                        datasets={referenceDataSets}
                        value={values.referenceDataFile}
                        // Keep benchmarkMode in step with the picked dataset.
                        // The online view reads benchmarkMode to render its
                        // radios, so without this a dataset picked here
                        // (dataFile mode, where the radios are not shown)
                        // could return to online still showing "None" while
                        // referenceDataFile is set — submitting a benchmark
                        // the visible control says is off.
                        onChange={(id) => {
                            setField('referenceDataFile')(id)
                            setBenchmarkMode(id ? 'manual' : 'none')
                        }}
                        countryNames={countryNames}
                        label={i18n.t('Benchmark dataset')}
                        helpText={i18n.t(
                            'Optional. Pick a saved reference dataset to ' +
                                'compare the partner units against.'
                        )}
                    />
                )}
            </>
        ) : (
            <>
                <fieldset>
                    <legend>
                        {i18n.t('Reference dataset to compare against')}
                    </legend>
                    <Radio
                        name="benchmarkMode"
                        label={i18n.t(
                            'Automatic — best match for these settings'
                        )}
                        value="auto"
                        checked={benchmarkMode === 'auto'}
                        onChange={() => setBenchmarkMode('auto')}
                    />
                    <Radio
                        name="benchmarkMode"
                        label={i18n.t('Choose a dataset manually')}
                        value="manual"
                        checked={benchmarkMode === 'manual'}
                        onChange={() => setBenchmarkMode('manual')}
                    />
                    <Radio
                        name="benchmarkMode"
                        label={i18n.t('None — show only your data')}
                        value="none"
                        checked={benchmarkMode === 'none'}
                        onChange={() => {
                            setBenchmarkMode('none')
                            setField('referenceDataFile')('')
                        }}
                    />
                </fieldset>
                {/* One status region carries whichever benchmark notice
                    applies. A region per notice would trade nodes as the
                    choice changes, and a region arriving together with its
                    text announces unreliably — the change has to happen
                    inside a region that stays. */}
                <LiveRegion role="status">
                    {benchmarkMode === 'none' && (
                        <NoticeBox title={i18n.t('No benchmark')}>
                            {i18n.t(
                                'The report shows only your data, without a ' +
                                    'reference comparison.'
                            )}
                        </NoticeBox>
                    )}
                    {benchmarkMode === 'auto' && autoMatch === null && (
                        <NoticeBox title={i18n.t('No benchmark selected')}>
                            {i18n.t(
                                'No saved reference dataset is available to ' +
                                    'benchmark against. The report renders ' +
                                    'without a comparison.'
                            )}
                        </NoticeBox>
                    )}
                    {benchmarkMode === 'auto' &&
                        autoMatch !== null &&
                        !autoMatch.exact && (
                            <NoticeBox
                                warning
                                title={i18n.t('Approximate match')}
                            >
                                {i18n.t(
                                    'No dataset matched your cohort and country exactly; the closest available was chosen. Switch to manual selection to override.'
                                )}
                            </NoticeBox>
                        )}
                    {benchmarkMode === 'manual' &&
                        referenceDataSets.length === 0 && (
                            <NoticeBox
                                warning
                                title={i18n.t('No reference datasets')}
                            >
                                {i18n.t(
                                    'No saved reference datasets are available yet.'
                                )}
                            </NoticeBox>
                        )}
                </LiveRegion>
                {/* Manual mode shows the picker only while the listing has
                    datasets; when it is empty the notice above already says
                    so, and an empty picker would add a dead control. */}
                {benchmarkMode === 'none' ? null : benchmarkMode === 'auto' ? (
                    autoMatch && (
                        <ReferenceDataCard
                            dataset={autoMatch.dataset}
                            countryNames={countryNames}
                        />
                    )
                ) : referenceDataSets.length > 0 ? (
                    <ReferenceDataSelect
                        datasets={referenceDataSets}
                        value={values.referenceDataFile}
                        onChange={setField('referenceDataFile')}
                        countryNames={countryNames}
                        label={i18n.t('Benchmark dataset')}
                        helpText={i18n.t(
                            'Optional. Pick a saved reference dataset to ' +
                                'compare the partner units against.'
                        )}
                    />
                ) : null}
            </>
        )

    const contentFields = (
        <>
            <PresetSelect
                presets={presets}
                failed={presetsError !== null}
                value={effectivePreset}
                onChange={applyPreset}
            />
            <div className={styles.checkboxGrid}>
                {includeElementKeys.map((key) => (
                    <CheckboxField
                        key={key}
                        name={key}
                        label={includeElementLabel(key)}
                        checked={values[key]}
                        disabled={presetLocked}
                        onChange={({ checked }) => setField(key)(checked)}
                    />
                ))}
            </div>
            <SingleSelectField
                label={i18n.t('Confidence intervals')}
                helpText={i18n.t('Backend default if unset.')}
                selected={values.confidenceIntervals}
                disabled={presetLocked}
                onChange={({ selected }) =>
                    setField('confidenceIntervals')(
                        selected as ConfidenceIntervalMode | ''
                    )
                }
            >
                <SingleSelectOption
                    value=""
                    label={i18n.t('(backend default)')}
                />
                {ConfidenceIntervalModeValues.map((mode) => (
                    <SingleSelectOption
                        key={mode}
                        value={mode}
                        label={confidenceIntervalModeLabel(mode)}
                    />
                ))}
            </SingleSelectField>
            <CheckboxField
                name="includeIntroductionTexts"
                label={i18n.t('Include introduction texts')}
                checked={values.includeIntroductionTexts}
                disabled={presetLocked}
                onChange={({ checked }) =>
                    setField('includeIntroductionTexts')(checked)
                }
            />
            <CheckboxField
                name="includeMethodsTexts"
                label={i18n.t('Include methods texts')}
                checked={values.includeMethodsTexts}
                disabled={presetLocked}
                onChange={({ checked }) =>
                    setField('includeMethodsTexts')(checked)
                }
            />
        </>
    )

    const languageField = (
        <SingleSelectField
            label={i18n.t('Report language')}
            helpText={i18n.t(
                'Leave blank to use this app\'s language if the report is available in it, and English otherwise.'
            )}
            selected={
                values.locale === '' || (locales ?? []).includes(values.locale)
                    ? values.locale
                    : undefined
            }
            loading={locales === null}
            onChange={({ selected }) => setField('locale')(selected ?? '')}
        >
            <SingleSelectOption
                value=""
                label={i18n.t('(this app\'s language if available, otherwise English)')}
            />
            {(locales ?? []).map((loc) => (
                <SingleSelectOption
                    key={loc}
                    value={loc}
                    label={languageLabel(loc)}
                />
            ))}
        </SingleSelectField>
    )

    // Extracted because it renders both bare and wrapped in a Tooltip, and two
    // inline copies would drift.
    const uploadSourceRadio = (
        <Radio
            name="mode"
            label={i18n.t('Upload partner data file (JSON)')}
            value="dataFile"
            checked={values.mode === 'dataFile'}
            disabled={values.outputFormat === 'json'}
            onChange={() => setField('mode')('dataFile')}
        />
    )

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault()
                setSubmitAttempts((n) => n + 1)
                if (hasErrors(validatePartnerReport(values))) return
                onSubmit?.(withReportLocale(values, i18n.language, locales))
            }}
        >
            <Card>
                <fieldset>
                    <legend>{i18n.t('Output format')}</legend>
                    <Radio
                        name="outputFormat"
                        label={i18n.t('View as HTML')}
                        value="html"
                        checked={values.outputFormat === 'html'}
                        onChange={() => setField('outputFormat')('html')}
                    />
                    <Radio
                        name="outputFormat"
                        label={i18n.t('Download as PDF')}
                        value="pdf"
                        checked={values.outputFormat === 'pdf'}
                        onChange={() => setField('outputFormat')('pdf')}
                    />
                    {/* The same bytes the "Upload partner data file" source
                        below consumes, so a report can be produced now and
                        rendered later, or rendered somewhere without access
                        to this instance. */}
                    <Radio
                        name="outputFormat"
                        label={i18n.t('Download report data as JSON')}
                        value="json"
                        checked={values.outputFormat === 'json'}
                        onChange={() =>
                            setValues((prev) => ({
                                ...prev,
                                outputFormat: 'json',
                                // Only the online path produces this data, so
                                // the format decides the source rather than
                                // the other way round — the source control
                                // below disables its upload while this is set.
                                mode: 'online',
                            }))
                        }
                    />
                </fieldset>
                <fieldset>
                    <legend>{i18n.t('Data source')}</legend>
                    <Radio
                        name="mode"
                        label={i18n.t('Online — pull current DHIS2 data')}
                        value="online"
                        checked={values.mode === 'online'}
                        onChange={() => setField('mode')('online')}
                    />
                    {values.outputFormat === 'json' ? (
                        <Tooltip
                            content={i18n.t(
                                'An uploaded file already is this data.'
                            )}
                        >
                            {uploadSourceRadio}
                        </Tooltip>
                    ) : (
                        uploadSourceRadio
                    )}
                    {values.mode === 'dataFile' && (
                        <Field
                            name="dataFile"
                            error={Boolean(errors.dataFile)}
                            validationText={errors.dataFile}
                        >
                            <FileInput
                                name="dataFile"
                                buttonLabel={i18n.t('Choose file')}
                                accept="application/json"
                                onChange={({ files }) =>
                                    setField('dataFile')(files?.[0] ?? null)
                                }
                            />
                        </Field>
                    )}
                </fieldset>
            </Card>

            {values.mode === 'online' && (
                <Card>
                    <h2>{i18n.t('Departments')}</h2>
                    <LiveRegion role="status">
                        {noSelectableDepartments && (
                            <NoticeBox
                                warning
                                title={i18n.t('No selectable departments')}
                            >
                                {isAdmin
                                    ? i18n.t(
                                          'All departments in your scope are test units. Turn on "Include test data" under Advanced to select them.'
                                      )
                                    : i18n.t(
                                          'All departments in your scope are test units, which are excluded from reports. Ask an administrator to include test data.'
                                      )}
                            </NoticeBox>
                        )}
                    </LiveRegion>
                    <OrganisationUnitMultiSelect
                        name="unitCodes"
                        label={i18n.t('Departments')}
                        helpText={i18n.t(
                            'Pick one or more departments. The report ' +
                                'aggregates across the selected set.'
                        )}
                        // The departments ARE the report's subject, so one
                        // selectable department is an answer rather than a
                        // choice. On the Reference form's country/department
                        // filters the same collapse would be wrong: empty means
                        // "all" there, so auto-selecting would narrow silently.
                        collapseWhenSingle
                        singleLabel={i18n.t('Department')}
                        groupCode={DEPARTMENT_GROUP_CODE}
                        excludeGroupCodes={departmentExcludeGroups}
                        showParentInLabel
                        selectedCodes={values.unitCodes}
                        onChange={setField('unitCodes')}
                        onRowsLoaded={setDeptRows}
                        error={Boolean(errors.unitCodes)}
                        validationText={errors.unitCodes}
                    />
                </Card>
            )}

            {values.mode === 'online' && (
                <Card>
                    <h2>{i18n.t('Reporting period')}</h2>
                    <div className={styles.rowTwo}>
                        <DateField
                            name="reportingPeriodFrom"
                            label={i18n.t('From')}
                            value={values.reportingPeriodFrom}
                            onChange={setField('reportingPeriodFrom')}
                            error={Boolean(errors.reportingPeriod)}
                        />
                        <DateField
                            name="reportingPeriodTo"
                            label={i18n.t('To')}
                            value={values.reportingPeriodTo}
                            onChange={setField('reportingPeriodTo')}
                            error={Boolean(errors.reportingPeriod)}
                            validationText={errors.reportingPeriod}
                        />
                    </div>
                </Card>
            )}

            {values.mode === 'online' ? (
                <CollapsibleSection
                    title={i18n.t('More options')}
                    forceOpen={Boolean(
                        errors.birthWeight || errors.gestationalAge
                    )}
                >
                    {patientPopulationFilters}
                    <h3>{i18n.t('Benchmark')}</h3>
                    {benchmarkFields(false)}
                    <h3>{i18n.t('Content')}</h3>
                    {contentFields}
                    {hasLanguageChoice && (
                        <>
                            <h3>{i18n.t('Language')}</h3>
                            {languageField}
                        </>
                    )}
                </CollapsibleSection>
            ) : (
                <>
                    <Card>
                        <h2>{i18n.t('Benchmark')}</h2>
                        {benchmarkFields(true)}
                    </Card>
                    <Card>
                        <h2>{i18n.t('Content')}</h2>
                        {contentFields}
                    </Card>
                    {hasLanguageChoice && (
                        <Card>
                            <h2>{i18n.t('Language')}</h2>
                            {languageField}
                        </Card>
                    )}
                </>
            )}

            {isAdmin && (
                <CollapsibleSection title={i18n.t('Advanced (admins only)')}>
                    {values.mode === 'online' && (
                        <CheckboxField
                            name="includeTestData"
                            label={i18n.t('Include test data')}
                            checked={values.includeTestData}
                            onChange={({ checked }) =>
                                setField('includeTestData')(checked)
                            }
                        />
                    )}
                    <CheckboxField
                        name="includeOutlierInterpretation"
                        label={i18n.t('Include outlier interpretation')}
                        checked={values.includeOutlierInterpretation}
                        onChange={({ checked }) =>
                            setField('includeOutlierInterpretation')(checked)
                        }
                    />
                </CollapsibleSection>
            )}

            <LiveRegion role="alert" atomic={false}>
                {submitAttempted && hasErrors(errors) && (
                    <NoticeBox
                        key={submitAttempts}
                        error
                        title={i18n.t('Please correct the highlighted fields')}
                    >
                        <ul>
                            {Object.entries(errors).map(([field, message]) => (
                                <li key={field}>{message}</li>
                            ))}
                        </ul>
                    </NoticeBox>
                )}
            </LiveRegion>

            <Button
                primary
                type="submit"
                disabled={submitting || localesPending}
                loading={submitting || localesPending}
            >
                {i18n.t('Generate')}
            </Button>
        </form>
    )
}

export default PartnerReportForm

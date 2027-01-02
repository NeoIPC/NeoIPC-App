import i18n from '@dhis2/d2-i18n'
import {
    Button,
    Card,
    CheckboxField,
    NoticeBox,
    Radio,
    SingleSelectField,
    SingleSelectOption,
} from '@dhis2/ui'
import React, { FC, useEffect, useMemo, useRef, useState } from 'react'
import { useAppContext } from '../AppContext'
import { useAuthorities } from '../authority/useAuthorities'
import LiveRegion from '../components/LiveRegion'
import {
    COUNTRY_GROUP_CODE,
    DEPARTMENT_GROUP_CODE,
    TEST_UNITS_GROUP_CODE,
} from '../config/dhis2Constants'
import CollapsibleSection from './CollapsibleSection'
import DateField from './fields/DateField'
import NumberRangeField from './fields/NumberRangeField'
import OrganisationUnitMultiSelect from './fields/OrganisationUnitMultiSelect'
import { useOrgUnitNames } from './fields/useOrgUnitNames'
import ReferenceDataSelect from './ReferenceDataSelect'
import PresetSelect, { CUSTOM_PRESET } from './PresetSelect'
import { governedKeys, resolvePresetValues } from './applyPreset'
import { languageLabel } from './languageLabel'
import { withReportLocale } from './reportLocale'
import { hasErrors, validateReferenceReport } from './reportValidation'
import { useReportConfig } from './useReportConfig'
import {
    ConfidenceIntervalMode,
    ConfidenceIntervalModeValues,
    confidenceIntervalModeLabel,
    includeElementKeys,
    includeElementLabel,
} from './enums'
import styles from './formLayout.module.css'

/**
 * Mirrors the on-the-wire shape the Reference-Report endpoint accepts.
 * Drift-checked by `scripts/check-schema-drift.mjs` against the schema
 * snapshot the reporting service publishes for this report.
 */
export interface ReferenceReportFormValues {
    /** UID of a saved reference dataset (from {@link useAppContext}).
     *  When set, the live-fetch filters are disabled and the report
     *  consumes the pre-computed dataset. */
    referenceDataId: string
    reportingPeriodFrom: string
    reportingPeriodTo: string
    birthWeightFrom: number | null
    birthWeightTo: number | null
    gestationalAgeFrom: number | null
    gestationalAgeTo: number | null
    countryFilter: string[]
    departmentFilter: string[]
    /** `null` = backend default. */
    testUnitFilter: boolean | null
    /** `null` = backend default. */
    defaultPatientFilter: boolean | null
    confidenceIntervals: ConfidenceIntervalMode | ''
    includeIntroductionTexts: boolean
    includeMethodsTexts: boolean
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
    outputFormat: 'html' | 'pdf'
}

/**
 * The form's initial values; the `default` preset restores the
 * content-governing ones among them. A field the request always carries
 * must default to what the report schema declares, or an untouched form
 * would render something other than the report's own default;
 * `formDefaults.test.ts` checks every field with a schema default against
 * these values.
 */
export const defaultValues: ReferenceReportFormValues = {
    referenceDataId: '',
    reportingPeriodFrom: '',
    reportingPeriodTo: '',
    birthWeightFrom: null,
    birthWeightTo: null,
    gestationalAgeFrom: null,
    gestationalAgeTo: null,
    countryFilter: [],
    departmentFilter: [],
    testUnitFilter: null,
    defaultPatientFilter: null,
    confidenceIntervals: '',
    includeIntroductionTexts: true,
    includeMethodsTexts: true,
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

interface ReferenceReportFormProps {
    onSubmit?: (values: ReferenceReportFormValues) => void
    /** Disable the submit button and show a loading spinner on it. */
    submitting?: boolean
    /** Values the returning reader left behind, in place of the defaults. */
    initialValues?: ReferenceReportFormValues
    /** Called with the values whenever they change, to be remembered. */
    onValuesChange?: (values: ReferenceReportFormValues) => void
    /** The content preset the returning reader had chosen, by name —
     * handed back unapplied, since applying it would write its defaults
     * over the values the reader left. */
    initialPreset?: string
    /** Called with the content preset whenever it changes, to be
     * remembered. */
    onPresetChange?: (preset: string) => void
}

const ReferenceReportForm: FC<ReferenceReportFormProps> = ({
    onSubmit,
    submitting = false,
    initialValues,
    onValuesChange,
    initialPreset,
    onPresetChange,
}) => {
    const { referenceDataSets } = useAppContext()
    const { presets, presetsError, locales, localesError } = useReportConfig('reference-report')
    const { isAdmin } = useAuthorities()
    const countryNames = useOrgUnitNames(COUNTRY_GROUP_CODE)
    const [values, setValues] = useState<ReferenceReportFormValues>(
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
    // Client-side preconditions are only surfaced after the first Generate
    // attempt, then re-evaluated live as the user fixes each field. The
    // count, not a flag, lets a repeated press re-insert the notice as new
    // content: an unchanged node inside the alert region announces nothing.
    const [submitAttempts, setSubmitAttempts] = useState(0)
    const submitAttempted = submitAttempts > 0
    const errors = useMemo(
        () => (submitAttempted ? validateReferenceReport(values) : {}),
        [submitAttempted, values]
    )

    // A report cannot render against "(none)", so preselect the first available
    // saved dataset once the listing has loaded — leaving the user free to change
    // it, or (as an admin) clear it for live-fetch. Guarded so it runs once and
    // never overrides a later choice. The preselect is the default offered on
    // the form's first opening: remembered values are the store's record that
    // a form stood here before, and among them a cleared dataset is a choice
    // the default must not step over.
    const [datasetPreselected, setDatasetPreselected] = useState(
        initialValues !== undefined
    )
    useEffect(() => {
        if (datasetPreselected || referenceDataSets.length === 0) return
        setDatasetPreselected(true)
        setValues((prev) =>
            prev.referenceDataId === ''
                ? { ...prev, referenceDataId: referenceDataSets[0].id }
                : prev
        )
    }, [datasetPreselected, referenceDataSets])

    // The picker stands only while the listing has datasets, so a
    // selection must not outlive the listing: it could then be neither
    // seen nor cleared, and the form would go on suppressing its
    // live-fetch path for a dataset the listing no longer holds. The
    // listing is refetched when the page opens and can come back
    // empty; an empty listing therefore holds an empty selection.
    useEffect(() => {
        if (referenceDataSets.length > 0) return
        setValues((prev) =>
            prev.referenceDataId === '' ? prev : { ...prev, referenceDataId: '' }
        )
    }, [referenceDataSets])

    // Without its presets the form offers only Custom, so the content
    // controls unlock at the values they hold.
    const effectivePreset = presetsError === null ? preset : CUSTOM_PRESET
    const presetLocked = effectivePreset !== CUSTOM_PRESET
    // Only offer a language picker when the backend advertises more than one
    // render-ready language; today English is the only one, so it stays hidden
    // (mirrors the Partner Report form).
    const hasLanguageChoice = (locales?.length ?? 0) > 1
    // A blank report language is resolved against the locale list, so
    // Generate waits for the list; if the list fails to load, a blank
    // language is left out of the request.
    const localesPending = locales === null && localesError === null

    const setField = <K extends keyof ReferenceReportFormValues>(key: K) =>
        (value: ReferenceReportFormValues[K]) =>
            setValues((prev) => ({ ...prev, [key]: value }))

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
            ...(resolved as Partial<ReferenceReportFormValues>),
        }))
    }

    const usingSavedDataset = values.referenceDataId !== ''
    // `TEST_UNITS` holds departments — and so do the departments the
    // `IsTestunit` attribute flags on their own, which the exclusion covers
    // together with the group — so this is the one picker the setting can act
    // on: a test department picked while the data layer drops it would fail
    // the render when picked alone and be left out of it when picked with
    // others. Countries are never test units, which is why that picker takes
    // no exclusion.
    const departmentExcludeGroups = useMemo(
        () => (values.testUnitFilter === false ? [] : [TEST_UNITS_GROUP_CODE]),
        [values.testUnitFilter]
    )

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault()
                setSubmitAttempts((n) => n + 1)
                if (hasErrors(validateReferenceReport(values))) return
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
                </fieldset>
            </Card>

            <Card>
                <h2>{i18n.t('Reference dataset')}</h2>
                <LiveRegion role="status">
                    {referenceDataSets.length === 0 && (
                        <NoticeBox
                            warning
                            title={i18n.t('No reference datasets')}
                        >
                            {i18n.t('No saved reference datasets are available yet.')}
                        </NoticeBox>
                    )}
                </LiveRegion>
                {/* The notice above covers an empty listing; a picker with
                    nothing to choose would only add a dead control, and a
                    page carrying both makes the end-to-end suite's
                    dataset-or-notice locator match two elements. */}
                {referenceDataSets.length > 0 && (
                    <ReferenceDataSelect
                        datasets={referenceDataSets}
                        value={values.referenceDataId}
                        onChange={setField('referenceDataId')}
                        dataTest="referenceDataId"
                        allowNone={isAdmin}
                        countryNames={countryNames}
                        helpText={
                            isAdmin
                                ? i18n.t(
                                      'Pick a pre-computed dataset, or leave empty ' +
                                          'to compute reference data live from the ' +
                                          'admin filters below.'
                                  )
                                : i18n.t(
                                      'Pick a pre-computed reference dataset to render.'
                                  )
                        }
                    />
                )}
            </Card>

            {isAdmin && (
                <CollapsibleSection
                    title={i18n.t('Live-fetch filters (admins only)')}
                    forceOpen={Boolean(
                        errors.reportingPeriod ||
                            errors.birthWeight ||
                            errors.gestationalAge
                    )}
                >
                    <p>
                        {usingSavedDataset
                            ? i18n.t(
                                  'Disabled — a saved dataset is selected above.'
                              )
                            : i18n.t(
                                  'Used when no saved reference dataset is selected.'
                              )}
                    </p>
                    {/* `testUnitFilter` is an apply-the-filter flag, so true —
                        its backend default — is what *excludes* test units.
                        The checkbox states the outcome the user gets, which
                        makes the mapping inverted; unchecking omits the
                        parameter rather than sending true, leaving the
                        exclusion to the same default a preset-free request
                        already gets. */}
                    <CheckboxField
                        name="testUnitFilter"
                        label={i18n.t('Include test data')}
                        checked={values.testUnitFilter === false}
                        onChange={({ checked }) =>
                            setField('testUnitFilter')(checked ? false : null)
                        }
                        disabled={usingSavedDataset}
                    />
                    <OrganisationUnitMultiSelect
                        name="countryFilter"
                        label={i18n.t('Countries')}
                        groupCode={COUNTRY_GROUP_CODE}
                        selectedCodes={values.countryFilter}
                        onChange={setField('countryFilter')}
                        disabled={usingSavedDataset}
                    />
                    <OrganisationUnitMultiSelect
                        name="departmentFilter"
                        label={i18n.t('Departments')}
                        groupCode={DEPARTMENT_GROUP_CODE}
                        excludeGroupCodes={departmentExcludeGroups}
                        showParentInLabel
                        selectedCodes={values.departmentFilter}
                        onChange={setField('departmentFilter')}
                        emptyMeansAll={
                            !usingSavedDataset &&
                            values.countryFilter.length === 0
                        }
                        disabled={usingSavedDataset}
                    />
                    <SingleSelectField
                        label={i18n.t('Default patient filter')}
                        selected={
                            values.defaultPatientFilter === null
                                ? ''
                                : values.defaultPatientFilter
                                  ? 'true'
                                  : 'false'
                        }
                        onChange={({ selected }) =>
                            setField('defaultPatientFilter')(
                                selected === '' ? null : selected === 'true'
                            )
                        }
                        disabled={usingSavedDataset}
                    >
                        <SingleSelectOption value="" label={i18n.t('(backend default)')} />
                        <SingleSelectOption value="true" label={i18n.t('Apply')} />
                        <SingleSelectOption value="false" label={i18n.t('Skip')} />
                    </SingleSelectField>
                    <h3>{i18n.t('Reporting period')}</h3>
                    <div className={styles.rowTwo}>
                        <DateField
                            name="reportingPeriodFrom"
                            label={i18n.t('From')}
                            value={values.reportingPeriodFrom}
                            onChange={setField('reportingPeriodFrom')}
                            disabled={usingSavedDataset}
                            error={Boolean(errors.reportingPeriod)}
                        />
                        <DateField
                            name="reportingPeriodTo"
                            label={i18n.t('To')}
                            value={values.reportingPeriodTo}
                            onChange={setField('reportingPeriodTo')}
                            disabled={usingSavedDataset}
                            error={Boolean(errors.reportingPeriod)}
                            validationText={errors.reportingPeriod}
                        />
                    </div>
                    <h3>{i18n.t('Patient population filters')}</h3>
                    <NumberRangeField
                        name="birthWeight"
                        label={i18n.t('Birth weight (g)')}
                        fromValue={values.birthWeightFrom}
                        toValue={values.birthWeightTo}
                        onFromChange={setField('birthWeightFrom')}
                        onToChange={setField('birthWeightTo')}
                        min={0}
                        max={65535}
                        disabled={usingSavedDataset}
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
                        disabled={usingSavedDataset}
                        error={Boolean(errors.gestationalAge)}
                        validationText={errors.gestationalAge}
                    />
                </CollapsibleSection>
            )}

            <CollapsibleSection title={i18n.t('More options')}>
                <h3>{i18n.t('Content')}</h3>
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

                {hasLanguageChoice && (
                    <>
                        <h3>{i18n.t('Language')}</h3>
                        <SingleSelectField
                            label={i18n.t('Report language')}
                            helpText={i18n.t(
                                'Leave blank to use this app\'s language if the report is available in it, and English otherwise.'
                            )}
                            selected={
                                values.locale === '' ||
                                (locales ?? []).includes(values.locale)
                                    ? values.locale
                                    : undefined
                            }
                            loading={locales === null}
                            onChange={({ selected }) =>
                                setField('locale')(selected ?? '')
                            }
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
                    </>
                )}
            </CollapsibleSection>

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
                disabled={
                    submitting ||
                    localesPending ||
                    (!isAdmin && values.referenceDataId === '')
                }
                loading={submitting || localesPending}
            >
                {i18n.t('Generate')}
            </Button>
        </form>
    )
}

export default ReferenceReportForm

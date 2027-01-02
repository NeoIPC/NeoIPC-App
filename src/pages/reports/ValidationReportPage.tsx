import i18n from '@dhis2/d2-i18n'
import React, { FC, useMemo } from 'react'
import { renderValidationReport } from '../../api/reports'
import ValidationReportForm, {
    ValidationReportFormValues,
} from '../../forms/ValidationReportForm'
import {
    putValues,
    recall,
    ReportStepContext,
    useRememberedPane,
    useSessionLossCount,
} from '../../render/reportMemory'
import ReportResultPanel from '../../render/ReportResultPanel'
import { useReportRender } from '../../render/useReportRender'

const CATEGORY = 'reports/validation'

const ValidationReportPage: FC = () => {
    const render = useReportRender<ValidationReportFormValues>(
        renderValidationReport,
        CATEGORY
    )
    useRememberedPane(CATEGORY)
    // The loss of a session empties the store, but a mounted form keeps its
    // values and the page's `onValuesChange` would write them back. The count
    // as the form's `key` mounts a fresh form over the emptied store, so the
    // reader stands before the form as on a first visit.
    const sessionLosses = useSessionLossCount()
    const stepContext = useMemo(
        () => ({
            categoryId: CATEGORY,
            reportNumber: render.reportNumber,
        }),
        [render.reportNumber]
    )
    return (
        <ReportStepContext.Provider value={stepContext}>
            <h1>{i18n.t('Validation Report')}</h1>
            <ValidationReportForm
                key={sessionLosses}
                onSubmit={render.submit}
                submitting={render.loading}
                initialValues={
                    recall(CATEGORY)?.values as
                        | ValidationReportFormValues
                        | undefined
                }
                onValuesChange={(values) => putValues(CATEGORY, values)}
            />
            <ReportResultPanel
                loading={render.loading}
                elapsedSeconds={render.elapsedSeconds}
                fragmentHtml={render.result?.fragmentHtml ?? null}
                error={render.error}
                downloaded={render.downloaded}
            />
        </ReportStepContext.Provider>
    )
}

export default ValidationReportPage

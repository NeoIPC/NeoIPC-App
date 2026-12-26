import i18n from '@dhis2/d2-i18n'
import { Center, CircularLoader, NoticeBox } from '@dhis2/ui'
import React, { FC } from 'react'
import LiveRegion from '../components/LiveRegion'
import InlineHtmlReport from './InlineHtmlReport'

interface ReportResultPanelProps {
    loading: boolean
    elapsedSeconds: number
    fragmentHtml: string | null
    error: Error | null
    /** Whether the last render left as a browser download. */
    downloaded: boolean
}

/**
 * The result region under a report form. While a request is in flight it
 * shows a centred {@link CircularLoader} plus an elapsed counter (a large
 * dataset can take a little while, so a static spinner would read as
 * "frozen" without the counter); the announced part ("Rendering report…")
 * sits in the status region and the ticking counter stands beside it,
 * visible but outside the region, because text inside a live region is
 * re-announced every time it changes and a once-a-second counter would
 * talk over the page.
 *
 * Both live regions mount with the panel and start empty: a region
 * arriving together with its message announces unreliably. The alert
 * region carries a rendering failure; the status region carries the
 * progress, the "report is ready" line above an in-page report, and the
 * "download has started" line for a format the browser downloaded
 * ({@link useReportRender} keeps the marker for that).
 */
const ReportResultPanel: FC<ReportResultPanelProps> = ({
    loading,
    elapsedSeconds,
    fragmentHtml,
    error,
    downloaded,
}) => (
    <>
        <LiveRegion role="status">
            {loading && <p>{i18n.t('Rendering report…')}</p>}
            {!loading && fragmentHtml !== null && (
                <p>{i18n.t('The report is ready.')}</p>
            )}
            {!loading && downloaded && (
                <p>{i18n.t('The download has started.')}</p>
            )}
        </LiveRegion>
        <LiveRegion role="alert">
            {error !== null && (
                <NoticeBox error title={i18n.t('Report rendering failed')}>
                    {error.message}
                </NoticeBox>
            )}
        </LiveRegion>
        {loading && (
            <Center>
                <div>
                    <CircularLoader />
                    <p>
                        {i18n.t('elapsed {{seconds}}s', {
                            seconds: elapsedSeconds,
                        })}
                    </p>
                </div>
            </Center>
        )}
        {!loading && fragmentHtml !== null && (
            <InlineHtmlReport fragmentHtml={fragmentHtml} />
        )}
    </>
)

export default ReportResultPanel

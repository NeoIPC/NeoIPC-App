import { useConfig } from '@dhis2/app-runtime'
import { useCallback, useEffect, useRef, useState } from 'react'
import { NeoipcReportingError } from '../api/neoipcReporting'
import { enrichError } from '../api/problemDetails'
import { downloadBlob, RenderResult } from '../api/reports'
import {
    forgetAll,
    onSessionLoss,
    putResult,
    recall,
} from './reportMemory'

interface UseReportRenderState {
    loading: boolean
    elapsedSeconds: number
    result: Extract<RenderResult, { format: 'html' }> | null
    error: Error | null
    /**
     * Whether the last completed render left as a browser download, so the
     * page can say the download started: a download leaves no visible
     * result, and without this the page would look as it did before the
     * request. Cleared when the next render starts or the result resets.
     */
    downloaded: boolean
}

interface UseReportRender<TValues> extends UseReportRenderState {
    /**
     * The number the report store holds for the report this page shows, or
     * null where it shows none. The page hands it to `ReportStepContext`, so
     * a history entry written for another report can stand inert.
     */
    reportNumber: number | null
    submit: (values: TValues) => Promise<void>
    reset: () => void
}

/**
 * Shared submit / loading / result / error orchestration for the
 * report pages. Wraps the per-report `render*Report` from
 * `src/api/reports.ts`:
 *
 *   - HTML responses are stored in `result` so the page can render
 *     them via `<InlineHtmlReport>`.
 *   - Every other format — PDF, and the Partner Report's JSON dataset —
 *     is routed straight into a browser download via
 *     {@link downloadBlob} and never surfaces as `result`. The branch
 *     tests for HTML rather than listing the downloadable formats, so a
 *     format added later downloads by default instead of vanishing.
 *   - Errors are stored in `error` for inline display. `Response`
 *     bodies on `NeoipcReportingError` are read to enrich the
 *     message — the backend uses RFC 7807 `application/problem+json`
 *     so the body is short and human-friendly.
 *
 * `elapsedSeconds` ticks every second while loading; the long-poll
 * UX in the result panel uses it to reassure the user that a slow
 * render (a large dataset) is still alive.
 *
 * The visible result is also kept in the report store under
 * `categoryId` (which the page fixes to its own route), so a reader who
 * leaves the page and comes back through Back, Forward, or the menu is
 * handed the same report; every run that ends without a visible result
 * — a download, an error, a reset — clears it, leaving nothing to bring
 * back. A run that loses the session empties the whole store, as the
 * app does not reload and cannot rely on a fresh document to do it;
 * every mounted page hears the emptying and hands its own report back,
 * while the error the service sends an in-flight run still reaches the
 * reader. Each newer action — a further submit, a reset, leaving the
 * page — retires the runs before it: a late answer of a retired run
 * reaches neither the state nor the store. A file ordered before the
 * page was left is the exception, and the rule's other half: leaving
 * retires the state and the memory of a run, never the download the
 * reader asked for, so that answer still ends in the browser.
 */
export const useReportRender = <TValues>(
    render: (baseUrl: string, values: TValues) => Promise<RenderResult>,
    categoryId: string
): UseReportRender<TValues> => {
    const { baseUrl } = useConfig()
    const [state, setState] = useState<UseReportRenderState>(() => {
        const remembered = recall(categoryId)
        return {
            loading: false,
            elapsedSeconds: 0,
            result:
                (remembered?.result as
                    | Extract<RenderResult, { format: 'html' }>
                    | null) ?? null,
            error: null,
            downloaded: false,
        }
    })
    const [reportNumber, setReportNumber] = useState<number | null>(() => {
        const remembered = recall(categoryId)
        return remembered && remembered.result !== null
            ? remembered.reportNumber
            : null
    })
    const intervalRef = useRef<number | null>(null)
    // Every submit, every reset, and leaving the page takes a fresh number;
    // a run whose number a newer action has retired writes nothing, so a
    // slow answer cannot overwrite — or clear — what a newer one gave.
    const runIdRef = useRef(0)
    // Session losses this hook has witnessed. A run answers into the state
    // only while no loss has come between its start and its answer — but
    // only for answers: the error a run takes from the lost session still
    // reaches the reader.
    const lossesRef = useRef(0)
    // The run that stood live when the page was left. Its file was ordered
    // and may still arrive: leaving retires the state and the memory of a
    // run, never the download the reader asked for.
    const leftRunRef = useRef(0)

    const stopTimer = useCallback(() => {
        if (intervalRef.current !== null) {
            window.clearInterval(intervalRef.current)
            intervalRef.current = null
        }
    }, [])

    useEffect(
        () => () => {
            leftRunRef.current = runIdRef.current
            runIdRef.current += 1
            stopTimer()
        },
        [stopTimer]
    )

    useEffect(
        () =>
            onSessionLoss(() => {
                lossesRef.current += 1
                stopTimer()
                setState({
                    loading: false,
                    elapsedSeconds: 0,
                    result: null,
                    error: null,
                    downloaded: false,
                })
                setReportNumber(null)
            }),
        [stopTimer]
    )

    const submit = useCallback(
        async (values: TValues) => {
            const runId = (runIdRef.current += 1)
            const losses = lossesRef.current
            stopTimer()
            const start = Date.now()
            setState({
                loading: true,
                elapsedSeconds: 0,
                result: null,
                error: null,
                downloaded: false,
            })
            intervalRef.current = window.setInterval(() => {
                setState((s) =>
                    s.loading
                        ? {
                              ...s,
                              elapsedSeconds: Math.floor(
                                  (Date.now() - start) / 1000
                              ),
                          }
                        : s
                )
            }, 1000)

            try {
                const rendered = await render(baseUrl, values)
                if (rendered.format !== 'html' && leftRunRef.current === runId) {
                    // The page was left while this run stood live: its
                    // answer still ends in the file that was ordered, and
                    // reaches neither state nor store — there is no page
                    // standing there to write to.
                    downloadBlob(rendered.blob, rendered.suggestedFileName)
                    return
                }
                if (runIdRef.current !== runId || lossesRef.current !== losses) {
                    return
                }
                stopTimer()
                if (rendered.format !== 'html') {
                    downloadBlob(rendered.blob, rendered.suggestedFileName)
                    putResult(categoryId, null)
                    setReportNumber(null)
                    setState({
                        loading: false,
                        elapsedSeconds: 0,
                        result: null,
                        error: null,
                        downloaded: true,
                    })
                } else {
                    setReportNumber(putResult(categoryId, rendered))
                    setState({
                        loading: false,
                        elapsedSeconds: 0,
                        result: rendered,
                        error: null,
                        downloaded: false,
                    })
                }
            } catch (err) {
                if (runIdRef.current !== runId) return
                stopTimer()
                if (
                    err instanceof NeoipcReportingError &&
                    (err.response.status === 401 || err.response.status === 403)
                ) {
                    forgetAll()
                } else {
                    putResult(categoryId, null)
                }
                setReportNumber(null)
                const error = await enrichError(err)
                if (runIdRef.current !== runId) return
                setState({
                    loading: false,
                    elapsedSeconds: 0,
                    result: null,
                    error,
                    downloaded: false,
                })
            }
        },
        [baseUrl, categoryId, render, stopTimer]
    )

    const reset = useCallback(() => {
        runIdRef.current += 1
        stopTimer()
        putResult(categoryId, null)
        setReportNumber(null)
        setState({
            loading: false,
            elapsedSeconds: 0,
            result: null,
            error: null,
            downloaded: false,
        })
    }, [categoryId, stopTimer])

    return { ...state, reportNumber, submit, reset }
}

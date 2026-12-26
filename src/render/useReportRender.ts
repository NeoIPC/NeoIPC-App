import { useConfig } from '@dhis2/app-runtime'
import { useCallback, useEffect, useRef, useState } from 'react'
import { enrichError } from '../api/problemDetails'
import { downloadBlob, RenderResult } from '../api/reports'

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
 */
export const useReportRender = <TValues>(
    render: (baseUrl: string, values: TValues) => Promise<RenderResult>
): UseReportRender<TValues> => {
    const { baseUrl } = useConfig()
    const [state, setState] = useState<UseReportRenderState>({
        loading: false,
        elapsedSeconds: 0,
        result: null,
        error: null,
        downloaded: false,
    })
    const intervalRef = useRef<number | null>(null)

    const stopTimer = useCallback(() => {
        if (intervalRef.current !== null) {
            window.clearInterval(intervalRef.current)
            intervalRef.current = null
        }
    }, [])

    useEffect(() => stopTimer, [stopTimer])

    const submit = useCallback(
        async (values: TValues) => {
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
                stopTimer()
                if (rendered.format !== 'html') {
                    downloadBlob(rendered.blob, rendered.suggestedFileName)
                    setState({
                        loading: false,
                        elapsedSeconds: 0,
                        result: null,
                        error: null,
                        downloaded: true,
                    })
                } else {
                    setState({
                        loading: false,
                        elapsedSeconds: 0,
                        result: rendered,
                        error: null,
                        downloaded: false,
                    })
                }
            } catch (err) {
                stopTimer()
                setState({
                    loading: false,
                    elapsedSeconds: 0,
                    result: null,
                    error: await enrichError(err),
                    downloaded: false,
                })
            }
        },
        [baseUrl, render, stopTimer]
    )

    const reset = useCallback(() => {
        stopTimer()
        setState({
            loading: false,
            elapsedSeconds: 0,
            result: null,
            error: null,
            downloaded: false,
        })
    }, [stopTimer])

    return { ...state, submit, reset }
}

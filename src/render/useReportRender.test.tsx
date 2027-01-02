import { act } from 'react'
import { NeoipcReportingError } from '../api/neoipcReporting'
import { downloadBlob } from '../api/reports'
import type { RenderResult } from '../api/reports'
import { renderHook } from '../test-utils/renderHook'
import { forgetAll, recall } from './reportMemory'
import { useReportRender } from './useReportRender'

jest.mock('@dhis2/app-runtime', () => ({
    useConfig: () => ({ baseUrl: 'https://dhis.example' }),
}))

// Mock the reports module so the pdf branch's downloadBlob — which calls
// URL.createObjectURL, unimplemented in jsdom — is a no-op spy. The render
// function itself is injected per-test, so the real render*Report are unused.
jest.mock('../api/reports', () => ({
    downloadBlob: jest.fn(),
}))

const mockedDownloadBlob = downloadBlob as jest.MockedFunction<
    typeof downloadBlob
>

// The hook keeps its results in the report store; the tests are independent
// of one another, so the store starts empty every time.
beforeEach(() => forgetAll())
afterEach(() => jest.clearAllMocks())

describe('useReportRender', () => {
    it('passes the configured baseUrl to render and stores an html result', async () => {
        const html: RenderResult = { format: 'html', fragmentHtml: '<h1>R</h1>' }
        const render = jest.fn().mockResolvedValue(html)
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        await act(async () => {
            await result.current.submit({ unit: 'DEP_A' })
        })

        expect(render).toHaveBeenCalledWith('https://dhis.example', {
            unit: 'DEP_A',
        })
        expect(result.current.loading).toBe(false)
        expect(result.current.result).toEqual(html)
        expect(result.current.error).toBeNull()
        expect(mockedDownloadBlob).not.toHaveBeenCalled()
    })

    it('routes a pdf result into a browser download and leaves result null', async () => {
        const blob = {} as Blob
        const pdf: RenderResult = {
            format: 'pdf',
            blob,
            suggestedFileName: 'partner-report.pdf',
        }
        const render = jest.fn().mockResolvedValue(pdf)
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        await act(async () => {
            await result.current.submit({})
        })

        expect(mockedDownloadBlob).toHaveBeenCalledWith(
            blob,
            'partner-report.pdf'
        )
        expect(result.current.result).toBeNull()
        expect(result.current.loading).toBe(false)
        expect(result.current.error).toBeNull()
        // A file the reader took away is not a report to bring back after a
        // trip through the menu.
        expect(recall('useReportRender.test')?.result).toBeNull()
    })

    it('enriches an RFC 7807 problem+json error with its title and detail', async () => {
        const response = {
            status: 400,
            statusText: 'Bad Request',
            headers: {
                get: (h: string) =>
                    h === 'content-type' ? 'application/problem+json' : null,
            },
            json: async () => ({
                title: 'Invalid period',
                detail: 'from is after to',
            }),
        } as unknown as Response
        const render = jest
            .fn()
            .mockRejectedValue(new NeoipcReportingError(response))
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        await act(async () => {
            await result.current.submit({})
        })

        expect(result.current.loading).toBe(false)
        expect(result.current.result).toBeNull()
        expect(result.current.error?.message).toBe(
            'Invalid period — from is after to'
        )
    })

    it('passes a non-reporting error through unchanged', async () => {
        const render = jest.fn().mockRejectedValue(new Error('network down'))
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        await act(async () => {
            await result.current.submit({})
        })

        expect(result.current.error?.message).toBe('network down')
    })

    it('marks a downloaded render so the page can say the download started', async () => {
        const pdf: RenderResult = {
            format: 'pdf',
            blob: {} as Blob,
            suggestedFileName: 'partner-report.pdf',
        }
        const render = jest.fn().mockResolvedValue(pdf)
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        await act(async () => {
            await result.current.submit({})
        })

        expect(result.current.downloaded).toBe(true)
    })

    it('leaves the download marker off an html result and clears it on reset', async () => {
        const html: RenderResult = { format: 'html', fragmentHtml: '<p>x</p>' }
        const render = jest.fn().mockResolvedValue(html)
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        await act(async () => {
            await result.current.submit({})
        })
        expect(result.current.downloaded).toBe(false)

        const pdf: RenderResult = {
            format: 'pdf',
            blob: {} as Blob,
            suggestedFileName: 'r.pdf',
        }
        render.mockResolvedValue(pdf)
        await act(async () => {
            await result.current.submit({})
        })
        expect(result.current.downloaded).toBe(true)

        act(() => result.current.reset())
        expect(result.current.downloaded).toBe(false)
    })

    it('drops the download marker as soon as the next report starts', async () => {
        const pdf: RenderResult = {
            format: 'pdf',
            blob: {} as Blob,
            suggestedFileName: 'r.pdf',
        }
        const render = jest.fn().mockResolvedValue(pdf)
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        await act(async () => {
            await result.current.submit({})
        })
        expect(result.current.downloaded).toBe(true)

        let resolveSecond: (value: RenderResult) => void
        const second = new Promise<RenderResult>((resolve) => {
            resolveSecond = resolve
        })
        render.mockReturnValue(second)
        let inFlight: Promise<void>
        act(() => {
            inFlight = result.current.submit({})
        })
        expect(result.current.downloaded).toBe(false)

        await act(async () => {
            resolveSecond(pdf)
            await inFlight
        })
    })

    // Leaving the page retires the run's state and its memory, but never
    // the file the reader ordered: the answer still ends in the download
    // after the page is gone, while nothing is written to a store nobody
    // stands at to read.
    it('hands a file ordered before the page was left to the browser', async () => {
        const blob = {} as Blob
        const pdf: RenderResult = {
            format: 'pdf',
            blob,
            suggestedFileName: 'partner-report.pdf',
        }
        let resolveRender: (value: RenderResult) => void
        const render = jest.fn().mockReturnValue(
            new Promise<RenderResult>((resolve) => {
                resolveRender = resolve
            })
        )
        const { result, unmount } = renderHook(() =>
            useReportRender(render, 'useReportRender.test')
        )
        act(() => {
            void result.current.submit({})
        })

        unmount()
        await act(async () => {
            resolveRender(pdf)
            await new Promise((resolve) => setTimeout(resolve, 0))
        })

        expect(mockedDownloadBlob).toHaveBeenCalledWith(
            blob,
            'partner-report.pdf'
        )
        expect(recall('useReportRender.test')).toBeUndefined()
    })

    it('reset() clears a previously stored result', async () => {
        const html: RenderResult = { format: 'html', fragmentHtml: '<p>x</p>' }
        const render = jest.fn().mockResolvedValue(html)
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        await act(async () => {
            await result.current.submit({})
        })
        expect(result.current.result).toEqual(html)

        act(() => {
            result.current.reset()
        })
        expect(result.current.result).toBeNull()
        expect(recall('useReportRender.test')?.result).toBeNull()
    })

    // The app does not reload when the session is lost, so the run that
    // notices it must empty the whole store itself: no page may hand back a
    // report of the lost session after a trip through the menu.
    const sessionLoss = (status: number): Response =>
        ({
            status,
            statusText: 'Unauthorized',
            headers: { get: () => null },
            json: async () => ({}),
        }) as unknown as Response

    it('empties the whole store on a 401, as the lost session asks', async () => {
        const html: RenderResult = { format: 'html', fragmentHtml: '<p>x</p>' }
        const render = jest.fn().mockResolvedValue(html)
        const validation = renderHook(() => useReportRender(render, 'useReportRender.test'))
        const other = renderHook(() => useReportRender(render, 'useReportRender.test.other'))
        await act(async () => {
            await validation.result.current.submit({})
        })
        await act(async () => {
            await other.result.current.submit({})
        })

        const failing = jest
            .fn()
            .mockRejectedValue(new NeoipcReportingError(sessionLoss(401)))
        const doomed = renderHook(() => useReportRender(failing, 'useReportRender.test'))
        await act(async () => {
            await doomed.result.current.submit({})
        })

        expect(recall('useReportRender.test')).toBeUndefined()
        expect(recall('useReportRender.test.other')).toBeUndefined()
    })

    it('empties the whole store on a 403, as the lost session asks', async () => {
        const html: RenderResult = { format: 'html', fragmentHtml: '<p>x</p>' }
        const render = jest.fn().mockResolvedValue(html)
        const validation = renderHook(() => useReportRender(render, 'useReportRender.test'))
        const other = renderHook(() => useReportRender(render, 'useReportRender.test.other'))
        await act(async () => {
            await validation.result.current.submit({})
        })
        await act(async () => {
            await other.result.current.submit({})
        })

        const failing = jest
            .fn()
            .mockRejectedValue(new NeoipcReportingError(sessionLoss(403)))
        const doomed = renderHook(() => useReportRender(failing, 'useReportRender.test'))
        await act(async () => {
            await doomed.result.current.submit({})
        })

        expect(recall('useReportRender.test')).toBeUndefined()
        expect(recall('useReportRender.test.other')).toBeUndefined()
    })

    // The store is also emptied from outside the page: the app's own entry
    // refresh hits a 401 and calls `forgetAll()` while this page still
    // shows a report. The forget then reaches the page that stands there.
    it('hands the page back its empty state when the store is emptied from outside', async () => {
        const html: RenderResult = { format: 'html', fragmentHtml: '<p>shown</p>' }
        const render = jest.fn().mockResolvedValue(html)
        const { result } = renderHook(() =>
            useReportRender(render, 'useReportRender.test')
        )
        await act(async () => {
            await result.current.submit({})
        })
        expect(result.current.result).toEqual(html)

        act(() => forgetAll())

        expect(result.current.result).toBeNull()
        expect(result.current.reportNumber).toBeNull()
    })

    it('keeps a run in flight across a session loss out of the state and the store', async () => {
        const late: RenderResult = { format: 'html', fragmentHtml: '<p>late</p>' }
        let resolveLate: (value: RenderResult) => void
        const pending = new Promise<RenderResult>((resolve) => {
            resolveLate = resolve
        })
        const render = jest.fn().mockReturnValue(pending)
        const { result } = renderHook(() =>
            useReportRender(render, 'useReportRender.test')
        )

        let running!: Promise<void>
        act(() => {
            running = result.current.submit({})
        })

        act(() => forgetAll())

        await act(async () => {
            resolveLate!(late)
            await running
        })

        expect(result.current.result).toBeNull()
        expect(result.current.loading).toBe(false)
        expect(recall('useReportRender.test')).toBeUndefined()
    })

    // A slow answer of a superseded run reaches neither the state nor the
    // store: the newest action owns what the page shows and what the store
    // will hand back, whatever order the answers arrive in.
    it('keeps a superseded run\'s slow answer out of the state and the store', async () => {
        const slow: RenderResult = { format: 'html', fragmentHtml: '<p>slow</p>' }
        const fast: RenderResult = { format: 'html', fragmentHtml: '<p>fast</p>' }
        let resolveSlow: (value: RenderResult) => void
        const first = new Promise<RenderResult>((resolve) => {
            resolveSlow = resolve
        })
        const render = jest.fn().mockReturnValueOnce(first).mockResolvedValue(fast)
        const { result } = renderHook(() => useReportRender(render, 'useReportRender.test'))

        let superseded: Promise<void>
        act(() => {
            superseded = result.current.submit({})
        })
        await act(async () => {
            await result.current.submit({})
        })
        await act(async () => {
            resolveSlow(slow)
            await superseded
        })

        expect(result.current.result).toEqual(fast)
        expect(recall('useReportRender.test')?.result).toEqual(fast)
    })

    it('keeps an unmounted run\'s late answer out of the store', async () => {
        const slow: RenderResult = { format: 'html', fragmentHtml: '<p>slow</p>' }
        const kept: RenderResult = { format: 'html', fragmentHtml: '<p>kept</p>' }
        let resolveSlow: (value: RenderResult) => void
        const first = new Promise<RenderResult>((resolve) => {
            resolveSlow = resolve
        })
        const render = jest.fn().mockReturnValueOnce(first)
        const { result, unmount } = renderHook(() =>
            useReportRender(render, 'useReportRender.test')
        )

        let departed: Promise<void>
        act(() => {
            departed = result.current.submit({})
        })
        unmount()

        // A newer page of the same category runs its own report in.
        const renderNew = jest.fn().mockResolvedValue(kept)
        const newer = renderHook(() =>
            useReportRender(renderNew, 'useReportRender.test')
        )
        await act(async () => {
            await newer.result.current.submit({})
        })

        await act(async () => {
            resolveSlow(slow)
            await departed
        })

        expect(recall('useReportRender.test')?.result).toEqual(kept)
        expect(newer.result.current.result).toEqual(kept)
        newer.unmount()
    })

    it('leaves the store filled when a run of an unmounted page loses the session', async () => {
        let rejectFirst: (reason?: unknown) => void
        const first = new Promise<RenderResult>((_, reject) => {
            rejectFirst = reject
        })
        const render = jest.fn().mockReturnValueOnce(first)
        const { result, unmount } = renderHook(() =>
            useReportRender(render, 'useReportRender.test')
        )
        let departed: Promise<void>
        act(() => {
            departed = result.current.submit({})
        })
        unmount()

        const kept: RenderResult = { format: 'html', fragmentHtml: '<p>kept</p>' }
        const renderOther = jest.fn().mockResolvedValue(kept)
        const other = renderHook(() =>
            useReportRender(renderOther, 'useReportRender.test.other')
        )
        await act(async () => {
            await other.result.current.submit({})
        })

        await act(async () => {
            rejectFirst(new NeoipcReportingError(sessionLoss(401)))
            await departed
        })

        expect(recall('useReportRender.test.other')?.result).toEqual(kept)
        other.unmount()
    })
})

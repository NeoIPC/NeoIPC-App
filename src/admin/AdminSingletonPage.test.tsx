import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import {
    adminDeleteSingle,
    adminGetSingle,
    adminPutSingle,
} from '../api/admin'
import AdminSingletonPage from './AdminSingletonPage'
import { AdminResourceType } from './AdminResourceType'

jest.mock('@dhis2/app-runtime', () => ({
    useConfig: () => ({ baseUrl: 'https://dhis.example' }),
}))

jest.mock('../api/admin', () => ({
    adminGetSingle: jest.fn(),
    adminPutSingle: jest.fn(),
    adminDeleteSingle: jest.fn(),
}))

// The page enriches thrown problems; the tests throw plain Errors, which
// must pass through with their message.
jest.mock('../api/problemDetails', () => ({
    enrichError: (err: unknown) =>
        Promise.resolve(err instanceof Error ? err : new Error(String(err))),
}))

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const mockedGetSingle = adminGetSingle as unknown as jest.Mock
const mockedPutSingle = adminPutSingle as unknown as jest.Mock
const mockedDeleteSingle = adminDeleteSingle as unknown as jest.Mock

const resource: AdminResourceType = {
    segment: 'validation-exceptions',
    title: () => 'Validation exceptions',
    singular: () => 'exception list',
    plural: () => 'Validation exception lists',
    accept: 'text/csv',
    uploadContentType: null,
    extraColumns: [],
}

const currentFile = {
    id: 've1',
    displayName: 'Exceptions',
    sizeBytes: 42,
    contentType: 'text/csv',
    uploaderUserId: null,
    createdAt: '2026-01-01T00:00:00Z',
}

describe('AdminSingletonPage', () => {
    let host: HTMLDivElement
    let root: Root

    const rendered = async (): Promise<void> => {
        await act(async () => {
            root.render(<AdminSingletonPage resource={resource} />)
        })
    }

    beforeEach(() => {
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
        mockedGetSingle.mockResolvedValue(currentFile)
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
        jest.clearAllMocks()
    })

    const statusRegionWith = (text: string): HTMLElement | undefined =>
        Array.from(host.querySelectorAll<HTMLElement>('[role="status"]')).find(
            (region) => region.textContent?.includes(text)
        )

    const alertRegions = (): HTMLElement[] =>
        Array.from(host.querySelectorAll<HTMLElement>('[role="alert"]'))

    const pickFile = (): void => {
        const input = host.querySelector<HTMLInputElement>(
            'input[type="file"]'
        )
        if (!input) throw new Error('no file input on the page')
        const file = new File(['a,b'], 'exceptions.csv', {
            type: 'text/csv',
        })
        Object.defineProperty(input, 'files', {
            configurable: true,
            value: Object.assign([file], { item: (i: number) => [file][i] }),
        })
        act(() => {
            input.dispatchEvent(new Event('change', { bubbles: true }))
        })
    }

    const submitUpload = (): void => {
        const form = host.querySelector('form')
        if (!form) throw new Error('no upload form on the page')
        act(() => {
            form.requestSubmit()
        })
    }

    const flush = async (): Promise<void> => {
        await act(async () => {})
    }

    it('tells a refused replace through an alert region that stood empty before', async () => {
        await rendered()

        const regions = alertRegions()
        expect(regions.length).toBeGreaterThan(0)
        regions.forEach((region) => expect(region.textContent).toBe(''))

        mockedPutSingle.mockRejectedValue(new Error('Line 3 is not a pair.'))
        pickFile()
        submitUpload()
        await flush()

        // The message must arrive in a region that already stood on the
        // page: a region mounted together with its text announces
        // unreliably. Identity is checked against the pre-action nodes,
        // whichever card carries the upload failure.
        const carrier = alertRegions().find((region) =>
            region.textContent?.includes('Line 3 is not a pair.')
        )
        expect(carrier).toBeDefined()
        expect(regions).toContain(carrier)
        expect(carrier?.textContent).toContain('Action failed')
    })

    it('says the file is uploaded after a successful replace', async () => {
        await rendered()
        mockedPutSingle.mockResolvedValue(currentFile)

        pickFile()
        submitUpload()
        await flush()

        expect(statusRegionWith('The file has been uploaded.')).toBeDefined()
    })

    it('says the file is removed after a successful removal, and drops the line when the next action starts', async () => {
        await rendered()
        mockedDeleteSingle.mockResolvedValue(undefined)
        mockedPutSingle.mockResolvedValue(currentFile)

        act(() => {
            Array.from(host.querySelectorAll('button'))
                .find((b) => b.textContent?.trim() === 'Remove')
                ?.click()
        })
        await flush()

        expect(statusRegionWith('The file has been removed.')).toBeDefined()

        let resolveUpload: (value: unknown) => void
        mockedPutSingle.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolveUpload = resolve
                })
        )
        pickFile()
        submitUpload()

        expect(statusRegionWith('The file has been removed.')).toBeUndefined()

        resolveUpload(currentFile)
        await flush()

        expect(statusRegionWith('The file has been uploaded.')).toBeDefined()
    })
})

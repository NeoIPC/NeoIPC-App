import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { adminDelete, adminList, adminUpload } from '../api/admin'
import AdminListPage from './AdminListPage'
import { AdminResourceType } from './AdminResourceType'

jest.mock('@dhis2/app-runtime', () => ({
    useConfig: () => ({ baseUrl: 'https://dhis.example' }),
}))

jest.mock('../AppContext', () => ({
    useAppContext: () => ({
        reloadReferenceDataSets: jest.fn().mockResolvedValue(undefined),
    }),
}))

jest.mock('../api/admin', () => ({
    adminList: jest.fn(),
    adminUpload: jest.fn(),
    adminDelete: jest.fn(),
    adminDownloadUrl: (
        baseUrl: string,
        segment: string,
        id: string
    ) => `${baseUrl}/admin/${segment}/${id}`,
}))

// The page enriches thrown problems; the tests throw plain Errors, which
// must pass through with their message.
jest.mock('../api/problemDetails', () => ({
    enrichError: (err: unknown) =>
        Promise.resolve(err instanceof Error ? err : new Error(String(err))),
}))

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const mockedAdminList = adminList as unknown as jest.Mock
const mockedAdminUpload = adminUpload as unknown as jest.Mock
const mockedAdminDelete = adminDelete as unknown as jest.Mock

const resource: AdminResourceType = {
    segment: 'reference-data',
    title: () => 'Reference data',
    singular: () => 'file',
    plural: () => 'Reference files',
    accept: 'application/json',
    uploadContentType: 'application/json',
    extraColumns: [],
}

const fileItem = (id: string) => ({
    id,
    displayName: `File ${id}`,
    sizeBytes: 12,
    contentType: 'application/json',
    uploaderUserId: null,
    createdAt: '2026-01-01T00:00:00Z',
})

describe('AdminListPage', () => {
    let host: HTMLDivElement
    let root: Root

    const rendered = async (): Promise<void> => {
        await act(async () => {
            root.render(
                <AdminListPage resource={resource} />
            )
        })
    }

    beforeEach(() => {
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
        mockedAdminList.mockResolvedValue([fileItem('a1'), fileItem('a2')])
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

    const alertRegion = (): HTMLElement => {
        const found = host.querySelector<HTMLElement>('[role="alert"]')
        if (!found) throw new Error('no alert region on the page')
        return found
    }

    const statusRegions = (): HTMLElement[] =>
        Array.from(host.querySelectorAll<HTMLElement>('[role="status"]'))

    const pickFile = (): void => {
        const input = host.querySelector<HTMLInputElement>(
            'input[type="file"]'
        )
        if (!input) throw new Error('no file input on the page')
        const file = new File(['{}'], 'data.json', {
            type: 'application/json',
        })
        Object.defineProperty(input, 'files', {
            configurable: true,
            value: Object.assign([file], { item: (i: number) => [file][i] }),
        })
        act(() => {
            input.dispatchEvent(new Event('change', { bubbles: true }))
        })
    }

    const submitUpload = (): Promise<void> => {
        const form = host.querySelector('form')
        if (!form) throw new Error('no upload form on the page')
        act(() => {
            form.dispatchEvent(
                new Event('submit', { bubbles: true, cancelable: true })
            )
        })
        return Promise.resolve()
    }

    const flush = async (): Promise<void> => {
        await act(async () => {})
    }

    const deleteButtons = (): HTMLButtonElement[] =>
        Array.from(host.querySelectorAll('button')).filter(
            (button) => button.textContent?.trim() === 'Delete'
        )

    it('keeps the live regions standing empty before any action', async () => {
        await rendered()

        expect(statusRegions().length).toBeGreaterThan(0)
        expect(statusRegions().every((r) => r.textContent === '')).toBe(true)
        expect(alertRegion().textContent).toBe('')
    })

    it('tells a refused upload through the alert region', async () => {
        await rendered()
        mockedAdminUpload.mockRejectedValue(
            new Error('The file is not valid JSON.')
        )

        pickFile()
        submitUpload()
        await flush()

        expect(alertRegion().textContent).toContain('Action failed')
        expect(alertRegion().textContent).toContain(
            'The file is not valid JSON.'
        )
    })

    it('says the file is uploaded, and drops the line when the next upload starts', async () => {
        await rendered()
        mockedAdminUpload.mockResolvedValue(fileItem('new1'))

        pickFile()
        submitUpload()
        await flush()

        expect(
            statusRegionWith('The file has been uploaded.')
        ).toBeDefined()

        let resolveUpload: (value: ReturnType<typeof fileItem>) => void
        mockedAdminUpload.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolveUpload = resolve as (
                        value: ReturnType<typeof fileItem>
                    ) => void
                })
        )
        pickFile()
        submitUpload()

        expect(
            statusRegionWith('The file has been uploaded.')
        ).toBeUndefined()

        resolveUpload(fileItem('new2'))
        await flush()

        expect(
            statusRegionWith('The file has been uploaded.')
        ).toBeDefined()
    })

    it('tells a refused delete through the alert region', async () => {
        await rendered()
        mockedAdminDelete.mockRejectedValue(new Error('Still referenced.'))

        act(() => deleteButtons()[0].click())
        await flush()

        expect(alertRegion().textContent).toContain('Action failed')
        expect(alertRegion().textContent).toContain('Still referenced.')
    })

    it('says the entry is deleted, and drops the line when the next delete starts', async () => {
        await rendered()
        mockedAdminDelete.mockResolvedValue(undefined)

        act(() => deleteButtons()[0].click())
        await flush()

        expect(statusRegionWith('The entry has been deleted.')).toBeDefined()

        let resolveDelete: () => void
        mockedAdminDelete.mockImplementation(
            () =>
                new Promise<void>((resolve) => {
                    resolveDelete = resolve
                })
        )
        act(() => deleteButtons()[0].click())

        expect(
            statusRegionWith('The entry has been deleted.')
        ).toBeUndefined()

        resolveDelete()
        await flush()

        expect(statusRegionWith('The entry has been deleted.')).toBeDefined()
    })
})

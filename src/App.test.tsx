import { CustomDataProvider } from '@dhis2/app-runtime'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { loadReferenceDataSets } from './api/referenceData'

jest.mock('./api/referenceData', () => ({
    loadReferenceDataSets: jest.fn(),
}))

const mockedLoadReferenceDataSets =
    loadReferenceDataSets as unknown as jest.Mock
mockedLoadReferenceDataSets.mockResolvedValue([])

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const mockData = {
    me: {
        id: 'test-user',
        authorities: [],
    },
}

beforeAll(() => {
    Object.defineProperty(globalThis, 'fetch', {
        configurable: true,
        value: () =>
            Promise.resolve(
                new Response(JSON.stringify([]), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                })
            ),
    })
})

it('renders without crashing', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)

    const root = createRoot(container)
    await act(async () => {
        root.render(
            <CustomDataProvider data={mockData}>
                <App />
            </CustomDataProvider>
        )
    })

    act(() => root.unmount())
    container.remove()
})

it('announces failed app-data loading through a region that stood while loading', async () => {
    mockedLoadReferenceDataSets.mockRejectedValueOnce(
        new Error('service offline')
    )
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    // The commit happens as the synchronous act returns: querying inside
    // the act body would see a container nothing was rendered into yet.
    act(() => {
        root.render(
            <CustomDataProvider data={mockData}>
                <App />
            </CustomDataProvider>
        )
    })
    const regionWhileLoading = container.querySelector('[role="alert"]')
    expect(regionWhileLoading).not.toBeNull()
    expect(regionWhileLoading?.textContent).toBe('')

    await act(async () => {})

    const region = container.querySelector('[role="alert"]')
    expect(region).toBe(regionWhileLoading)
    expect(region?.textContent).toContain('Failed to load NeoIPC app data')
    expect(region?.textContent).toContain('service offline')

    act(() => root.unmount())
    container.remove()
})

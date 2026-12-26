import { useDataEngine } from '@dhis2/app-runtime'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { OrgUnitRow } from './orgUnits'
import OrganisationUnitMultiSelect from './OrganisationUnitMultiSelect'

// The org-unit query is the component's data boundary; what is under test
// is what the picker does with its outcome — including where the failure
// and the missing-code notice are announced.
jest.mock('@dhis2/app-runtime', () => ({
    useDataEngine: jest.fn(),
}))

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const mockedUseDataEngine = useDataEngine as jest.MockedFunction<
    typeof useDataEngine
>

const row = (
    id: string,
    code: string | null,
    displayName: string
): OrgUnitRow => ({ id, code, displayName })

describe('OrganisationUnitMultiSelect', () => {
    let host: HTMLDivElement
    let root: Root
    let query: jest.Mock

    beforeEach(() => {
        query = jest.fn()
        mockedUseDataEngine.mockReturnValue({
            query,
        } as unknown as ReturnType<typeof useDataEngine>)
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
        jest.clearAllMocks()
    })

    const render = (): void => {
        act(() =>
            root.render(
                <OrganisationUnitMultiSelect
                    name="departmentFilter"
                    label="Departments"
                    groupCode="NEO_DEPARTMENT"
                    selectedCodes={[]}
                    onChange={jest.fn()}
                />
            )
        )
    }

    const flush = async (): Promise<void> => {
        await act(async () => {
            await Promise.resolve()
        })
    }

    const regionOf = (role: 'status' | 'alert'): HTMLElement => {
        const found = host.querySelector<HTMLElement>(`[role="${role}"]`)
        if (!found) throw new Error(`no ${role} region on the page`)
        return found
    }

    const page = (organisationUnits: OrgUnitRow[]): unknown => ({
        ous: { pager: { page: 1, pageCount: 1 }, organisationUnits },
    })

    // The data engine's message reaches the user as written: neither as the
    // HTML entities i18next's escaping makes of slashes and quotation marks,
    // nor read again by i18next for placeholders and nesting.
    it('shows why the organisation units could not be loaded, as the engine words it', async () => {
        const message =
            'Request to /api/organisationUnits failed: "{{count}}" $t(Clear)'
        query.mockRejectedValue(new Error(message))
        render()

        await flush()

        expect(host.textContent).toContain(
            `Failed to load organisation units — ${message}`
        )
    })

    it('holds a load failure in the alert region that stood empty before', async () => {
        query.mockRejectedValue(new Error('502 Bad Gateway'))
        render()

        const region = regionOf('alert')
        expect(region.textContent).toBe('')

        await flush()

        expect(regionOf('alert')).toBe(region)
        expect(region.textContent).toContain(
            'Failed to load organisation units —'
        )
        expect(region.textContent).toContain('502 Bad Gateway')
        // The failure notice replaces the field beside the regions, so a
        // failed load offers no picker.
        expect(
            host.querySelector('[data-test="departmentFilter"]')
        ).toBeNull()
    })

    it('announces units missing a code in the status region that stood empty before', async () => {
        query.mockResolvedValue(
            page([
                row('o1', 'DEPT_A', 'Internal Medicine'),
                row('o2', null, 'Un-coded ward'),
                row('o3', '', 'Codeless ward'),
            ])
        )
        render()

        const region = regionOf('status')
        expect(region.textContent).toBe('')

        await flush()

        expect(regionOf('status')).toBe(region)
        expect(region.textContent).toContain(
            'organisation unit(s) missing a code'
        )
        expect(region.textContent).toContain('2')
        // The coded unit stays pickable beside the notice.
        expect(
            host.querySelector('[data-test="departmentFilter"]')
        ).not.toBeNull()
    })
})

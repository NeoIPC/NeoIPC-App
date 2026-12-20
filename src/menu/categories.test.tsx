import { useAppContext } from '../AppContext'
import { useAuthorities } from '../authority/useAuthorities'
import { renderHook } from '../test-utils/renderHook'
import { visibleCategories } from './categories'

jest.mock('../AppContext', () => ({
    useAppContext: jest.fn(),
}))

const mockedUseAppContext = useAppContext as jest.MockedFunction<
    typeof useAppContext
>

const withAuthorities = (authorities: string[]): void => {
    mockedUseAppContext.mockReturnValue({
        me: { id: 'u1', authorities },
        referenceDataSets: [],
        reloadReferenceDataSets: jest.fn().mockResolvedValue(undefined),
    })
}

/**
 * The authority profiles behind the play test users, and the left-nav + admin
 * gating each should get. Pins the behaviour per persona at the logic level
 * (nav filtering + `isAdmin`) with no browser — the irreducible render / CRUD /
 * session paths stay in the Playwright suite.
 */
const PROFILES = [
    {
        name: 'superuser — admin / play.admin (ALL)',
        authorities: ['ALL'],
        nav: [
            'reports/partner',
            'reports/reference',
            'reports/validation',
            'admin/reference-data',
            'admin/validation-exceptions',
        ],
        isAdmin: true,
    },
    {
        name: 'report-only — play.at.report1 / play.ch.report1 (NEOIPC_REPORTS)',
        authorities: ['F_NEOIPC_REPORT', 'M_NeoIPC', 'M_dhis-web-dashboard'],
        nav: ['reports/partner', 'reports/reference', 'reports/validation'],
        isAdmin: false,
    },
    {
        name: 'report + admin — play.at.admin1 / play.reporting.admin1 (NEOIPC_REPORTS + NEOIPC_REPORTING_ADMIN)',
        authorities: [
            'F_NEOIPC_ADMIN',
            'F_NEOIPC_REPORT',
            'M_NeoIPC',
            'M_dhis-web-dashboard',
        ],
        nav: [
            'reports/partner',
            'reports/reference',
            'reports/validation',
            'admin/reference-data',
            'admin/validation-exceptions',
        ],
        isAdmin: true,
    },
    {
        name: 'admin-only — play.at.adminonly1 (NEOIPC_REPORTING_ADMIN, no report)',
        authorities: ['F_NEOIPC_ADMIN', 'M_NeoIPC', 'M_dhis-web-dashboard'],
        nav: ['admin/reference-data', 'admin/validation-exceptions'],
        isAdmin: true,
    },
    {
        name: 'user manager — play.user.manager1 (NEOIPC_USER_MANAGER), holding every authority of the roles it grants',
        authorities: [
            'F_ENROLLMENT_CASCADE_DELETE',
            'F_NEOIPC_REPORT',
            'F_TEI_CASCADE_DELETE',
            'F_UNCOMPLETE_EVENT',
            'F_USER_ADD',
            'F_USER_GROUPS_READ_ONLY_ADD_MEMBERS',
            'F_USER_VIEW',
            'M_NeoIPC',
            'M_dhis-web-cache-cleaner',
            'M_dhis-web-capture',
            'M_dhis-web-dashboard',
            'M_dhis-web-messaging',
            'M_dhis-web-tracker-capture',
            'M_dhis-web-user',
        ],
        nav: ['reports/partner', 'reports/reference', 'reports/validation'],
        isAdmin: false,
    },
    {
        name: 'no NeoIPC authorities — curator play.curator1 (NEOIPC_INFECTIOUS_AGENT_CURATOR)',
        authorities: ['M_dhis-web-dashboard', 'M_dhis-web-messaging'],
        nav: [],
        isAdmin: false,
    },
    {
        name: 'no NeoIPC authorities — data users (NEOIPC_DATA_ENTRY)',
        authorities: [
            'M_dhis-web-cache-cleaner',
            'M_dhis-web-capture',
            'M_dhis-web-dashboard',
            'M_dhis-web-tracker-capture',
        ],
        nav: [],
        isAdmin: false,
    },
]

describe('authority behaviour per play persona', () => {
    afterEach(() => jest.clearAllMocks())

    PROFILES.forEach((profile) => {
        it(`${profile.name}: nav items + isAdmin`, () => {
            withAuthorities(profile.authorities)
            const { result } = renderHook(() => useAuthorities())

            expect(result.current.isAdmin).toBe(profile.isAdmin)
            expect(
                visibleCategories(result.current.has).map((c) => c.id)
            ).toEqual(profile.nav)
        })
    })
})

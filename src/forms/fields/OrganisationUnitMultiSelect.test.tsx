import i18n from '@dhis2/d2-i18n'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import '../../locales'
import OrganisationUnitMultiSelect from './OrganisationUnitMultiSelect'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

// The bundles that `../../locales` adds from the catalogues live in this
// namespace, which the app adapter makes the default at start-up.
i18n.setDefaultNamespace('default')

const missingCodeKey =
    '{{count}} organisation unit(s) missing a code and not selectable'

// Each bundle has the form `d2-app-scripts i18n generate` (i18next-conv)
// gives a catalogue entry with plural forms: the key and `_plural` where a
// language has two forms, `_0`, `_1`, and `_2` where it has three.
const pluralTranslations: Record<string, Record<string, string>> = {
    de: {
        [missingCodeKey]: '{{count}} Organisationseinheit ohne Code',
        [`${missingCodeKey}_plural`]:
            '{{count}} Organisationseinheiten ohne Code',
    },
    pl: {
        [`${missingCodeKey}_0`]: '{{count}} jednostka organizacyjna bez kodu',
        [`${missingCodeKey}_1`]: '{{count}} jednostki organizacyjne bez kodu',
        [`${missingCodeKey}_2`]: '{{count}} jednostek organizacyjnych bez kodu',
    },
}

// One engine for every render: the picker fetches again whenever the engine
// it is given changes.
const mockEngine = { query: jest.fn() }
jest.mock('@dhis2/app-runtime', () => ({ useDataEngine: () => mockEngine }))

describe('OrganisationUnitMultiSelect', () => {
    let host: HTMLDivElement
    let root: Root

    beforeEach(() => {
        host = document.createElement('div')
        document.body.appendChild(host)
        root = createRoot(host)
    })

    afterEach(() => {
        act(() => root.unmount())
        host.remove()
        jest.clearAllMocks()
        i18n.changeLanguage('en')
    })

    // Two units with a code surround those without one, so the notice counts
    // only the units without a code, and those alternate between an empty
    // code and none, which the picker treats alike.
    const renderWithoutCodes = async (units: number): Promise<void> => {
        const withoutCode = Array.from({ length: units }, (_, i) => ({
            id: `uncoded${i}`,
            code: i % 2 === 0 ? '' : null,
            displayName: `Unit without a code ${i}`,
        }))
        mockEngine.query.mockResolvedValue({
            ous: {
                pager: { page: 1, pageCount: 1 },
                organisationUnits: [
                    { id: 'coded0', code: 'DEPT_A', displayName: 'Unit A' },
                    ...withoutCode,
                    { id: 'coded1', code: 'DEPT_B', displayName: 'Unit B' },
                ],
            },
        })
        await act(async () => {
            root.render(
                <OrganisationUnitMultiSelect
                    name="departments"
                    label="Departments"
                    groupCode="NEO_DEPARTMENT"
                    selectedCodes={[]}
                    onChange={() => undefined}
                />
            )
        })
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
    }

    // English comes from the bundle generated out of `i18n/en.pot`, so the
    // forms tested are the ones the extraction wrote into the template.
    it.each([
        [1, '1 organisation unit missing a code and not selectable'],
        [3, '3 organisation units missing a code and not selectable'],
    ])(
        'names the units without a code in English at %i',
        async (units, title) => {
            await renderWithoutCodes(units)

            expect(host.textContent).toContain(title)
        }
    )

    it.each([
        ['de', 1, '1 Organisationseinheit ohne Code'],
        ['de', 3, '3 Organisationseinheiten ohne Code'],
        ['pl', 1, '1 jednostka organizacyjna bez kodu'],
        ['pl', 3, '3 jednostki organizacyjne bez kodu'],
        ['pl', 5, '5 jednostek organizacyjnych bez kodu'],
    ])(
        'names the units without a code in %s at %i',
        async (language, units, title) => {
            i18n.addResourceBundle(
                language,
                'default',
                pluralTranslations[language],
                true,
                true
            )
            i18n.changeLanguage(language)

            await renderWithoutCodes(units)

            expect(host.textContent).toContain(title)
        }
    )

    // The data engine's message reaches the user as written: neither as the
    // HTML entities i18next's escaping makes of slashes and quotation marks,
    // nor read again by i18next for placeholders and nesting.
    it('shows why the organisation units could not be loaded, as the engine words it', async () => {
        const message = 'Request to /api/organisationUnits failed: "{{count}}" $t(Clear)'
        mockEngine.query.mockRejectedValue(new Error(message))

        await act(async () => {
            root.render(
                <OrganisationUnitMultiSelect
                    name="departments"
                    label="Departments"
                    groupCode="NEO_DEPARTMENT"
                    selectedCodes={[]}
                    onChange={() => undefined}
                />
            )
        })
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })

        expect(host.textContent).toContain(`Failed to load organisation units — ${message}`)
    })
})

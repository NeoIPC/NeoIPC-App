import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import LiveRegion from './LiveRegion'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

describe('LiveRegion', () => {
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
    })

    const render = (role: 'status' | 'alert', atomic: boolean | undefined, message: string | null) =>
        act(() =>
            root.render(
                <LiveRegion role={role} atomic={atomic}>
                    {message !== null && <p>{message}</p>}
                </LiveRegion>
            )
        )

    it('stands as an empty region before its message arrives', () => {
        render('status', undefined, null)
        const region = host.querySelector<HTMLElement>('[role="status"]')
        expect(region).not.toBeNull()
        expect(region?.textContent).toBe('')

        render('status', undefined, 'The rule list could not be loaded')
        expect(host.querySelector('[role="status"]')).toBe(region)
        expect(region?.textContent).toContain('The rule list could not be loaded')
    })

    it('takes the role and renders no aria-atomic unless one is asked for', () => {
        render('alert', undefined, null)
        const region = host.querySelector<HTMLElement>('[role="alert"]')
        expect(region?.getAttribute('aria-atomic')).toBeNull()

        render('alert', false, 'Please correct the highlighted fields')
        expect(host.querySelector<HTMLElement>('[role="alert"]')?.getAttribute('aria-atomic')).toBe(
            'false'
        )
    })
})

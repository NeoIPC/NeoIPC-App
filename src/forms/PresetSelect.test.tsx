import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import PresetSelect, { CUSTOM_PRESET } from './PresetSelect'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

describe('PresetSelect', () => {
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

    const render = (presets: Record<string, never> | null, failed: boolean) =>
        act(() =>
            root.render(
                <PresetSelect
                    presets={presets}
                    failed={failed}
                    value={CUSTOM_PRESET}
                    onChange={jest.fn()}
                />
            )
        )

    const statusRegion = (): HTMLElement => {
        const found = host.querySelector<HTMLElement>('[role="status"]')
        if (!found) throw new Error('no status region on the page')
        return found
    }

    it('stands the status region empty while the presets load or hold', () => {
        render(null, false)
        expect(statusRegion().textContent).toBe('')

        render({}, false)
        expect(statusRegion().textContent).toBe('')
    })

    it('says a failed preset load inside the region that stood before it', () => {
        render(null, false)
        const region = statusRegion()

        render({}, true)

        expect(statusRegion()).toBe(region)
        expect(region.textContent).toContain(
            'The content presets could not be loaded'
        )
    })
})

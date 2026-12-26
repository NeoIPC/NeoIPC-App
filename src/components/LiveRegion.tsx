import React, { FC, ReactNode } from 'react'

interface LiveRegionProps {
    role: 'status' | 'alert'
    /**
     * Renders `aria-atomic` where the message is meant to be re-read whole
     * — or in part — when the region changes; omitted, the attribute is
     * not rendered and assistive technology applies its own default for
     * the role.
     */
    atomic?: boolean
    children?: ReactNode
}

/**
 * A live region that stands before its message. Announcing depends on the
 * region existing while the content changes: a region inserted together
 * with its text can reach assistive technology as new page content rather
 * than as a change, and is then announced unreliably or not at all. This
 * component therefore renders the region's `div` unconditionally, empty
 * when no message applies, and the message is the conditional child. The
 * region must stay the same element at the same place in the tree — a
 * conditional branch around it would recreate it, and with it the problem.
 *
 * `@dhis2/ui`'s `NoticeBox` renders a plain `div` and takes no role, so
 * the announcement role comes from this wrapper.
 */
const LiveRegion: FC<LiveRegionProps> = ({ role, atomic, children }) => (
    <div role={role} aria-atomic={atomic}>
        {children}
    </div>
)

export default LiveRegion

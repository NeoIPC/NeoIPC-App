import { useConfig } from '@dhis2/app-runtime'
import i18n from '@dhis2/d2-i18n'
import {
    Button,
    Card,
    CircularLoader,
    DataTable,
    DataTableBody,
    DataTableCell,
    DataTableColumnHeader,
    DataTableHead,
    DataTableRow,
    FileInput,
    InputField,
    NoticeBox,
} from '@dhis2/ui'
import React, { FC, useCallback, useEffect, useState } from 'react'
import { useAppContext } from '../AppContext'
import LiveRegion from '../components/LiveRegion'
import {
    AdminResourceMetadata,
    adminDelete,
    adminDownloadUrl,
    adminList,
    adminUpload,
} from '../api/admin'
import { enrichError } from '../api/problemDetails'
import { formatBytes, formatDate } from './adminFormat'
import { AdminResourceType } from './AdminResourceType'

interface AdminListPageProps<T extends AdminResourceMetadata> {
    resource: AdminResourceType<T>
}

/**
 * Generic list+upload+delete page for an admin-managed resource
 * family. Drop a new resource family in by adding an
 * {@link AdminResourceType} config and routing to `<AdminListPage
 * resource={config} />`.
 *
 * Always-on flow:
 *   1. Mount triggers `adminList` against `/admin/<segment>`.
 *   2. Upload form (file + displayName) calls `adminUpload`; on 201
 *      the returned metadata is prepended to the list locally rather
 *      than re-fetching, so the new row appears immediately.
 *   3. Per-row Delete button calls `adminDelete`; on success removes
 *      the row locally.
 *
 * Errors surface inline as `<NoticeBox>` inside a live region that stands
 * from mount (WCAG 2.1 Success Criterion 4.1.3), and are non-blocking —
 * the existing list stays visible so the operator can keep working. A
 * success leaves a short line in a status region until the next upload
 * or deletion starts.
 */
function AdminListPage<T extends AdminResourceMetadata>({
    resource,
}: AdminListPageProps<T>): ReturnType<FC> {
    const { baseUrl } = useConfig()
    const { reloadReferenceDataSets } = useAppContext()
    const [items, setItems] = useState<T[] | null>(null)
    const [loadError, setLoadError] = useState<Error | null>(null)
    const [actionError, setActionError] = useState<Error | null>(null)
    const [pendingId, setPendingId] = useState<string | null>(null)
    const [file, setFile] = useState<File | null>(null)
    const [displayName, setDisplayName] = useState('')
    const [uploading, setUploading] = useState(false)
    // A success line stands until the next upload or deletion starts, so
    // the operator hears the outcome after a slow request but never
    // alongside one already under way. Downloading a row is a plain link
    // and changes no state, so it leaves the line standing.
    const [uploadDone, setUploadDone] = useState(false)
    const [deleteDone, setDeleteDone] = useState(false)

    const reload = useCallback(async () => {
        setLoadError(null)
        try {
            const list = await adminList<T>(baseUrl, resource.segment)
            setItems(list)
        } catch (err) {
            setLoadError(await enrichError(err))
            setItems([])
        }
    }, [baseUrl, resource.segment])

    useEffect(() => {
        void reload()
    }, [reload])

    // A reference-data mutation changes the list the report forms read from
    // AppContext, so refresh it (their benchmark pickers otherwise stay stale
    // until a full reload). Non-blocking — the admin list already reflects the
    // change locally, so a failed refresh doesn't undo the mutation.
    const refreshAppData = useCallback(() => {
        if (!resource.refreshesAppReferenceData) return
        void reloadReferenceDataSets().catch(() => {})
    }, [resource.refreshesAppReferenceData, reloadReferenceDataSets])

    const onUpload = async (event: React.FormEvent) => {
        event.preventDefault()
        if (!file) return
        setUploading(true)
        setActionError(null)
        setUploadDone(false)
        setDeleteDone(false)
        try {
            const created = await adminUpload<T>(
                baseUrl,
                resource.segment,
                file,
                displayName,
                resource.uploadContentType
            )
            setItems((prev) => (prev === null ? [created] : [created, ...prev]))
            setFile(null)
            setDisplayName('')
            setUploadDone(true)
            refreshAppData()
        } catch (err) {
            setActionError(await enrichError(err))
        } finally {
            setUploading(false)
        }
    }

    const onDelete = async (item: T) => {
        setPendingId(item.id)
        setActionError(null)
        setDeleteDone(false)
        setUploadDone(false)
        try {
            await adminDelete(baseUrl, resource.segment, item.id)
            setItems((prev) =>
                prev === null ? prev : prev.filter((i) => i.id !== item.id)
            )
            setDeleteDone(true)
            refreshAppData()
        } catch (err) {
            setActionError(await enrichError(err))
        } finally {
            setPendingId(null)
        }
    }

    return (
        <>
            <h1>{resource.title()}</h1>

            <Card>
                <h2>{i18n.t('Upload')}</h2>
                <LiveRegion role="alert">
                    {actionError && (
                        <NoticeBox error title={i18n.t('Action failed')}>
                            {actionError.message}
                        </NoticeBox>
                    )}
                </LiveRegion>
                <LiveRegion role="status">
                    {uploadDone && (
                        <p>{i18n.t('The file has been uploaded.')}</p>
                    )}
                </LiveRegion>
                <form onSubmit={onUpload}>
                    <InputField
                        name="displayName"
                        label={i18n.t('Display name')}
                        helpText={
                            resource.displayNameHelp?.() ??
                            i18n.t('Optional; blank uses a timestamp-based default.')
                        }
                        value={displayName}
                        onChange={({ value }) => setDisplayName(value ?? '')}
                    />
                    <FileInput
                        name="file"
                        buttonLabel={i18n.t('Choose file')}
                        accept={resource.accept}
                        onChange={({ files }) =>
                            setFile(files?.[0] ?? null)
                        }
                        disabled={uploading}
                    />
                    <Button
                        primary
                        type="submit"
                        disabled={file === null || uploading}
                        loading={uploading}
                    >
                        {i18n.t('Upload')}
                    </Button>
                </form>
            </Card>

            <Card>
                <h2>{resource.plural()}</h2>
                <LiveRegion role="alert">
                    {loadError && (
                        <NoticeBox error title={i18n.t('Failed to load list')}>
                            {loadError.message}
                        </NoticeBox>
                    )}
                </LiveRegion>
                <LiveRegion role="status">
                    {deleteDone && (
                        <p>{i18n.t('The entry has been deleted.')}</p>
                    )}
                </LiveRegion>
                {items === null ? (
                    <CircularLoader />
                ) : items.length === 0 ? (
                    <p>{i18n.t('No items.')}</p>
                ) : (
                    <DataTable>
                        <DataTableHead>
                            <DataTableRow>
                                <DataTableColumnHeader>
                                    {i18n.t('Display name')}
                                </DataTableColumnHeader>
                                <DataTableColumnHeader>
                                    {i18n.t('ID')}
                                </DataTableColumnHeader>
                                <DataTableColumnHeader>
                                    {i18n.t('Size')}
                                </DataTableColumnHeader>
                                <DataTableColumnHeader>
                                    {i18n.t('Uploaded')}
                                </DataTableColumnHeader>
                                {resource.extraColumns.map((col) => (
                                    <DataTableColumnHeader key={col.id}>
                                        {col.label()}
                                    </DataTableColumnHeader>
                                ))}
                                <DataTableColumnHeader>
                                    {i18n.t('Actions')}
                                </DataTableColumnHeader>
                            </DataTableRow>
                        </DataTableHead>
                        <DataTableBody>
                            {items.map((item) => (
                                <DataTableRow key={item.id}>
                                    <DataTableCell>
                                        <a
                                            href={adminDownloadUrl(
                                                baseUrl,
                                                resource.segment,
                                                item.id
                                            )}
                                            target="_blank"
                                            rel="noreferrer"
                                        >
                                            {item.displayName}
                                        </a>
                                    </DataTableCell>
                                    <DataTableCell>
                                        <code>{item.id}</code>
                                    </DataTableCell>
                                    <DataTableCell>
                                        {formatBytes(item.sizeBytes)}
                                    </DataTableCell>
                                    <DataTableCell>
                                        {formatDate(item.createdAt)}
                                    </DataTableCell>
                                    {resource.extraColumns.map((col) => (
                                        <DataTableCell key={col.id}>
                                            {col.render(item)}
                                        </DataTableCell>
                                    ))}
                                    <DataTableCell>
                                        <Button
                                            small
                                            destructive
                                            disabled={pendingId === item.id}
                                            loading={pendingId === item.id}
                                            onClick={() => onDelete(item)}
                                        >
                                            {i18n.t('Delete')}
                                        </Button>
                                    </DataTableCell>
                                </DataTableRow>
                            ))}
                        </DataTableBody>
                    </DataTable>
                )}
            </Card>
        </>
    )
}

export default AdminListPage

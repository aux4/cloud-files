# aux4/cloud-files

Shared, scope-level file storage for aux4 Cloud applications. Users and workloads share one storage allowance, with per-user attribution available for investigation.

This is a hosted Cloud package. Deploy it to a dedicated VM from aux4 Hub; it is not available as a local package download.

## Deployment

Deploy from aux4 Hub. The package creates one managed VM named `files` with fixed runtime resources. There is no separate VM configuration or regular aux4 Cloud VM charge, and the VM cannot accept additional packages or user-managed webhooks.

## Plans

- 1 GB of storage is included per scope.
- Additional storage is billed at `$0.10` per decimal GB-month, prorated by time.

This is one scope invoice. The usage view shows each user's and workload's contribution to the shared total. Downloads are included with no separate launch bandwidth charge.

## Usage

Files is listed in the Hub and runs on the Cloud-managed `system:aux4/platform` host. The builder installs the protected Platform package using its authorized system reader.

Open the `files` VM URL to use the built-in Files app. The app is served by `aux4/platform` from this same package and lets each signed-in user:

- browse their own folders;
- create folders;
- upload one or more files; and
- download files without exposing Cloud credentials; and
- delete files after confirmation.

The VM also exposes file operations directly. From any machine with `aux4/cloud` installed, call the fixed `files` VM:

```bash
aux4 cloud files list
aux4 cloud files get notes/today.txt
aux4 cloud files upload
aux4 cloud files delete notes/today.txt
```

Set `AUX4_CLOUD_SCOPE` to select the scope. The VM name is always `files`.

## Quota model

Storage is a current gauge, not a monthly event counter. Plans are authored in decimal GB (`1 GB = 1,000,000,000 bytes`), while telemetry and billing use exact bytes. The Cloud API records authenticated user attribution while the billing meter aggregates the scope's storage across users, VMs and shared files. Reads and deletes remain available after cancellation or expiry.

Packages using Cloud Files must call the authenticated Cloud file API on behalf of the current user. They must never accept an arbitrary user id as storage authority.

Folders use a zero-byte `.aux4-folder` marker in object storage. The Files app hides that marker. All objects remain under the verified user's central scope folder and are encrypted with the scope's KMS key by the Cloud Files API.

## Files app experience

The responsive Files app presents storage as a familiar file manager with a desktop folder sidebar, compact breadcrumbs, search within the current folder, and item counts. Switch between list and grid views, or sort by name, last modified time, and size. Upload and new-folder actions remain visible on desktop and mobile. File icons are selected from the filename extension for images, documents, spreadsheets, archives, audio, video, and source files, with a generic fallback. Files can be downloaded, selected with the upload action, or dragged onto the file list. Folder creation and file deletion use focused confirmation dialogs.

Downloads pass through the authenticated Files app and Cloud API, then redirect to a five-minute presigned object URL. The signed URL supplies an attachment filename, supports binary files without UTF-8 conversion, and does not receive the user's Cloud authorization header.

Initial loading uses row-shaped placeholders. Later refreshes keep the existing rows mounted and display a thin in-place progress indicator, so uploading, deleting, or moving between folders does not shift the list.

## Shared conversation folders

When Files and Chat are installed in the same VM, Files registers the reusable `FilesChat` component and shows **Shared folders**. Each conversation has one shared folder; its access follows current Chat membership. Members can browse/download published files. Uploading from a shared folder publishes an attachment-only message to the conversation. Manage membership in Chat; shared file deletion is not exposed independently of message history.

Chat attachments support up to 10 files of 6 MiB each. Files assigns immutable opaque IDs, resolves metadata on the server, and checks current membership and message publication on downloads. Pending uploads are not listed or downloadable. Removing a member revokes subsequent access; already downloaded copies cannot be recalled. Personal uploads require real multipart requests and reject caller-supplied disk paths.

Shared bytes are stored separately from private per-user Cloud files at `$CLOUD_STATE_DIR/files/channel-attachments` (or `<aux4Home>/apps/files/channel-attachments` locally), grouped by a hash of the channel ID. `FILES_ATTACHMENTS_ROOT` is a trusted server configuration override. Configure persistent VM state storage/sync for this area; it does not use the per-user Cloud Files quota API. No public object URLs are issued.

The existing hosted Cloud packages use dedicated VMs. This integration is conditional on co-installation; it does not change that deployment policy. The local combined preview demonstrates the co-installed layout.

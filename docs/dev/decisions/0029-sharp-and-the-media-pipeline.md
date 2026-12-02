# 0029. sharp and the media pipeline

- Status: accepted
- Date: 2026-12-02
- Issue: #37

## Context

Receipt photos and the profile photo come from phones: their EXIF block holds the GPS position, the device and the date. [Security](../plan/security.md#authorization) wants them served through an authenticated route, re-encoded by sharp with EXIF stripped and dimensions capped, never the original; [stack](../plan/stack.md) checks the type by signature and keeps thumbnails on a local volume (`STORAGE_DIR`). sharp is not a dependency yet, and the [contract](../plan/openapi.yaml) leaves open how a thumbnail is fetched, which format is stored, and what a retried upload does, since the client queue retries each upload on its own and the server creates the identifier of a photo.

Rejected options: keeping the uploaded format (three encoders to keep without metadata, and `GET` already serves `image/webp` only); a separate route for the thumbnail (a second path for the same authorization); an identifier chosen by the client for idempotency (a contract change for every client, where the bytes already identify a retry).

## Decision

- The server re-encodes images with sharp. The type is read from the first bytes of the upload (jpeg, png, webp), never from its name or declared type, then sharp must read the same format from its header before any pixel is decoded, so that its other decoders (SVG, TIFF, HEIF…) stay out of reach. An image that declares more than 60 megapixels is refused before decoding (`limitInputPixels`), which bounds the memory of a decompression bomb. sharp keeps no decoded image in cache.
- Every stored file is webp: a receipt photo at most 2048 px on its longest side with a 320 px thumbnail, a profile photo at most 512 px. The EXIF orientation is applied to the pixels, then every metadata block (EXIF, XMP, IPTC, ICC) is dropped. The original is never written to disk. `Media.mime` and `Media.size` describe the stored file.
- `GET .../attachments/{mediaId}` takes an optional `variant` query, `full` (default) or `thumbnail`; it answers with `Content-Disposition: attachment` named after the photo, `X-Content-Type-Options: nosniff` and `Cache-Control: private`.
- `media.sha256` holds the SHA-256 of the uploaded bytes, not of the stored file. An upload whose bytes match a photo of the same expense answers `201` with that photo, without storing or logging again and without counting against the limit. The checks (live expense, earlier upload, limit) run once before decoding, so that a refused upload costs no decoding, and again under the group lock, so that two uploads at the same time never both pass the limit or both store the same bytes.
- Files are named by a random UUID that the server creates, under `STORAGE_DIR`, created on the first write; a key of another shape is refused before any path is built. The files of an upload are written before its transaction and deleted if it fails; the files of a deleted photo or profile photo are deleted after the commit, and a failure there is only logged.
- An upload writes a `media` `upsert` row of the group log and a deletion a `media` `delete` row (summary `{ expenseId }`), announced to the listener of the group log after the commit. The profile photo writes no log row.
- A deleted expense has no photo to show or change: every attachment route answers `404 not_found` for it. Its photos and their files stay until the purge of its tombstone, which deletes them with `deleteMediaOfExpenses` and `MediaFiles.remove` after its commit; the rows of a photo do not cascade from its expense.
- `avatarUrl` stays `null` until a route serves profile photos (#164).

### Dependencies

| Package                                                                 | Version               | Kind                                           | License                                                                         |
| ----------------------------------------------------------------------- | --------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------- |
| `sharp`                                                                 | 0.35.5                | dependency of `@spendid/server`                | Apache-2.0                                                                      |
| `@img/sharp-linux-x64`, `@img/sharp-linux-arm64` and the other bindings | 0.35.5                | optional, the binding of each platform         | Apache-2.0 (Apache-2.0 AND LGPL-3.0-or-later on Windows, which bundles libvips) |
| `@img/sharp-libvips-<platform>`                                         | 1.3.4                 | optional, libvips and its libraries, prebuilt  | LGPL-3.0-or-later                                                               |
| `@img/colour`, `detect-libc`                                            | 1.1.0, 2.1.2          | dependencies of `sharp`                        | MIT, Apache-2.0                                                                 |
| `@img/sharp-wasm32`, `@emnapi/runtime`, `tslib`                         | 0.35.5, 1.11.3, 2.9.1 | optional, only on a platform without a binding | Apache-2.0 AND LGPL-3.0-or-later AND MIT, MIT, 0BSD                             |

0.35.5 rather than 0.35.6, published four days before, to keep the 7-day cooldown of [ADR 0018](0018-dependency-audit-and-updates.md). `semver` (ISC) was already in the lockfile.

License check: Apache-2.0 is compatible with the GPL version 3 family, so with AGPL-3.0-or-later. The prebuilt libvips bundles libvips, glib, pango, librsvg, libheif, libexif, fribidi and proxy-libintl under LGPL-3.0 (through the "any later version" clause of LGPL-2.1), cairo under MPL-1.1, and the others under permissive licenses (aom, libarchive and libimagequant BSD-2-Clause, highway, libwebp and mozjpeg BSD-3-Clause, cgif, expat, harfbuzz, lcms, libffi, libnsgif, libultrahdr, libxml2 and pixman MIT, zlib-ng zlib, and the BSD-like licenses of fontconfig, freetype, libpng and libtiff), as the readme of `@img/sharp-libvips-linux-x64` lists them. LGPL-3.0 libraries can be combined with AGPL-3.0 code, and are shipped as separate shared libraries that a user can replace; aom also carries the AOMedia patent license, a royalty-free grant. All are compatible with AGPL-3.0-or-later.

## Consequences

- No photo leaves the server with the metadata of the phone, and a served file is always a webp image that a browser never sniffs as another type.
- The Docker images install the binding of their platform from the lockfile (`linux-x64` and `linux-arm64`, glibc, with libvips built in). The binding links to the C++ runtime (`libstdc++.so.6`, `libgcc_s.so.1`), which Debian slim has and the distroless base of Bun lacks: the distroless stage copies both from the build stage, the same Debian release (GPL-3.0 with the GCC Runtime Library Exception, which allows shipping them). The Docker workflow re-encodes an image in each built image, so that a base without them fails CI rather than the start of a server. A musl or other platform installs its own `@img` package.
- A retried upload is idempotent per expense; the same photo attached on purpose twice to one expense is stored once. The same bytes on another expense are a new photo.
- Re-encoding takes CPU and memory outside the database transaction; sharp runs it on its own threads. A burst of large uploads is bounded by the photo limit (`LIMIT_PHOTO_MB`), the pixel limit and the body limit of the route.
- The purge of tombstones (#35) must call `deleteMediaOfExpenses` for the expenses it purges, and delete the files of deleted groups, whose rows cascade from the group.

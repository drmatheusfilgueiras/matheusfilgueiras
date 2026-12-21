# AN01 publication handoff

The source packages are `AN01-SUPERIOR_ORIGO_publicacao.zip` (V01) and
`AN01-INFERIOR_ORIGO_publicacao.zip` (V02). Their 32 STL members are identified
by FDI number in `data/AN01_ORIGO_manifest.json`. The manifest records each
member's original ZIP path, size, SHA-256 and the SHA-256 of each complete ZIP.
The source ZIPs and STL files are not committed to Git.

After the AN01 Release is published, the normal build restores both AN02 and
AN01 from their versioned Releases. It verifies the AN01 ZIPs and every STL
before making the products available in the static catalog:

```sh
npm ci
npm run build
```

For a local build before the Release is available, set `ORIGO_AN01_PACKAGES` to
the directory containing the supplied ZIPs. `ORIGO_AN01_OUTPUT` can target a
test directory when running `node scripts/restore-an01-release.mjs` directly.
The Python script remains available for manual staging. Both scripts verify
the ZIPs against the committed manifest before copying their STL bytes. The
build adds the two AN01 products to `dist/origo-assets/v1/catalog.json`
and retains any products already in that catalog. The ORIGO page combines this
catalog with the AN02 fallback records, so a partial AN01 catalog does not hide
the existing arches. The published site must serve `dist` as its web root.
AN01 is shown as available only when the staged catalog is deployed along with
all 32 STL files. Keep the catalog uncached or short lived; immutable STL files
can use long lived cache headers.

For Release distribution, create a separate versioned Release after review,
following the existing `origo-pilot-v1` naming convention, for example
`origo-an01-v1.0`. Upload both original ZIPs and the committed manifest. Confirm
that the uploaded ZIP digests match the manifest and that both browser download
URLs work. The build then enables a direct full-arch ZIP download.
Individual and selected component downloads use the
same-origin STL URLs; no browser cross-origin fetch of Release assets is needed.
Do not deploy a catalog containing `archiveUrl` until that Release is live.

The current build's AN02 restoration remains unchanged. Deploying AN01 does not
require replacing or editing the AN02 Release.

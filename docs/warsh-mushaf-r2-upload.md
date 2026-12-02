# Warsh Mushaf images on Cloudflare R2

This workflow prepares and uploads 604 original JPG pages to the existing bucket `quranos-mushaf`. The uploader is intentionally locked to that bucket and its public URL:
The uploaded files live under the existing `مصحف/` prefix as `Ahzeb_01-60-page-00001.jpg` through `Ahzeb_01-60-page-00604.jpg`. The web preview now reads those exact object keys. The generated `manifest.json` is stored at the bucket root and indexes the object paths; it does not claim that the separate ayah-to-page index has been verified.

`https://pub-f4dd42c19b884b97bccf077342520153.r2.dev`

It does not accept a bucket-name or public-URL override, so it cannot send this upload to the newer bucket by mistake. Its S3 endpoint uses the account ID from the bucket URL: `https://dc416da03e634ac11b89971ac6ce9b62.r2.cloudflarestorage.com`.

## Keep credentials local

Install the optional uploader dependencies:

```bash
python -m pip install -r requirements-r2.txt
```

Copy `.env.example` to `.env` in the repository root. Put the R2 access key ID and secret access key in `.env` only. Create an R2 API token with Object Read & Write permission scoped to `quranos-mushaf`. The non-secret account ID and S3 endpoint are fixed in the script; the bucket destination is fixed as well.

`.env` and other `.env.*` files are ignored by Git. Before uploading, confirm the ignore rule without displaying the file contents:

```bash
git check-ignore -v .env
git status --short
```

Never put credentials in command arguments, commit them, paste them into chat, or include them in screenshots. The uploader does not print credential values. The committed `.env.example` contains empty fields only.

## Prepare and inspect

Point `--source` to the extracted local directory containing the original images named `...page-00001.jpg` through `...page-00604.jpg`:

```bash
python scripts/upload_warsh_mushaf.py --source "/path/to/extracted/مصحف ورش" --output ./quranos-mushaf-ready --prepare-only
```

Preparation requires exactly 604 unique page numbers, validates each JPEG, copies the bytes unchanged, checks each copy by SHA-256, and writes `manifest.json` plus `upload-report.json`. Review the count and total size in the report before uploading.

## Upload and verify

Run from the repository root after setting the credentials in `.env`:

```bash
python scripts/upload_warsh_mushaf.py --source "/path/to/extracted/مصحف ورش" --output ./quranos-mushaf-ready --workers 4
```

For each page, the script checks the R2 object size and SHA-256 metadata, uploads missing or mismatched objects, and verifies them again. It uploads `manifest.json` only after all 604 private object checks succeed. It then sends public HEAD requests for every page and the manifest, checking the HTTP status, content length, and content type. A failed public check leaves a detailed, credential-free result in `upload-report.json` and exits with an error. Re-run the same command after resolving the cause; matching objects are skipped.

The original archive, source JPEGs, and existing PDF are not changed or deleted. These checks validate file integrity, object names, and public availability. The ayah-to-page mapping in `client/src/data/warsh-mushaf-pages.json` remains provisional until the printed footer of every page has been checked; do not merge or deploy to production on the basis of these technical checks alone.

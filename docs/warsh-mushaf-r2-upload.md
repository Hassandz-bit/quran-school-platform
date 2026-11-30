# Warsh Mushaf images on Cloudflare R2

This workflow uploads the original 604 JPG pages without recompression.

## Prepare

Install the optional uploader dependencies:

```bash
python -m pip install -r requirements-r2.txt
```

Create a local `.env` file in the repository root. `.env` is ignored by Git; never commit credentials:

```dotenv
R2_ACCOUNT_ID=your_cloudflare_account_id
R2_ACCESS_KEY_ID=your_r2_access_key_id
R2_SECRET_ACCESS_KEY=your_r2_secret_access_key
R2_BUCKET_NAME=quranos-mushaf
R2_PUBLIC_BASE_URL=https://pub-f4dd42c19b884b97bccf077342520153.r2.dev
VITE_R2_PUBLIC_BASE_URL=https://pub-f4dd42c19b884b97bccf077342520153.r2.dev
```

Create an R2 API token with Object Read & Write permissions scoped only to the `quranos-mushaf` bucket.

## Prepare and inspect locally

```bash
python scripts/upload_warsh_mushaf.py --source "/path/to/extracted/مصحف ورش" --output ./quranos-mushaf-ready --prepare-only
```

The script requires exactly 604 unique files named `...page-00001.jpg` through `...page-00604.jpg`, validates JPEGs, copies bytes unchanged to `pages/page-001.jpg` through `pages/page-604.jpg`, and writes `manifest.json` plus `upload-report.json`.

## Upload

```bash
python scripts/upload_warsh_mushaf.py --source "/path/to/extracted/مصحف ورش" --output ./quranos-mushaf-ready --workers 4
```

Uploads run with four workers by default (configurable from 1 to 8). Existing objects with the same size are skipped; absent or size-mismatched objects are uploaded and checked with `HeadObject`. `manifest.json` is uploaded only after all 604 page objects have passed size verification. A JSON report records successes and errors. Re-run the same command to resume after a network interruption.

The application reads only the current page and preloads immediate neighbors. Browser HTTP caching is enabled with immutable one-year cache headers.

The original archive, original extracted JPEGs, and existing PDF are not changed or deleted. The source page sequence was spot-checked against printed page numbers 1, 2, 42, 437, and 604; complete visual verification remains a pre-production check.

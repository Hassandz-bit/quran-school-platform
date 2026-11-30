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

In Cloudflare Dashboard, open **R2 Object Storage → Manage R2 API Tokens → Create API token**, choose **Object Read & Write**, and scope it to the `quranos-mushaf` bucket only. Copy the Access Key ID and Secret Access Key into the local `.env`; the secret is shown only once. The R2 S3 endpoint is `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.

The Standard storage free tier includes 10 GB-month, 1 million Class A operations, 10 million Class B operations, and free egress. This 277 MB image set fits within the storage allowance if your account's total Standard R2 use stays below 10 GB. No paid storage tier or subscription is required for this dataset within those free allowances.

If the bucket's public URL is not already enabled, open **quranos-mushaf → Settings → Public Development URL → Enable**, confirm by typing `allow`, and verify that Public URL Access shows Allowed. The supplied `r2.dev` URL is rate-limited and intended for development; for production-scale QuranOS traffic, a custom domain is recommended.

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

The original archive, original extracted JPEGs, and existing PDF are not changed or deleted. The source page sequence was spot-checked against printed page numbers 1, 2, 42, 437, and 604. The identity mapping remains provisional until all 604 page footers are verified; do not merge or deploy to production before that full check.

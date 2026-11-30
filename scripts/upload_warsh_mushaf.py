#!/usr/bin/env python3
from __future__ import annotations
import argparse, hashlib, json, os, re, shutil, sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any
import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from dotenv import load_dotenv
from PIL import Image

TOTAL_PAGES = 604
PUBLIC_BASE_DEFAULT = "https://pub-44d2db9552c9462aa7721ad5131b2e49.r2.dev"
ACCOUNT_ID_DEFAULT = "dc416da03e634ac11b89971ac6ce9b62"
BUCKET_DEFAULT = "quranos-mushaf2026"
PAGE_PATTERN = re.compile(r"page-(\d{5})\.jpg$", re.IGNORECASE)

def fail(message: str) -> None:
    raise SystemExit("ERROR: " + message)

def prepare_pages(source: Path, output: Path, public_base: str) -> dict[str, Any]:
    if not source.is_dir():
        fail(f"Source directory does not exist: {source}")
    matches: dict[int, Path] = {}
    for path in list(source.rglob("*.jpg")) + list(source.rglob("*.JPG")):
        match = PAGE_PATTERN.search(path.name)
        if not match:
            continue
        number = int(match.group(1))
        if number in matches:
            fail(f"Duplicate page number {number}: {matches[number]} and {path}")
        matches[number] = path
    expected, actual = set(range(1, TOTAL_PAGES + 1)), set(matches)
    missing, unexpected = sorted(expected - actual), sorted(actual - expected)
    if missing or unexpected or len(matches) != TOTAL_PAGES:
        fail(f"Expected exactly 604 numbered pages; found {len(matches)}. Missing={missing[:20]}, unexpected={unexpected[:20]}")
    pages_dir = output / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)
    manifest_pages = []
    for number in range(1, TOTAL_PAGES + 1):
        source_file = matches[number]
        try:
            with Image.open(source_file) as image:
                if image.format != "JPEG":
                    fail(f"Not a JPEG image: {source_file}")
                width, height = image.size
                image.verify()
        except Exception as exc:
            fail(f"Invalid image {source_file}: {exc}")
        target_name = f"page-{number:03d}.jpg"
        target = pages_dir / target_name
        if not target.exists() or target.stat().st_size != source_file.stat().st_size:
            shutil.copy2(source_file, target)
        if target.stat().st_size != source_file.stat().st_size:
            fail(f"Copy size mismatch for {target_name}")
        manifest_pages.append({
            "page": number, "file": target_name, "key": f"pages/{target_name}",
            "url": f"{public_base.rstrip('/')}/pages/{target_name}",
            "sizeBytes": target.stat().st_size, "width": width, "height": height,
        })
    manifest = {
        "riwayah": "warsh", "route": "al-azraq", "madd_al_badl": "tawassut",
        "totalPages": TOTAL_PAGES,
        "mapping": "provisional identity mapping based on source numbering; visually spot-checked page footers 1, 2, 42, 437, 604; complete verification required before production",
        "pages": manifest_pages,
    }
    output.mkdir(parents=True, exist_ok=True)
    (output / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest

def create_client():
    account_id = os.getenv("R2_ACCOUNT_ID", ACCOUNT_ID_DEFAULT).strip()
    access_key = os.getenv("R2_ACCESS_KEY_ID", "").strip()
    secret_key = os.getenv("R2_SECRET_ACCESS_KEY", "").strip()
    if not all((account_id, access_key, secret_key)):
        fail("Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY in your local .env file.")
    return boto3.client(
        "s3", endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=access_key, aws_secret_access_key=secret_key,
        region_name="auto",
        config=Config(signature_version="s3v4", retries={"max_attempts": 5, "mode": "standard"}, max_pool_connections=8),
    )

def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def upload_one(client, bucket: str, path: Path, key: str) -> dict[str, Any]:
    size = path.stat().st_size
    digest = sha256_file(path)
    try:
        head = client.head_object(Bucket=bucket, Key=key)
        metadata = head.get("Metadata", {})
        if head.get("ContentLength") == size and metadata.get("sha256") == digest:
            return {"key": key, "status": "skipped_existing", "sizeBytes": size, "sha256": digest}
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code", ""))
        status = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
        if code not in {"404", "NoSuchKey", "NotFound"} and status != 404:
            raise
    client.upload_file(str(path), bucket, key, ExtraArgs={
        "ContentType": "image/jpeg" if path.suffix.lower() == ".jpg" else "application/json",
        "CacheControl": "public, max-age=31536000, immutable",
        "Metadata": {"sha256": digest},
    })
    head = client.head_object(Bucket=bucket, Key=key)
    remote_size = int(head.get("ContentLength", -1))
    if remote_size != size:
        raise RuntimeError(f"Size verification failed for {key}: local={size}, remote={remote_size}")
    return {"key": key, "status": "uploaded_verified", "sizeBytes": size, "sha256": digest}

def main() -> int:
    parser = argparse.ArgumentParser(description="Prepare and upload 604 original Warsh Mushaf JPEG pages to Cloudflare R2.")
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--output", type=Path, default=Path("./quranos-mushaf-ready"))
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--prepare-only", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.workers <= 8:
        fail("--workers must be between 1 and 8")
    load_dotenv()
    public_base = os.getenv("R2_PUBLIC_BASE_URL", PUBLIC_BASE_DEFAULT).strip().rstrip("/")
    bucket = os.getenv("R2_BUCKET_NAME", BUCKET_DEFAULT).strip()
    manifest = prepare_pages(args.source, args.output, public_base)
    pages_dir = args.output / "pages"
    report: dict[str, Any] = {
        "totalPages": TOTAL_PAGES,
        "totalBytes": sum(item["sizeBytes"] for item in manifest["pages"]),
        "bucket": bucket, "publicBaseUrl": public_base, "results": [], "errors": [],
    }
    if args.prepare_only:
        report["mode"] = "prepare_only"
        (args.output / "upload-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Prepared {TOTAL_PAGES} unchanged JPEG files. Total bytes: {report['totalBytes']}")
        return 0
    client = create_client()
    failures = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(upload_one, client, bucket, pages_dir / item["file"], item["key"]): item for item in manifest["pages"]}
        for future in as_completed(futures):
            item = futures[future]
            try:
                result = future.result()
                report["results"].append(result)
                print(f"[{len(report['results'])}/{TOTAL_PAGES}] {result['status']}: {result['key']}")
            except Exception as exc:
                failure = {"page": item["page"], "key": item["key"], "error": str(exc)}
                failures.append(failure)
                report["errors"].append(failure)
                print(f"FAILED {item['key']}: {exc}", file=sys.stderr)
    if failures:
        report["manifestUploaded"] = False
        (args.output / "upload-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"{len(failures)} page uploads failed. manifest.json was NOT uploaded.", file=sys.stderr)
        return 1
    manifest_result = upload_one(client, bucket, args.output / "manifest.json", "manifest.json")
    report["manifestUploaded"] = True
    report["manifestResult"] = manifest_result
    report["uploadedOrSkipped"] = len(report["results"])
    (args.output / "upload-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Success: {TOTAL_PAGES} pages verified; manifest uploaded last.")
    print(f"Manifest URL: {public_base}/manifest.json")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())

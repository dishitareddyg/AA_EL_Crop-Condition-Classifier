"""Safe ZIP inspection. Archive members are never extracted to disk by name: they are streamed
into memory one at a time, so path traversal cannot write files and decompression is bounded."""
from __future__ import annotations

import io
import posixpath
import zipfile
from dataclasses import dataclass, field

from PIL import Image

from .config import Settings
from .errors import ApiError

SUPPORTED_EXT = {".jpg", ".jpeg", ".png", ".webp"}
SUPPORTED_FORMATS = {"JPEG", "PNG", "WEBP"}
JUNK_NAMES = {"thumbs.db", "desktop.ini", ".ds_store"}


@dataclass
class ZipInspection:
    images: list[dict] = field(default_factory=list)  # {path, size, width, height}
    total_entries: int = 0
    total_uncompressed_bytes: int = 0
    ignored_non_image: int = 0
    ignored_hidden: int = 0
    ignored_unsupported_ext: int = 0
    invalid_images: list[dict] = field(default_factory=list)  # {path, reason}

    def summary(self) -> dict:
        return {
            "valid_images": len(self.images),
            "invalid_images": len(self.invalid_images),
            "total_entries": self.total_entries,
            "total_uncompressed_bytes": self.total_uncompressed_bytes,
            "ignored": {
                "non_image": self.ignored_non_image,
                "hidden_or_system": self.ignored_hidden,
                "unsupported_image_format": self.ignored_unsupported_ext,
            },
        }


def is_unsafe_path(name: str) -> bool:
    if "\x00" in name:
        return True
    n = name.replace("\\", "/")
    if n.startswith("/") or (len(n) > 1 and n[1] == ":"):
        return True
    return any(part == ".." for part in n.split("/"))


def normalize_path(name: str) -> str:
    return posixpath.normpath(name.replace("\\", "/")).lstrip("/")


def is_hidden(name: str) -> bool:
    parts = [p for p in name.replace("\\", "/").split("/") if p]
    if not parts:
        return True
    if any(p == "__MACOSX" or p.startswith(".") for p in parts):
        return True
    return parts[-1].lower() in JUNK_NAMES


def read_member(zf: zipfile.ZipFile, info: zipfile.ZipInfo, max_bytes: int) -> bytes:
    """Read at most ``max_bytes`` (+1 sentinel) regardless of what the header claims."""
    with zf.open(info) as fh:
        data = fh.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError(f"image exceeds {max_bytes // (1024 * 1024)} MB limit")
    return data


def check_image_header(data: bytes, settings: Settings) -> tuple[int, int]:
    """Header-only validation: returns (width, height) or raises ValueError."""
    try:
        with Image.open(io.BytesIO(data)) as im:
            if im.format not in SUPPORTED_FORMATS:
                raise ValueError(f"unsupported image format {im.format}")
            w, h = im.size
    except (OSError, Image.DecompressionBombError, SyntaxError) as exc:
        raise ValueError(f"not a readable image ({type(exc).__name__})") from exc
    if w * h > settings.max_image_pixels:
        raise ValueError(f"image dimensions {w}x{h} exceed the {settings.max_image_pixels:,}-pixel limit")
    if w < 1 or h < 1:
        raise ValueError("empty image")
    return w, h


def inspect_zip(path, settings: Settings) -> ZipInspection:
    if not zipfile.is_zipfile(path):
        raise ApiError(400, "invalid_zip", "The uploaded file is not a valid ZIP archive.")
    result = ZipInspection()
    max_unc = int(settings.max_uncompressed_mb * 1024 * 1024)
    max_img = int(settings.max_image_mb * 1024 * 1024)
    try:
        zf = zipfile.ZipFile(path)
    except zipfile.BadZipFile as exc:
        raise ApiError(400, "invalid_zip", f"Corrupted ZIP archive: {exc}") from exc
    with zf:
        infos = zf.infolist()
        if len(infos) > settings.max_zip_entries:
            raise ApiError(413, "too_many_entries",
                           f"Archive has {len(infos):,} entries; the limit is {settings.max_zip_entries:,}.")
        result.total_entries = len(infos)
        total = 0
        for info in infos:
            if is_unsafe_path(info.filename):
                raise ApiError(400, "unsafe_path",
                               "Archive contains an unsafe path (absolute or '..' traversal) and was rejected.",
                               {"entry": info.filename[:200]})
            if info.is_dir():
                continue
            total += info.file_size
            if total > max_unc:
                raise ApiError(413, "archive_too_large",
                               f"Decompressed size exceeds the {settings.max_uncompressed_mb:.0f} MB limit.")
            if info.compress_size > 0 and info.file_size / info.compress_size > settings.max_compression_ratio \
                    and info.file_size > 5 * 1024 * 1024:
                raise ApiError(400, "suspicious_compression",
                               "Archive contains an entry with an abnormal compression ratio (possible ZIP bomb).",
                               {"entry": info.filename[:200]})
        result.total_uncompressed_bytes = total

        for info in infos:
            if info.is_dir():
                continue
            name = info.filename
            if is_hidden(name):
                result.ignored_hidden += 1
                continue
            ext = posixpath.splitext(name)[1].lower()
            if ext not in SUPPORTED_EXT:
                if ext in {".gif", ".bmp", ".tif", ".tiff", ".heic", ".heif", ".avif", ".svg"}:
                    result.ignored_unsupported_ext += 1
                else:
                    result.ignored_non_image += 1
                continue
            norm = normalize_path(name)
            if info.flag_bits & 0x1:
                result.invalid_images.append({"path": norm, "reason": "encrypted entry"})
                continue
            try:
                data = read_member(zf, info, max_img)
                w, h = check_image_header(data, settings)
            except (ValueError, zipfile.BadZipFile, RuntimeError, NotImplementedError) as exc:
                result.invalid_images.append({"path": norm, "reason": str(exc)})
                continue
            result.images.append({"path": norm, "zip_name": name, "size": len(data), "width": w, "height": h})
            if len(result.images) > settings.max_images_per_batch:
                raise ApiError(413, "too_many_images",
                               f"Archive has more than {settings.max_images_per_batch:,} images (the configured limit).")
    return result

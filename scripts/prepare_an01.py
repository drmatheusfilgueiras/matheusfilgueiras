#!/usr/bin/env python3
"""Verify the supplied AN01 ZIPs and stage their unmodified STL files for static hosting."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import zipfile

ARCHES = {
    "AN01-SUPERIOR": ("AN01-SUPERIOR_ORIGO_publicacao.zip", "V01", (1, 2)),
    "AN01-INFERIOR": ("AN01-INFERIOR_ORIGO_publicacao.zip", "V02", (3, 4)),
}
ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "data" / "AN01_ORIGO_manifest.json"


def sha256(stream):
    digest = hashlib.sha256()
    size = 0
    while chunk := stream.read(1024 * 1024):
        digest.update(chunk)
        size += len(chunk)
    return digest.hexdigest(), size


def inspect(packages):
    archives = {}
    components = {}
    for code, (filename, version, quadrants) in ARCHES.items():
        path = packages / filename
        if not path.is_file():
            raise FileNotFoundError(path)
        with path.open("rb") as stream:
            archive_hash, archive_size = sha256(stream)
        expected = {f"origo-assets/v1/{code}/{q*10+t}.stl" for q in quadrants for t in range(1, 9)}
        with zipfile.ZipFile(path) as archive:
            names = set(archive.namelist())
            if names != expected | {"README-AN01.json"} or len(names) != len(archive.namelist()):
                raise ValueError(f"Unexpected or duplicate ZIP members: {filename}")
            readme = json.loads(archive.read("README-AN01.json"))
            if readme.get("collection") != code or readme.get("version") != version or readme.get("geometryModified") is not False:
                raise ValueError(f"Inconsistent collection metadata: {filename}")
            if set(readme.get("teeth", [])) != {q*10+t for q in quadrants for t in range(1, 9)}:
                raise ValueError(f"Inconsistent FDI list: {filename}")
            for name in sorted(expected):
                tooth = int(Path(name).stem)
                info = archive.getinfo(name)
                with archive.open(info) as stream:
                    head = stream.read(84)
                    if len(head) != 84:
                        raise ValueError(f"Invalid STL header: {name}")
                    triangles = int.from_bytes(head[80:84], "little")
                    if info.file_size != 84 + 50 * triangles:
                        raise ValueError(f"Invalid binary STL length: {name}")
                with archive.open(info) as stream:
                    digest, size = sha256(stream)
                components[f"{code.lower()}-{tooth}"] = {
                    "id": f"{code.lower()}-{tooth}", "tooth": tooth, "name": f"Elemento {tooth}",
                    "arch": "superior" if code.endswith("SUPERIOR") else "inferior",
                    "version": version, "sourceName": f"{tooth}.stl", "format": "STL",
                    "size": size, "sha256": digest, "url": "/" + name,
                    "archive": filename, "archiveMember": name,
                }
        archives[code] = {"name": filename, "size": archive_size, "sha256": archive_hash}
    return {"schemaVersion": 1, "collections": archives, "components": components}


def stage(packages, output, manifest, release_tag):
    base = output / "origo-assets" / "v1"
    if any((base / code).exists() for code in ARCHES):
        raise FileExistsError("AN01 output already exists; choose a clean build directory")
    for code, (filename, _, _) in ARCHES.items():
        with zipfile.ZipFile(packages / filename) as archive:
            for component in manifest["components"].values():
                if component["archive"] != filename:
                    continue
                target = output / component["archiveMember"]
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(component["archiveMember"]) as source, target.open("wb") as dest:
                    shutil.copyfileobj(source, dest, 1024 * 1024)
    catalog_path = base / "catalog.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8")) if catalog_path.exists() else {
        "schemaVersion": 1, "catalogVersion": "1.0", "publicationStatus": "published",
        "products": [], "components": {},
    }
    for code, (_, version, _) in ARCHES.items():
        superior = code.endswith("SUPERIOR")
        product = {
            "id": code, "code": code, "version": version,
            "name": "Anatomia individual — dentes superiores" if superior else "Anatomia individual — dentes inferiores",
            "slug": "dentes-superiores-individuais" if superior else "dentes-inferiores-individuais",
            "arch": "superior" if superior else "inferior",
            "specialty": "Anatomia Dentária", "family": "Dentes individuais", "category": "Dentes individuais",
            "assetsPending": False, "previewUrl": None,
            "components": [key for key in manifest["components"] if key.startswith(code.lower() + "-")],
        }
        if release_tag:
            product["archiveUrl"] = ("https://github.com/drmatheusfilgueiras/matheusfilgueiras/releases/download/"
                                     + release_tag + "/" + manifest["collections"][code]["name"])
        catalog["products"] = [item for item in catalog["products"] if item["id"] != code] + [product]
    catalog["components"].update(manifest["components"])
    catalog_path.parent.mkdir(parents=True, exist_ok=True)
    catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--packages", type=Path, required=True)
    parser.add_argument("--write-manifest", action="store_true")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--release-tag")
    args = parser.parse_args()
    actual = inspect(args.packages)
    if args.write_manifest:
        MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        MANIFEST.write_text(json.dumps(actual, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    elif not MANIFEST.exists() or json.loads(MANIFEST.read_text(encoding="utf-8")) != actual:
        raise ValueError("AN01 files differ from the committed manifest")
    if args.output:
        stage(args.packages, args.output, actual, args.release_tag)
    print(f"Verified {len(actual['components'])} original STL files in two collections")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Prepare ORIGO's immutable v1 asset tree from the three official ZIP packages.

Usage:
  python scripts/install_origo_assets.py --packages /path/to/packages --output public
  python scripts/install_origo_assets.py --packages /path/to/packages --output public --publish --license-approved

The default is a *private/prepublication* staging catalog. The optional
publication gate requires the complete original files and explicit confirmation
that the rights, scientific attribution and license have been reviewed.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import sys
import tempfile
import zipfile

ZIPS = (
    "ORIGO_3D_CATALOGO_E_PREVIAS.zip",
    "ORIGO_3D_AN02-04_STL_ORIGINAIS.zip",
    "ORIGO_3D_AN02-05_STL_ORIGINAIS.zip",
)
PREFIX = "origo-assets/v1/"
MAX_MEMBER = 200 * 1024 * 1024
CHUNK = 1024 * 1024


def validate_path(raw):
    path = PurePosixPath(raw)
    if path.is_absolute() or ".." in path.parts or not raw.startswith(PREFIX):
        raise ValueError("Nome inseguro ou caminho inesperado: " + raw)
    if not raw.endswith((".stl", ".glb", ".png", ".json")):
        raise ValueError("Tipo de arquivo não permitido: " + raw)
    return path


def unpack(packages, destination):
    destination.mkdir(parents=True, exist_ok=True)
    written = set()
    for archive_name in ZIPS:
        archive = packages / archive_name
        if not archive.is_file():
            raise FileNotFoundError("Pacote ausente: " + str(archive))
        with zipfile.ZipFile(archive) as z:
            for member in z.infolist():
                if member.is_dir():
                    continue
                path = validate_path(member.filename)
                if member.file_size > MAX_MEMBER:
                    raise ValueError("Arquivo excede 200 MB: " + str(path))
                if path in written:
                    raise ValueError("Arquivo duplicado entre ZIPs: " + str(path))
                written.add(path)
                target = destination.joinpath(*path.parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                with z.open(member) as src, target.open("wb") as out:
                    shutil.copyfileobj(src, out, CHUNK)
    return written


def digest(path):
    sha = hashlib.sha256()
    count = 0
    with path.open("rb") as handle:
        while chunk := handle.read(CHUNK):
            sha.update(chunk)
            count += len(chunk)
    return sha.hexdigest(), count


def verify_and_prepare(root, publish=False):
    base = root / PREFIX
    catalog_path = base / "catalog.json"
    with catalog_path.open(encoding="utf-8") as handle:
        catalog = json.load(handle)
    if catalog.get("schemaVersion") != 1 or len(catalog.get("products", [])) != 2:
        raise ValueError("Catálogo incompatível com a primeira versão do ORIGO.")
    if len(catalog.get("components", {})) != 34:
        raise ValueError("Esperados exatamente 34 componentes STL.")

    checked = []
    for product in catalog["products"]:
        ids = product.get("components", [])
        if len(ids) != 17 or len(set(ids)) != 17:
            raise ValueError("Produto sem os 17 componentes únicos: " + product["code"])
        path = root / product["visualizationUrl"].lstrip("/")
        if not path.is_file():
            raise FileNotFoundError("Prévia 3D ausente: " + str(path))
        sha, size = digest(path)
        if sha != product.get("visualizationSha256") or size != product.get("visualizationBytes"):
            raise ValueError("Prévia 3D não confere: " + product["code"])
        preview = root / product["previewUrl"].lstrip("/")
        if not preview.is_file():
            raise FileNotFoundError("Imagem oficial ausente: " + str(preview))
        preview_sha, preview_size = digest(preview)
        if (preview_sha != product.get("previewSha256") or preview_size != product.get("previewBytes"):
            raise ValueError("Imagem oficial não confere: " + product["code"])
        checked.extend((str(path.relative_to(root)), str(preview.relative_to(root))))
        for component_id in ids:
            component = catalog["components"].get(component_id)
            if not component:
                raise ValueError("Componente ausente do catálogo: " + component_id)
            asset = root / component["url"].lstrip("/")
            if not asset.is_file():
                raise FileNotFoundError("STL original ausente: " + str(asset))
            actual_sha, actual_size = digest(asset)
            expected_size = component.get("size", component.get("sizeBytes"))
            if actual_sha != component["sha256"] or actual_size != expected_size:
                raise ValueError("STL original falhou na integridade: " + component_id)
            checked.append(str(asset.relative_to(root)))

    if len(set(checked)) != 38:
        raise ValueError("Esperados 34 STL, 2 GLB e 2 PNG distintos.")
    if publish:
        # A CLI flag must never silently replace the missing legal metadata.
        # The official manifest currently has no license or validation record.
        if not catalog.get("license"):
            raise ValueError("A licença do acervo não foi definida no catálogo. Publicação bloqueada.")
        if not all(component.get("provenance") for component in catalog["components"].values()):
            raise ValueError("Há componentes sem procedência registrada.")
        # Publication is only allowed on explicit approval and verified assets.
        catalog["publicationStatus"] = "published"
    else:
        catalog["publicationStatus"] = "pending-review"
    catalog_path.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"products": 2, "stl": 34, "glb": 2, "png": 2,
            "status": catalog["publicationStatus"], "files": len(checked) + 1}


def main():
    parser = argparse.ArgumentParser(description="ORIGO 3D — instalador de acervo oficial")
    parser.add_argument("--packages", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("public"))
    parser.add_argument("--publish", action="store_true",
                        help="Ativa os produtos somente após os arquivos serem validados")
    parser.add_argument("--license-approved", action="store_true",
                        help="Confirma revisão dos direitos, licença e atribuição científica")
    args = parser.parse_args()
    if args.publish and not args.license_approved:
        parser.error("--publish exige --license-approved. Não publicar sem autorização.")
    if args.publish and os.environ.get("ORIGO_PUBLICATION_APPROVED") != "YES":
        parser.error("Para publicar, defina ORIGO_PUBLICATION_APPROVED=YES explicitamente.")
    with tempfile.TemporaryDirectory(prefix="origo-verify-") as folder:
        staging = Path(folder)
        unpack(args.packages, staging)
        info = verify_and_prepare(staging, publish=args.publish)
        destination = args.output / PREFIX
        if destination.exists():
            raise FileExistsError("A pasta de destino já existe. Preserve as versões antigas: " + str(destination))
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(staging / PREFIX), str(destination))
    print(json.dumps({"destination": str(destination), **info}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, FileNotFoundError, FileExistsError, zipfile.BadZipFile) as error:
        print("Falha na instalação ORIGO: " + str(error), file=sys.stderr)
        sys.exit(1)

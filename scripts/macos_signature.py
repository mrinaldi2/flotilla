#!/usr/bin/env python3
"""Reject macOS app signatures Gatekeeper reports as a damaged download.

The Rust linker ad-hoc-signs the Mach-O (`flags=adhoc,linker-signed`) and
Tauri writes `CSResourcesFileMapped` into Info.plist. Without a bundle seal
there is no `Contents/_CodeSignature/CodeResources`, `codesign --verify`
reports that resources are required but absent, and macOS shows
"Flotilla.app is damaged and can't be opened". A release must be either a
sealed ad-hoc signature (no hardened runtime) or a Developer ID signature
with the hardened runtime.
"""

import argparse
import pathlib
import subprocess
import sys

SEALED = "Sealed Resources version="


def signature_flags(report):
    """Every `flags=0x…(name,name)` token in a `codesign -dv` report."""
    found = set()
    marker = "flags=0x"
    start = 0
    while True:
        at = report.find(marker, start)
        if at < 0:
            return found
        open_paren = report.find("(", at)
        close_paren = report.find(")", open_paren + 1) if open_paren >= 0 else -1
        if open_paren < 0 or close_paren < 0:
            raise ValueError("codesign report has a flags field with no names")
        for name in report[open_paren + 1 : close_paren].split(","):
            name = name.strip()
            if name:
                found.add(name)
        start = close_paren + 1


def check_report(report, mode):
    """Raise ValueError when `report` is not an acceptable `mode` signature."""
    if mode not in ("adhoc", "developer-id"):
        raise ValueError("mode must be adhoc or developer-id")
    if SEALED not in report:
        raise ValueError(
            "bundle has no sealed resources; Gatekeeper reports that as a damaged app"
        )
    found = signature_flags(report)
    if not found:
        raise ValueError("codesign report has no signature flags")
    if mode == "adhoc":
        if "Signature=adhoc" not in report:
            raise ValueError("expected an ad-hoc signature")
        if found != {"adhoc"}:
            raise ValueError(
                "ad-hoc bundle must be sealed without the hardened runtime, found "
                + ",".join(sorted(found))
            )
        return
    if "Authority=Developer ID Application:" not in report:
        raise ValueError("expected a Developer ID Application signature")
    if "runtime" not in found or "adhoc" in found or "linker-signed" in found:
        raise ValueError(
            "Developer ID signature must use the hardened runtime and no ad-hoc flag, found "
            + ",".join(sorted(found))
        )


def check_app(app, mode):
    """Verify `app` on disk with codesign, then check the signature report."""
    bundle = pathlib.Path(app)
    seal = bundle / "Contents" / "_CodeSignature" / "CodeResources"
    if not seal.is_file():
        raise ValueError(
            str(bundle)
            + " has no CodeResources seal. Gatekeeper reports an unsealed "
            + "linker-signed app as damaged."
        )
    verified = subprocess.run(
        ["codesign", "--verify", "--deep", "--strict", "--verbose=2", str(bundle)],
        check=False,
        capture_output=True,
        text=True,
    )
    if verified.returncode != 0:
        raise ValueError(
            "codesign --verify failed:\n" + verified.stdout + verified.stderr
        )
    details = subprocess.run(
        ["codesign", "-dv", "--verbose=4", str(bundle)],
        check=False,
        capture_output=True,
        text=True,
    )
    if details.returncode != 0:
        raise ValueError("codesign -dv failed:\n" + details.stdout + details.stderr)
    check_report(details.stdout + details.stderr, mode)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", required=True, choices=["adhoc", "developer-id"])
    parser.add_argument("--app", required=True, type=pathlib.Path)
    args = parser.parse_args()
    try:
        check_app(args.app, args.mode)
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    print("macOS signature verified (" + args.mode + ").")
    return 0


if __name__ == "__main__":
    sys.exit(main())

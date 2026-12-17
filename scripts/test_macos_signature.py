"""The release signature check rejects the unsealed linker signature."""

import pathlib
import tempfile
import unittest

import macos_signature


LINKER_SIGNED = """
Executable=/Applications/Flotilla.app/Contents/MacOS/flotilla-desktop
Identifier=flotilla-desktop
Format=app bundle with Mach-O thin (arm64)
CodeDirectory v=20400 size=245 flags=0x20002(adhoc,linker-signed) hashes=2+0 location=embedded
Signature=adhoc
Info.plist=not bound
TeamIdentifier=not set
Sealed Resources=none
Internal requirements=none
"""

SEALED_ADHOC = """
Executable=/Applications/Flotilla.app/Contents/MacOS/flotilla-desktop
Identifier=com.manuelrinaldi.flotilla
Format=app bundle with Mach-O thin (arm64)
CodeDirectory v=20400 size=868 flags=0x2(adhoc) hashes=19+3 location=embedded
Signature=adhoc
Info.plist entries=22
TeamIdentifier=not set
Sealed Resources version=2 rules=13 files=8
Internal requirements count=0 size=12
"""

DEVELOPER_ID = """
Executable=/Applications/Flotilla.app/Contents/MacOS/flotilla-desktop
Identifier=com.manuelrinaldi.flotilla
Format=app bundle with Mach-O thin (arm64)
CodeDirectory v=20500 size=910 flags=0x10000(runtime) hashes=20+3 location=embedded
Signature size=9040
Authority=Developer ID Application: Example (TEAMID1234)
Authority=Developer ID Certification Authority
Authority=Apple Root CA
TeamIdentifier=TEAMID1234
Sealed Resources version=2 rules=13 files=8
"""


class MacosSignatureChecks(unittest.TestCase):
    def test_linker_signed_bundle_is_the_damaged_app(self):
        with self.assertRaisesRegex(ValueError, "no sealed resources"):
            macos_signature.check_report(LINKER_SIGNED, "adhoc")

    def test_sealed_adhoc_signature_is_accepted(self):
        macos_signature.check_report(SEALED_ADHOC, "adhoc")

    def test_hardened_adhoc_signature_is_rejected(self):
        report = SEALED_ADHOC.replace("flags=0x2(adhoc)", "flags=0x10002(adhoc,runtime)")
        with self.assertRaisesRegex(ValueError, "hardened runtime"):
            macos_signature.check_report(report, "adhoc")

    def test_developer_id_signature_is_accepted(self):
        macos_signature.check_report(DEVELOPER_ID, "developer-id")

    def test_adhoc_report_is_not_a_developer_id_signature(self):
        with self.assertRaisesRegex(ValueError, "Developer ID"):
            macos_signature.check_report(SEALED_ADHOC, "developer-id")

    def test_developer_id_without_hardened_runtime_is_rejected(self):
        report = DEVELOPER_ID.replace("flags=0x10000(runtime)", "flags=0x0(none)")
        with self.assertRaisesRegex(ValueError, "hardened runtime"):
            macos_signature.check_report(report, "developer-id")

    def test_missing_seal_fails_before_codesign(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = pathlib.Path(tmp) / "Flotilla.app"
            (app / "Contents" / "MacOS").mkdir(parents=True)
            with self.assertRaisesRegex(ValueError, "no CodeResources seal"):
                macos_signature.check_app(app, "adhoc")


if __name__ == "__main__":
    unittest.main()

"""Check source, target membership, and refusal of stale or mixed mobile assets."""
import hashlib
import importlib.util
import plistlib
from pathlib import Path
from shutil import copyfile
import sys
from tempfile import TemporaryDirectory
import unittest

IOS = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("prepare", IOS / "prepare_device.py")
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)
UI = IOS / "public-ui"
project = Path(sys.argv.pop(1)).resolve()


class IPhoneExport(unittest.TestCase):
    def test_current_version_and_offline_target(self):
        info = plistlib.loads((project / "Info.plist").read_bytes())
        self.assertEqual(info["CFBundleShortVersionString"], "2.0.0")
        self.assertEqual(info["CFBundleVersion"], "20010")
        self.assertNotIn("NSAppTransportSecurity", info)
        self.assertEqual(info["CFBundleIdentifier"], "$(PRODUCT_BUNDLE_IDENTIFIER)")
        pbx = plistlib.loads((project / "Magua.xcodeproj/project.pbxproj").read_bytes())
        objects = pbx["objects"]
        targets = [objects[t] for t in objects[pbx["rootObject"]]["targets"]]
        self.assertEqual([t["name"] for t in targets], ["Magua"])
        phases = {objects[ref]["isa"]: objects[ref]["files"] for ref in targets[0]["buildPhases"]}
        def paths(phase):
            return {objects[objects[f]["fileRef"]]["path"] for f in phases[phase]}
        self.assertEqual(paths("PBXResourcesBuildPhase"), {"web", "Assets.xcassets"})
        self.assertEqual(paths("PBXSourcesBuildPhase"), set(prepare.SWIFT))
        for item in objects.values():
            if item["isa"] != "XCBuildConfiguration":
                continue
            settings = item["buildSettings"]
            self.assertNotIn("DEVELOPMENT_TEAM", settings)
            self.assertNotIn("SWIFT_ACTIVE_COMPILATION_CONDITIONS", settings)
            self.assertEqual(settings.get("CODE_SIGN_STYLE","Automatic"), "Automatic")
            self.assertEqual(settings.get("IPHONEOS_DEPLOYMENT_TARGET","16.0"), "16.0")

    def test_no_lab_in_app_resources(self):
        web = project / "web"
        self.assertEqual({p.name for p in web.iterdir()}, set(prepare.COMMON) |
                         {"index.html","bridge.js","iphone.js","docx.js","fflate-LICENSE.txt"})
        for file in web.iterdir():
            if file.suffix not in {".js",".html",".css"}:
                continue
            data = file.read_text(encoding="utf-8")
            for marker in ["MAGUA_LAB_PORT", "maguaLab", "fixture-only", "simulator-only-20010",
                           "127.0.0.1", "10.0.2.2", "sync.maguanovel.com", "window.MaguaAccount="]:
                self.assertNotIn(marker, data, f"{file.name} contains a test or network resource")
        self.assertTrue((project / "SimulatorAccount.swift").read_text(encoding="utf-8").startswith(
            "#if MAGUA_SYNC_LAB && targetEnvironment(simulator)"))
        html = (web / "index.html").read_text(encoding="utf-8")
        order = [html.index('src="'+n+'.js"') for n in ("book","bridge","friends","docx","iphone","app")]
        self.assertEqual(sorted(order),order)
        self.assertIn("default-src 'none'",html)

    def test_reproducible_export_and_no_overwrite(self):
        def fingerprints(root):
            return {f.relative_to(root):hashlib.sha256(f.read_bytes()).hexdigest() for f in root.rglob("*") if f.is_file()}
        with TemporaryDirectory() as scratch:
            other = Path(scratch) / "fresh"
            prepare.prepare(other, UI)
            expected = fingerprints(project)
            self.assertEqual(fingerprints(other), expected)
            with self.assertRaises(FileExistsError):
                prepare.prepare(other, UI)
            self.assertEqual(fingerprints(other), expected)

    def test_reject_outdated_ui_and_simulator_client(self):
        with TemporaryDirectory() as scratch:
            temp = Path(scratch)
            for file in UI.iterdir():
                copyfile(file,temp/file.name)
            for source in [prepare.APPLE / "friends.js", IOS / "lab/client.js"]:
                copyfile(source,temp/"friends.js")
                with self.assertRaises(ValueError):
                    prepare.prepare(temp/"wrong",temp)
                self.assertFalse((temp/"wrong").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)

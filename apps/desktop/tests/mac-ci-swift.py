"""Check Release arguments without compiling, signing or publishing anything."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

source = Path(__file__).resolve().parents[3] / "packages/computer-use/cua-macos/native/build_app.py"
spec = spec_from_file_location("mac_helper_under_test", source)
helper = module_from_spec(spec)
spec.loader.exec_module(helper)


class ReleasePlan(unittest.TestCase):
    def test_same_swift_invocation_and_fail_closed(self):
        for cpu in ("arm64", "x86_64"):
            with self.subTest(cpu=cpu), tempfile.TemporaryDirectory() as work:
                scratch = Path(work) / "swift cache"
                args = [str(source), "--scratch-path", str(scratch), "--arch", cpu,
                        "--output-directory", str(Path(work) / "helper")]
                # platform.machine() can itself spawn a Windows version query. Keep it
                # independent of the fake Swift process, even on a cold Python interpreter.
                with patch.object(helper.platform, "machine", return_value=cpu), \
                        patch.object(helper, "publish") as publish, patch.object(subprocess, "run") as run:
                    with patch.object(sys, "argv", args + ["--swift-only"]):
                        helper.main()
                    invocation = run.call_args
                    self.assertEqual(run.call_count, 1)
                    publish.assert_not_called()
                    self.assertEqual(invocation.args[0], [
                        "/usr/bin/xcrun", "swift", "build", "--package-path", str(source.parent),
                        "--scratch-path", str(scratch), "--configuration", "release",
                        "--product", "dsh-cua-native", "--arch", cpu])
                    self.assertEqual(invocation.kwargs, {"check": True})
                    run.reset_mock()
                    with patch.object(sys, "argv", args), patch("builtins.print"):
                        helper.main()
                    self.assertEqual(run.call_args_list[0], invocation)
                    self.assertEqual(run.call_count, 2)
                    publish.assert_called_once()
                    publish.reset_mock()
                    run.reset_mock()
                    run.side_effect = subprocess.CalledProcessError(1, "swift")
                    with patch.object(sys, "argv", args + ["--swift-only"]):
                        with self.assertRaises(subprocess.CalledProcessError):
                            helper.main()
                    run.assert_called_once()
                    publish.assert_not_called()


if __name__ == "__main__":
    unittest.main()

"""Publication regressions use mocked registry responses and never publish crates."""
import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch, Mock
import urllib.error

spec = importlib.util.spec_from_file_location(
    "publish_crates", Path(__file__).resolve().parents[1] / "scripts/publish_crates.py"
)
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


class PublicationTests(unittest.TestCase):
    def test_partial_publication_skips_core_and_publishes_cli(self):
        with patch.object(publisher, "is_published", side_effect=[True, False, False, True]), \
             patch.object(publisher.subprocess, "run", return_value=Mock(returncode=0)) as run, \
             patch.object(publisher.time, "sleep") as sleep:
            publisher.publish("nodewipe-core", "1.0.3")
            publisher.publish("nodewipe", "1.0.3")
            run.assert_called_once_with(["cargo", "publish", "--locked", "--package", "nodewipe"])
            sleep.assert_called_once_with(5)

    def test_registry_failure_prevents_publish(self):
        with patch.object(publisher, "is_published", side_effect=OSError("offline")), \
             patch.object(publisher.subprocess, "run") as run:
            with self.assertRaises(OSError):
                publisher.publish("nodewipe-core", "1.0.3")
            run.assert_not_called()

    def test_concurrent_publish_is_accepted(self):
        with patch.object(publisher, "is_published", side_effect=[False, True]), \
             patch.object(publisher.subprocess, "run", return_value=Mock(returncode=1)):
            publisher.publish("nodewipe-core", "1.0.3")

    def test_publish_failure_does_not_wait_or_continue(self):
        with patch.object(publisher, "is_published", return_value=False), \
             patch.object(publisher.subprocess, "run", return_value=Mock(returncode=1)), \
             patch.object(publisher.time, "sleep") as sleep:
            with self.assertRaisesRegex(RuntimeError, "cargo publish failed"):
                publisher.publish("nodewipe-core", "1.0.3")
            sleep.assert_not_called()

    def test_visibility_timeout_is_bounded(self):
        with patch.object(publisher, "is_published", return_value=False), \
             patch.object(publisher.subprocess, "run", return_value=Mock(returncode=0)), \
             patch.object(publisher.time, "sleep") as sleep:
            with self.assertRaisesRegex(RuntimeError, "retry later"):
                publisher.publish("nodewipe-core", "1.0.3")
            self.assertEqual(sleep.call_count, 11)

    def test_registry_version_and_yanked_status_are_checked(self):
        for number, yanked in [("1.0.3", False), ("1.0.2", False), ("1.0.3", True)]:
            response = io.StringIO(json.dumps({"version": {"num": number, "yanked": yanked}}))
            with self.subTest(number=number, yanked=yanked), \
                 patch.object(publisher.urllib.request, "urlopen", return_value=response):
                if number == "1.0.3" and not yanked:
                    self.assertTrue(publisher.is_published("nodewipe", "1.0.3"))
                else:
                    with self.assertRaises(RuntimeError):
                        publisher.is_published("nodewipe", "1.0.3")

    def test_only_missing_version_is_treated_as_unpublished(self):
        for code in (403, 404, 429, 500):
            error = urllib.error.HTTPError("https://crates.io", code, "error", {}, None)
            with self.subTest(code=code), \
                 patch.object(publisher.urllib.request, "urlopen", side_effect=error):
                if code == 404:
                    self.assertFalse(publisher.is_published("nodewipe", "1.0.3"))
                else:
                    with self.assertRaises(urllib.error.HTTPError):
                        publisher.is_published("nodewipe", "1.0.3")


if __name__ == "__main__":
    unittest.main()

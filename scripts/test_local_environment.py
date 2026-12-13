"""Offline tests of local launch guards; no credentials or network required."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("local_dev", Path(__file__).with_name("local-dev.py"))
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)

class EnvironmentGuards(unittest.TestCase):
    def check_env(self, component, values):
        with patch.object(Path,"is_file",return_value=True), patch.object(local,"dotenv_values",return_value=values):
            return local.child_environment(component)

    def test_backend_hosted_target_rejected(self):
        with self.assertRaises((ValueError,AssertionError)):
            self.check_env("backend",{"SUPABASE_URL":"https://hosted.example.invalid"})

    def test_backend_nonstandard_port_rejected(self):
        with self.assertRaises(AssertionError):
            self.check_env("backend",{"SUPABASE_URL":"http://127.0.0.1:5432"})

    def test_mobile_external_host_rejected(self):
        with self.assertRaises(AssertionError):
            self.check_env("mobile",{"EXPO_PUBLIC_SUPABASE_URL":"http://8.8.8.8:54321"})

    def test_frontend_hosted_backend_rejected(self):
        with self.assertRaises(AssertionError):
            self.check_env("web",{"VITE_SUPABASE_URL":"http://127.0.0.1:54321","VITE_BACKEND_API_URL":"https://cloud.example.invalid/api"})

    def test_frontend_wrong_backend_port_rejected(self):
        with self.assertRaises(AssertionError):
            self.check_env("web",{"VITE_SUPABASE_URL":"http://127.0.0.1:54321","VITE_BACKEND_API_URL":"http://127.0.0.1:443/api"})

    def test_mobile_emulator_targets_accepted(self):
        result = self.check_env("mobile",{"EXPO_PUBLIC_SUPABASE_URL":"http://10.0.2.2:54321","EXPO_PUBLIC_BACKEND_URL":"http://10.0.2.2:8000/api"})
        self.assertEqual(result["EXPO_OFFLINE"],"1")

    def test_explicit_local_values_override_inherited_cloud(self):
        with patch.dict(local.os.environ,{"VITE_SUPABASE_URL":"https://cloud.example.invalid","VITE_BACKEND_API_URL":"https://cloud.example.invalid/api"}):
            result=self.check_env("web",{"VITE_SUPABASE_URL":"http://127.0.0.1:54321","VITE_BACKEND_API_URL":"http://127.0.0.1:8000/api"})
        self.assertEqual(result["VITE_SUPABASE_URL"],"http://127.0.0.1:54321")

if __name__=="__main__":
    unittest.main()

import unittest
from unittest.mock import patch

from worker import SessionState, boolean, integer, proxy_settings


class WorkerConfigurationTest(unittest.TestCase):
    def test_proxy_parsing_keeps_credentials_out_of_server_url(self) -> None:
        self.assertEqual(
            proxy_settings("http://user:p%40ss@example.com:8080"),
            {
                "server": "http://example.com:8080",
                "username": "user",
                "password": "p@ss",
            },
        )

    def test_invalid_proxy_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            proxy_settings("example.com:8080")

    @patch.dict("os.environ", {"VALUE": "999"})
    def test_integer_is_bounded(self) -> None:
        self.assertEqual(integer("VALUE", 5, 1, 100), 100)

    @patch.dict("os.environ", {"ENABLED": "true"})
    def test_boolean(self) -> None:
        self.assertTrue(boolean("ENABLED", False))


class SessionStateTest(unittest.TestCase):
    def test_public_state_never_contains_token(self) -> None:
        state = SessionState()
        state.update(status="healthy", token="a-sensitive-token", expires_at=None)
        self.assertNotIn("msToken", state.public())
        self.assertEqual(state.private()["msToken"], "a-sensitive-token")


if __name__ == "__main__":
    unittest.main()

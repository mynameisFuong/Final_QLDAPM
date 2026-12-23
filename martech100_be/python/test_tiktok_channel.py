import unittest
from unittest.mock import AsyncMock, patch

import httpx
import tiktok_channel as channel


class PublicChannelTests(unittest.IsolatedAsyncioTestCase):
    async def read(self, responses, browser=None, total=3, private=False):
        profile = {"userInfo": {
            "user": {"uniqueId": "creator", "secUid": "uid", "privateAccount": private},
            "stats": {"videoCount": total},
        }}
        with (
            patch.object(channel, "public_profile_page", return_value=profile),
            patch.object(channel, "public_browser_page", return_value=browser or {}),
            patch.object(channel, "public_posts_page", side_effect=responses) as fetch,
            patch.object(channel.asyncio, "sleep", new_callable=AsyncMock),
        ):
            result = await channel.collect("creator", 100)
        return result, fetch.await_count

    async def test_story_does_not_mask_empty_posts(self):
        result, calls = await self.read(
            [[], [{"id": str(i)} for i in range(3)]], {"stories": [{"id": "42"}]}
        )
        self.assertEqual(calls, 2)
        self.assertEqual(len(result["videos"]), 4)
        self.assertTrue(result["postSyncComplete"])
        self.assertFalse(result["warnings"])

    async def test_transient_failure_is_bounded(self):
        result, calls = await self.read([httpx.ReadTimeout("timeout"), []])
        self.assertEqual(calls, 2)
        self.assertFalse(result["postSyncComplete"])
        self.assertTrue(result["warnings"])
        self.assertNotIn("proxy", result["warnings"][0])

    async def test_merge_posts_only_for_same_creator(self):
        result, calls = await self.read([[{"id": "1"}]], {"posts": [
            {"id": "1"}, {"id": "2"}, {"id": "3", "author": {"uniqueId": "other"}},
        ]})
        self.assertEqual(calls, 1)
        self.assertEqual([v["id"] for v in result["videos"]], ["1", "2"])

    async def test_no_retry_for_empty_or_restricted_feed(self):
        for total, private in [(0, False), (3, True)]:
            _, calls = await self.read([[]], total=total, private=private)
            self.assertEqual(calls, 1)
        response = httpx.Response(429, request=httpx.Request("GET", "https://example.org"))
        _, calls = await self.read([httpx.HTTPStatusError(
            "rate limited", request=response.request, response=response,
        )])
        self.assertEqual(calls, 1)

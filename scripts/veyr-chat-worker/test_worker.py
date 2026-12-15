#!/usr/bin/env python3
import unittest

import worker


class DetachedWorkerPureTests(unittest.TestCase):
    def test_strip_internal_markup_preserves_code_fences(self):
        source = (
            "正文\n"
            "<veyr:feeling>内部</veyr:feeling>\n"
            "~~~txt\n<veyr:feeling>代码里的字面量</veyr:feeling>\n~~~\n"
            "<think>隐藏推理</think>\n"
            "结尾 ⟦VA:e=warm⟧"
        )
        visible = worker.strip_internal_markup(source)
        self.assertNotIn("内部</veyr:feeling>", visible.split("~~~txt", 1)[0])
        self.assertIn("<veyr:feeling>代码里的字面量</veyr:feeling>", visible)
        self.assertNotIn("<think>", visible)
        self.assertNotIn("⟦VA:", visible)
        self.assertIn("正文", visible)
        self.assertIn("结尾", visible)

    def test_inline_directives_ignore_fenced_markup(self):
        source = (
            '<veyr:diary title="今天" mood="开心">写入日记</veyr:diary>\n'
            '~~~xml\n<veyr:timeline date="2026-12-15">代码示例</veyr:timeline>\n~~~\n'
            '<veyr:timeline date="2026-12-15">真的时间线</veyr:timeline>'
        )
        directives = worker.parse_inline_directives(source)
        self.assertEqual([item["type"] for item in directives], ["diary", "timeline"])
        self.assertEqual(directives[0]["title"], "今天")
        self.assertEqual(directives[1]["text"], "真的时间线")

    def test_affect_marker_updates_snapshot_without_llm(self):
        snapshot = {
            "previousAffect": {
                "version": 1,
                "warmth": 72,
                "playfulness": 45,
                "curiosity": 50,
                "protectiveness": 55,
                "desire": 35,
                "pleasure": 50,
                "initiative": 62,
                "conviction": 66,
                "mood": "calm",
                "moodIntensity": 40,
                "unresolved": False,
                "turnsSinceEvent": 0,
                "updatedAt": 0,
            }
        }
        state, diagnostic = worker.detached_affect_meta("正文 ⟦VA:e=warm⟧", snapshot)
        self.assertEqual(diagnostic["event"], "warm")
        self.assertGreaterEqual(state["warmth"], 72)
        self.assertEqual(state["version"], 1)
        self.assertEqual(state["desire"], 50)
        self.assertEqual(state["desireNeutralVersion"], 2)

    def test_blocked_calm_does_not_clear_unresolved_state(self):
        snapshot = {
            "calmResolutionBlocked": True,
            "previousAffect": {
                "version": 1,
                "warmth": 72,
                "playfulness": 45,
                "curiosity": 50,
                "protectiveness": 55,
                "desire": 35,
                "pleasure": 50,
                "initiative": 62,
                "conviction": 66,
                "mood": "concerned",
                "moodIntensity": 80,
                "unresolved": True,
                "turnsSinceEvent": 1,
                "updatedAt": 0,
            },
        }
        state, diagnostic = worker.detached_affect_meta("正文 ⟦VA:e=resolved⟧", snapshot)
        self.assertIsNone(diagnostic["event"])
        self.assertTrue(state["unresolved"])


    def test_legacy_desire_baseline_migrates_once(self):
        legacy = {
            "version": 1,
            "warmth": 72,
            "playfulness": 45,
            "curiosity": 50,
            "protectiveness": 55,
            "desire": 35,
            "pleasure": 50,
            "initiative": 62,
            "conviction": 66,
            "mood": "calm",
            "moodIntensity": 40,
            "unresolved": False,
            "turnsSinceEvent": 0,
            "updatedAt": 0,
        }
        first = worker.normalize_affect(legacy, 1000)
        second = worker.normalize_affect(first, 1001)
        self.assertEqual(first["desire"], 50)
        self.assertEqual(first["desireNeutralVersion"], 2)
        self.assertEqual(second["desire"], 50)
        self.assertEqual(second["desireNeutralVersion"], 2)

    def test_tool_fingerprint_is_key_order_stable(self):
        left = worker.DetachedWorker.tool_fingerprint("tool", {"b": 2, "a": 1})
        right = worker.DetachedWorker.tool_fingerprint("tool", {"a": 1, "b": 2})
        self.assertEqual(left, right)


if __name__ == "__main__":
    unittest.main()

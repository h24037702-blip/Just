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

    def test_affect_lingers_and_calm_can_coexist_with_unresolved_state(self):
        now_ms = int(worker.time.time() * 1000)
        previous = {
            "version": 1,
            "warmth": 72,
            "playfulness": 59,
            "curiosity": 50,
            "protectiveness": 55,
            "desire": 35,
            "pleasure": 55,
            "initiative": 62,
            "conviction": 66,
            "mood": "concerned",
            "moodIntensity": 62,
            "unresolved": True,
            "turnsSinceEvent": 0,
            "updatedAt": now_ms,
        }
        lingering = worker.transition_affect(previous, None, now_ms)
        self.assertEqual(lingering["playfulness"], 59)
        self.assertEqual(lingering["pleasure"], 55)

        snapshot = {
            "previousAffect": lingering,
            "calmResolutionBlocked": True,
        }
        calm, diagnostic = worker.detached_affect_meta("正文 ⟦VA:e=calm⟧", snapshot)
        self.assertEqual(diagnostic["event"], "calm")
        self.assertEqual(calm["mood"], "calm")
        self.assertTrue(calm["unresolved"])

    def test_affect_holds_two_turns_and_releases_only_after_idle_deadline(self):
        h = 3_600_000
        state = worker.transition_affect(None, "curious", 1000)
        one = worker.transition_affect(state, None, 1000 + 12 * h)
        self.assertEqual(one["curiosity"], 64)
        two = worker.transition_affect(one, None, 1000 + 24 * h)
        self.assertEqual(two["curiosity"], 64)
        self.assertEqual(worker.tick_affect(two, 1000 + 25 * h)["curiosity"], 61)
        deadline = one["protection"]["lastActivityAt"] + worker.AFFECT_IDLE_RELEASE_MS
        self.assertEqual(worker.tick_affect(one, deadline)["curiosity"], 64)
        self.assertEqual(worker.tick_affect(one, deadline + 2 * h)["curiosity"], 58)
        incomplete, diagnostic = worker.detached_affect_meta("partial ⟦VA:e=warm⟧", {"previousAffect": one}, completed=False)
        self.assertEqual(incomplete, one)
        self.assertIsNone(diagnostic["event"])

    def test_new_affect_does_not_reprotect_previous_increment(self):
        h = 3_600_000
        state = worker.transition_affect(None, "curious", 1000)
        state = worker.transition_affect(state, "curious", 1000)
        state = worker.transition_affect(state, None, 1000)
        self.assertEqual(state["curiosity"], 78)
        self.assertEqual(worker.tick_affect(state, 1000 + 2 * h)["curiosity"], 72)
        self.assertEqual(state["protection"]["metrics"]["curiosity"], {"one": 14, "two": 0})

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

    def test_tool_fingerprint_is_key_order_stable(self):
        left = worker.DetachedWorker.tool_fingerprint("tool", {"b": 2, "a": 1})
        right = worker.DetachedWorker.tool_fingerprint("tool", {"a": 1, "b": 2})
        self.assertEqual(left, right)


    def test_external_mcp_dehydration_preserves_source_locator_and_hit_fields(self):
        payload = {
            "results": [
                {
                    "id": "hit-42",
                    "title": "Target result",
                    "url": "https://example.com/source/42",
                    "locator": "section-9",
                    "snippet": "target sentence near the locator",
                    "content": "x" * 12000,
                }
            ],
            "next_cursor": "cursor-2",
        }
        dehydrated = worker.dehydrate_external_mcp_result(
            worker.json.dumps(payload, ensure_ascii=False)
        )
        self.assertLessEqual(
            len(dehydrated), worker.EXTERNAL_MCP_RESULT_MAX_CHARS
        )
        self.assertIn("https://example.com/source/42", dehydrated)
        self.assertIn("section-9", dehydrated)
        self.assertIn("target sentence near the locator", dehydrated)
        self.assertIn("不总结、不改写", dehydrated)

    def test_external_mcp_dehydration_preserves_plain_text_head_and_tail(self):
        source = "HEAD-" + ("a" * 6000) + "-TAIL"
        dehydrated = worker.dehydrate_external_mcp_result(source)
        self.assertLessEqual(
            len(dehydrated), worker.EXTERNAL_MCP_RESULT_MAX_CHARS
        )
        self.assertIn("HEAD-", dehydrated)
        self.assertIn("-TAIL", dehydrated)
        self.assertIn("中间原始 payload 已本地截断", dehydrated)

    def test_github_external_mcp_keeps_medium_source_whole(self):
        source = "HEAD-" + ("a" * 6000) + "-TAIL"
        preserved = worker.dehydrate_external_mcp_result(
            source, worker.GITHUB_MCP_RESULT_MAX_CHARS
        )
        self.assertEqual(preserved, source)
        self.assertEqual(worker.GITHUB_MCP_RESULT_MAX_CHARS, 100_000)

class ToolHistoryTests(unittest.TestCase):
    def test_bounded_detached_history_preserves_query_and_omits_secret(self):
        snapshot={}
        worker.record_tool_history(snapshot,"web_search",'{"query":"exact query","api_key":"private"}',True,'{"results":[{"title":"Example","url":"https://example.org/a?token=secret"}]}')
        draft=snapshot["toolHistoryDraft"]
        self.assertEqual(draft["calls"][0]["args"]["query"],"exact query")
        self.assertNotIn("private",str(draft))
        self.assertNotIn("token=secret",str(draft))
        for i in range(100):
            worker.record_tool_history(snapshot,"web_search",'{"query":"'+("x"*2000)+'"}',False,"")
        self.assertLessEqual(worker.tool_history_bytes(snapshot["toolHistoryDraft"]),2048)
        self.assertGreater(snapshot["toolHistoryDraft"]["omitted"],0)

    def test_older_history_only_and_no_recursive_record(self):
        snapshot={"toolHistoryOlder":[{"calls":[{"name":"web_search","status":"success"}],"omitted":0},{"calls":[{"name":"library_read","status":"success"}],"omitted":0}]}
        self.assertIn("library_read",worker.older_tool_history(snapshot,{"round":5}))
        self.assertNotIn("web_search",worker.older_tool_history(snapshot,{"round":5}))
        worker.record_tool_history(snapshot,worker.TOOL_HISTORY_NAME,{},True,"old data")
        self.assertNotIn("toolHistoryDraft",snapshot)

if __name__ == "__main__":
    unittest.main()

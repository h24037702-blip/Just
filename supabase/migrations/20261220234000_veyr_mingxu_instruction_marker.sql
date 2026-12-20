-- Make explicit Veyr -> Mingxu execution instructions visible in Mingxu's own Wiki context.
-- This preserves ordinary discussion: the marker is used only for real handoff instructions.

update public.wiki_entries
set
  content = case
    when content like '%【维尔→阿绪 · 指令】%' then content
    else content || E'\n\n当 Veyr 在当前回合确实要交给阿绪执行一项明确任务时，用“【维尔→阿绪 · 指令】”作为该段开头。这个标记只用于真正的执行指令；普通讨论、提到阿绪、解释设计时不使用。阿绪的文字窗会把这种消息单独高亮。'
  end,
  updated_at = now()
where machine_keys @> array['person:mingxu']::text[];

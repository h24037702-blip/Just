# Veyr Music Worker

这是 Veyr 的 Windows / Linux 本地音乐执行器外壳。

它负责：
- 读取 Supabase 中 pending 的 music_search_requests；
- 调用本地网易云 search adapter，并把真实 song_id 结果写回；
- 读取 pending 的 music_tracks；
- 调用本地 track adapter，写回临时播放地址、歌词和音质；
- 可选同步 music_song_picks 到网易云歌单。

它故意不硬编码原作者私有的 ncm-cli 调用方式，因为公开仓库只说明凭据和 Cookie 在原作者 Mac mini，本地 worker 的实际命令没有公开。

以后只需：
1. 复制 worker.env.example 为 worker.env；
2. 填 Supabase URL / service role key；
3. 确定一个可用网易云 CLI/API 后，把对应命令填进 VEYR_NCM_*_COMMAND；
4. 双击 start-worker.ps1。

worker.env 含高权限密钥，只留在自己的电脑，不上传仓库。

Adapter 输入不会拼进 shell 命令：
- 搜歌读取环境变量 VEYR_QUERY；
- 播放地址读取 VEYR_SONG_ID；
- 歌单同步读取 VEYR_SONG_ID / VEYR_PICK_STATUS，并从 stdin 接收 pick JSON。

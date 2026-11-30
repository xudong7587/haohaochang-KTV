# v1.1.6 · 我的歌单与手机麦克风试用

- **手机麦克风（实验性）**。手机扫码进歌房后可手动开启麦克风，电视或网页歌房播放手机传来的人声。请使用受信任的 HTTPS 歌房地址，并把手机和播放设备接入同一个 Wi-Fi 或热点。微信扫码后，请从右上角「···」选择「在浏览器打开」。实际出声延迟随设备和网络变化。
- **我的歌单**。电视和网页歌房按演唱次数收录本歌房唱完的已点歌曲，支持一键点歌和随机点 10、20、30 首。
- **遥控点歌**。完整可见的歌曲之间只移动焦点，目标卡片被遮挡时滚动到刚好完整露出。电视版使用好好唱默认界面。

## 怎么升级

- **NAS**。已使用 v1.1.5 Compose 的用户，在原项目执行 `docker compose pull ktv` 和 `docker compose up -d --no-deps ktv`。ARM64 使用 `-f docker-compose.arm64.yaml`。首次安装下载 `haohaochang-nas-v1.1.6.zip`。CPU 和 NPU 分离容器沿用现有版本。
- **Android 电视、手机和平板**。从本页下载 `haohaochang-tv-v1.1.6.apk`，覆盖原正式版保留地址和登录。电视的「检查更新」读取官网渠道，本次 GitHub 版本可手动安装。
- **PC 整理器**。v1.1.5 可继续使用。新安装下载 `haohaochang-resource-ai-v1.1.6.zip`。

手机麦克风和我的歌单需要配套的 NAS 主程序。 [使用手册](https://github.com/xudong7587/haohaochang-KTV/blob/v1.1.6/docs/USER-GUIDE.md)

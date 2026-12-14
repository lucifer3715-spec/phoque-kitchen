# 🐧 阿咩豹私房菜谱 · 自有 Linux 服务器部署指南

把服务跑在自己的 Linux 服务器上，可以在本地磁盘保存菜谱、成品照片和冰箱账本。无需安装 npm 第三方依赖，使用 **Node.js 20+**。

---

## 第 1 步：把项目传到服务器

把电脑上的 `ameibao-recipes` 整个文件夹上传到服务器（比如 `/opt/ameibao-recipes`）。

- 如果你用 **宝塔 / 1Panel 面板**：文件管理里新建 `/opt/ameibao-recipes`，直接打包成 zip 上传并解压即可。
- 如果你用 **Windows PowerShell**：
  ```powershell
  scp -r ".\ameibao-recipes" root@你的服务器IP:/opt/
  ```

---

## 第 2 步：在服务器上设置密码与配置

SSH 连上服务器后执行：

```bash
cd /opt/ameibao-recipes
cp .env.example .env
nano .env
```

把 `.env` 里的 `KITCHEN_PASSWORD=your-family-passcode` 改成你们自己的家庭密码。如果希望把菜谱分享给爱做菜的朋友看，还可以把 `# GUEST_PASSWORD=...` 取消注释，单独设一个只读访客密码（朋友登录后不能点菜、修改、查看冰箱或导出数据）。

- **如果还没有域名**，先直接通过 `IP:端口` 访问：保持 `HOST=0.0.0.0`、`PORT=8788`（记得在服务器安全组/防火墙放行 `8788` 端口）。
- **如果你有域名准备配 HTTPS**（强烈推荐，iPhone 离线缓存最完整）：`HOST=127.0.0.1` 即可。
- **数据存放**：菜谱、照片、好物渠道与冷热分离的冰箱库存/年度流水默认保存在服务器 `/opt/ameibao-recipes/kitchen-data/`（可通过 `.env` 中的 `DATA_DIR` 自定义目录）。

---

## 第 3 步：确认 Node.js 并试运行

先检查 Node.js 版本（需要 v20 或更高）。

```bash
node -v
```

如果提示没有安装 Node.js（以 Ubuntu/Debian 为例）：
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
```

然后试启动一下：
```bash
cd /opt/ameibao-recipes
node dev-server.mjs
```
看到 `阿咩豹私房菜谱服务已启动` 就成功了！先按 `Ctrl + C` 停下，配置成后台开机自启。

---

## 第 4 步：设置后台常驻运行（开机自启，关掉 SSH 不掉线）

直接运行下面整段命令创建 systemd 服务：

```bash
sudo tee /etc/systemd/system/ameibao.service > /dev/null <<'EOF'
[Unit]
Description=Ameibao Kitchen Recipes Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/ameibao-recipes
ExecStart=/usr/bin/node /opt/ameibao-recipes/dev-server.mjs
Restart=always
RestartSec=3
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now ameibao
sudo systemctl status ameibao
```

> 如果 `which node` 不是 `/usr/bin/node`（比如装在 `/usr/local/bin/node`），把上面 `ExecStart=` 里的路径换成 `which node` 查出来的实际路径即可。

---

## 第 5 步：域名 + 免费 HTTPS（给 iPhone 最佳灵动岛 App 体验）

- **如果用宝塔 / 1Panel**：新建一个反向代理网站指向 `http://127.0.0.1:8788`，在面板里点一键申请 Let's Encrypt 免费 SSL 证书并开启强制 HTTPS，**搞定**！
- **如果喜欢极简命令行 Caddy**（全自动续期 HTTPS）：
  安装 Caddy 后，把 `/etc/caddy/Caddyfile` 写成两行：
  ```text
  cook.你的域名.com {
      reverse_proxy 127.0.0.1:8788
  }
  ```
  执行 `sudo systemctl reload caddy`，浏览器打开 `https://cook.你的域名.com` 就上线了！
- **没有域名时**：直接用 iPhone Safari 打开 `http://你的服务器IP:8788`，同样可以点底部分享按钮 ->「添加到主屏幕」，正常记录菜谱、传图和点菜。

---

## 已有小厨房怎样升级

1. 先在设置里导出完整图文备份，确认服务器实际使用的 `DATA_DIR`。未配置时服务使用项目根目录下的 `.local-db/`。
2. 更新 `dev-server.mjs`、`server/` 和 `public/`，保留服务器自己的 `.env`、数据目录和照片。现有菜谱、清单和冰箱文件可继续使用。使用 systemd 的部署运行 `sudo systemctl restart ameibao`。
3. 每个数据目录只运行一个 Node.js 进程。服务在内存里记录四类数据的版本，重启后客户端会重新获取完整数据。直接替换磁盘数据后也请重启服务。
4. 更新前端资源时，同步递增 `public/sw.js` 的 `SHELL_CACHE` 版本。如果增加了离线需要的新文件，记得加入 `SHELL_ASSETS`。升级时联网打开一次，再关闭并重开小厨房以使用新资源。

## 配置冰箱图片识别

有两种配置方式，均仅供家庭权限使用。

- **在网页配置**。登录后打开「厨房 → 配置识别」。填写接口根地址和 API 密钥，点「拉取模型」后按名称或 ID 搜索并选择模型，测试连接后保存。拉取时厨房服务器向上游发送 `GET /models`，例如地址以 `/v1` 结尾时请求 `/v1/models`。拉取不会保存配置。上游不支持时可手动填写模型 ID。
- **在服务器配置**。在 `.env` 中同时设置地址和密钥并重启服务。网页可拉取和选择模型，也可以调整自动入库和自动出库开关。显式设置 `KITCHEN_AI_MODEL` 会锁定模型，此时网页仍可查看列表。没有指定或选择过模型时，默认使用下方示例的模型 ID。

```dotenv
KITCHEN_AI_BASE_URL=https://your-provider.example/v1
KITCHEN_AI_API_KEY=replace-with-your-key
KITCHEN_AI_MODEL=deepseek/deepseek-flash
```

网页设置保存在 `DATA_DIR/.vision-settings.json`，Linux 下文件权限为 `0600`。密钥不回传给浏览器，不进入网页导出的图文备份。重新拉取或保存时可留空沿用原密钥，更换地址需重新输入。网页保存的连接可点「清除识别配置」停用，环境变量中的连接请在服务器上修改。

模型 ID 需与实际服务提供的一致。接口须支持 `/chat/completions` 的 `image_url` 图片输入和 JSON 文本输出。服务器会把压缩图转给该接口，不会发送整份冰箱库存。`127.0.0.1` 指运行小厨房的主机。若模型服务只在家里的电脑运行，远端 Linux 服务器需要填写自己能访问的服务地址。

反向代理需允许图片请求。单张压缩图最大 4 MiB，按张分别上传。建议 Nginx 设置 `client_max_body_size 15m` 和 `proxy_read_timeout 60s`，与应用的请求上限和识别超时相适应。识别图片只在应用内存中处理，不需要配置清理任务。接口提供商和反向代理的缓存或日志保留策略由各自的服务管理。

不要将 `DATA_DIR`、`.env` 或 `.dev.vars` 放入 `public/`。打包整个数据目录会包含私有配置文件和会话密钥，请妥善保护。网页备份不包含识别密钥，换机后可单独配置。

## 日常数据备份提示

所有菜谱和压缩后的照片都在 `/opt/ameibao-recipes/kitchen-data/`，随时可以在网页右下角（手机端）或右上角齿轮按钮进入「小厨房设置 -> 导出完整图文备份」（含全部照片 Base64），换新服务器或新仓库时点击「导入恢复备份」即可一键还原；也可以把 `kitchen-data` 文件夹打包下载一份留底。

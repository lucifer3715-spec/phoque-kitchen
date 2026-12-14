# <img src="./public/icons/icon-192.png" width="36" height="36" align="middle" alt=""> 阿咩豹的小厨房 · Linux 服务器部署指南

每套服务供一个家庭共用，菜谱、成品照片和冰箱账本保存在服务器磁盘上。需要 **Node.js 20+**，无需安装 npm 第三方依赖。只想先在自己电脑上体验，可以看 [README 的本地体验](./README.md#本地体验)。已有数据请直接看[升级说明](#已有小厨房怎样升级)。

如果要给陌生人演示，请另外启动一套服务，使用独立的数据目录、密码和示例数据，不接入家庭的识别密钥。访客可以看到菜谱和买菜好物，包括里面的照片、链接和备注。

---

## 第 1 步：把项目传到服务器

以下步骤假设用有 `sudo` 权限的普通用户首次部署。服务器目录统一使用 `/opt/ameibao-recipes`，方便沿用原来的服务配置。

```bash
sudo install -d -m 750 -o "$(id -un)" -g "$(id -gn)" /opt/ameibao-recipes
git clone https://github.com/lucifer3715-spec/phoque-kitchen.git /opt/ameibao-recipes
```

使用面板也可以下载仓库 ZIP 并解压，确保 `dev-server.mjs` 直接放在 `/opt/ameibao-recipes/` 下，运行服务的用户可以读写数据目录。请勿把本地 `.env`、`.dev.vars`、`.local-db/` 或 `kitchen-data/` 一起上传到新实例。

---

## 第 2 步：在服务器上设置密码与配置

SSH 连上服务器后执行：

```bash
cd /opt/ameibao-recipes
if [ ! -e .env ]; then
  install -m 600 .env.example .env
fi
nano .env
```

**先替换 `KITCHEN_PASSWORD` 的示例值。** 留空时会启用公开的本地体验密码。需要只读分享时，再单独设置一个与家庭密码不同的 `GUEST_PASSWORD`。访客不能点菜、修改、查看冰箱或导出数据。

- 保持 `HOST=127.0.0.1`、`PORT=8788`，让同机 HTTPS 反向代理转发请求。无需在公网开放 `8788` 端口。
- 模板设定 `DATA_DIR=./kitchen-data`，对应 `/opt/ameibao-recipes/kitchen-data/`。完全不指定 `DATA_DIR` 时才会使用 `.local-db/`。相对路径以项目目录为起点。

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

在刚才的普通用户终端里运行下面的命令。服务将以该用户身份运行，并使用 `command -v node` 找到的 Node.js 路径。

```bash
sudo tee /etc/systemd/system/ameibao.service > /dev/null <<EOF
[Unit]
Description=Ameibao Kitchen Recipes Server
After=network.target

[Service]
Type=simple
User=$(id -un)
WorkingDirectory=/opt/ameibao-recipes
ExecStart=$(command -v node) /opt/ameibao-recipes/dev-server.mjs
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

服务启动后可在服务器上执行 `curl -fsS http://127.0.0.1:8788/api/health` 确认服务响应。再检查启动日志和 `.env`，确认没有使用本地体验密码或模板中的示例密码。

---

## 第 5 步：通过 HTTPS 访问

- **使用宝塔或 1Panel**。把域名解析到服务器，创建反向代理网站，目标为 `http://127.0.0.1:8788`。保留原始 `Host`，传递 `X-Forwarded-Proto`，申请证书并开启强制 HTTPS。
- **使用同机 Caddy**。把域名解析到服务器，允许外部访问 80 和 443 端口。将以下配置加入 `/etc/caddy/Caddyfile`，把 `cook.example.com` 换成自己的域名。
  ```text
  cook.example.com {
      reverse_proxy 127.0.0.1:8788
  }
  ```
  执行 `sudo systemctl reload caddy`，再通过自己的 HTTPS 域名登录。
- **暂时没有域名**。可以在自己的电脑上运行 `ssh -N -L 18788:127.0.0.1:8788 用户名@服务器地址`，保持该终端打开，用同一台电脑访问 `http://127.0.0.1:18788` 进行验证。

---

## 已有小厨房怎样升级

1. 先在设置里导出完整图文备份，确认服务器实际使用的 `DATA_DIR`。未配置时服务使用项目根目录下的 `.local-db/`。
2. 更新 `dev-server.mjs`、`server/` 和 `public/`，保留服务器自己的 `.env`、数据目录和照片。现有菜谱、清单和冰箱文件可继续使用。使用 systemd 的部署运行 `sudo systemctl restart ameibao`。
3. 每个数据目录只运行一个 Node.js 进程。服务在内存里记录四类数据的版本，重启后客户端会重新获取完整数据。直接替换磁盘数据后也请重启服务。
4. 升级时联网打开一次，等新资源下载完成，关闭所有小厨房页面和主屏幕里的小厨房，再重新打开。如果自行修改前端资源，同步递增 `public/sw.js` 的 `SHELL_CACHE` 版本，把离线需要的新文件加入 `SHELL_ASSETS`。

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

打开手机底部的「厨房」或电脑右上角的设置，选择「导出完整图文备份」。换服务器后，点「导入恢复备份」，先核对内容，再选择合并或覆盖。覆盖会清空当前数据，请提前另存一份备份。

整目录备份请以运行日志中的数据存储目录为准。按本文模板部署时是 `/opt/ameibao-recipes/kitchen-data/`。备份可能包含私密信息，请勿上传到公开仓库或作为演示数据分享。

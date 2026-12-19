# 阿咩豹的小厨房 · 安卓本地版

在手机上下载 [Ameibao-Kitchen.apk](https://github.com/lucifer3715-spec/phoque-kitchen/releases/latest/download/Ameibao-Kitchen.apk) 并打开安装。[发布页](https://github.com/lucifer3715-spec/phoque-kitchen/releases/latest) 提供对应版本的源码和 SHA-256 校验文件。最低系统版本为 Android 8.0，需使用支持 Web Crypto、randomUUID 和 structuredClone 的系统 WebView。若提示版本过旧，请更新 Android 系统 WebView 或 Chrome。

## 第一次使用

1. 设置家庭密码，可另设访客密码。访客只读菜谱和好物。家庭用户可在「厨房 → 设置家庭和访客密码」修改，访客密码留空则关闭访客访问。请记住家庭密码，本机没有在线找回功能。
2. 新安装的厨房为空，可以放入示例，或在网页版「设置 → 导出完整图文备份」，将 JSON 文件传到手机，在「厨房 → 导入恢复备份」中选择文件并核对导入方式。两端各自独立。
3. 需要拍照识别时，在「厨房 → 配置识别」填写支持图片的 HTTPS 接口、密钥和模型。手机会直接请求该接口。订单或包装图压缩后会发送给该服务，建议先裁去个人信息。关闭识别也可以手动出入库、查看统计。从相册分享订单时，核对图片后再启动识别。
4. 更换手机、清除应用数据或卸载前，先导出完整图文备份，保管好文件。家庭密码、访客密码和识别密钥不包含在备份中。

## 本地存储与设备功能

应用使用系统 WebView 显示原有手机界面，随包携带静态资源和业务代码。使用 Android 私有 SQLite 保存菜谱、成品照、想吃清单、冰箱、年度流水、好物和识别配置，关联写入采用事务。登录状态和界面偏好保存在应用内的 WebView 中。密码用于控制应用访问，数据库依赖系统应用沙箱保护。应用不启动本地 HTTP 服务，不连接你的网页版服务器，不做云同步。

做菜时可开启常亮。请保持应用在前台使用计时提醒，系统暂停或结束进程可能导致提醒延迟或丢失。分享菜谱会发送食材和步骤文字。点击好物链接会打开外部浏览器。导入导出由系统文件选择器完成。

应用声明了联网和振动两项权限，分别用于访问你配置的识别服务和计时提醒。拍照调用系统相机，选择图片通过系统文件选择器完成。导出的 JSON 备份未加密，包含菜谱、照片和账本，请妥善保管。

## 重新构建

准备 Node.js 20+、JDK 17、Android SDK Platform 35 和 Build Tools 35.0.1。设置 `JAVA_HOME` 和 `ANDROID_HOME`，也可用 `ANDROID_BUILD_TOOLS` 和 `ANDROID_JAR` 指定实际路径。下载对应版本的源代码后，在仓库根目录运行以下命令。

```bash
npm test
npm run android
```

自行构建使用新生成的签名，与发布版的签名不同。两者不能直接相互覆盖安装，切换前请先导出备份。

- `android/prepare.mjs` 仅复制静态资源和可移植模块。不会打包电脑上的数据库、环境变量或个人照片。
- `android/build.mjs` 编译、对齐、签名并验证 APK，在 `android/dist/` 下输出 APK 和 SHA-256 校验文件。使用 `npm test` 运行全套测试，包括模拟安卓接口的集成测试。
- 首次构建生成的签名密钥及其口令在 `android/signing/`。请将整个目录安全备份，切勿上传、提交或随 APK 分发。更新版本时复用原密钥并递增 `AndroidManifest.xml` 的 versionCode，以支持覆盖安装。

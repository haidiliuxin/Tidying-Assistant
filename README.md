# 儿童收纳引导助手

这是一个面向“孩子收拾物品”场景的前端 MVP。它现在已经支持：

- 真实视觉识别：浏览器打开摄像头后，使用 TensorFlow.js + COCO-SSD 实时检测画面中的物品。
- 实时待收拾清单：清单会根据镜头里当前看到、且还没放到正确位置的物品动态生成。
- 家长框选真实收纳区：家长可以直接在摄像头画面里框出玩具篮、书架、挂钩区、鞋架。
- 自动完成推进：当物品进入对应收纳区并稳定出现两次识别后，系统会自动标记完成并切到下一件。
- DeepSeek 引导生成：页面通过本地代理调用 DeepSeek，动态生成更自然的儿童引导文案，并结合左右、前后、上下、远近等空间提示。

## 本地运行

```bash
npm install
npm run dev
```

## AI 后端服务

项目现在已经包含一个独立的手机可用后端，入口文件在 [server/index.mjs](/E:/aigcs/server/index.mjs)。

启动方式：

```bash
npm run server
```

默认端口是 `8787`，健康检查地址：

```bash
http://127.0.0.1:8787/health
```

后端会优先读取：

1. `.env.server`
2. `.env.local`
3. 系统环境变量

你可以参考 [`.env.server.example`](/E:/aigcs/.env.server.example)。

## 打包到 Android

项目已经接入 Capacitor，并生成了 Android 原生工程，目录在 [android](/E:/aigcs/android)。

常用命令：

```bash
npm run android
```

这条命令会：

1. 构建前端 `dist`
2. 同步到 Capacitor Android 工程
3. 打开 Android Studio 工程

如果你想直接生成调试包，也可以在 [android](/E:/aigcs/android) 目录里运行：

```bash
.\gradlew assembleDebug
```

生成后的 APK 默认会在：

`android/app/build/outputs/apk/debug/app-debug.apk`

## 建议使用流程

1. 点击“开启摄像头”。
2. 在“家长标注模式”里，依次点击“重新框选”。
3. 直接在摄像头画面上拖拽，框出真实的玩具篮、绘本书架、挂钩区、鞋架。
4. 标注完成后，把支持识别的物品放进镜头里。
5. 系统会把还没进入正确区域的物品加入实时待收拾清单。
6. 当物品进入对应区域后，系统会自动标记完成。

## 当前支持的真实识别目标

- `teddy bear` -> 小熊玩偶 -> 玩具篮
- `book` -> 故事绘本 -> 绘本书架
- `backpack` -> 小书包 -> 挂钩区
- `shoe` -> 鞋子 -> 鞋架
- `sports ball` -> 球 -> 玩具篮

## DeepSeek 试用

本地开发环境通过 `.env.local` 读取 `DEEPSEEK_API_KEY`，再由 Vite 本地代理转发到 DeepSeek，避免浏览器直接暴露密钥。

当前调用方式：

- 前端请求 `POST /api/deepseek-guide`
- 本地代理转发到 `https://api.deepseek.com/chat/completions`
- 使用模型 `deepseek-chat`

手机端或正式部署时，前端可以直接请求你自己的 AI 后端：

- 在构建前设置 `VITE_GUIDE_API_BASE_URL`
- 示例见 [`.env.mobile.example`](/E:/aigcs/.env.mobile.example)

例如同一局域网调试时：

```bash
VITE_GUIDE_API_BASE_URL=http://192.168.1.100:8787
```

然后再执行移动端构建：

```bash
npm run mobile:build
```

注意：

- 这套 `POST /api/deepseek-guide` 代理只在 `vite dev/preview` 本地开发服务器里存在。
- 打包成手机 App 后，如果不额外部署一个后端接口，DeepSeek 引导在正式包里不会自动工作。
- 也就是说：当前手机包里“视觉识别和本地页面”可以打进去，但 AI 引导要想在手机正式包里可用，最好再补一个真正的服务端接口。

## 当前限制

- 浏览器端 COCO-SSD 识别的是通用物体类别，所以更适合作为第一版真实识别验证。
- “放对位置”的判断目前基于摄像头画面中的二维框选区域，不是三维空间定位。
- 像“蜡笔盒”“袜子”这类更细的儿童物品，通常需要九问平台或你自己的定制视觉模型才能稳定识别。
- 要让手机正式包长期可用，`VITE_GUIDE_API_BASE_URL` 最好指向一个 HTTPS 的公网后端，而不是只在你电脑上的本地服务。

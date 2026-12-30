<p align="center">
  <img src="public/logo.svg" width="88" alt="">
</p>

<h1 align="center">iKnow</h1>

<p align="center">看看你的 Mac 知道你什么。</p>

macOS 会建立一张与你有关的知识图谱。它记录你与谁联系、联系频率和照片中反复出现的人，也会推断你和其他人的关系，以及你下一步可能去哪里。详见[项目作者的原理说明](https://8rank.ai/game/apple-intelligence-personal-knowledge-graph)。

Apple 对这张图谱的公开说明很少。iKnow 是一个在本机运行的小型网页应用，可以打开这张图谱，查看系统记录了哪些信息、做出了哪些推断，以及系统的哪些组件会读取它。

<p align="center">
  <img src="docs/landing.png" alt="iKnow 首页展示 Mac 用户周围的人、雇主和群聊，颜色表示数据库记录的关系。图旁附有图例和阅读说明。">
</p>
<p align="center"><sub>截图采用虚构数据，图中姓名和数字均为示例。</sub></p>

## 工作原理

- **仅需 Python 3。** `server.py` 使用 Python 标准库提供服务，无需 Flask、npm 或构建步骤。
- **只监听本机。** 服务绑定 `127.0.0.1`，浏览器的内容安全策略会阻止页面向外部地址发起请求。
- **访问令牌。** 每次启动都会生成一个带随机令牌的链接。页面和接口都会验证令牌。能读取你的终端或浏览器历史记录、并以你的身份运行的程序仍可能取得它。
- **只读查询。** 所有数据库连接都以 `mode=ro` 打开。查询结果经本机连接送到浏览器，服务端不保存查询结果或访问日志。

iKnow 读取 `~/Library/IntelligencePlatform` 中的实时图谱和系统 IntelligencePlatformCore 框架里的本体定义，并与信息、照片、日历和通讯录中的数据关联。运行前无需提取或复制数据库。

## 安装和运行

上游记录了以下测试版本。Apple 在不同 macOS 版本中会修改数据结构，部分页面可能只显示部分结果。读取失败时，页面会在标题下提示。

- macOS 26.6.2
- macOS 26.7.1
- macOS 27.0.1

```sh
git clone https://github.com/DrMaomao12345/iKnow.git
cd iKnow
python3 server.py
```

打开终端生成的完整链接。浏览器首次打开时会将令牌换成 Cookie，并从地址栏移除令牌。服务重启后，请使用终端里的新链接。按 **Ctrl+C** 可停止服务。

### 授予读取权限

读取本机受保护的数据库，需要给运行 iKnow 的应用授予**完全磁盘访问权限**。

1. 打开「系统设置 → 隐私与安全性 → 完全磁盘访问权限」。
2. 加入运行命令的应用，例如终端、iTerm 或编辑器。
3. 完全退出该应用，再重新打开。

服务启动时会检查各数据库，并显示 `ok` 或 `DENY` 等结果。此权限适用于从该应用运行的所有程序，使用完可在相同位置关闭。

### 使用数据库副本

```sh
python3 server.py --port 9000
python3 server.py --bundle /path/to/extracted
```

## 通过 AI 助手查询

[AI 助手手册](MANUAL_FOR_YOUR_AGENT.md) 说明各数据库的位置、只读打开方式、表和代码的含义，以及如何与通讯录、照片、日历和信息关联。你可以把手册交给具有本机终端访问权限的工具，并用自然语言提问。例如：

> 请阅读手册，然后告诉我这台 Mac 把哪些人识别为我的家人，以及依据是什么。

助手读取实时库时需要相同的完全磁盘访问权限。如果模型在远程运行，助手读取的内容可能会被传给模型服务。手册要求在读取前先确认你信任该服务，并只查询回答问题所需的数据。

## 许可证

项目采用 [Apache 2.0](LICENSE)。原项目由 [Eighth Rank](https://8rank.ai) 发布，作者注明代码由大语言模型生成，内容可能有误。原始英文版本见 [8rank/iKnow](https://github.com/8rank/iKnow)。

# 拾页本地版 · Tipo Notes Local 1.6.2

[English](README.en.md) · [下载最新版](https://github.com/tipo0407/tipo-notes-local/releases/latest)

**在自己的电脑上记笔记。** Mac App 和本机浏览器打开同一本加密笔记库。界面简洁，支持 Markdown 排版、搜索、标签和图片标注。无需注册或配置服务器。

![虚构的山野手记，墨黑主题与紧凑列表](docs/notebooks.png)

用文件夹和标签整理笔记，按标题或正文搜索。列表可只看标题与日期，也能切换到带缩略图的摘要。可导入 Markdown 文件或将选中的 Markdown 原文排版为笔记内容。选中文字即可标色，图片支持行内查看和标注。左栏、列表和正文字号可分别调整。

从 1.6.1 起，文件夹的笔记列表和侧栏数量只包括直接存放在其中的笔记。展开并选择子文件夹即可查看里面的笔记。全局搜索仍可跨文件夹查找。

## 导入文稿与阅读

从左下角设置或文件夹菜单选择「导入文稿、PDF 或备份…」，可一次选择多份 Markdown、文本和 PDF。也可把文件拖到笔记列表或侧栏文件夹，放到文件夹会直接存入该处。名称主干相同的文稿与 PDF 会配成一篇笔记，PDF 作为独立原件保留；同名文件仍会分别处理，不会互相覆盖。也可用「粘贴文稿…」创建笔记，把整篇文稿粘贴进去。

含 PDF 的笔记可切换「原版」「阅读」和「编辑」。原版显示 PDF，阅读以笔记正文排版，编辑用于修改正文。阅读模板可为单篇笔记单独选择，也可在文件夹菜单设默认模板；未单独指定的笔记会沿用上级文件夹的设置。原件与正文分别保存，修改正文不会改动 PDF 原件。PDF 导入只保留原版，不会识别或提取扫描文字。

单份文稿正文最多 16 MiB，PDF 或其他附件单个最多 256 MiB，每篇笔记最多 500 个附件。Mac App 和浏览器在本机共用同一份加密笔记库，无需联网。阅读模式可导出排版 PDF。Mac 会打开系统存储面板供你选择位置，浏览器会打开打印窗口，可选择「存储为 PDF」。

![虚构的阅读模式与排版 PDF 示例](docs/reading.png)

![虚构的手机尺寸阅读示例](docs/phone.png)

## 页面与文集

从 1.6.2 起，在文件夹和「全部笔记」中，父页排在最上方，子页按文集顺序逐级缩进。置顶子页会将整组带到列表前面。搜索或按标签筛选时，只列出匹配的页面，并保留路径。

![用虚构旅行手记展示子页面的排列方式](docs/nested-pages.png)

1.6.0 可用页面树整理长篇内容。新建空文集后，可逐篇添加页面和子页面，拖动调整层级。也可将页面设为模板，按结构复制到新年份。复制只保留标题、层级、顺序和样式，正文及附件留空。年份可沿页面树继承，阅读样式也可设置为子页面的默认样式。页面链接需在打开同一本本机笔记库的页面中使用。

文集支持「查看目录」「逐篇阅读」和「连续阅读全部页面」，并可导出排版 PDF、Markdown 或包含页面层级与附件的完整备份。批量导入 Markdown、文本、PDF、图片或 manifest 时，可先查看新增、重复、已有项目和冲突副本，再确认。完成后可撤销上次导入，未修改且符合条件的页面会移入废纸篓，已修改页面及后来新增子页面的父页会保留。原生完整备份使用单独的恢复确认。遇到已存在的页面 ID，系统会为副本分配新 ID。备份恢复不适用批量撤销。导出的 Markdown 内嵌正文图片，非图片原件请用原生完整备份保留。请人工复核预览、文件对应关系和 PDF 排版。

可用 `manifest.json` 指定页面、父子层级、样式和附件。文件引用相对于该清单所在目录。不同页面 ID 可以使用相同的同级标题，页面仍会分别导入。可从[清单示例](docs/manifest.example.json)开始。

![虚构桌面上的页面树与文集目录](docs/collections.png)

## 下载

- [macOS · Tipo-Notes-Local-macOS.zip](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-macOS.zip)（macOS 13+，Intel 与 Apple Silicon）
- [Windows · Tipo-Notes-Local-Windows-x64.zip](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-Windows-x64.zip)
- [Linux · Tipo-Notes-Local-Linux-x64.tar.gz](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-Linux-x64.tar.gz)
- [SHA256SUMS.txt](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/SHA256SUMS.txt)

Mac App 使用本地临时签名，未经 Apple 公证。若 macOS 阻止打开，请保留系统保护，可以选择从源码构建。Windows 与 Linux 下载包启动本机网页，已交叉编译，尚未在对应系统实测。

如需核验正式版本，请将同一版的 5 个发布文件下载到同一目录，在对应版本的源码目录中用 Node.js 20 或更新版本运行以下命令。它会检查文件摘要及 Mac 更新清单的 Ed25519 签名。

```sh
node tools/verify-release.mjs /下载目录
```

## 开始使用

### Mac App

1. 解压，将「拾页本地版」移入有写入权限的「应用程序」文件夹并打开。首次使用时，在 App 内设置至少 10 个字符的本机密码。**请妥善保存密码，遗失后无法找回。**
2. 想在浏览器里写作，选择「笔记 → 在本机浏览器打开…」或按 ⌘O，用同一个密码解锁。
3. 使用浏览器期间保持 App 开启。退出前先确认各个窗口都已保存。

1.0.0 用户首次升级请从上方下载最新版，退出旧 App 后用新 App 替换它。笔记库保留在原位置，建议升级前先备份。之后可在 App 菜单中选择「检查更新…」。主动检查会访问 GitHub。自动检查默认关闭，开启后会在启动时检查。发现新版后会先征求同意，验证下载包并备份当前 App，再安装和重启。升级前请保存编辑、完成文件操作、解锁笔记库并锁定其他浏览器会话。

### Windows / Linux 浏览器版

Windows 和 Linux 使用独立浏览器版，不提供 App 内更新。请从上方下载对应压缩包，解压后在 Windows 上双击 `tipo-notes-local.exe`，在 Linux 终端运行 `./tipo-notes-local`。程序会打开浏览器。使用期间请保留终端窗口。若浏览器没有自动打开，可在终端中加上 `--no-open` 查看启动链接。

```sh
./tipo-notes-local --no-open
```

首次创建笔记库请使用程序打开的页面或专用启动链接。请勿分享该链接。完成设置后，服务运行期间可以访问 `http://127.0.0.1:47831/`。语言默认中文，可在设置中切换英文。密码至少 10 个字符，遗失后无法找回。

## 隐私与使用边界

- 单用户、本机使用。服务只监听 `127.0.0.1`，不提供厂商云存储。
- 笔记和附件加密保存在磁盘上。解锁后内容会在内存和界面中显示。文件数量、大小和修改时间等元数据可见。
- 请使用可信设备和浏览器。移除附件后，旧附件文件可能仍留在本机资料库中。
- 锁定只结束当前窗口的会话。每次解锁会话最长 12 小时。多个窗口同时修改同一条内容时，程序会保留冲突副本。
- 修改密码会用新密码重新保护主密钥。旧的整库备份仍需用原密码打开。

## 备份与恢复

在左下角设置中选「导出全部笔记」。无附件时生成 `.json`，带附件时生成 `.tiponotes`。**这两种导出文件都未加密**，请妥善保管。用「导入文本或备份」可以把副本加入当前库，重复导入会新增笔记。

如需保留加密状态，请先退出 App 或停止本机服务，再完整复制笔记库目录。各系统的默认位置如下。

- macOS：`~/Library/Application Support/Tipo Notes Local/`
- Windows：`%LOCALAPPDATA%\Tipo Notes Local\`
- Linux：`${XDG_DATA_HOME:-~/.local/share}/Tipo Notes Local/`

恢复时先退出程序，另存原库。将完整备份放到空的默认目录，或在启动前设置 `TIPO_NOTES_DATA_DIR` 指向单独恢复的目录。请保留 `vault.json`，避免与其他库混用。

## 截图

截图均使用虚构内容。

选中文字后，可以直接在浮动工具栏设置文字颜色和底色。

![浮动工具栏和高亮色板](docs/highlight.png)

![英文编辑器示例](docs/editor-en.png)

![首次设置示例](docs/setup.png)

## 从源码构建

需要 Go 1.26.0 或更新版本。完整发布包需在 macOS 上构建，并安装 Xcode 命令行工具。脚本会构建 macOS 通用二进制（Intel 与 Apple Silicon）、Windows x64 和 Linux x64 包，并生成 SHA-256 校验文件。

```sh
go test ./...
go build -trimpath -o tipo-notes-local .
```

在已安装 Xcode 命令行工具的 macOS 上运行以下命令，可生成三个平台的发布包和校验文件。

```sh
bash tools/release.sh /绝对路径/输出目录
```

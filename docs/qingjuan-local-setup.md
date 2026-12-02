# 如何在 Windows 部署青卷本机后端

这份指南适用于在另一台 Windows 10 或 11 x64 电脑上使用 Lazy Novel 的「在线书籍」。已验证的组合是青卷 `v2.3.0` 和 Lazy Novel 提交 `1c6b40f`。在同一台电脑上运行青卷和 VS Code，扩展会连接 `http://127.0.0.1:19453`。

## 1. 安装并启动青卷

1. 从官方发布页下载 `QingJuan-v2.3.0-windows-x64-setup.exe` 或 `QingJuan-v2.3.0-windows-x64.zip`，同时下载对应的 `.sha256` 文件。 [青卷 v2.3.0 发布页](https://github.com/qingscroll/QingJuan/releases/tag/v2.3.0)
2. 在下载目录运行 `Get-FileHash -Algorithm SHA256 -LiteralPath '.\QingJuan-v2.3.0-windows-x64-setup.exe'`，对照 `.sha256` 文件中的摘要。使用 ZIP 时，把命令里的文件名换成 ZIP 的文件名。
3. 校验一致后，运行安装器。使用 ZIP 时，把压缩包完整解压到长期保留的目录，再运行解压目录里的 `qingjuan.exe`。 [青卷 Windows 安装说明](https://qj.tenkavr.com/guide/install-client#windows)
4. 打开青卷的「设置 → 后端连接」，选择「本机后端」，点击「保存设置」。等界面显示「本机后端已连接」。阅读期间可以把青卷收起到系统托盘。 [青卷本机后端说明](https://qj.tenkavr.com/guide/connect-server#windows-本机后端)

在 PowerShell 检查服务。

```powershell
curl.exe --noproxy '*' --fail --silent --show-error --max-time 5 'http://127.0.0.1:19453/healthz'
```

预期返回包含 `"status":"ok"`、`"service":"qingjuan-backend"` 和 `"appVersion":"2.3.0"` 的 JSON。

### 从 Lazy Novel 仓库手动启动青卷

安装 Node.js 18 或更新版本后，在 Lazy Novel 仓库根目录按需选择一条命令。

| 命令                     | 用途                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `npm run qingjuan:start` | 只在后台启动青卷本机后端 `backend/qingjuan-desktop.exe`，适合直接在 Lazy Novel 搜书。 |
| `npm run qingjuan:open`  | 打开 `qingjuan.exe` 桌面客户端，由客户端连接或启动本机后端。                          |

两条命令都默认使用 `%LOCALAPPDATA%\Programs\QingJuan` 下的安装，并等待本机后端就绪。青卷装在其他目录时，可以传入实际路径。

```powershell
npm run qingjuan:start -- 'D:\Apps\QingJuan\backend\qingjuan-desktop.exe'
npm run qingjuan:open -- 'D:\Apps\QingJuan\qingjuan.exe'
```

两种方式使用同一个端口 `19453` 和安装目录中的 `backend/data/`。桌面客户端首次使用时，在「设置 → 后端连接」保存「本机后端」。如果想从客户端托管切换到独立后台运行，先从系统托盘退出客户端，再运行 `npm run qingjuan:start`。

## 2. 安装 Lazy Novel 并验证

1. 将已打包的 `lazy-novel-0.1.0-1c6b40f.vsix` 复制到这台电脑。打开 VS Code 的本地窗口，运行 `Extensions: Install from VSIX...` 并选择安装包。
2. 打开 Lazy Novel 侧栏，进入「在线书籍」。搜索《诡秘之主》，选择「八零小说网」的结果，或选择「本周推荐 · 番茄小说」验证分类列表。
3. 点击一本可读的书，确认它加入「文件管理」并显示目录。选一章确认状态栏出现正文。按 `Alt+S` 开启阅读模式，再用 `2` 向后翻页。

搜索、分类和尚未缓存的章节需要联网。书目显示「已缓存全本」后，可以重新加载 VS Code 窗口，在离线状态下打开书库中的这本书并跨章翻页。删除书目会清理这本书的本地章节缓存。

## 3. 只从源码启动后端

这条路径适合只运行服务的 Windows 电脑。需要安装 64 位 Python 3.12 和 Python Launcher，先用 `py -3.12 --version` 确认版本。以下命令把源码、Python 环境和数据放在 `%LOCALAPPDATA%\QingJuanSource`，退出终端后可以用同一个目录再次启动。 [青卷 v2.3.0 源码](https://github.com/qingscroll/QingJuan/tree/v2.3.0)

如果已经克隆了 Lazy Novel，可以在仓库根目录获取固定为 `v2.3.0` 的青卷子模块。

```powershell
git submodule update --init vendor/qingjuan
```

使用子模块源码时，把下方准备命令里的 `$source` 改成 `(Resolve-Path -LiteralPath '.\vendor\qingjuan').Path`。每次启动前回到仓库根目录，并把启动命令里的 `$backend` 改成 `(Resolve-Path -LiteralPath '.\vendor\qingjuan\python-backend').Path`。Python 环境和数据仍保存到 `%LOCALAPPDATA%\QingJuanSource`。

首次准备环境。

```powershell
$root = Join-Path $env:LOCALAPPDATA 'QingJuanSource'
$source = Join-Path $root 'QingJuan-2.3.0'
$archive = Join-Path $root 'QingJuan-2.3.0.tar.gz'
$venv = Join-Path $root '.venv'
New-Item -ItemType Directory -Path $root -Force | Out-Null

if (!(Test-Path -LiteralPath (Join-Path $source 'python-backend/app/main.py'))) {
    curl.exe --fail --location --output $archive 'https://codeload.github.com/qingscroll/QingJuan/tar.gz/refs/tags/v2.3.0'
    if ($LASTEXITCODE -ne 0) { throw '青卷源码下载失败' }
    tar.exe -xf $archive -C $root
    if ($LASTEXITCODE -ne 0) { throw '青卷源码解压失败' }
}

py -3.12 -m venv $venv
if ($LASTEXITCODE -ne 0) { throw 'Python 虚拟环境创建失败' }
$python = Join-Path $venv 'Scripts/python.exe'
$requirements = Join-Path $source 'python-backend/requirements.txt'
& $python -m pip install -r $requirements
if ($LASTEXITCODE -ne 0) { throw '青卷依赖安装失败' }
```

每次启动时，在新的 PowerShell 窗口运行下面的命令。保持窗口运行，在另一个窗口检查 `/healthz`。

```powershell
$root = Join-Path $env:LOCALAPPDATA 'QingJuanSource'
$backend = Join-Path $root 'QingJuan-2.3.0/python-backend'
$python = Join-Path $root '.venv/Scripts/python.exe'

$env:PYTHONUTF8 = '1'
$env:QINGJUAN_DATA_DIR = Join-Path $root 'data'
$env:QINGJUAN_TRUST_LOCAL_ADMIN = '1'
$env:QINGJUAN_DISABLE_ADMIN_WEB = '1'
$env:QINGJUAN_MULTI_USER = '0'

Set-Location -LiteralPath $backend
& $python -m app.main serve --host 127.0.0.1 --port 19453
```

命令以前台进程运行，服务只监听回环地址。用 `Ctrl+C` 停止它。桌面客户端和源码后端使用同一个端口，启动其中一种即可。

源码方式已用 Python 3.12.9 在独立虚拟环境和空数据目录下验证。健康检查、番茄本周推荐、《诡秘之主》搜索、目录和首章正文均可用。

## 服务中断时怎么查

| 现象                                       | 排查方法                                                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/healthz` 连接超时或被拒绝                | 确认青卷在运行，并在客户端重新保存「本机后端」设置。用源码部署时，检查运行窗口是否已退出，再执行启动命令。                                                                                              |
| 青卷提示端口被占用                         | 运行 `Get-NetTCPConnection -LocalPort 19453 -State Listen -ErrorAction SilentlyContinue`，根据 `OwningProcess` 用 `Get-Process -Id <进程号>` 确认是谁在监听。用对应应用退出占用端口的实例，再启动青卷。 |
| `/healthz` 正常，Lazy Novel 仍提示连接失败 | 确认 VS Code 打开的是这台电脑上的本地窗口，并重新打开「在线书籍」或点击「重试」。如果在 SSH、WSL 或容器窗口中调试，先切回本地窗口验证。                                                                 |
| 健康检查正常，某个分类或章节报错           | 先换一个分类或书源验证。健康检查只验证青卷服务，内容请求还依赖所选书源。                                                                                                                                |

青卷桌面版的数据位于安装或解压目录里的 `backend/data/`。源码方式使用 `QINGJUAN_DATA_DIR` 指定的目录。Lazy Novel 的离线正文属于 VS Code 扩展数据，Windows 默认配置下位于 `%APPDATA%\Code\User\globalStorage\buding.lazy-novel\online-chapters`。在另一台电脑启用在线阅读时，重新完成上面的部署验证即可。

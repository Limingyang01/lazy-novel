const { execFile, spawn } = require('node:child_process')
const { once } = require('node:events')
const { stat } = require('node:fs/promises')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { promisify } = require('node:util')

const execute = promisify(execFile)
const healthUrl = 'http://127.0.0.1:19453/healthz'
const guide = 'docs/qingjuan-local-setup.md'

async function backendIsReady() {
	let response
	try {
		response = await fetch(healthUrl, { signal: AbortSignal.timeout(1500), redirect: 'manual' })
	} catch {
		return false
	}
	const health = await response.json().catch(() => null)
	if (response.ok && health?.service === 'qingjuan-backend' && health.status === 'ok') return true
	throw new Error('端口 19453 有响应，但健康检查未返回青卷服务状态。请查看端口占用或参照 ' + guide)
}

async function main(args) {
	if (args[0] === '--help' || args[0] === '-h') {
		console.log('启动青卷 Windows 客户端，并等待本机后端就绪。')
		console.log('用法  npm run qingjuan:start -- "D:\\Apps\\QingJuan\\qingjuan.exe"')
		console.log('省略路径时使用 %LOCALAPPDATA%\\Programs\\QingJuan\\qingjuan.exe')
		return
	}
	if (args.length > 1) throw new Error('请只传一个客户端路径，或用 npm run qingjuan:start -- --help 查看用法')
	if (process.platform !== 'win32') throw new Error('此命令适用于 Windows')
	if (!args[0] && !process.env.LOCALAPPDATA) throw new Error('请传入青卷客户端 qingjuan.exe 的完整路径')

	const executable = args[0]
		? path.resolve(args[0])
		: path.join(process.env.LOCALAPPDATA, 'Programs', 'QingJuan', 'qingjuan.exe')
	const client = await stat(executable).catch((error) => {
		if (error.code !== 'ENOENT') throw error
		return undefined
	})
	if (!client?.isFile() || path.basename(executable).toLowerCase() !== 'qingjuan.exe') {
		throw new Error('找不到青卷客户端 ' + executable + '。请参照 ' + guide)
	}
	if (await backendIsReady()) {
		console.log('青卷本机后端已就绪。')
		return
	}

	const { stdout } = await execute('tasklist.exe', ['/FI', 'IMAGENAME eq qingjuan.exe', '/FO', 'CSV', '/NH'], {
		windowsHide: true,
		timeout: 5000
	})
	if (!/^"qingjuan\.exe",/im.test(stdout)) {
		const clientProcess = spawn(executable, { cwd: path.dirname(executable), detached: true, stdio: 'ignore' })
		await once(clientProcess, 'spawn')
		clientProcess.unref()
		console.log('已打开青卷客户端，正在等待本机后端。')
	} else {
		console.log('青卷客户端已经打开，正在等待本机后端。')
	}

	const deadline = Date.now() + 20_000
	while (Date.now() < deadline) {
		if (await backendIsReady()) {
			console.log('青卷本机后端已就绪，可以在 Lazy Novel 重试。')
			return
		}
		await delay(500)
	}
	throw new Error('等待本机后端超时。请在青卷的「设置 → 后端连接」保存「本机后端」。若仍断连，请退出青卷后重跑命令。')
}

main(process.argv.slice(2)).catch((error) => {
	console.error(error.message)
	process.exitCode = 1
})

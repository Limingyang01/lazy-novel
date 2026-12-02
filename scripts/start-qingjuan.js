const { execFile, spawn } = require('node:child_process')
const { once } = require('node:events')
const { stat } = require('node:fs/promises')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { promisify } = require('node:util')

const execute = promisify(execFile)
const clientName = 'qingjuan.exe'
const backendName = 'qingjuan-desktop.exe'
const healthUrl = 'http://127.0.0.1:19453/healthz'
const guide = 'docs/qingjuan-local-setup.md'

function backendCommand(input) {
	const suppliedPath = path.resolve(input)
	const executable =
		path.basename(suppliedPath).toLowerCase() === clientName
			? path.join(path.dirname(suppliedPath), 'backend', backendName)
			: suppliedPath
	const directory = path.dirname(executable)
	return {
		executable,
		args: ['serve', '--host', '127.0.0.1', '--port', '19453'],
		options: {
			cwd: directory,
			detached: true,
			windowsHide: true,
			stdio: 'ignore',
			env: {
				...process.env,
				QINGJUAN_DATA_DIR: path.join(directory, 'data'),
				QINGJUAN_TRUST_LOCAL_ADMIN: '1',
				QINGJUAN_DISABLE_ADMIN_WEB: '1',
				QINGJUAN_AUTH_TOKEN_SHA256: '',
				QINGJUAN_ADMIN_PASSWORD_HASH: '',
				QINGJUAN_ADMIN_SESSION_SECRET: '',
				QINGJUAN_2FA_ENCRYPTION_KEY: '',
				QINGJUAN_CONNECTION_TOKEN_FILE: '',
				QINGJUAN_PUBLIC_URL: '',
				QINGJUAN_MULTI_USER: '0'
			}
		}
	}
}

function clientCommand(input) {
	const executable = path.resolve(input)
	return { executable, args: [], options: { cwd: path.dirname(executable), detached: true, stdio: 'ignore' } }
}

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
	const openClient = args[0] === '--client'
	const [input, ...remaining] = openClient ? args.slice(1) : args
	const name = openClient ? clientName : backendName
	const npmScript = openClient ? 'qingjuan:open' : 'qingjuan:start'
	const relativeExecutable = openClient ? clientName : 'backend\\' + backendName
	if (input === '--help' || input === '-h') {
		console.log(
			openClient ? '打开青卷 Windows 客户端，并等待本机后端就绪。' : '在后台启动青卷本机后端，并等待健康检查通过。'
		)
		console.log('用法  npm run ' + npmScript + ' -- "D:\\Apps\\QingJuan\\' + relativeExecutable + '"')
		console.log('省略路径时使用 %LOCALAPPDATA%\\Programs\\QingJuan\\' + relativeExecutable)
		return
	}
	if (remaining.length) throw new Error('请只传一个程序路径，或用 npm run ' + npmScript + ' -- --help 查看用法')
	if (process.platform !== 'win32') throw new Error('此命令适用于 Windows')
	if (!input && !process.env.LOCALAPPDATA) throw new Error('请传入 ' + name + ' 的完整路径')

	const executable = input || path.join(process.env.LOCALAPPDATA, 'Programs', 'QingJuan', relativeExecutable)
	const command = openClient ? clientCommand(executable) : backendCommand(executable)
	const program = await stat(command.executable).catch((error) => {
		if (error.code !== 'ENOENT') throw error
		return undefined
	})
	if (!program?.isFile() || path.basename(command.executable).toLowerCase() !== name) {
		throw new Error(
			'找不到' + (openClient ? '青卷客户端 ' : '青卷本机后端 ') + command.executable + '。请参照 ' + guide
		)
	}
	if (!openClient && (await backendIsReady())) {
		console.log('青卷本机后端已就绪。')
		return
	}

	const { stdout } = await execute('tasklist.exe', ['/FI', 'IMAGENAME eq ' + name, '/FO', 'CSV', '/NH'], {
		windowsHide: true,
		timeout: 5000
	})
	const running = stdout.split(/\r?\n/).some((line) => line.toLowerCase().startsWith('"' + name + '",'))
	if (!running) {
		const child = spawn(command.executable, command.args, command.options)
		await once(child, 'spawn')
		child.unref()
		console.log(openClient ? '已打开青卷客户端，正在等待本机后端。' : '已在后台启动青卷，正在等待本机后端。')
	} else {
		console.log(openClient ? '青卷客户端已经打开，可以从系统托盘切回。' : '青卷后端进程已存在，正在等待服务就绪。')
	}

	const deadline = Date.now() + 20_000
	while (Date.now() < deadline) {
		if (await backendIsReady()) {
			console.log('青卷本机后端已就绪，可以在 Lazy Novel 重试。')
			return
		}
		await delay(500)
	}
	throw new Error(
		openClient
			? '等待本机后端超时。请在青卷的「设置 → 后端连接」保存「本机后端」，或参照 ' + guide
			: '等待本机后端超时。请检查端口 19453 和已有的青卷后端进程，或参照 ' + guide
	)
}

if (require.main === module) {
	main(process.argv.slice(2)).catch((error) => {
		console.error(error.message)
		process.exitCode = 1
	})
}

module.exports = { backendCommand, clientCommand }

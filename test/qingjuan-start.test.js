const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { join } = require('node:path')

const command = join(__dirname, '../scripts/start-qingjuan.js')

function run(...args) {
	return spawnSync(process.execPath, [command, ...args], {
		encoding: 'utf8',
		env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
	})
}

suite('青卷本机启动命令', () => {
	test('帮助说明默认无界面后端位置和自定义路径参数', () => {
		const result = run('--help')
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /npm run qingjuan:start --/)
		assert.match(result.stdout, /%LOCALAPPDATA%\\Programs\\QingJuan\\backend\\qingjuan-desktop\.exe/)
	})

	test('找不到后端时说明实际路径和部署指南', function () {
		if (process.platform !== 'win32') this.skip()
		const missing = join(__dirname, 'not-installed', 'backend', 'qingjuan-desktop.exe')
		const result = run(missing)
		assert.equal(result.status, 1)
		assert.ok(result.stderr.includes(missing), result.stderr)
		assert.match(result.stderr, /docs\/qingjuan-local-setup\.md/)
	})

	test('旧客户端路径仍解析为同一安装目录的独立后端', () => {
		const { backendCommand } = require('../scripts/start-qingjuan')
		const desktop = join(__dirname, 'example-install', 'qingjuan.exe')
		const backend = join(__dirname, 'example-install', 'backend')
		const command = backendCommand(desktop)
		assert.equal(command.executable, join(backend, 'qingjuan-desktop.exe'))
		assert.deepEqual(command.args, ['serve', '--host', '127.0.0.1', '--port', '19453'])
		assert.equal(command.options.cwd, backend)
		assert.equal(command.options.env.QINGJUAN_DATA_DIR, join(backend, 'data'))
		assert.equal(command.options.windowsHide, true)
		assert.equal(command.options.detached, true)
	})

	test('打开客户端命令保留桌面程序，并有独立帮助入口', () => {
		const { clientCommand } = require('../scripts/start-qingjuan')
		const desktop = join(__dirname, 'example-install', 'qingjuan.exe')
		const command = clientCommand(desktop)
		assert.equal(command.executable, desktop)
		assert.deepEqual(command.args, [])
		assert.equal(command.options.windowsHide, undefined)

		const result = run('--client', '--help')
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /npm run qingjuan:open --/)
		assert.equal(require('../package.json').scripts['qingjuan:open'], 'node scripts/start-qingjuan.js --client')
	})
})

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
	test('帮助说明默认客户端位置和自定义路径参数', () => {
		const result = run('--help')
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /npm run qingjuan:start --/)
		assert.match(result.stdout, /%LOCALAPPDATA%\\Programs\\QingJuan\\qingjuan\.exe/)
	})

	test('找不到客户端时说明实际路径和部署指南', function () {
		if (process.platform !== 'win32') this.skip()
		const missing = join(__dirname, 'not-installed', 'qingjuan.exe')
		const result = run(missing)
		assert.equal(result.status, 1)
		assert.ok(result.stderr.includes(missing), result.stderr)
		assert.match(result.stderr, /docs\/qingjuan-local-setup\.md/)
	})
})

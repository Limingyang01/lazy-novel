const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtemp, readdir, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

suite('在线全本缓存', () => {
	let root
	let cache

	setup(async () => {
		root = await mkdtemp(join(tmpdir(), 'lazy-novel-cache-test-'))
	})

	teardown(async () => {
		cache?.dispose()
		await rm(root, { recursive: true, force: true })
	})

	function book(length) {
		return { id: randomUUID(), chapters: Array.from({ length }, (_, index) => ({ title: '章节 ' + index })) }
	}

	async function until(predicate) {
		for (let attempt = 0; attempt < 100; attempt++) {
			if (predicate()) return
			await delay(10)
		}
		assert.fail('等待缓存任务超时')
	}

	test('书库中的每本书都会缓存到磁盘，重开后优先离线读已缓存章节', async () => {
		const { OnlineChapterCache } = require('../online-chapter-cache')
		const first = book(3)
		const second = book(2)
		let fetched = 0
		cache = new OnlineChapterCache(root, async (file, index) => {
			fetched++
			return [file.chapters[index].title]
		})
		cache.track(first)
		cache.track(second)
		await until(() => cache.progress(first).cached === 3 && cache.progress(second).cached === 2)
		assert.equal(fetched, 5)
		cache.dispose()

		cache = new OnlineChapterCache(root, async () => assert.fail('已缓存的章节不应请求青卷'))
		cache.track(first)
		assert.deepEqual(await cache.read(first, 2), ['章节 2'])
	})

	test('前台翻页复用后台的同一章请求，删除会取消并清除该书缓存', async () => {
		const { OnlineChapterCache } = require('../online-chapter-cache')
		const file = book(2)
		let requested = 0
		let cancelled
		cache = new OnlineChapterCache(root, async (_file, index, signal) => {
			requested++
			if (index === 0) return ['已缓存的一章']
			return new Promise((_, reject) => {
				signal.addEventListener(
					'abort',
					() => {
						cancelled = true
						reject(signal.reason)
					},
					{ once: true }
				)
			})
		})
		cache.track(file)
		await until(() => requested === 2)
		const reading = assert.rejects(cache.read(file, 1))
		await cache.remove(file)
		await reading
		assert.equal(requested, 2)
		assert.equal(cancelled, true)
		assert.deepEqual(await readdir(root), [])
		await assert.rejects(cache.read(file, 0))
	})

	test('章节无法取得时仍继续缓存后续正文', async () => {
		const { OnlineChapterCache } = require('../online-chapter-cache')
		const file = book(3)
		cache = new OnlineChapterCache(root, async (_file, index) => {
			if (index === 1) throw new Error('只返回试读')
			return ['章节 ' + index]
		})
		cache.track(file)
		await until(() => cache.progress(file).cached === 2)
		assert.equal(cache.progress(file).unavailable, 1)
		assert.deepEqual(await cache.read(file, 2), ['章节 2'])
	})
})

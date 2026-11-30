const assert = require('node:assert/strict')
const { createServer } = require('node:http')

suite('青卷在线书籍', () => {
	let server
	let client
	let requests
	const sourceUrl = 'https://example.org/book'
	const chapterUrl = `${sourceUrl}/2`

	setup(async () => {
		requests = []
		server = createServer(async (request, response) => {
			const chunks = []
			for await (const chunk of request) chunks.push(chunk)
			const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined
			requests.push({ url: request.url, body })
			response.setHeader('Content-Type', 'application/json')
			if (request.url.endsWith('/discovery/sites')) {
				response.end(
					JSON.stringify({
						sites: [
							{
								site: 'qidian',
								site_name: '起点中文网',
								content: 'novel',
								enabled: true,
								channels: [{ key: 'rank_yuepiao', name: '月票榜', group: '男频' }]
							},
							{
								site: 'biqvge',
								site_name: '笔趣阁聚合',
								content: 'novel',
								enabled: true,
								channels: [{ key: 'cat_chuanyue', name: '穿越小说', group: '分类' }]
							},
							{
								site: 'cartoon',
								content: 'comic',
								enabled: true,
								channels: [{ key: 'top', name: '漫画榜', group: '分类' }]
							}
						]
					})
				)
			} else if (request.url.startsWith('/api/v1/discovery/sites/qidian/channels/rank_yuepiao?')) {
				const page = Number(new URL(request.url, 'http://localhost').searchParams.get('page'))
				response.end(
					JSON.stringify({
						items: [
							{
								title: '榜单小说',
								author: '作者',
								url: sourceUrl,
								site_name: '起点中文网',
								category: '玄幻',
								word_count: '1250000',
								score: '2万月票',
								rank: page === 1 ? 1 : 31
							}
						],
						has_more: page === 1
					})
				)
			} else if (request.url.endsWith('/builtin-sites/search')) {
				response.end(
					JSON.stringify([{ title: '影视世界', author: '甲', sourceUrl, providerName: '示例', bookKind: '长小说' }])
				)
			} else if (request.url.endsWith('/books/preview')) {
				response.end(
					JSON.stringify({
						title: '影视世界',
						author: '甲',
						chapterCount: 2,
						chapters: [
							{ title: '第一章', url: `${sourceUrl}/1` },
							{ title: '第二章', url: chapterUrl }
						]
					})
				)
			} else if (request.url.endsWith('/books/preview/chapter') && body.chapterIndex === 2) {
				response.end(
					JSON.stringify({
						chapter: { index: 2, title: '第二章' },
						content: '甲段\n乙段',
						paragraphs: ['甲段', '乙段']
					})
				)
			} else if (request.url.endsWith('/books/preview/chapter') && body.chapterIndex === 3) {
				response.end(
					JSON.stringify({
						chapter: { index: 3, title: '第三章' },
						content: '一段公开试读\n后文没有返回\n...',
						paragraphs: ['一段公开试读', '后文没有返回', '...']
					})
				)
			} else {
				response.writeHead(409).end(JSON.stringify({ detail: '书源目录已变化' }))
			}
		})
		await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
		const { QingJuanClient } = require('../online-books')
		client = new QingJuanClient(`http://127.0.0.1:${server.address().port}`)
	})

	test('分类与榜单可浏览，列表页保留来源字数和热度并复用缓存', async () => {
		const sections = await client.discoveryFeeds()
		assert.deepEqual(
			sections.map((feed) => [feed.id, feed.group]),
			[
				['qidian/rank_yuepiao', '榜单'],
				['biqvge/cat_chuanyue', '分类']
			]
		)
		const first = await client.discover('qidian/rank_yuepiao', 1)
		const second = await client.discover('qidian/rank_yuepiao', 2)
		assert.equal(first.hasMore, true)
		assert.equal(second.hasMore, false)
		assert.deepEqual(second.books[0], {
			title: '榜单小说',
			author: '作者',
			sourceUrl,
			bookKind: undefined,
			providerName: '起点中文网',
			category: '玄幻',
			wordCount: '1250000',
			score: '2万月票',
			rank: 31
		})
		assert.deepEqual(await client.discover('qidian/rank_yuepiao', 1), first)
		assert.equal(requests.filter((request) => request.url.includes('page=1&')).length, 1)
	})

	teardown(async () => {
		if (server) await new Promise((resolve) => server.close(resolve))
	})

	test('任意题材关键词和单章请求使用青卷接口，目录阶段不拉正文', async () => {
		const [book] = await client.search('影视 穿越')
		assert.equal(book.title, '影视世界')
		assert.ok(requests.some((request) => request.body.keyword === '影视 穿越'))
		const catalog = await client.catalog(book)
		assert.deepEqual(
			catalog.chapters.map((chapter) => chapter.title),
			['第一章', '第二章']
		)
		assert.equal(
			requests.some((request) => request.url.endsWith('/preview/chapter')),
			false
		)
		assert.deepEqual(await client.chapter(book, 1, chapterUrl), ['甲段', '乙段'])
		assert.deepEqual(requests.at(-1), {
			url: '/api/v1/books/preview/chapter',
			body: {
				book: { sourceUrl, bookKind: '长小说', language: '中文', title: '影视世界' },
				chapterIndex: 2,
				expectedChapterUrl: chapterUrl
			}
		})
	})

	test('章节响应失败时保留青卷错误信息供重试', async () => {
		const [book] = await client.search('凡人修仙传')
		await assert.rejects(client.chapter(book, 0, `${sourceUrl}/1`), /书源目录已变化/)
	})

	test('受限章节即使返回 HTTP 200，也拒绝被截断的试读文本', async () => {
		const [book] = await client.search('凡人修仙传')
		await assert.rejects(client.chapter(book, 2, `${sourceUrl}/3`, true), /只返回试读/)
	})

	async function createReader() {
		const { ThiefReaderWebviewProvider } = require('../extension')
		assert.equal(typeof ThiefReaderWebviewProvider, 'function')
		const [book] = await client.search('影视世界')
		const { chapters } = await client.catalog(book)
		const file = {
			id: 'online-example',
			name: book.title,
			type: '在线',
			online: book,
			chapters: chapters.map((chapter) => ({ ...chapter, content: [] })),
			lastChapter: 1,
			lastScrollOffset: 2,
			chapterPositions: {}
		}
		return Object.assign(Object.create(ThiefReaderWebviewProvider.prototype), {
			_onlineChapterCache: {
				prefer() {},
				read(file, index) {
					const chapter = file.chapters[index]
					return client.chapter(file.online, index, chapter.url, chapter.accessRestricted)
				}
			},
			_readingRequest: 0,
			_files: [file],
			_currentFile: file,
			_currentChapter: 0,
			_scrollOffset: 2,
			_displayLength: 40,
			_statusBarItem: {},
			_statusBarVisible: true,
			_floatingWindowManager: { isVisible: () => false },
			_storageManager: { loadReadingState: async () => ({ currentFileId: file.id }) },
			_saveCurrentState() {}
		})
	}

	test('章末自动取下一章，上一章取不到时停在原位置', async () => {
		const reader = await createReader()
		reader._currentFile.chapters[0].content = ['第一章']
		await reader._nextPage()
		assert.equal(reader._statusBarItem.text, '甲段 乙段')
		assert.equal(reader._currentChapter, 1)
		assert.equal(reader._scrollOffset, 0)
		reader._currentFile.chapters[0].content = []
		await reader._previousPage()
		assert.equal(reader._currentChapter, 1)
		assert.equal(reader._statusBarItem.text, '甲段 乙段')
	})

	test('恢复在线书时只加载上次阅读的一章，并恢复字符位置', async () => {
		const reader = await createReader()
		await reader._restoreReadingState()
		assert.equal(reader._currentChapter, 1)
		assert.equal(reader._statusBarItem.text, ' 乙段')
		assert.deepEqual(
			requests
				.filter((request) => request.url.endsWith('/preview/chapter'))
				.map((request) => request.body.chapterIndex),
			[2]
		)
	})
})
